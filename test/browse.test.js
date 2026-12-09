import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeFilters, facetCounts, findCards, groupCards, matchesQuery, searchText, statesOf, valuesOf } from '../ui/src/lib/browse.js';
import { headingId, renderDoc, resolveLink, resolvePath } from '../ui/src/lib/markdown.js';
import { docsHash, parseRoute, toolHash } from '../ui/src/lib/route.js';

/**
 * Finding a tool among many, and reading the documentation: the rules the
 * page runs on (ui/SPEC.md, "Finding a tool" and "Documentation").
 */

const taxonomy = {
  categories: [
    { key: 'databases', name: 'Databases', about: 'Records.' },
    { key: 'caches', name: 'Caches', about: 'Fast.' },
    { key: 'platform', name: 'Platform services', about: 'Leaned on.' },
  ],
  models: [{ key: 'relational', name: 'Relational' }, { key: 'key-value', name: 'Key-value' }],
  speaks: [{ key: 'sql', name: 'SQL' }, { key: 'postgres', name: 'PostgreSQL protocol' }, { key: 'mysql', name: 'MySQL protocol' }, { key: 'redis', name: 'Redis protocol' }, { key: 'smtp', name: 'SMTP' }],
  for: [{ key: 'transactions', name: 'Transactions' }, { key: 'caching', name: 'Caching' }, { key: 'queues', name: 'Job queues' }, { key: 'email', name: 'Email' }],
};

const card = (kind, title, facets, versions) => ({
  kind,
  title,
  summary: `${title} for the tests.`,
  model: null,
  ...facets,
  versions: versions.map(([version, state]) => ({ id: version ? `${kind}-${version}` : kind, version, name: `${title} ${version ?? ''}`.trim(), image: `${kind}:${version ?? 'latest'}`, state })),
});

const cards = [
  card('postgres', 'PostgreSQL', { category: 'databases', model: 'relational', speaks: ['postgres', 'sql'], for: ['transactions'] }, [['18', 'absent'], ['16', 'running']]),
  card('mysql', 'MySQL', { category: 'databases', model: 'relational', speaks: ['mysql', 'sql'], for: ['transactions'] }, [['9', 'stopped'], ['8', 'absent']]),
  card('redis', 'Redis', { category: 'caches', model: 'key-value', speaks: ['redis'], for: ['caching', 'queues'] }, [['8', 'running'], ['7', 'stopped']]),
  card('valkey', 'Valkey', { category: 'caches', model: 'key-value', speaks: ['redis'], for: ['caching', 'queues'] }, [['9', 'absent']]),
  card('mail', 'Mail catcher', { category: 'platform', speaks: ['smtp'], for: ['email'] }, [[null, 'unknown']]),
];
const titles = (found) => found.map((item) => item.title);
const none = { category: [], model: [], speaks: [], for: [], state: [] };

test('a tool is in every state one of its versions is in, and not provisioned only when none is there', () => {
  assert.deepEqual(statesOf(cards[0]), ['running']);
  assert.deepEqual(statesOf(cards[1]), ['stopped']);
  assert.deepEqual(statesOf(cards[2]), ['running', 'stopped']);
  assert.deepEqual(statesOf(cards[3]), ['absent']);
  assert.deepEqual(statesOf(cards[4]), ['absent'], 'with Docker down nothing is known to be there');
  assert.deepEqual(valuesOf(cards[0], 'speaks'), ['postgres', 'sql']);
  assert.deepEqual(valuesOf(cards[4], 'model'), [], 'a tool that holds no data has no model');
});

