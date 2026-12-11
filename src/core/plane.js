import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { HudError, tail } from '../utils/errors.js';
import { planeEnv, run } from '../utils/exec.js';
import { writeFileAtomic } from '../utils/files.js';
import { withLock } from '../utils/lock.js';
import { findTool, renderCompose } from './catalog.js';
import { giveDatabases } from './needs.js';

/**
 * The plane: one Compose project that runs one shared instance of each tool
 * in the catalog, for every project on this machine.
 *
 * This module knows where the plane lives on disk and how to drive it through
 * Docker. What the plane can run is in catalog.js.
 */

/** @typedef {{ plane: string, portOffset: number }} PlaneConfig */
/** @typedef {import('./catalog.js').Tool} Tool */

export function hudHome(env = process.env) {
  return env.HUD_HOME || join(homedir(), '.hud');
}

export const configFile = (home) => join(home, 'config.json');
export const composeFile = (home) => join(home, 'compose.yaml');
const planeLock = (home) => join(home, 'plane.lock');

/** @returns {PlaneConfig} */
export function checkConfig(raw = {}) {
  const plane = raw.plane ?? 'hud';
  const portOffset = raw.portOffset ?? 0;
  if (typeof plane !== 'string' || !/^[a-z][a-z0-9-]*$/.test(plane)) {
    throw new HudError(`plane name "${plane}" must be lowercase letters, digits and hyphens`);
  }
  if (!Number.isInteger(portOffset) || portOffset < 0 || portOffset > 10_000) {
    throw new HudError(`port offset "${portOffset}" must be a whole number from 0 to 10000`);
  }
  return { plane, portOffset };
}

/** @returns {PlaneConfig | null} */
export function readConfig(home = hudHome()) {
  if (!existsSync(configFile(home))) return null;
  try {
    return checkConfig(JSON.parse(readFileSync(configFile(home), 'utf8')));
  } catch (err) {
    if (err instanceof HudError) throw err;
    throw new HudError(`${configFile(home)} is not readable JSON`, { hint: 'Run: hud init' });
  }
}

/** @returns {PlaneConfig} */
export function loadConfig(home = hudHome()) {
  const config = readConfig(home);
  if (!config || !existsSync(composeFile(home))) {
    throw new HudError('this machine is not set up for hud yet', {
      hint: 'Open the HUD by running: hud',
    });
  }
  return config;
}

/**
 * Write the plane's config and Compose file. Needs no running Docker, so the
 * HUD can do it at any time.
 *
 * A home holds one plane: asking for another name or port offset is refused.
 *
 * @param {string} home
 * @param {Partial<PlaneConfig>} [wanted]
 * @returns {Promise<{ config: PlaneConfig, planeFile: 'written' | 'updated' | 'unchanged' }>}
 */
export async function prepareHome(home = hudHome(), wanted = {}) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const existing = readConfig(home);
  const config = checkConfig({
    plane: wanted.plane ?? existing?.plane,
    portOffset: wanted.portOffset ?? existing?.portOffset,
  });
  if (existing && (existing.plane !== config.plane || existing.portOffset !== config.portOffset)) {
    throw new HudError(
      `${home} already holds the plane "${existing.plane}" (port offset ${existing.portOffset})`,
      { hint: 'Set HUD_HOME to another folder to set up a second plane' },
    );
  }
  if (!existing) writeFileAtomic(configFile(home), `${JSON.stringify(config, null, 2)}\n`);

  const planeFile = writePlaneFile(home, config);
  const check = await planeCompose(home, config, ['config', '--quiet']);
  if (check.code !== 0) {
    throw new HudError(`Docker Compose rejects ${composeFile(home)}: ${tail(check.stderr)}`);
  }
  return { config, planeFile };
}

/**
 * Bring the plane's Compose file in line with the catalog.
 *
 * The file is derived, so it is rewritten whenever it differs: after an
 * upgrade the catalog may have a version the file on disk has never heard of.
 *
 * @returns {'written' | 'updated' | 'unchanged'}
 */
export function writePlaneFile(home, config) {
  const yaml = renderCompose(config);
  const before = existsSync(composeFile(home)) ? readFileSync(composeFile(home), 'utf8') : null;
  if (before !== yaml) writeFileAtomic(composeFile(home), yaml);
  return before === null ? 'written' : before === yaml ? 'unchanged' : 'updated';
}

/** @returns {Promise<{ engine: string, compose: string }>} */
export async function dockerVersions() {
  const engine = await run('docker', ['version', '--format', '{{.Server.Version}}']);
  if (engine.code !== 0) {
    throw new HudError(`Docker is not answering: ${tail(engine.stderr, 1)}`, {
      hint: 'Start Docker Desktop and try again',
    });
  }
  const compose = await run('docker', ['compose', 'version', '--short']);
  if (compose.code !== 0) {
    throw new HudError('Docker Compose is not available ("docker compose version" failed)');
  }
  return { engine: engine.stdout.trim(), compose: compose.stdout.trim() };
}

