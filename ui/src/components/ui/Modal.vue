<script setup>
import { Dialog, DialogPanel, DialogTitle, TransitionChild, TransitionRoot } from '@headlessui/vue';

defineProps({
  open: Boolean,
  title: { type: String, required: true },
});
defineEmits(['close']);
</script>

<template>
  <TransitionRoot :show="open" as="template">
    <Dialog class="relative z-40" @close="$emit('close')">
      <TransitionChild
        as="template"
        enter="duration-150 ease-out"
        enter-from="opacity-0"
        leave="duration-100 ease-in"
        leave-to="opacity-0"
      >
        <div class="fixed inset-0 bg-ink/40" aria-hidden="true" />
      </TransitionChild>

      <div class="fixed inset-0 grid place-items-center overflow-y-auto p-4">
        <TransitionChild
          as="template"
          enter="duration-150 ease-out"
          enter-from="opacity-0 scale-95"
          leave="duration-100 ease-in"
          leave-to="opacity-0 scale-95"
        >
          <DialogPanel class="w-full max-w-md rounded-lg border border-line bg-surface p-5 shadow-xl">
            <DialogTitle class="text-base font-semibold text-ink">{{ title }}</DialogTitle>
            <div class="mt-3 space-y-3 text-sm text-ink">
              <slot />
            </div>
            <div class="mt-5 flex justify-end gap-2">
              <slot name="actions" />
            </div>
          </DialogPanel>
        </TransitionChild>
      </div>
    </Dialog>
  </TransitionRoot>
</template>
