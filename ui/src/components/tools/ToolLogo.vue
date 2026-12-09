<script setup>
import { computed, ref, watch } from 'vue';
import { fileUrl } from '../../lib/api.js';

/**
 * A tool's mark. Brand colours are picked to sit on white, so the tile is
 * light in both themes. A tool without a logo gets its initial.
 */
const props = defineProps({
  /** The tool's name, for the initial. */
  title: { type: String, required: true },
  /** Where its logo is served, or null. */
  logo: { type: String, default: null },
});

const broken = ref(false);
watch(
  () => props.logo,
  () => {
    broken.value = false;
  },
);
const initial = computed(() => props.title.trim().charAt(0).toUpperCase());
</script>

<template>
  <span class="grid size-12 shrink-0 place-items-center rounded-lg border border-line bg-white" aria-hidden="true">
    <img v-if="logo && !broken" :src="fileUrl(logo)" alt="" class="size-7" @error="broken = true" />
    <span v-else class="font-mono text-lg font-semibold text-slate-600">{{ initial }}</span>
  </span>
</template>
