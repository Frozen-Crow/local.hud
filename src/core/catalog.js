import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from 'yaml';
import { HudError } from '../utils/errors.js';
import { isEnvName } from '../utils/names.js';

/**
 * The catalog: every dev tool the plane can run.
 *
 * Each tool is one YAML file in `catalog/` (see catalog/README.md for the
 * format). This module reads those files, checks them, and turns them into the
 * instances the rest of hud works with: the plane's Compose file, the cards in
 * the HUD, and the tool a project asks for through Docker Compose.
 *
 * A file describes both what runs and what the HUD shows for it. How each
 * field appears on the page is in ui/SPEC.md.
 *
 * A tool with versions gives one instance per version (mongo-8, mongo-7…),
 * which can run side by side. A tool without gives a single instance.
 *
 * What hud guarantees for every instance, whatever its file says:
 * - One name, `<id>.<plane>.localhost`, which resolves to the container inside
 *   the network and to loopback on the host.
 * - Each port is the same number inside the container and on the host, so one
 *   address is correct in both places. Ports are published on 127.0.0.1 only.
 * - No password in the file: a tool generates its own inside its volume.
 */

/** @typedef {import('./plane.js').PlaneConfig} PlaneConfig */

/**
 * @typedef {object} Tool  one instance of a catalog entry
 * @property {string} id                 also the Compose service name, e.g. mongo-7
 * @property {string} kind               the catalog file it comes from, e.g. mongo
 * @property {string} title              e.g. MongoDB
 * @property {string} name               e.g. MongoDB 7
 * @property {string | null} version     e.g. "7", or null for a tool without versions
 * @property {string} group              heading it is listed under
 * @property {string} summary            what it is for, one line
 * @property {string} image
 * @property {string} service
 * @property {string} container          e.g. hud-mongo-7
 * @property {string} host               e.g. mongo-7.hud.localhost
 * @property {number} port               the first port
 * @property {{ name: string, port: number }[]} ports
 * @property {string[]} volumes          Compose volume names
 * @property {{ label: string, value: string, link?: boolean, secret?: boolean }[]} connect
 * @property {{ intro: string, compose: string } | null} usage  how a project uses it
 * @property {boolean} databases         true when projects get their own database on it
 * @property {string | null} passwordFile  where the instance keeps the password it generated
 * @property {string} replSet            the replica set name a mongo instance uses
 * @property {Record<string, unknown>} compose  its Compose service
 */

export const CATALOG_DIR = fileURLToPath(new URL('../../catalog', import.meta.url));

/** Shown in place of a password until the HUD is asked to reveal it. */
export const SECRET = '********';

/** The engines hud can give each project its own database on (`projects:` in a file). */
export const PROJECT_ENGINES = ['mongo'];

/** Headings come in this order; any other heading follows, alphabetically. */
const GROUP_ORDER = ['Databases', 'Services'];

/** Every field a tool file can have. catalog/README.md documents each one. */
export const FIELDS = [
  'name',
  'group',
  'summary',
  'versions',
  'image',
  'ports',
  'volumes',
  'password_file',
  'projects',
  'service',
  'connect',
  'usage',
];

/** What can be written as {{name}} in a tool file, besides {{ports.<name>}}. */
export const PLACEHOLDERS = ['id', 'plane', 'container', 'host', 'port', 'version', 'password'];

/** Parts of a Compose service that hud writes itself. */
const MANAGED = ['image', 'container_name', 'restart', 'ports', 'volumes', 'networks'];

// Probes run every 2s while a tool starts and once a minute afterwards, so a
// tool is reported ready quickly without a client process starting every few
// seconds for as long as it runs.
const HEALTH_TIMING = {
  interval: '60s',
  timeout: '15s',
  retries: 3,
  start_period: '90s',
  start_interval: '2s',
};

const HEADER = `# Written by hud from the files in catalog/. Do not edit: hud overwrites this file.
# Settings that should last go in a .env file next to it, for example HUD_MONGO_CACHE_GB=1.
#
# Every service starts only when it is asked for, from the HUD or by a project.
`;

// ---------------------------------------------------------------------------
// Reading and checking the files
// ---------------------------------------------------------------------------

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.trim() !== '';

