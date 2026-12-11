import { copyFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { SECRET, catalog, findTool, reloadCatalog } from '../core/catalog.js';
import * as projects from '../core/projects.js';
import { forgetDatabases } from '../core/needs.js';
import { containerState, ensureInstance, planeCompose, withPlaneLock } from '../core/plane.js';
import * as project from '../core/project.js';
import { describeSync, syncCatalog as downloadCatalog } from '../core/sync.js';
import { HudError, tail } from '../utils/errors.js';
import { run } from '../utils/exec.js';
import { humanSize } from '../utils/files.js';
import { withLock } from '../utils/lock.js';
import { tenantName } from '../utils/names.js';

/**
 * Everything the HUD can do, apart from showing state.
 *
 * Each function either answers at once (logs, connection details) or starts a
 * job and returns it. Jobs report through the state stream.
 */

/** @typedef {{ home: string, config: import('../core/plane.js').PlaneConfig, jobs: import('./jobs.js').Jobs, reload?: () => void }} Context */

/** A path as people write it: under the home folder it starts with ~. */
function shown(path) {
  const home = homedir();
  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

function tool(ctx, id) {
  const found = findTool(ctx.config, id);
  if (!found) throw new HudError(`there is no tool called "${id}"`);
  return found;
}

async function compose(ctx, args, what) {
  const result = await planeCompose(ctx.home, ctx.config, args);
  if (result.code !== 0) throw new HudError(`could not ${what}: ${tail(result.stderr)}`);
}

const TOOL_ACTIONS = {
  /** Provision a tool, or start one that was stopped. */
  start: {
    title: (t) => `Start ${t.name}`,
    async run(ctx, t, progress) {
      await ensureInstance(ctx.home, ctx.config, t, {
        force: true,
        onStart: ({ pull }) => progress(pull ? `Downloading ${t.image}` : 'Starting'),
        onNeed: (other) => progress(`Starting ${other.name} first: ${t.name} keeps its data there`),
      });
      return 'Running';
    },
  },
  stop: {
    title: (t) => `Stop ${t.name}`,
    async run(ctx, t) {
      await withPlaneLock(ctx.home, () => compose(ctx, ['stop', t.service], `stop ${t.service}`));
      return 'Stopped. Its data is kept';
    },
  },
  restart: {
    title: (t) => `Restart ${t.name}`,
    async run(ctx, t, progress) {
      await withPlaneLock(ctx.home, () => compose(ctx, ['restart', t.service], `restart ${t.service}`));
      progress('Waiting for it to be ready');
      await ensureInstance(ctx.home, ctx.config, t, { force: true });
      return 'Running';
    },
  },
  /**
   * Remove the container. The volumes the tool file names, and so the data,
   * stay. `-v` takes only the nameless ones an image declares on its own, which
   * nothing could ever find again.
   */
  remove: {
    title: (t) => `Remove ${t.name}`,
    async run(ctx, t) {
      await withPlaneLock(ctx.home, () =>
        compose(ctx, ['rm', '--stop', '--force', '-v', t.service], `remove ${t.service}`),
      );
      return 'Removed. Its data is kept for the next start';
    },
  },
  /** Remove the container and delete its volumes. There is no undo. */
  purge: {
    title: (t) => `Delete ${t.name} and its data`,
    async run(ctx, t) {
      await withPlaneLock(ctx.home, async () => {
        await compose(ctx, ['rm', '--stop', '--force', '-v', t.service], `remove ${t.service}`);
        for (const volume of t.volumes) {
          const name = `${ctx.config.plane}_${volume}`;
          const removed = await run('docker', ['volume', 'rm', name]);
          if (removed.code !== 0 && !/no such volume/i.test(removed.stderr)) {
            throw new HudError(`could not delete the volume ${name}: ${tail(removed.stderr)}`);
          }
        }
      });
      // Its databases on other tools are its data too.
      const kept = t.needs.length ? await forgetDatabases(ctx.home, ctx.config, t) : [];
      if (kept.length) return `Deleted. Its database ${kept.join(' and ')} is kept, because that is not running: delete it there`;
      return 'Deleted, with all of its data';
    },
  },
};

export const toolActions = Object.keys(TOOL_ACTIONS);

/** @param {Context} ctx */
export function runToolAction(ctx, id, action) {
  const t = tool(ctx, id);
  const spec = TOOL_ACTIONS[action];
  if (!spec) throw new HudError(`"${action}" is not something the HUD can do to a tool`);
  return ctx.jobs.start({ tool: t.id, action, title: spec.title(t) }, (progress) =>
    spec.run(ctx, t, progress),
  );
}

/** The last lines a tool wrote. */
export async function toolLogs(ctx, id, lines = 300) {
  const t = tool(ctx, id);
  const count = Math.min(Math.max(Number.parseInt(lines, 10) || 300, 10), 2000);
  const result = await run('docker', ['logs', '--tail', String(count), t.container], {
    timeoutMs: 15_000,
  });
  if (result.code !== 0) throw new HudError(`${t.name} has not been started yet, so it has no logs`);
  // Docker keeps the two streams apart; a tool's log is both, and most tools write to only one.
  return [result.stdout, result.stderr].filter(Boolean).join('\n');
}

/**
 * A tool's connection details with its password filled in.
 *
 * The password is read from inside the running instance each time. The HUD
 * keeps no copy.
 */
export async function toolConnect(ctx, id) {
  const t = tool(ctx, id);
  const entries = t.connect;
  if (!entries.some((entry) => entry.secret)) return entries;

  const result = await run('docker', ['exec', t.container, 'cat', t.passwordFile], { timeoutMs: 10_000 });
  if (result.code !== 0) throw new HudError(`${t.name} has to be running to show its password`);
  const password = result.stdout.trim();
  return entries.map((entry) =>
    entry.secret ? { ...entry, value: entry.value.replace(SECRET, password) } : entry,
  );
}

/** Read the catalog from disk again: after a sync, or after `hud sync` in a terminal. */
export function reloadTools(ctx) {
  reloadCatalog();
  ctx.reload?.();
  return { ok: true };
}

/** Bring the catalog up to date from GitHub, and show the result at once. */
export function syncCatalog(ctx) {
  return ctx.jobs.start({ tool: 'catalog', action: 'sync', title: 'Sync the catalog' }, async (progress) => {
    progress('Downloading the tool files from GitHub');
    const result = await downloadCatalog(ctx.home);
    reloadTools(ctx);
    return describeSync(result).replace(/^./, (first) => first.toUpperCase());
  });
}

/** Start Docker Desktop. Only macOS has one command for this. */
export function startDocker(ctx) {
  if (process.platform !== 'darwin') {
    throw new HudError('starting Docker from the HUD is only available on macOS');
  }
  return ctx.jobs.start({ tool: 'docker', action: 'start', title: 'Start Docker Desktop' }, async (progress) => {
    const opened = await run('open', ['-a', 'Docker']);
    if (opened.code !== 0) throw new HudError(`could not open Docker Desktop: ${tail(opened.stderr)}`);
    progress('Waiting for Docker to answer');
    for (let attempt = 0; attempt < 90; attempt += 1) {
      const ready = await run('docker', ['version', '--format', '{{.Server.Version}}'], { timeoutMs: 5_000 });
      if (ready.code === 0) return `Docker ${ready.stdout.trim()} is running`;
      await new Promise((r) => setTimeout(r, 2_000));
    }
    throw new HudError('Docker Desktop did not answer within three minutes');
  });
}

// ---------------------------------------------------------------------------
// Project databases, on any tool with a projects: section
// ---------------------------------------------------------------------------


function databaseTool(ctx, id) {
  const t = tool(ctx, id);
  if (!t.databases) throw new HudError(`${t.name} does not keep a database per project`);
  return t;
}

function databaseName(t, name) {
  if (!/^[a-z0-9_]{1,63}$/.test(String(name)) || t.projects.reserved.includes(name)) {
    throw new HudError(
      `"${name}" cannot be a ${t.projects.called} name. Use lowercase letters, digits and underscores (at most 63)`,
    );
  }
  return name;
}

/** The variables a project's env file gets for one of its databases on a tool. */
function envFileFor(t, tenant, password) {
  const values = projects.envValues(t, tenant, password);
  return Object.fromEntries(Object.entries(values).map(([suffix, value]) => [`${t.kind.toUpperCase()}_${suffix}`, value]));
}

async function requireRunning(t) {
  if ((await containerState(t)) !== 'healthy') throw new HudError(`${t.name} is not running`);
}

/** The folder a database was created for, as its login records it. */
async function folderOf(t, name) {
  const found = (await projects.list(t)).find((db) => db.name === name);
  if (!found) throw new HudError(`there is no ${t.projects.called} "${name}" on ${t.name}`);
  return found.folder;
}

/**
 * Create a database and its login from the HUD.
 *
 * A database belongs to a folder, like the ones projects get through Docker
 * Compose. Without a folder it gets one inside hud's own home.
 */
export function createDatabase(ctx, id, { name, folder } = {}) {
  const t = databaseTool(ctx, id);
  const tenant = databaseName(t, name);
  let path = folder ? String(folder).trim().replace(/^~(?=$|\/)/, homedir()) : join(ctx.home, 'databases', tenant);
  if (!isAbsolute(path)) throw new HudError('give the folder as a full path, for example ~/Projects/site-a/.hud');
  path = resolve(path);

  const called = t.projects.called;
  return ctx.jobs.start({ tool: t.id, action: 'create-database', title: `Create ${called} ${tenant}` }, async () => {
    await requireRunning(t);
    const dir = project.openFolder(path);
    return withLock(project.lockFile(dir), async () => {
      let password = '';
      if (projects.hasLogin(t)) {
        password = project.readTenant(dir, t.kind)?.password ?? project.newPassword();
        project.writeTenant(dir, t.kind, { database: tenant, username: tenant, password, instance: t.service });
      }
      const login = await projects.provision(t, { tenant, password, key: password ? project.keyOf(password) : '', dir });
      if (login.status === 'conflict') {
        throw new HudError(
          `${called} ${tenant} already exists on ${t.name}${login.owner ? ` and belongs to ${shown(login.owner)}` : ''}`,
        );
      }
      project.updateEnvFile(dir, envFileFor(t, tenant, password));
      return `Created. ${projects.hasLogin(t) ? 'Its connection string is' : 'Its settings are'} in ${shown(join(dir, 'env'))}`;
    });
  });
}

/** Save a database into its folder now, by the same rules as `docker compose down`. */
export function saveDatabase(ctx, id, name) {
  const t = databaseTool(ctx, id);
  const tenant = databaseName(t, name);
  if (!projects.keepsCopies(t)) throw new HudError(`${t.name} keeps no saved copies: a ${t.projects.called} stays on the server`);
  return ctx.jobs.start({ tool: t.id, action: 'save-database', title: `Save database ${tenant}` }, async () => {
    await requireRunning(t);
    const folder = await folderOf(t, tenant);
    if (!folder) throw new HudError(`database ${tenant} was not created by hud, so it has no folder to save into`);
    if (!existsSync(folder)) throw new HudError(`the folder this database belongs to is gone: ${shown(folder)}`);
    return withLock(project.lockFile(folder), async () => {
      const state = await projects.inspect(t, tenant);
      if (state.empty) throw new HudError(`database ${tenant} is empty; there is nothing to save`);
      const archive = projects.archivePath(folder, t);
      const bytes = await projects.save(t, tenant, archive);
      return `Saved ${humanSize(bytes)} to ${shown(archive)}`;
    });
  });
}

/** Drop a database and its login. The saved copy in the project folder is not touched. */
export function removeDatabase(ctx, id, name) {
  const t = databaseTool(ctx, id);
  const tenant = databaseName(t, name);
  return ctx.jobs.start({ tool: t.id, action: 'remove-database', title: `Delete ${t.projects.called} ${tenant}` }, async () => {
    await requireRunning(t);
    await folderOf(t, tenant); // refuses a name that is not there
    await projects.remove(t, tenant);
    return projects.keepsCopies(t) ? 'Deleted from the server. A saved copy in the project folder, if any, is untouched' : 'Deleted from the server';
  });
}

/** The connection string of a database, if its folder is on this machine. */
export async function databaseUri(ctx, id, name) {
  const t = databaseTool(ctx, id);
  const tenant = databaseName(t, name);
  await requireRunning(t);
  const folder = await folderOf(t, tenant);
  // Without logins there is nothing secret: the settings are the variables themselves.
  if (!projects.hasLogin(t)) {
    return Object.entries(envFileFor(t, tenant, '')).map(([name, value]) => `${name}=${value}`).join('\n');
  }
  const login = folder ? project.readTenant(folder, t.kind) : null;
  if (!login) {
    throw new HudError(
      folder
        ? `the login for ${tenant} is kept in ${shown(folder)}, which is not readable here`
        : `database ${tenant} was not created by hud, so hud has no login for it`,
    );
  }
  return projects.connectionString(t, tenant, login.password);
}

// ---------------------------------------------------------------------------
// Adopting a database from a container hud does not run
// ---------------------------------------------------------------------------

/** A container's image, read from Docker. Refuses hud's own containers. */
async function foreignContainer(ctx, container) {
  if (!/^[\w][\w.-]*$/.test(String(container ?? ''))) throw new HudError('give the container by its name, as docker ps shows it');
  const found = await run('docker', ['container', 'inspect', '-f', '{{.Config.Image}}|{{.State.Running}}|{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.project.working_dir"}}', container]);
  if (found.code !== 0) throw new HudError(`there is no container called "${container}"`, { hint: 'docker ps lists them' });
  const [image, running, project, folder] = found.stdout.trim().split('|');
  if (project === ctx.config.plane) throw new HudError(`${container} is one of hud's own tools: its databases are already hud's`);
  if (running !== 'true') throw new HudError(`${container} is not running. Start it, so its databases can be read`);
  return { container, image, project: project || null, folder: folder || null };
}

/** The tools that can read databases out of this image, newest version first. */
function adopters(ctx, image) {
  return catalog(ctx.config).filter((t) => projects.canAdoptFrom(t, image));
}

/** The version of `kind` to adopt a server of `serverVersion` into: the oldest that is at least as new. */
function adoptTarget(choices, serverVersion) {
  const major = Number(String(serverVersion).split('.')[0]);
  const byAge = [...choices].sort((a, b) => Number(a.version ?? 0) - Number(b.version ?? 0));
  return byAge.find((t) => t.version === null || Number(t.version) >= major) ?? byAge.at(-1);
}

/**
 * What is in a container hud does not run: which tool can read it, its
 * server version, and its databases with exact counts. Changes nothing.
 */
export async function inspectContainer(ctx, container, login = {}) {
  const found = await foreignContainer(ctx, container);
  const choices = adopters(ctx, found.image);
  if (choices.length === 0) {
    const kinds = [...new Set(catalog(ctx.config).filter((t) => t.projects?.adopt).map((t) => t.kind))];
    throw new HudError(`hud cannot read databases out of ${found.image}. It can out of: ${kinds.join(', ')}`);
  }
  const { version, databases } = await projects.listSource(choices[0], container, login);
  const target = adoptTarget(choices, version);
  return { ...found, kind: target.kind, serverVersion: version, suggested: target.id, objects: target.projects.objects, databases };
}

/**
 * Copy one database out of a container hud does not run into a project's own
 * database on hud. The container is read, never changed or stopped.
 *
 * Every step keeps the project's data safe: a copy goes to ~/.hud/backups
 * first; the hud database has to be empty; a saved copy already in the folder
 * is kept beside the new one; the counts on both sides have to match.
 */
export function adoptDatabase(ctx, { container, database, folder, name, tool: id, user, password, port } = {}) {
  if (!folder || !isAbsolute(String(folder).replace(/^~(?=$|\/)/, homedir()))) {
    throw new HudError("give the project's data folder as a full path, for example ~/Projects/site-a/.hud");
  }
  const path = resolve(String(folder).replace(/^~(?=$|\/)/, homedir()));
  const login = { user, password, port };
  return ctx.jobs.start({ tool: id ?? `adopt:${container}`, action: 'adopt-database', title: `Adopt ${database} from ${container}` }, async (progress) => {
    const found = await inspectContainer(ctx, container, login);
    const from = found.databases.find((db) => db.name === database);
    if (!from) throw new HudError(`${container} has no database "${database}". It has: ${found.databases.map((db) => db.name).join(', ') || 'none'}`);
    const t = id ? tool(ctx, id) : tool(ctx, found.suggested);
    if (t.kind !== found.kind) throw new HudError(`${container} runs ${found.kind}, so its databases go to ${found.kind}, not ${t.name}`);
    if (t.version !== null && Number(t.version) < Number(found.serverVersion.split('.')[0])) {
      throw new HudError(`${container} runs ${t.title} ${found.serverVersion}, newer than ${t.name}. Adopt into ${found.suggested}`);
    }
    // The name Docker Compose would give the project: its folder's.
    const tenant = databaseName(t, name ?? tenantName(basename(path) === '.hud' ? basename(dirname(path)) : basename(path), t.projects.reserved));

    progress(`Starting ${t.name}`);
    await ensureInstance(ctx.home, ctx.config, t);
    const dir = project.openFolder(path);
    return withLock(project.lockFile(dir), async () => {
      const password = project.readTenant(dir, t.kind)?.password ?? project.newPassword();
      project.writeTenant(dir, t.kind, { database: tenant, username: tenant, password, instance: t.service });
      const own = await projects.provision(t, { tenant, password, key: project.keyOf(password), dir });
      if (own.status === 'conflict') {
        throw new HudError(`database ${tenant} already exists on ${t.name}${own.owner ? ` and belongs to ${shown(own.owner)}` : ''}`);
      }
      if (!own.empty) throw new HudError(`database ${tenant} on ${t.name} already has data. Adopting only fills an empty database`);

      progress(`Copying ${database} out of ${container}`);
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
      const backups = join(ctx.home, 'backups');
      mkdirSync(backups, { recursive: true });
      const backup = join(backups, `${container}-${database}-${stamp}-${t.projects.archive}`);
      const bytes = await projects.dumpSource(t, container, database, backup, login);

      // The project's saved copy becomes this one; one it already had is kept beside it.
      const archive = projects.archivePath(dir, t);
      mkdirSync(dirname(archive), { recursive: true });
      const kept = existsSync(archive) ? `${archive}.before-adopt-${stamp}` : null;
      if (kept) renameSync(archive, kept);
      copyFileSync(backup, archive);

      progress(`Loading it into ${tenant} on ${t.name}`);
      await projects.load(t, tenant, archive);
      const objects = await projects.countObjects(t, tenant);
      if (objects !== from.objects) {
        throw new HudError(`the copy has ${objects} ${t.projects.objects}, ${container} has ${from.objects}. Nothing was changed in ${container}; the copy is in ${shown(backup)}`);
      }
      const uri = projects.connectionString(t, tenant, password);
      project.updateEnvFile(dir, Object.fromEntries(projects.envNames(t, t.kind.toUpperCase()).map((n) => [n, uri])));
      return `Adopted ${database} (${objects} ${t.projects.objects}, ${Math.round(bytes / 1024)} KB copied) as ${tenant} on ${t.name}. ` +
        `${container} is unchanged. Backup: ${shown(backup)}. Connection string: ${shown(join(dir, 'env'))}` +
        (kept ? `. The folder's earlier saved copy is kept as ${shown(kept)}` : '');
    });
  });
}
