import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from 'yaml';
import { HudError } from '../utils/errors.js';
import { isEnvName } from '../utils/names.js';
import { SAVE_SCRIPTS, SCRIPTS } from './projects.js';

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
 * Beside the tool files sit `taxonomy.yaml`, the words tools are grouped and
 * filtered by, and an optional `<kind>.svg` logo per tool.
 *
 * The catalog that ships with hud can be overlaid by a newer copy synced from
 * GitHub (see sync.js). A synced file wins over the built-in one of the same
 * name; one that this hud cannot read is skipped and reported, never fatal.
 *
 * A tool with versions gives one instance per major version (mongo-8,
 * mongo-7…), which can run side by side. A tool without gives a single
 * instance. A version can be pinned: "8.19.26" is version 8, and the image
 * that runs is exactly 8.19.26.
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
 * @typedef {object} Need  a database a tool keeps on another tool
 * @property {string} kind               the tool it is on, e.g. postgres
 * @property {string | null} version     its major version, or null for a tool without versions
 * @property {string} id                 that instance's id, e.g. postgres-18
 * @property {string} tenant             the database and login name, e.g. hud_unleash_8
 * @property {Record<string, string>} env  variables for the tool, with {{url}} and the rest still in them
 */

/**
 * @typedef {object} Tool  one instance of a catalog entry
 * @property {string} id                 also the Compose service name, e.g. mongo-7
 * @property {string} kind               the catalog file it comes from, e.g. mongo
 * @property {string} title              e.g. MongoDB
 * @property {string} name               e.g. MongoDB 7
 * @property {string | null} version     its major version, e.g. "7", or null for a tool without versions
 * @property {string | null} tag         the version as the file writes it, e.g. "7" or "8.19.26"
 * @property {string} summary            what it is for, one line
 * @property {string} category           key in the taxonomy, e.g. databases
 * @property {string | null} model       key in the taxonomy, e.g. relational
 * @property {string[]} speaks           keys in the taxonomy, e.g. ["postgres", "sql"]
 * @property {string[]} for              keys in the taxonomy, e.g. ["transactions"]
 * @property {boolean} logo              true when the catalog has a logo for it
 * @property {'built-in' | 'synced'} source  which copy of its file is in use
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
 * @property {Projects | null} projects  how it gives each project a database, when it does
 * @property {Need[]} needs              databases of its own it keeps on other tools
 * @property {string | null} envFile     the file of variables hud writes for those, relative to the plane's home
 * @property {string | null} passwordFile  where the instance keeps the password it generated
 * @property {string} replSet            the replica set name a mongo instance uses
 * @property {Record<string, unknown>} compose  its Compose service
 */

export const CATALOG_DIR = fileURLToPath(new URL('../../catalog', import.meta.url));

/** Shown in place of a password until the HUD is asked to reveal it. */
export const SECRET = '********';

/**
 * @typedef {object} Projects  the `projects:` section, checked (catalog/README.md, "Project databases")
 * @property {string} objects            what its databases hold, plural: documents, rows
 * @property {string} archive            the saved copy's file name, in .hud/<kind>/
 * @property {string[]} env              suffixes for the variables a project gets: [URI, URL]
 * @property {string} url                the project's connection string, filled in but for {{tenant}} and {{tenant_password}}
 * @property {string[]} reserved         names its own server uses, which a project's database must not take
 * @property {'bash' | 'sh'} shell
 * @property {string | null} prelude     shared by every script
 * @property {Record<string, string>} scripts
 */

/** The fields of a `projects:` section. */
export const PROJECT_FIELDS = ['called', 'login', 'objects', 'archive', 'env', 'url', 'reserved', 'shell', 'prelude', 'scripts', 'adopt'];

/** What `projects.adopt` may say: how to copy a database out of another container of the same engine. */
export const ADOPT_FIELDS = ['images', 'shell', 'prelude', 'list', 'dump', 'count'];