test('a search finds a tool by its name, what it speaks, what it is for, its image and its versions', () => {
  const find = (query) => titles(findCards(cards, { query, filters: none }, taxonomy));
  assert.deepEqual(find('redis'), ['Redis', 'Valkey'], 'Valkey speaks the Redis protocol');
  assert.deepEqual(find('SQL'), ['PostgreSQL', 'MySQL']);
  assert.deepEqual(find('job queues'), ['Redis', 'Valkey']);
  assert.deepEqual(find('postgres 16'), ['PostgreSQL'], 'every word has to be found');
  assert.deepEqual(find('postgres 15'), []);
  assert.deepEqual(find('caches'), ['Redis', 'Valkey'], 'by the name of its category');
  assert.deepEqual(find('mail'), ['Mail catcher']);
  assert.deepEqual(find('   '), titles(cards));
  assert.ok(searchText(cards[0], taxonomy).includes('postgres:16'));
  assert.equal(matchesQuery(cards[0], 'relational', null), true, 'the keys are searched even before the names are known');
});

test('filters: any chosen value within one kind, and every kind at once', () => {
  const find = (filters) => titles(findCards(cards, { filters: { ...none, ...filters } }, taxonomy));
  assert.deepEqual(find({ category: ['databases', 'platform'] }), ['PostgreSQL', 'MySQL', 'Mail catcher']);
  assert.deepEqual(find({ speaks: ['sql'], state: ['running'] }), ['PostgreSQL']);
  assert.deepEqual(find({ model: ['key-value'], state: ['stopped'] }), ['Redis']);
  assert.deepEqual(find({ state: ['running', 'stopped'] }), ['PostgreSQL', 'MySQL', 'Redis'], 'what is in use');
  assert.deepEqual(find({ for: ['email'], category: ['databases'] }), []);
  assert.deepEqual(titles(findCards(cards, { query: 'redis', filters: { ...none, state: ['absent'] } }, taxonomy)), ['Valkey']);
});

test('a count says how many tools a click on that value leads to', () => {
  const counts = (facet, criteria) => Object.fromEntries(facetCounts(cards, facet, { filters: none, ...criteria }, taxonomy));
  assert.deepEqual(counts('category', {}), { databases: 2, caches: 2, platform: 1 });
  assert.deepEqual(counts('state', {}), { running: 2, stopped: 2, absent: 2 });
  // The other filters and the search narrow a count. Its own choices do not,
  // or picking one category would make every other one read 0.
  assert.deepEqual(counts('category', { filters: { ...none, category: ['caches'] } }), { databases: 2, caches: 2, platform: 1 });
  assert.deepEqual(counts('category', { filters: { ...none, state: ['running'] } }), { databases: 1, caches: 1, platform: 0 });
  assert.deepEqual(counts('speaks', { query: 'cach' }), { sql: 0, postgres: 0, mysql: 0, redis: 2, smtp: 0 });
});

test('cards go under headings in the taxonomy\'s order, under each value they have, and under Other when they have none', () => {
  const shape = (by, list = cards) => groupCards(list, by, taxonomy).map((group) => [group.name, titles(group.cards)]);
  assert.deepEqual(shape('category'), [
    ['Databases', ['PostgreSQL', 'MySQL']],
    ['Caches', ['Redis', 'Valkey']],
    ['Platform services', ['Mail catcher']],
  ]);
  assert.deepEqual(shape('model'), [
    ['Relational', ['PostgreSQL', 'MySQL']],
    ['Key-value', ['Redis', 'Valkey']],
    ['Other', ['Mail catcher']],
  ]);
  assert.deepEqual(shape('speaks').slice(0, 2), [
    ['SQL', ['PostgreSQL', 'MySQL']],
    ['PostgreSQL protocol', ['PostgreSQL']],
  ]);
  assert.deepEqual(shape('state'), [
    ['Running', ['PostgreSQL', 'Redis']],
    ['Stopped', ['MySQL', 'Redis']],
    ['Not provisioned', ['Valkey', 'Mail catcher']],
  ]);
  assert.deepEqual(shape('none'), [['All tools', titles(cards)]]);
  assert.deepEqual(shape('category', [cards[4]]), [['Platform services', ['Mail catcher']]], 'a heading with nothing under it is not shown');
  assert.equal(groupCards(cards, 'category', taxonomy)[0].about, 'Records.');
});

