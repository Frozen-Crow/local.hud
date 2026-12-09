<script setup>
import { onBeforeUnmount, onMounted, ref, watchEffect } from 'vue';
import ActivityList from '../components/activity/ActivityList.vue';
import DockerDown from '../components/system/DockerDown.vue';
import ToolCard from '../components/tools/ToolCard.vue';
import ToolPanel from '../components/tools/ToolPanel.vue';
import StatusBadge from '../components/ui/StatusBadge.vue';
import { useHud } from '../composables/useHud.js';
import { useVersions } from '../composables/useVersions.js';
import AppLayout from '../layouts/AppLayout.vue';
import { bytes } from '../lib/format.js';

const { state, connected, docker, groups, running, memoryInUse, tool } = useHud();
const versions = useVersions();

// The open tool is in the address, so a reload or a shared link lands on it.
// It is one version of a tool (mongo-7), and its card follows it: the panel
// and the card behind it always show the same version.
const openTool = ref(null);
const openTab = ref('connect');
watchEffect(() => {
  const open = tool(openTool.value);
  if (open) versions.pick(open.kind, open.id);
});

function readHash() {
  const [id, tab] = window.location.hash.slice(1).split('/');
  openTool.value = id || null;
  openTab.value = tab || 'connect';
}

function show(id, tab = 'connect') {
  window.location.hash = id ? `${id}/${tab}` : '';
  if (!id) history.replaceState(null, '', window.location.pathname);
  readHash();
}

onMounted(() => {
  readHash();
  window.addEventListener('hashchange', readHash);
});
onBeforeUnmount(() => window.removeEventListener('hashchange', readHash));
</script>

<template>
  <AppLayout>
    <template #status>
      <span
        v-if="state && state.plane.name !== 'hud'"
        class="rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-muted"
        title="This HUD manages a plane other than the default one"
      >
        plane {{ state.plane.name }}
      </span>
      <span class="flex-1" />
      <template v-if="state">
        <p v-if="docker?.ok" class="text-sm text-muted tabular-nums">
          <span class="font-medium text-ink">{{ running.length }}</span> running
          <template v-if="memoryInUse"> · <span class="font-medium text-ink">{{ bytes(memoryInUse) }}</span> in use</template>
        </p>
        <StatusBadge v-if="docker?.ok" state="running" :label="`Docker ${docker.version}`" />
        <StatusBadge v-else state="unhealthy" label="Docker is down" />
      </template>
    </template>

    <p
      v-if="state && !connected"
      class="mb-5 rounded-md border border-warn bg-warn-soft px-4 py-3 text-sm text-ink"
      role="alert"
    >
      The HUD stopped answering, so this page may be out of date. Start it again by running
      <code class="font-mono">hud</code> in a terminal. The tools themselves keep running.
    </p>

    <p v-if="!state" class="py-16 text-center text-sm text-muted">Reading the state of the plane…</p>

    <div v-else class="space-y-8">
      <DockerDown v-if="!docker?.ok" />

      <section v-for="group in groups" :key="group.name" :aria-labelledby="`group-${group.name}`">
        <h2 :id="`group-${group.name}`" class="font-mono text-xs font-medium tracking-widest text-muted uppercase">
          {{ group.name }}
        </h2>
        <div
          class="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-3"
          :class="docker?.ok ? '' : 'pointer-events-none opacity-50'"
          :inert="!docker?.ok"
        >
          <ToolCard v-for="card in group.cards" :key="card.kind" :card="card" @open="show" />
        </div>
      </section>

      <ActivityList />
    </div>

    <ToolPanel
      :tool-id="openTool"
      :tab="openTab"
      @update:tab="(tab) => show(openTool, tab)"
      @version="(id) => show(id, openTab)"
      @close="show(null)"
    />

    <template #footer>
      <span v-if="state">local.hud {{ state.version }} · {{ state.plane.home }}</span>
    </template>
  </AppLayout>
</template>
