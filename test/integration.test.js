import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * The whole loop against real Docker: `HUD_IT=1 node --test test/integration.test.js`
 *
 * It builds its own plane ("hudit", ports +700, its own HUD_HOME) and removes
 * it afterwards, so it can run on a machine where the real plane is in use.
 * It needs the mongo:7 image and takes about a minute.
 */

const enabled = process.env.HUD_IT === '1';
const BIN = fileURLToPath(new URL('../index.js', import.meta.url));
const PLANE = 'hudit';
const CONTAINER = `${PLANE}-mongo-7`;
const PORT = 27107 + 700;

let root; // everything the suite writes lives under here
let home;
const sh = (cmd, args, options = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...options });

function hud(args, { env = {}, cwd = root } = {}) {
  const result = sh(process.execPath, [BIN, ...args], {
    cwd,
    env: { ...process.env, HUD_HOME: home, ...env },
  });
  const messages = result.stdout
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line));
  return { ...result, messages, text: messages.map((m) => m.message).join('\n') };
}

/** Call the provider the way Compose does, with HUD_FOLDER standing in for Compose's answer. */
const provider = (command, folder, project, env = {}) =>
  hud(['compose', `--project-name=${project}`, command, '--engine=mongo', '--version=7', 'mongodb'], {
    env: { HUD_FOLDER: folder, ...env },
  });

