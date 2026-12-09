<script setup lang="ts">
/** A block of code with a file name above it. The code is passed pre-highlighted. */
defineProps<{ title?: string; html: string }>();
</script>

<template>
  <figure class="min-w-0 overflow-hidden rounded-2xl border border-line bg-void/90 shadow-[0_30px_80px_-40px_#000,0_0_60px_rgba(85,207,196,0.08)]">
    <figcaption v-if="title" class="flex items-center gap-2 border-b border-line px-5 py-3 font-mono text-xs text-muted">
      <span class="size-2.5 rounded-full bg-line" /><span class="size-2.5 rounded-full bg-line" /><span class="size-2.5 rounded-full bg-line" />
      <span class="ml-2">{{ title }}</span>
    </figcaption>
    <!-- eslint-disable-next-line vue/no-v-html: the snippets are this site's own constants -->
    <pre class="overflow-x-auto p-5 font-mono text-[13px] leading-relaxed text-ink sm:text-sm" v-html="html" />
  </figure>
</template>
