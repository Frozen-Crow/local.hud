<script setup>
import { CheckCircleIcon, XCircleIcon } from '@heroicons/vue/20/solid';
import { computed } from 'vue';
import { useClock } from '../../composables/useClock.js';
import { useHud } from '../../composables/useHud.js';
import { ago } from '../../lib/format.js';
import Spinner from '../ui/Spinner.vue';

const { jobs } = useHud();
const now = useClock();
const shown = computed(() => jobs.value.slice(0, 8));
</script>

<template>
  <section aria-labelledby="activity-heading">
    <h2 id="activity-heading" class="font-mono text-xs font-medium tracking-widest text-muted uppercase">Activity</h2>
    <p v-if="shown.length === 0" class="mt-3 text-sm text-muted">
      Nothing has been asked of the HUD since it started. What you provision, stop or save shows up here.
    </p>
    <ol v-else class="mt-3 divide-y divide-line rounded-lg border border-line bg-surface">
      <li v-for="job in shown" :key="job.id" class="flex items-start gap-3 px-4 py-2.5 text-sm">
        <Spinner v-if="job.status === 'running'" class="mt-0.5 size-4 shrink-0 text-accent" />
        <CheckCircleIcon v-else-if="job.status === 'done'" class="mt-0.5 size-4 shrink-0 text-ok" />
        <XCircleIcon v-else class="mt-0.5 size-4 shrink-0 text-bad" />
        <div class="min-w-0 flex-1">
          <span class="font-medium text-ink">{{ job.title }}</span>
          <span v-if="job.message" class="ml-2 break-words" :class="job.status === 'failed' ? 'text-bad' : 'text-muted'">
            {{ job.message }}
          </span>
        </div>
        <time class="shrink-0 text-xs text-muted tabular-nums">{{ ago(job.finishedAt ?? job.startedAt, now) }}</time>
      </li>
    </ol>
  </section>
</template>