/** Every field a tool file can have. catalog/README.md documents each one. */
export const FIELDS = [
  'name',
  'summary',
  'category',
  'model',
  'speaks',
  'for',
  'versions',
  'image',
  'ports',
  'volumes',
  'password_file',
  'projects',
  'needs',
  'service',
  'connect',
  'usage',
];

/** What one entry of `needs:` may say. */
export const NEED_FIELDS = ['engine', 'version', 'env'];

/** What the variables of a `needs:` entry can be made of. */
export const NEED_PLACEHOLDERS = ['url', 'host', 'port', 'tenant', 'tenant_password'];

/** The lists in taxonomy.yaml, and the tool-file field that picks from each. */
export const FACETS = { categories: 'category', models: 'model', speaks: 'speaks', for: 'for' };

/** What can be written as {{name}} in a tool file, besides {{ports.<name>}}. */
export const PLACEHOLDERS = ['id', 'plane', 'container', 'host', 'port', 'version', 'tag', 'password'];

/** Parts of a Compose service that hud writes itself. */
const MANAGED = ['image', 'container_name', 'restart', 'ports', 'volumes', 'networks'];

/**
 * Everything else a tool file may set on its service. The list is short on
 * purpose: a tool file can come from a catalog sync, so it must not be able to
 * reach outside its container. There is no way to mount a folder of the host,
 * run privileged, or join the host's network or processes.
 */
export const SERVICE_KEYS = [
  'command',
  'entrypoint',
  'environment',
  'healthcheck',
  'hostname',
  'init',
  'shm_size',
  'stop_grace_period',
  'stop_signal',
  'tmpfs',
  'ulimits',
  'user',
  'working_dir',
];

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

const KEY = /^[a-z][a-z0-9-]*$/;

/**
 * Check taxonomy.yaml and return it with every list in its written order.
 *
 * @returns {{ categories: { key: string, name: string, about: string }[], models: { key: string, name: string }[], speaks: { key: string, name: string }[], for: { key: string, name: string }[] }}
 */
export function checkTaxonomy(raw) {
  const fail = (problem) => {
    throw new HudError(`catalog/taxonomy.yaml: ${problem}`);
  };
  if (!isObject(raw)) fail('the file must be a YAML mapping');
  const unknown = Object.keys(raw).find((key) => !(key in FACETS));
  if (unknown) fail(`unknown list "${unknown}". The lists are: ${Object.keys(FACETS).join(', ')}`);

  const taxonomy = {};
  for (const list of Object.keys(FACETS)) {
    if (!isObject(raw[list]) || Object.keys(raw[list]).length === 0) fail(`"${list}" must list at least one "key: name"`);
    taxonomy[list] = Object.entries(raw[list]).map(([key, value]) => {
      if (!KEY.test(key)) fail(`"${list}" has the key "${key}". Keys are lowercase letters, digits and hyphens`);
      if (list !== 'categories') {
        if (!isText(value)) fail(`"${list}.${key}" needs the name the page shows for it`);
        return { key, name: value.trim() };
      }
      if (!isObject(value) || !isText(value.name) || !isText(value.about)) {
        fail(`category "${key}" needs a "name" and an "about"`);
      }
      return { key, name: value.name.trim(), about: value.about.trim() };
    });
  }
  return taxonomy;
}

let builtInTaxonomy = null;

/** The taxonomy that ships with hud. */
function shippedTaxonomy() {
  builtInTaxonomy ??= checkTaxonomy(parse(readFileSync(join(CATALOG_DIR, 'taxonomy.yaml'), 'utf8')));
  return builtInTaxonomy;
}

/**
 * Check one catalog file and return it in the shape the rest of this module uses.
 * Every problem is reported with the file name and what to do about it.
 *
 * @param {string} kind  the file name without .yaml
 * @param {unknown} raw  the parsed file
 * @param {ReturnType<typeof checkTaxonomy>} [taxonomy]  the words it may pick from
 */
