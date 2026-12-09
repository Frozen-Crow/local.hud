<script setup>
import { computed } from 'vue';
import { useActions } from '../../composables/useActions.js';
import { useHud } from '../../composables/useHud.js';
import Button from '../ui/Button.vue';

const { docker, jobFor } = useHud();
const actions = useActions();
const starting = computed(() => jobFor('docker'));
</script>

<template>
  <section class="rounded-lg border border-bad bg-bad-soft p-5" role="alert">
    <h2 class="font-semibold text-ink">{{ docker?.error ?? 'Docker is not answering' }}</h2>
    <p class="mt-1 max-w-prose text-sm text-ink">
      Every tool on the plane is a Docker container, so nothing can be shown or started until Docker is up. Your data
      is safe in the meantime: it lives in Docker volumes and in each project's own folder.
    </p>
    <div class="mt-4 flex items-center gap-3">
      <Button
        v-if="docker?.canStart"
        variant="primary"
        :busy="Boolean(starting)"
        @click="actions.startDocker()"
      >
        Start Docker Desktop
      </Button>
      <p class="text-sm text-muted">
        {{ starting ? starting.message || 'Opening Docker Desktop' : 'This page updates by itself once Docker answers.' }}
      </p>
    </div>
  </section>
</template>
