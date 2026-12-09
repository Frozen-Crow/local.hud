<script setup>
import { computed } from 'vue';

const props = defineProps({
  /** 0 to 1 */
  value: { type: Number, default: 0 },
  label: { type: String, required: true },
});

const width = computed(() => `${Math.min(100, Math.max(0, props.value * 100)).toFixed(1)}%`);
// The bar turns to the warning colour when a tool is close to its limit.
const tone = computed(() => (props.value >= 0.85 ? 'bg-warn' : 'bg-accent'));
</script>

<template>
  <div
    class="h-1 w-full overflow-hidden rounded-full bg-sunken"
    role="meter"
    :aria-label="label"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="Math.round(value * 100)"
  >
    <div class="h-full rounded-full transition-[width] duration-500" :class="tone" :style="{ width }" />
  </div>
</template>
