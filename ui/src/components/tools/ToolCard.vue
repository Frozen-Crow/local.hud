<script setup>
import { computed } from 'vue';
import { useBrowse } from '../../composables/useBrowse.js';
import { useClock } from '../../composables/useClock.js';
import { useHud } from '../../composables/useHud.js';
import { useVersions } from '../../composables/useVersions.js';
import { bytes, percent, uptime } from '../../lib/format.js';
import { isUp, jobWord } from '../../lib/states.js';
import { alsoRunning, shownVersion } from '../../lib/versions.js';
import CopyField from '../ui/CopyField.vue';
import Meter from '../ui/Meter.vue';
import Spinner from '../ui/Spinner.vue';
import StatusBadge from '../ui/StatusBadge.vue';
import ToolButtons from './ToolButtons.vue';
import ToolLogo from './ToolLogo.vue';
import VersionSelect from './VersionSelect.vue';

/**
 * One tool, whatever number of versions it comes in. The card shows one
 * version at a time: everything on it, buttons included, is about that one.
 */
const props = defineProps({
  /** { kind, title, group, summary, versions } */
  card: { type: Object, required: true },
});
/** (id of the version shown, tab of the panel to open) */
const emit = defineEmits(['open']);

const hud = useHud();
const now = useClock();
const versions = useVersions();
const browse = useBrowse();

// What it speaks, in the page's words. Each one is a filter.
const speaks = computed(() => {
  const names = new Map((hud.taxonomy.value?.speaks ?? []).map((entry) => [entry.key, entry.name]));
  return props.card.speaks.map((key) => ({ key, name: names.get(key) ?? key }));
});

const tool = computed(() => shownVersion(props.card.versions, versions.picked(props.card.kind)));
const selected = computed({
  get: () => tool.value.id,
  set: (id) => versions.pick(props.card.kind, id),
});
const others = computed(() => alsoRunning(props.card.versions, tool.value));

const job = computed(() => hud.jobFor(tool.value.id));
const busy = computed(() => Boolean(tool.value.busy));
const shownState = computed(() => (busy.value ? 'working' : tool.value.state));
const badgeLabel = computed(() => jobWord(tool.value));

// Every address that can be shown as it is. Ones with a password are in the panel.
const addresses = computed(() => tool.value.connect.filter((entry) => !entry.secret));
const memoryShare = computed(() => {
  const memory = tool.value.memory;
  return memory?.used && memory?.limit ? memory.used / memory.limit : 0;
});
</script>

<template>
  <article class="flex flex-col rounded-lg border border-line bg-surface p-4">
    <header>
      <div class="flex items-start gap-3">
        <ToolLogo :title="card.title" :logo="card.logo" />
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 class="min-w-0 font-semibold text-ink">
              <button type="button" class="rounded text-left hover:text-accent" @click="emit('open', tool.id, 'connect')">
                {{ card.title }}
              </button>
            </h3>
            <VersionSelect v-if="tool.version !== null" v-model="selected" :title="card.title" :versions="card.versions" />
          </div>
          <StatusBadge class="mt-1.5" :state="shownState" :label="badgeLabel" />
        </div>
      </div>
      <p class="mt-3 text-sm text-muted">{{ card.summary }}</p>
      <ul class="mt-2 flex flex-wrap gap-1" aria-label="Speaks">
        <li v-for="entry in speaks" :key="entry.key">
          <button
            type="button"
            class="rounded px-1.5 py-0.5 font-mono text-[11px] hover:text-accent"
            :class="browse.has('speaks', entry.key) ? 'bg-accent-soft text-accent' : 'bg-sunken text-muted'"
            :aria-pressed="browse.has('speaks', entry.key)"
            :title="`Show only tools that speak ${entry.name}`"
            @click="browse.toggle('speaks', entry.key)"
          >
            {{ entry.name }}
          </button>
        </li>
      </ul>
      <!-- A version that is up must not be hidden behind the one that is shown. -->
      <p v-if="others.length" class="mt-1.5 text-xs text-muted">
        Also running:
        <template v-for="(other, index) in others" :key="other.id">
          <button
            type="button"
            class="rounded font-mono font-medium text-accent underline-offset-2 hover:underline"
            :aria-label="`Show ${other.name}`"
            @click="selected = other.id"
          >
            {{ other.version }}</button
          ><span v-if="index < others.length - 1">, </span>
        </template>
      </p>
    </header>

    <div class="mt-4 flex-1">
      <p v-if="busy" class="flex items-center gap-2 text-sm text-muted">
        <Spinner class="size-4 text-accent" />
        {{ job?.message || badgeLabel }}
      </p>

      <template v-else-if="isUp(tool.state)">
        <div class="space-y-2.5">
          <CopyField
            v-for="entry in addresses"
            :key="entry.label"
            :label="entry.label"
            :value="entry.value"
            :link="entry.link"
          />
        </div>
        <dl class="mt-3 grid grid-cols-3 gap-3 text-sm">
          <div>
            <dt class="font-mono text-[11px] tracking-wide text-muted uppercase">CPU</dt>
            <dd class="mt-0.5 text-ink tabular-nums">{{ tool.cpu === null ? '–' : percent(tool.cpu) }}</dd>
          </div>
          <div>
            <dt class="font-mono text-[11px] tracking-wide text-muted uppercase">Memory</dt>
            <dd class="mt-0.5 text-ink tabular-nums">{{ tool.memory?.used ? bytes(tool.memory.used) : '–' }}</dd>
          </div>
          <div>
            <dt class="font-mono text-[11px] tracking-wide text-muted uppercase">Up</dt>
            <dd class="mt-0.5 text-ink tabular-nums">{{ uptime(tool.startedAt, now) || '–' }}</dd>
          </div>
        </dl>
        <Meter
          class="mt-2"
          :value="memoryShare"
          :label="`${tool.name} memory, as a share of what Docker has`"
        />
      </template>

      <p v-else-if="tool.state === 'stopped'" class="text-sm text-muted">
        Stopped. Its data is kept and it uses no memory.
      </p>

      <p v-else-if="tool.state === 'unknown'" class="text-sm text-muted">
        Docker is not running, so there is nothing to show for it yet.
      </p>

      <p v-else class="text-sm text-muted">
        <code class="font-mono text-[13px]">{{ tool.image }}</code>
        <span v-if="!tool.imagePresent"> is downloaded on the first start.</span>
        <span v-else> is on this machine and starts in a few seconds.</span>
      </p>
    </div>

    <footer class="mt-4 flex items-center gap-2">
      <ToolButtons :tool="tool" surface="card" @open="(tab) => emit('open', tool.id, tab)" />
    </footer>
  </article>
</template>
