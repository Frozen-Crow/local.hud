<script setup>
import { MagnifyingGlassIcon, XMarkIcon } from '@heroicons/vue/20/solid';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useBrowse } from '../../composables/useBrowse.js';
import { useHud } from '../../composables/useHud.js';
import { GROUPINGS, STATES, entriesOf } from '../../lib/browse.js';
import Chip from '../ui/Chip.vue';
import Select from '../ui/Select.vue';
import FacetMenu from './FacetMenu.vue';

/**
 * Finding a tool: a search, the categories and states as chips, the other
 * filters in a menu, and a choice of what the cards are grouped by.
 */
const browse = useBrowse();
const { taxonomy } = useHud();

const input = ref(null);
const groupings = GROUPINGS.map((grouping) => ({ value: grouping.key, label: grouping.name }));
const groupBy = computed({ get: () => browse.groupBy.value, set: (value) => browse.setGroupBy(value) });

const categories = computed(() => {
  const counts = browse.counts('category');
  return entriesOf('category', taxonomy.value).map((entry) => ({ ...entry, count: counts.get(entry.key) ?? 0 }));
});
const states = computed(() => {
  const counts = browse.counts('state');
  return STATES.map((entry) => ({ ...entry, count: counts.get(entry.key) ?? 0 }));
});

// "/" goes to the search from anywhere, as on most pages with one.
function shortcut(event) {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable;
  if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    input.value?.focus();
  }
}
onMounted(() => window.addEventListener('keydown', shortcut));
onBeforeUnmount(() => window.removeEventListener('keydown', shortcut));
</script>

<template>
  <section aria-label="Find a tool" class="space-y-3">
    <div class="flex flex-wrap items-center gap-2">
      <div class="relative min-w-56 flex-1">
        <MagnifyingGlassIcon class="pointer-events-none absolute top-2.5 left-3 size-4 text-muted" aria-hidden="true" />
        <input
          ref="input"
          id="tool-search"
          v-model="browse.query.value"
          name="q"
          type="search"
          autocomplete="off"
          spellcheck="false"
          aria-label="Search tools"
          placeholder="Search by name, protocol or use: redis, sql, queues…"
          class="h-9 w-full rounded-md border border-line bg-surface pr-9 pl-9 text-sm text-ink placeholder:text-muted/70 [&::-webkit-search-cancel-button]:hidden"
          @keydown.esc="browse.query.value = ''"
        />
        <kbd
          v-if="!browse.query.value"
          class="pointer-events-none absolute top-2 right-2.5 rounded border border-line px-1.5 font-mono text-[11px] text-muted"
          aria-hidden="true"
          >/</kbd
        >
        <button
          v-else
          type="button"
          class="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded text-muted hover:bg-sunken hover:text-ink"
          aria-label="Clear the search"
          @click="browse.query.value = ''"
        >
          <XMarkIcon class="size-4" />
        </button>
      </div>

      <div class="flex items-center gap-2">
        <span class="text-sm text-muted" aria-hidden="true">Group by</span>
        <Select v-model="groupBy" :options="groupings" label="Group the tools by" size="md" />
      </div>
      <FacetMenu />
    </div>

    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Category">
        <Chip
          v-for="entry in categories"
          :key="entry.key"
          :pressed="browse.has('category', entry.key)"
          :count="entry.count"
          :title="entry.about"
          @click="browse.toggle('category', entry.key)"
        >
          {{ entry.name }}
        </Chip>
      </div>
      <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="State">
        <Chip
          v-for="entry in states"
          :key="entry.key"
          :pressed="browse.has('state', entry.key)"
          :count="entry.count"
          @click="browse.toggle('state', entry.key)"
        >
          {{ entry.name }}
        </Chip>
      </div>
    </div>

    <p v-if="browse.narrowed.value" class="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-muted" aria-live="polite">
      <span>
        <span class="font-medium text-ink tabular-nums">{{ browse.found.value.length }}</span> of
        <span class="tabular-nums">{{ browse.total.value }}</span> tools
      </span>
      <button
        v-for="filter in browse.active.value"
        :key="`${filter.facet}:${filter.value}`"
        type="button"
        class="inline-flex h-6 items-center gap-1 rounded-full bg-sunken pr-1 pl-2 text-xs text-ink hover:bg-accent-soft"
        :aria-label="`Remove the filter ${filter.facetName}: ${filter.name}`"
        @click="browse.toggle(filter.facet, filter.value)"
      >
        <span class="text-muted">{{ filter.facetName }}:</span> {{ filter.name }}
        <XMarkIcon class="size-3.5 text-muted" aria-hidden="true" />
      </button>
      <button type="button" class="rounded text-xs font-medium text-accent underline-offset-2 hover:underline" @click="browse.clear()">
        Clear all
      </button>
    </p>
  </section>
</template>