/** Run `docker compose` against the plane, whatever project is calling us. */
export function planeCompose(home, config, args) {
  return run(
    'docker',
    ['compose', '-p', config.plane, '-f', composeFile(home), '--project-directory', home, ...args],
    { env: planeEnv(), cwd: home },
  );
}

/**
 * @param {Tool} tool
 * @returns {Promise<'missing' | 'stopped' | 'starting' | 'healthy'>}
 */
export async function containerState(tool) {
  const result = await run('docker', [
    'container',
    'inspect',
    '-f',
    '{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}',
    tool.container,
  ]);
  if (result.code !== 0) return 'missing';
  const [running, health] = result.stdout.trim().split(' ');
  if (running !== 'true') return 'stopped';
  // A tool without a health check is ready as soon as it runs.
  return health === 'healthy' || health === 'none' ? 'healthy' : 'starting';
}

/**
 * Make sure the shared network exists. Call while holding the plane lock:
 * Docker does not stop two concurrent creates from making two networks with
 * one name.
 *
 * @returns {Promise<boolean>} true when the network was created just now
 */
export async function ensureNetwork(config) {
  const found = await run('docker', ['network', 'inspect', '-f', '{{.Name}}', config.plane]);
  if (found.code === 0) return false;
  const created = await run('docker', ['network', 'create', config.plane]);
  if (created.code !== 0) {
    throw new HudError(`could not create the Docker network "${config.plane}": ${tail(created.stderr)}`);
  }
  return true;
}

export function withPlaneLock(home, fn, options) {
  return withLock(planeLock(home), fn, options);
}

/**
 * Wait until a tool is ready, or say why it will not be. Runs without the
 * plane lock: a tool that takes minutes to become healthy must not hold up
 * every other start, stop and save.
 */
async function waitReady(tool, timeoutMs = 300_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = await run('docker', [
      'container',
      'inspect',
      '-f',
      '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.State.ExitCode}}',
      tool.container,
    ]);
    const [status, health, exitCode] = found.code === 0 ? found.stdout.trim().split(' ') : ['missing'];
    if (status === 'running' && (health === 'healthy' || health === 'none')) return;
    const hint = `Look at: docker logs ${tool.container}`;
    if (status === 'running' && health === 'unhealthy') throw new HudError(`${tool.service} started but is not healthy`, { hint });
    if (status === 'exited' || status === 'dead') throw new HudError(`${tool.service} stopped as it started (exit code ${exitCode})`, { hint });
    if (Date.now() > deadline) throw new HudError(`${tool.service} did not become ready within ${Math.round(timeoutMs / 1000)} seconds`, { hint });
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

/**
 * Make sure a tool is running and ready.
 *
 * The usual case is one cheap `docker inspect`. Only when the tool is not
 * healthy does hud take the plane lock and let Compose start it.
 *
 * @param {string} home
 * @param {PlaneConfig} config
 * @param {Tool} tool
 * @param {{ force?: boolean, onStart?: (info: { pull: boolean }) => void, onNeed?: (other: Tool) => void }} [options]
 * @returns {Promise<boolean>} true when the tool was already healthy
 */
export async function ensureInstance(home, config, tool, { force = false, onStart, onNeed } = {}) {
  if (!force && (await containerState(tool)) === 'healthy') return true;

  // A tool that keeps its data on another starts that one first, then gets its
  // database there (see needs.js). A needed tool needs nothing itself.
  for (const need of tool.needs ?? []) {
    const other = findTool(config, need.id);
    if (!other) throw new HudError(`${tool.name} keeps its data in ${need.id}, which is not in the catalog`);
    if ((await containerState(other)) !== 'healthy') onNeed?.(other);
    await ensureInstance(home, config, other);
  }
  if (tool.needs?.length) await giveDatabases(home, config, tool);

  await withPlaneLock(home, async () => {
    if (!force && (await containerState(tool)) === 'healthy') return;
    const image = await run('docker', ['image', 'inspect', '-f', '{{.Id}}', tool.image]);
    onStart?.({ pull: image.code !== 0 });
    writePlaneFile(home, config);
    await ensureNetwork(config);
    // Only the start itself is done under the lock; waiting for the tool to be
    // ready is not (see waitReady).
    const result = await planeCompose(home, config, ['up', '-d', tool.service]);
    if (result.code !== 0) {
      throw new HudError(`could not start ${tool.service}: ${tail(result.stderr)}`, {
        hint: `Look at: docker logs ${tool.container}`,
      });
    }
  });
  await waitReady(tool);
  return false;
}