/** Every {{placeholder}} in a value, however deeply nested. */
function placeholders(value, found = new Set()) {
  if (typeof value === 'string') {
    for (const match of value.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)) found.add(match[1]);
  } else if (Array.isArray(value)) {
    for (const item of value) placeholders(item, found);
  } else if (isObject(value)) {
    for (const item of Object.values(value)) placeholders(item, found);
  }
  return found;
}

/**
 * Check one catalog file and return it in the shape the rest of this module uses.
 * Every problem is reported with the file name and what to do about it.
 *
 * @param {string} kind  the file name without .yaml
 * @param {unknown} raw  the parsed file
 */
export function checkDefinition(kind, raw) {
  const file = `catalog/${kind}.yaml`;
  const fail = (problem) => {
    throw new HudError(`${file}: ${problem}`);
  };

  if (!/^[a-z][a-z0-9]*$/.test(kind)) fail('the file name must be lowercase letters and digits, like "redis.yaml"');
  if (!isObject(raw)) fail('the file must be a YAML mapping');
  const unknown = Object.keys(raw).filter((key) => !FIELDS.includes(key));
  if (unknown.length) fail(`unknown field "${unknown[0]}". The fields are: ${FIELDS.join(', ')}`);

  if (!isText(raw.name) || raw.name.length > 40) fail('"name" is required: what the card is titled, at most 40 characters');
  if (!isText(raw.group)) fail('"group" is required: the heading the card goes under, for example Databases or Services');
  if (!isText(raw.summary) || raw.summary.length > 100) {
    fail('"summary" is required: one line for the card, at most 100 characters');
  }

  let versions = null;
  if (raw.versions !== undefined) {
    if (!Array.isArray(raw.versions) || raw.versions.length === 0) fail('"versions" must be a list such as ["8", "7"]');
    versions = raw.versions.map(String);
    if (versions.some((version) => !/^\d{1,3}$/.test(version))) {
      fail('"versions" are major versions: whole numbers such as "16", newest first');
    }
    if (new Set(versions).size !== versions.length) fail('"versions" lists a version twice');
  }

  if (!isText(raw.image) || !/:[^/]+$/.test(raw.image)) fail('"image" is required and must carry a tag, for example redis:{{version}}-alpine');
  if (versions && !raw.image.includes('{{version}}')) {
    fail('"image" must contain {{version}} when the tool has versions, or every version would run the same image');
  }

  if (!isObject(raw.ports) || Object.keys(raw.ports).length === 0) fail('"ports" is required: at least one "name: number"');
  for (const [name, port] of Object.entries(raw.ports)) {
    if (!/^[a-z][a-z0-9]*$/.test(name)) fail(`port name "${name}" must be lowercase letters and digits`);
    if (!Number.isInteger(port) || port < 1025 || port > 60_000) fail(`port "${name}" must be a whole number from 1025 to 60000`);
  }

  const volumes = raw.volumes ?? {};
  if (!isObject(volumes)) fail('"volumes" must be "name: /path/in/container"');
  for (const [name, path] of Object.entries(volumes)) {
    if (!/^[a-z][a-z0-9]*$/.test(name)) fail(`volume name "${name}" must be lowercase letters and digits`);
    if (!isText(path) || !path.startsWith('/')) fail(`volume "${name}" must be mounted at an absolute path`);
  }

  if (raw.password_file !== undefined && (!isText(raw.password_file) || !raw.password_file.startsWith('/'))) {
    fail('"password_file" must be an absolute path inside the container');
  }
  if (raw.projects !== undefined && !PROJECT_ENGINES.includes(raw.projects)) {
    fail(`"projects" can only be one of: ${PROJECT_ENGINES.join(', ')}`);
  }
  if (raw.projects !== undefined && raw.password_file === undefined) {
    fail('"projects" needs "password_file": hud signs in with it to create each project\'s database');
  }

  const service = raw.service ?? {};
  if (!isObject(service)) fail('"service" must be a mapping of Docker Compose service fields');
  const managed = Object.keys(service).find((key) => MANAGED.includes(key));
  if (managed) fail(`remove "${managed}" from "service": hud sets it from the fields above`);
  const environment = isObject(service.environment) ? service.environment : {};
  const credential = Object.keys(environment).find(
    (name) => /(PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY)$/i.test(name) && !/_FILE$/i.test(name),
  );
  if (credential) {
    fail(
      `"${credential}" would put a password in this file. Generate it inside a volume when the tool first starts and use the image's _FILE variable, as catalog/postgres.yaml does`,
    );
  }

  if (!Array.isArray(raw.connect) || raw.connect.length === 0) fail('"connect" is required: at least one way to reach the tool');
  const labels = new Set();
  for (const entry of raw.connect) {
    if (!isObject(entry) || !isText(entry.label) || !isText(entry.value)) fail('every "connect" entry needs a "label" and a "value"');
    const extra = Object.keys(entry).find((key) => !['label', 'value', 'link', 'secret'].includes(key));
    if (extra) fail(`"connect" entry "${entry.label}" has an unknown field "${extra}"`);
    if (labels.has(entry.label)) fail(`"connect" has two entries labelled "${entry.label}"`);
    labels.add(entry.label);
    if (entry.link && !entry.value.startsWith('http://')) fail(`"${entry.label}" is marked "link" but is not an http:// address`);
    const hasPassword = placeholders(entry.value).has('password');
    if (entry.secret && !hasPassword) fail(`"${entry.label}" is marked "secret" but has no {{password}} in it`);
    if (!entry.secret && hasPassword) fail(`"${entry.label}" contains {{password}}, so it must be marked "secret: true"`);
    if (entry.secret && raw.password_file === undefined) fail(`"${entry.label}" needs "password_file" so hud knows where to read the password`);
  }
  // Whoever opens the first address of a tool in a browser must get a page.
  if (raw.connect.some((entry) => entry.link) && !raw.connect[0].link) {
    fail('list the web page first in "connect": the first address is the one people open in a browser');
  }

  const usage = raw.usage ?? null;
  if (usage !== null) {
    if (!isObject(usage)) fail('"usage" must be a mapping with "intro" and either "environment" or "compose"');
    const extra = Object.keys(usage).find((key) => !['intro', 'service', 'environment', 'compose'].includes(key));
    if (extra) fail(`"usage" has an unknown field "${extra}"`);
    if (!isText(usage.intro) || usage.intro.length > 200) {
      fail('"usage.intro" is required: a sentence or two on how a project uses the tool, at most 200 characters');
    }
    const asEnvironment = usage.environment !== undefined;
    if (asEnvironment === (usage.compose !== undefined)) {
      fail('"usage" needs exactly one of "environment" (the variables a project sets) or "compose" (a whole example)');
    }
    if (asEnvironment) {
      if (!isObject(usage.environment) || Object.keys(usage.environment).length === 0) {
        fail('"usage.environment" must list at least one "NAME: value"');
      }
      for (const [name, value] of Object.entries(usage.environment)) {
        if (!isEnvName(name)) fail(`"usage.environment" has "${name}", which is not a usable variable name`);
        if (!(isText(value) || typeof value === 'number') || String(value).includes('\n')) {
          fail(`"usage.environment.${name}" must be one line of text`);
        }
      }
      if (usage.service !== undefined && !(isText(usage.service) && /^[a-z][a-z0-9_-]*$/.test(usage.service))) {
        fail('"usage.service" is the name of the example service, in lowercase, for example "worker"');
      }
    } else {
      if (!isText(usage.compose)) fail('"usage.compose" must be the text of a compose.yaml example');
      if (usage.service !== undefined) fail('"usage.service" only goes with "usage.environment"');
      if (!placeholders(usage.compose).has('plane')) {
        fail('"usage.compose" must join the plane\'s network: put the service on {{plane}}, and declare {{plane}} as external');
      }
      try {
        parse(usage.compose.replace(/\{\{[^}]*\}\}/g, 'x'));
      } catch (err) {
        fail(`"usage.compose" is not valid YAML: ${err.message.split('\n')[0]}`);
      }
    }
  }

  const known = new Set(['id', 'plane', 'container', 'host', 'port', ...Object.keys(raw.ports).map((name) => `ports.${name}`)]);
  if (versions) known.add('version');
  for (const used of placeholders([raw.image, service, usage])) {
    if (!known.has(used)) fail(`unknown placeholder {{${used}}}. Available here: ${[...known].join(', ')}`);
  }
  for (const used of placeholders(raw.connect.map((entry) => entry.value))) {
    if (used !== 'password' && !known.has(used)) fail(`unknown placeholder {{${used}}} in "connect"`);
  }

  return {
    kind,
    name: raw.name.trim(),
    group: raw.group.trim(),
    summary: raw.summary.trim(),
    versions,
    image: raw.image,
    ports: Object.entries(raw.ports),
    volumes: Object.entries(volumes),
    passwordFile: raw.password_file ?? null,
    projects: raw.projects ?? null,
    service,
    connect: raw.connect,
    usage,
  };
}

