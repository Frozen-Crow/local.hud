import { closeSync, createReadStream, createWriteStream, openSync, readdirSync, readSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { HudError } from '../utils/errors.js';
import { run } from '../utils/exec.js';
import { flush } from '../utils/files.js';

/**
 * A database per project, on any tool whose file has a `projects:` section.
 *
 * The section supplies seven small scripts (see catalog/README.md, "Project
 * databases"). hud runs each one inside the tool's own container with
 * `docker exec`, so the host needs nothing but Docker, and the admin password
 * is read from its file inside the container and never crosses to the host.
 * What comes from a project (its database name, its password, its folder)
 * travels as environment variables, so nothing is spliced into a script and
 * nothing secret sits on a command line.
 *
 * A script that reports something prints one line, `HUD_RESULT <json>`.
 *
 * The rules that keep a project's data safe live here, not in the scripts:
 * an archive is loaded only into an empty database, a failed load empties the
 * database again, a failed dump never replaces a good archive.
 */

/** @typedef {import('./catalog.js').Tool} Tool */

/** The names of the scripts every `projects:` section has. */
export const SCRIPTS = ['provision', 'inspect', 'list', 'remove', 'empty', 'dump', 'restore'];

/** The scripts only a tool that keeps saved copies has (one with an `archive`). */
export const SAVE_SCRIPTS = ['empty', 'dump', 'restore'];

/**
 * What a script may read from its environment. catalog/README.md lists them.
 * Each port is also there by name: HUD_PORT_NATIVE for a port called "native".
 */
export const SCRIPT_ENV = ['HUD_PORT', 'HUD_HOST', 'HUD_CONTAINER', 'HUD_PASSWORD_FILE', 'HUD_TENANT', 'HUD_TENANT_PASSWORD', 'HUD_DIR', 'HUD_KEY', 'HUD_ADOPT'];

/** The tool's ports, by name, as a script sees them. */
export function portEnv(tool) {
  return Object.fromEntries(tool.ports.map(({ name, port }) => [`HUD_PORT_${name.toUpperCase()}`, String(port)]));
}

function spec(tool) {
  if (!tool.projects) throw new HudError(`${tool.name} does not keep a database per project`);
  return tool.projects;
}

/** Run one of the tool's scripts in its container. */
function script(tool, name, env = {}, { stdin, stdout } = {}) {
  const p = spec(tool);
  const vars = {
    HUD_PORT: String(tool.port),
    ...portEnv(tool),
    HUD_HOST: tool.host,
    HUD_CONTAINER: tool.container,
    HUD_PASSWORD_FILE: tool.passwordFile,
    ...env,
  };
  const names = Object.keys(vars).flatMap((key) => ['-e', key]);
  const body = `${p.prelude ? `${p.prelude}\n` : ''}${p.scripts[name]}`;
  return run('docker', ['exec', '-i', ...names, tool.container, p.shell, '-c', body], {
    env: { ...process.env, ...vars },
    stdin,
    stdout,
    timeoutMs: name === 'dump' || name === 'restore' ? undefined : 60_000,
  });
}

/** The answer a script printed on its HUD_RESULT line. */
function answerOf(tool, name, result) {
  const line = result.stdout.split('\n').find((l) => l.startsWith('HUD_RESULT '));
  if (result.code !== 0 || !line) {
    throw new HudError(`${tool.service} did not answer (${name}): ${failure(result.stderr || result.stdout)}`);
  }
  try {
    return JSON.parse(line.slice('HUD_RESULT '.length));
  } catch {
    throw new HudError(`${tool.service} answered ${name} with something that is not JSON`);
  }
}

/** Run a script and return what it reported. */
async function ask(tool, name, env) {
  return answerOf(tool, name, await script(tool, name, env));
}

/** Why a script says it failed: the line that names the failure, or its last line. */
export function failure(output) {
  const lines = String(output)
    .split('\n')
    .map((line) => line.replace(/^\S+\t/, '').trim())
    .filter(Boolean);
  const named = lines.find((line) => /^(Failed:|ERROR:|FATAL:|error:)/i.test(line));
  return (named ?? lines.at(-1) ?? 'it gave no reason').replace(/^Failed:\s*/, '');
}

const project = ({ tenant, password, key, dir, adopt }) => ({
  HUD_TENANT: tenant,
  HUD_TENANT_PASSWORD: password ?? '',
  HUD_KEY: key ?? '',
  HUD_DIR: dir ?? '',
  HUD_ADOPT: adopt ? '1' : '0',
});

const STATUSES = ['created', 'ok', 'moved', 'reset', 'adopted', 'conflict'];

/**
 * Create the project's database and login, or check that the existing one
 * belongs to this project folder (see the ownership rules in catalog/README.md).
 *
 * @returns {Promise<{ status: 'created' | 'ok' | 'moved' | 'reset' | 'adopted' | 'conflict', owner: string | null, empty: boolean | null }>}
 */
export async function provision(tool, request) {
  const answer = await ask(tool, 'provision', project(request));
  if (!STATUSES.includes(answer?.status)) throw new HudError(`${tool.service} answered provision with an unknown status "${answer?.status}"`);
  return { status: answer.status, owner: answer.owner ?? null, empty: answer.status === 'conflict' ? null : Boolean(answer.empty) };
}

/** @returns {Promise<{ exists: boolean, owner: string | null, key: string | null, empty: boolean }>} */
export async function inspect(tool, tenant) {
  const answer = await ask(tool, 'inspect', project({ tenant }));
  return { exists: Boolean(answer.exists), owner: answer.owner ?? null, key: answer.key ?? null, empty: Boolean(answer.empty) };
}

/**
 * Every project database on a tool, for the HUD.
 *
 * @returns {Promise<{ name: string, objects: number, bytes: number, folder: string | null }[]>}
 */
export async function list(tool) {
  const answer = await ask(tool, 'list', {});
  if (!Array.isArray(answer)) throw new HudError(`${tool.service} answered list with something that is not a list`);
  return answer
    .map((db) => ({ name: String(db.name), objects: Number(db.objects) || 0, bytes: Number(db.bytes) || 0, folder: db.folder || null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Drop a project's database and its login. There is no undo. */
export async function remove(tool, tenant) {
  await ask(tool, 'remove', project({ tenant }));
}

/** The connection string a project uses, from containers and from the host alike. */
export function connectionString(tool, tenant, password = '') {
  const url = spec(tool).url;
  return url === null ? null : url.replaceAll('{{tenant}}', tenant).replaceAll('{{tenant_password}}', password);
}

/** Whether the tool keeps a saved copy of each project's database in its folder. */
export const keepsCopies = (tool) => Boolean(tool.projects?.archive);

/** Whether each project gets a login and password of its own. */
export const hasLogin = (tool) => tool.projects?.login !== false;

/** Where a project keeps its saved copy of this tool's database. */
export function archivePath(folder, tool) {
  if (!keepsCopies(tool)) throw new HudError(`${tool.name} keeps no saved copies`);
  return join(folder, tool.kind, spec(tool).archive);
}

/** The endings of the variables a project gets: URI, URL, or ADDRESS and NAMESPACE. */
export const envSuffixes = (tool) => (Array.isArray(spec(tool).env) ? spec(tool).env : Object.keys(spec(tool).env));

/** The variable names a project gets, for a Compose service with this prefix. */
export function envNames(tool, prefix) {
  return envSuffixes(tool).map((suffix) => `${prefix}_${suffix}`);
}

/**
 * What each variable holds for one project, by ending: the connection string
 * for every one of a list, or each template of a map filled in.
 *
 * @returns {Record<string, string>}
 */
export function envValues(tool, tenant, password = '') {
  const env = spec(tool).env;
  const url = connectionString(tool, tenant, password);
  if (Array.isArray(env)) return Object.fromEntries(env.map((suffix) => [suffix, url]));
  return Object.fromEntries(
    Object.entries(env).map(([suffix, template]) => [
      suffix,
      template.replaceAll('{{tenant}}', tenant).replaceAll('{{tenant_password}}', password).replaceAll('{{url}}', url ?? ''),
    ]),
  );
}

/**
 * Load an archive into the project's database. The caller has checked that
 * the database is empty.
 *
 * If the load fails the database is emptied again, so the next `up` retries
 * from a clean start. A half-loaded database would otherwise look "not empty"
 * and never be repaired.
 */
export async function load(tool, tenant, archive) {
  if (!keepsCopies(tool)) throw new HudError(`${tool.name} keeps no saved copies to load`);
  const result = await script(tool, 'restore', project({ tenant }), { stdin: createReadStream(archive) });
  if (result.code !== 0) {
    await ask(tool, 'empty', project({ tenant })).catch(() => {});
    throw new HudError(failure(result.stderr), { hint: 'The database was left empty and the archive was not changed' });
  }
}

/**
 * Dump the project's database into `archive`.
 *
 * The dump is written beside the archive and takes its place only after the
 * script has exited cleanly and the file holds something (and, for a .gz
 * name, a gzip stream). A failed dump therefore never replaces a good archive.
 *
 * @returns {Promise<number>} size of the new archive in bytes
 */
export async function save(tool, tenant, archive) {
  if (!keepsCopies(tool)) throw new HudError(`${tool.name} keeps no saved copies`);
  removeLeftovers(archive);
  const partial = `${archive}.tmp-${process.pid}`;
  try {
    const result = await script(tool, 'dump', project({ tenant }), { stdout: createWriteStream(partial, { mode: 0o600 }) });
    if (result.code !== 0) throw new HudError(`the dump failed: ${failure(result.stderr)}`);
    if (statSync(partial).size === 0) throw new HudError('the dump wrote nothing');
    if (archive.endsWith('.gz') && !isGzip(partial)) throw new HudError('the dump is not the gzip stream its name says');
    flush(partial);
    renameSync(partial, archive);
    return statSync(archive).size;
  } finally {
    rmSync(partial, { force: true });
  }
}

/** Partial dumps left behind by a hud process that was killed mid-save. */
function removeLeftovers(archive) {
  const prefix = `${basename(archive)}.tmp-`;
  for (const name of readdirSync(dirname(archive))) {
    if (name.startsWith(prefix)) rmSync(join(dirname(archive), name), { force: true });
  }
}

function isGzip(file) {
  const fd = openSync(file, 'r');
  try {
    const magic = Buffer.alloc(2);
    return readSync(fd, magic, 0, 2, 0) === 2 && magic[0] === 0x1f && magic[1] === 0x8b;
  } finally {
    closeSync(fd);
  }
}



// ---------------------------------------------------------------------------
// Adopting a database from a container that is not hud's
// ---------------------------------------------------------------------------

function adoptSpec(tool) {
  const adopt = spec(tool).adopt;
  if (!adopt) throw new HudError(`${tool.name} cannot adopt a database from another container (its file has no projects.adopt)`);
  return adopt;
}

/** The image repository of an image reference: mongo:8 -> mongo, ghcr.io/a/b:1 -> ghcr.io/a/b. */
export function imageRepository(image) {
  const withoutDigest = String(image).split('@')[0];
  const slash = withoutDigest.lastIndexOf('/');
  const colon = withoutDigest.lastIndexOf(':');
  const repo = colon > slash ? withoutDigest.slice(0, colon) : withoutDigest;
  return repo.replace(/^(docker\.io\/)?(library\/)?/, '');
}

/** Whether a tool can read databases out of a container running this image. */
export function canAdoptFrom(tool, image) {
  const repo = imageRepository(image);
  return Boolean(tool.projects?.adopt?.images.some((wanted) => repo === wanted || repo.endsWith(`/${wanted}`)));
}

const source = ({ database, user, password, port } = {}) => ({
  HUD_SOURCE_DATABASE: database ?? '',
  HUD_SOURCE_USER: user ?? '',
  HUD_SOURCE_PASSWORD: password ?? '',
  HUD_SOURCE_PORT: port ? String(port) : '',
});

/** Run one of the adopt scripts in the other container. */
function inSource(tool, container, name, env, { stdout } = {}) {
  const adopt = adoptSpec(tool);
  const body = `${adopt.prelude ? `${adopt.prelude}\n` : ''}${adopt[name]}`;
  const names = Object.keys(env).flatMap((key) => ['-e', key]);
  return run('docker', ['exec', '-i', ...names, container, adopt.shell, '-c', body], {
    env: { ...process.env, ...env },
    stdout,
    timeoutMs: name === 'dump' ? undefined : 120_000,
  });
}

/**
 * The databases in another container: its server version, and every database
 * with exact object counts.
 *
 * @returns {Promise<{ version: string, databases: { name: string, objects: number, bytes: number }[] }>}
 */
export async function listSource(tool, container, login = {}) {
  const answer = answerOf(tool, 'adopt list', await inSource(tool, container, 'list', source(login)));
  if (!Array.isArray(answer?.databases)) throw new HudError(`${tool.name} could not list the databases in ${container}`);
  return {
    version: String(answer.version ?? ''),
    databases: answer.databases
      .map((db) => ({ name: String(db.name), objects: Number(db.objects) || 0, bytes: Number(db.bytes) || 0 }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/**
 * Copy one database out of another container into `file`, in this tool's
 * archive format. Written to a temporary file first, so a failed dump leaves
 * nothing behind.
 *
 * @returns {Promise<number>} bytes written
 */
export async function dumpSource(tool, container, database, file, login = {}) {
  const partial = `${file}.tmp-${process.pid}`;
  try {
    const result = await inSource(tool, container, 'dump', source({ ...login, database }), { stdout: createWriteStream(partial, { mode: 0o600 }) });
    if (result.code !== 0) throw new HudError(`could not copy ${database} out of ${container}: ${failure(result.stderr)}`);
    if (statSync(partial).size === 0) throw new HudError(`copying ${database} out of ${container} gave nothing`);
    if (file.endsWith('.gz') && !isGzip(partial)) throw new HudError(`the copy of ${database} is not the gzip stream ${tool.name} expects`);
    flush(partial);
    renameSync(partial, file);
    return statSync(file).size;
  } finally {
    rmSync(partial, { force: true });
  }
}

/** Exact objects (documents, rows) in a project database on this tool. */
export async function countObjects(tool, tenant) {
  const adopt = adoptSpec(tool);
  const p = spec(tool);
  const env = { HUD_PORT: String(tool.port), ...portEnv(tool), HUD_HOST: tool.host, HUD_CONTAINER: tool.container, HUD_PASSWORD_FILE: tool.passwordFile, HUD_TENANT: tenant };
  const body = `${p.prelude ? `${p.prelude}\n` : ''}${adopt.count}`;
  const result = await run('docker', ['exec', '-i', ...Object.keys(env).flatMap((key) => ['-e', key]), tool.container, p.shell, '-c', body], {
    env: { ...process.env, ...env },
    timeoutMs: 120_000,
  });
  return Number(answerOf(tool, 'adopt count', result).objects) || 0;
}
