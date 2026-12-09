<script setup>
import { MenuItem } from '@headlessui/vue';

defineProps({
  danger: Boolean,
  disabled: Boolean,
});
defineEmits(['select']);
</script>

<template>
  <MenuItem v-slot="{ active }" :disabled="disabled">
    <button
      type="button"
      class="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-sm disabled:opacity-40"
      :class="[danger ? 'text-bad' : 'text-ink', active ? (danger ? 'bg-bad-soft' : 'bg-sunken') : '']"
      :disabled="disabled"
      @click="$emit('select')"
    >
      <slot />
    </button>
  </MenuItem>
</template>
