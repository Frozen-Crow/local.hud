<script setup>
import { computed, ref, watch } from 'vue';
import { useClock } from '../../composables/useClock.js';
import { useHud } from '../../composables/useHud.js';
import { BUSY_WORDS, useToolActions } from '../../composables/useToolActions.js';
import { uptime } from '../../lib/format.js';
import DatabaseList from '../databases/DatabaseList.vue';
import Button from '../ui/Button.vue';
import SlideOver from '../ui/SlideOver.vue';
import StatusBadge from '../ui/StatusBadge.vue';
import Tabs from '../ui/Tabs.vue';
import ConnectList from './ConnectList.vue';
import ToolLogs from './ToolLogs.vue';
import UsageSnippet from './UsageSnippet.vue';

const props = defineProps({
  /** The tool to show, or null when the panel is closed. */
  toolId: { type: String, default: null },
});
defineEmits(['close']);
const tab = defineModel('tab', { type: String, default: 'connect' });

const hud = useHud();
const now = useClock();
const act = useToolActions();

// Keep showing the last tool while the panel slides away.
const shownId = ref(props.toolId);
watch(
  () => props.toolId,
  (id) => {
    if (id) shownId.value = id;
  },
);
const tool = computed(() => hud.tool(shownId.value));

const tabs = computed(() => {
  if (!tool.value) return [];
  return [
    { key: 'connect', label: 'Connect' },
    ...(tool.value.hasDatabases
      ? [{ key: 'databases', label: 'Databases', count: hud.databases(tool.value.id).length }]
      : []),
    { key: 'logs', label: 'Logs' },
  ];
});
const busy = computed(() => Boolean(tool.value?.busy));
</script>

<template>
  <SlideOver :open="Boolean(toolId)" :title="tool?.name ?? ''" @close="$emit('close')">
    <template v-if="tool" #subtitle>
      <div class="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusBadge
            :state="busy ? 'working' : tool.state"
            :label="busy ? (BUSY_WORDS[tool.busy] ?? 'Working') : ''"
          />
          <code class="font-mono text-xs text-muted">{{ tool.image }}</code>
          <span v-if="tool.state === 'running'" class="text-xs text-muted">up {{ uptime(tool.startedAt, now) }}</span>
        </div>
        <div class="flex items-center gap-2">
          <span v-if="tool.state === 'unknown'" />
          <Button
            v-else-if="tool.state === 'absent'"
            variant="primary"
            size="sm"
            :disabled="busy"
            @click="act.start(tool)"
          >
            Provision
          </Button>
          <Button
            v-else-if="tool.state === 'stopped'"
            variant="primary"
            size="sm"
            :disabled="busy"
            @click="act.start(tool)"
          >
            Start
          </Button>
          <template v-else>
            <Button size="sm" :disabled="busy" @click="act.restart(tool)">Restart</Button>
            <Button size="sm" :disabled="busy" @click="act.stop(tool)">Stop</Button>
          </template>
        </div>
      </div>
    </template>

    <Tabs v-if="tool" v-model="tab" :tabs="tabs">
      <template #connect>
        <div class="space-y-6">
          <ConnectList :tool="tool" />
          <UsageSnippet :tool="tool" />
        </div>
      </template>
      <template #databases>
        <DatabaseList :tool="tool" />
      </template>
      <template #logs>
        <ToolLogs :tool="tool" />
      </template>
    </Tabs>
  </SlideOver>
</template>
