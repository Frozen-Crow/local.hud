<script setup>
import { ClipboardIcon } from '@heroicons/vue/20/solid';
import { computed } from 'vue';
import { useClipboard } from '../../composables/useClipboard.js';
import { useHud } from '../../composables/useHud.js';

/**
 * How a project uses a tool: the `usage` section of its catalog file, already
 * filled in for this version by the server.
 */
defineProps({
  tool: { type: Object, required: true },
});

const { state } = useHud();
const { copy } = useClipboard();

const plane = computed(() => state.value?.plane.name ?? 'hud');
</script>

<template>
  <section v-if="tool.usage">
    <h3 class="text-sm font-semibold text-ink">Use it from a project</h3>
    <p class="mt-1 text-sm text-muted">{{ tool.usage.intro }}</p>
    <div class="mt-2 overflow-hidden rounded-md border border-line bg-sunken">
      <div class="flex items-center justify-between border-b border-line py-1 pr-1 pl-3">
        <span class="font-mono text-[11px] tracking-wide text-muted uppercase">compose.yaml</span>
        <button
          type="button"
          class="grid size-7 place-items-center rounded text-muted hover:bg-surface hover:text-ink"
          aria-label="Copy the compose example"
          title="Copy"
          @click="copy(tool.usage.compose, 'Example copied')"
        >
          <ClipboardIcon class="size-4" />
        </button>
      </div>
      <pre class="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-ink">{{ tool.usage.compose }}</pre>
    </div>
    <p class="mt-2 text-xs text-muted">
      The same address works from a container on the {{ plane }} network and from an app run directly on this machine.
    </p>
  </section>
</template>