export function checkDefinition(kind, raw, taxonomy = shippedTaxonomy()) {
  const file = `catalog/${kind}.yaml`;
  const fail = (problem) => {
    throw new HudError(`${file}: ${problem}`);
  };

  if (!/^[a-z][a-z0-9]*$/.test(kind)) fail('the file name must be lowercase letters and digits, like "redis.yaml"');
  if (!isObject(raw)) fail('the file must be a YAML mapping');
  const unknown = Object.keys(raw).filter((key) => !FIELDS.includes(key));
  if (unknown.length) fail(`unknown field "${unknown[0]}". The fields are: ${FIELDS.join(', ')}`);

  if (!isText(raw.name) || raw.name.length > 40) fail('"name" is required: what the card is titled, at most 40 characters');
  if (!isText(raw.summary) || raw.summary.length > 100) {
    fail('"summary" is required: one line for the card, at most 100 characters');
  }

  // Where the tool sits in the taxonomy. The words come from taxonomy.yaml, so
  // the page's groups and filters stay a designed set and do not sprawl.
  const keysOf = (list) => taxonomy[list].map((entry) => entry.key);
  const pick = (field, list, value) => {
    if (!keysOf(list).includes(value)) {
      fail(`"${field}" has "${value}", which is not in catalog/taxonomy.yaml. Use one of: ${keysOf(list).join(', ')}. Or add it there`);
    }
  };
  if (!isText(raw.category)) fail(`"category" is required: one of ${keysOf('categories').join(', ')}`);
  pick('category', 'categories', raw.category);
  if (raw.model !== undefined) {
    if (!isText(raw.model)) fail(`"model" is one of ${keysOf('models').join(', ')}`);
    pick('model', 'models', raw.model);
  }
  for (const field of ['speaks', 'for']) {
    const values = raw[field];
    if (!Array.isArray(values) || values.length === 0 || values.some((value) => !isText(value))) {
      fail(`"${field}" is required: a list with at least one of ${keysOf(field).join(', ')}`);
    }
    if (new Set(values).size !== values.length) fail(`"${field}" lists a value twice`);
    for (const value of values) pick(field, field, value);
  }

  // A version is a major version ("16"), or an exact one ("8.19.26") that pins
  // the image. Either way the instance is named after the major version.
  let versions = null;
  let tags = null;
  if (raw.versions !== undefined) {
    if (!Array.isArray(raw.versions) || raw.versions.length === 0) fail('"versions" must be a list such as ["8", "7"]');
    // YAML reads an unquoted 26.10 as the number 26.1, which is another version.
    if (raw.versions.some((entry) => typeof entry === 'number' && !Number.isInteger(entry))) {
      fail('put exact versions in quotes: "26.10", or YAML reads it as the number 26.1');
    }
    const written = raw.versions.map(String);
    // A calendar version ("2026") is a major version too.
    if (written.some((entry) => !/^\d{1,4}(\.\d{1,5}){0,3}$/.test(entry))) {
      fail('"versions" are major versions such as "16" or "2026", or exact ones such as "8.19.26", newest first');
    }
    versions = written.map((entry) => entry.split('.')[0]);
    if (new Set(versions).size !== versions.length) fail('"versions" lists a major version twice');
    tags = Object.fromEntries(versions.map((version, index) => [version, written[index]]));
  }

  if (!isText(raw.image) || !/:[^/]+$/.test(raw.image)) fail('"image" is required and must carry a tag, for example redis:{{version}}-alpine');
  if (versions && !/\{\{\s*(version|tag)\s*\}\}/.test(raw.image)) {
    fail('"image" must contain {{version}} or {{tag}} when the tool has versions, or every version would run the same image');
  }

  if (!isObject(raw.ports) || Object.keys(raw.ports).length === 0) fail('"ports" is required: at least one "name: number"');
  for (const [name, port] of Object.entries(raw.ports)) {
    if (!/^[a-z][a-z0-9]*$/.test(name)) fail(`port name "${name}" must be lowercase letters and digits`);
    if (!Number.isInteger(port) || port < 1025 || port > 60_000) fail(`port "${name}" must be a whole number from 1025 to 60000`);
    // Each version is added to the base, and the sum has to be a port.
    const top = versions ? Math.max(...versions.map(Number)) : 0;
    if (port + top > 65_535) fail(`port "${name}" is ${port + top} for version ${top}, past 65535. Pick a lower base`);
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
  const projects = raw.projects === undefined ? null : checkProjects(raw.projects, raw, fail);
  const needs = raw.needs === undefined ? [] : checkNeeds(raw.needs, kind, fail);

  const service = raw.service ?? {};
  if (!isObject(service)) fail('"service" must be a mapping of Docker Compose service fields');
  const managed = Object.keys(service).find((key) => MANAGED.includes(key));
  if (managed) fail(`remove "${managed}" from "service": hud sets it from the fields above`);
  const refused = Object.keys(service).find((key) => !SERVICE_KEYS.includes(key));
  if (refused) fail(`"service" cannot set "${refused}". It can set: ${SERVICE_KEYS.join(', ')}`);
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
  if (versions) known.add('version').add('tag');
  for (const used of placeholders([raw.image, service, usage])) {
    if (!known.has(used)) fail(`unknown placeholder {{${used}}}. Available here: ${[...known].join(', ')}`);
  }
  for (const used of placeholders(projects?.url ?? '')) {
    if (!['tenant', 'tenant_password'].includes(used) && !known.has(used)) fail(`unknown placeholder {{${used}}} in "projects.url"`);
  }
  for (const used of placeholders(raw.connect.map((entry) => entry.value))) {
    if (used !== 'password' && !known.has(used)) fail(`unknown placeholder {{${used}}} in "connect"`);
  }

  return {
    kind,
    name: raw.name.trim(),
    summary: raw.summary.trim(),
    category: raw.category,
    model: raw.model ?? null,
    speaks: raw.speaks,
    for: raw.for,
    versions,
    tags,
    image: raw.image,
    ports: Object.entries(raw.ports),
    volumes: Object.entries(volumes),
    passwordFile: raw.password_file ?? null,
    projects,
    needs,
    service,
    connect: raw.connect,
    usage,
  };
}

/**
 * Check a `projects:` section. Its scripts run inside the tool's container,
 * like its `service.command`, so they can do no more than the tool itself.
 */
function checkProjects(section, raw, fail) {
  const where = (field) => `"projects.${field}"`;
  if (!isObject(section)) fail('"projects" must be a mapping: objects, archive, env, url, shell, scripts (see "Project databases" in catalog/README.md)');
  const extra = Object.keys(section).find((key) => !PROJECT_FIELDS.includes(key));
  if (extra) fail(`"projects" has an unknown field "${extra}". Its fields are: ${PROJECT_FIELDS.join(', ')}`);
  // The scripts sign in as the admin to make each project's login. A tool without logins needs none.
  if (raw.password_file === undefined && section.login !== false) fail('"projects" needs "password_file": the scripts sign in with it to create each project\'s database');
  const called = section.called ?? 'database';
  if (!isText(called) || !/^[a-z][a-z ]{1,20}$/.test(called)) fail(`${where('called')} is what one is called, singular and in lowercase: database, namespace`);
  const login = section.login ?? true;
  if (typeof login !== 'boolean') fail(`${where('login')} is true (each project gets its own login, the default) or false`);
  if (!isText(section.objects) || !/^[a-z][a-z ]{1,20}$/.test(section.objects)) fail(`${where('objects')} is what its databases hold, plural and in lowercase: documents, rows`);
  // Saved copies are all or nothing: an archive name, and the scripts that make and load one.
  const saves = section.archive !== undefined;
  if (saves && (!isText(section.archive) || !/^[\w][\w.-]{0,60}$/.test(section.archive))) fail(`${where('archive')} is a file name such as current.archive.gz`);
  const needed = saves ? SCRIPTS : SCRIPTS.filter((name) => !SAVE_SCRIPTS.includes(name));
  if (section.url !== undefined && !isText(section.url)) fail(`${where('url')} is the project's connection string`);
  const envIsMap = isObject(section.env);
  if (envIsMap) {
    if (Object.keys(section.env).length === 0) fail(`${where('env')} names at least one variable`);
    for (const [name, value] of Object.entries(section.env)) {
      if (!/^[A-Z][A-Z0-9_]*$/.test(name)) fail(`${where('env')} has "${name}": endings of variable names are capitals, digits and _`);
      if (!isText(value)) fail(`${where(`env.${name}`)} is the value the project gets`);
      if (placeholders(value).has('password')) fail(`${where(`env.${name}`)} cannot use {{password}}: a project never gets the admin login`);
      if (placeholders(value).has('tenant_password') && !login) fail(`${where(`env.${name}`)} uses {{tenant_password}}, but there is no login`);
      if (placeholders(value).has('url') && section.url === undefined) fail(`${where(`env.${name}`)} uses {{url}}, which is not set`);
    }
  } else if (!Array.isArray(section.env) || section.env.length === 0 || section.env.some((name) => !/^[A-Z][A-Z0-9_]*$/.test(String(name)))) {
    fail(`${where('env')} lists the endings of the variables a project gets, in capitals: [URI, URL]`);
  } else if (section.url === undefined) {
    fail(`${where('url')} is the project's connection string, which every variable in env gets`);
  }
  if (section.url !== undefined) {
    const inUrl = placeholders(section.url);
    if (login && (!inUrl.has('tenant') || !inUrl.has('tenant_password'))) fail(`${where('url')} must use {{tenant}} and {{tenant_password}}: the project's own database and password`);
    if (!login && !inUrl.has('tenant')) fail(`${where('url')} must use {{tenant}}: the project's own ${called}`);
    if (!login && inUrl.has('tenant_password')) fail(`${where('url')} uses {{tenant_password}}, but there is no login`);
    if (inUrl.has('password')) fail(`${where('url')} cannot use {{password}}: a project gets its own login, never the admin one`);
  }
  const reserved = section.reserved ?? [];
  if (!Array.isArray(reserved) || reserved.some((name) => !/^[a-z0-9_-]+$/.test(String(name)))) fail(`${where('reserved')} lists names its own server uses`);
  const shell = section.shell ?? 'sh';
  if (!['bash', 'sh'].includes(shell)) fail(`${where('shell')} is bash or sh, whichever the image has`);
  if (section.prelude !== undefined && !isText(section.prelude)) fail(`${where('prelude')} is shell code shared by every script`);
  if (!isObject(section.scripts)) fail(`${where('scripts')} needs every one of: ${needed.join(', ')}`);
  const missing = needed.find((name) => !isText(section.scripts[name]));
  if (missing) fail(`${where(`scripts.${missing}`)} is missing. Every one of these is needed: ${needed.join(', ')}`);
  const unknownScript = Object.keys(section.scripts).find((name) => !SCRIPTS.includes(name));
  if (unknownScript) fail(`${where('scripts')} has an unknown script "${unknownScript}"`);
  const stray = !saves && SAVE_SCRIPTS.find((name) => section.scripts[name] !== undefined);
  if (stray) fail(`${where(`scripts.${stray}`)} is only for saved copies: give an "archive" too, or leave out ${SAVE_SCRIPTS.join(', ')}`);
  return {
    called,
    login,
    saves,
    objects: section.objects,
    archive: saves ? section.archive : null,
    env: envIsMap ? { ...section.env } : section.env.map(String),
    url: section.url ?? null,
    reserved: reserved.map(String),
    shell,
    prelude: section.prelude ?? null,
    scripts: Object.fromEntries(needed.map((name) => [name, section.scripts[name]])),
    adopt: section.adopt === undefined ? null : checkAdopt(section.adopt, fail),
  };
}

/**
 * Check `projects.adopt`. `list` and `dump` run in a container that is not
 * hud's (the one a project ran before), `count` in this tool's own, with the
 * projects prelude.
 */
function checkAdopt(section, fail) {
  const where = (field) => `"projects.adopt.${field}"`;
  if (!isObject(section)) fail('"projects.adopt" must be a mapping: images, shell, list, dump, count (see "Adopting a database" in catalog/README.md)');
  const extra = Object.keys(section).find((key) => !ADOPT_FIELDS.includes(key));
  if (extra) fail(`"projects.adopt" has an unknown field "${extra}". Its fields are: ${ADOPT_FIELDS.join(', ')}`);
  if (!Array.isArray(section.images) || section.images.length === 0 || section.images.some((image) => !/^[a-z0-9][a-z0-9._/-]*$/.test(String(image)))) {
    fail(`${where('images')} lists the image repositories it can read from, without a tag: [mongo]`);
  }
  const shell = section.shell ?? 'sh';
  if (!['bash', 'sh'].includes(shell)) fail(`${where('shell')} is bash or sh, whichever the source image has`);
  if (section.prelude !== undefined && !isText(section.prelude)) fail(`${where('prelude')} is shell code shared by list and dump`);
  for (const name of ['list', 'dump', 'count']) if (!isText(section[name])) fail(`${where(name)} is missing. Every one of these is needed: list, dump, count`);
  return { images: section.images.map(String), shell, prelude: section.prelude ?? null, list: section.list, dump: section.dump, count: section.count };
}

/**
 * Check a `needs:` list on its own. That the tools it names exist and keep
 * databases is checked with the whole catalog (checkWhole).
 */
function checkNeeds(list, kind, fail) {
  if (!Array.isArray(list) || list.length === 0 || list.length > 3) {
    fail('"needs" is a list of one to three databases the tool keeps on other tools: [{ engine: postgres, version: "18", env: { DATABASE_URL: "{{url}}" } }]');
  }
  return list.map((entry, index) => {
    const where = `"needs[${index}]"`;
    if (!isObject(entry)) fail(`${where} must be a mapping: engine, version, env`);
    const extra = Object.keys(entry).find((key) => !NEED_FIELDS.includes(key));
    if (extra) fail(`${where} has an unknown field "${extra}". Its fields are: ${NEED_FIELDS.join(', ')}`);
    if (!isText(entry.engine) || !/^[a-z][a-z0-9]*$/.test(entry.engine)) fail(`${where}.engine is the tool file it keeps a database on, such as postgres`);
    if (entry.engine === kind) fail(`${where} names the tool itself`);
    if (entry.version !== undefined && !/^\d{1,4}(\.\d{1,5}){0,3}$/.test(String(entry.version))) {
      fail(`${where}.version is a version of ${entry.engine}, in quotes, such as "18"`);
    }
    if (!isObject(entry.env) || Object.keys(entry.env).length === 0) fail(`${where}.env lists the variables the tool gets: { DATABASE_URL: "{{url}}" }`);
    for (const [name, value] of Object.entries(entry.env)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) fail(`${where}.env has "${name}", which is not a usable variable name`);
      if (typeof value !== 'string' || value.includes('\n')) fail(`${where}.env.${name} must be one line of text`);
      const unknown = [...placeholders(value)].find((name) => !NEED_PLACEHOLDERS.includes(name));
      if (unknown) fail(`unknown placeholder {{${unknown}}} in ${where}.env.${name}. Available here: ${NEED_PLACEHOLDERS.join(', ')}`);
    }
    return { engine: entry.engine, version: entry.version === undefined ? null : String(entry.version).split('.')[0], env: { ...entry.env } };
  });
}

