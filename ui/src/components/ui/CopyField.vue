<script setup>
import { ArrowTopRightOnSquareIcon, ClipboardIcon } from '@heroicons/vue/20/solid';
import { useClipboard } from '../../composables/useClipboard.js';

const props = defineProps({
  label: { type: String, required: true },
  /** What is shown. For a secret this is the masked form. */
  value: { type: String, required: true },
  /** Show an "open" link beside the copy button. */
  link: Boolean,
  /**
   * For a value the page does not hold (a password): called on copy and must
   * resolve to the full text, or to null when it cannot be had.
   */
  resolve: { type: Function, default: null },
});

const { copy } = useClipboard();

async function onCopy() {
  const text = props.resolve ? await props.resolve() : props.value;
  if (text) await copy(text, `${props.label} copied`);
}
</script>

<template>
  <div class="min-w-0">
    <div class="font-mono text-[11px] tracking-wide text-muted uppercase">{{ label }}</div>
    <div class="mt-1 flex items-center gap-1 rounded-md border border-line bg-sunken py-1 pr-1 pl-3">
      <code class="min-w-0 flex-1 truncate font-mono text-xs text-ink select-all" :title="value">{{ value }}</code>
      <a
        v-if="link"
        :href="value"
        target="_blank"
        rel="noreferrer"
        class="grid size-7 shrink-0 place-items-center rounded text-muted hover:bg-surface hover:text-ink"
        :aria-label="`Open ${label}`"
        :title="`Open ${label}`"
      >
        <ArrowTopRightOnSquareIcon class="size-4" />
      </a>
      <button
        type="button"
        class="grid size-7 shrink-0 place-items-center rounded text-muted hover:bg-surface hover:text-ink"
        :aria-label="`Copy ${label}`"
        :title="`Copy ${label}`"
        @click="onCopy"
      >
        <ClipboardIcon class="size-4" />
      </button>
    </div>
  </div>
</template>
