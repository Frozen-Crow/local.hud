import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HudError } from '../src/utils/errors.js';
import { composeEnvPrefix, isEnvName, safeEnvPrefix, tenantName } from '../src/utils/names.js';

test('a project name becomes a database name of letters, digits and underscores', () => {
  assert.equal(tenantName('site-a'), 'site_a');
  assert.equal(tenantName('My.App'), 'my_app');
  assert.equal(tenantName('move-cyber-range-dev'), 'move_cyber_range_dev');
  assert.equal(tenantName('api2'), 'api2');
});

test("a project cannot claim one of MongoDB's own databases", () => {
  assert.equal(tenantName('admin'), 'admin_app');
  assert.equal(tenantName('local'), 'local_app');
  assert.equal(tenantName('config'), 'config_app');
});

test('long names are cut to the database-name limit without colliding', () => {
  const a = tenantName(`${'a'.repeat(80)}-one`);
  const b = tenantName(`${'a'.repeat(80)}-two`);
  assert.equal(a.length, 63);
  assert.equal(b.length, 63);
  assert.notEqual(a, b);
  assert.equal(a, tenantName(`${'a'.repeat(80)}-one`));
});

test('a missing project name is an error, not a database called "undefined"', () => {
  assert.throws(() => tenantName(undefined), HudError);
  assert.throws(() => tenantName(''), HudError);
});

test('env prefixes: what Compose uses, and what a shell can read', () => {
  assert.equal(composeEnvPrefix('mongodb'), 'MONGODB');
  assert.equal(safeEnvPrefix('mongodb'), 'MONGODB');
  // Verified against Compose 5.7: hyphens and dots are kept as they are.
  assert.equal(composeEnvPrefix('my-db.x'), 'MY-DB.X');
  assert.equal(safeEnvPrefix('my-db.x'), 'MY_DB_X');
  assert.equal(safeEnvPrefix('7db'), '_7DB');
});

test('isEnvName', () => {
  assert.ok(isEnvName('DATABASE_URL'));
  assert.ok(isEnvName('_x1'));
  assert.ok(!isEnvName('MY-DB_URI'));
  assert.ok(!isEnvName('1ST'));
  assert.ok(!isEnvName('A=B'));
  assert.ok(!isEnvName(''));
});

test('a tool file says which names its server keeps for itself', () => {
  assert.equal(tenantName('postgres', ['postgres', 'template0', 'template1']), 'postgres_app');
  assert.equal(tenantName('admin', ['postgres']), 'admin', 'admin is only kept by the tools that say so');
});
