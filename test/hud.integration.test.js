import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { catalog } from '../src/core/catalog.js';
import { prepareHome } from '../src/core/plane.js';
import { startServer, writeRuntime } from '../src/server/index.js';

/**
 * The HUD server against real Docker: `HUD_IT=1 node --test test/hud.integration.test.js`
 *
 * It builds its own plane ("hudui", ports +800, its own home) and removes it
 * afterwards. It needs the images of every tool in the catalog except
 * MongoDB 6 and 8, and takes about a minute.
 */

const enabled = process.env.HUD_IT === '1';
const PLANE = 'hudui';
const OFFSET = 800;
const sh = (cmd, args, options = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...options });

describe('the HUD server against a real plane', { skip: !enabled && 'set HUD_IT=1 to run (needs Docker)' }, () => {
  let root;
  let home;
  let server;
  let origin;

  const api = async (method, path, body, headers = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.port}${path}`, {
      method,
      headers: {
        ...(method === 'GET' ? {} : { origin, 'content-type': 'application/json' }),
        ...headers,
      },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
    return { status: response.status, body: await response.json() };
  };
  const state = async () => (await api('GET', '/api/state')).body;
  const tool = async (id) => (await state()).tools.find((t) => t.id === id);

  /** Start something through the API and wait for its job to end. */
  const act = async (method, path, body) => {
    const started = await api(method, path, body);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    for (let attempt = 0; attempt < 300; attempt += 1) {
      const job = (await state()).jobs.find((j) => j.id === started.body.job.id);
      if (job && job.status !== 'running') return job;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`job for ${path} did not finish`);
  };

  const volumes = () => sh('docker', ['volume', 'ls', '-q']).stdout.split('\n');
  const planeCompose = (...args) => sh('docker', ['compose', '-p', PLANE, '-f', join(home, 'compose.yaml'), ...args]);

  before(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'hud-ui-')));
    home = join(root, 'home');
    // No `hud init`: a machine is set up by starting the HUD.
    await prepareHome(home, { plane: PLANE, portOffset: OFFSET });
    server = await startServer({ home, port: 0, uiDir: join(root, 'no-ui') });
    origin = `http://hud.localhost:${server.port}`;
  });

  after(async () => {
    await server?.close();
    if (home && existsSync(join(home, 'compose.yaml'))) planeCompose('down', '-v');
    sh('docker', ['network', 'rm', PLANE]);
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it('obeys only its own page', async () => {
    // fetch() will not send a made-up Host header, so this one request is built by hand.
    const viaOtherName = await new Promise((resolve, reject) => {
      request(
        { host: '127.0.0.1', port: server.port, path: '/api/state', headers: { host: 'evil.example' } },
        (res) => resolve(res.statusCode),
      )
        .on('error', reject)
        .end();
    });
    assert.equal(viaOtherName, 403);
    assert.equal((await api('POST', '/api/tools/redis-7/start', {}, { origin: 'http://evil.example' })).status, 403);
    const noOrigin = await fetch(`http://127.0.0.1:${server.port}/api/tools/redis-7/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(noOrigin.status, 403);
    assert.equal((await api('POST', '/api/tools/redis-7/start', {}, { 'content-type': 'text/plain' })).status, 415);
    assert.equal((await tool('redis-7')).state, 'absent', 'none of those started anything');
  });

  it('sets the machine up by itself: the shared network exists once Docker has been read', async () => {
    await state();
    assert.equal(sh('docker', ['network', 'inspect', '-f', '{{.Name}}', PLANE]).stdout.trim(), PLANE);
    assert.ok(existsSync(join(home, 'compose.yaml')));
  });

  it('lists every tool, not yet provisioned', async () => {
    const s = await state();
    assert.equal(s.docker.ok, true);
    assert.equal(s.plane.name, PLANE);
    // Every instance of every tool file, in the catalog's order.
    assert.deepEqual(
      s.tools.map((t) => [t.id, t.state]),
      catalog({ plane: PLANE, portOffset: OFFSET }).map((t) => [t.id, 'absent']),
    );
    // What the page needs to draw one card per tool with a version selector,
    // a logo, and a place in the taxonomy.
    const facts = (id) => {
      const t = s.tools.find((found) => found.id === id);
      return [t.kind, t.title, t.version, t.category, t.model, t.logo];
    };
    assert.deepEqual(facts('mongo-8'), ['mongo', 'MongoDB', '8', 'databases', 'document', '/api/catalog/logo/mongo.svg']);
    assert.deepEqual(facts('postgres-16'), ['postgres', 'PostgreSQL', '16', 'databases', 'relational', '/api/catalog/logo/postgres.svg']);
    assert.deepEqual(facts('temporal'), ['temporal', 'Temporal', null, 'platform', null, '/api/catalog/logo/temporal.svg']);
    assert.deepEqual(s.taxonomy.categories.map((c) => c.key).slice(0, 2), ['databases', 'caches']);
    assert.equal(s.repo.url, 'https://github.com/Frozen-Crow/local.hud');
    assert.deepEqual(s.catalog, { syncedAt: null, problems: [], syncing: false });
    const logo = await fetch(`http://127.0.0.1:${server.port}/api/catalog/logo/mongo.svg`);
    assert.equal(logo.headers.get('content-type'), 'image/svg+xml');
    assert.match(logo.headers.get('content-security-policy'), /default-src 'none'/);
    assert.equal((await api('GET', '/api/docs')).body.pages[0].slug, 'overview');
    assert.match((await api('GET', '/api/docs/add-a-tool')).body.markdown, /^# The catalog/);
    assert.equal((await api('GET', '/api/docs/nope')).status, 400);
    const mongo = s.tools.find((t) => t.id === 'mongo-7');
    assert.equal(mongo.name, 'MongoDB 7');
    assert.equal(mongo.keepsData, true);
    assert.equal(mongo.hasDatabases, true);
    assert.match(mongo.usage.compose, new RegExp(`version: "7"[\\s\\S]*\\n  ${PLANE}:\\n    external: true$`));
    assert.match(s.tools.find((t) => t.id === 'mail').usage.compose, new RegExp(`MAIL_HOST: mail\\.${PLANE}\\.localhost\\n      MAIL_PORT: "${10025 + OFFSET}"`));
    assert.equal((await api('GET', '/api/ping')).body.name, 'local.hud');
    assert.equal((await api('GET', '/api/nope')).status, 404);
    assert.equal((await api('POST', '/api/tools/nope/start')).status, 400);
    assert.equal((await api('POST', '/api/tools/redis-7/explode')).status, 400);
  });

  it('answers a page that has not been built with instructions, not a blank screen', async () => {
    const page = await fetch(`http://127.0.0.1:${server.port}/`);
    assert.equal(page.status, 503);
    assert.match(await page.text(), /npm run build/);
  });

  it('provisions, stops, starts and removes a tool, keeping its data until asked to delete it', async () => {
    const started = await act('POST', '/api/tools/redis-7/start');
    assert.equal(started.status, 'done', started.message);
    let redis = await tool('redis-7');
    assert.equal(redis.state, 'running', 'the job ends together with the state it caused');
    assert.equal(redis.connect[0].value, `redis://redis-7.${PLANE}.localhost:${6307 + OFFSET}/0`);

    const busy = api('POST', '/api/tools/redis-7/restart');
    const second = await api('POST', '/api/tools/redis-7/stop');
    assert.equal((await busy).status, 200);
    assert.equal(second.status, 400);
    assert.match(second.body.error, /redis-7 is busy \(restart\)/);
    for (let i = 0; i < 120 && (await tool('redis-7')).busy; i += 1) await new Promise((r) => setTimeout(r, 250));

    assert.equal((await act('POST', '/api/tools/redis-7/stop')).status, 'done');
    assert.equal((await tool('redis-7')).state, 'stopped');
    assert.equal((await act('POST', '/api/tools/redis-7/start')).status, 'done');
    assert.equal((await tool('redis-7')).state, 'running');

    assert.equal((await act('POST', '/api/tools/redis-7/remove')).status, 'done');
    assert.equal((await tool('redis-7')).state, 'absent');
    assert.ok(volumes().includes(`${PLANE}_redis-7-data`), 'removing a tool keeps its data');

    assert.equal((await act('POST', '/api/tools/redis-7/purge')).status, 'done');
    assert.ok(!volumes().includes(`${PLANE}_redis-7-data`));
  });

  it('reports usage and logs for a running tool', async () => {
    assert.equal((await act('POST', '/api/tools/temporal/start')).status, 'done');
    let temporal;
    for (let i = 0; i < 60; i += 1) {
      temporal = await tool('temporal');
      if (temporal.memory) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    assert.ok(temporal.memory.used > 1_000_000, 'memory in bytes');
    assert.equal(typeof temporal.cpu, 'number');
    assert.ok(Date.parse(temporal.startedAt) > Date.now() - 600_000);

    const ui = await fetch(temporal.connect.find((c) => c.link).value);
    assert.equal(ui.status, 200, 'its web UI answers on its own hostname');

    const logs = await api('GET', '/api/tools/temporal/logs?lines=50');
    assert.equal(logs.status, 200);
    assert.ok(logs.body.logs.length > 0);
    assert.equal((await api('GET', '/api/tools/mail/logs')).status, 400, 'a tool that never ran has no logs');
  });

  it('starts the mail catcher and PostgreSQL, and reveals a password only from the running instance', async () => {
    assert.equal((await act('POST', '/api/tools/mail/start')).status, 'done');
    assert.equal((await tool('mail')).state, 'running');

    const hidden = (await tool('postgres-16')).connect.find((c) => c.secret);
    assert.match(hidden.value, /hud:\*{8}@/);
    assert.equal((await api('GET', '/api/tools/postgres-16/connect')).status, 400, 'not running yet');

    assert.equal((await act('POST', '/api/tools/postgres-16/start')).status, 'done');
    const revealed = (await api('GET', '/api/tools/postgres-16/connect')).body.connect.find((c) => c.secret).value;
    const password = /hud:([0-9a-f]+)@/.exec(revealed)?.[1];
    assert.ok(password);
    const port = String(54316 + OFFSET);
    const query = sh('docker', [
      'exec', '-e', `PGPASSWORD=${password}`, `${PLANE}-postgres-16`,
      'psql', '-h', `postgres-16.${PLANE}.localhost`, '-p', port, '-U', 'hud', '-d', 'hud', '-Atc', 'select 1',
    ]);
    assert.equal(query.stdout.trim(), '1', query.stderr);
    assert.ok(!JSON.stringify(await state()).includes(password), 'the state stream never carries a password');
  });

  it('creates, lists, saves and deletes a project database on MongoDB', async () => {
    assert.equal((await act('POST', '/api/tools/mongo-7/start')).status, 'done');
    assert.equal((await api('POST', '/api/tools/mongo-7/databases', { name: 'Bad Name' })).status, 400);
    assert.equal((await api('POST', '/api/tools/mongo-7/databases', { name: 'admin' })).status, 400);
    assert.equal((await api('POST', '/api/tools/redis-7/databases', { name: 'x' })).status, 400);

    const folder = join(root, 'site-a', '.hud');
    const created = await act('POST', '/api/tools/mongo-7/databases', { name: 'site_a', folder });
    assert.equal(created.status, 'done', created.message);
    assert.ok(existsSync(join(folder, 'mongo', 'tenant.json')));

    const { uri } = (await api('GET', '/api/tools/mongo-7/databases/site_a/uri')).body;
    assert.match(uri, new RegExp(`^mongodb://site_a:[0-9a-f]+@mongo-7\\.${PLANE}\\.localhost:${27107 + OFFSET}/site_a`));
    const insert = sh('docker', ['exec', '-e', 'URI', `${PLANE}-mongo-7`, 'bash', '-c',
      'mongosh --quiet "$URI" --eval "db.orders.insertMany([{n:1},{n:2}]); print(db.orders.countDocuments({}))"'],
      { env: { ...process.env, URI: uri } });
    assert.equal(insert.stdout.trim(), '2', insert.stderr);

    const empty = await act('POST', '/api/tools/mongo-7/databases', { name: 'site_b' });
    assert.equal(empty.status, 'done', 'without a folder it gets one in hud\'s home');
    assert.ok(existsSync(join(home, 'databases', 'site_b', 'mongo', 'tenant.json')));
    assert.equal((await act('POST', '/api/tools/mongo-7/databases/site_b/save')).status, 'failed', 'nothing to save');

    const saved = await act('POST', '/api/tools/mongo-7/databases/site_a/save');
    assert.equal(saved.status, 'done', saved.message);
    const listed = (await state()).databases['mongo-7'];
    assert.deepEqual(listed.map((db) => db.name), ['site_a', 'site_b']);
    const a = listed[0];
    assert.equal(a.objects, 2);
    assert.equal(a.folder, folder);
    assert.ok(a.savedBytes > 0 && a.savedAt > Date.now() - 60_000);
    assert.equal(listed[1].savedAt, null);

    const taken = await act('POST', '/api/tools/mongo-7/databases', { name: 'site_a', folder: join(root, 'elsewhere', '.hud') });
    assert.equal(taken.status, 'failed');
    assert.match(taken.message, /already exists .* belongs to/);

    assert.equal((await act('DELETE', '/api/tools/mongo-7/databases/site_b')).status, 'done');
    assert.deepEqual((await state()).databases['mongo-7'].map((db) => db.name), ['site_a']);
    assert.equal((await act('DELETE', '/api/tools/mongo-7/databases/site_b')).status, 'failed', 'it is gone');
    assert.ok(existsSync(join(folder, 'mongo', 'current.archive.gz')), 'the saved copy stays with the project');
  });

  it('streams the state to a page and tells it when something changes', async () => {
    const response = await fetch(`http://127.0.0.1:${server.port}/api/events`);
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const reader = response.body.getReader();
    const seen = [];
    let buffer = '';
    const next = async (accept) => {
      for (;;) {
        // One whole event at a time: a `retry:` or heartbeat event is complete long before a large state is.
        const end = buffer.indexOf('\n\n');
        if (end !== -1) {
          const event = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const match = /^data: (.*)$/m.exec(event);
          if (!match) continue;
          const s = JSON.parse(match[1]);
          seen.push(s);
          if (accept(s)) return s;
          continue;
        }
        const { value, done } = await reader.read();
        if (done) throw new Error('the stream ended');
        buffer += new TextDecoder().decode(value);
      }
    };
    const first = await next(() => true);
    assert.equal(first.tools.find((t) => t.id === 'mail').state, 'running', 'the first message is already current');

    const stopping = api('POST', '/api/tools/mail/stop');
    await next((s) => s.tools.find((t) => t.id === 'mail').busy === 'stop');
    const ended = await next((s) => s.jobs[0].title === 'Stop Mail catcher' && s.jobs[0].status === 'done');
    assert.equal(ended.tools.find((t) => t.id === 'mail').state, 'stopped');
    assert.equal((await stopping).status, 200);
    await reader.cancel();
  });
  it('starts a tool that keeps its data on another after that one, with a database of its own there, and drops it on delete', async () => {
    const before = await tool('unleash-8');
    assert.deepEqual(before.needs, [{ id: 'postgres-18', database: 'hud_unleash_8' }]);
    assert.ok((await tool('postgres-18')).usedBy.includes('unleash-8'), 'PostgreSQL 18 knows Unleash keeps its data there');

    const started = await act('POST', '/api/tools/unleash-8/start');
    assert.equal(started.status, 'done', started.message);
    assert.equal((await tool('postgres-18')).state, 'running', 'PostgreSQL 18 was started first');
    const folder = join(home, 'tools', 'unleash-8');
    assert.match(readFileSync(join(folder, 'env'), 'utf8'), new RegExp(`^DATABASE_URL=postgres://hud_unleash_8:[0-9a-f]+@postgres-18\\.${PLANE}\\.localhost:${54318 + OFFSET}/hud_unleash_8$`, 'm'));
    // Its database is listed on PostgreSQL, owned by the tool's folder, and has Unleash's tables in it.
    const listed = (await state()).databases['postgres-18'].find((db) => db.name === 'hud_unleash_8');
    assert.equal(listed.folder, folder);
    const health = await fetch(`http://127.0.0.1:${14208 + OFFSET}/health`);
    assert.equal(health.status, 200, 'Unleash answers, so it reached its database');
    // Starting again finds everything in place.
    assert.equal((await act('POST', '/api/tools/unleash-8/start')).status, 'done');

    const deleted = await act('POST', '/api/tools/unleash-8/purge');
    assert.equal(deleted.status, 'done', deleted.message);
    assert.equal((await state()).databases['postgres-18']?.some((db) => db.name === 'hud_unleash_8') ?? false, false, 'its database went with it');
    assert.equal(existsSync(folder), false);
    assert.equal((await tool('postgres-18')).state, 'running', 'PostgreSQL itself is left alone');
  });

  it('adopts a database from a container a project ran itself, copying and checking it, never changing the source', async () => {
    const SRC_MONGO = `${PLANE}-src-mongo`;
    const SRC_PG = `${PLANE}-src-pg`;
    const until = (check) => { for (let i = 0; i < 60; i += 1) { if (check()) return; spawnSync('sleep', ['1']); } throw new Error('the source did not start'); };
    try {
      // Two containers a project could have run: MongoDB with a root login from its environment, PostgreSQL with a view.
      sh('docker', ['run', '-d', '--name', SRC_MONGO, '-e', 'MONGO_INITDB_ROOT_USERNAME=admin', '-e', 'MONGO_INITDB_ROOT_PASSWORD=not-a-real-secret', 'mongo:8']);
      sh('docker', ['run', '-d', '--name', SRC_PG, '-e', 'POSTGRES_PASSWORD=not-a-real-secret', 'postgres:16-alpine']);
      const mongo = (js) => sh('docker', ['exec', SRC_MONGO, 'mongosh', '--quiet', '-u', 'admin', '-p', 'not-a-real-secret', '--authenticationDatabase', 'admin', 'shop', '--eval', js]);
      const pg = (q) => sh('docker', ['exec', SRC_PG, 'psql', '-U', 'postgres', '-tAc', q, 'shop']);
      until(() => mongo('db.runCommand({ ping: 1 }).ok').stdout.trim() === '1');
      mongo('db.orders.insertMany([{ n: 1 }, { n: 2 }, { n: 3 }]); db.users.insertOne({ name: "a" }); db.createView("big", "orders", [{ $match: { n: { $gt: 1 } } }]); db.getSiblingDB("other").x.insertOne({})');
      until(() => sh('docker', ['exec', SRC_PG, 'pg_isready', '-U', 'postgres']).status === 0 && sh('docker', ['exec', SRC_PG, 'psql', '-U', 'postgres', '-c', 'CREATE DATABASE shop']).status === 0);
      assert.equal(pg('CREATE TABLE items (id int); INSERT INTO items SELECT generate_series(1, 5); CREATE TABLE tags (t text); INSERT INTO tags VALUES (\'x\'); CREATE VIEW few AS SELECT * FROM items WHERE id < 3;').status, 0);

      // What is in them, read only.
      const seen = await api('POST', `/api/containers/${SRC_MONGO}/databases`, {});
      assert.equal(seen.status, 200, JSON.stringify(seen.body));
      assert.equal(seen.body.kind, 'mongo');
      assert.equal(seen.body.suggested, 'mongo-8');
      assert.deepEqual(seen.body.databases.map((db) => [db.name, db.objects]), [['other', 1], ['shop', 4]], 'a view is not counted twice');
      const seenPg = await api('POST', `/api/containers/${SRC_PG}/databases`, {});
      assert.equal(seenPg.body.suggested, 'postgres-16');
      assert.deepEqual(seenPg.body.databases.map((db) => [db.name, db.objects]), [['shop', 6]]);
      assert.equal((await api('POST', `/api/containers/${PLANE}-mongo-8/databases`, {})).status, 400, "hud's own tools are not adopted");
      assert.equal((await api('POST', '/api/containers/no-such-container/databases', {})).status, 400);

      // Adopt each into a project folder.
      for (const [container, kind, folderName, expected] of [[SRC_MONGO, 'mongo', 'site-x', 4], [SRC_PG, 'postgres', 'site-y', 6]]) {
        const folder = join(root, folderName, '.hud');
        const done = await act('POST', '/api/adopt', { container, database: 'shop', folder });
        assert.equal(done.status, 'done', done.message);
        assert.match(done.message, new RegExp(`Adopted shop \\(${expected} `));
        assert.match(done.message, new RegExp(`as ${folderName.replace('-', '_')} on`), 'named the way Docker Compose names the project');
        assert.ok(existsSync(join(folder, 'env')) && existsSync(join(folder, kind, 'tenant.json')));
        assert.ok(readdirSync(join(home, 'backups')).some((f) => f.startsWith(`${container}-shop-`)), 'a backup is kept');
        const again = await act('POST', '/api/adopt', { container, database: 'shop', folder });
        assert.equal(again.status, 'failed');
        assert.match(again.message, /already has data/);
      }
      // The copy is the project's to use with its own login, and the sources are unchanged.
      const uri = readFileSync(join(root, 'site-x', '.hud', 'env'), 'utf8').match(/^MONGO_URI=(.*)$/m)[1];
      const counted = sh('docker', ['exec', '-e', `URI=${uri}`, `${PLANE}-mongo-8`, 'sh', '-c', 'mongosh --quiet "$URI" --eval "print(db.orders.countDocuments() + \' \' + db.big.countDocuments())"']);
      assert.equal(counted.stdout.trim(), '3 2', 'the view came across as a view');
      assert.equal(mongo('print(db.orders.countDocuments())').stdout.trim(), '3');
      assert.equal(sh('docker', ['inspect', '-f', '{{.State.Running}}', SRC_PG]).stdout.trim(), 'true');
    } finally {
      sh('docker', ['rm', '-f', '-v', SRC_MONGO, SRC_PG]);
    }
  });

  it('serves agents over MCP, acting through this HUD', async () => {
    // `hud mcp` finds the HUD of its home the way `hud` does.
    writeRuntime(home, server.port);
    const child = spawn(process.execPath, [fileURLToPath(new URL('../index.js', import.meta.url)), 'mcp'], {
      env: { ...process.env, HUD_HOME: home, HUD_NO_OPEN: '1' },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const answers = new Map();
    createInterface({ input: child.stdout }).on('line', (line) => {
      const message = JSON.parse(line);
      if (message.id !== undefined) answers.set(message.id, message);
    });
    let id = 0;
    const ask = async (method, params) => {
      const mine = (id += 1);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: mine, method, params })}\n`);
      for (let i = 0; i < 1200 && !answers.has(mine); i += 1) await new Promise((r) => setTimeout(r, 50));
      return answers.get(mine);
    };
    const call = async (name, args = {}) => (await ask('tools/call', { name, arguments: args })).result;
    try {
      assert.equal((await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'it', version: '0' } })).result.serverInfo.name, 'local.hud');
      assert.ok((await ask('tools/list')).result.tools.some((t) => t.name === 'start_tool'));
      assert.match((await call('hud_status')).content[0].text, new RegExp(`plane "${PLANE}"`));

      const started = await call('start_tool', { tool: 'redis', version: '7' });
      assert.equal(started.isError, false, started.content[0].text);
      assert.match(started.content[0].text, new RegExp(`redis://redis-7\\.${PLANE}\\.localhost:${6307 + OFFSET}/0`));
      assert.equal((await tool('redis-7')).state, 'running', 'it really runs');
      assert.ok((await state()).jobs.some((job) => job.title === 'Start Redis 7'), 'and the page sees it in Activity');
      assert.match((await call('tool_logs', { tool: 'redis-7', lines: 20 })).content[0].text, /Ready to accept connections/i);
      assert.equal((await call('remove_tool', { tool: 'redis-7' })).isError, false);
      assert.equal((await tool('redis-7')).state, 'absent');
    } finally {
      child.stdin.end();
      await new Promise((resolve) => child.once('exit', resolve));
      sh('docker', ['volume', 'rm', '-f', `${PLANE}_redis-7-data`]);
    }
  });
});
