<script setup>
import { ArrowTopRightOnSquareIcon } from '@heroicons/vue/20/solid';
import { computed, nextTick, ref, watch } from 'vue';
import { useDocs } from '../composables/useDocs.js';
import { useHud } from '../composables/useHud.js';
import { useRoute } from '../composables/useRoute.js';
import AppLayout from '../layouts/AppLayout.vue';
import { renderDoc } from '../lib/markdown.js';
import { docsHash } from '../lib/route.js';

/**
 * The documentation: the repository's own Markdown files, as pages of the HUD.
 * They are read from this installation, so they describe this version.
 */
const docs = useDocs();
const { state, repo } = useHud();
const { route } = useRoute();

const page = ref(null);
const missing = ref(false);

const rendered = computed(() =>
  page.value ? renderDoc(page.value.markdown, page.value, docs.pages.value, repo.value) : { html: '', headings: [] },
);
// The headings one level below the title: the parts of the page.
const parts = computed(() => rendered.value.headings.filter((heading) => heading.depth === 2));

function scrollToAnchor() {
  const target = route.value.anchor && document.getElementById(route.value.anchor);
  if (target) target.scrollIntoView({ block: 'start' });
  else window.scrollTo({ top: 0 });
}

watch(
  () => route.value.slug,
  async (slug) => {
    await docs.list();
    const found = await docs.page(slug);
    page.value = found;
    missing.value = !found;
    await nextTick();
    scrollToAnchor();
  },
  { immediate: true },
);
watch(() => route.value.anchor, scrollToAnchor);
</script>

<template>
  <AppLayout>
    <template #status><span class="flex-1" /></template>

    <div class="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label="Documentation" class="lg:sticky lg:top-20 lg:self-start">
        <h2 class="font-mono text-xs font-medium tracking-widest text-muted uppercase">Documentation</h2>
        <ul class="mt-3 space-y-1">
          <li v-for="entry in docs.pages.value" :key="entry.slug">
            <a
              :href="docsHash(entry.slug)"
              class="block rounded-md px-2.5 py-1.5"
              :class="entry.slug === route.slug ? 'bg-sunken' : 'hover:bg-sunken'"
              :aria-current="entry.slug === route.slug ? 'page' : undefined"
            >
              <span class="block text-sm font-medium text-ink">{{ entry.title }}</span>
              <span class="block text-xs text-muted">{{ entry.about }}</span>
            </a>
            <ul v-if="entry.slug === route.slug && parts.length" class="mt-1 mb-2 ml-2.5 space-y-0.5 border-l border-line pl-3">
              <li v-for="part in parts" :key="part.id">
                <a
                  :href="docsHash(entry.slug, part.id)"
                  class="block rounded py-0.5 text-xs"
                  :class="part.id === route.anchor ? 'font-medium text-accent' : 'text-muted hover:text-ink'"
                >
                  {{ part.text }}
                </a>
              </li>
            </ul>
          </li>
        </ul>
        <div v-if="repo" class="mt-5 space-y-1.5 border-t border-line pt-4 text-sm">
          <a :href="repo.url" target="_blank" rel="noreferrer" class="flex items-center gap-1.5 text-accent underline-offset-2 hover:underline">
            The project on GitHub <ArrowTopRightOnSquareIcon class="size-3.5" aria-hidden="true" />
          </a>
          <a :href="`${repo.url}/issues`" target="_blank" rel="noreferrer" class="flex items-center gap-1.5 text-accent underline-offset-2 hover:underline">
            Report a problem <ArrowTopRightOnSquareIcon class="size-3.5" aria-hidden="true" />
          </a>
          <a :href="`${repo.url}/tree/${repo.branch}/catalog`" target="_blank" rel="noreferrer" class="flex items-center gap-1.5 text-accent underline-offset-2 hover:underline">
            Browse the tool files <ArrowTopRightOnSquareIcon class="size-3.5" aria-hidden="true" />
          </a>
        </div>
      </nav>

      <article class="min-w-0">
        <p v-if="missing" class="rounded-md border border-line bg-surface p-4 text-sm text-muted">
          There is no documentation page at this address. Pick one from the list.
        </p>
        <template v-else-if="page">
          <p v-if="repo" class="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>
              From <code class="font-mono">{{ page.file }}</code>, as it is in this copy of local.hud.
            </span>
            <a
              :href="`${repo.url}/edit/${repo.branch}/${page.file}`"
              target="_blank"
              rel="noreferrer"
              class="inline-flex items-center gap-1 font-medium text-accent underline-offset-2 hover:underline"
            >
              Edit this page on GitHub <ArrowTopRightOnSquareIcon class="size-3.5" aria-hidden="true" />
            </a>
          </p>
          <!-- eslint-disable-next-line vue/no-v-html: the Markdown is this installation's own files -->
          <div class="prose prose-hud max-w-none" v-html="rendered.html" />
        </template>
        <p v-else class="py-16 text-center text-sm text-muted">Opening the page…</p>
      </article>
    </div>

    <template #footer>
      <span v-if="state">local.hud {{ state.version }}</span>
    </template>
  </AppLayout>
</template>
