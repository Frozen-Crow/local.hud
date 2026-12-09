<script setup lang="ts">
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/vue';
import { Bars3Icon, XMarkIcon } from '@heroicons/vue/20/solid';

/** The section links, for screens too narrow to show them in the header. */
defineProps<{ links: { label: string; href: string }[] }>();
</script>

<template>
  <Popover v-slot="{ open, close }" class="md:hidden">
    <PopoverButton class="grid size-10 place-items-center rounded-xl border border-line bg-panel text-ink" :aria-label="open ? 'Close the menu' : 'Open the menu'">
      <XMarkIcon v-if="open" class="size-5" aria-hidden="true" />
      <Bars3Icon v-else class="size-5" aria-hidden="true" />
    </PopoverButton>
    <transition enter-active-class="transition duration-150 ease-out" enter-from-class="-translate-y-2 opacity-0" leave-active-class="transition duration-100 ease-in" leave-to-class="-translate-y-2 opacity-0">
      <PopoverPanel class="absolute inset-x-0 top-full border-b border-line bg-void px-5 pb-5 shadow-[0_30px_60px_-20px_#000]">
        <nav class="grid gap-1 pt-2" aria-label="Sections">
          <a v-for="link in links" :key="link.href" :href="link.href" class="rounded-lg px-3 py-3 text-base font-medium text-body hover:bg-panel hover:text-ink" @click="close()">{{ link.label }}</a>
        </nav>
        <div class="mt-3 flex gap-2"><slot /></div>
      </PopoverPanel>
    </transition>
  </Popover>
</template>
