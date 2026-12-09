<script setup lang="ts">
/** Cards in a grid that reflows from one column to as many as fit. */
withDefaults(defineProps<{ items: { title: string; body: string }[]; min?: 'md' | 'sm' }>(), { min: 'md' });
</script>

<template>
  <div class="mt-10 grid gap-4" :class="min === 'md' ? 'grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))]'">
    <article v-for="item in items" :key="item.title" class="rounded-2xl border border-line bg-[linear-gradient(180deg,rgba(21,32,41,0.9),rgba(12,19,25,0.9))] p-6">
      <h3 class="text-lg font-semibold tracking-[-0.01em] text-ink">{{ item.title }}</h3>
      <p class="mt-2 text-[15px] leading-relaxed text-body">{{ item.body }}</p>
    </article>
  </div>
</template>
