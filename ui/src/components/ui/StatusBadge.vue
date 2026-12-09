<script setup>
import { computed } from 'vue';

const props = defineProps({
  /** running | starting | working | stopped | unhealthy | absent | unknown */
  state: { type: String, required: true },
  label: { type: String, default: '' },
});

// A state has a colour, a word and a shape: the dot is solid when the tool is
// up, hollow when it is not there, and pulses while something is in progress.
const STATES = {
  running: { word: 'Running', tone: 'text-ok bg-ok-soft', dot: 'bg-ok' },
  starting: { word: 'Starting', tone: 'text-accent bg-accent-soft', dot: 'bg-accent animate-pulse' },
  working: { word: 'Working', tone: 'text-accent bg-accent-soft', dot: 'bg-accent animate-pulse' },
  stopped: { word: 'Stopped', tone: 'text-warn bg-warn-soft', dot: 'bg-warn' },
  unhealthy: { word: 'Unhealthy', tone: 'text-bad bg-bad-soft', dot: 'bg-bad' },
  absent: { word: 'Not provisioned', tone: 'text-muted bg-sunken', dot: 'border border-muted' },
  unknown: { word: 'Unknown', tone: 'text-muted bg-sunken', dot: 'border border-muted' },
};

const look = computed(() => STATES[props.state] ?? STATES.absent);
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium tracking-wide whitespace-nowrap uppercase"
    :class="look.tone"
  >
    <span class="size-1.5 rounded-full" :class="look.dot" />
    {{ label || look.word }}
  </span>
</template>
