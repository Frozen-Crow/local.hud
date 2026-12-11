import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import {
  CATALOG_DIR,
  FACETS,
  FIELDS,
  PLACEHOLDERS,
  SERVICE_KEYS,
  catalog,
  checkDefinition,
  checkTaxonomy,
  findVersion,
  loadCatalog,
  loadTaxonomy,
  logoFile,
  renderCompose,
  resolveVersion,
  versionsOf,
} from '../src/core/catalog.js';
import { checkConfig } from '../src/core/plane.js';
import { canAdoptFrom, imageRepository } from '../src/core/projects.js';
import { HudError } from '../src/utils/errors.js';

const real = checkConfig({});
const lab = checkConfig({ plane: 'hudlab', portOffset: 900 });

/** The smallest file that is a tool. */
const minimal = () => ({
  name: 'Demo',
  summary: 'A tool that exists for the tests.',
  category: 'platform',
  speaks: ['http'],
  for: ['inspecting'],
  image: 'demo:1',
  ports: { main: 20000 },
  connect: [{ label: 'Address', value: '{{host}}:{{port}}' }],
});

/** A tool with everything a file can have. */
const full = () => ({
  ...minimal(),
  versions: ['3', '2'],
  image: 'demo:{{version}}',
  ports: { main: 20000, ui: 21000 },
  volumes: { data: '/var/lib/demo' },
  password_file: '/var/lib/demo/password',
  service: {
    environment: { DEMO_PASSWORD_FILE: '/var/lib/demo/password' },
    command: ['demo', '--port', '{{port}}', '--name', '{{container}}'],
    healthcheck: { test: ['CMD', 'demo', 'ping'], start_period: '10s' },
  },
  connect: [
    { label: 'Console', value: 'http://{{host}}:{{ports.ui}}', link: true },
    { label: 'URL', value: 'demo://admin:{{password}}@{{host}}:{{port}}', secret: true },
  ],
  usage: { intro: 'Set the address.', environment: { DEMO_URL: 'demo://{{host}}:{{port}}' } },
});

const TAXONOMY = readFileSync(join(CATALOG_DIR, 'taxonomy.yaml'), 'utf8');

/** The smallest `projects:` section: what a tool needs to give each project a database. */
const projectsSection = () => ({
  objects: 'rows',
  archive: 'current.dump',
  env: ['URL'],
  url: 'demo://{{tenant}}:{{tenant_password}}@{{host}}:{{port}}/{{tenant}}',
  scripts: Object.fromEntries(['provision', 'inspect', 'list', 'remove', 'empty', 'dump', 'restore'].map((name) => [name, `echo ${name}`])),
});

/** A folder of tool files with the shipped taxonomy, for the rules that are about more than one file. */
function withCatalog(files, run) {
  const dir = mkdtempSync(join(tmpdir(), 'hud-catalog-'));
  try {
    for (const [name, text] of Object.entries({ 'taxonomy.yaml': TAXONOMY, ...files })) writeFileSync(join(dir, name), text);
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const yamlOf = (definition) => JSON.stringify(definition); // JSON is YAML

// ---------------------------------------------------------------------------
// The files that ship
// ---------------------------------------------------------------------------

test('every file in catalog/ is a tool hud accepts', () => {
  const files = readdirSync(CATALOG_DIR).filter((name) => name.endsWith('.yaml') && name !== 'taxonomy.yaml');
  assert.equal(loadCatalog().length, files.length);
  // In the order of the taxonomy's categories, and by name inside one.
  const order = loadTaxonomy().categories.map((category) => category.key);
  const listed = loadCatalog().map((tool) => [order.indexOf(tool.category), tool.name]);
  assert.deepEqual(listed, [...listed].sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])));
});

test('every word of the taxonomy is used by some tool, so the filters have no dead ends', () => {
  const taxonomy = loadTaxonomy();
  const tools = loadCatalog();
  for (const [list, field] of Object.entries(FACETS)) {
    const used = new Set(tools.flatMap((tool) => tool[field] ?? []));
    for (const { key } of taxonomy[list]) assert.ok(used.has(key), `"${key}" in ${list} is used by a tool`);
  }
});

test('a logo is an SVG image of a sensible size, and belongs to a tool', () => {
  const kinds = loadCatalog().map((tool) => tool.kind);
  for (const name of readdirSync(CATALOG_DIR).filter((file) => file.endsWith('.svg'))) {
    const kind = name.slice(0, -'.svg'.length);
    assert.ok(kinds.includes(kind), `${name} has a tool file beside it`);
    const svg = readFileSync(join(CATALOG_DIR, name), 'utf8');
    assert.match(svg, /^<svg[\s>]/, name);
    assert.ok(!/<script|\son\w+=|href=/i.test(svg), `${name} is a picture and nothing else`);
    assert.ok(svg.length < 48 * 1024, `${name} is small`);
    assert.equal(logoFile(kind), join(CATALOG_DIR, name));
  }
  assert.equal(logoFile('nope'), null);
});

