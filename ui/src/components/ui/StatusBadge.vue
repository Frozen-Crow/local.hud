<script setup>
import { computed } from 'vue';
import { STATE_WORDS } from '../../lib/states.js';
import StatusDot from './StatusDot.vue';

const props = defineProps({
  /** running | starting | working | stopped | unhealthy | absent | unknown */
  state: { type: String, required: true },
  /** Shown in place of the state's own word. */
  label: { type: String, default: '' },
});

const TONES = {
  running: 'text-ok bg-ok-soft',
  starting: 'text-accent bg-accent-soft',
  working: 'text-accent bg-accent-soft',
  stopped: 'text-warn bg-warn-soft',
  unhealthy: 'text-bad bg-bad-soft',
  absent: 'text-muted bg-sunken',
  unknown: 'text-muted bg-sunken',
};

const word = computed(() => props.label || STATE_WORDS[props.state] || 'Working');
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium tracking-wide whitespace-nowrap uppercase"
    :class="TONES[state] ?? TONES.absent"
  >
    <StatusDot :state="state" />
    {{ word }}
  </span>
</template>
