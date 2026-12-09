<script setup>
import { computed, ref, watch } from 'vue';
import Button from './Button.vue';
import Modal from './Modal.vue';
import TextInput from './TextInput.vue';

const props = defineProps({
  open: Boolean,
  title: { type: String, required: true },
  confirmLabel: { type: String, required: true },
  /** Makes the confirm button the danger colour. */
  danger: Boolean,
  /** For things that cannot be undone: the person has to type this first. */
  typeToConfirm: { type: String, default: '' },
});
const emit = defineEmits(['confirm', 'cancel']);

const typed = ref('');
watch(
  () => props.open,
  () => {
    typed.value = '';
  },
);
const ready = computed(() => !props.typeToConfirm || typed.value.trim() === props.typeToConfirm);

function confirm() {
  if (ready.value) emit('confirm');
}
</script>

<template>
  <Modal :open="open" :title="title" @close="$emit('cancel')">
    <slot />
    <form v-if="typeToConfirm" @submit.prevent="confirm">
      <TextInput v-model="typed" mono :label="`Type ${typeToConfirm} to confirm`" />
    </form>
    <template #actions>
      <Button variant="ghost" @click="$emit('cancel')">Cancel</Button>
      <Button :variant="danger ? 'danger' : 'primary'" :disabled="!ready" @click="confirm">
        {{ confirmLabel }}
      </Button>
    </template>
  </Modal>
</template>
