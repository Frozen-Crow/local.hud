import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import { catalog, findTool, renderCompose, versionsOf } from '../src/core/catalog.js';
import { checkConfig, composeFile, hudHome, loadConfig, readConfig, writePlaneFile } from '../src/core/plane.js';
import { planeEnv } from '../src/utils/exec.js';
import { HudError } from '../src/utils/errors.js';

const real = checkConfig({});
const lab = checkConfig({ plane: 'hudlab', portOffset: 900 });

test('defaults: the plane is called hud and adds nothing to its ports', () => {
  assert.deepEqual(real, { plane: 'hud', portOffset: 0 });
});

test('the catalog lists the tools the HUD can provision', () => {
  const ids = catalog(real).map((tool) => tool.id);
  for (const id of ['mongo-8', 'mongo-7', 'mongo-6', 'postgres-16', 'redis-7', 'mail', 'temporal']) {
    assert.ok(ids.includes(id), `${id} is in the catalog`);
  }
  assert.equal(new Set(ids).size, ids.length, 'no id twice');
  assert.equal(findTool(real, 'redis-7').name, 'Redis 7');
  assert.equal(findTool(real, 'nope'), undefined);
});

test('the versions of a tool are one card: they share a kind and a title, and differ by version', () => {
  const mongo = catalog(real).filter((tool) => tool.kind === 'mongo');
  assert.deepEqual(mongo.map((tool) => tool.version), ['8', '7', '6'], 'newest first');
  assert.deepEqual([...new Set(mongo.map((tool) => tool.title))], ['MongoDB']);
  assert.deepEqual(mongo.map((tool) => tool.name), ['MongoDB 8', 'MongoDB 7', 'MongoDB 6']);
  const mail = findTool(real, 'mail');
  assert.deepEqual([mail.kind, mail.title, mail.name, mail.version], ['mail', 'Mail catcher', 'Mail catcher', null]);
});

test('a tool has one name and one main port', () => {
  const mongo = findTool(real, 'mongo-7');
  assert.equal(mongo.service, 'mongo-7');
  assert.equal(mongo.image, 'mongo:7');
  assert.equal(mongo.container, 'hud-mongo-7');
  assert.equal(mongo.host, 'mongo-7.hud.localhost');
  assert.equal(mongo.port, 27107);
  assert.equal(mongo.replSet, 'hud-mongo-7');
  assert.equal(mongo.databases, true);
  assert.equal(mongo.passwordFile, '/data/configdb/hud-root-password');
  assert.equal(findTool(real, 'mongo-8').port, 27108);
  assert.equal(findTool(real, 'postgres-16').port, 54316);
  assert.equal(findTool(real, 'redis-7').port, 6307);
  assert.deepEqual(findTool(real, 'temporal').ports, [
    { name: 'grpc', port: 17233 },
    { name: 'ui', port: 18233 },
  ]);
  assert.deepEqual(findTool(real, 'mail').ports, [
    { name: 'smtp', port: 10025 },
    { name: 'ui', port: 15080 },
  ]);
});

test('no two tools share a port, a container name or a volume', () => {
  for (const config of [real, lab]) {
    const tools = catalog(config);
    const ports = tools.flatMap((tool) => tool.ports.map((p) => p.port));
    assert.equal(new Set(ports).size, ports.length);
    assert.ok(ports.every((port) => port > 1024 && port < 65536));
    assert.equal(new Set(tools.map((tool) => tool.container)).size, tools.length);
    const volumes = tools.flatMap((tool) => tool.volumes);
    assert.equal(new Set(volumes).size, volumes.length);
  }
});

test('a second plane gets its own names and ports', () => {
  const mongo = findTool(lab, 'mongo-7');
  assert.equal(mongo.container, 'hudlab-mongo-7');
  assert.equal(mongo.host, 'mongo-7.hudlab.localhost');
  assert.equal(mongo.port, 28007);
  assert.equal(findTool(lab, 'temporal').connect.find((c) => c.link).value, 'http://temporal.hudlab.localhost:19133');
});

