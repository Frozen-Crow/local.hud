<script setup>
import { ArrowPathIcon } from '@heroicons/vue/20/solid';
import { computed } from 'vue';
import { useActions } from '../../composables/useActions.js';
import { useClock } from '../../composables/useClock.js';
import { useHud } from '../../composables/useHud.js';
import { ago } from '../../lib/format.js';
import { docsHash } from '../../lib/route.js';
import Button from '../ui/Button.vue';

/**
 * Where the list of tools comes from, and how to add to it: sync the catalog
 * from GitHub, read how a tool file is written, or ask for a tool.
 */
const { state, cards, repo, jobFor } = useHud();
const actions = useActions();
const now = useClock();

const info = computed(() => state.value?.catalog ?? { syncedAt: null, problems: [] });
const syncing = computed(() => Boolean(jobFor('catalog')));
</script>

<template>
  <section aria-labelledby="catalog-heading" class="rounded-lg border border-line bg-surface p-4">
    <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div class="min-w-64 flex-1">
        <h2 id="catalog-heading" class="font-semibold text-ink">The catalog</h2>
        <p class="mt-1 text-sm text-muted">
          {{ cards.length }} tools, each one file in the catalog.
          <template v-if="info.syncedAt">Synced from GitHub {{ ago(info.syncedAt, now) }}.</template>
          <template v-else>This is the list that came with this copy of local.hud.</template>
          <template v-if="repo"> Syncing fetches the tools that were added since, without reinstalling.</template>
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button v-if="repo" size="sm" :busy="syncing" @click="actions.syncCatalog()">
          <ArrowPathIcon v-if="!syncing" class="size-4" aria-hidden="true" />
          Sync catalog
        </Button>
        <a
          :href="docsHash('add-a-tool')"
          class="inline-flex h-8 items-center rounded-md border border-line bg-surface px-3 text-sm font-medium text-ink hover:border-muted"
        >
          Add a tool
        </a>
        <a
          v-if="repo"
          :href="`${repo.url}/issues/new`"
          target="_blank"
          rel="noreferrer"
          class="inline-flex h-8 items-center rounded-md px-3 text-sm font-medium text-accent underline-offset-2 hover:underline"
        >
          Ask for one on GitHub
        </a>
      </div>
    </div>
    <ul v-if="info.problems.length" class="mt-3 space-y-1 rounded-md border border-warn bg-warn-soft p-3 text-sm text-ink" role="alert">
      <li class="font-medium">Part of the synced catalog is newer than this copy of local.hud can read, and is not used:</li>
      <li v-for="problem in info.problems" :key="problem" class="font-mono text-xs break-words">{{ problem }}</li>
    </ul>
  </section>
</template>
