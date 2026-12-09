import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';

/**
 * Ask the person before doing something they may not want.
 *
 *   if (await confirm({ title, body, confirmLabel, danger, typeToConfirm })) …
 *
 * The question is shown by a `ConfirmHost`. There is one in the layout, and
 * one inside every other dialog: a dialog only lets focus into dialogs nested
 * inside it, so the question has to be rendered by the innermost one that is
 * open. Hosts register in the order they mount, and the last one shows it.
 */
const pending = shallowRef(null);
const hosts = ref([]);

function confirm(question) {
  return new Promise((resolve) => {
    pending.value = { ...question, resolve };
  });
}

function answer(value) {
  pending.value?.resolve(value);
  pending.value = null;
}

export function useConfirm() {
  return { confirm };
}

/** For `ConfirmHost` only. */
export function useConfirmHost() {
  const id = Symbol('confirm-host');
  onMounted(() => {
    hosts.value = [...hosts.value, id];
  });
  onBeforeUnmount(() => {
    hosts.value = hosts.value.filter((host) => host !== id);
  });
  return { pending, answer, isActive: () => hosts.value.at(-1) === id };
}