const loaded = new Map();

/**
 * Every tool definition, checked and in the order the HUD lists them.
 * Read once per process.
 *
 * @param {string} [dir]
 */
export function loadCatalog(dir = CATALOG_DIR) {
  if (loaded.has(dir)) return loaded.get(dir);

  const definitions = readdirSync(dir)
    .filter((name) => name.endsWith('.yaml'))
    .sort()
    .map((name) => {
      const kind = name.slice(0, -'.yaml'.length);
      let raw;
      try {
        raw = parse(readFileSync(join(dir, name), 'utf8'));
      } catch (err) {
        throw new HudError(`catalog/${name}: not valid YAML: ${err.message.split('\n')[0]}`);
      }
      return checkDefinition(kind, raw);
    });
  if (definitions.length === 0) throw new HudError(`there are no tool files in ${dir}`);

  const names = new Set();
  for (const definition of definitions) {
    if (names.has(definition.name)) throw new HudError(`two catalog files are named "${definition.name}"`);
    names.add(definition.name);
  }
  // Two instances that ask for one port could never run together.
  const taken = new Map();
  for (const tool of definitions.flatMap((definition) => instances(definition, { plane: 'hud', portOffset: 0 }))) {
    for (const { name, port } of tool.ports) {
      if (taken.has(port)) {
        throw new HudError(`port ${port} is used by both ${taken.get(port)} and ${tool.id} (${name}). Pick another base port`);
      }
      taken.set(port, tool.id);
    }
  }

  const rank = (group) => (GROUP_ORDER.includes(group) ? GROUP_ORDER.indexOf(group) : GROUP_ORDER.length);
  definitions.sort(
    (a, b) => rank(a.group) - rank(b.group) || a.group.localeCompare(b.group) || a.name.localeCompare(b.name),
  );
  loaded.set(dir, definitions);
  return definitions;
}

