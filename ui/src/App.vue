<script setup>
import { useRoute } from './composables/useRoute.js';
import DocsView from './views/DocsView.vue';
import HudView from './views/HudView.vue';

const { route } = useRoute();
</script>

<template>
  <DocsView v-if="route.view === 'docs'" />
  <HudView v-else />
</template>
