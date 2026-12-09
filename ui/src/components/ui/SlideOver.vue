<script setup>
import { Dialog, DialogPanel, DialogTitle, TransitionChild, TransitionRoot } from '@headlessui/vue';
import { XMarkIcon } from '@heroicons/vue/20/solid';
import { ref } from 'vue';
import ConfirmHost from './ConfirmHost.vue';

defineProps({
  open: Boolean,
  title: { type: String, required: true },
});
defineEmits(['close']);

// Opening the panel puts focus on Close, never on an action.
const closeButton = ref(null);
</script>

<template>
  <TransitionRoot :show="open" as="template">
    <Dialog class="relative z-30" :initial-focus="closeButton" @close="$emit('close')">
      <TransitionChild
        as="template"
        enter="duration-200 ease-out"
        enter-from="opacity-0"
        leave="duration-150 ease-in"
        leave-to="opacity-0"
      >
        <div class="fixed inset-0 bg-ink/30" aria-hidden="true" />
      </TransitionChild>

      <div class="fixed inset-y-0 right-0 flex w-full max-w-2xl">
        <TransitionChild
          as="template"
          enter="duration-200 ease-out"
          enter-from="translate-x-full"
          leave="duration-150 ease-in"
          leave-to="translate-x-full"
        >
          <DialogPanel class="flex w-full flex-col border-l border-line bg-bg shadow-2xl">
            <header class="flex items-start gap-3 border-b border-line bg-surface px-5 py-4">
              <div class="min-w-0 flex-1">
                <DialogTitle class="text-lg font-semibold text-ink">{{ title }}</DialogTitle>
                <slot name="subtitle" />
              </div>
              <button
                ref="closeButton"
                type="button"
                class="grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-sunken hover:text-ink"
                aria-label="Close"
                @click="$emit('close')"
              >
                <XMarkIcon class="size-5" />
              </button>
            </header>
            <div class="min-h-0 flex-1 overflow-y-auto">
              <slot />
            </div>
            <!-- Questions asked while this panel is open have to be nested in it. -->
            <ConfirmHost />
          </DialogPanel>
        </TransitionChild>
      </div>
    </Dialog>
  </TransitionRoot>
</template>
