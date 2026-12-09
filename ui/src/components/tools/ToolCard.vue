<script setup>
import { ArrowTopRightOnSquareIcon } from '@heroicons/vue/20/solid';
import { computed } from 'vue';
import { useClock } from '../../composables/useClock.js';
import { useHud } from '../../composables/useHud.js';
import { BUSY_WORDS, useToolActions } from '../../composables/useToolActions.js';
import { bytes, percent, uptime } from '../../lib/format.js';
import Button from '../ui/Button.vue';
import CopyField from '../ui/CopyField.vue';
import Dropdown from '../ui/Dropdown.vue';
import DropdownItem from '../ui/DropdownItem.vue';
import Meter from '../ui/Meter.vue';
import Spinner from '../ui/Spinner.vue';
import StatusBadge from '../ui/StatusBadge.vue';

const props = defineProps({
  tool: { type: Object, required: true },
});
const emit = defineEmits(['open']);

const hud = useHud();
const now = useClock();
const act = useToolActions();

const job = computed(() => hud.jobFor(props.tool.id));
const busy = computed(() => Boolean(props.tool.busy));
const shownState = computed(() => (busy.value ? 'working' : props.tool.state));
const badgeLabel = computed(() => (busy.value ? (BUSY_WORDS[props.tool.busy] ?? 'Working') : ''));

const address = computed(() => props.tool.connect.find((entry) => !entry.secret && !entry.link));
const webUi = computed(() => props.tool.connect.find((entry) => entry.link));
const databaseCount = computed(() => hud.databases(props.tool.id).length);
const memoryShare = computed(() => {
  const memory = props.tool.memory;
  return memory?.used && memory?.limit ? memory.used / memory.limit : 0;
});
</script>

<template>
  <article class="flex flex-col rounded-lg border border-line bg-surface p-4">
    <header>
      <div class="flex items-center justify-between gap-3">
        <h3 class="min-w-0 font-semibold text-ink">
          <button type="button" class="rounded text-left hover:text-accent" @click="emit('open', 'connect')">
            {{ tool.name }}
          </button>
        </h3>
        <StatusBadge :state="shownState" :label="badgeLabel" />
      </div>
      <p class="mt-1 text-sm text-muted">{{ tool.summary }}</p>
    </header>

    <div class="mt-4 flex-1">
      <p v-if="busy" class="flex items-center gap-2 text-sm text-muted">
        <Spinner class="size-4 text-accent" />
        {{ job?.message || badgeLabel }}
      </p>

      <template v-else-if="tool.state === 'running' || tool.state === 'starting' || tool.state === 'unhealthy'">
        <CopyField v-if="address" :label="address.label" :value="address.value" />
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
      <span v-if="tool.state === 'unknown'" />
      <Button v-else-if="tool.state === 'absent'" variant="primary" size="sm" :disabled="busy" @click="act.start(tool)">
        Provision
      </Button>
      <Button v-else-if="tool.state === 'stopped'" variant="primary" size="sm" :disabled="busy" @click="act.start(tool)">
        Start
      </Button>
      <Button v-else-if="tool.state === 'running'" size="sm" :disabled="busy" @click="act.stop(tool)">Stop</Button>
      <Button v-else size="sm" :disabled="busy" @click="act.restart(tool)">Restart</Button>

      <Button v-if="tool.hasDatabases && tool.state === 'running'" size="sm" @click="emit('open', 'databases')">
        Databases
        <span class="rounded-full bg-sunken px-1.5 font-mono text-[11px] text-muted tabular-nums">{{ databaseCount }}</span>
      </Button>
      <a
        v-if="webUi && tool.state === 'running'"
        :href="webUi.value"
        target="_blank"
        rel="noreferrer"
        class="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-sm font-medium text-ink hover:border-muted"
      >
        {{ webUi.label }}
        <ArrowTopRightOnSquareIcon class="size-4 text-muted" />
      </a>

      <span class="flex-1" />

      <Dropdown :label="`More for ${tool.name}`">
        <DropdownItem @select="emit('open', 'connect')">How to connect</DropdownItem>
        <DropdownItem :disabled="tool.state === 'absent'" @select="emit('open', 'logs')">Logs</DropdownItem>
        <DropdownItem :disabled="busy || tool.state !== 'running'" @select="act.restart(tool)">Restart</DropdownItem>
        <DropdownItem :disabled="busy || tool.state === 'absent'" @select="act.remove(tool)">
          Remove, keep data
        </DropdownItem>
        <DropdownItem danger :disabled="busy" @select="act.purge(tool)">Delete with all data…</DropdownItem>
      </Dropdown>
    </footer>
  </article>
</template>
