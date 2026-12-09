<script setup>
import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/vue';
import { computed } from 'vue';

const props = defineProps({
  /** [{ key, label, count? }]. Each tab's content goes in the slot named by its key. */
  tabs: { type: Array, required: true },
});
const selected = defineModel({ type: String, default: '' });

const index = computed(() => Math.max(0, props.tabs.findIndex((tab) => tab.key === selected.value)));

function change(position) {
  selected.value = props.tabs[position].key;
}
</script>

<template>
  <TabGroup :selected-index="index" @change="change">
    <TabList class="flex gap-1 border-b border-line bg-surface px-5">
      <Tab v-for="tab in tabs" :key="tab.key" v-slot="{ selected: on }" as="template">
        <button
          type="button"
          class="-mb-px flex items-center gap-2 border-b-2 px-2 py-2.5 text-sm font-medium"
          :class="on ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'"
        >
          {{ tab.label }}
          <span
            v-if="tab.count !== undefined"
            class="rounded-full bg-sunken px-1.5 font-mono text-[11px] text-muted tabular-nums"
          >
            {{ tab.count }}
          </span>
        </button>
      </Tab>
    </TabList>
    <TabPanels>
      <TabPanel v-for="tab in tabs" :key="tab.key" class="p-5 focus:outline-none" :unmount="true">
        <slot :name="tab.key" />
      </TabPanel>
    </TabPanels>
  </TabGroup>
</template>
