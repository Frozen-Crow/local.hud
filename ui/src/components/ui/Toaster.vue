<script setup>
import { CheckCircleIcon, ExclamationTriangleIcon, XMarkIcon } from '@heroicons/vue/20/solid';
import { useToasts } from '../../composables/useToasts.js';

const { toasts, dismiss } = useToasts();
</script>

<template>
  <div class="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2" aria-live="polite">
    <transition-group
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="translate-y-2 opacity-0"
      leave-active-class="transition duration-100 ease-in"
      leave-to-class="opacity-0"
    >
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="pointer-events-auto flex items-start gap-2.5 rounded-md border bg-surface p-3 text-sm shadow-lg"
        :class="toast.kind === 'error' ? 'border-bad' : 'border-line'"
        :role="toast.kind === 'error' ? 'alert' : 'status'"
      >
        <ExclamationTriangleIcon v-if="toast.kind === 'error'" class="mt-0.5 size-4 shrink-0 text-bad" />
        <CheckCircleIcon v-else class="mt-0.5 size-4 shrink-0 text-ok" />
        <div class="min-w-0 flex-1">
          <p class="break-words text-ink">{{ toast.message }}</p>
          <p v-if="toast.hint" class="mt-0.5 break-words text-muted">{{ toast.hint }}</p>
        </div>
        <button
          type="button"
          class="grid size-6 shrink-0 place-items-center rounded text-muted hover:bg-sunken hover:text-ink"
          aria-label="Dismiss"
          @click="dismiss(toast.id)"
        >
          <XMarkIcon class="size-4" />
        </button>
      </div>
    </transition-group>
  </div>
</template>
