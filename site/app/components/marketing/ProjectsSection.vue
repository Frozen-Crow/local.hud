<script setup lang="ts">
const k = (s: string) => `<span class="text-accent">${s}</span>`;
const c = (s: string) => `<span class="text-muted">${s}</span>`;
const v = (s: string) => `<span class="text-ok">${s}</span>`;

const COMPOSE = `${k('services:')}
  ${k('api:')}
    ${k('depends_on:')} [mongodb]   ${c('# gets MONGODB_URI')}
    ${k('env_file:')}
      - ${k('path:')} .hud/env
        ${k('required:')} false
    ${k('networks:')} [default, hud]

  ${k('mongodb:')}
    ${k('provider:')}
      ${k('type:')} hud
      ${k('options:')}
        ${k('engine:')} mongo
        ${k('version:')} ${v('"7"')}
    ${k('volumes:')}
      - ./.hud:/hud           ${c("# this project's folder")}

${k('networks:')}
  ${k('hud:')}
    ${k('external:')} true`;
const UP = `${k('$')} docker compose up
${v('✔')} mongodb  ${c('hud:')} database site_a ready on mongo-7
${v('✔')} api      Started`;
const DOWN = `${k('$')} docker compose down
${v('✔')} mongodb  ${c('hud:')} saved database site_a to
           .hud/mongo/current.archive.gz (2.4 MB)`;
const FOLDER = `.hud/
├── .gitignore        ${c('keeps it out of git')}
├── env               ${c('the connection string')}
└── mongo/
    ├── tenant.json   ${c("this project's login")}
    └── ${v('current.archive.gz')}`;

const tabs = [
  { key: 'compose', label: 'compose.yaml' },
  { key: 'up', label: 'up' },
  { key: 'down', label: 'down' },
  { key: 'folder', label: '.hud/' },
];
const CHECKS = ['A login reaches its own database and nothing else', 'A failed save never replaces the last good copy', 'Two folders with one project name are refused, not merged', 'Another database is one tool file away: the steps are scripts in it'];
</script>

<template>
  <MarketingSection id="projects">
    <!-- Grid children get min-w-0, so a long command scrolls in its box instead of widening the page. -->
    <div class="grid items-start gap-14 lg:grid-cols-2">
      <div class="min-w-0">
        <MarketingSectionHeading eyebrow="Eight databases, one way" title="A database for every project, kept in its folder.">
          Declare MongoDB, PostgreSQL, TimescaleDB, pgvector, MySQL, MariaDB, ClickHouse or CouchDB as a Docker Compose service. On <b class="text-ink">up</b>, hud creates the project's own database and login on the shared server and writes the connection string to <code class="font-mono text-ink">.hud/env</code>. On <b class="text-ink">down</b>, it saves the database into the project folder, and loads it again into an empty database next time.
        </MarketingSectionHeading>
        <ul class="mt-6 grid gap-2.5">
          <li v-for="item in CHECKS" :key="item" class="flex gap-3 text-body"><span class="font-bold text-ok" aria-hidden="true">✓</span>{{ item }}</li>
        </ul>
      </div>
      <UiTabs :tabs="tabs" label="A project using a database through local.hud">
        <template #compose><UiCodeBlock title="compose.yaml" :html="COMPOSE" /></template>
        <template #up><UiCodeBlock title="~/Projects/site-a" :html="UP" /></template>
        <template #down><UiCodeBlock title="~/Projects/site-a" :html="DOWN" /></template>
        <template #folder><UiCodeBlock title="site-a/.hud" :html="FOLDER" /></template>
      </UiTabs>
    </div>
  </MarketingSection>
</template>
