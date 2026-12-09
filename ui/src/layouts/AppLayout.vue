<script setup>
import ConfirmHost from '../components/ui/ConfirmHost.vue';
import GithubIcon from '../components/ui/GithubIcon.vue';
import Toaster from '../components/ui/Toaster.vue';
import { useHud } from '../composables/useHud.js';
import { useRoute } from '../composables/useRoute.js';
import { docsHash } from '../lib/route.js';

const { repo } = useHud();
const { route } = useRoute();

const PLACES = [
  { view: 'tools', name: 'Tools', href: '#' },
  { view: 'docs', name: 'Docs', href: docsHash('overview') },
];
</script>

<template>
  <div class="flex min-h-dvh flex-col bg-bg text-ink">
    <header class="sticky top-0 z-10 border-b border-line bg-surface/90 backdrop-blur">
      <div class="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        <a href="#" class="flex items-center gap-2 font-mono text-sm font-semibold tracking-tight text-ink">
          <svg viewBox="0 0 32 32" class="size-6" aria-hidden="true">
            <path
              d="M6 12V6h6M26 12V6h-6M6 20v6h6M26 20v6h-6"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="square"
              class="text-accent"
            />
            <circle cx="16" cy="16" r="3.5" fill="currentColor" class="text-accent" />
          </svg>
          local.hud
        </a>
        <nav class="flex items-center gap-1" aria-label="Sections">
          <a
            v-for="place in PLACES"
            :key="place.view"
            :href="place.href"
            class="rounded-md px-2.5 py-1 text-sm font-medium"
            :class="route.view === place.view ? 'bg-sunken text-ink' : 'text-muted hover:text-ink'"
            :aria-current="route.view === place.view ? 'page' : undefined"
          >
            {{ place.name }}
          </a>
        </nav>
        <slot name="status" />
        <a
          v-if="repo"
          :href="repo.url"
          target="_blank"
          rel="noreferrer"
          class="grid size-8 place-items-center rounded-md text-muted hover:bg-sunken hover:text-ink"
          aria-label="local.hud on GitHub"
          title="local.hud on GitHub"
        >
          <GithubIcon class="size-5" />
        </a>
      </div>
    </header>

    <main class="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
      <slot />
    </main>

    <footer class="mx-auto w-full max-w-6xl px-4 pb-6 font-mono text-[11px] text-muted sm:px-6">
      <slot name="footer" />
    </footer>

    <ConfirmHost />
    <Toaster />
  </div>
</template>