test('an example of how a project uses a tool is a compose file that joins the plane', () => {
  assert.ok(catalog(real).some((tool) => tool.usage), 'some tool has a usage section');
  for (const config of [real, lab]) {
    for (const tool of catalog(config).filter((found) => found.usage)) {
      const example = parse(tool.usage.compose);
      assert.deepEqual(example.networks, { [config.plane]: { external: true } }, tool.id);
      const joined = Object.values(example.services).filter((service) => service.networks?.includes(config.plane));
      assert.ok(joined.length >= 1, `${tool.id}: a service is on the ${config.plane} network`);
      assert.ok(!tool.usage.compose.includes('{{'), `${tool.id}: every placeholder was filled in`);
    }
  }
});

test('a tool with versions has its version in the example, so copying it gives that version', () => {
  const example = parse(catalog(real).find((tool) => tool.id === 'mongo-6').usage.compose);
  assert.equal(example.services.mongodb.provider.options.version, '6');
  const redis = parse(catalog(lab).find((tool) => tool.id === 'redis-7').usage.compose);
  assert.equal(redis.services.api.environment.REDIS_URL, 'redis://redis-7.hudlab.localhost:7207/0');
});

// ---------------------------------------------------------------------------
// What a file may say
// ---------------------------------------------------------------------------

test('the smallest tool file is a name, a group, a summary, an image, a port and an address', () => {
  const tool = checkDefinition('demo', minimal());
  assert.equal(tool.kind, 'demo');
  assert.equal(tool.versions, null);
  assert.deepEqual(tool.ports, [['main', 20000]]);
  assert.deepEqual(tool.volumes, []);
  assert.equal(tool.passwordFile, null);
  assert.equal(tool.usage, null);
  assert.doesNotThrow(() => checkDefinition('demo', full()));
});

