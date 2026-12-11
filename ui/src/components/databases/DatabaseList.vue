<script setup>
import { ClipboardIcon } from '@heroicons/vue/20/solid';
import { computed, ref } from 'vue';
import { useActions } from '../../composables/useActions.js';
import { useClipboard } from '../../composables/useClipboard.js';
import { useClock } from '../../composables/useClock.js';
import { useConfirm } from '../../composables/useConfirm.js';
import { useHud } from '../../composables/useHud.js';
import { ago, bytes, count, databaseWords, shortPath } from '../../lib/format.js';
import Button from '../ui/Button.vue';
import Dropdown from '../ui/Dropdown.vue';
import DropdownItem from '../ui/DropdownItem.vue';
import NewDatabaseForm from './NewDatabaseForm.vue';

const props = defineProps({
  tool: { type: Object, required: true },
});

const hud = useHud();
const actions = useActions();
const { copy } = useClipboard();
const { confirm } = useConfirm();
const now = useClock();

const creating = ref(false);
const words = computed(() => databaseWords(props.tool));
// A tool without logins (Temporal) has settings to copy rather than a secret connection string.
const login = computed(() => props.tool.databaseLogin !== false);
const saves = computed(() => props.tool.databaseSaves !== false);
const databases = computed(() => hud.databases(props.tool.id));
const running = computed(() => props.tool.state === 'running');
const busy = computed(() => Boolean(props.tool.busy));

async function copyUri(database) {
  const result = await actions.databaseUri(props.tool.id, database.name);
  if (result) await copy(result.uri, `${login.value ? 'Connection string' : 'Settings'} for ${database.name} copied`);
}

async function remove(database) {
  const { one } = words.value;
  const yes = await confirm({
    title: `Delete ${one} ${database.name}?`,
    body: [
      login.value
        ? `This drops ${database.name} and its login from ${props.tool.name}. It cannot be undone.`
        : `This deletes ${database.name} and everything in it from ${props.tool.name}. It cannot be undone.`,
      !saves.value
        ? `${props.tool.title} keeps no saved copies, so it will be gone.`
        : database.savedAt
          ? `The copy saved in ${database.folder} is not touched, and is loaded again the next time the project comes up.`
          : 'It has no saved copy, so its data will be gone.',
    ],
    confirmLabel: `Delete ${one}`,
    danger: true,
    typeToConfirm: database.name,
  });
  if (yes) await actions.removeDatabase(props.tool.id, database.name);
}
</script>

<template>
  <div>
    <div class="flex items-center gap-3">
      <p class="flex-1 text-sm text-muted">
        <template v-if="login">One {{ words.one }} per project, each with a login that can use nothing else on this server.</template>
        <template v-else>One {{ words.one }} per project. {{ tool.title }} has no logins: a {{ words.one }} keeps projects apart, not out.</template>
      </p>
      <Button v-if="running && !creating" size="sm" @click="creating = true">New {{ words.one }}</Button>
    </div>

    <NewDatabaseForm v-if="creating" class="mt-3" :tool="tool" @done="creating = false" />

    <p v-if="!running" class="mt-4 rounded-md border border-line bg-surface p-4 text-sm text-muted">
      Start {{ tool.name }} to see and manage its {{ words.many }}.
    </p>

    <p v-else-if="databases.length === 0" class="mt-4 rounded-md border border-line bg-surface p-4 text-sm text-muted">
      No {{ words.many }} yet. A project gets one the first time it runs docker compose up with a hud service, or you can
      create one here.
    </p>

    <div v-else class="mt-4 overflow-x-auto rounded-md border border-line bg-surface">
      <table class="w-full min-w-[34rem] text-left text-sm">
        <thead>
          <tr class="border-b border-line font-mono text-[11px] tracking-wide text-muted uppercase">
            <th class="px-3 py-2 font-medium">{{ words.One }}</th>
            <th class="px-3 py-2 text-right font-medium whitespace-nowrap capitalize">{{ tool.databaseObjects ?? 'objects' }}</th>
            <th v-if="saves" class="px-3 py-2 text-right font-medium">Size</th>
            <th v-if="saves" class="px-3 py-2 font-medium whitespace-nowrap">Saved copy</th>
            <th class="px-3 py-2"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="database in databases" :key="database.name" class="border-b border-line last:border-b-0">
            <td class="max-w-56 px-3 py-2.5 align-top">
              <div class="truncate font-mono text-[13px] font-medium text-ink" :title="database.name">{{ database.name }}</div>
              <div class="mt-0.5 truncate font-mono text-[11px] text-muted" :title="database.folder ?? ''">
                {{ database.folder ? shortPath(database.folder) : 'not created by hud' }}
              </div>
            </td>
            <td class="px-3 py-2.5 text-right align-top whitespace-nowrap text-ink tabular-nums">{{ count(database.objects) }}</td>
            <td v-if="saves" class="px-3 py-2.5 text-right align-top whitespace-nowrap text-ink tabular-nums">{{ bytes(database.bytes) }}</td>
            <td v-if="saves" class="px-3 py-2.5 align-top whitespace-nowrap">
              <template v-if="database.savedAt">
                <div class="text-ink">{{ ago(database.savedAt, now) }}</div>
                <div class="mt-0.5 text-[11px] text-muted tabular-nums">{{ bytes(database.savedBytes) }}</div>
              </template>
              <span v-else class="text-muted">Never saved</span>
            </td>
            <td class="px-3 py-2 align-top">
              <div class="flex items-center justify-end gap-1.5">
                <Button
                  v-if="saves"
                  size="sm"
                  :disabled="busy || !database.folder || database.objects === 0"
                  :title="database.folder ? 'Save a copy into its project folder now' : ''"
                  @click="actions.saveDatabase(tool.id, database.name)"
                >
                  Save
                </Button>
                <button
                  type="button"
                  class="grid size-8 place-items-center rounded-md border border-line bg-surface text-muted hover:border-muted hover:text-ink disabled:opacity-40"
                  :disabled="login && !database.folder"
                  :aria-label="`Copy the ${login ? 'connection string' : 'settings'} for ${database.name}`"
                  :title="login ? 'Copy connection string' : 'Copy settings'"
                  @click="copyUri(database)"
                >
                  <ClipboardIcon class="size-4" />
                </button>
                <Dropdown :label="`More for ${database.name}`">
                  <DropdownItem danger :disabled="busy" @select="remove(database)">Delete {{ words.one }}…</DropdownItem>
                </Dropdown>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
