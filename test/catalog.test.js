import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import {
  CATALOG_DIR,
  FIELDS,
  PLACEHOLDERS,
  catalog,
  checkDefinition,
  findVersion,
  loadCatalog,
  renderCompose,
  resolveVersion,
  versionsOf,
} from '../src/core/catalog.js';
import { checkConfig } from '../src/core/plane.js';
import { HudError } from '../src/utils/errors.js';

const real = checkConfig({});
const lab = checkConfig({ plane: 'hudlab', portOffset: 900 });

/** The smallest file that is a tool. */
const minimal = () => ({
  name: 'Demo',
  group: 'Services',
  summary: 'A tool that exists for the tests.',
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

/** A folder of tool files, for the rules that are about more than one file. */
function withCatalog(files, run) {
  const dir = mkdtempSync(join(tmpdir(), 'hud-catalog-'));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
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
  const files = readdirSync(CATALOG_DIR).filter((name) => name.endsWith('.yaml'));
  assert.equal(loadCatalog().length, files.length);
  assert.deepEqual(
    loadCatalog().map((tool) => tool.kind),
    ['mongo', 'postgres', 'redis', 'mail', 'temporal'],
    'databases first, then by name',
  );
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
    [(d) => (d.colour = 'teal'), /unknown field "colour"\. The fields are: name, group/],
    [(d) => delete d.name, /"name" is required/],
    [(d) => (d.name = 'x'.repeat(41)), /"name" is required.*at most 40/],
    [(d) => delete d.group, /"group" is required/],
    [(d) => (d.summary = 'x'.repeat(101)), /"summary" is required.*at most 100/],

    [(d) => (d.versions = '3'), /"versions" must be a list/],
    [(d) => (d.versions = []), /"versions" must be a list/],
    [(d) => (d.versions = ['3.1']), /major versions: whole numbers/],
    [(d) => (d.versions = ['latest']), /major versions: whole numbers/],
    [(d) => (d.versions = ['3', 3]), /lists a version twice/],
    [(d) => (d.image = 'demo'), /"image" is required and must carry a tag/],
    [(d) => (d.image = 'demo:3'), /"image" must contain \{\{version\}\}/],

    [(d) => delete d.ports, /"ports" is required/],
    [(d) => (d.ports = {}), /"ports" is required/],
    [(d) => (d.ports = { 'my-port': 20000 }), /port name "my-port" must be lowercase letters and digits/],
    [(d) => (d.ports = { main: 80 }), /port "main" must be a whole number from 1025 to 60000/],
    [(d) => (d.ports = { main: '20000' }), /port "main" must be a whole number/],
    [(d) => (d.volumes = ['/data']), /"volumes" must be "name: \/path\/in\/container"/],
    [(d) => (d.volumes = { data: 'data' }), /volume "data" must be mounted at an absolute path/],
    [(d) => (d.password_file = 'password'), /"password_file" must be an absolute path/],
    [(d) => (d.projects = 'postgres'), /"projects" can only be one of: mongo/],

    [(d) => (d.service = ['demo']), /"service" must be a mapping/],
    [(d) => (d.service.image = 'other:1'), /remove "image" from "service"/],
    [(d) => (d.service.ports = ['80:80']), /remove "ports" from "service"/],
    [(d) => (d.service.container_name = 'mine'), /remove "container_name" from "service"/],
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
  assert.doesNotThrow(() => checkDefinition('demo', change((d) => delete d.service)));
});

test('a version cannot be used in a tool that has none, and a tool that keeps project databases needs a login', () => {
  const unversioned = { ...minimal(), image: 'demo:{{version}}' };
  assert.throws(() => checkDefinition('demo', unversioned), /unknown placeholder \{\{version\}\}/);
  assert.throws(() => checkDefinition('demo', { ...minimal(), projects: 'mongo' }), /"projects" needs "password_file"/);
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

test('tools are listed under their headings: Databases, Services, then any other heading, each by name', () => {
  const tool = (name, group, port) => yamlOf({ ...minimal(), name, group, ports: { main: port } });
  withCatalog(
    {
      'a.yaml': tool('Zebra', 'Services', 20001),
      'b.yaml': tool('Queue', 'Messaging', 20002),
      'c.yaml': tool('Yak', 'Databases', 20003),
      'd.yaml': tool('Alpaca', 'Services', 20004),
      'e.yaml': tool('Ant', 'Databases', 20005),
    },
    (dir) => assert.deepEqual(loadCatalog(dir).map((t) => t.name), ['Ant', 'Yak', 'Alpaca', 'Zebra', 'Queue']),
  );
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
  assert.deepEqual(column('Placeholders').sort(), [...PLACEHOLDERS.map((name) => `{{${name}}}`), '{{ports.<name>}}'].sort());
});
