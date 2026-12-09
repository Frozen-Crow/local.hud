import { isUp } from './states.js';

/**
 * Finding a tool among many: search, filters and groups (ui/SPEC.md, "Finding
 * a tool"). Everything here works on cards, one per tool, and on the taxonomy
 * the catalog defines. No Vue, so the rules can be tested as they are.
 */

/** What the state filter offers. A tool with several versions can be in more than one. */
export const STATES = [
  { key: 'running', name: 'Running' },
  { key: 'stopped', name: 'Stopped' },
  { key: 'absent', name: 'Not provisioned' },
];

/**
 * The ways to slice the catalog. `list` names the taxonomy list a facet picks
 * from; the state is worked out from what is running.
 */
export const FACETS = [
  { key: 'category', name: 'Category', list: 'categories' },
  { key: 'model', name: 'Data model', list: 'models' },
  { key: 'speaks', name: 'Speaks', list: 'speaks' },
  { key: 'for', name: 'Good for', list: 'for' },
  { key: 'state', name: 'State', list: null },
];

/** The ways to put cards under headings. */
export const GROUPINGS = [
  { key: 'category', name: 'Category' },
  { key: 'model', name: 'Data model' },
  { key: 'speaks', name: 'What it speaks' },
  { key: 'for', name: 'What it is good for' },
  { key: 'state', name: 'State' },
  { key: 'none', name: 'No groups' },
];

/** The states a tool is in, taking all of its versions together. */
export function statesOf(card) {
  const found = [];
  if (card.versions.some((version) => isUp(version.state))) found.push('running');
  if (card.versions.some((version) => version.state === 'stopped')) found.push('stopped');
  if (found.length === 0) found.push('absent');
  return found;
}

/** The values a tool has for a facet, as keys. */
export function valuesOf(card, facet) {
  if (facet === 'state') return statesOf(card);
  const value = card[facet];
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/** The entries of a facet: [{ key, name, about? }], in the order they are shown. */
export function entriesOf(facet, taxonomy) {
  const { list } = FACETS.find((found) => found.key === facet);
  return list ? (taxonomy?.[list] ?? []) : STATES;
}

const nameOf = (facet, key, taxonomy) => entriesOf(facet, taxonomy).find((entry) => entry.key === key)?.name ?? key;

/** Everything about a tool that a search can find it by, in lower case. */
export function searchText(card, taxonomy) {
  const words = [card.title, card.kind, card.summary];
  for (const version of card.versions) words.push(version.image, version.version ?? '', version.name);
  for (const { key } of FACETS) {
    if (key === 'state') continue;
    for (const value of valuesOf(card, key)) words.push(value, nameOf(key, value, taxonomy));
  }
  return words.join(' ').toLowerCase();
}

/** Every word of the query has to be found. */
export function matchesQuery(card, query, taxonomy) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = searchText(card, taxonomy);
  return words.every((word) => text.includes(word));
}

/**
 * Within a facet any chosen value will do; across facets all have to hold.
 * `skip` leaves one facet out, which is how its own counts are made.
 */
export function matchesFilters(card, filters, skip = null) {
  return FACETS.every(({ key }) => {
    const chosen = filters[key] ?? [];
    if (key === skip || chosen.length === 0) return true;
    return valuesOf(card, key).some((value) => chosen.includes(value));
  });
}

/** The cards that a search and a set of filters leave. */
export function findCards(cards, { query = '', filters = {} } = {}, taxonomy = null) {
  return cards.filter((card) => matchesQuery(card, query, taxonomy) && matchesFilters(card, filters));
}

/**
 * For every value of a facet, how many tools choosing it would show: counted
 * with the search and the other facets applied, and this facet's own choices
 * left out, so a count says what a click on it leads to.
 */
export function facetCounts(cards, facet, { query = '', filters = {} } = {}, taxonomy = null) {
  const counts = new Map(entriesOf(facet, taxonomy).map((entry) => [entry.key, 0]));
  for (const card of cards) {
    if (!matchesQuery(card, query, taxonomy) || !matchesFilters(card, filters, facet)) continue;
    for (const value of valuesOf(card, facet)) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

/**
 * Cards under headings. A tool with several values for what it is grouped by
 * is listed under each of them; one with none goes last, under "Other".
 *
 * @returns {{ key: string, name: string, about: string, cards: object[] }[]}
 */
export function groupCards(cards, by, taxonomy) {
  if (by === 'none') return [{ key: 'all', name: 'All tools', about: '', cards }];
  const groups = entriesOf(by, taxonomy).map((entry) => ({ key: entry.key, name: entry.name, about: entry.about ?? '', cards: [] }));
  const other = { key: 'other', name: 'Other', about: '', cards: [] };
  for (const card of cards) {
    const values = valuesOf(card, by);
    const homes = groups.filter((group) => values.includes(group.key));
    for (const group of homes.length ? homes : [other]) group.cards.push(card);
  }
  return [...groups, other].filter((group) => group.cards.length > 0);
}

/** What is switched on, as a flat list for showing and for taking away one by one. */
export function activeFilters(filters, taxonomy) {
  return FACETS.flatMap(({ key, name }) =>
    (filters[key] ?? []).map((value) => ({ facet: key, facetName: name, value, name: nameOf(key, value, taxonomy) })),
  );
}
