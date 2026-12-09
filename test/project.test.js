import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import * as project from '../src/core/project.js';
import { humanSize } from '../src/utils/files.js';

let root;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'hud-test-')));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const mode = (file) => statSync(file).mode & 0o777;

test('openFolder creates the folder and keeps all of it out of git', () => {
  const folder = project.openFolder(join(root, 'site-a', '.hud'));
  assert.equal(folder, join(root, 'site-a', '.hud'));
  assert.match(readFileSync(join(folder, '.gitignore'), 'utf8'), /^\*$/m);
});

test('openFolder leaves a .gitignore the project wrote alone', () => {
  mkdirSync(join(root, '.hud'));
  writeFileSync(join(root, '.hud', '.gitignore'), 'env\n');
  project.openFolder(join(root, '.hud'));
  assert.equal(readFileSync(join(root, '.hud', '.gitignore'), 'utf8'), 'env\n');
});

test('the login is stored where only the owner can read it', () => {
  const folder = project.openFolder(join(root, '.hud'));
  assert.equal(project.readTenant(folder, 'mongo'), null);
  const tenant = { database: 'site_a', username: 'site_a', password: 'abc123', instance: 'mongo-7' };
  project.writeTenant(folder, 'mongo', tenant);
  assert.deepEqual(project.readTenant(folder, 'mongo'), tenant);
  assert.equal(mode(join(folder, 'mongo', 'tenant.json')), 0o600);
});

test('a damaged login file reads as "no login", so up can make a new one', () => {
  const folder = project.openFolder(join(root, '.hud'));
  mkdirSync(join(folder, 'mongo'));
  writeFileSync(join(folder, 'mongo', 'tenant.json'), '{ not json');
  assert.equal(project.readTenant(folder, 'mongo'), null);
  writeFileSync(join(folder, 'mongo', 'tenant.json'), '{"password":""}');
  assert.equal(project.readTenant(folder, 'mongo'), null);
});

test('updateEnvFile sets its own variables and keeps the others', () => {
  const folder = project.openFolder(join(root, '.hud'));
  project.updateEnvFile(folder, { MONGODB_URI: 'mongodb://one', MONGODB_URL: 'mongodb://one' });
  project.updateEnvFile(folder, { TEMPORAL_ADDRESS: 'temporal.hud.localhost:7233' });
  project.updateEnvFile(folder, { MONGODB_URI: 'mongodb://two?replicaSet=rs' });

  const text = readFileSync(join(folder, 'env'), 'utf8');
  const lines = text.trimEnd().split('\n');
  assert.match(lines[0], /^# Written by hud/);
  assert.deepEqual(lines.slice(1), [
    'MONGODB_URI=mongodb://two?replicaSet=rs',
    'MONGODB_URL=mongodb://one',
    'TEMPORAL_ADDRESS=temporal.hud.localhost:7233',
  ]);
  assert.equal(mode(join(folder, 'env')), 0o600);
});

test('readEnvFile returns what is on disk, and nothing for a folder without the file', () => {
  const folder = project.openFolder(join(root, '.hud'));
  assert.equal(project.readEnvFile(folder).size, 0);
  project.updateEnvFile(folder, { MONGODB_URI: 'mongodb://a:b@host:1/db?replicaSet=rs' });
  assert.deepEqual(
    [...project.readEnvFile(folder)],
    [['MONGODB_URI', 'mongodb://a:b@host:1/db?replicaSet=rs']],
  );
});

test('passwords need no escaping in a connection string, and differ each time', () => {
  const a = project.newPassword();
  const b = project.newPassword();
  assert.match(a, /^[0-9a-f]{36}$/);
  assert.notEqual(a, b);
});

test('keyOf is a stable fingerprint that does not reveal the password', () => {
  assert.equal(project.keyOf('secret'), project.keyOf('secret'));
  assert.notEqual(project.keyOf('secret'), project.keyOf('secret2'));
  assert.match(project.keyOf('secret'), /^[0-9a-f]{16}$/);
  assert.ok(!project.keyOf('secret').includes('secret'));
});

test('hasData is false for a missing or empty file', () => {
  assert.equal(project.hasData(join(root, 'missing')), false);
  writeFileSync(join(root, 'empty'), '');
  assert.equal(project.hasData(join(root, 'empty')), false);
  writeFileSync(join(root, 'full'), 'x');
  assert.equal(project.hasData(join(root, 'full')), true);
});

test('humanSize', () => {
  assert.equal(humanSize(374), '374 B');
  assert.equal(humanSize(12_700_000), '12.1 MB');
  assert.equal(humanSize(1536), '1.5 KB');
});
