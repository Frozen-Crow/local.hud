<script setup lang="ts">
/** A shell command with a button that copies it. */
const props = withDefaults(defineProps<{ command: string; size?: 'md' | 'sm' }>(), { size: 'md' });

const code = ref<HTMLElement | null>(null);
const label = ref('Copy');
let reset: ReturnType<typeof setTimeout> | undefined;

async function copy() {
  try {
    await navigator.clipboard.writeText(props.command);
    label.value = 'Copied';
  } catch {
    // Where the clipboard is refused, select the command so it can be copied by hand.
    const range = document.createRange();
    if (code.value) range.selectNodeContents(code.value);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
    label.value = 'Selected';
  }
  clearTimeout(reset);
  reset = setTimeout(() => (label.value = 'Copy'), 1600);
}
</script>

<template>
  <div
    class="inline-flex max-w-full items-center gap-3 rounded-xl border border-line bg-panel py-1.5 pr-1.5 pl-4"
    :class="size === 'sm' ? 'text-[13px]' : 'text-[15px]'"
  >
    <code ref="code" class="min-w-0 flex-1 overflow-x-auto font-mono whitespace-nowrap text-ink"><span class="text-accent select-none">$ </span>{{ command }}</code>
    <button
      type="button"
      class="h-8 shrink-0 rounded-lg border border-line bg-panel-2 px-3 text-[13px] font-medium text-ink transition-colors hover:border-muted"
      :aria-label="`Copy: ${command}`"
      @click="copy"
    >
      <span aria-live="polite">{{ label }}</span>
    </button>
  </div>
</template>
