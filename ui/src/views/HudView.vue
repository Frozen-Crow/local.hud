<script setup>
import { computed, watchEffect } from 'vue';
import ActivityList from '../components/activity/ActivityList.vue';
import CatalogNote from '../components/catalog/CatalogNote.vue';
import CatalogToolbar from '../components/catalog/CatalogToolbar.vue';
import DockerDown from '../components/system/DockerDown.vue';
import ToolCard from '../components/tools/ToolCard.vue';
import ToolPanel from '../components/tools/ToolPanel.vue';
import Button from '../components/ui/Button.vue';
import StatusBadge from '../components/ui/StatusBadge.vue';
import { useBrowse } from '../composables/useBrowse.js';
import { useHud } from '../composables/useHud.js';
import { useRoute } from '../composables/useRoute.js';
import { useVersions } from '../composables/useVersions.js';
import AppLayout from '../layouts/AppLayout.vue';
import { bytes } from '../lib/format.js';
import { toolHash } from '../lib/route.js';

const { state, connected, docker, running, memoryInUse, tool } = useHud();
const { route, go } = useRoute();
const versions = useVersions();
const browse = useBrowse();

// The open tool is in the address, so a reload or a shared link lands on it.
// It is one version of a tool (mongo-7), and its card follows it: the panel
// and the card behind it always show the same version.
const openTool = computed(() => route.value.tool);
const openTab = computed(() => route.value.tab);
watchEffect(() => {
  const open = tool(openTool.value);
  if (open) versions.pick(open.kind, open.id);
});

const show = (id, tab = 'connect') => go(toolHash(id, tab));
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

      <CatalogToolbar />

      <section v-for="group in browse.groups.value" :key="group.key" :aria-labelledby="`group-${group.key}`">
        <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 :id="`group-${group.key}`" class="font-mono text-xs font-medium tracking-widest text-muted uppercase">
            {{ group.name }}
            <span class="ml-1 tracking-normal tabular-nums opacity-70">{{ group.cards.length }}</span>
          </h2>
          <p v-if="group.about" class="text-xs text-muted">{{ group.about }}</p>
        </div>
        <div
          class="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-3"
          :class="docker?.ok ? '' : 'pointer-events-none opacity-50'"
          :inert="!docker?.ok"
        >
          <ToolCard v-for="card in group.cards" :key="card.kind" :card="card" @open="show" />
        </div>
      </section>

      <div v-if="browse.groups.value.length === 0" class="rounded-lg border border-dashed border-line px-4 py-12 text-center">
        <p class="text-sm text-ink">No tool matches that.</p>
        <p class="mt-1 text-sm text-muted">Try fewer words or filters. If the tool you want is not in the catalog, it can be added.</p>
        <Button class="mt-4" size="sm" @click="browse.clear()">Show every tool</Button>
      </div>

      <CatalogNote />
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
