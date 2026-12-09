<script setup lang="ts">
const { repoUrl } = useRuntimeConfig().public;
const k = (s: string) => `<span class="text-accent">${s}</span>`;
const v = (s: string) => `<span class="text-ok">${s}</span>`;
const YAML = `<span class="text-muted"># catalog/redis.yaml</span>
${k('name:')} Redis
${k('summary:')} One shared server with 64 numbered databases.
${k('category:')} caches
${k('speaks:')} [redis]
${k('for:')} [caching, sessions, queues, pub-sub]
${k('versions:')} [${v('"8"')}, ${v('"7"')}]
${k('image:')} redis:{{version}}-alpine
${k('ports:')}
  ${k('redis:')} <span class="text-amber">6300</span>
${k('volumes:')}
  ${k('data:')} /data
${k('connect:')}
  - ${k('label:')} URL
    ${k('value:')} ${v('"redis://{{host}}:{{port}}/0"')}`;
</script>

<template>
  <MarketingSection id="open-source">
    <!-- Grid children get min-w-0, so a long command scrolls in its box instead of widening the page. -->
    <div class="grid items-start gap-14 lg:grid-cols-2">
      <div class="min-w-0">
        <MarketingSectionHeading eyebrow="Open source" title="Missing a tool? It's one YAML file.">
          Every tool in the catalog is a file in <code class="font-mono text-ink">catalog/</code>: its image, ports, volumes, versions and the addresses it shows. Add one, run <code class="font-mono text-ink">npm test</code>, and open a pull request. There's no code to write.
        </MarketingSectionHeading>
        <div class="mt-8 flex flex-wrap gap-3">
          <UiButton :href="`${repoUrl}/blob/main/catalog/README.md`" variant="primary" size="lg">Add a tool</UiButton>
          <UiButton :href="`${repoUrl}/blob/main/CONTRIBUTING.md`" size="lg">Contributing guide</UiButton>
          <UiButton :href="`${repoUrl}/issues/new`" variant="ghost" size="lg">Ask for a tool</UiButton>
        </div>
      </div>
      <UiCodeBlock title="catalog/redis.yaml" :html="YAML" />
    </div>
  </MarketingSection>
</template>
