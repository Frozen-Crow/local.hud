<script setup>
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/vue';
import { AdjustmentsHorizontalIcon } from '@heroicons/vue/20/solid';
import { computed } from 'vue';
import { useBrowse } from '../../composables/useBrowse.js';
import { useHud } from '../../composables/useHud.js';
import { entriesOf } from '../../lib/browse.js';

/**
 * The filters that do not fit in a row of chips: what a tool stores, what it
 * speaks and what it is good for. Each value says how many tools it leads to.
 */
const FACETS = [
  { key: 'model', name: 'Data model', about: 'The shape of what it stores or moves' },
  { key: 'speaks', name: 'Speaks', about: 'Protocols and APIs a client can use' },
  { key: 'for', name: 'Good for', about: 'What people reach for it to do' },
];

const browse = useBrowse();
const { taxonomy } = useHud();

const sections = computed(() =>
  FACETS.map((facet) => {
    const counts = browse.counts(facet.key);
    return {
      ...facet,
      entries: entriesOf(facet.key, taxonomy.value).map((entry) => ({ ...entry, count: counts.get(entry.key) ?? 0 })),
    };
  }),
);
const chosen = computed(() => FACETS.reduce((sum, facet) => sum + browse.filters[facet.key].length, 0));
</script>

<template>
  <Popover class="relative">
    <PopoverButton
      class="flex h-9 items-center gap-2 rounded-md border border-line bg-surface px-3 text-sm font-medium text-ink hover:border-muted"
    >
      <AdjustmentsHorizontalIcon class="size-4 text-muted" aria-hidden="true" />
      Filters
      <span
        v-if="chosen"
        class="rounded-full bg-accent px-1.5 font-mono text-[11px] text-accent-ink tabular-nums"
        :aria-label="`${chosen} chosen`"
      >
        {{ chosen }}
      </span>
    </PopoverButton>
    <transition
      enter-active-class="transition duration-100 ease-out"
      enter-from-class="scale-95 opacity-0"
      leave-active-class="transition duration-75 ease-in"
      leave-to-class="scale-95 opacity-0"
    >
      <PopoverPanel
        class="fixed inset-x-4 z-20 mt-1 grid max-h-[70vh] origin-top-right gap-x-6 gap-y-5 overflow-y-auto rounded-lg border border-line bg-surface p-4 shadow-lg focus:outline-none sm:absolute sm:inset-x-auto sm:right-0 sm:w-[min(46rem,calc(100vw-3rem))] sm:grid-cols-3"
      >
        <fieldset v-for="section in sections" :key="section.key">
          <legend class="font-mono text-[11px] font-medium tracking-widest text-muted uppercase">{{ section.name }}</legend>
          <p class="mt-0.5 text-xs text-muted">{{ section.about }}</p>
          <ul class="mt-2 space-y-0.5">
            <li v-for="entry in section.entries" :key="entry.key">
              <label
                class="flex items-center gap-2 rounded px-1.5 py-1 text-sm"
                :class="
                  entry.count === 0 && !browse.has(section.key, entry.key) ? 'text-muted opacity-50' : 'text-ink hover:bg-sunken'
                "
              >
                <input
                  type="checkbox"
                  class="size-4 accent-(--hud-accent)"
                  :checked="browse.has(section.key, entry.key)"
                  :disabled="entry.count === 0 && !browse.has(section.key, entry.key)"
                  @change="browse.toggle(section.key, entry.key)"
                />
                <span class="min-w-0 flex-1 truncate">{{ entry.name }}</span>
                <span class="font-mono text-[11px] text-muted tabular-nums">{{ entry.count }}</span>
              </label>
            </li>
          </ul>
        </fieldset>
      </PopoverPanel>
    </transition>
  </Popover>
</template>
