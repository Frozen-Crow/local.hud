<script setup lang="ts">
import catalog from '~/data/catalog.json';

const asset = useAsset();

// Tools under their categories, in the catalog's own order.
const groups = computed(() =>
  catalog.categories
    .map((name) => ({ name, tools: catalog.tools.filter((tool) => tool.category === name) }))
    .filter((group) => group.tools.length > 0),
);
</script>

<template>
  <MarketingSection id="tools">
    <MarketingSectionHeading eyebrow="The catalog" :title="`${catalog.counts.tools} tools. ${catalog.counts.versions} versions. One file each.`">
      Run <code class="rounded-md border border-line bg-panel px-1.5 font-mono text-[0.88em] text-ink">hud sync</code>, or press Sync catalog in the HUD, to get tools added on GitHub since your version, without reinstalling.
    </MarketingSectionHeading>
    <div v-for="group in groups" :key="group.name" class="mt-10">
      <h3 class="font-mono text-[13px] font-semibold tracking-[0.14em] text-muted uppercase">{{ group.name }}</h3>
      <ul class="mt-3 grid grid-cols-[repeat(auto-fill,minmax(min(100%,204px),1fr))] gap-3">
        <li v-for="tool in group.tools" :key="tool.kind" class="flex min-w-0 items-center gap-3.5 rounded-xl border border-line bg-panel px-4 py-3.5" :title="tool.summary">
          <span class="grid size-10 shrink-0 place-items-center rounded-lg bg-white font-mono font-bold text-slate-600">
            <img v-if="tool.logo" :src="asset(tool.logo)" alt="" class="size-6" width="24" height="24" loading="lazy" />
            <template v-else>{{ tool.name[0] }}</template>
          </span>
          <span class="min-w-0">
            <span class="block text-[15px] font-semibold text-ink">{{ tool.name }}</span>
            <span class="block truncate font-mono text-xs text-muted">{{ tool.versions.length ? `versions ${tool.versions.join(', ')}` : 'one instance' }}</span>
          </span>
        </li>
      </ul>
    </div>
  </MarketingSection>
</template>
