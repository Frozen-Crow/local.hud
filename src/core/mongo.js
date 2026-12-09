import {
  closeSync,
  createReadStream,
  createWriteStream,
  openSync,
  readdirSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { HudError, tail } from '../utils/errors.js';
import { run } from '../utils/exec.js';
import { flush } from '../utils/files.js';
import { MONGO_MAJORS, MONGO_ROOT_PASSWORD_FILE as ROOT_PASSWORD_FILE } from './catalog.js';

/**
 * Everything hud does inside a shared mongod.
 *
 * All of it runs through `docker exec` with the tools already in the image, so
 * the host needs nothing but Docker. The root password is read from its file
 * inside the container and never crosses to the host. Values that come from a
 * project (names, the project's own password) travel as environment variables,
 * so nothing is spliced into a script and nothing secret sits on a command line.
 */

/** @typedef {import('./catalog.js').Tool} Instance */

export function parseMongoVersion(version) {
  const match = /^(\d+)(?:\.\d+)*$/.exec(String(version ?? '').trim());
  const major = match ? Number(match[1]) : Number.NaN;
  if (!MONGO_MAJORS.includes(major)) {
    throw new HudError(
      `mongo version "${version ?? ''}" is not supported; use one of ${MONGO_MAJORS.join(', ')}`,
    );
  }
  return major;
}

/** The connection string a project uses, from containers and from the host alike. */
export function connectionString(inst, tenant, password) {
  return `mongodb://${tenant}:${password}@${inst.host}:${inst.port}/${tenant}?replicaSet=${inst.replSet}`;
}

const ROOT = `--host 127.0.0.1 --port "$HUD_PORT" -u hud -p "$(cat ${ROOT_PASSWORD_FILE})" --authenticationDatabase admin`;

function inContainer(inst, script, { env = {}, stdin, stdout } = {}) {
  const vars = { HUD_PORT: String(inst.port), ...env };
  const names = Object.keys(vars).flatMap((name) => ['-e', name]);
  return run('docker', ['exec', '-i', ...names, inst.container, 'bash', '-c', script], {
    env: { ...process.env, ...vars },
    stdin,
    stdout,
  });
}

/** Run a mongosh script as root and return the object it reports. */
async function mongosh(inst, script, env = {}) {
  const result = await inContainer(inst, `exec mongosh --quiet ${ROOT} --eval "$HUD_SCRIPT"`, {
    env: { ...env, HUD_SCRIPT: script },
  });
  const line = result.stdout.split('\n').find((l) => l.startsWith('HUD_RESULT '));
  if (result.code !== 0 || !line) {
    throw new HudError(`${inst.service} did not answer: ${tail(result.stderr || result.stdout)}`);
  }
  return JSON.parse(line.slice('HUD_RESULT '.length));
}

/**
 * Create the project's database login, or check that the existing one belongs
 * to this project folder.
 *
 * A login records the folder it was made for and a fingerprint of its password.
 * A project owns a login when it knows the password (same fingerprint) or lives
 * in the same folder. Two folders that use one Compose project name therefore
 * get a refusal, never a silently shared database.
 */
const PROVISION = `
const env = process.env;
const name = env.HUD_TENANT, pwd = env.HUD_TENANT_PW;
const hud = { dir: env.HUD_DIR, key: env.HUD_KEY };
const database = db.getSiblingDB(name);
const user = database.getUser(name);
let status, owner = null;
if (!user) {
  database.createUser({ user: name, pwd, roles: [{ role: 'dbOwner', db: name }], customData: { hud } });
  status = 'created';
} else {
  const current = (user.customData && user.customData.hud) || {};
  owner = current.dir || null;
  const sameKey = current.key === hud.key, sameDir = current.dir === hud.dir;
  if (sameKey && sameDir) status = 'ok';
  else if (sameKey) { database.updateUser(name, { customData: { hud } }); status = 'moved'; }
  else if (sameDir || env.HUD_ADOPT === '1') { database.updateUser(name, { pwd, customData: { hud } }); status = sameDir ? 'reset' : 'adopted'; }
  else status = 'conflict';
}
const collections = status === 'conflict' ? null : database.getCollectionNames().filter((n) => !n.startsWith('system.')).length;
print('HUD_RESULT ' + JSON.stringify({ status, owner, collections }));
`;

/**
 * @param {Instance} inst
 * @param {{ tenant: string, password: string, key: string, dir: string, adopt?: boolean }} request
 * @returns {Promise<{ status: 'created' | 'ok' | 'moved' | 'reset' | 'adopted' | 'conflict', owner: string | null, collections: number | null }>}
 */
export function provision(inst, { tenant, password, key, dir, adopt = false }) {
  return mongosh(inst, PROVISION, {
    HUD_TENANT: tenant,
    HUD_TENANT_PW: password,
    HUD_KEY: key,
    HUD_DIR: dir,
    HUD_ADOPT: adopt ? '1' : '0',
  });
}

const INSPECT = `
const name = process.env.HUD_TENANT;
const database = db.getSiblingDB(name);
const user = database.getUser(name);
const hud = (user && user.customData && user.customData.hud) || {};
const collections = database.getCollectionNames().filter((n) => !n.startsWith('system.')).length;
print('HUD_RESULT ' + JSON.stringify({ user: !!user, owner: hud.dir || null, key: hud.key || null, collections }));
`;

/**
 * @returns {Promise<{ user: boolean, owner: string | null, key: string | null, collections: number }>}
 */
export function inspect(inst, tenant) {
  return mongosh(inst, INSPECT, { HUD_TENANT: tenant });
}

const DROP = `
db.getSiblingDB(process.env.HUD_TENANT).dropDatabase();
print('HUD_RESULT ' + JSON.stringify({ dropped: true }));
`;

const LIST = `
const system = ['admin', 'local', 'config'];
const logins = new Map();
for (const u of db.getSiblingDB('admin').system.users.find({}, { user: 1, db: 1, customData: 1 }).toArray()) {
  if (u.user === u.db && !system.includes(u.db)) logins.set(u.db, (u.customData && u.customData.hud) || {});
}
const out = [];
const describe = (name, sizeOnDisk) => {
  const database = db.getSiblingDB(name);
  const hud = logins.get(name);
  out.push({
    name,
    sizeOnDisk,
    collections: database.getCollectionNames().filter((n) => !n.startsWith('system.')).length,
    documents: Number(database.stats().objects),
    folder: (hud && hud.dir) || null,
    login: logins.has(name),
  });
};
const listed = db.adminCommand({ listDatabases: 1 }).databases.filter((d) => !system.includes(d.name));
for (const d of listed) describe(d.name, Number(d.sizeOnDisk));
// A database with a login but no data yet is not in listDatabases.
for (const name of logins.keys()) if (!listed.some((d) => d.name === name)) describe(name, 0);
out.sort((a, b) => a.name.localeCompare(b.name));
print('HUD_RESULT ' + JSON.stringify(out));
`;

/**
 * Every project database on an instance, for the HUD.
 *
 * @returns {Promise<{ name: string, sizeOnDisk: number, collections: number, documents: number, folder: string | null, login: boolean }[]>}
 */
export function listDatabases(inst) {
  return mongosh(inst, LIST);
}

const REMOVE = `
const name = process.env.HUD_TENANT;
const database = db.getSiblingDB(name);
database.dropDatabase();
if (database.getUser(name)) database.dropUser(name);
print('HUD_RESULT ' + JSON.stringify({ removed: true }));
`;

/** Drop a project's database and its login. There is no undo. */
export function removeDatabase(inst, tenant) {
  return mongosh(inst, REMOVE, { HUD_TENANT: tenant });
}


/**
 * Load an archive into the project's database. The caller has checked that the
 * database is empty.
 *
 * The archive's namespaces are mapped onto this database whatever database
 * they were dumped from, so an archive survives a renamed project and can be
 * loaded under another name.
 *
 * If the load fails the database is emptied again, so the next `up` retries
 * from a clean start. A half-loaded database would otherwise look "not empty"
 * and never be repaired.
 */
export async function load(inst, tenant, archive) {
  const result = await inContainer(
    inst,
    `exec mongorestore ${ROOT} --archive --gzip --nsFrom '$db$.$coll$' --nsTo "$HUD_TENANT.\\$coll\\$"`,
    { env: { HUD_TENANT: tenant }, stdin: createReadStream(archive) },
  );
  if (result.code !== 0) {
    await mongosh(inst, DROP, { HUD_TENANT: tenant }).catch(() => {});
    throw new HudError(toolFailure(result.stderr), {
      hint: 'The database was left empty and the archive was not changed',
    });
  }
}

/** Why a MongoDB tool says it failed, without the timestamp it prints first. */
function toolFailure(stderr) {
  const lines = String(stderr)
    .split('\n')
    .map((line) => line.replace(/^\S+\t/, '').trim())
    .filter(Boolean);
  const failed = lines.find((line) => line.startsWith('Failed:'));
  return failed ? failed.replace(/^Failed:\s*/, '') : (lines.at(-1) ?? 'it gave no reason');
}

/**
 * Dump the project's database into `archive`.
 *
 * The dump is written beside the archive and takes its place only after
 * mongodump has exited cleanly and the file is a gzip stream on disk. A failed
 * dump therefore never replaces a good archive.
 *
 * @returns {Promise<number>} size of the new archive in bytes
 */
export async function save(inst, tenant, archive) {
  removeLeftovers(archive);
  const partial = `${archive}.tmp-${process.pid}`;
  try {
    const result = await inContainer(
      inst,
      `exec mongodump ${ROOT} --db "$HUD_TENANT" --archive --gzip`,
      { env: { HUD_TENANT: tenant }, stdout: createWriteStream(partial, { mode: 0o600 }) },
    );
    if (result.code !== 0) throw new HudError(`mongodump failed: ${toolFailure(result.stderr)}`);
    if (!isGzip(partial)) throw new HudError('mongodump did not produce an archive');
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
