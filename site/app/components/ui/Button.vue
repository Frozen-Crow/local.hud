<script setup lang="ts">
/** A link or a button. Links that leave the site open in a new tab. */
const props = withDefaults(
  defineProps<{
    href?: string;
    variant?: 'primary' | 'secondary' | 'ghost';
    size?: 'sm' | 'md' | 'lg';
    type?: 'button' | 'submit';
  }>(),
  { variant: 'secondary', size: 'md', type: 'button' },
);

const VARIANTS = {
  primary: 'border-transparent bg-accent text-accent-ink hover:bg-accent-2',
  secondary: 'border-line bg-panel text-ink hover:border-muted',
  ghost: 'border-transparent bg-transparent text-muted hover:bg-panel hover:text-ink',
};
const SIZES = {
  sm: 'h-8 gap-1.5 rounded-lg px-3 text-sm',
  md: 'h-10 gap-2 rounded-xl px-4 text-sm',
  lg: 'h-12 gap-2 rounded-xl px-5 text-[15px]',
};
const outside = computed(() => Boolean(props.href && /^https?:/.test(props.href)));
const classes = computed(() => [
  'inline-flex shrink-0 items-center justify-center border font-medium whitespace-nowrap transition-colors',
  VARIANTS[props.variant],
  SIZES[props.size],
]);
</script>

<template>
  <a v-if="href" :href="href" :class="classes" :target="outside ? '_blank' : undefined" :rel="outside ? 'noreferrer' : undefined">
    <slot />
  </a>
  <button v-else :type="type" :class="classes"><slot /></button>
</template>
