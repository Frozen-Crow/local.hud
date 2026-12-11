<script setup>
import { computed, ref, watch } from 'vue';
import { useClock } from '../../composables/useClock.js';
import { useHud } from '../../composables/useHud.js';
import { databaseWords, uptime } from '../../lib/format.js';
import { jobWord } from '../../lib/states.js';
import DatabaseList from '../databases/DatabaseList.vue';
import SlideOver from '../ui/SlideOver.vue';
import StatusBadge from '../ui/StatusBadge.vue';
import Tabs from '../ui/Tabs.vue';
import ConnectList from './ConnectList.vue';
import ToolButtons from './ToolButtons.vue';
import ToolLogs from './ToolLogs.vue';
import UsageSnippet from './UsageSnippet.vue';
import VersionSelect from './VersionSelect.vue';

const props = defineProps({
  /** The version of a tool to show (mongo-7), or null when the panel is closed. */
  toolId: { type: String, default: null },
});
/** version: the person chose another version of the same tool, by its id. */
const emit = defineEmits(['close', 'version']);
const tab = defineModel('tab', { type: String, default: 'connect' });

const hud = useHud();
const now = useClock();

// Keep showing the last tool while the panel slides away.
const shownId = ref(props.toolId);
watch(
  () => props.toolId,
  (id) => {
    if (id) shownId.value = id;
  },
);
const tool = computed(() => hud.tool(shownId.value));
const card = computed(() => (tool.value ? hud.card(tool.value.kind) : null));
const selected = computed({
  get: () => tool.value.id,
  set: (id) => emit('version', id),
});

const tabs = computed(() => {
  if (!tool.value) return [];
  return [
    { key: 'connect', label: 'Connect' },
    ...(tool.value.hasDatabases
      ? [{ key: 'databases', label: databaseWords(tool.value).Many, count: hud.databases(tool.value.id).length }]
      : []),
    { key: 'logs', label: 'Logs' },
  ];
});
const busy = computed(() => Boolean(tool.value?.busy));
</script>

<template>
  <SlideOver :open="Boolean(toolId)" :title="tool?.title ?? ''" @close="emit('close')">
    <template v-if="tool" #subtitle>
      <div class="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <VersionSelect v-if="tool.version !== null" v-model="selected" :title="tool.title" :versions="card.versions" />
          <StatusBadge :state="busy ? 'working' : tool.state" :label="jobWord(tool)" />
          <code class="font-mono text-xs text-muted">{{ tool.image }}</code>
          <span v-if="tool.state === 'running'" class="text-xs text-muted">up {{ uptime(tool.startedAt, now) }}</span>
        </div>
        <div class="flex items-center gap-2">
          <ToolButtons :tool="tool" surface="panel" />
        </div>
      </div>
    </template>

    <p v-if="tool && hud.repo.value" class="border-b border-line bg-surface px-5 pb-3 text-xs text-muted">
      Everything here comes from
      <a
        :href="`${hud.repo.value.url}/blob/${hud.repo.value.branch}/catalog/${tool.kind}.yaml`"
        target="_blank"
        rel="noreferrer"
        class="font-mono text-accent underline-offset-2 hover:underline"
        >catalog/{{ tool.kind }}.yaml</a
      ><template v-if="tool.source === 'synced'">, in the copy synced from GitHub</template>. To change it, edit that file.
    </p>

    <!-- Databases it keeps on other tools, and the tools that keep one here (a file's "needs:"). -->
    <p v-if="tool && (tool.needs.length || tool.usedBy.length)" class="border-b border-line bg-surface px-5 pb-3 text-xs text-muted">
      <template v-if="tool.needs.length">
        Keeps its data in
        <template v-for="(need, index) in tool.needs" :key="need.id"
          ><template v-if="index">, </template><b class="text-ink">{{ hud.tool(need.id)?.name ?? need.id }}</b> (database
          <code class="font-mono">{{ need.database }}</code>)</template
        >. Starting it starts that first.
      </template>
      <template v-if="tool.usedBy.length">
        <b class="text-ink">{{ tool.usedBy.map((id) => hud.tool(id)?.name ?? id).join(', ') }}</b>
        {{ tool.usedBy.length === 1 ? 'keeps its' : 'keep their' }} data here.
      </template>
    </p>

    <!-- A tab holds what it loaded and typed for one version, so each version gets its own. -->
    <Tabs v-if="tool" v-model="tab" :tabs="tabs">
      <template #connect>
        <div class="space-y-6">
          <ConnectList :tool="tool" />
          <UsageSnippet :tool="tool" />
        </div>
      </template>
      <template #databases>
        <DatabaseList :key="tool.id" :tool="tool" />
      </template>
      <template #logs>
        <ToolLogs :key="tool.id" :tool="tool" />
      </template>
    </Tabs>
  </SlideOver>
</template>
