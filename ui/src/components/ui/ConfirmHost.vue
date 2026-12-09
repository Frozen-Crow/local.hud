<script setup>
import { computed, ref, watch } from 'vue';
import { useConfirmHost } from '../../composables/useConfirm.js';
import ConfirmDialog from './ConfirmDialog.vue';

const { pending, answer, isActive } = useConfirmHost();

const open = computed(() => Boolean(pending.value) && isActive());

// The dialog keeps showing the last question while it animates out.
const shown = ref(null);
watch(pending, (question) => {
  if (question) shown.value = question;
});
</script>

<template>
  <ConfirmDialog
    :open="open"
    :title="shown?.title ?? ''"
    :confirm-label="shown?.confirmLabel ?? 'OK'"
    :danger="shown?.danger"
    :type-to-confirm="shown?.typeToConfirm ?? ''"
    @confirm="answer(true)"
    @cancel="answer(false)"
  >
    <p v-for="(line, index) in shown?.body ?? []" :key="index" :class="index === 0 ? 'text-ink' : 'text-muted'">
      {{ line }}
    </p>
  </ConfirmDialog>
</template>
