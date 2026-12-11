<script setup>
import { computed } from 'vue';
import { useHud } from '../../composables/useHud.js';
import { useToolActions } from '../../composables/useToolActions.js';
import { buttonsFor } from '../../lib/buttons.js';
import { databaseWords } from '../../lib/format.js';
import Button from '../ui/Button.vue';
import Dropdown from '../ui/Dropdown.vue';
import DropdownItem from '../ui/DropdownItem.vue';

/**
 * The buttons of one version of a tool, for the card or for the panel.
 * Which ones there are, and when, is decided in lib/buttons.js.
 */
const props = defineProps({
  tool: { type: Object, required: true },
  /** card | panel */
  surface: { type: String, required: true },
});
const emit = defineEmits(['open']);

const hud = useHud();
const act = useToolActions();

const buttons = computed(() => buttonsFor(props.tool, props.surface));
// The Databases button carries the tool's own word for them: Namespaces for Temporal.
const labelOf = (button) => (button.id === 'databases' ? databaseWords(props.tool).Many : button.label);
const main = computed(() => buttons.value.filter((button) => button.slot === 'main'));
const menu = computed(() => buttons.value.filter((button) => button.slot === 'menu'));

function press(button) {
  if (button.opens) emit('open', button.opens);
  else act[button.run](props.tool);
}
</script>

<template>
  <Button
    v-for="button in main"
    :key="button.id"
    size="sm"
    :variant="button.primary ? 'primary' : 'secondary'"
    :disabled="!button.enabled"
    @click="press(button)"
  >
    {{ labelOf(button) }}
    <span
      v-if="button.id === 'databases'"
      class="rounded-full bg-sunken px-1.5 font-mono text-[11px] text-muted tabular-nums"
    >
      {{ hud.databases(tool.id).length }}
    </span>
  </Button>
  <span v-if="surface === 'card'" class="flex-1" />
  <Dropdown v-if="menu.length" :label="`More for ${tool.name}`">
    <DropdownItem
      v-for="button in menu"
      :key="button.id"
      :danger="button.danger"
      :disabled="!button.enabled"
      @select="press(button)"
    >
      {{ labelOf(button) }}
    </DropdownItem>
  </Dropdown>
</template>
