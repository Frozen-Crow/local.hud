import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { HudError } from '../src/utils/errors.js';
import { withLock } from '../src/utils/lock.js';

let dir;
let lock;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hud-test-'));
  lock = join(dir, '.lock');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

test('two commands never hold the lock at the same time', async () => {
  let inside = 0;
  let overlapped = false;
  const order = [];
  const work = (name) =>
    withLock(
      lock,
      async () => {
        inside += 1;
        if (inside > 1) overlapped = true;
        await sleep(40);
        order.push(name);
        inside -= 1;
      },
      { pollMs: 5 },
    );
  await Promise.all([work('a'), work('b'), work('c')]);
  assert.equal(overlapped, false);
  assert.equal(order.length, 3);
  assert.equal(existsSync(lock), false);
});

test('the lock is released when the work throws', async () => {
  await assert.rejects(
    withLock(lock, async () => {
      throw new Error('boom');
    }),
    /boom/,
  );
  assert.equal(existsSync(lock), false);
  assert.equal(await withLock(lock, async () => 'next'), 'next');
});

test('a lock left by a process that no longer exists is taken over', async () => {
  // PIDs are capped far below this on macOS and Linux, so nothing has it.
  writeFileSync(lock, '2147483646\n');
  assert.equal(await withLock(lock, async () => 'ran', { pollMs: 5, timeoutMs: 2000 }), 'ran');
});

test('a lock held by a live process times out with a message for the person', async () => {
  writeFileSync(lock, `${process.pid}\n`);
  await assert.rejects(
    withLock(lock, async () => 'never', { pollMs: 5, timeoutMs: 60 }),
    (err) => err instanceof HudError && /another hud command/.test(err.message),
  );
  assert.equal(existsSync(lock), true, 'the live holder keeps its lock');
});
