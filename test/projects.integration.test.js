import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { catalog } from '../src/core/catalog.js';
import { ensureInstance, prepareHome } from '../src/core/plane.js';
import * as projects from '../src/core/projects.js';
import { keyOf } from '../src/core/project.js';

/**
 * Every tool file with a `projects:` section, held to the contract its
 * scripts promise (catalog/README.md, "Project databases"):
 *
 *   HUD_IT=1 node --test test/projects.integration.test.js
 *   HUD_TOOLS=postgres HUD_IT=1 node --test test/projects.integration.test.js
 *   HUD_VERSIONS=all HUD_IT=1 node --test test/projects.integration.test.js
 *
 * Each tool runs on a plane of its own ("hudproj", ports +650) and is removed
 * with its data afterwards. A new engine adds one entry to WRITE below: how
 * to put a row of data in through the project's own login, and count it.
 */

const enabled = process.env.HUD_IT === '1';
const PLANE = 'hudproj';
const OFFSET = 650;
const only = (process.env.HUD_TOOLS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const sh = (cmd, args, input) => spawnSync(cmd, args, { encoding: 'utf8', input });

/** Per engine: write one record through the project's own login, and count records. */
const WRITE = {
  mongo: {
    write: (tool, url) => sh('docker', ['exec', '-i', tool.container, 'mongosh', '--quiet', url, '--eval', 'db.things.insertOne({ n: 1 }); print("ok")']),
    count: (tool, url) => Number(sh('docker', ['exec', '-i', tool.container, 'mongosh', '--quiet', url, '--eval', 'print(db.things.countDocuments())']).stdout.trim()),
    other: (tool, url, otherDb) => sh('docker', ['exec', '-i', tool.container, 'mongosh', '--quiet', url, '--eval', `db.getSiblingDB("${otherDb}").things.insertOne({ n: 1 })`]),
  },
  postgres: {
    write: (tool, url) => sh('docker', ['exec', '-i', tool.container, 'psql', '-v', 'ON_ERROR_STOP=1', url, '-c', 'CREATE TABLE things (n int); INSERT INTO things VALUES (1);']),
    count: (tool, url) => Number(sh('docker', ['exec', '-i', tool.container, 'psql', '-tA', url, '-c', 'SELECT count(*) FROM things']).stdout.trim()),
    other: (tool, url, otherDb) => sh('docker', ['exec', '-i', tool.container, 'psql', '-v', 'ON_ERROR_STOP=1', url.replace(/\/[^/]+$/, `/${otherDb}`), '-c', 'SELECT 1']),
  },
  couchdb: {
    write: (tool, url) => sh('docker', ['exec', '-i', tool.container, 'curl', '-fsS', '-X', 'POST', '-H', 'Content-Type: application/json', '-d', '{"n":1}', url]),
    count: (tool, url) => Number(/"doc_count":(\d+)/.exec(sh('docker', ['exec', '-i', tool.container, 'curl', '-fsS', url]).stdout)?.[1]),
    other: (tool, url, otherDb) => sh('docker', ['exec', '-i', tool.container, 'curl', '-fsS', url.replace(/\/[^/]+$/, `/${otherDb}`)]),
  },
  // A hypertable, so the saved copy has to carry Timescale's own catalog too.
  timescaledb: {
    write: (tool, url) => sh('docker', ['exec', '-i', tool.container, 'psql', '-v', 'ON_ERROR_STOP=1', url, '-c',
      "CREATE TABLE things (t timestamptz NOT NULL, n int); SELECT create_hypertable('things', by_range('t')); INSERT INTO things VALUES (now(), 1);"]),
    count: (tool, url) => Number(sh('docker', ['exec', '-i', tool.container, 'psql', '-tA', url, '-c', 'SELECT count(*) FROM things']).stdout.trim()),
    other: (tool, url, otherDb) => sh('docker', ['exec', '-i', tool.container, 'psql', '-v', 'ON_ERROR_STOP=1', url.replace(/\/[^/]+$/, `/${otherDb}`), '-c', 'SELECT 1']),
  },
  // A vector column, so the saved copy has to bring the extension's type back.
  pgvector: {
    write: (tool, url) => sh('docker', ['exec', '-i', tool.container, 'psql', '-v', 'ON_ERROR_STOP=1', url, '-c',
      "CREATE TABLE things (id int, embedding vector(3)); INSERT INTO things VALUES (1, '[1,2,3]');"]),
    count: (tool, url) => Number(sh('docker', ['exec', '-i', tool.container, 'psql', '-tA', url, '-c', "SELECT count(*) FROM things WHERE embedding <-> '[1,2,3]' = 0"]).stdout.trim()),
    other: (tool, url, otherDb) => sh('docker', ['exec', '-i', tool.container, 'psql', '-v', 'ON_ERROR_STOP=1', url.replace(/\/[^/]+$/, `/${otherDb}`), '-c', 'SELECT 1']),
  },
  // Temporal's namespaces: a workflow started with no worker stays Running, which is enough to count.
  temporal: (() => {
    const t = (tool, args) => sh('docker', ['exec', tool.container, 'temporal', ...args, '--address', `127.0.0.1:${tool.port}`]);
    return {
      write: (tool, env) => t(tool, ['workflow', 'start', '-n', env.NAMESPACE, '--type', 'hud-check', '--task-queue', 'hud-check', '--workflow-id', 'hud-check-1']),
      count: (tool, env) => Number(/Total:\s*(\d+)/.exec(t(tool, ['workflow', 'count', '-n', env.NAMESPACE]).stdout)?.[1] ?? NaN),
    };
  })(),
  clickhouse: (() => {
    const run = (tool, url, query) => {
      const u = new URL(url);
      const native = tool.ports.find((p) => p.name === 'native').port;
      return sh('docker', ['exec', '-i', tool.container, 'clickhouse-client', '-h', '127.0.0.1', '--port', String(native),
        '-u', u.username, '--password', u.password, '-d', u.pathname.slice(1), '-n', '-q', query]);
    };
    return {
      write: (tool, url) => run(tool, url, 'CREATE TABLE things (n UInt32) ENGINE = MergeTree ORDER BY n; INSERT INTO things VALUES (1);'),
      count: (tool, url) => Number(run(tool, url, 'SELECT count() FROM things').stdout.trim()),
      other: (tool, url, otherDb) => run(tool, url, `CREATE TABLE ${otherDb}.x (n UInt32) ENGINE = Memory`),
    };
  })(),
  mysql: mysqlLike('mysql'),
  mariadb: mysqlLike('mariadb'),
};

/** MySQL and MariaDB: their clients take the URL's parts, not the URL. */
function mysqlLike(client) {
  const run = (tool, url, db, query) => {
    const u = new URL(url);
    return sh('docker', ['exec', '-i', tool.container, client, '--protocol=TCP', '-h', u.hostname, '-P', u.port,
      '-u', decodeURIComponent(u.username), `-p${decodeURIComponent(u.password)}`, '-N', '-B', db ?? u.pathname.slice(1), '-e', query]);
  };
  return {
    write: (tool, url) => run(tool, url, null, 'CREATE TABLE things (n int); INSERT INTO things VALUES (1);'),
    count: (tool, url) => Number(run(tool, url, null, 'SELECT COUNT(*) FROM things').stdout.trim()),
    other: (tool, url, otherDb) => run(tool, url, otherDb, 'SELECT 1'),
  };
}

// The newest version of each tool that keeps project databases, or every
// version with HUD_VERSIONS=all.
const every = process.env.HUD_VERSIONS === 'all';
const tools = catalog({ plane: PLANE, portOffset: OFFSET })
  .filter((t) => t.projects && (only.length === 0 || only.includes(t.kind)))
  .filter((t, i, all) => every || all.findIndex((other) => other.kind === t.kind) === i);

describe('project databases, on every tool that offers them', { skip: !enabled && 'set HUD_IT=1 to run (needs Docker)' }, () => {
  let root;
  let home;
  let config;
  const planeCompose = (...args) => sh('docker', ['compose', '-p', PLANE, '-f', join(home, 'compose.yaml'), ...args]);

  before(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'hud-projects-')));
    home = join(root, 'home');
    ({ config } = await prepareHome(home, { plane: PLANE, portOffset: OFFSET }));
  });
  after(() => {
    if (home && existsSync(join(home, 'compose.yaml'))) planeCompose('down', '-v');
    sh('docker', ['network', 'rm', PLANE]);
    if (root) rmSync(root, { recursive: true, force: true });
  });

  for (const tool of tools) {
    it(`${tool.id}: create, own, refuse, adopt, list, save, empty, load, remove`, async () => {
      assert.ok(WRITE[tool.kind], `test/projects.integration.test.js needs a WRITE entry for ${tool.kind}`);
      const io = WRITE[tool.kind];
      await ensureInstance(home, config, tool, { force: true });
      const folder = join(root, `${tool.kind}-site`, '.hud');
      const elsewhere = join(root, `${tool.kind}-copy`, '.hud');
      mkdirSync(join(folder, tool.kind), { recursive: true });

      // Without logins (Temporal's namespaces) a namespace belongs to a folder, and that is all.
      if (tool.projects.login === false) {
        const request = { tenant: 'site_a', password: '', key: '', dir: folder };
        assert.deepEqual(await projects.provision(tool, request), { status: 'created', owner: null, empty: true });
        assert.deepEqual(await projects.provision(tool, request), { status: 'ok', owner: folder, empty: true });
        const other = { ...request, dir: elsewhere };
        assert.deepEqual(await projects.provision(tool, other), { status: 'conflict', owner: folder, empty: null }, 'another folder is refused');
        assert.equal((await projects.provision(tool, { ...other, adopt: true })).status, 'adopted');
        assert.equal((await projects.provision(tool, request)).status, 'conflict', 'and from then on the first folder is the stranger');
        assert.equal((await projects.provision(tool, { ...request, adopt: true })).status, 'adopted');

        const env = projects.envValues(tool, 'site_a');
        assert.ok(Object.values(env).includes('site_a'), 'the project is told its own namespace');
        const wrote = io.write(tool, env);
        assert.equal(wrote.status, 0, wrote.stderr);
        let counted;
        for (let i = 0; i < 20; i += 1) {
          counted = (await projects.list(tool)).find((db) => db.name === 'site_a');
          if (counted?.objects >= 1) break;
          await new Promise((r) => setTimeout(r, 500));
        }
        assert.equal(counted.folder, folder);
        assert.equal(counted.objects, 1);
        assert.deepEqual(await projects.inspect(tool, 'site_a'), { exists: true, owner: folder, key: null, empty: false });
        assert.equal(io.count(tool, env), 1);
        await projects.remove(tool, 'site_a');
        assert.equal((await projects.inspect(tool, 'site_a')).exists, false);
        assert.equal(projects.keepsCopies(tool), tool.projects.archive !== null);
        planeCompose('rm', '--stop', '--force', '-v', tool.service);
        return;
      }

      const password = 'a1b2c3d4e5f6a7b8c9d0';
      const request = { tenant: 'site_a', password, key: keyOf(password), dir: folder };
      const url = projects.connectionString(tool, 'site_a', password);

      // Create, then recognise.
      assert.deepEqual(await projects.provision(tool, request), { status: 'created', owner: null, empty: true });
      assert.deepEqual(await projects.provision(tool, request), { status: 'ok', owner: folder, empty: true });
      // The same login from another folder moves; a stranger is refused; adopt takes it.
      assert.equal((await projects.provision(tool, { ...request, dir: elsewhere })).status, 'moved');
      assert.equal((await projects.provision(tool, request)).status, 'moved');
      const stranger = { tenant: 'site_a', password: 'ffff0000ffff0000ffff', key: keyOf('ffff0000ffff0000ffff'), dir: elsewhere };
      assert.deepEqual(await projects.provision(tool, stranger), { status: 'conflict', owner: folder, empty: null });
      assert.equal((await projects.provision(tool, { ...stranger, adopt: true })).status, 'adopted');
      // The adopting folder is now the owner: the old key from there resets it, from the old folder it conflicts.
      assert.equal((await projects.provision(tool, request)).status, 'conflict');
      assert.equal((await projects.provision(tool, { ...request, dir: elsewhere })).status, 'reset');
      assert.equal((await projects.provision(tool, request)).status, 'moved', 'and the original folder takes it back');

      // The project's own login writes; it reaches nothing else.
      const wrote = io.write(tool, url);
      assert.equal(wrote.status, 0, wrote.stderr);
      assert.equal(io.count(tool, url), 1);
      await projects.provision(tool, { tenant: 'site_b', password: 'bbbbbbbbbbbbbbbbbbbb', key: keyOf('bbbbbbbbbbbbbbbbbbbb'), dir: join(root, 'b', '.hud') });
      assert.notEqual(io.other(tool, url, 'site_b').status, 0, 'a login reaches its own database and nothing else');

      assert.deepEqual(await projects.inspect(tool, 'site_a'), { exists: true, owner: folder, key: keyOf(password), empty: false });
      assert.deepEqual(await projects.inspect(tool, 'nobody'), { exists: false, owner: null, key: null, empty: true });
      // Statistics can lag a moment behind a write.
      let listed;
      for (let i = 0; i < 20; i += 1) {
        listed = (await projects.list(tool)).find((db) => db.name === 'site_a');
        if (listed?.objects >= 1) break;
        await new Promise((r) => setTimeout(r, 500));
      }
      assert.equal(listed.folder, folder);
      assert.ok(listed.objects >= 1 && listed.bytes > 0, JSON.stringify(listed));

      // Save, empty, load: the data comes back.
      const archive = projects.archivePath(folder, tool);
      const bytes = await projects.save(tool, 'site_a', archive);
      assert.ok(bytes > 0 && statSync(archive).size === bytes);
      await projects.remove(tool, 'site_a');
      assert.equal((await projects.provision(tool, request)).empty, true, 'a fresh, empty database');
      await projects.load(tool, 'site_a', archive);
      assert.equal(io.count(tool, url), 1, 'the saved copy loads back');
      assert.equal((await projects.inspect(tool, 'site_a')).owner, folder, 'and the database still knows its folder');

      // The same saved copy loads under another project's name, for that project's login.
      const c = { tenant: 'site_c', password: 'cccccccccccccccccccc', key: keyOf('cccccccccccccccccccc'), dir: join(root, 'c', '.hud') };
      await projects.provision(tool, c);
      await projects.load(tool, 'site_c', archive);
      assert.equal(io.count(tool, projects.connectionString(tool, 'site_c', c.password)), 1, 'it loads under another name');
      assert.equal((await projects.inspect(tool, 'site_c')).owner, c.dir, 'and belongs to that project');
      await projects.remove(tool, 'site_c');

      // A load that fails leaves the database empty and the login in place.
      const broken = join(folder, tool.kind, 'broken');
      sh('sh', ['-c', `printf 'not an archive' > "${broken}"`]);
      await projects.remove(tool, 'site_a');
      await projects.provision(tool, request);
      await assert.rejects(() => projects.load(tool, 'site_a', broken));
      assert.deepEqual(await projects.inspect(tool, 'site_a'), { exists: true, owner: folder, key: keyOf(password), empty: true });

      await projects.remove(tool, 'site_a');
      await projects.remove(tool, 'site_b');
      assert.equal((await projects.inspect(tool, 'site_a')).exists, false);
      planeCompose('rm', '--stop', '--force', '-v', tool.service);
    });
  }
});
