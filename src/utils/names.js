import { createHash } from 'node:crypto';
import { HudError } from './errors.js';

const MAX_LENGTH = 63; // PostgreSQL's and MongoDB's limit for a database name.

/**
 * The database (and login) name for a Compose project.
 *
 * Only lowercase letters, digits and underscores survive, so the name is valid
 * in every engine hud will serve and reads cleanly in a connection string.
 */
export function tenantName(project, reserved = ['admin', 'local', 'config']) {
  let name = String(project ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_');
  if (!name) throw new HudError('Compose did not pass a project name');
  if (reserved.includes(name)) name = `${name}_app`;
  if (name.length > MAX_LENGTH) {
    const digest = createHash('sha256').update(String(project)).digest('hex').slice(0, 8);
    name = `${name.slice(0, MAX_LENGTH - 9)}_${digest}`;
  }
  return name;
}

/**
 * The prefix Compose puts in front of a provider's `setenv` variables: the
 * service name in upper case, with hyphens and dots left as they are.
 */
export function composeEnvPrefix(service) {
  return String(service).toUpperCase();
}

/** The same prefix made usable as a shell or dotenv variable name. */
export function safeEnvPrefix(service) {
  const prefix = String(service)
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '_');
  return /^[0-9]/.test(prefix) ? `_${prefix}` : prefix;
}

export function isEnvName(name) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name));
}
