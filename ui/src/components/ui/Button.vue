<script setup>
import Spinner from './Spinner.vue';

defineProps({
  /** primary | secondary | ghost | danger */
  variant: { type: String, default: 'secondary' },
  /** sm | md */
  size: { type: String, default: 'md' },
  type: { type: String, default: 'button' },
  busy: Boolean,
  disabled: Boolean,
});

const VARIANTS = {
  primary: 'border-transparent bg-accent text-accent-ink hover:opacity-90',
  secondary: 'border-line bg-surface text-ink hover:border-muted',
  ghost: 'border-transparent bg-transparent text-muted hover:bg-sunken hover:text-ink',
  danger: 'border-transparent bg-bad text-surface hover:opacity-90',
};

const SIZES = {
  sm: 'h-8 gap-1.5 px-3 text-sm',
  md: 'h-9 gap-2 px-4 text-sm',
};
</script>

<template>
  <button
    :type="type"
    :disabled="disabled || busy"
    class="inline-flex shrink-0 items-center justify-center rounded-md border font-medium whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-50"
    :class="[VARIANTS[variant], SIZES[size]]"
  >
    <Spinner v-if="busy" class="size-4" />
    <slot />
  </button>
</template>
