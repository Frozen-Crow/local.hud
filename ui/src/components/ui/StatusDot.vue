<script setup>
defineProps({
  /** running | starting | working | stopped | unhealthy | absent | unknown */
  state: { type: String, required: true },
});

// A state has a shape as well as a colour: the dot is solid when the tool is
// up, hollow when it is not there, and pulses while something is in progress.
const DOTS = {
  running: 'bg-ok',
  starting: 'bg-accent animate-pulse',
  working: 'bg-accent animate-pulse',
  stopped: 'bg-warn',
  unhealthy: 'bg-bad',
  absent: 'border border-muted',
  unknown: 'border border-muted',
};
</script>

<template>
  <span class="size-1.5 shrink-0 rounded-full" :class="DOTS[state] ?? DOTS.absent" aria-hidden="true" />
</template>
