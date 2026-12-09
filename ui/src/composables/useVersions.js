import { ref } from 'vue';

/**
 * The version of each tool the person picked, kept for this browser.
 *
 * It is a convenience and nothing depends on it: where the browser refuses
 * storage, the choice simply lasts until the page is reloaded.
 */
const KEY = 'hud.versions';

function remembered() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** kind -> id of the version picked for it */
const picks = ref(remembered());

export function useVersions() {
  return {
    /** The id picked for a tool, or null when the person has not picked one. */
    picked: (kind) => picks.value[kind] ?? null,

    pick(kind, id) {
      if (picks.value[kind] === id) return;
      picks.value = { ...picks.value, [kind]: id };
      try {
        localStorage.setItem(KEY, JSON.stringify(picks.value));
      } catch {
        // A private window, or storage switched off.
      }
    },
  };
}