// ---------------------------------------------------------------------------
// From a definition to the instances that run
// ---------------------------------------------------------------------------

/** Replace every {{placeholder}} in a value, however deeply nested. */
function fill(value, vars) {
  if (typeof value === 'string') return value.replace(/\{\{\s*([^}]*?)\s*\}\}/g, (_, name) => String(vars[name]));
  if (Array.isArray(value)) return value.map((item) => fill(item, vars));
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fill(item, vars)]));
  return value;
}

/**
 * The compose.yaml example the HUD shows for a tool, as text. A file that only
 * lists variables gets the usual example around them: a service that sets them
 * and joins the plane's network.
 */
function usageExample(usage, vars) {
  if (!usage) return null;
  const { intro, service = 'api', environment, compose } = fill(usage, vars);
  if (compose !== undefined) return { intro: intro.trim(), compose: compose.trimEnd() };
  // stringify quotes a value where YAML needs it ("10025" would otherwise be a number).
  const variables = Object.entries(environment).map(
    ([name, value]) => `      ${name}: ${stringify(String(value), { lineWidth: 0 }).trimEnd()}`,
  );
  return {
    intro: intro.trim(),
    compose: [
      'services:',
      `  ${service}:`,
      '    environment:',
      ...variables,
      `    networks: [default, ${vars.plane}]`,
      '',
      'networks:',
      `  ${vars.plane}:`,
      '    external: true',
    ].join('\n'),
  };
}

/**
 * @param {ReturnType<typeof checkDefinition>} definition
 * @param {PlaneConfig} config
 * @returns {Tool[]}
 */
