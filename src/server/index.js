import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { useSyncedCatalog } from '../core/catalog.js';
import { hudHome, prepareHome } from '../core/plane.js';
import { syncedDir } from '../core/sync.js';
import { HudError, tail } from '../utils/errors.js';
import { writeFileAtomic } from '../utils/files.js';
import { createHudServer } from './http.js';
import { Jobs } from './jobs.js';
import { Monitor } from './monitor.js';

/**
 * Starting, finding and stopping the HUD server.
 *
 * The server is an ordinary process. `hud` starts it in the background and
 * records where it is in `<home>/hud.json`, so the next `hud` finds it instead
 * of starting a second one.
 */

const BIN = fileURLToPath(new URL('../../index.js', import.meta.url));
const UI_DIR = fileURLToPath(new URL('../../ui/dist', import.meta.url));
const DEFAULT_PORT = 4830;

export function version() {
  return JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
}

export function wantedPort(env = process.env) {
  if (env.HUD_PORT === undefined || env.HUD_PORT === '') return DEFAULT_PORT;
  const port = Number(env.HUD_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new HudError(`HUD_PORT "${env.HUD_PORT}" is not a port number`);
  }
  return port;
}

const runtimeFile = (home) => join(home, 'hud.json');
const logFile = (home) => join(home, 'hud.log');
export const hudUrl = (port) => `http://hud.localhost:${port}`;

/**
 * Run the server in this process.
 *
 * @returns {Promise<{ url: string, port: number, close: () => Promise<void> }>}
 */
export async function startServer({ home = hudHome(), port = wantedPort(), uiDir = UI_DIR } = {}) {
  // From here on this process reads the catalog with this plane's synced copy on top.
  useSyncedCatalog(syncedDir(home));
  const { config } = await prepareHome(home);
  const jobs = new Jobs();
  const monitor = new Monitor({ home, config, version: version(), jobs });
  const ctx = { home, config, jobs, reload: () => monitor.reload() };
  const server = createHudServer({ ctx, monitor, uiDir, version: version() });
  const actual = await server.listen(port);
  // One look at Docker now, page or no page: it sets the machine up (the
  // shared network) for projects that come up before anyone opens the HUD.
  monitor.current().catch(() => {});
  return { url: hudUrl(actual), port: actual, close: () => server.close() };
}

/** What `hud.json` says, or null. */
function readRuntime(home) {
  try {
    return JSON.parse(readFileSync(runtimeFile(home), 'utf8'));
  } catch {
    return null;
  }
}

export function writeRuntime(home, port) {
  writeFileAtomic(
    runtimeFile(home),
    `${JSON.stringify({ pid: process.pid, port, url: hudUrl(port), startedAt: Date.now() }, null, 2)}\n`,
  );
}

export function clearRuntime(home) {
  if (readRuntime(home)?.pid === process.pid) rmSync(runtimeFile(home), { force: true });
}

/** True when a HUD answers on that port. */
async function answers(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(1500) });
    return response.ok && (await response.json()).name === 'local.hud';
  } catch {
    return false;
  }
}

/** The HUD that is already running for this home, if there is one. */
export async function findRunning(home = hudHome()) {
  const info = readRuntime(home);
  return info && (await answers(info.port)) ? info : null;
}

/**
 * Make sure a HUD is running, starting one in the background if needed.
 *
 * @returns {Promise<{ url: string, port: number, pid: number, started: boolean }>}
 */
export async function ensureRunning(home = hudHome()) {
  const running = await findRunning(home);
  if (running) return { ...running, started: false };

  mkdirSync(home, { recursive: true, mode: 0o700 });
  const log = openSync(logFile(home), 'a');
  const child = spawn(process.execPath, [BIN, 'serve'], {
    detached: true,
    stdio: ['ignore', log, log],
    env: { ...process.env, HUD_HOME: home },
  });
  let exited = false;
  child.on('exit', () => {
    exited = true;
  });
  child.unref();

  for (let attempt = 0; attempt < 100 && !exited; attempt += 1) {
    await new Promise((r) => setTimeout(r, 100));
    const info = readRuntime(home);
    if (info?.pid === child.pid && (await answers(info.port))) return { ...info, started: true };
  }
  const why = tail(readFileSync(logFile(home), 'utf8'), 2);
  throw new HudError(`the HUD did not start${why ? `: ${why}` : ''}`, { hint: `Its log is ${logFile(home)}` });
}

/** @returns {Promise<boolean>} true when a running HUD was stopped */
export async function stopRunning(home = hudHome()) {
  const running = await findRunning(home);
  if (!running) return false;
  process.kill(running.pid, 'SIGTERM');
  for (let attempt = 0; attempt < 50; attempt += 1) {
    await new Promise((r) => setTimeout(r, 100));
    if (!(await answers(running.port))) break;
  }
  rmSync(runtimeFile(home), { force: true });
  return true;
}
