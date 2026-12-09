<script setup>
defineProps({
  /** Whether what the chip stands for is switched on. */
  pressed: Boolean,
  disabled: Boolean,
  /** How many things it leads to, shown after the label. */
  count: { type: Number, default: null },
});
</script>

<template>
  <button
    type="button"
    :aria-pressed="pressed"
    :disabled="disabled"
    class="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-40"
    :class="
      pressed
        ? 'border-accent bg-accent-soft text-accent'
        : 'border-line bg-surface text-muted hover:border-muted hover:text-ink'
    "
  >
    <slot />
    <span v-if="count !== null" class="font-mono text-[11px] tabular-nums opacity-80">{{ count }}</span>
  </button>
</template>
