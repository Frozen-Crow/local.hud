import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from '../utils/files.js';

/**
 * A project's data folder: the folder the project mounts on its hud service.
 *
 *   .hud/
 *   ├── .gitignore               keeps the whole folder out of git
 *   ├── env                      connection strings for apps run on the host
 *   └── <tool>/                  one folder per tool the project has a database on
 *       ├── tenant.json          this project's database login
 *       └── current.archive.gz   the last saved copy (its name comes from the tool file)
 */

const GITIGNORE = '# Local dev data and credentials written by hud. Keep them out of git.\n*\n';
const ENV_HEADER =
  '# Written by hud on `docker compose up`. Local dev credentials: do not commit.';

/**
 * Create the folder if needed and return its real path, which is how a
 * database login remembers which folder it belongs to.
 */
export function openFolder(path) {
  mkdirSync(path, { recursive: true });
  const ignore = join(path, '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, GITIGNORE);
  return realpathSync(path);
}

export const lockFile = (folder) => join(folder, '.lock');
const tenantFile = (folder, engine) => join(folder, engine, 'tenant.json');

/** True when the file exists and is not empty. */
export function hasData(file) {
  try {
    return statSync(file).size > 0;
  } catch {
    return false;
  }
}

/**
 * @typedef {{ database: string, username: string, password: string, instance: string }} Tenant
 * @returns {Tenant | null}
 */
export function readTenant(folder, engine) {
  try {
    const tenant = JSON.parse(readFileSync(tenantFile(folder, engine), 'utf8'));
    return typeof tenant.password === 'string' && tenant.password ? tenant : null;
  } catch {
    return null;
  }
}

/** @param {Tenant} tenant */
export function writeTenant(folder, engine, tenant) {
  mkdirSync(join(folder, engine), { recursive: true });
  writeFileAtomic(tenantFile(folder, engine), `${JSON.stringify(tenant, null, 2)}\n`, 0o600);
}

/** A password that needs no escaping in a connection string. */
export const newPassword = () => randomBytes(18).toString('hex');

/** A fingerprint that proves knowledge of a password without storing it. */
export const keyOf = (password) =>
  createHash('sha256').update(password).digest('hex').slice(0, 16);

/**
 * Set variables in the folder's `env` file, keeping the ones other services
 * wrote. Apps run on the host read it, e.g. `node --env-file=.hud/env`.
 *
 * @param {string} folder
 * @param {Record<string, string>} vars
 */
export function updateEnvFile(folder, vars) {
  const entries = readEnvFile(folder);
  for (const [name, value] of Object.entries(vars)) entries.set(name, value);
  const lines = [...entries].map(([name, value]) => `${name}=${value}`);
  writeFileAtomic(join(folder, 'env'), `${[ENV_HEADER, ...lines].join('\n')}\n`, 0o600);
}

/**
 * The folder's `env` file as it is on disk now, which is also what Compose
 * read (through `env_file`) before it called hud.
 *
 * @returns {Map<string, string>}
 */
export function readEnvFile(folder) {
  const entries = new Map();
  const file = join(folder, 'env');
  if (!existsSync(file)) return entries;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (match) entries.set(match[1], match[2]);
  }
  return entries;
}