const loaded = new Map();
let syncedDir = null;

/** This copy of hud's version, from its package.json. */
const HUD_VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

/** Compare two versions like 0.3.10 and 0.3.9, part by part. */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}

/**
 * Whether a synced catalog may be read on top of the shipped one. One synced
 * by an older hud is set aside: after an upgrade the files that shipped are at
 * least as new, and a stale synced file would hide them until the next sync.
 */
function syncedByThisVersion(dir) {
  try {
    const stamp = JSON.parse(readFileSync(join(dir, '.synced.json'), 'utf8'));
    return Boolean(stamp.hud) && compareVersions(stamp.hud, HUD_VERSION) >= 0;
  } catch {
    return false;
  }
}

/**
 * Also read the catalog that was synced into this folder. Called once by a
 * process that works for a plane (the HUD server, the Compose provider), with
 * the folder inside that plane's home. Tests never call it.
 */
export function useSyncedCatalog(dir) {
  syncedDir = dir;
  loaded.clear();
}

/** Read the files again the next time the catalog is asked for. */
export function reloadCatalog() {
  loaded.clear();
}

/** One folder of tool files, each checked. A file that fails is a problem, not a crash. */
function readFolder(dir, taxonomy, source) {
  const definitions = [];
  const problems = [];
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.yaml') && file !== 'taxonomy.yaml').sort()) {
    const kind = name.slice(0, -'.yaml'.length);
    try {
      let raw;
      try {
        raw = parse(readFileSync(join(dir, name), 'utf8'));
      } catch (err) {
        throw new HudError(`catalog/${name}: not valid YAML: ${err.message.split('\n')[0]}`);
      }
      const logo = join(dir, `${kind}.svg`);
      definitions.push({ ...checkDefinition(kind, raw, taxonomy), source, logoFile: existsSync(logo) ? logo : null });
    } catch (err) {
      if (!(err instanceof HudError)) throw err;
      problems.push(err.message);
    }
  }
  return { definitions, problems };
}