test('a problem in a tool file is reported with the file name and what to do', () => {
  const change = (edit) => {
    const definition = full();
    edit(definition);
    return definition;
  };
  const refusals = [
    [(d) => (d.colour = 'teal'), /unknown field "colour"\. The fields are: name, summary, category/],
    [(d) => delete d.name, /"name" is required/],
    [(d) => (d.name = 'x'.repeat(41)), /"name" is required.*at most 40/],
    [(d) => delete d.category, /"category" is required: one of databases, caches/],
    [(d) => (d.category = 'gadgets'), /"category" has "gadgets", which is not in catalog\/taxonomy\.yaml\. Use one of: databases/],
    [(d) => (d.group = 'Services'), /unknown field "group"/],
    [(d) => (d.model = 'ledger'), /"model" has "ledger", which is not in catalog\/taxonomy\.yaml/],
    [(d) => delete d.speaks, /"speaks" is required: a list with at least one of sql, postgres/],
    [(d) => (d.speaks = 'http'), /"speaks" is required: a list/],
    [(d) => (d.speaks = ['http', 'telepathy']), /"speaks" has "telepathy"/],
    [(d) => (d.for = []), /"for" is required: a list/],
    [(d) => (d.for = ['caching', 'caching']), /"for" lists a value twice/],
    [(d) => (d.summary = 'x'.repeat(101)), /"summary" is required.*at most 100/],

    [(d) => (d.versions = '3'), /"versions" must be a list/],
    [(d) => (d.versions = []), /"versions" must be a list/],
    [(d) => (d.versions = ['latest']), /major versions such as "16" or "2026", or exact ones such as "8\.19\.26"/],
    [(d) => (d.versions = ['v3']), /major versions such as "16"/],
    [(d) => (d.versions = ['3', 3]), /lists a major version twice/],
    [(d) => (d.versions = ['3.1', '3.2']), /lists a major version twice/],
    [(d) => (d.versions = [26.1]), /put exact versions in quotes/],
    [(d) => { d.versions = ['9999']; d.ports = { main: 60000, ui: 21000 }; }, /69999 for version 9999, past 65535/],
    [(d) => (d.image = 'demo'), /"image" is required and must carry a tag/],
    [(d) => (d.image = 'demo:3'), /"image" must contain \{\{version\}\} or \{\{tag\}\}/],

    [(d) => delete d.ports, /"ports" is required/],
    [(d) => (d.ports = {}), /"ports" is required/],
    [(d) => (d.ports = { 'my-port': 20000 }), /port name "my-port" must be lowercase letters and digits/],
    [(d) => (d.ports = { main: 80 }), /port "main" must be a whole number from 1025 to 60000/],
    [(d) => (d.ports = { main: '20000' }), /port "main" must be a whole number/],
    [(d) => (d.volumes = ['/data']), /"volumes" must be "name: \/path\/in\/container"/],
    [(d) => (d.volumes = { data: 'data' }), /volume "data" must be mounted at an absolute path/],
    [(d) => (d.password_file = 'password'), /"password_file" must be an absolute path/],
    [(d) => (d.projects = 'postgres'), /"projects" must be a mapping/],
    [(d) => (d.projects = { ...projectsSection(), engine: 'x' }), /"projects" has an unknown field "engine"/],
    [(d) => (d.projects = { ...projectsSection(), objects: 'Rows!' }), /"projects\.objects" is what its databases hold/],
    [(d) => (d.projects = { ...projectsSection(), archive: '../escape' }), /"projects\.archive" is a file name/],
    [(d) => (d.projects = { ...projectsSection(), env: ['url'] }), /"projects\.env" lists the endings/],
    [(d) => (d.projects = { ...projectsSection(), url: 'demo://{{host}}' }), /must use \{\{tenant\}\} and \{\{tenant_password\}\}/],
    [(d) => (d.projects = { ...projectsSection(), url: 'demo://{{tenant}}:{{tenant_password}}@{{host}}?admin={{password}}' }), /cannot use \{\{password\}\}: a project gets its own login/],
    [(d) => (d.projects = { ...projectsSection(), url: 'demo://{{tenant}}:{{tenant_password}}@{{nope}}' }), /unknown placeholder \{\{nope\}\} in "projects\.url"/],
    [(d) => (d.projects = { ...projectsSection(), shell: 'zsh' }), /"projects\.shell" is bash or sh/],
    [(d) => (d.projects = { ...projectsSection(), reserved: ['Admin'] }), /"projects\.reserved" lists names its own server uses/],
    [(d) => { const p = projectsSection(); delete p.scripts.dump; d.projects = p; }, /"projects\.scripts\.dump" is missing\. Every one of these is needed: provision, inspect, list, remove, empty, dump, restore/],
    [(d) => { const p = projectsSection(); p.scripts.backup = 'x'; d.projects = p; }, /"projects\.scripts" has an unknown script "backup"/],

    [(d) => (d.service = ['demo']), /"service" must be a mapping/],
    [(d) => (d.service.image = 'other:1'), /remove "image" from "service"/],
    [(d) => (d.service.ports = ['80:80']), /remove "ports" from "service"/],
    [(d) => (d.service.container_name = 'mine'), /remove "container_name" from "service"/],
    // A tool file cannot reach outside its container.
    [(d) => (d.service.privileged = true), /"service" cannot set "privileged"\. It can set: command, entrypoint/],
    [(d) => (d.service.network_mode = 'host'), /"service" cannot set "network_mode"/],
    [(d) => (d.service.pid = 'host'), /"service" cannot set "pid"/],
    [(d) => (d.service.cap_add = ['SYS_ADMIN']), /"service" cannot set "cap_add"/],
    [(d) => (d.service.volumes_from = ['other']), /"service" cannot set "volumes_from"/],
    [(d) => (d.service.devices = ['/dev/sda']), /"service" cannot set "devices"/],
    [(d) => (d.service.environment.DEMO_PASSWORD = 'hunter2'), /"DEMO_PASSWORD" would put a password in this file/],
    [(d) => (d.service.environment.API_KEY = 'abc'), /"API_KEY" would put a password in this file/],

    [(d) => (d.connect = []), /"connect" is required/],
    [(d) => (d.connect = [{ label: 'URL' }]), /needs a "label" and a "value"/],
    [(d) => (d.connect[0].open = true), /"connect" entry "Console" has an unknown field "open"/],
    [(d) => (d.connect[1].label = 'Console'), /two entries labelled "Console"/],
    [(d) => (d.connect[0].value = '{{host}}:{{ports.ui}}'), /"Console" is marked "link" but is not an http:\/\/ address/],
    [(d) => (d.connect[1].value = 'demo://{{host}}'), /"URL" is marked "secret" but has no \{\{password\}\}/],
    [(d) => delete d.connect[1].secret, /"URL" contains \{\{password\}\}, so it must be marked "secret: true"/],
    [(d) => delete d.password_file, /"URL" needs "password_file"/],
    [(d) => d.connect.reverse(), /list the web page first in "connect"/],

    [(d) => (d.service.command = ['demo', '{{nope}}']), /unknown placeholder \{\{nope\}\}\. Available here: id, plane/],
    [(d) => (d.service.command = ['demo', '{{password}}']), /unknown placeholder \{\{password\}\}/],
    [(d) => (d.service.command = ['demo', '{{ports.admin}}']), /unknown placeholder \{\{ports\.admin\}\}/],
    [(d) => (d.connect[0].value = 'http://{{hostname}}'), /unknown placeholder \{\{hostname\}\} in "connect"/],

    [(d) => (d.usage = 'see the docs'), /"usage" must be a mapping/],
    [(d) => (d.usage.note = 'x'), /"usage" has an unknown field "note"/],
    [(d) => delete d.usage.intro, /"usage\.intro" is required/],
    [(d) => delete d.usage.environment, /exactly one of "environment".*or "compose"/],
    [(d) => (d.usage.compose = 'services: {}'), /exactly one of "environment".*or "compose"/],
    [(d) => (d.usage.environment = {}), /must list at least one "NAME: value"/],
    [(d) => (d.usage.environment = { 'DEMO-URL': 'x' }), /"DEMO-URL", which is not a usable variable name/],
    [(d) => (d.usage.environment = { DEMO_URL: 'a\nb' }), /"usage\.environment\.DEMO_URL" must be one line/],
    [(d) => (d.usage.environment = { DEMO_URL: '{{password}}' }), /unknown placeholder \{\{password\}\}/],
    [(d) => (d.usage.service = 'My App'), /"usage\.service" is the name of the example service/],
    [(d) => (d.usage = { intro: 'x', compose: 'services:\n  api: [unclosed, {{plane}}' }), /"usage\.compose" is not valid YAML/],
    [(d) => (d.usage = { intro: 'x', compose: 'services: {}', service: 'api' }), /"usage\.service" only goes with/],
    [(d) => (d.usage = { intro: 'x', compose: 'services:\n  api:\n    networks: [default, hud]' }), /must join the plane's network/],
  ];
  for (const [edit, message] of refusals) {
    assert.throws(
      () => checkDefinition('demo', change(edit)),
      (err) => err instanceof HudError && err.message.startsWith('catalog/demo.yaml: ') && message.test(err.message),
      String(message),
    );
  }

  // Not problems: a password that lives in a file, a version given as a number, a file with no service section.
  assert.doesNotThrow(() => checkDefinition('demo', change((d) => (d.service.environment.DEMO_TOKEN_FILE = '/run/token'))));
  assert.deepEqual(checkDefinition('demo', change((d) => (d.versions = [3, 2]))).versions, ['3', '2']);
  // A calendar version is a major version, as long as base + version is a port.
  const calendar = checkDefinition('demo', change((d) => { d.versions = ['2026.10', '5']; d.ports = { main: 40000, ui: 41000 }; }));
  assert.deepEqual(calendar.versions, ['2026', '5']);
  assert.doesNotThrow(() => checkDefinition('demo', change((d) => delete d.service)));
});

test('a version cannot be used in a tool that has none, and a tool that keeps project databases needs a login', () => {
  const unversioned = { ...minimal(), image: 'demo:{{version}}' };
  assert.throws(() => checkDefinition('demo', unversioned), /unknown placeholder \{\{version\}\}/);
  assert.throws(() => checkDefinition('demo', { ...minimal(), projects: projectsSection() }), /"projects" needs "password_file"/);
  // With one, the section is taken as it is written.
  const ok = checkDefinition('demo', { ...full(), projects: projectsSection() });
  assert.equal(ok.projects.shell, 'sh');
  assert.deepEqual(ok.projects.env, ['URL']);
  assert.deepEqual(Object.keys(ok.projects.scripts), ['provision', 'inspect', 'list', 'remove', 'empty', 'dump', 'restore']);
});

test('the file name is the name projects and addresses use, so it is kept simple', () => {
  for (const bad of ['My-Tool', 'my_tool', '9lives', 'mail.catcher']) {
    assert.throws(() => checkDefinition(bad, minimal()), /the file name must be lowercase letters and digits/);
  }
  assert.throws(() => checkDefinition('demo', ['not', 'a', 'mapping']), /must be a YAML mapping/);
});

// ---------------------------------------------------------------------------
// The catalog as a whole
// ---------------------------------------------------------------------------

test('a folder of tool files is checked as a whole', () => {
  withCatalog({ 'demo.yaml': 'name: [unclosed' }, (dir) =>
    assert.throws(() => loadCatalog(dir), (err) => err instanceof HudError && err.message.startsWith('catalog/demo.yaml: not valid YAML: ')),
  );
  withCatalog({ 'notes.txt': 'not a tool' }, (dir) => assert.throws(() => loadCatalog(dir), /there are no tool files in/));
  withCatalog({ 'a.yaml': yamlOf(minimal()), 'b.yaml': yamlOf({ ...minimal(), ports: { main: 20001 } }) }, (dir) =>
    assert.throws(() => loadCatalog(dir), /two catalog files are named "Demo"/),
  );
  // 20000 + version 3 collides with a tool that sits on 20003.
  withCatalog(
    { 'a.yaml': yamlOf(full()), 'b.yaml': yamlOf({ ...minimal(), name: 'Other', ports: { main: 20003 } }) },
    (dir) => assert.throws(() => loadCatalog(dir), /port 20003 is used by both a-3 and b \(main\)\. Pick another base port/),
  );
});

test('a tool can keep its data on another: needs names a tool with project databases, in a version it has', () => {
  const db = () => yamlOf({ ...full(), name: 'Store', ports: { main: 30000, ui: 31000 }, projects: projectsSection() });
  const app = (needs) => yamlOf({ ...minimal(), name: 'App', ports: { main: 32000 }, needs });
  const need = (extra = {}) => [{ engine: 'store', version: '3', env: { DATABASE_URL: '{{url}}', DB_USER: '{{tenant}}' }, ...extra }];

  // What one file may say.
  const refusals = [
    [[], /"needs" is a list of one to three/],
    [[{ engine: 'store', env: { X: '{{url}}' }, as: 'x' }], /"needs\[0\]" has an unknown field "as"/],
    [[{ engine: 'Store!', env: { X: '{{url}}' } }], /"needs\[0\]"\.engine is the tool file/],
    [[{ engine: 'store', version: 'latest', env: { X: '{{url}}' } }], /"needs\[0\]"\.version is a version of store/],
    [[{ engine: 'store', env: {} }], /"needs\[0\]"\.env lists the variables/],
    [[{ engine: 'store', env: { 'BAD-NAME': '{{url}}' } }], /not a usable variable name/],
    [[{ engine: 'store', env: { X: '{{password}}' } }], /unknown placeholder \{\{password\}\} in "needs\[0\]"\.env\.X\. Available here: url, host, port, tenant, tenant_password/],
  ];
  for (const [needs, message] of refusals) {
    assert.throws(() => checkDefinition('app', { ...minimal(), needs }), message, String(message));
  }
  assert.throws(() => checkDefinition('app', { ...minimal(), needs: [{ engine: 'app', env: { X: '{{url}}' } }] }), /names the tool itself/);

  // What the whole catalog must agree on.
  withCatalog({ 'app.yaml': app(need()) }, (dir) => assert.throws(() => loadCatalog(dir), /"needs" names store, which is not in the catalog/));
  withCatalog({ 'store.yaml': yamlOf({ ...full(), name: 'Store', ports: { main: 30000, ui: 31000 } }), 'app.yaml': app(need()) }, (dir) =>
    assert.throws(() => loadCatalog(dir), /store, which keeps no database per project/),
  );
  withCatalog({ 'store.yaml': db(), 'app.yaml': app(need({ version: '9' })) }, (dir) =>
    assert.throws(() => loadCatalog(dir), /asks for store version "9"\. It has 3, 2/),
  );
  withCatalog(
    {
      'store.yaml': db(),
      'app.yaml': app(need()),
      'top.yaml': yamlOf({ ...minimal(), name: 'Top', ports: { main: 33000 }, needs: [{ engine: 'app', env: { X: '{{url}}' } }] }),
    },
    (dir) => assert.throws(() => loadCatalog(dir), /names app, which keeps no database per project/),
  );

  // An instance knows its database, and its service reads the variables from a file of its own.
  withCatalog({ 'store.yaml': db(), 'app.yaml': app(need({ version: '3.1' })) }, (dir) => {
    const tool = catalog(real, dir).find((t) => t.kind === 'app');
    assert.deepEqual(tool.needs, [{ kind: 'store', version: '3', id: 'store-3', tenant: 'hud_app', env: { DATABASE_URL: '{{url}}', DB_USER: '{{tenant}}' } }]);
    assert.equal(tool.envFile, 'tools/app/env');
    assert.deepEqual(tool.compose.env_file, [{ path: './tools/app/env', required: false }]);
    assert.equal(catalog(real, dir).find((t) => t.id === 'store-3').compose.env_file, undefined);
  });
  // The one in the catalog.
  const unleash = catalog(real).find((t) => t.kind === 'unleash');
  assert.equal(unleash.needs[0].id, 'postgres-18');
});

test('tools are listed in the order of the taxonomy\'s categories, and by name inside one', () => {
  const tool = (name, category, port) => yamlOf({ ...minimal(), name, category, ports: { main: port } });
  withCatalog(
    {
      'a.yaml': tool('Zebra', 'platform', 20001),
      'b.yaml': tool('Queue', 'messaging', 20002),
      'c.yaml': tool('Yak', 'databases', 20003),
      'd.yaml': tool('Alpaca', 'platform', 20004),
      'e.yaml': tool('Ant', 'databases', 20005),
    },
    (dir) => assert.deepEqual(loadCatalog(dir).map((t) => t.name), ['Ant', 'Yak', 'Queue', 'Alpaca', 'Zebra']),
  );
});

test('the taxonomy is a checked file too, and a folder needs one', () => {
  const good = { categories: { tools: { name: 'Tools', about: 'Things.' } }, models: { object: 'Object' }, speaks: { http: 'HTTP' }, for: { files: 'Files' } };
  assert.deepEqual(checkTaxonomy(good).categories, [{ key: 'tools', name: 'Tools', about: 'Things.' }]);
  assert.deepEqual(checkTaxonomy(good).speaks, [{ key: 'http', name: 'HTTP' }]);
  const refusals = [
    [{ ...good, colours: {} }, /unknown list "colours"\. The lists are: categories, models, speaks, for/],
    [{ ...good, speaks: {} }, /"speaks" must list at least one/],
    [{ ...good, speaks: { 'HTTP API': 'HTTP' } }, /Keys are lowercase letters, digits and hyphens/],
    [{ ...good, for: { files: '' } }, /"for\.files" needs the name the page shows/],
    [{ ...good, categories: { tools: 'Tools' } }, /category "tools" needs a "name" and an "about"/],
  ];
  for (const [raw, message] of refusals) {
    assert.throws(() => checkTaxonomy(raw), (err) => err instanceof HudError && err.message.startsWith('catalog/taxonomy.yaml: ') && message.test(err.message), String(message));
  }
  // A tool file is checked against the taxonomy it is given.
  assert.throws(() => checkDefinition('demo', minimal(), checkTaxonomy(good)), /"category" has "platform", which is not in catalog\/taxonomy\.yaml\. Use one of: tools/);
  const dir = mkdtempSync(join(tmpdir(), 'hud-catalog-'));
  try {
    writeFileSync(join(dir, 'demo.yaml'), yamlOf(minimal()));
    assert.throws(() => loadCatalog(dir), /catalog\/taxonomy\.yaml: not readable/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a version can pin the exact image, and is still named after its major version', () => {
  const pinned = { ...minimal(), versions: ['9.5.7', '8'], image: 'demo:{{tag}}', service: { command: ['demo', '--is', '{{version}}', '--exactly', '{{tag}}'] } };
  withCatalog({ 'demo.yaml': yamlOf(pinned) }, (dir) => {
    const [nine, eight] = catalog(real, dir);
    assert.deepEqual([nine.id, nine.version, nine.tag, nine.image, nine.port], ['demo-9', '9', '9.5.7', 'demo:9.5.7', 20009]);
    assert.deepEqual([eight.id, eight.version, eight.tag, eight.image, eight.port], ['demo-8', '8', '8', 'demo:8', 20008]);
    assert.deepEqual(nine.compose.command, ['demo', '--is', '9', '--exactly', '9.5.7']);
  });
  assert.throws(() => checkDefinition('demo', { ...minimal(), image: 'demo:{{tag}}' }), /unknown placeholder \{\{tag\}\}/);
});

// ---------------------------------------------------------------------------
// From a file to what runs and what the HUD shows
// ---------------------------------------------------------------------------

test('a tool with versions is one instance per version, each on its own ports; without, one instance', () => {
  withCatalog({ 'demo.yaml': yamlOf(full()), 'plain.yaml': yamlOf({ ...minimal(), name: 'Plain', ports: { main: 30000 } }) }, (dir) => {
    const [three, two, plain] = catalog(lab, dir);
    assert.deepEqual(
      { id: three.id, kind: three.kind, title: three.title, name: three.name, version: three.version },
      { id: 'demo-3', kind: 'demo', title: 'Demo', name: 'Demo 3', version: '3' },
    );
    assert.equal(three.image, 'demo:3');
    assert.equal(three.container, 'hudlab-demo-3');
    assert.equal(three.host, 'demo-3.hudlab.localhost');
    // base + version + the plane's offset
    assert.deepEqual(three.ports, [{ name: 'main', port: 20903 }, { name: 'ui', port: 21903 }]);
    assert.deepEqual(two.ports, [{ name: 'main', port: 20902 }, { name: 'ui', port: 21902 }]);
    assert.equal(three.port, 20903, 'the first port is the main one');
    assert.deepEqual(three.volumes, ['demo-3-data']);
    assert.equal(three.passwordFile, '/var/lib/demo/password');

    assert.deepEqual(
      { id: plain.id, title: plain.title, name: plain.name, version: plain.version, port: plain.port },
      { id: 'plain', title: 'Plain', name: 'Plain', version: null, port: 30900 },
    );
    // Where it sits in the taxonomy, and where it came from, go with every instance.
    assert.deepEqual(
      [three.category, three.model, three.speaks, three.for, three.logo, three.source],
      ['platform', null, ['http'], ['inspecting'], false, 'built-in'],
    );
    assert.deepEqual(plain.volumes, []);
    assert.equal(plain.usage, null);
  });
});

test('addresses and the example are filled in per instance, and a password stays masked', () => {
  withCatalog({ 'demo.yaml': yamlOf(full()) }, (dir) => {
    const [three] = catalog(real, dir);
    assert.deepEqual(three.connect, [
      { label: 'Console', value: 'http://demo-3.hud.localhost:21003', link: true },
      { label: 'URL', value: 'demo://admin:********@demo-3.hud.localhost:20003', secret: true },
    ]);
    assert.equal(three.usage.intro, 'Set the address.');
    assert.deepEqual(parse(three.usage.compose), {
      services: { api: { environment: { DEMO_URL: 'demo://demo-3.hud.localhost:20003' }, networks: ['default', 'hud'] } },
      networks: { hud: { external: true } },
    });
  });
});

test('an example made from variables names its service, and keeps text that looks like a number as text', () => {
  const definition = {
    ...minimal(),
    usage: { intro: 'Point at it.', service: 'worker', environment: { DEMO_PORT: '{{port}}', DEMO_ON: 'true', DEMO_URL: '${DEMO_URL}' } },
  };
  withCatalog({ 'demo.yaml': yamlOf(definition) }, (dir) => {
    const { compose } = catalog(real, dir)[0].usage;
    assert.ok(compose.includes('      DEMO_PORT: "20000"'), compose);
    assert.ok(compose.includes('      DEMO_URL: ${DEMO_URL}'), compose);
    assert.deepEqual(parse(compose).services.worker.environment, { DEMO_PORT: '20000', DEMO_ON: 'true', DEMO_URL: '${DEMO_URL}' });
  });
});

test('a whole example is shown as written, with its placeholders filled in', () => {
  const compose = 'services:\n  api:\n    networks: [default, {{plane}}]   # {{id}} on {{host}}\nnetworks:\n  {{plane}}:\n    external: true\n';
  withCatalog({ 'demo.yaml': yamlOf({ ...minimal(), usage: { intro: 'As written.', compose } }) }, (dir) => {
    assert.equal(
      catalog(lab, dir)[0].usage.compose,
      'services:\n  api:\n    networks: [default, hudlab]   # demo on demo.hudlab.localhost\nnetworks:\n  hudlab:\n    external: true',
    );
  });
});

test('hud writes the parts of a service that keep the plane consistent, and the file writes the rest', () => {
  withCatalog({ 'demo.yaml': yamlOf(full()), 'plain.yaml': yamlOf({ ...minimal(), name: 'Plain', ports: { main: 30000 } }) }, (dir) => {
    const plane = parse(renderCompose(real, dir));
    assert.equal(plane.name, 'hud');
    assert.deepEqual(plane.networks, { hud: { name: 'hud', external: true } });
    assert.deepEqual(Object.keys(plane.services), ['demo-3', 'demo-2', 'plain']);
    assert.deepEqual(plane.volumes, { 'demo-3-data': {}, 'demo-2-data': {} });

    assert.deepEqual(plane.services['demo-3'], {
      image: 'demo:3',
      container_name: 'hud-demo-3',
      restart: 'unless-stopped',
      environment: { DEMO_PASSWORD_FILE: '/var/lib/demo/password' },
      command: ['demo', '--port', '20003', '--name', 'hud-demo-3'],
      ports: [
        { host_ip: '127.0.0.1', published: '20003', target: 20003 },
        { host_ip: '127.0.0.1', published: '21003', target: 21003 },
      ],
      volumes: ['demo-3-data:/var/lib/demo'],
      networks: { hud: { aliases: ['demo-3.hud.localhost'] } },
      // The file gives the check and may change the timing; the rest is hud's.
      healthcheck: {
        interval: '60s',
        timeout: '15s',
        retries: 3,
        start_period: '10s',
        start_interval: '2s',
        test: ['CMD', 'demo', 'ping'],
      },
    });
    // No volumes and no check in the file: none in the service.
    assert.deepEqual(plane.services.plain, {
      image: 'demo:1',
      container_name: 'hud-plain',
      restart: 'unless-stopped',
      ports: [{ host_ip: '127.0.0.1', published: '30000', target: 30000 }],
      networks: { hud: { aliases: ['plain.hud.localhost'] } },
    });
  });
});

// ---------------------------------------------------------------------------
// Versions, as projects ask for them
// ---------------------------------------------------------------------------

test('a version is found however it is written', () => {
  assert.deepEqual(versionsOf('mongo'), ['8', '7', '6'], 'newest first, as the selector lists them');
  assert.deepEqual(versionsOf('mail'), []);
  assert.equal(resolveVersion('mongo', '7'), '7');
  assert.equal(resolveVersion('mongo', '7.0'), '7');
  assert.equal(resolveVersion('mongo', '8.2.5'), '8');
  assert.equal(resolveVersion('mongo', 6), '6');
  assert.equal(findVersion(real, 'mongo', '7.0').id, 'mongo-7');
  assert.equal(findVersion(lab, 'mongo', 8).port, 28008);
});

test('a version the catalog does not have is refused, naming the ones it has', () => {
  for (const bad of ['5', '4-xenial', 'latest', '', undefined, '07x']) {
    assert.throws(
      () => resolveVersion('mongo', bad),
      (err) => err instanceof HudError && /^mongo version ".*" is not supported; use one of 6, 7, 8$/.test(err.message),
      String(bad),
    );
  }
  assert.throws(() => findVersion(real, 'mongo', '5'), HudError);
});

// ---------------------------------------------------------------------------
// The format and its description
// ---------------------------------------------------------------------------

test('catalog/README.md describes every field and placeholder, and nothing that does not exist', () => {
  const readme = readFileSync(join(CATALOG_DIR, 'README.md'), 'utf8');
  const column = (heading) => {
    const start = readme.indexOf(`\n## ${heading}\n`);
    assert.ok(start >= 0, `catalog/README.md has a "${heading}" section`);
    const end = readme.indexOf('\n## ', start + 1);
    const section = readme.slice(start, end < 0 ? undefined : end);
    return [...section.matchAll(/^\| `([^`]+)` \|/gm)].map((match) => match[1]);
  };
  assert.deepEqual(column('Fields'), FIELDS, 'in the order the fields are written in a file');
  // What a tool file may set on its service is listed word for word.
  for (const key of SERVICE_KEYS) assert.ok(readme.includes(`\`${key}\``), `catalog/README.md names "${key}"`);
  assert.deepEqual(column('Placeholders').sort(), [...PLACEHOLDERS.map((name) => `{{${name}}}`), '{{ports.<name>}}'].sort());
});

test('a projects section can be namespaces without logins or saved copies, with variables of their own', () => {
  const base = () => {
    const p = projectsSection();
    for (const name of ['empty', 'dump', 'restore']) delete p.scripts[name];
    delete p.archive;
    delete p.url;
    return { ...p, called: 'namespace', login: false, env: { ADDRESS: '{{host}}:{{port}}', NAMESPACE: '{{tenant}}' } };
  };
  const ok = checkDefinition('demo', { ...full(), projects: base() }).projects;
  assert.equal(ok.called, 'namespace');
  assert.equal(ok.login, false);
  assert.equal(ok.archive, null);
  assert.deepEqual(Object.keys(ok.scripts), ['provision', 'inspect', 'list', 'remove']);
  withCatalog({ 'demo.yaml': yamlOf({ ...full(), projects: base() }) }, (dir) => {
    const [three] = catalog(real, dir);
    assert.deepEqual(three.projects.env, { ADDRESS: 'demo-3.hud.localhost:20003', NAMESPACE: '{{tenant}}' }, 'known now, but the project');
  });
  const refusals = [
    [(p) => (p.called = 'Namespaces!'), /"projects\.called" is what one is called/],
    [(p) => (p.login = 'no'), /"projects\.login" is true/],
    [(p) => (p.scripts.dump = 'x'), /"projects\.scripts\.dump" is only for saved copies/],
    [(p) => (p.env = { NAMESPACE: '{{tenant_password}}' }), /uses \{\{tenant_password\}\}, but there is no login/],
    [(p) => (p.env = { NAMESPACE: '{{password}}' }), /cannot use \{\{password\}\}/],
    [(p) => (p.env = ['URL']), /"projects\.url" is the project's connection string, which every variable in env gets/],
    [(p) => (p.url = 'demo://{{host}}'), /"projects\.url" must use \{\{tenant\}\}: the project's own namespace/],
    [(p) => (p.env = { bad: 'x' }), /endings of variable names are capitals/],
  ];
  for (const [edit, message] of refusals) {
    const p = base(); edit(p);
    assert.throws(() => checkDefinition('demo', { ...full(), projects: p }), message, String(message));
  }
});

test('a projects section can say how to adopt a database from a container a project ran itself', () => {
  const adopt = () => ({ images: ['demo'], list: 'echo list', dump: 'echo dump', count: 'echo count' });
  const withAdopt = (a) => ({ ...full(), projects: { ...projectsSection(), adopt: a } });
  const ok = checkDefinition('demo', withAdopt(adopt())).projects.adopt;
  assert.deepEqual(ok, { images: ['demo'], shell: 'sh', prelude: null, list: 'echo list', dump: 'echo dump', count: 'echo count' });
  const refusals = [
    ['nope', /"projects\.adopt" must be a mapping/],
    [{ ...adopt(), from: 'x' }, /"projects\.adopt" has an unknown field "from"/],
    [{ ...adopt(), images: [] }, /"projects\.adopt\.images" lists the image repositories/],
    [{ ...adopt(), images: ['demo:1'] }, /without a tag/],
    [{ ...adopt(), shell: 'zsh' }, /"projects\.adopt\.shell" is bash or sh/],
    [(() => { const a = adopt(); delete a.count; return a; })(), /"projects\.adopt\.count" is missing/],
  ];
  for (const [a, message] of refusals) assert.throws(() => checkDefinition('demo', withAdopt(a)), message, String(message));

  // Which images a tool can read from: the repository, whatever the tag or registry prefix.
  assert.equal(imageRepository('mongo:7'), 'mongo');
  assert.equal(imageRepository('docker.io/library/mongo:8.2'), 'mongo');
  assert.equal(imageRepository('ghcr.io/acme/postgres:16'), 'ghcr.io/acme/postgres');
  assert.equal(imageRepository('localhost:5000/mongo'), 'localhost:5000/mongo');
  const mongo = catalog(real).find((t) => t.id === 'mongo-8');
  assert.equal(canAdoptFrom(mongo, 'mongo:latest'), true);
  assert.equal(canAdoptFrom(mongo, 'mongo:7@sha256:abc'), true);
  assert.equal(canAdoptFrom(mongo, 'bitnami/mongodb:7'), false);
  assert.equal(canAdoptFrom(catalog(real).find((t) => t.id === 'postgres-16'), 'postgres:16-alpine'), true);
  assert.equal(canAdoptFrom(catalog(real).find((t) => t.id === 'redis-8'), 'redis:8'), false);
});

test('a tool with a projects section gives each project its own database, with the url filled in but for the project', () => {
  withCatalog({ 'demo.yaml': yamlOf({ ...full(), projects: projectsSection() }) }, (dir) => {
    const [three] = catalog(real, dir);
    assert.equal(three.databases, true);
    assert.equal(three.projects.url, 'demo://{{tenant}}:{{tenant_password}}@demo-3.hud.localhost:20003/{{tenant}}');
    assert.deepEqual(three.projects.reserved, []);
  });
  for (const kind of ['mongo', 'postgres']) {
    const tool = catalog(real).find((t) => t.kind === kind);
    assert.ok(tool.projects, `${kind} keeps a database per project`);
    assert.match(tool.projects.url, /\{\{tenant\}\}.*\{\{tenant_password\}\}|\{\{tenant_password\}\}.*\{\{tenant\}\}/);
  }
});
