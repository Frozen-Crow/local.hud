import { ref } from 'vue';
import { parseRoute } from '../lib/route.js';

/** Where the page is, from the part of the address after the #. Shared by every component. */
const route = ref(parseRoute(window.location.hash));
let listening = false;

export function useRoute() {
  if (!listening) {
    listening = true;
    window.addEventListener('hashchange', () => {
      route.value = parseRoute(window.location.hash);
    });
  }
  return {
    route,
    /** Go to a place written by lib/route.js. An empty one is the tools, with nothing open. */
    go(hash) {
      if (hash) {
        window.location.hash = hash;
      } else {
        history.replaceState(null, '', window.location.pathname);
        route.value = parseRoute('');
      }
    },
  };
}