test('each tool says how to reach it', () => {
  const value = (id, label) => findTool(real, id).connect.find((c) => c.label === label)?.value;
  assert.equal(value('mongo-7', 'Server'), 'mongo-7.hud.localhost:27107');
  assert.equal(value('redis-7', 'URL'), 'redis://redis-7.hud.localhost:6307/0');
  assert.equal(value('temporal', 'gRPC, for workers'), 'temporal.hud.localhost:17233');
  assert.equal(value('temporal', 'Web UI'), 'http://temporal.hud.localhost:18233');
  assert.equal(value('mail', 'SMTP, for apps'), 'mail.hud.localhost:10025');
  assert.equal(value('mail', 'Inbox'), 'http://mail.hud.localhost:15080');
  // A password is never part of the catalog; the HUD reads it from the instance on request.
  assert.equal(value('postgres-16', 'Server'), 'postgres-16.hud.localhost:54316');
  const postgres = findTool(real, 'postgres-16').connect.find((c) => c.label === 'URL');
  assert.equal(postgres.secret, true);
  assert.equal(postgres.value, 'postgres://hud:********@postgres-16.hud.localhost:54316/hud');
  const admin = findTool(real, 'mongo-7').connect.find((c) => c.label === 'Admin URL');
  assert.equal(admin.secret, true);
  assert.match(admin.value, /^mongodb:\/\/hud:\*{8}@mongo-7\.hud\.localhost:27107\//);
});

test('a tool with a web page lists it first, and says who the other address is for', () => {
  // Someone who opens the first address of a tool in a browser must get a page.
  // http://mail.hud.localhost:10025 is the SMTP port: a browser shows an error there.
  for (const id of ['mail', 'temporal']) {
    const [first, second] = findTool(real, id).connect;
    assert.equal(first.link, true, id);
    assert.match(first.value, /^http:\/\//, id);
    assert.match(second.label, /, for (apps|workers)$/, id);
    assert.ok(!second.value.includes('://'), `${id}: not something to open in a browser`);
  }
});

test('checkConfig refuses names and offsets that would break the plane file', () => {
  assert.throws(() => checkConfig({ plane: 'Hud Lab' }), HudError);
  assert.throws(() => checkConfig({ plane: '9lives' }), HudError);
  assert.throws(() => checkConfig({ portOffset: -1 }), HudError);
  assert.throws(() => checkConfig({ portOffset: Number.NaN }), HudError);
  assert.throws(() => checkConfig({ portOffset: 1.5 }), HudError);
  assert.throws(() => checkConfig({ portOffset: 20_000 }), HudError, 'ports would pass 65535');
});

test('the plane file defines every tool in the catalog', () => {
  const plane = parse(renderCompose(real));
  assert.equal(plane.name, 'hud');
  assert.deepEqual(Object.keys(plane.services), catalog(real).map((tool) => tool.service));
  for (const tool of catalog(real)) {
    const service = plane.services[tool.service];
    assert.equal(service.image, tool.image, tool.id);
    assert.equal(service.container_name, tool.container, tool.id);
    assert.equal(service.restart, 'unless-stopped', tool.id);
    assert.deepEqual(service.networks, { hud: { aliases: [tool.host] } }, tool.id);
    assert.deepEqual(service.ports.map((port) => port.target), tool.ports.map((port) => port.port), tool.id);
    for (const volume of tool.volumes) {
      assert.deepEqual(plane.volumes[volume], {}, `${volume} is declared`);
      assert.ok(service.volumes.some((mount) => mount.startsWith(`${volume}:/`)), `${volume} is mounted`);
    }
    assert.ok(service.healthcheck.test.length >= 2, `${tool.id} has a check, so "ready" means something`);
    assert.equal(service.healthcheck.start_interval, '2s', tool.id);
  }
  for (const version of versionsOf('mongo')) {
    const mongo = findTool(real, `mongo-${version}`);
    const service = plane.services[mongo.service];
    assert.ok(service.command[0].includes(`--replSet ${mongo.replSet} `));
    assert.ok(service.healthcheck.test[1].includes(`host: "${mongo.host}:${mongo.port}"`));
  }
});

test('the plane file publishes on loopback only, with matching port numbers', () => {
  const published = Object.values(parse(renderCompose(lab)).services).flatMap((service) => service.ports);
  assert.equal(published.length, catalog(lab).flatMap((tool) => tool.ports).length);
  for (const port of published) {
    assert.equal(port.host_ip, '127.0.0.1');
    assert.equal(Number(port.published), port.target);
  }
});

test('the network belongs to no Compose project, so no "down" can remove it', () => {
  assert.deepEqual(parse(renderCompose(real)).networks, { hud: { name: 'hud', external: true } });
});

test('the plane file holds no password, only the paths where tools keep their own', () => {
  const yaml = renderCompose(real);
  const { services } = parse(yaml);
  assert.equal(services['mongo-7'].environment.MONGO_INITDB_ROOT_PASSWORD_FILE, '/data/configdb/hud-root-password');
  assert.equal(services['postgres-16'].environment.POSTGRES_PASSWORD_FILE, '/hud/root-password');
  for (const [name, service] of Object.entries(services)) {
    for (const variable of Object.keys(service.environment ?? {})) {
      assert.ok(!/(PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY)$/i.test(variable), `${name} sets ${variable}`);
    }
  }
  assert.ok(!yaml.includes('********'), 'not even a masked one');
});

test('shell and Compose variables in the plane file are escaped for the right reader', () => {
  const mongo = parse(renderCompose(real)).services['mongo-7'];
  // $$ reaches the container's shell as $; a single $ is filled in by Compose.
  assert.ok(mongo.command[0].includes('[ -f $$C/keyfile ]'));
  assert.ok(mongo.healthcheck.test[1].includes('-p "$$(cat /data/configdb/hud-root-password)"'));
  assert.ok(mongo.command[0].includes('--wiredTigerCacheSizeGB ${HUD_MONGO_CACHE_GB:-0.5}'));
});

test('the plane file is rewritten when the catalog has moved on, and left alone when it has not', () => {
  const home = mkdtempSync(join(tmpdir(), 'hud-test-'));
  try {
    assert.equal(writePlaneFile(home, real), 'written');
    assert.equal(writePlaneFile(home, real), 'unchanged');
    // What an older hud left behind: a file that has never heard of some tool.
    writeFileSync(composeFile(home), 'name: hud\nservices: {}\n');
    assert.equal(writePlaneFile(home, real), 'updated');
    assert.equal(writePlaneFile(home, real), 'unchanged');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('hudHome honours HUD_HOME', () => {
  assert.equal(hudHome({ HUD_HOME: '/somewhere/else' }), '/somewhere/else');
  assert.match(hudHome({}), /\.hud$/);
});

test('loadConfig tells a machine that was never set up how to set it up', () => {
  const home = mkdtempSync(join(tmpdir(), 'hud-test-'));
  try {
    assert.equal(readConfig(home), null);
    assert.throws(
      () => loadConfig(home),
      (err) => err instanceof HudError && /running: hud$/.test(err.hint),
    );
    // A config without the plane file is a half-finished setup.
    writeFileSync(join(home, 'config.json'), '{"plane":"hud","portOffset":0}');
    assert.throws(() => loadConfig(home), HudError);
    writeFileSync(join(home, 'compose.yaml'), 'name: hud\n');
    assert.deepEqual(loadConfig(home), real);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("hud's own compose calls never inherit the calling project's Compose settings", () => {
  const env = planeEnv({
    PATH: '/usr/bin',
    DOCKER_HOST: 'unix:///var/run/docker.sock',
    COMPOSE_PROJECT_NAME: 'site-a',
    COMPOSE_FILE: 'compose.yaml:compose.hud.yaml',
    COMPOSE_PROFILES: 'app',
  });
  assert.deepEqual(env, { PATH: '/usr/bin', DOCKER_HOST: 'unix:///var/run/docker.sock' });
});
