<script setup lang="ts">
import { AGENT_SETUP, MCP_TOOLS } from '~/data/site';

// A config file, coloured the way the other code on the page is.
const highlight = (value: object) =>
  JSON.stringify(value, null, 2)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/"([^"]+)":/g, '<span class="text-accent">"$1"</span>:')
    .replace(/: "([^"]*)"/g, ': <span class="text-ok">"$1"</span>')
    .replace(/^(\s*)"([^"]*)"(,?)$/gm, '$1<span class="text-ok">"$2"</span>$3');

const tabs = AGENT_SETUP.map(({ key, label }) => ({ key, label }));
</script>

<template>
  <MarketingSection id="agents">
    <!-- Grid children get min-w-0, so a long command scrolls in its box instead of widening the page. -->
    <div class="grid items-start gap-14 lg:grid-cols-2">
      <div class="min-w-0">
        <MarketingSectionHeading eyebrow="For your agent" title="Your coding agent can drive it too.">
          <code class="font-mono text-ink">hud mcp</code> is a standard MCP server, so any agent that speaks MCP can use it. It can see what runs, start the tool a project needs, read its logs, and write the project's <code class="font-mono text-ink">compose.yaml</code> with the right addresses. Everything it does shows up in the HUD's activity.
        </MarketingSectionHeading>
        <div class="mt-8">
          <UiTabs :tabs="tabs" label="Add local.hud to your agent">
            <template v-for="setup in AGENT_SETUP" :key="setup.key" #[setup.key]>
              <UiCopyCommand v-if="setup.command" :command="setup.command" size="sm" />
              <UiCodeBlock v-else :title="setup.file" :html="highlight(setup.json!)" />
            </template>
          </UiTabs>
        </div>
        <p class="mt-4 text-sm text-muted">Deleting data and reading admin passwords stay with you, on the page.</p>
      </div>
      <div class="min-w-0">
        <p class="font-mono text-[13px] font-semibold tracking-[0.14em] text-muted uppercase">15 tools for your agent</p>
        <ul class="mt-3 grid grid-cols-[repeat(auto-fill,minmax(min(100%,180px),1fr))] gap-2.5">
          <li v-for="name in MCP_TOOLS" :key="name" class="rounded-xl border border-accent/30 bg-accent-soft/40 px-4 py-3 font-mono text-sm font-semibold text-accent-2">{{ name }}</li>
        </ul>
      </div>
    </div>
  </MarketingSection>
</template>
