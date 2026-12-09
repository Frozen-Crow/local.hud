<script setup lang="ts">
import { NAV } from '~/data/site';

const { repoUrl, npmUrl } = useRuntimeConfig().public;
</script>

<template>
  <header class="sticky top-0 z-30 border-b border-line/60 bg-void/80 backdrop-blur-md">
    <div class="relative mx-auto flex h-16 max-w-6xl items-center gap-4 px-5 sm:px-8">
      <a href="#top" class="flex items-center gap-2.5 font-mono text-lg font-bold text-ink"><UiMark class="size-6 text-accent" />local.hud</a>
      <nav class="ml-4 hidden items-center gap-1 md:flex" aria-label="Sections">
        <a v-for="link in NAV" :key="link.href" :href="link.href" class="rounded-lg px-3 py-1.5 text-sm font-medium text-muted transition-colors hover:bg-panel hover:text-ink">{{ link.label }}</a>
      </nav>
      <span class="flex-1" />
      <span class="hidden sm:block"><UiButton :href="npmUrl" variant="ghost" size="sm"><UiNpmIcon class="size-4" />npm</UiButton></span>
      <UiButton :href="repoUrl" size="sm"><UiGithubIcon class="size-4" />GitHub</UiButton>
      <UiMobileMenu :links="NAV">
        <UiButton :href="npmUrl" size="md"><UiNpmIcon class="size-4" />npm</UiButton>
      </UiMobileMenu>
    </div>
  </header>
</template>
