<script setup lang="ts">
import { INSTALL } from '~/data/site';
import catalog from '~/data/catalog.json';

const { repoUrl } = useRuntimeConfig().public;
const others = catalog.counts.tools - 3;
</script>

<template>
  <section class="relative overflow-hidden bg-[radial-gradient(900px_500px_at_50%_0%,rgba(85,207,196,0.16),transparent_70%),radial-gradient(700px_400px_at_85%_30%,rgba(157,140,255,0.10),transparent_70%)] pt-16 pb-16 sm:pt-24">
    <div class="mx-auto max-w-6xl px-5 text-center sm:px-8">
      <p class="font-mono text-[13px] font-semibold tracking-[0.16em] text-accent uppercase">Open source · MIT · for Docker on your machine</p>
      <h1 class="mx-auto mt-4 max-w-[15ch] text-[clamp(44px,7.4vw,92px)] leading-[0.98] font-extrabold tracking-[-0.055em] text-balance">
        Run your dev databases <span class="text-accent">once.</span>
      </h1>
      <p class="mx-auto mt-6 max-w-[60ch] text-[clamp(17px,2vw,20px)] text-pretty text-body">
        local.hud runs MongoDB, PostgreSQL, Redis and {{ others }} more dev tools a single time on your machine, shares them with every project, and puts them all on one page.
      </p>
      <div class="mt-8 flex flex-wrap justify-center gap-3">
        <UiCopyCommand :command="INSTALL" />
        <UiButton :href="repoUrl" size="lg"><UiGithubIcon class="size-4" />Star on GitHub</UiButton>
      </div>
    </div>
    <div class="mt-14 px-5 sm:px-8"><MarketingLaunchFilm /></div>
  </section>
</template>
