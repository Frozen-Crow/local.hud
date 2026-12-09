import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { MONGO_MAJORS, catalog, findTool, mongoInstance, renderCompose } from '../src/core/catalog.js';
import { checkConfig, hudHome, loadConfig, readConfig } from '../src/core/plane.js';
import { planeEnv } from '../src/utils/exec.js';
import { HudError } from '../src/utils/errors.js';

const real = checkConfig({});
const lab = checkConfig({ plane: 'hudlab', portOffset: 900 });

test('defaults: the plane is called hud and adds nothing to its ports', () => {
  assert.deepEqual(real, { plane: 'hud', portOffset: 0 });
});

test('the catalog lists the tools the HUD can provision', () => {
  assert.deepEqual(
    catalog(real).map((tool) => tool.id),
    ['mongo-8', 'mongo-7', 'mongo-6', 'postgres-16', 'redis-7', 'temporal', 'mail'],
  );
  assert.equal(findTool(real, 'redis-7').name, 'Redis 7');
  assert.equal(findTool(real, 'nope'), undefined);
});

test('a tool has one name and one main port', () => {
  const mongo = mongoInstance(real, 7);
  assert.equal(mongo.service, 'mongo-7');
  assert.equal(mongo.image, 'mongo:7');
  assert.equal(mongo.container, 'hud-mongo-7');
  assert.equal(mongo.host, 'mongo-7.hud.localhost');
  assert.equal(mongo.port, 27107);
  assert.equal(mongo.replSet, 'hud-mongo-7');
  assert.equal(mongo.databases, true);
  assert.equal(mongoInstance(real, 8).port, 27108);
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
  const mongo = mongoInstance(lab, 7);
  assert.equal(mongo.container, 'hudlab-mongo-7');
  assert.equal(mongo.host, 'mongo-7.hudlab.localhost');
  assert.equal(mongo.port, 28007);
  assert.equal(findTool(lab, 'temporal').connect[1].value, 'http://temporal.hudlab.localhost:19133');
});

test('each tool says how to reach it', () => {
  const value = (id, label) => findTool(real, id).connect.find((c) => c.label === label)?.value;
  assert.equal(value('mongo-7', 'Server'), 'mongo-7.hud.localhost:27107');
  assert.equal(value('redis-7', 'URL'), 'redis://redis-7.hud.localhost:6307/0');
  assert.equal(value('temporal', 'Address'), 'temporal.hud.localhost:17233');
  assert.equal(value('mail', 'SMTP'), 'mail.hud.localhost:10025');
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

test('checkConfig refuses names and offsets that would break the plane file', () => {
  assert.throws(() => checkConfig({ plane: 'Hud Lab' }), HudError);
  assert.throws(() => checkConfig({ plane: '9lives' }), HudError);
  assert.throws(() => checkConfig({ portOffset: -1 }), HudError);
  assert.throws(() => checkConfig({ portOffset: Number.NaN }), HudError);
  assert.throws(() => checkConfig({ portOffset: 1.5 }), HudError);
  assert.throws(() => checkConfig({ portOffset: 20_000 }), HudError, 'ports would pass 65535');
});

test('the plane file defines every tool in the catalog', () => {
  const yaml = renderCompose(real);
  assert.match(yaml, /^name: hud$/m);
  for (const tool of catalog(real)) {
    assert.ok(yaml.includes(`  ${tool.service}:\n    image: ${tool.image}`), tool.id);
    assert.ok(yaml.includes(`container_name: ${tool.container}`), tool.id);
    assert.ok(yaml.includes(`aliases: [${tool.host}]`), tool.id);
    for (const { port } of tool.ports) {
      assert.ok(yaml.includes(`      - "127.0.0.1:${port}:${port}"`), `${tool.id} port ${port}`);
    }
    for (const volume of tool.volumes) {
      assert.ok(yaml.includes(`\n  ${volume}:\n`), `${volume} is declared`);
      assert.ok(yaml.includes(`      - ${volume}:/`), `${volume} is mounted`);
    }
  }
  for (const major of MONGO_MAJORS) {
    const mongo = mongoInstance(real, major);
    assert.ok(yaml.includes(`--replSet ${mongo.replSet} `));
    assert.ok(yaml.includes(`host: "${mongo.host}:${mongo.port}"`));
  }
});

test('the plane file publishes on loopback only, with matching port numbers', () => {
  const published = renderCompose(real).match(/^ +- "[^"]+:\d+:\d+"$/gm);
  const expected = catalog(real).flatMap((tool) => tool.ports).length;
  assert.equal(published.length, expected);
  for (const line of published) {
    const [, address, hostPort, containerPort] = /"([^:]+):(\d+):(\d+)"/.exec(line);
    assert.equal(address, '127.0.0.1');
    assert.equal(hostPort, containerPort);
  }
});

test('the network belongs to no Compose project, so no "down" can remove it', () => {
  assert.match(renderCompose(real), /networks:\n  hud:\n    name: hud\n    external: true/);
});

test('the plane file holds no password, only the paths where tools keep their own', () => {
  const yaml = renderCompose(real);
  assert.ok(yaml.includes('MONGO_INITDB_ROOT_PASSWORD_FILE: /data/configdb/hud-root-password'));
  assert.ok(yaml.includes('POSTGRES_PASSWORD_FILE: /hud/root-password'));
  assert.ok(!/MONGO_INITDB_ROOT_PASSWORD:/.test(yaml));
  assert.ok(!/POSTGRES_PASSWORD:/.test(yaml));
});

test('shell and Compose variables in the plane file are escaped for the right reader', () => {
  const yaml = renderCompose(real);
  // $$ reaches the container's shell as $; a single $ is filled in by Compose.
  assert.ok(yaml.includes('[ -f $$C/keyfile ]'));
  assert.ok(yaml.includes('-p "$$(cat /data/configdb/hud-root-password)"'));
  assert.ok(yaml.includes('--wiredTigerCacheSizeGB ${HUD_MONGO_CACHE_GB:-0.5}'));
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
