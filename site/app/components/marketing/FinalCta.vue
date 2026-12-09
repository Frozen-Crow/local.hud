<script setup lang="ts">
import { INSTALL } from '~/data/site';
</script>

<template>
  <MarketingSection glow="accent">
    <div class="text-center">
      <h2 class="text-[clamp(36px,5vw,64px)] font-extrabold tracking-[-0.05em] text-balance">Run them once.</h2>
      <p class="mt-3 text-muted">Needs Node 20 or newer and Docker with Compose.</p>
      <div class="mt-8 flex justify-center"><UiCopyCommand :command="INSTALL" /></div>
      <p class="mt-5 text-sm text-muted">It opens <code class="font-mono text-ink">http://hud.localhost:4830</code>.</p>
    </div>
  </MarketingSection>
</template>
