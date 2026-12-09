import { ref, shallowRef } from 'vue';
import { api } from '../lib/api.js';

/** The documentation pages this copy of hud ships with. Read once, then kept. */
const pages = ref([]);
const loaded = new Map();
let listing = null;

export function useDocs() {
  return {
    pages,
    /** The list of pages. */
    async list() {
      listing ??= api.get('/api/docs').then((answer) => {
        pages.value = answer.pages;
      });
      await listing.catch(() => {
        listing = null;
      });
      return pages.value;
    },
    /** One page with its Markdown, or null when there is no such page. */
    async page(slug) {
      if (!loaded.has(slug)) {
        try {
          loaded.set(slug, shallowRef(await api.get(`/api/docs/${slug}`)).value);
        } catch {
          return null;
        }
      }
      return loaded.get(slug);
    },
  };
}
