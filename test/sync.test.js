import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { CATALOG_DIR, catalog, findTool, loadCatalog, logoFile, readCatalog, useSyncedCatalog } from '../src/core/catalog.js';
import { checkConfig } from '../src/core/plane.js';
import { describeSync, forgetSync, lastSync, repository, syncCatalog, syncedDir } from '../src/core/sync.js';
import { HudError } from '../src/utils/errors.js';

const real = checkConfig({});
const repo = { owner: 'acme', name: 'hud', branch: 'main', url: 'https://github.com/acme/hud' };
const RAW = 'https://raw.githubusercontent.com/acme/hud/main/catalog/';
const shipped = (name) => readFileSync(join(CATALOG_DIR, name), 'utf8');

const demo = (changes = {}) =>
  JSON.stringify({
    name: 'Demo',
    summary: 'A tool that only exists on GitHub so far.',
    category: 'tools',
    speaks: ['http'],
    for: ['inspecting'],
    image: 'demo:1',
    ports: { main: 20000 },
    connect: [{ label: 'Address', value: '{{host}}:{{port}}' }],
    ...changes,
  });

/** A GitHub that has these files in catalog/. `listing` can add entries that are not files to fetch. */
function github(files, listing = []) {
  const asked = [];
  const fetcher = async (url) => {
    asked.push(url);
    const answer = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => body });
    if (url === 'https://api.github.com/repos/acme/hud/contents/catalog?ref=main') {
      return answer([
        ...Object.entries(files).map(([name, text]) => ({ name, type: 'file', size: text.length, download_url: RAW + name })),
        ...listing,
      ]);
    }
    if (url.startsWith(RAW) && files[url.slice(RAW.length)] !== undefined) return answer(files[url.slice(RAW.length)]);
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  };
  return { fetcher, asked };
}

