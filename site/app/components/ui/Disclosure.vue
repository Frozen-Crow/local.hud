<script setup lang="ts">
import { Disclosure, DisclosureButton, DisclosurePanel } from '@headlessui/vue';
import { ChevronDownIcon } from '@heroicons/vue/20/solid';

/** A question that opens to its answer. */
defineProps<{ title: string }>();
</script>

<template>
  <Disclosure v-slot="{ open }" as="div" class="border-b border-line">
    <DisclosureButton class="flex w-full items-center justify-between gap-6 py-5 text-left text-[17px] font-semibold text-ink">
      {{ title }}
      <ChevronDownIcon class="size-5 shrink-0 text-muted transition-transform" :class="open ? 'rotate-180' : ''" aria-hidden="true" />
    </DisclosureButton>
    <DisclosurePanel class="pb-5 text-body">
      <slot />
    </DisclosurePanel>
  </Disclosure>
</template>