test('what is switched on can be listed, to show it and to take it away', () => {
  assert.deepEqual(activeFilters({ ...none, speaks: ['redis'], state: ['running'] }, taxonomy), [
    { facet: 'speaks', facetName: 'Speaks', value: 'redis', name: 'Redis protocol' },
    { facet: 'state', facetName: 'State', value: 'running', name: 'Running' },
  ]);
});

// ---------------------------------------------------------------------------
// The address, and the documentation
// ---------------------------------------------------------------------------

test('the part of the address after the # says where the page is', () => {
  assert.deepEqual(parseRoute(''), { view: 'tools', tool: null, tab: 'connect' });
  assert.deepEqual(parseRoute('#mongo-7/logs'), { view: 'tools', tool: 'mongo-7', tab: 'logs' });
  assert.deepEqual(parseRoute('#docs'), { view: 'docs', slug: 'overview', anchor: null });
  assert.deepEqual(parseRoute('#docs/add-a-tool/ports'), { view: 'docs', slug: 'add-a-tool', anchor: 'ports' });
  assert.equal(docsHash('the-page', 'buttons'), '#docs/the-page/buttons');
  assert.equal(toolHash('mongo-7', 'logs'), '#mongo-7/logs');
  assert.equal(toolHash(null), '');
});

const pages = [
  { slug: 'overview', file: 'README.md' },
  { slug: 'add-a-tool', file: 'catalog/README.md' },
  { slug: 'the-page', file: 'ui/SPEC.md' },
];
const repo = { url: 'https://github.com/acme/hud', branch: 'main' };

test('a link in the documentation opens a page of the HUD when it can, and GitHub when it cannot', () => {
  const from = (file) => pages.find((page) => page.file === file);
  const link = (href, file = 'catalog/README.md') => resolveLink(href, from(file), pages, repo);
  assert.deepEqual(link('../ui/SPEC.md#buttons'), { href: '#docs/the-page/buttons', outside: false });
  assert.deepEqual(link('../README.md'), { href: '#docs/overview', outside: false });
  assert.deepEqual(link('#fields'), { href: '#docs/add-a-tool/fields', outside: false });
  assert.deepEqual(link('redis.yaml'), { href: 'https://github.com/acme/hud/blob/main/catalog/redis.yaml', outside: true });
  assert.deepEqual(link('catalog', 'README.md'), { href: 'https://github.com/acme/hud/tree/main/catalog', outside: true });
  assert.deepEqual(link('https://simpleicons.org'), { href: 'https://simpleicons.org', outside: true });
  assert.deepEqual(resolveLink('redis.yaml', from('catalog/README.md'), pages, null), { href: '#', outside: false }, 'a copy that does not say where it came from');
  assert.equal(resolvePath('ui/SPEC.md', '../catalog/README.md'), 'catalog/README.md');
});

test('headings get the ids GitHub gives them, so the same anchors work in both places', () => {
  assert.equal(headingId('Where a tool file shows up'), 'where-a-tool-file-shows-up');
  assert.equal(headingId("A MongoDB database per project"), 'a-mongodb-database-per-project');
  assert.equal(headingId('Why `env_file`'), 'why-env_file');
  const { html, headings } = renderDoc('# Title\n\nSee [fields](#fields) and [the spec](../ui/SPEC.md).\n\n## Fields\n\n| a |\n| - |\n| b |\n', pages[1], pages, repo);
  assert.deepEqual(headings, [{ id: 'title', text: 'Title', depth: 1 }, { id: 'fields', text: 'Fields', depth: 2 }]);
  assert.ok(html.includes('<h2 id="fields">Fields</h2>'));
  assert.ok(html.includes('<a href="#docs/add-a-tool/fields">fields</a>'));
  assert.ok(html.includes('<a href="#docs/the-page">the spec</a>'));
  assert.ok(html.includes('<table>'), 'tables are rendered');
});
