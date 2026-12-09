<script setup lang="ts">
/** The eyebrow and title every section opens with. */
withDefaults(defineProps<{ eyebrow: string; title: string; tone?: 'accent' | 'amber'; center?: boolean }>(), { tone: 'accent' });
</script>

<template>
  <header :class="center ? 'mx-auto text-center' : ''">
    <p class="font-mono text-[13px] font-semibold tracking-[0.16em] uppercase" :class="tone === 'amber' ? 'text-amber' : 'text-accent'">{{ eyebrow }}</p>
    <h2 class="mt-3 text-[clamp(30px,4.2vw,50px)] leading-[1.05] font-extrabold tracking-[-0.045em] text-balance text-ink">{{ title }}</h2>
    <div v-if="$slots.default" class="mt-4 max-w-[62ch] text-body" :class="center ? 'mx-auto' : ''"><slot /></div>
  </header>
</template>
