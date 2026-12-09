<script setup>
import { ClipboardIcon } from '@heroicons/vue/20/solid';
import { computed } from 'vue';
import { useClipboard } from '../../composables/useClipboard.js';
import { useHud } from '../../composables/useHud.js';

const props = defineProps({
  tool: { type: Object, required: true },
});

const { state } = useHud();
const { copy } = useClipboard();

const plane = computed(() => state.value?.plane.name ?? 'hud');
const value = (label) => props.tool.connect.find((entry) => entry.label === label)?.value ?? '';

/** A service that only needs an address: its environment, and the shared network. */
function withEnvironment(service, environment) {
  const lines = Object.entries(environment).map(([name, text]) => `      ${name}: ${text}`);
  return `services:
  ${service}:
    environment:
${lines.join('\n')}
    networks: [default, ${plane.value}]

networks:
  ${plane.value}:
    external: true`;
}

const snippet = computed(() => {
  const tool = props.tool;
  switch (tool.kind) {
    case 'mongo':
      return {
        intro:
          'Declare it as a service. Docker Compose then gives the project its own database on every up, and saves it into the project folder on down.',
        code: `services:
  api:
    depends_on: [mongodb]         # receives MONGODB_URI
    env_file:
      - path: .hud/env
        required: false
    networks: [default, ${plane.value}]

  mongodb:
    provider:
      type: hud
      options:
        engine: mongo
        version: "${tool.id.split('-')[1]}"
    volumes:
      - ./.hud:/hud               # the project's data folder

networks:
  ${plane.value}:
    external: true`,
      };
    case 'postgres':
      return {
        intro:
          'Copy the URL above (it carries the password) into the project environment, and put the service on the shared network.',
        code: withEnvironment('api', { DATABASE_URL: '${DATABASE_URL}' }),
      };
    case 'redis':
      return {
        intro: 'Give each project its own database number at the end of the URL (0 to 63).',
        code: withEnvironment('api', { REDIS_URL: value('URL') }),
      };
    case 'temporal':
      return {
        intro: 'Use one namespace per project so their workflows stay apart.',
        code: withEnvironment('worker', {
          TEMPORAL_ADDRESS: value('Address'),
          TEMPORAL_NAMESPACE: 'my-project',
        }),
      };
    case 'mail': {
      const [host, port] = value('SMTP').split(':');
      return {
        intro:
          'Point the app at it and every message it sends lands in the inbox, whoever it was addressed to.',
        code: withEnvironment('api', { MAIL_HOST: host, MAIL_PORT: `"${port}"` }),
      };
    }
    default:
      return null;
  }
});
</script>

<template>
  <section v-if="snippet">
    <h3 class="text-sm font-semibold text-ink">Use it from a project</h3>
    <p class="mt-1 text-sm text-muted">{{ snippet.intro }}</p>
    <div class="mt-2 overflow-hidden rounded-md border border-line bg-sunken">
      <div class="flex items-center justify-between border-b border-line py-1 pr-1 pl-3">
        <span class="font-mono text-[11px] tracking-wide text-muted uppercase">compose.yaml</span>
        <button
          type="button"
          class="grid size-7 place-items-center rounded text-muted hover:bg-surface hover:text-ink"
          aria-label="Copy the compose example"
          title="Copy"
          @click="copy(snippet.code, 'Example copied')"
        >
          <ClipboardIcon class="size-4" />
        </button>
      </div>
      <pre class="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-ink">{{ snippet.code }}</pre>
    </div>
    <p class="mt-2 text-xs text-muted">
      The same address works from a container on the {{ plane }} network and from an app run directly on this machine.
    </p>
  </section>
</template>
