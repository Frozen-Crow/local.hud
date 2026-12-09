<script setup>
import { Listbox, ListboxButton, ListboxLabel, ListboxOption, ListboxOptions } from '@headlessui/vue';
import { CheckIcon, ChevronUpDownIcon } from '@heroicons/vue/20/solid';
import { computed } from 'vue';

const props = defineProps({
  /** [{ value, label }]. Anything else on an option is there for the `option` slot. */
  options: { type: Array, required: true },
  /** What is being chosen, for people who cannot see where the control sits. */
  label: { type: String, required: true },
  /** sm: beside a title, in the mono face. md: in a row of form controls. */
  size: { type: String, default: 'sm' },
});

const SIZES = {
  sm: 'h-7 gap-1 pr-1 pl-2 font-mono text-xs',
  md: 'h-9 gap-2 pr-2 pl-3 text-sm',
};
const selected = defineModel({ type: [String, Number], required: true });

const current = computed(() => props.options.find((option) => option.value === selected.value));
</script>

<template>
  <Listbox v-model="selected" as="div" class="relative">
    <ListboxLabel as="span" class="sr-only">{{ label }}</ListboxLabel>
    <ListboxButton
      class="flex items-center rounded-md border border-line bg-surface font-medium whitespace-nowrap text-ink hover:border-muted"
      :class="SIZES[size]"
    >
      {{ current?.label }}
      <ChevronUpDownIcon class="size-4 text-muted" aria-hidden="true" />
    </ListboxButton>
    <transition
      enter-active-class="transition duration-100 ease-out"
      enter-from-class="scale-95 opacity-0"
      leave-active-class="transition duration-75 ease-in"
      leave-to-class="scale-95 opacity-0"
    >
      <ListboxOptions
        class="absolute left-0 z-20 mt-1 min-w-48 origin-top-left rounded-md border border-line bg-surface p-1 shadow-lg focus:outline-none"
      >
        <ListboxOption
          v-for="option in options"
          :key="option.value"
          v-slot="{ active, selected: chosen }"
          :value="option.value"
          as="template"
        >
          <li
            class="flex cursor-default items-center gap-2 rounded px-2.5 py-1.5 text-sm text-ink"
            :class="active ? 'bg-sunken' : ''"
          >
            <slot name="option" :option="option">{{ option.label }}</slot>
            <CheckIcon class="size-4 shrink-0 text-accent" :class="chosen ? '' : 'invisible'" aria-hidden="true" />
          </li>
        </ListboxOption>
      </ListboxOptions>
    </transition>
  </Listbox>
</template>
