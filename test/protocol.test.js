import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { connectionString } from '../src/core/projects.js';
import { findTool } from '../src/core/catalog.js';
import { checkConfig } from '../src/core/plane.js';
import { HudError } from '../src/utils/errors.js';
import { accepts, requestServiceConfig } from '../src/utils/protocol.js';

test('accepts reads the list of message types the calling Compose announced', () => {
  const env = { COMPOSE_PROVIDER_MESSAGES: 'error,info,setenv,rawsetenv,debug,get-service-config' };
  assert.ok(accepts('rawsetenv', env));
  assert.ok(accepts('get-service-config', env));
  assert.ok(!accepts('get-image', env));
  assert.ok(!accepts('rawsetenv', {}), 'run by hand, nothing is announced');
});

test('requestServiceConfig asks once and returns the line Compose answers with', async () => {
  const input = new PassThrough();
  let asked = 0;
  const pending = requestServiceConfig({ input, ask: () => (asked += 1) });
  // The reply Compose 5.7 sent for a service with `volumes: [./.hud:/hud]`.
  input.write('{"provider":{"type":"hud"},"volumes":[{"type":"bind","source":"/p/site-a/.hud",');
  input.write('"target":"/hud","bind":{}}]}\n');
  const config = await pending;
  assert.equal(asked, 1);
  assert.equal(config.volumes[0].source, '/p/site-a/.hud');
  assert.ok(input.destroyed, 'stdin is closed so the process can exit');
});

test('requestServiceConfig gives null when Compose hangs up or stays silent', async () => {
  const closed = new PassThrough();
  const pending = requestServiceConfig({ input: closed, ask: () => {} });
  closed.end();
  assert.equal(await pending, null);

  const silent = new PassThrough();
  assert.equal(await requestServiceConfig({ input: silent, ask: () => {}, timeoutMs: 20 }), null);

  const garbled = new PassThrough();
  const reply = requestServiceConfig({ input: garbled, ask: () => {} });
  garbled.write('not json\n');
  assert.equal(await reply, null);
});

test('the connection string names the one host that works from containers and from the Mac', () => {
  const inst = findTool(checkConfig({}), 'mongo-7');
  assert.equal(
    connectionString(inst, 'site_a', 'abc123'),
    'mongodb://site_a:abc123@mongo-7.hud.localhost:27107/site_a?replicaSet=hud-mongo-7',
  );
});
