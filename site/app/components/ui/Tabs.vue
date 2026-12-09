<script setup lang="ts">
import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/vue';

/** Tabs. Each tab's content goes in the slot named by its key. */
defineProps<{ tabs: { key: string; label: string }[]; label: string }>();
</script>

<template>
  <TabGroup as="div" class="min-w-0">
    <TabList class="flex flex-wrap gap-1 rounded-xl border border-line bg-panel p-1" :aria-label="label">
      <Tab v-for="tab in tabs" :key="tab.key" v-slot="{ selected }" as="template">
        <button
          type="button"
          class="rounded-lg px-3 py-1.5 font-mono text-[13px] font-medium transition-colors"
          :class="selected ? 'bg-panel-2 text-accent-2' : 'text-muted hover:text-ink'"
        >
          {{ tab.label }}
        </button>
      </Tab>
    </TabList>
    <TabPanels class="mt-3">
      <TabPanel v-for="tab in tabs" :key="tab.key" class="focus:outline-none">
        <slot :name="tab.key" />
      </TabPanel>
    </TabPanels>
  </TabGroup>
</template>