function readTaxonomy(dir) {
  try {
    return checkTaxonomy(parse(readFileSync(join(dir, 'taxonomy.yaml'), 'utf8')));
  } catch (err) {
    if (err instanceof HudError) throw err;
    throw new HudError(`catalog/taxonomy.yaml: not readable: ${err.message.split('\n')[0]}`);
  }
}

/** Every key of the first taxonomy, with the second one's additions and newer names. */
function mergeTaxonomy(base, newer) {
  const merged = {};
  for (const list of Object.keys(FACETS)) {
    const byKey = new Map(base[list].map((entry) => [entry.key, entry]));
    for (const entry of newer[list]) byKey.set(entry.key, entry);
    merged[list] = [...byKey.values()];
  }
  return merged;
}

/** What no catalog may contain, whichever files it was put together from. */
function checkWhole(definitions) {
  // A database a tool keeps elsewhere is on a tool that keeps databases, in a
  // version the catalog has. A tool that is needed needs nothing itself, so
  // starting one tool starts at most one more and there are no loops.
  const byKind = new Map(definitions.map((definition) => [definition.kind, definition]));
  for (const definition of definitions) {
    for (const need of definition.needs ?? []) {
      const file = `catalog/${definition.kind}.yaml`;
      const other = byKind.get(need.engine);
      if (!other) throw new HudError(`${file}: "needs" names ${need.engine}, which is not in the catalog`);
      if (!other.projects) throw new HudError(`${file}: "needs" names ${need.engine}, which keeps no database per project (it has no "projects" section)`);
      if ((other.needs ?? []).length) throw new HudError(`${file}: "needs" names ${need.engine}, which needs another tool itself. A needed tool must stand alone`);
      if (other.versions && !other.versions.includes(need.version ?? '')) {
        throw new HudError(`${file}: "needs" asks for ${need.engine} version "${need.version ?? ''}". It has ${other.versions.join(', ')}`);
      }
      if (!other.versions && need.version !== null) throw new HudError(`${file}: "needs" gives a version of ${need.engine}, which has none`);
    }
  }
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
}

