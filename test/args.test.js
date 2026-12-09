import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseComposeArgs, parseFlags } from '../src/utils/args.js';

test('parses the up call exactly as Compose 5.7 sends it', () => {
  assert.deepEqual(
    parseComposeArgs(['--project-name=site-a', 'up', '--version=7', '--engine=mongo', 'mongodb']),
    {
      project: 'site-a',
      command: 'up',
      service: 'mongodb',
      options: { version: '7', engine: 'mongo' },
    },
  );
});

test('parses the form the Compose docs show, with a space after --project-name', () => {
  assert.deepEqual(parseComposeArgs(['--project-name', 'site-a', 'down', 'database']), {
    project: 'site-a',
    command: 'down',
    service: 'database',
    options: {},
  });
});

test('metadata needs no project or service', () => {
  assert.deepEqual(parseComposeArgs(['metadata']), {
    project: undefined,
    command: 'metadata',
    service: undefined,
    options: {},
  });
});

test('a service may be named like a command', () => {
  const args = parseComposeArgs(['--project-name=x', 'stop', '--engine=mongo', 'up']);
  assert.equal(args.command, 'stop');
  assert.equal(args.service, 'up');
});

test('an option value may contain an equals sign', () => {
  const args = parseComposeArgs(['--project-name=x', 'up', '--env=A=B', 'db']);
  assert.equal(args.options.env, 'A=B');
});

test('parseFlags reads both spellings and rejects what it does not know', () => {
  const spec = { value: ['plane', 'port-offset'], boolean: ['help'] };
  assert.deepEqual(parseFlags(['--plane', 'lab', '--port-offset=900'], spec).flags, {
    plane: 'lab',
    'port-offset': '900',
  });
  assert.deepEqual(parseFlags(['--help'], spec).flags, { help: true });
  assert.throws(() => parseFlags(['--nope'], spec), /unknown option --nope/);
  assert.throws(() => parseFlags(['--plane'], spec), /--plane needs a value/);
});
