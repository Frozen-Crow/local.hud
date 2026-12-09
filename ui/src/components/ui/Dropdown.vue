<script setup>
import { Menu, MenuButton, MenuItems } from '@headlessui/vue';
import { EllipsisHorizontalIcon } from '@heroicons/vue/20/solid';

defineProps({
  /** What the button does, for people who cannot see the icon. */
  label: { type: String, required: true },
});
</script>

<template>
  <Menu as="div" class="relative">
    <MenuButton
      class="grid size-8 place-items-center rounded-md border border-line bg-surface text-muted hover:border-muted hover:text-ink"
      :aria-label="label"
      :title="label"
    >
      <EllipsisHorizontalIcon class="size-5" />
    </MenuButton>
    <transition
      enter-active-class="transition duration-100 ease-out"
      enter-from-class="scale-95 opacity-0"
      leave-active-class="transition duration-75 ease-in"
      leave-to-class="scale-95 opacity-0"
    >
      <MenuItems
        class="absolute right-0 z-20 mt-1 w-56 origin-top-right rounded-md border border-line bg-surface p-1 shadow-lg focus:outline-none"
      >
        <slot />
      </MenuItems>
    </transition>
  </Menu>
</template>