const envFile = (folder) =>
  Object.fromEntries(
    readFileSync(join(folder, 'env'), 'utf8')
      .split('\n')
      .filter((line) => /^[A-Z_]+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );

/** Run mongosh inside the plane with the project's own connection string. */
function asProject(folder, script) {
  const result = sh(
    'docker',
    ['exec', '-e', 'URI', CONTAINER, 'bash', '-c', 'mongosh --quiet "$URI" --eval "$0"', script],
    { env: { ...process.env, URI: envFile(folder).MONGODB_URI } },
  );
  return (result.stdout + result.stderr).trim();
}

function asRoot(script) {
  const login = `mongosh --quiet --port ${PORT} -u hud -p "$(cat /data/configdb/hud-root-password)" --authenticationDatabase admin`;
  return sh('docker', ['exec', CONTAINER, 'bash', '-c', `${login} --eval "$0"`, script]).stdout.trim();
}

const planeCompose = (...args) =>
  sh('docker', ['compose', '-p', PLANE, '-f', join(home, 'compose.yaml'), ...args]);
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const archiveOf = (folder) => join(folder, 'mongo', 'current.archive.gz');

describe('hud against a real plane', { skip: !enabled && 'set HUD_IT=1 to run (needs Docker)' }, () => {
  let a; // the main project folder used across the scenario

  before(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'hud-it-')));
    home = join(root, 'home');
    a = join(root, 'site-a', '.hud');
    const init = hud(['init', '--plane', PLANE, '--port-offset', '700']);
    assert.equal(init.status, 0, init.stderr);
  });

  after(() => {
    if (existsSync(join(home, 'compose.yaml'))) planeCompose('down', '-v');
    sh('docker', ['network', 'rm', PLANE]);
    rmSync(root, { recursive: true, force: true });
  });

  it('init writes no secret, creates the network, and is safe to repeat', () => {
    assert.deepEqual(readdirSync(home).sort(), ['compose.yaml', 'config.json']);
    assert.equal(sh('docker', ['network', 'inspect', '-f', '{{.Name}}', PLANE]).stdout.trim(), PLANE);
    const again = hud(['init']);
    assert.equal(again.status, 0);
    assert.match(again.stdout, /already there/);
    assert.match(again.stdout, /unchanged/);
    const other = hud(['init', '--plane', 'something-else']);
    assert.equal(other.status, 1, 'one home holds one plane');
  });

  it('up starts the instance, creates the login, and fills the folder', () => {
    const up = provider('up', a, 'site-a');
    assert.equal(up.status, 0, up.text);
    assert.match(up.text, /database site_a ready on mongo-7/);

    const uri = envFile(a).MONGODB_URI;
    assert.match(uri, new RegExp(`^mongodb://site_a:[0-9a-f]+@mongo-7\\.${PLANE}\\.localhost:${PORT}/site_a\\?replicaSet=`));
    assert.equal(envFile(a).MONGODB_URL, uri);
    assert.deepEqual(
      up.messages.filter((m) => m.type === 'setenv').map((m) => m.message),
      [`URI=${uri}`, `URL=${uri}`],
    );
    assert.match(readFileSync(join(a, '.gitignore'), 'utf8'), /^\*$/m);
    assert.equal(statSync(join(a, 'mongo', 'tenant.json')).mode & 0o777, 0o600);
    assert.equal(statSync(join(a, 'env')).mode & 0o777, 0o600);
  });

  it('the root password stays inside the instance', () => {
    const inspect = sh('docker', ['inspect', '-f', '{{json .Config.Env}}', CONTAINER]).stdout;
    assert.ok(!/ROOT_PASSWORD=/.test(inspect));
    assert.match(inspect, /MONGO_INITDB_ROOT_PASSWORD_FILE=/);
  });

  it("a project's login reaches its own database and no other", () => {
    assert.match(
      asProject(a, 'db.orders.insertMany([{n:1},{n:2},{n:3}]); db.orders.createIndex({n:1}); print("orders", db.orders.countDocuments({}))'),
      /orders 3/,
    );
    assert.match(
      asProject(a, 'try { db.getSiblingDB("other").x.insertOne({}); print("allowed") } catch (e) { print(e.codeName) }'),
      /Unauthorized/,
    );
    // Sessions and transactions need the replica set.
    assert.match(
      asProject(a, 'const s = db.getMongo().startSession(); s.startTransaction(); s.getDatabase("site_a").audit.insertOne({t:1}); s.commitTransaction(); print("committed")'),
      /committed/,
    );
  });

  it('down saves the database into the folder; stop does the same', () => {
    const down = provider('down', a, 'site-a');
    assert.equal(down.status, 0);
    assert.match(down.text, /saved database site_a to \.hud\/mongo\/current\.archive\.gz/);
    assert.ok(statSync(archiveOf(a)).size > 0);
    assert.equal(statSync(archiveOf(a)).mode & 0o777, 0o600);

    const stop = provider('stop', a, 'site-a');
    assert.equal(stop.status, 0);
    assert.match(stop.text, /saved database site_a/);
  });

  it('up loads the archive after the plane and its volumes are destroyed', () => {
    assert.equal(planeCompose('down', '-v').status, 0);
    const up = provider('up', a, 'site-a');
    assert.equal(up.status, 0, up.text);
    assert.match(up.text, /loaded \.hud\/mongo\/current\.archive\.gz into mongo-7 as database site_a/);
    assert.match(asProject(a, 'print("orders", db.orders.countDocuments({}), "indexes", db.orders.getIndexes().length)'), /orders 3 indexes 2/);
  });

  it('up does not load the archive into a database that has data', () => {
    asProject(a, 'db.orders.insertOne({n:4})');
    const up = provider('up', a, 'site-a');
    assert.match(up.text, /database site_a ready/);
    assert.ok(!/loaded/.test(up.text));
    assert.match(asProject(a, 'print("orders", db.orders.countDocuments({}))'), /orders 4/);
  });

  it('guard: an empty database never replaces the archive', () => {
    provider('down', a, 'site-a');
    const before = sha(archiveOf(a));
    asProject(a, 'db.getCollectionNames().forEach((c) => db[c].drop())');
    const down = provider('down', a, 'site-a');
    assert.equal(down.status, 0);
    assert.match(down.text, /database site_a is empty; kept \.hud\/mongo\/current\.archive\.gz as it is/);
    assert.equal(sha(archiveOf(a)), before);

    const up = provider('up', a, 'site-a');
    assert.match(up.text, /loaded/);
    assert.match(asProject(a, 'print("orders", db.orders.countDocuments({}))'), /orders 4/);
  });

  it('guard: a failed dump never replaces the archive, and never fails the teardown', () => {
    const before = sha(archiveOf(a));
    asProject(a, 'db.orders.insertOne({n:5})');
    chmodSync(join(a, 'mongo'), 0o500); // the dump cannot be written
    try {
      const down = provider('down', a, 'site-a');
      assert.equal(down.status, 0);
      assert.deepEqual(down.messages.map((m) => m.type), ['info']);
      assert.match(down.text, /WARNING: database not saved: .*EACCES/);
    } finally {
      chmodSync(join(a, 'mongo'), 0o700);
    }
    assert.equal(sha(archiveOf(a)), before);
    assert.deepEqual(readdirSync(join(a, 'mongo')).filter((f) => f.includes('.tmp-')), []);

    assert.match(provider('down', a, 'site-a').text, /saved database site_a/);
    assert.notEqual(sha(archiveOf(a)), before);
  });

  it('guard: a failed load leaves the database empty and the archive untouched', () => {
    const b = join(root, 'site-b', '.hud');
    mkdirSync(join(b, 'mongo'), { recursive: true });
    writeFileSync(archiveOf(b), readFileSync(archiveOf(a)).subarray(0, 150)); // cut short
    const before = sha(archiveOf(b));

    const up = provider('up', b, 'site-b');
    assert.equal(up.status, 1);
    assert.equal(up.messages.at(-1).type, 'error');
    assert.match(up.text, /could not load \.hud\/mongo\/current\.archive\.gz: .*The database was left empty/);
    assert.equal(asRoot('print(db.getSiblingDB("site_b").getCollectionNames().length)'), '0');
    assert.equal(sha(archiveOf(b)), before);
  });

  it('an archive loads under another project name', () => {
    const renamed = join(root, 'renamed', '.hud');
    mkdirSync(join(renamed, 'mongo'), { recursive: true });
    copyFileSync(archiveOf(a), archiveOf(renamed));
    const up = provider('up', renamed, 'renamed-app');
    assert.equal(up.status, 0, up.text);
    assert.match(up.text, /as database renamed_app/);
    assert.match(asProject(renamed, 'print(db.getName(), db.orders.countDocuments({}))'), /renamed_app 5/);
  });

  it('a second folder with the same project name is refused; HUD_ADOPT=1 moves ownership', () => {
    const twin = join(root, 'elsewhere', 'site-a', '.hud');
    const refused = provider('up', twin, 'site-a');
    assert.equal(refused.status, 1);
    assert.match(refused.text, new RegExp(`database site_a on mongo-7 belongs to another folder \\(${a.replaceAll('.', '\\.')}\\)`));
    assert.match(refused.text, /HUD_ADOPT=1/);

    // Its down must not copy the other project's data into this folder.
    const down = provider('down', twin, 'site-a');
    assert.equal(down.status, 0);
    assert.match(down.text, /does not belong to this folder/);
    assert.equal(existsSync(archiveOf(twin)), false);

    assert.equal(provider('up', twin, 'site-a', { HUD_ADOPT: '1' }).status, 0);
    assert.equal(provider('up', a, 'site-a').status, 1, 'the previous owner is now the one refused');
    assert.equal(provider('up', a, 'site-a', { HUD_ADOPT: '1' }).status, 0);
  });

  it('a folder that lost its login file gets a working login again', () => {
    rmSync(join(a, 'mongo', 'tenant.json'));
    const up = provider('up', a, 'site-a');
    assert.equal(up.status, 0, up.text);
    assert.match(asProject(a, 'print("orders", db.orders.countDocuments({}))'), /orders 5/);
  });

  it('works through docker compose, started from a different directory', () => {
    const bin = join(root, 'bin');
    const site = join(root, 'site-c');
    const elsewhere = join(root, 'elsewhere-cwd');
    for (const dir of [bin, site, elsewhere]) mkdirSync(dir, { recursive: true });
    symlinkSync(BIN, join(bin, 'hud'));
    writeFileSync(
      join(site, 'compose.yaml'),
      `name: site-c
services:
  mongodb:
    provider:
      type: hud
      options:
        engine: mongo
        version: 7
        env: DATABASE_URL
    volumes:
      - ./.hud:/hud
  api:
    image: mongo:7
    depends_on: [mongodb]
    tmpfs: [/data/db, /data/configdb]   # the image declares volumes; keep the test from leaving any behind
    networks: [default, ${PLANE}]
    command:
      - mongosh
      - --nodb
      - --quiet
      - --eval
      - |
        const d = connect(process.env.MONGODB_URI);
        d.visits.insertOne({ at: new Date() });
        print("user=" + d.runCommand({ connectionStatus: 1 }).authInfo.authenticatedUsers[0].user, "visits=" + d.visits.countDocuments({}), "exact=" + (process.env.DATABASE_URL === process.env.MONGODB_URI));
networks:
  ${PLANE}:
    external: true
`,
    );
    const compose = (...args) =>
      sh('docker', ['compose', '-f', join(site, 'compose.yaml'), ...args], {
        cwd: elsewhere,
        env: { ...process.env, HUD_HOME: home, PATH: `${bin}:${process.env.PATH}` },
      });
    try {
      const up = compose('up');
      const upOut = up.stdout + up.stderr;
      assert.equal(up.status, 0, upOut);
      assert.match(upOut, /hud: database site_c ready on mongo-7/);
      assert.match(upOut, /user=site_c visits=1 exact=true/);
      // Compose ran hud in `elsewhere`; the data folder is still the project's.
      assert.ok(existsSync(join(site, '.hud', 'mongo', 'tenant.json')));
      assert.deepEqual(readdirSync(elsewhere), []);
      assert.deepEqual(Object.keys(envFile(join(site, '.hud'))).sort(), ['DATABASE_URL', 'MONGODB_URI', 'MONGODB_URL']);

      const stop = compose('stop');
      assert.match(stop.stdout + stop.stderr, /hud: saved database site_c to \.hud\/mongo\/current\.archive\.gz/);
      assert.ok(statSync(archiveOf(join(site, '.hud'))).size > 0);

      const down = compose('down', '-v');
      assert.equal(down.status, 0, down.stdout + down.stderr);
      assert.match(down.stdout + down.stderr, /hud: saved database site_c/);
    } finally {
      compose('down', '-v');
    }
  });

  it('with env_file a repeated up keeps the container, and a changed connection string stops up once', () => {
    const bin = join(root, 'bin');
    const site = join(root, 'site-d');
    for (const dir of [bin, site]) mkdirSync(dir, { recursive: true });
    if (!existsSync(join(bin, 'hud'))) symlinkSync(BIN, join(bin, 'hud'));
    writeFileSync(
      join(site, 'compose.yaml'),
      `name: site-d
services:
  mongodb:
    provider:
      type: hud
      options:
        engine: mongo
        version: "7"
    volumes:
      - ./.hud:/hud
  app:
    image: mongo:7
    depends_on: [mongodb]
    env_file:
      - path: .hud/env
        required: false
    tmpfs: [/data/db, /data/configdb]   # the image declares volumes; keep the test from leaving any behind
    networks: [default, ${PLANE}]
    command: ["sleep", "600"]
    stop_grace_period: 1s
networks:
  ${PLANE}:
    external: true
`,
    );
    const compose = (...args) =>
      sh('docker', ['compose', ...args], {
        cwd: site,
        env: { ...process.env, HUD_HOME: home, PATH: `${bin}:${process.env.PATH}` },
      });
    const id = () => compose('ps', '-aq', 'app').stdout.trim();
    const inside = () => compose('exec', '-T', 'app', 'printenv', 'MONGODB_URI').stdout.trim();
    const onDisk = () => envFile(join(site, '.hud')).MONGODB_URI;
    try {
      const up = compose('up', '-d');
      assert.equal(up.status, 0, up.stdout + up.stderr);
      const first = id();
      assert.ok(first);
      assert.equal(inside(), onDisk());

      // Compose 5.7 recreates a dependent on every up when the values come
      // from the provider alone. Reading the same values from .hud/env is what
      // keeps the container.
      assert.equal(compose('up', '-d').status, 0);
      assert.equal(id(), first);

      // The login file is lost, so hud issues a new password and the
      // connection string changes. Compose has already decided to keep the
      // container, so hud stops this run rather than leave it with a dead login.
      rmSync(join(site, '.hud', 'mongo', 'tenant.json'));
      const stopped = compose('up', '-d');
      assert.notEqual(stopped.status, 0);
      assert.match(
        stopped.stdout + stopped.stderr,
        /connection string for mongodb changed, and site-d-app-1 still holds the old one/,
      );

      const again = compose('up', '-d');
      assert.equal(again.status, 0, again.stdout + again.stderr);
      assert.notEqual(id(), first);
      assert.equal(inside(), onDisk());
      const kept = id();
      assert.equal(compose('up', '-d').status, 0);
      assert.equal(id(), kept);
    } finally {
      compose('down', '-v');
    }
  });
});
