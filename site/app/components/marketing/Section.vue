<script setup lang="ts">
/** A band of the page: a top rule, generous padding, and the centred column. */
defineProps<{ id?: string; glow?: 'none' | 'amber' | 'accent' }>();
</script>

<template>
  <section
    :id="id"
    class="border-t border-line/60 py-20 sm:py-24"
    :class="glow === 'amber' ? 'bg-[linear-gradient(180deg,rgba(242,184,102,0.05),transparent_60%)]' : glow === 'accent' ? 'bg-[radial-gradient(800px_400px_at_50%_100%,rgba(85,207,196,0.14),transparent_70%)]' : ''"
  >
    <div class="mx-auto max-w-6xl px-5 sm:px-8"><slot /></div>
  </section>
</template>
