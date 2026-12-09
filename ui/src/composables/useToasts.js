import { ref } from 'vue';

/** Short messages for things that went wrong, or were copied. */
const toasts = ref([]);
let nextId = 1;

function dismiss(id) {
  toasts.value = toasts.value.filter((toast) => toast.id !== id);
}

function show(kind, message, hint = null) {
  const id = nextId++;
  toasts.value = [...toasts.value, { id, kind, message, hint }];
  setTimeout(() => dismiss(id), kind === 'error' ? 9000 : 2500);
}

export function useToasts() {
  return {
    toasts,
    dismiss,
    error: (message, hint) => show('error', message, hint),
    note: (message) => show('note', message),
  };
}
