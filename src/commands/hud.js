import { spawn } from 'node:child_process';
import { hudHome } from '../core/plane.js';
import {
  clearRuntime,
  ensureRunning,
  findRunning,
  startServer,
  stopRunning,
  writeRuntime,
} from '../server/index.js';
import { parseFlags } from '../utils/args.js';
import { HudError } from '../utils/errors.js';

/**
 * The commands around the HUD itself: open it, run its server, stop it.
 */

function flagsOf(argv, spec) {
  try {
    return parseFlags(argv, spec).flags;
  } catch (err) {
    throw new HudError(err.message, { hint: 'Run: hud --help' });
  }
}

/** Open a URL in the default browser. Quietly does nothing where it cannot. */
function openInBrowser(url) {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
  try {
    spawn(command, [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  } catch {
    // The URL is printed either way.
  }
}

/** `hud`: start the HUD if it is not running, and show it. */
export async function openCommand(argv, { out = console.log } = {}) {
  const flags = flagsOf(argv, { boolean: ['no-open'] });
  const hud = await ensureRunning(hudHome());
  out(`local.hud is ${hud.started ? 'now running' : 'running'} at ${hud.url}`);
  if (!flags['no-open'] && process.env.HUD_NO_OPEN !== '1') openInBrowser(hud.url);
  return 0;
}

/** `hud serve`: run the server in this terminal until it is interrupted. */
export async function serveCommand(argv, { out = console.log } = {}) {
  flagsOf(argv, {});
  const home = hudHome();
  if (await findRunning(home)) throw new HudError('a HUD is already running for this home', { hint: 'Run: hud stop' });

  const server = await startServer({ home });
  writeRuntime(home, server.port);
  out(`local.hud is running at ${server.url}`);

  await new Promise((resolve) => {
    const stop = () => resolve();
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
  clearRuntime(home);
  await server.close();
  return 0;
}

/** `hud stop` */
export async function stopCommand(argv, { out = console.log } = {}) {
  flagsOf(argv, {});
  out((await stopRunning(hudHome())) ? 'local.hud stopped. Tools on the plane keep running.' : 'local.hud is not running.');
  return 0;
}

/** `hud status` */
export async function statusCommand(argv, { out = console.log } = {}) {
  flagsOf(argv, {});
  const running = await findRunning(hudHome());
  out(running ? `local.hud is running at ${running.url}` : 'local.hud is not running. Start it with: hud');
  return running ? 0 : 1;
}
