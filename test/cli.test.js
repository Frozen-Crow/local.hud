import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// These run the real binary but never reach Docker: every case stops at an
// input or setup check first.

const BIN = fileURLToPath(new URL('../index.js', import.meta.url));
const emptyHome = mkdtempSync(join(tmpdir(), 'hud-test-'));
after(() => rmSync(emptyHome, { recursive: true, force: true }));

function hud(args, env = {}) {
  const result = spawnSync(process.execPath, [BIN, ...args], {
    encoding: 'utf8',
    env: { ...process.env, HUD_HOME: emptyHome, COMPOSE_PROVIDER_MESSAGES: '', ...env },
  });
  const messages = result.stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return { notJson: line };
      }
    });
  return { ...result, messages };
}

const provider = (command, options, env) =>
  hud(['compose', '--project-name=site-a', command, ...options, 'mongodb'], env);

test('--version prints the package version', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(hud(['--version']).stdout.trim(), pkg.version);
});

test('an unknown command fails and points at the help', () => {
  const result = hud(['frobnicate']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /unknown command "frobnicate"/);
  assert.match(result.stderr, /hud --help/);
});

test('metadata declares the options for every command Compose will call', () => {
  const result = hud(['compose', 'metadata']);
  assert.equal(result.status, 0);
  const metadata = JSON.parse(result.stdout);
  for (const command of ['up', 'down', 'stop']) {
    const byName = Object.fromEntries(metadata[command].parameters.map((p) => [p.name, p]));
    // Compose passes a command only the options declared for it.
    assert.deepEqual(Object.keys(byName), ['engine', 'version', 'env']);
    assert.equal(byName.engine.required, true);
    assert.equal(byName.version.required, false, 'needed only by engines that come in versions, which hud checks');
    assert.equal(byName.env.required, false);
  }
});

test('up refuses an engine whose tool file gives projects no database of their own', () => {
  const result = provider('up', ['--engine=redis', '--version=7']);
  assert.equal(result.status, 1);
  assert.deepEqual(result.messages, [
    { type: 'error', message: 'hud: engine "redis" cannot give a project its own database (it can on: clickhouse, couchdb, mariadb, mongo, mysql, pgvector, postgres, timescaledb, temporal)' },
  ]);
  assert.match(provider('up', ['--engine=oracle', '--version=1']).messages[0].message, /engine "oracle" cannot give/);
});

test('up refuses a version the plane cannot run', () => {
  const result = provider('up', ['--engine=mongo', '--version=4']);
  assert.equal(result.status, 1);
  assert.match(result.messages[0].message, /version "4" is not supported; use one of 6, 7, 8/);
});

test('up refuses an env option that is not a variable name', () => {
  const result = provider('up', ['--engine=mongo', '--version=7', '--env=MY-URI']);
  assert.equal(result.status, 1);
  assert.match(result.messages[0].message, /"MY-URI" is not a usable variable name/);
});

test('up on a machine that was never set up says to open the HUD', () => {
  const result = provider('up', ['--engine=mongo', '--version=7']);
  assert.equal(result.status, 1);
  assert.deepEqual(result.messages, [
    { type: 'error', message: 'hud: this machine is not set up for hud yet. Open the HUD by running: hud' },
  ]);
});

test('down never blocks the teardown: a problem is a warning and exit code 0', () => {
  for (const command of ['down', 'stop']) {
    const result = provider(command, ['--engine=mongo', '--version=7']);
    assert.equal(result.status, 0);
    assert.equal(result.messages.length, 1);
    // An "error" message would make Compose abort the teardown halfway.
    assert.equal(result.messages[0].type, 'info');
    assert.match(result.messages[0].message, /WARNING: database not saved: .*hud yet/);
  }
});

test('stdout carries nothing but protocol messages', () => {
  const runs = [
    provider('up', ['--engine=redis', '--version=7']),
    provider('up', ['--engine=mongo', '--version=7']),
    provider('down', ['--engine=mongo', '--version=7']),
    hud(['compose', 'bogus']),
  ];
  for (const result of runs) {
    for (const message of result.messages) {
      assert.equal(message.notJson, undefined, `not JSON: ${message.notJson}`);
      assert.equal(typeof message.type, 'string');
      assert.equal(typeof message.message, 'string');
    }
  }
});

test('init --help explains itself without touching Docker', () => {
  const result = hud(['init', '--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: hud init/);
});

test('init rejects options it does not know', () => {
  const result = hud(['init', '--nope']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /unknown option --nope/);
});
