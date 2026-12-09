import { computed, ref, shallowRef } from 'vue';
import { openStateStream } from '../lib/api.js';

/**
 * The live state of the plane, shared by every component.
 *
 * One stream is opened the first time anything asks. The server sends the
 * whole state again whenever it changes, so there is nothing to merge.
 */
const state = shallowRef(null);
const connected = ref(false);
let stream = null;

function connect() {
  if (stream) return;
  stream = openStateStream();
  stream.addEventListener('state', (event) => {
    state.value = JSON.parse(event.data);
    connected.value = true;
  });
  stream.addEventListener('error', () => {
    connected.value = false;
  });
}

const tools = computed(() => state.value?.tools ?? []);
const jobs = computed(() => state.value?.jobs ?? []);
const docker = computed(() => state.value?.docker ?? null);

/** Tools under their headings, in catalog order. */
const groups = computed(() => {
  const byName = new Map();
  for (const tool of tools.value) {
    if (!byName.has(tool.group)) byName.set(tool.group, []);
    byName.get(tool.group).push(tool);
  }
  return [...byName].map(([name, list]) => ({ name, tools: list }));
});

const running = computed(() => tools.value.filter((tool) => tool.state === 'running'));
const memoryInUse = computed(() => running.value.reduce((sum, tool) => sum + (tool.memory?.used ?? 0), 0));

export function useHud() {
  connect();
  return {
    state,
    connected,
    docker,
    tools,
    groups,
    jobs,
    running,
    memoryInUse,
    tool: (id) => tools.value.find((tool) => tool.id === id) ?? null,
    databases: (id) => state.value?.databases?.[id] ?? [],
    /** The job that is working on a tool right now, if any. */
    jobFor: (id) => jobs.value.find((job) => job.tool === id && job.status === 'running') ?? null,
  };
}
