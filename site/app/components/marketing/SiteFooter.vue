<script setup lang="ts">
const { repoUrl, npmUrl } = useRuntimeConfig().public;
const links = [
  { label: 'GitHub', href: repoUrl },
  { label: 'npm', href: npmUrl },
  { label: 'Issues', href: `${repoUrl}/issues` },
  { label: 'Contributing', href: `${repoUrl}/blob/main/CONTRIBUTING.md` },
];
</script>

<template>
  <footer class="border-t border-line/60 py-8 text-sm text-muted">
    <div class="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-5 sm:px-8">
      <span class="flex items-center gap-2"><UiMark class="size-4 text-accent" />local.hud · MIT · by Frozen Crow</span>
      <span class="flex-1" />
      <nav class="flex flex-wrap gap-x-5 gap-y-2" aria-label="Elsewhere">
        <a v-for="link in links" :key="link.label" :href="link.href" target="_blank" rel="noreferrer" class="hover:text-ink">{{ link.label }}</a>
      </nav>
    </div>
  </footer>
</template>
