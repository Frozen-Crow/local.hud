import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { HudError } from '../utils/errors.js';
import { withLock } from '../utils/lock.js';
import { findTool } from './catalog.js';
import * as project from './project.js';
import * as projects from './projects.js';

/**
 * Databases a tool keeps on other tools: its file's `needs:` section.
 *
 * Unleash keeps its flags in PostgreSQL. Before it starts, hud gives it a
 * database and login of its own on the PostgreSQL its file names, exactly as
 * it gives one to a Compose project, and writes the variables the file asks
 * for into an env file that only that tool's service reads. The tool's folder,
 * which owns the database, is `<home>/tools/<id>/`:
 *
 *   tools/unleash-8/
 *   ├── env                  the variables, read by Compose (env_file)
 *   └── postgres/tenant.json the login
 *
 * The admin password of the database never leaves its own container.
 */

/** @typedef {import('./catalog.js').Tool} Tool */
/** @typedef {import('./plane.js').PlaneConfig} PlaneConfig */

/** The folder that owns a tool's databases on other tools. */
export const toolFolder = (home, tool) => join(home, 'tools', tool.id);

/**
 * The instances a tool keeps its databases on.
 *
 * @returns {{ need: import('./catalog.js').Need, tool: Tool }[]}
 */
export function neededTools(config, tool) {
  return tool.needs.map((need) => {
    const other = findTool(config, need.id);
    if (!other) throw new HudError(`${tool.name} keeps its data in ${need.id}, which is not in the catalog`);
    return { need, tool: other };
  });
}

/** Fill a `needs:` variable from the database it is about. */
function fillNeed(template, values) {
  return template.replace(/\{\{\s*([^}]*?)\s*\}\}/g, (_, name) => values[name]);
}

/**
 * Give a tool its databases, on tools that are already running, and write its
 * env file. Safe to repeat: a database that is there and belongs to the tool's
 * folder is left as it is.
 *
 * @param {string} home
 * @param {PlaneConfig} config
 * @param {Tool} tool
 */
export async function giveDatabases(home, config, tool) {
  if (tool.needs.length === 0) return;
  const dir = project.openFolder(toolFolder(home, tool));
  await withLock(project.lockFile(dir), async () => {
    const vars = {};
    for (const { need, tool: other } of neededTools(config, tool)) {
      const password = project.readTenant(dir, other.kind)?.password ?? project.newPassword();
      project.writeTenant(dir, other.kind, { database: need.tenant, username: need.tenant, password, instance: other.service });
      const login = await projects.provision(other, { tenant: need.tenant, password, key: project.keyOf(password), dir });
      if (login.status === 'conflict') {
        throw new HudError(`${other.name} already has a database ${need.tenant} that belongs to ${login.owner ?? 'something else'}, so ${tool.name} cannot keep its data there`, {
          hint: `Delete ${need.tenant} in ${other.name}'s Databases tab, then start ${tool.name} again`,
        });
      }
      const values = {
        url: projects.connectionString(other, need.tenant, password),
        host: other.host,
        port: String(other.port),
        tenant: need.tenant,
        tenant_password: password,
      };
      for (const [name, template] of Object.entries(need.env)) vars[name] = fillNeed(template, values);
    }
    project.updateEnvFile(dir, vars);
  });
}

/**
 * Drop a tool's databases on other tools, and its folder, when the tool is
 * deleted with all its data. A database on a tool that is not running cannot
 * be dropped now; the names of those tools are returned.
 *
 * @returns {Promise<string[]>}
 */
export async function forgetDatabases(home, config, tool) {
  const kept = [];
  for (const { need, tool: other } of neededTools(config, tool)) {
    try {
      await projects.remove(other, need.tenant);
    } catch {
      kept.push(`${need.tenant} on ${other.name}`);
    }
  }
  if (kept.length === 0) rmSync(toolFolder(home, tool), { recursive: true, force: true });
  return kept;
}
