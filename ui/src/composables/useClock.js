import { ref } from 'vue';

/** The current time, updated often enough for "3m ago" and uptimes to stay true. */
const now = ref(Date.now());
let timer = null;

export function useClock() {
  timer ??= setInterval(() => {
    now.value = Date.now();
  }, 5000);
  return now;
}