function instances(definition, config) {
  return (definition.versions ?? [null]).map((version) => {
    const id = version === null ? definition.kind : `${definition.kind}-${version}`;
    const container = `${config.plane}-${id}`;
    const host = `${id}.${config.plane}.localhost`;
    // A version's number is added to each port, so versions can run side by side.
    const ports = definition.ports.map(([name, base]) => ({
      name,
      port: base + (version === null ? 0 : Number(version)) + config.portOffset,
    }));

    const vars = { id, plane: config.plane, container, host, version, port: ports[0].port, password: SECRET };
    for (const { name, port } of ports) vars[`ports.${name}`] = port;

    const { healthcheck, ...service } = fill(definition.service, vars);
    const volumes = definition.volumes.map(([name]) => `${id}-${name}`);
    const image = fill(definition.image, vars);

    return {
      id,
      kind: definition.kind,
      title: definition.name,
      name: version === null ? definition.name : `${definition.name} ${version}`,
      version,
      group: definition.group,
      summary: definition.summary,
      image,
      service: id,
      container,
      host,
      port: ports[0].port,
      ports,
      volumes,
      connect: fill(definition.connect, vars),
      usage: usageExample(definition.usage, vars),
      databases: definition.projects === 'mongo',
      passwordFile: definition.passwordFile,
      replSet: container,
      compose: {
        image,
        container_name: container,
        restart: 'unless-stopped',
        ...service,
        ports: ports.map(({ port }) => ({ host_ip: '127.0.0.1', published: String(port), target: port })),
        ...(volumes.length ? { volumes: definition.volumes.map(([name, path]) => `${id}-${name}:${path}`) } : {}),
        networks: { [config.plane]: { aliases: [host] } },
        ...(healthcheck ? { healthcheck: { ...HEALTH_TIMING, ...healthcheck } } : {}),
      },
    };
  });
}

/**
 * Every instance, in the order the HUD lists them.
 *
 * @param {PlaneConfig} config
 * @returns {Tool[]}
 */
export function catalog(config, dir = CATALOG_DIR) {
  return loadCatalog(dir).flatMap((definition) => instances(definition, config));
}

/** @returns {Tool | undefined} */
export function findTool(config, id) {
  return catalog(config).find((tool) => tool.id === id);
}

/** The versions a tool comes in, as its file lists them. Empty for a tool without versions. */
export function versionsOf(kind) {
  return loadCatalog().find((definition) => definition.kind === kind)?.versions ?? [];
}

/**
 * The catalog's version for one written the way people write versions
 * ("7", "7.0", 7). Refuses anything else, naming the versions there are.
 *
 * @returns {string}
 */
export function resolveVersion(kind, version) {
  const versions = versionsOf(kind);
  const match = /^(\d+)(?:\.\d+)*$/.exec(String(version ?? '').trim());
  if (!match || !versions.includes(match[1])) {
    const known = [...versions].sort((a, b) => Number(a) - Number(b)).join(', ');
    throw new HudError(`${kind} version "${version ?? ''}" is not supported; use one of ${known}`);
  }
  return match[1];
}

/**
 * The instance of a tool for a version, written any of those ways.
 *
 * @returns {Tool}
 */
export function findVersion(config, kind, version) {
  const wanted = resolveVersion(kind, version);
  return catalog(config).find((tool) => tool.kind === kind && tool.version === wanted);
}

/**
 * The plane's Compose file. A pure function of the catalog and the config, so
 * hud can rewrite it at any time.
 *
 * @param {PlaneConfig} config
 */
export function renderCompose(config, dir = CATALOG_DIR) {
  const tools = catalog(config, dir);
  return (
    HEADER +
    stringify(
      {
        name: config.plane,
        networks: {
          // Created once by hud and marked external, so no Compose project owns
          // it and no "down" can remove it.
          [config.plane]: { name: config.plane, external: true },
        },
        volumes: Object.fromEntries(tools.flatMap((tool) => tool.volumes).map((name) => [name, {}])),
        services: Object.fromEntries(tools.map((tool) => [tool.service, tool.compose])),
      },
      { lineWidth: 0 },
    )
  );
}
