<script setup>
import { computed, ref } from 'vue';
import { useActions } from '../../composables/useActions.js';
import { databaseWords } from '../../lib/format.js';
import Button from '../ui/Button.vue';
import TextInput from '../ui/TextInput.vue';

const props = defineProps({
  tool: { type: Object, required: true },
});
const emit = defineEmits(['done']);

const actions = useActions();
const name = ref('');
const folder = ref('');
const sending = ref(false);

const words = computed(() => databaseWords(props.tool));
const login = computed(() => props.tool.databaseLogin !== false);
const valid = computed(() => /^[a-z0-9_]{1,63}$/.test(name.value));

async function submit() {
  if (!valid.value) return;
  sending.value = true;
  const result = await actions.createDatabase(props.tool.id, {
    name: name.value,
    folder: folder.value.trim() || undefined,
  });
  sending.value = false;
  if (result) {
    name.value = '';
    folder.value = '';
    emit('done');
  }
}
</script>

<template>
  <form class="space-y-3 rounded-md border border-line bg-surface p-4" @submit.prevent="submit">
    <TextInput
      v-model="name"
      mono
      :label="`${words.One} name`"
      placeholder="site_a"
      :hint="login ? 'Lowercase letters, digits and underscores. Its login gets the same name.' : 'Lowercase letters, digits and underscores.'"
    />
    <TextInput
      v-model="folder"
      mono
      label="Project data folder (optional)"
      placeholder="~/Projects/site-a/.hud"
      :hint="login ? 'Where its login and saved copy are kept. Left empty, hud keeps them in its own home.' : `The folder it belongs to, where its settings are written. Left empty, hud keeps them in its own home.`"
    />
    <div class="flex justify-end gap-2">
      <Button variant="ghost" size="sm" @click="emit('done')">Cancel</Button>
      <Button type="submit" variant="primary" size="sm" :busy="sending" :disabled="!valid">Create {{ words.one }}</Button>
    </div>
  </form>
</template>