/**
 * The whole catalog: every tool definition in the order the HUD lists them,
 * the taxonomy, and what could not be used from a synced copy.
 * Read once per process, until `reloadCatalog()`.
 *
 * @param {string} [dir]
 */
export function readCatalog(dir = CATALOG_DIR) {
  if (loaded.has(dir)) return loaded.get(dir);

  // The catalog in `dir` has to be right: it ships with hud, or a test wrote it.
  let taxonomy = readTaxonomy(dir);
  const own = readFolder(dir, taxonomy, 'built-in');
  if (own.problems.length) throw new HudError(own.problems[0]);
  if (own.definitions.length === 0) throw new HudError(`there are no tool files in ${dir}`);
  checkWhole(own.definitions);
  let definitions = own.definitions;

  // A synced catalog is newer, and may be newer than this hud understands.
  // Whatever of it is usable is used; the rest is reported.
  const problems = [];
  let synced = false;
  if (dir === CATALOG_DIR && syncedDir && existsSync(join(syncedDir, 'taxonomy.yaml')) && syncedByThisVersion(syncedDir)) {
    try {
      const newer = mergeTaxonomy(taxonomy, readTaxonomy(syncedDir));
      const overlay = readFolder(syncedDir, newer, 'synced');
      problems.push(...overlay.problems);
      const byKind = new Map(definitions.map((definition) => [definition.kind, definition]));
      for (const definition of overlay.definitions) {
        // A synced file without a logo keeps the logo that shipped.
        byKind.set(definition.kind, { ...definition, logoFile: definition.logoFile ?? byKind.get(definition.kind)?.logoFile ?? null });
      }
      const together = [...byKind.values()];
      checkWhole(together);
      definitions = together;
      taxonomy = newer;
      synced = overlay.definitions.length > 0;
    } catch (err) {
      if (!(err instanceof HudError)) throw err;
      problems.push(`the synced catalog is not used: ${err.message}`);
    }
  }

  const rank = new Map(taxonomy.categories.map((category, index) => [category.key, index]));
  definitions = [...definitions].sort(
    (a, b) => rank.get(a.category) - rank.get(b.category) || a.name.localeCompare(b.name),
  );
  const result = { definitions, taxonomy, problems, synced };
  loaded.set(dir, result);
  return result;
}