const homes = [];
function newHome() {
  const home = mkdtempSync(join(tmpdir(), 'hud-sync-'));
  homes.push(home);
  return home;
}
afterEach(() => {
  useSyncedCatalog(null);
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

test('hud knows which repository it came from', () => {
  assert.deepEqual(repository(), {
    owner: 'Frozen-Crow',
    name: 'local.hud',
    branch: 'main',
    url: 'https://github.com/Frozen-Crow/local.hud',
  });
});

test('a sync brings new tools and newer versions of the ones that shipped, and says which', async () => {
  const home = newHome();
  const newerRedis = shipped('redis.yaml').replace('One shared server with 64 numbered databases.', 'One shared server, now with 64 databases.');
  const { fetcher } = github({
    'taxonomy.yaml': shipped('taxonomy.yaml'),
    'redis.yaml': newerRedis,
    'mail.yaml': shipped('mail.yaml'),
    'demo.yaml': demo(),
    'demo.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>',
  });

  const result = await syncCatalog(home, { fetcher, repo });
  assert.deepEqual({ ...result, at: 0 }, { added: ['demo'], updated: ['redis'], unchanged: 1, problems: [], at: 0 });
  assert.equal(describeSync(result), '1 new (demo), 1 updated (redis)');
  assert.deepEqual(readdirSync(syncedDir(home)).sort(), ['.synced.json', 'demo.svg', 'demo.yaml', 'mail.yaml', 'redis.yaml', 'taxonomy.yaml']);
  assert.equal(lastSync(home).from, 'https://github.com/acme/hud');

  // Nothing changes for a process until it reads the synced copy.
  assert.equal(findTool(real, 'demo'), undefined);
  useSyncedCatalog(syncedDir(home));
  const tools = catalog(real);
  assert.deepEqual([findTool(real, 'demo').source, findTool(real, 'demo').logo], ['synced', true]);
  assert.equal(logoFile('demo'), join(syncedDir(home), 'demo.svg'));
  assert.equal(findTool(real, 'redis-7').summary, 'One shared server, now with 64 databases. Give each project its own number.');
  assert.equal(findTool(real, 'redis-7').source, 'synced');
  // A synced file that brought no logo keeps the one that shipped.
  assert.equal(logoFile('redis'), join(CATALOG_DIR, 'redis.svg'));
  // What GitHub did not have is still what shipped.
  assert.equal(findTool(real, 'mongo-7').source, 'built-in');
  assert.equal(tools.length, catalog(real, CATALOG_DIR).length);

  // A second sync with nothing new says so.
  const again = await syncCatalog(home, { fetcher, repo });
  assert.equal(describeSync(again), 'already up to date, 3 tools');

  forgetSync(home);
  useSyncedCatalog(syncedDir(home));
  assert.equal(findTool(real, 'demo'), undefined);
  assert.equal(lastSync(home), null);
});

test('a tool file this hud is too old to read is kept out of use and reported, and the rest works', async () => {
  const home = newHome();
  const { fetcher } = github({
    'taxonomy.yaml': shipped('taxonomy.yaml'),
    'demo.yaml': demo(),
    'future.yaml': demo({ name: 'Future', ports: { main: 20100 }, teleport: true }),
  });
  const result = await syncCatalog(home, { fetcher, repo });
  assert.deepEqual(result.added, ['demo']);
  assert.match(result.problems[0], /^catalog\/future\.yaml: unknown field "teleport"/);
  assert.match(describeSync(result), /1 new \(demo\), 1 not usable with this version of hud/);

  useSyncedCatalog(syncedDir(home));
  assert.ok(findTool(real, 'demo'));
  assert.equal(findTool(real, 'future'), undefined);
  assert.match(readCatalog().problems[0], /^catalog\/future\.yaml: unknown field "teleport"/);
});

test('a copy synced by an older hud is set aside after an upgrade, so it cannot hide newer shipped files', async () => {
  const home = newHome();
  const { fetcher } = github({ 'taxonomy.yaml': shipped('taxonomy.yaml'), 'demo.yaml': demo() });
  await syncCatalog(home, { fetcher, repo });
  const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  assert.equal(lastSync(home).hud, version, 'the sync says which hud made it');
  useSyncedCatalog(syncedDir(home));
  assert.ok(findTool(real, 'demo'), 'made by this version: used');

  const stamp = join(syncedDir(home), '.synced.json');
  for (const older of [{ ...lastSync(home), hud: '0.0.1' }, { ...lastSync(home), hud: undefined }]) {
    writeFileSync(stamp, JSON.stringify(older));
    useSyncedCatalog(syncedDir(home));
    assert.equal(findTool(real, 'demo'), undefined, `made by ${older.hud ?? 'a hud that did not say'}: set aside`);
    assert.equal(findTool(real, 'redis-7').source, 'built-in');
  }
});

test('a synced catalog that cannot live beside the built-in one is not used at all', async () => {
  const home = newHome();
  // 6307 is where the shipped Redis 7 listens.
  const { fetcher } = github({ 'taxonomy.yaml': shipped('taxonomy.yaml'), 'demo.yaml': demo({ ports: { main: 6307 } }) });
  await syncCatalog(home, { fetcher, repo });
  useSyncedCatalog(syncedDir(home));
  assert.equal(findTool(real, 'demo'), undefined);
  assert.equal(loadCatalog().length, loadCatalog(CATALOG_DIR).length);
  assert.match(readCatalog().problems[0], /^the synced catalog is not used: port 6307 is used by both/);
});

test('only what a catalog is made of is fetched, and only from the repository', async () => {
  const home = newHome();
  const { fetcher, asked } = github(
    { 'taxonomy.yaml': shipped('taxonomy.yaml'), 'demo.yaml': demo(), 'README.md': '# The catalog', 'Makefile.yaml': 'x: 1' },
    [
      { name: 'nested', type: 'dir', size: 0, download_url: null },
      { name: 'huge.yaml', type: 'file', size: 10_000_000, download_url: `${RAW}huge.yaml` },
      { name: 'elsewhere.yaml', type: 'file', size: 10, download_url: 'https://evil.example/elsewhere.yaml' },
    ],
  );
  await syncCatalog(home, { fetcher, repo });
  assert.deepEqual(readdirSync(syncedDir(home)).sort(), ['.synced.json', 'demo.yaml', 'taxonomy.yaml']);
  assert.deepEqual(asked.filter((url) => !url.startsWith('https://api.github.com/')).sort(), [`${RAW}demo.yaml`, `${RAW}taxonomy.yaml`]);
});

test('a sync that cannot be trusted changes nothing', async () => {
  const home = newHome();
  const refuse = async (files, message, options = {}) => {
    await assert.rejects(
      () => syncCatalog(home, { fetcher: github(files).fetcher, repo, ...options }),
      (err) => err instanceof HudError && message.test(err.message),
      String(message),
    );
    assert.equal(existsSync(syncedDir(home)), false, 'nothing was written');
  };
  await refuse({ 'demo.yaml': demo() }, /has no taxonomy\.yaml\. It may be older than this hud: nothing was changed/);
  await refuse({ 'taxonomy.yaml': 'categories: {}', 'demo.yaml': demo() }, /catalog\/taxonomy\.yaml: "categories" must list at least one/);
  await refuse({ 'taxonomy.yaml': shipped('taxonomy.yaml'), 'demo.svg': '<html><script>alert(1)</script></html>' }, /demo\.svg from GitHub is not an SVG image/);
  await refuse({}, /does not say which repository it came from/, { repo: null });

  const offline = async () => {
    throw new Error('getaddrinfo ENOTFOUND api.github.com');
  };
  await assert.rejects(() => syncCatalog(home, { fetcher: offline, repo }), (err) => err instanceof HudError && /could not reach GitHub/.test(err.message) && /connection/.test(err.hint));
  const limited = async () => ({ ok: false, status: 403, json: async () => ({}), text: async () => '' });
  await assert.rejects(() => syncCatalog(home, { fetcher: limited, repo }), /GitHub is limiting requests/);
  assert.equal(existsSync(syncedDir(home)), false);
});
