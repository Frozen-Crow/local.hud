<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useActions } from '../../composables/useActions.js';
import Button from '../ui/Button.vue';

const props = defineProps({
  tool: { type: Object, required: true },
});

const actions = useActions();
const text = ref('');
const loading = ref(false);
const follow = ref(true);
const box = ref(null);
let timer = null;

async function load() {
  if (props.tool.state === 'absent' || loading.value) return;
  loading.value = true;
  const result = await actions.logs(props.tool.id, 400);
  loading.value = false;
  if (!result) return;
  // Stay at the end only if the reader was already there.
  const element = box.value;
  const atEnd = !element || element.scrollHeight - element.scrollTop - element.clientHeight < 40;
  text.value = result.logs;
  if (atEnd) {
    await nextTick();
    if (box.value) box.value.scrollTop = box.value.scrollHeight;
  }
}

function schedule() {
  clearInterval(timer);
  if (follow.value) timer = setInterval(load, 3000);
}

onMounted(() => {
  load();
  schedule();
});
onBeforeUnmount(() => clearInterval(timer));
watch(follow, schedule);
watch(() => props.tool.id, load);
</script>

<template>
  <div>
    <div class="flex items-center gap-3">
      <p class="flex-1 text-sm text-muted">The last 400 lines {{ tool.name }} wrote.</p>
      <label class="flex items-center gap-2 text-sm text-ink">
        <input v-model="follow" type="checkbox" class="size-4 accent-(--hud-accent)" />
        Follow
      </label>
      <Button size="sm" :busy="loading" @click="load">Refresh</Button>
    </div>
    <p v-if="tool.state === 'absent'" class="mt-4 text-sm text-muted">
      {{ tool.name }} has not been started, so it has no logs yet.
    </p>
    <pre
      v-else
      ref="box"
      class="mt-3 max-h-[60vh] min-h-40 overflow-auto rounded-md border border-line bg-sunken p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink"
      tabindex="0"
      aria-label="Log output"
      >{{ text || (loading ? 'Reading…' : 'Nothing written yet.') }}</pre
    >
  </div>
</template>
