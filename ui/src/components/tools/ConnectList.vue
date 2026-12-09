<script setup>
import { useActions } from '../../composables/useActions.js';
import CopyField from '../ui/CopyField.vue';

const props = defineProps({
  tool: { type: Object, required: true },
});

const actions = useActions();

/** A password is fetched from the running tool at the moment it is copied. */
function resolver(entry) {
  if (!entry.secret) return null;
  return async () => {
    const result = await actions.connect(props.tool.id);
    return result?.connect.find((found) => found.label === entry.label)?.value ?? null;
  };
}
</script>

<template>
  <div class="space-y-3">
    <CopyField
      v-for="entry in tool.connect"
      :key="entry.label"
      :label="entry.label"
      :value="entry.value"
      :link="entry.link"
      :resolve="resolver(entry)"
    />
    <p v-if="tool.connect.some((entry) => entry.secret)" class="text-xs text-muted">
      The password is hidden here. Copying fills it in, read from the running {{ tool.name }}.
    </p>
  </div>
</template>
