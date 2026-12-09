<script setup>
import { useId } from 'vue';

defineProps({
  label: { type: String, required: true },
  hint: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  mono: Boolean,
});

const model = defineModel({ type: String, default: '' });
const id = useId();
</script>

<template>
  <div>
    <label :for="id" class="block text-sm font-medium text-ink">{{ label }}</label>
    <input
      :id="id"
      v-model="model"
      type="text"
      autocomplete="off"
      spellcheck="false"
      :placeholder="placeholder"
      :aria-describedby="hint ? `${id}-hint` : undefined"
      class="mt-1 h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted/70"
      :class="mono ? 'font-mono' : ''"
    />
    <p v-if="hint" :id="`${id}-hint`" class="mt-1 text-xs text-muted">{{ hint }}</p>
  </div>
</template>