/** Every tool definition, checked and in the order the HUD lists them. */
export function loadCatalog(dir = CATALOG_DIR) {
  return readCatalog(dir).definitions;
}

/** The words tools are grouped and filtered by. */
export function loadTaxonomy(dir = CATALOG_DIR) {
  return readCatalog(dir).taxonomy;
}

/** The logo file of a tool, or null when the catalog has none for it. */
export function logoFile(kind, dir = CATALOG_DIR) {
  return loadCatalog(dir).find((definition) => definition.kind === kind)?.logoFile ?? null;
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

    const tag = version === null ? null : definition.tags[version];
    const vars = { id, plane: config.plane, container, host, version, tag, port: ports[0].port, password: SECRET };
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
      tag,
      summary: definition.summary,
      category: definition.category,
      model: definition.model,
      speaks: definition.speaks,
      for: definition.for,
      logo: Boolean(definition.logoFile),
      source: definition.source ?? 'built-in',
      image,
      service: id,
      container,
      host,
      port: ports[0].port,
      ports,
      volumes,
      connect: fill(definition.connect, vars),
      usage: usageExample(definition.usage, vars),
      databases: Boolean(definition.projects),
      projects: definition.projects
        ? {
            ...definition.projects,
            // Everything but the project's own name and password is known now.
            url: definition.projects.url === null ? null : fill(definition.projects.url, { ...vars, tenant: '{{tenant}}', tenant_password: '{{tenant_password}}' }),
            env: Array.isArray(definition.projects.env)
              ? definition.projects.env
              : fill(definition.projects.env, { ...vars, tenant: '{{tenant}}', tenant_password: '{{tenant_password}}', url: '{{url}}' }),
          }
        : null,
      passwordFile: definition.passwordFile,
      needs: definition.needs.map((need) => ({
        kind: need.engine,
        version: need.version,
        id: need.version === null ? need.engine : `${need.engine}-${need.version}`,
        // Its own name space: a Compose project cannot be called hud_<anything> by accident.
        tenant: `hud_${id.replace(/-/g, '_')}`,
        env: need.env,
      })),
      // Read by Compose from the plane's home, which is where compose.yaml is.
      envFile: definition.needs.length ? `tools/${id}/env` : null,
      replSet: container,
      compose: {
        image,
        container_name: container,
        restart: 'unless-stopped',
        ...service,
        ...(definition.needs.length ? { env_file: [{ path: `./tools/${id}/env`, required: false }] } : {}),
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
