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

/**
 * One card per tool. The instances the server sends are versions: those of one
 * kind belong on one card, newest first, as the catalog lists them.
 */
const cards = computed(() => {
  const byKind = new Map();
  for (const tool of tools.value) {
    if (!byKind.has(tool.kind)) {
      byKind.set(tool.kind, {
        kind: tool.kind,
        title: tool.title,
        summary: tool.summary,
        // Where it sits in the taxonomy. The same for every version of a tool.
        category: tool.category,
        model: tool.model,
        speaks: tool.speaks,
        for: tool.for,
        logo: tool.logo,
        source: tool.source,
        versions: [],
      });
    }
    byKind.get(tool.kind).versions.push(tool);
  }
  return [...byKind.values()];
});

/** The words the catalog groups and filters tools by. */
const taxonomy = computed(() => state.value?.taxonomy ?? null);
/** Where this hud came from: { url, branch }, or null for a copy that does not say. */
const repo = computed(() => state.value?.repo ?? null);

const running = computed(() => tools.value.filter((tool) => tool.state === 'running'));
const memoryInUse = computed(() => running.value.reduce((sum, tool) => sum + (tool.memory?.used ?? 0), 0));

export function useHud() {
  connect();
  return {
    state,
    connected,
    docker,
    tools,
    cards,
    taxonomy,
    repo,
    jobs,
    running,
    memoryInUse,
    /** One version of a tool, by its id (mongo-7). */
    tool: (id) => tools.value.find((tool) => tool.id === id) ?? null,
    /** A tool with all of its versions, by its kind (mongo). */
    card: (kind) => cards.value.find((card) => card.kind === kind) ?? null,
    databases: (id) => state.value?.databases?.[id] ?? [],
    /** The job that is working on a tool right now, if any. */
    jobFor: (id) => jobs.value.find((job) => job.tool === id && job.status === 'running') ?? null,
  };
}
