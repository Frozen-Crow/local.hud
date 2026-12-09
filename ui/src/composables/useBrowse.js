import { computed, reactive, ref } from 'vue';
import { FACETS, GROUPINGS, activeFilters, facetCounts, findCards, groupCards } from '../lib/browse.js';
import { useHud } from './useHud.js';

/**
 * What the person is looking for among the tools: the search, the filters and
 * the grouping. One state for the whole page, so the toolbar, the cards and
 * the list all act on the same thing.
 */
const KEY = 'hud.groupBy';

function remembered() {
  try {
    const value = localStorage.getItem(KEY);
    return GROUPINGS.some((grouping) => grouping.key === value) ? value : 'category';
  } catch {
    return 'category';
  }
}

const query = ref('');
const filters = reactive(Object.fromEntries(FACETS.map((facet) => [facet.key, []])));
const groupBy = ref(remembered());

export function useBrowse() {
  const { cards, taxonomy } = useHud();

  const criteria = () => ({ query: query.value, filters });
  const found = computed(() => findCards(cards.value, criteria(), taxonomy.value));

  return {
    query,
    filters,
    groupBy,
    /** How many tools there are, and how many are left. */
    total: computed(() => cards.value.length),
    found,
    groups: computed(() => groupCards(found.value, groupBy.value, taxonomy.value)),
    active: computed(() => activeFilters(filters, taxonomy.value)),
    narrowed: computed(() => query.value.trim() !== '' || FACETS.some((facet) => filters[facet.key].length > 0)),

    /** key -> how many tools picking that value would show */
    counts: (facet) => facetCounts(cards.value, facet, criteria(), taxonomy.value),
    has: (facet, value) => filters[facet].includes(value),
    toggle(facet, value) {
      filters[facet] = filters[facet].includes(value)
        ? filters[facet].filter((chosen) => chosen !== value)
        : [...filters[facet], value];
    },
    /** Choose exactly these values for a facet, or none. */
    only(facet, values) {
      filters[facet] = values;
    },
    clear() {
      query.value = '';
      for (const facet of FACETS) filters[facet.key] = [];
    },
    setGroupBy(value) {
      groupBy.value = value;
      try {
        localStorage.setItem(KEY, value);
      } catch {
        // A private window, or storage switched off.
      }
    },
  };
}
