<script setup>
import { computed } from 'vue';
import { STATE_WORDS, jobWord } from '../../lib/states.js';
import Select from '../ui/Select.vue';
import StatusDot from '../ui/StatusDot.vue';

const props = defineProps({
  /** The tool's name without a version, e.g. MongoDB. */
  title: { type: String, required: true },
  /** Its versions, newest first. */
  versions: { type: Array, required: true },
});
/** The id of the version that is shown, e.g. mongo-7. */
const selected = defineModel({ type: String, required: true });

// Every version says how it is, so the list answers "which ones are running?".
const options = computed(() =>
  props.versions.map((version) => ({
    value: version.id,
    label: version.version,
    state: version.busy ? 'working' : version.state,
    word: jobWord(version) || STATE_WORDS[version.state],
  })),
);
</script>

<template>
  <!-- With one version there is nothing to choose, so it is plain text. -->
  <span
    v-if="versions.length === 1"
    class="flex h-7 items-center rounded-md border border-line px-2 font-mono text-xs font-medium text-muted"
    :title="`The catalog has one version of ${title}`"
  >
    {{ versions[0].version }}
  </span>
  <Select v-else v-model="selected" :options="options" :label="`${title} version`">
    <template #option="{ option }">
      <StatusDot :state="option.state" />
      <span class="font-mono font-medium">{{ option.label }}</span>
      <span class="flex-1 text-right text-xs whitespace-nowrap text-muted">{{ option.word }}</span>
    </template>
  </Select>
</template>
