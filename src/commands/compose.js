import { existsSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { findTool, findVersion, loadCatalog, resolveVersion, useSyncedCatalog, versionsOf } from '../core/catalog.js';
import * as projects from '../core/projects.js';
import { containerState, ensureInstance, hudHome, loadConfig } from '../core/plane.js';
import * as project from '../core/project.js';
import { syncedDir } from '../core/sync.js';
import { parseComposeArgs } from '../utils/args.js';
import { HudError } from '../utils/errors.js';
import { run } from '../utils/exec.js';
import { humanSize } from '../utils/files.js';
import { withLock } from '../utils/lock.js';
import { composeEnvPrefix, isEnvName, safeEnvPrefix, tenantName } from '../utils/names.js';
import * as protocol from '../utils/protocol.js';

/**
 * `hud compose ...`: hud as a Docker Compose provider.
 *
 * A project declares a database like this, and Compose calls hud for it on
 * `up`, `stop` and `down`:
 *
 *   mongodb:
 *     provider:
 *       type: hud
 *       options:
 *         engine: mongo      # any tool whose file has a projects: section
 *         version: "7"
 *     volumes:
 *       - ./.hud:/hud        # the project's data folder
 *
 * What hud does inside the tool is in that tool's file; this module keeps
 * the rules around it (catalog/README.md, "Project databases").
 */

/** Older names engines were asked for by. */
const ALIASES = { mongodb: 'mongo', postgresql: 'postgres' };

// Compose passes a command only the options its metadata declares, and refuses
// to run when a required one is missing from the compose file.
const PARAMETERS = [
  {
    name: 'engine',
    description: 'Which tool to give this project a database on, e.g. mongo, postgres or mysql',
    required: true,
    type: 'string',
  },
  {
    name: 'version',
    description: 'Major version of the engine, for example "7". Needed for engines that come in versions',
    required: false,
    type: 'string',
  },
  {
    name: 'env',
    description: 'Also set this exact variable name to the connection string',
    required: false,
    type: 'string',
  },
];

export const METADATA = {
  description: 'A database for this project on the shared local.hud plane',
  up: { parameters: PARAMETERS },
  down: { parameters: PARAMETERS },
  stop: { parameters: PARAMETERS },
};

/**
 * @param {string[]} argv what Compose passed after `hud compose`
 * @returns {Promise<number>} exit code
 */
export async function composeCommand(argv) {
  const args = parseComposeArgs(argv);
  switch (args.command) {
    case 'metadata':
      process.stdout.write(`${JSON.stringify(METADATA)}\n`);
      return 0;
    case 'up':
      return up(await context(args));
    case 'down':
    case 'stop':
      return saveOnTheWayDown(args);
    default:
      throw new HudError(
        '"hud compose" is called by Docker Compose for services with provider type "hud"',
      );
  }
}

/** Everything a command needs to know, checked before anything is touched. */
async function context({ project: projectName, service, options }) {
  if (!service) throw new HudError('Compose did not pass a service name');
  const home = hudHome();
  useSyncedCatalog(syncedDir(home)); // the same catalog the HUD of this plane shows
  const kind = ALIASES[options.engine] ?? options.engine;
  const engines = loadCatalog().filter((d) => d.projects).map((d) => d.kind);
  if (!engines.includes(kind)) {
    throw new HudError(`engine "${options.engine ?? ''}" cannot give a project its own database (it can on: ${engines.join(', ')})`);
  }
  // Refused before anything is read or touched.
  if (versionsOf(kind).length) {
    if (!options.version) throw new HudError(`say which version of ${kind}, e.g. version: "${versionsOf(kind)[0]}". It has ${versionsOf(kind).join(', ')}`);
    resolveVersion(kind, options.version);
  }
  if (options.env !== undefined && !isEnvName(options.env)) {
    throw new HudError(`option env: "${options.env}" is not a usable variable name`);
  }

  const config = loadConfig(home);
  const inst = versionsOf(kind).length ? findVersion(config, kind, options.version) : findTool(config, kind);
  return {
    home,
    config,
    inst,
    projectName,
    tenant: tenantName(projectName, inst.projects.reserved),
    service,
    options,
    folderPath: await findFolder(service),
  };
}

/**
 * Where this project keeps its data.
 *
 * Compose runs a provider in whatever directory `docker compose` was started
 * from, which need not be the project's. So the project names the folder as a
 * volume on the service, and hud asks Compose for the path as Compose resolved
 * it.
 */
async function findFolder(service) {
  if (process.env.HUD_FOLDER) return resolve(process.env.HUD_FOLDER);
  if (!protocol.accepts('get-service-config')) {
    throw new HudError('this Docker Compose cannot tell hud where the project folder is', {
      hint: 'Update Docker Compose, or set HUD_FOLDER when calling hud by hand',
    });
  }
  const config = await protocol.requestServiceConfig();
  const bind = config?.volumes?.find((volume) => volume.type === 'bind' && volume.source);
  if (!bind) {
    throw new HudError(
      `service "${service}" does not name this project's data folder. Add "volumes: [./.hud:/hud]" to it`,
    );
  }
  return bind.source;
}

/** A path as the person sees it from the project, e.g. .hud/mongo/current.archive.gz */
const shown = (folder, file) => relative(dirname(folder), file);

async function up(ctx) {
  const { inst, tenant, service, options } = ctx;
  const folder = project.openFolder(ctx.folderPath);

  return withLock(project.lockFile(folder), async () => {
    const called = inst.projects.called;
    // The password is stored before the login is made. Whichever step a crash
    // interrupts, the next `up` finds a state it can continue from. A tool
    // without logins (Temporal's namespaces) has none to store.
    let password = '';
    if (projects.hasLogin(inst)) {
      password = project.readTenant(folder, inst.kind)?.password ?? project.newPassword();
      project.writeTenant(folder, inst.kind, {
        database: tenant,
        username: tenant,
        password,
        instance: inst.service,
      });
    }

    const login = await provision(ctx, {
      tenant,
      password,
      key: password ? project.keyOf(password) : '',
      dir: folder,
      adopt: process.env.HUD_ADOPT === '1',
    });
    if (login.status === 'conflict') {
      const owner = login.owner ? `another folder (${login.owner})` : 'something other than this folder';
      throw new HudError(`${called} ${tenant} on ${inst.service} belongs to ${owner}`, {
        hint: `Give this project its own name (docker compose -p <name> up, or "name:" in the compose file), or take the ${called} over with HUD_ADOPT=1`,
      });
    }

    // Guard: an archive is loaded only into an empty database.
    const archive = projects.keepsCopies(inst) ? projects.archivePath(folder, inst) : null;
    const load = archive !== null && login.empty === true && project.hasData(archive);
    if (load) {
      protocol.info(`loading ${shown(folder, archive)} into ${inst.service}`);
      await projects.load(inst, tenant, archive).catch((err) => {
        if (!(err instanceof HudError)) throw err;
        throw new HudError(`could not load ${shown(folder, archive)}: ${err.message}`, {
          hint: err.hint,
        });
      });
    }

    const values = projects.envValues(inst, tenant, password);
    const uri = projects.connectionString(inst, tenant, password);
    if (options.env && uri === null) {
      throw new HudError(`option env: gives one variable the connection string, and ${inst.title} has none: it sets ${projects.envSuffixes(inst).join(' and ')}`);
    }
    const prefix = safeEnvPrefix(service);
    const exact = options.env ? { [options.env]: uri } : {};
    const named = (p) => Object.fromEntries(Object.entries(values).map(([suffix, value]) => [`${p}_${suffix}`, value]));
    const onDisk = { ...named(prefix), ...exact };
    const before = project.readEnvFile(folder);
    const replaced = Object.fromEntries(
      Object.keys(onDisk)
        .filter((name) => before.has(name) && before.get(name) !== onDisk[name])
        .map((name) => [name, before.get(name)]),
    );
    project.updateEnvFile(folder, onDisk);

    // Compose adds the service name in front: mongodb -> MONGODB_URI.
    for (const [suffix, value] of Object.entries(values)) protocol.setenv(suffix, value);
    // It keeps hyphens and dots in that prefix (my-db -> MY-DB_URI), which no
    // shell or config loader can read, so such services also get MY_DB_URI.
    const usable = prefix === composeEnvPrefix(service) ? {} : named(prefix);
    const verbatim = { ...usable, ...exact };
    if (Object.keys(verbatim).length > 0) {
      if (protocol.accepts('rawsetenv')) {
        for (const [name, value] of Object.entries(verbatim)) protocol.rawsetenv(name, value);
      } else if (options.env) {
        throw new HudError('option env: needs a newer Docker Compose (one that accepts rawsetenv)');
      }
    }

    // Compose chose which containers to keep before it called hud, from the
    // values it read out of .hud/env. If hud has just replaced one of those
    // (another version, a reset login), a container Compose decided to keep
    // would go on using the old connection string. The file is correct now,
    // so stopping here makes the next run recreate that container.
    if (Object.keys(replaced).length > 0) {
      const stale = await containersHolding(ctx.projectName, replaced);
      if (stale.length > 0) {
        throw new HudError(
          `the connection string for ${service} changed, and ${stale.join(', ')} still ${stale.length === 1 ? 'holds' : 'hold'} the old one`,
          { hint: 'Run the same command again: Compose will then recreate it with the new value' },
        );
      }
    }

    protocol.info(
      load
        ? `loaded ${shown(folder, archive)} into ${inst.service} as database ${tenant}`
        : `${called} ${tenant} ready on ${inst.service}`,
    );
    return 0;
  });
}

/**
 * Names of this Compose project's containers, running or stopped, whose
 * environment has one of `vars` set to exactly the given value.
 *
 * @param {string} projectName
 * @param {Record<string, string>} vars
 * @returns {Promise<string[]>}
 */
async function containersHolding(projectName, vars) {
  const list = await run('docker', [
    'ps',
    '-aq',
    '--filter',
    `label=com.docker.compose.project=${projectName}`,
  ]);
  const ids = list.stdout.split('\n').filter(Boolean);
  if (list.code !== 0 || ids.length === 0) return [];

  const inspected = await run('docker', ['inspect', '-f', '{{.Name}}\t{{json .Config.Env}}', ...ids]);
  const stale = [];
  for (const line of inspected.stdout.split('\n').filter(Boolean)) {
    const [name, json] = line.split('\t');
    const env = new Map(
      (JSON.parse(json || 'null') ?? []).map((entry) => {
        const eq = entry.indexOf('=');
        return [entry.slice(0, eq), entry.slice(eq + 1)];
      }),
    );
    const holds = Object.entries(vars).some(([key, value]) => env.get(key) === value);
    if (holds) stale.push(name.replace(/^\//, ''));
  }
  return stale;
}

/**
 * Start the instance if needed, then create or check the project's login.
 *
 * An instance that `docker inspect` calls healthy can still be on its way down
 * (the health check runs once a minute). If the login step fails in that case,
 * let Compose bring the instance up properly and try once more.
 */
async function provision(ctx, request) {
  const { home, config, inst } = ctx;
  const wasHealthy = await ensureInstance(home, config, inst, {
    onStart: ({ pull }) =>
      protocol.info(
        pull
          ? `pulling ${inst.image} and starting ${inst.service} (this can take a few minutes)`
          : `starting ${inst.service}`,
      ),
  });
  try {
    return await projects.provision(inst, request);
  } catch (err) {
    if (!wasHealthy) throw err;
    await ensureInstance(home, config, inst, { force: true });
    return projects.provision(inst, request);
  }
}

/**
 * `down` and `stop`: save the database into the project folder.
 *
 * This never fails the command. If the save cannot happen, nothing is lost
 * (the database is still on the plane and the previous archive is untouched),
 * so a warning is better than a teardown that stops halfway.
 */
async function saveOnTheWayDown(args) {
  try {
    await save(await context(args));
  } catch (err) {
    protocol.info(`WARNING: database not saved: ${err.message}. Nothing in the folder was changed`);
    if (!(err instanceof HudError)) process.stderr.write(`${err.stack}\n`);
  }
  return 0;
}

async function save(ctx) {
  const { home, config, inst, tenant } = ctx;
  // A folder that was never brought up has nothing to save, and `down` must
  // not be the thing that creates it.
  if (!existsSync(ctx.folderPath)) return protocol.info(`nothing to save for ${tenant}`);
  // A tool without saved copies (Temporal's namespaces) has nothing to save.
  if (!projects.keepsCopies(inst)) return protocol.info(`${inst.projects.called} ${tenant} stays on ${inst.service}; ${inst.title} keeps no saved copies`);
  const folder = project.openFolder(ctx.folderPath);

  return withLock(project.lockFile(folder), async () => {
    const tenantOnDisk = project.readTenant(folder, inst.kind);
    if (!tenantOnDisk) return protocol.info(`nothing to save for ${tenant}`);

    const archive = projects.archivePath(folder, inst);
    const kept = project.hasData(archive) ? `; kept ${shown(folder, archive)} as it is` : '';

    // Do not create an instance just to find it empty. One that is merely
    // stopped still holds the data, so it is started and saved.
    if ((await containerState(inst)) === 'missing') {
      return protocol.info(`${inst.service} is not on the plane${kept}`);
    }
    await ensureInstance(home, config, inst);

    const database = await projects.inspect(inst, tenant);
    const mine =
      database.exists &&
      (database.key === project.keyOf(tenantOnDisk.password) || database.owner === folder);
    if (!mine) {
      return protocol.info(`database ${tenant} on ${inst.service} does not belong to this folder${kept}`);
    }
    // Guard: an empty database never replaces an archive. It is what a wiped
    // or rebuilt plane looks like, and what a test run that dropped everything
    // leaves behind.
    if (database.empty) {
      return protocol.info(`database ${tenant} is empty${kept || '; nothing to save'}`);
    }

    // Guard: a failed dump never replaces the archive (see projects.save).
    const bytes = await projects.save(inst, tenant, archive);
    return protocol.info(
      `saved database ${tenant} to ${shown(folder, archive)} (${humanSize(bytes)})`,
    );
  });
}
