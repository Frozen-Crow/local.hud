import { closeSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { HudError } from './errors.js';

/**
 * Run `fn` while holding an exclusive lock file.
 *
 * Several `docker compose up` commands can call hud at the same moment (agents
 * in parallel worktrees do). The lock keeps two of them from starting the same
 * instance, or loading the same archive, at once.
 *
 * A lock whose owner process is gone is taken over.
 *
 * @template T
 * @param {string} file
 * @param {() => Promise<T>} fn
 * @param {{ timeoutMs?: number, pollMs?: number }} [options]
 * @returns {Promise<T>}
 */
export async function withLock(file, fn, { timeoutMs = 300_000, pollMs = 150 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (!tryAcquire(file)) {
    if (Date.now() > deadline) {
      throw new HudError(`timed out waiting for another hud command to finish (lock: ${file})`);
    }
    await sleep(pollMs);
  }
  try {
    return await fn();
  } finally {
    rmSync(file, { force: true });
  }
}

function tryAcquire(file) {
  try {
    const fd = openSync(file, 'wx', 0o600);
    writeSync(fd, `${process.pid}\n`);
    closeSync(fd);
    return true;
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  if (isStale(file)) {
    // Rename first: of several processes that notice the stale lock, exactly
    // one rename succeeds, so nobody removes a lock that was just re-taken.
    const aside = `${file}.stale-${process.pid}`;
    try {
      renameSync(file, aside);
      rmSync(aside, { force: true });
    } catch {
      // Someone else took care of it.
    }
  }
  return false;
}

function isStale(file) {
  let pid;
  try {
    pid = Number.parseInt(readFileSync(file, 'utf8'), 10);
  } catch {
    return false; // The lock was released between our two looks.
  }
  if (!Number.isInteger(pid) || pid <= 0) return false; // Still being written.
  try {
    process.kill(pid, 0);
    return false;
  } catch (err) {
    return err.code === 'ESRCH';
  }
}
