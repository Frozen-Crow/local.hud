import { HudError } from '../utils/errors.js';

/**
 * What an agent can do with local.hud, as MCP tools.
 *
 * It can see the catalog and what runs, start and stop tools, read logs, set
 * a project up, create and save project databases, and adopt a database from
 * a container a project ran itself (copying, never changing it). Two things are left to
 * a person in the HUD on purpose:
 * - deleting data (a tool with its volumes, or a database), which cannot be undone;
 * - reading a tool's admin password. Projects get their own logins instead:
 *   a database through Docker Compose, or create_database.
 */

const UP = new Set(['starting', 'running', 'unhealthy']);
const STATE_WORDS = {
  absent: 'not provisioned',
  stopped: 'stopped',
  starting: 'starting',
  running: 'running',
  unhealthy: 'unhealthy',
  unknown: 'unknown (Docker is down)',
};

/** Tool kind -> { kind, title, summary, category, model, speaks, for, versions } */
function cardsOf(state) {
  const cards = new Map();
  for (const tool of state.tools) {
    if (!cards.has(tool.kind)) {
      const { kind, title, summary, category, model, speaks } = tool;
      cards.set(kind, { kind, title, summary, category, model, speaks, for: tool.for, versions: [] });
    }
    cards.get(tool.kind).versions.push(tool);
  }
  return [...cards.values()];
}

const nameIn = (state, list, key) => state.taxonomy?.[list]?.find((entry) => entry.key === key)?.name ?? key;
const stateOf = (tool) => (tool.busy ? `${tool.busy} in progress` : STATE_WORDS[tool.state] ?? tool.state);

/**
 * Which version of which tool is meant. `tool` is an id (mongo-7) or a kind
 * (mongo); a kind with several versions also needs `version`.
 */
function pick(state, tool, version) {
  const wanted = String(tool ?? '').trim().toLowerCase();
  if (!wanted) throw new HudError('say which tool, for example "redis-7" or "mail"');
  const exact = state.tools.find((found) => found.id === wanted);
  if (exact && version === undefined) return exact;
  const versions = state.tools.filter((found) => found.kind === (exact?.kind ?? wanted));
  if (versions.length === 0) {
    throw new HudError(`there is no tool "${tool}" in the catalog`, { hint: 'list_tools shows them all' });
  }
  if (version !== undefined) {
    const major = String(version).trim().split('.')[0];
    const found = versions.find((candidate) => candidate.version === major);
    if (!found) throw new HudError(`${versions[0].title} has no version ${version}. It has: ${versions.map((v) => v.version).join(', ')}`);
    return found;
  }
  if (versions.length === 1) return versions[0];
  throw new HudError(
    `${versions[0].title} comes in several versions: ${versions.map((v) => v.id).join(', ')}. Say which one`,
  );
}

function describeVersion(tool) {
  const lines = [`${tool.name} (${tool.id}): ${stateOf(tool)}`, `  image ${tool.image}`];
  for (const entry of tool.connect) {
    lines.push(`  ${entry.label}: ${entry.value}${entry.secret ? '  (password hidden; a person can copy it from the HUD)' : ''}`);
  }
  if (UP.has(tool.state) && tool.memory?.used) lines.push(`  using ${Math.round(tool.memory.used / 1e6)} MB, ${tool.cpu?.toFixed(1) ?? '?'}% CPU`);
  return lines.join('\n');
}

/** What a job ended with, as the answer to a tool call. Failures are errors. */
function outcome(job, after = '') {
  if (job.status === 'failed') throw new HudError(`${job.title} failed: ${job.message}`);
  return `${job.title}: ${job.message}.${after ? `\n\n${after}` : ''}`;
}

const tool = (name, title, description, properties, required, annotations, run) => ({
  name,
  title,
  description,
  inputSchema: { type: 'object', properties, required, additionalProperties: false },
  annotations: { openWorldHint: false, ...annotations },
  run,
});

const TOOL_REF = {
  tool: { type: 'string', description: 'A tool id such as "mongo-7" or "mail", or a kind such as "postgres"' },
  version: { type: 'string', description: 'The version, when "tool" is a kind with several, e.g. "16"' },
};

/** @param {ReturnType<import('./client.js').createHudClient>} hud */
export function hudTools(hud) {
  const call = (path, body, progress, after) => hud.run(path, body, { progress }).then((job) => outcome(job, after));

  return [
    tool(
      'hud_status',
      'Plane status',
      'Whether Docker is up, which tools are running and how much memory they use, and where the HUD page is. Start here.',
      {},
      [],
      { readOnlyHint: true },
      async () => {
        const state = await hud.state();
        const up = state.tools.filter((t) => UP.has(t.state));
        const lines = [
          `local.hud ${state.version}, plane "${state.plane.name}". The page: ${await hud.url()}`,
          state.docker.ok ? `Docker ${state.docker.version} is running.` : `Docker is not running: ${state.docker.error}. Nothing can start until it is.`,
          `Catalog: ${cardsOf(state).length} tools in ${state.tools.length} versions${state.catalog?.syncedAt ? ', synced from GitHub' : ''}.`,
        ];
        if (up.length === 0) lines.push('Nothing is running.');
        else {
          const memory = up.reduce((sum, t) => sum + (t.memory?.used ?? 0), 0);
          lines.push(`Running (${up.length}, ${Math.round(memory / 1e6)} MB):`, ...up.map((t) => `- ${t.name} (${t.id}): ${stateOf(t)}, ${t.host}:${t.ports[0].port}`));
        }
        const busy = state.jobs.filter((job) => job.status === 'running');
        if (busy.length) lines.push(`In progress: ${busy.map((job) => job.title).join(', ')}.`);
        return lines.join('\n');
      },
    ),

    tool(
      'list_tools',
      'List tools',
      'The tools local.hud can run, with their versions and states. Narrow it by words ("redis", "sql", "queues"), a category, or a state.',
      {
        query: { type: 'string', description: 'Words that must all match: names, protocols, uses' },
        category: { type: 'string', description: 'A category key: databases, caches, search, messaging, storage, platform, tools' },
        state: { type: 'string', enum: ['running', 'stopped', 'absent'], description: 'Only tools with a version in this state' },
      },
      [],
      { readOnlyHint: true },
      async ({ query = '', category, state: wanted }) => {
        const state = await hud.state();
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        const found = cardsOf(state).filter((card) => {
          const text = [
            card.title, card.kind, card.summary, card.category, nameIn(state, 'categories', card.category),
            card.model ?? '', card.model ? nameIn(state, 'models', card.model) : '',
            ...card.speaks.flatMap((key) => [key, nameIn(state, 'speaks', key)]),
            ...card.for.flatMap((key) => [key, nameIn(state, 'for', key)]),
            ...card.versions.map((v) => `${v.image} ${v.version ?? ''}`),
          ].join(' ').toLowerCase();
          const states = card.versions.map((v) => (UP.has(v.state) ? 'running' : v.state === 'stopped' ? 'stopped' : 'absent'));
          return words.every((word) => text.includes(word)) && (!category || card.category === category) && (!wanted || states.includes(wanted));
        });
        if (found.length === 0) return 'No tool matches. Try fewer words, or list_tools with no arguments.';
        return found
          .map((card) => {
            const versions = card.versions.map((v) => `${v.id} ${stateOf(v)}`).join(', ');
            return `${card.title} [${nameIn(state, 'categories', card.category)}; speaks ${card.speaks.map((k) => nameIn(state, 'speaks', k)).join(', ')}]\n  ${card.summary}\n  ${versions}`;
          })
          .join('\n');
      },
    ),

    tool(
      'get_tool',
      'Tool details',
      'One tool in full: its state, addresses, and the compose.yaml a project uses to reach it. Addresses work from containers on the plane network and from the host alike.',
      TOOL_REF,
      ['tool'],
      { readOnlyHint: true },
      async ({ tool: ref, version }) => {
        const state = await hud.state();
        let chosen;
        try {
          chosen = pick(state, ref, version);
        } catch (err) {
          // A kind with several versions: show them all rather than refuse.
          const versions = state.tools.filter((t) => t.kind === String(ref).trim().toLowerCase());
          if (versions.length > 1 && version === undefined) return versions.map(describeVersion).join('\n\n');
          throw err;
        }
        const parts = [describeVersion(chosen), `  ${chosen.summary}`];
        if (chosen.usage) parts.push(`How a project uses it: ${chosen.usage.intro}\n\n\`\`\`yaml\n${chosen.usage.compose}\n\`\`\``);
        if (chosen.hasDatabases) parts.push('Projects get a database and login each: see list_databases and create_database.');
        return parts.join('\n\n');
      },
    ),

    tool(
      'start_tool',
      'Start a tool',
      'Provision a tool, or start it again if it was stopped, and wait until it is ready. The first start of a tool may download its image, which can take a few minutes.',
      TOOL_REF,
      ['tool'],
      { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      async ({ tool: ref, version }, { progress }) => {
        const t = pick(await hud.state(), ref, version);
        if (t.state === 'running') return `${t.name} is already running.\n\n${describeVersion(t)}`;
        const job = await hud.run(`/api/tools/${t.id}/start`, {}, { progress });
        const now = pick(await hud.state(), t.id);
        return outcome(job, describeVersion(now));
      },
    ),

    tool(
      'stop_tool',
      'Stop a tool',
      'Stop a running tool. Its data is kept, and start_tool brings it back.',
      TOOL_REF,
      ['tool'],
      { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      async ({ tool: ref, version }, { progress }) => {
        const t = pick(await hud.state(), ref, version);
        if (!UP.has(t.state)) return `${t.name} is not running (${stateOf(t)}).`;
        return call(`/api/tools/${t.id}/stop`, {}, progress);
      },
    ),

    tool(
      'restart_tool',
      'Restart a tool',
      'Restart a running tool and wait until it is ready again.',
      TOOL_REF,
      ['tool'],
      { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      async ({ tool: ref, version }, { progress }) => {
        const t = pick(await hud.state(), ref, version);
        if (!UP.has(t.state)) throw new HudError(`${t.name} is not running (${stateOf(t)}). Use start_tool`);
        return call(`/api/tools/${t.id}/restart`, {}, progress);
      },
    ),

    tool(
      'remove_tool',
      'Remove a tool, keep its data',
      'Stop a tool and remove its container. Its data stays, and start_tool uses it again. To delete the data as well, a person does that from the HUD page.',
      TOOL_REF,
      ['tool'],
      { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      async ({ tool: ref, version }, { progress }) => {
        const t = pick(await hud.state(), ref, version);
        if (t.state === 'absent') return `${t.name} is not provisioned; there is nothing to remove.`;
        return call(`/api/tools/${t.id}/remove`, {}, progress);
      },
    ),

    tool(
      'tool_logs',
      'Tool logs',
      'The last lines a tool wrote, for finding out why it is unhealthy or what it did.',
      { ...TOOL_REF, lines: { type: 'integer', minimum: 10, maximum: 2000, description: 'How many lines, 100 if left out' } },
      ['tool'],
      { readOnlyHint: true },
      async ({ tool: ref, version, lines = 100 }) => {
        const t = pick(await hud.state(), ref, version);
        const { logs } = await hud.get(`/api/tools/${t.id}/logs?lines=${lines}`);
        return logs.trim() ? `The last ${lines} lines of ${t.name}:\n\n${logs}` : `${t.name} has written nothing yet.`;
      },
    ),

    tool(
      'list_databases',
      'List project databases',
      'The project databases on a tool that keeps one per project (MongoDB, PostgreSQL, TimescaleDB, pgvector, MySQL, MariaDB, ClickHouse, CouchDB, and namespaces on Temporal): names, the project folder each belongs to, size, and when it was last saved into that folder.',
      TOOL_REF,
      ['tool'],
      { readOnlyHint: true },
      async ({ tool: ref, version }) => {
        const state = await hud.state();
        const t = pick(state, ref, version);
        if (!t.hasDatabases) throw new HudError(`${t.name} does not keep a database per project`);
        if (t.state !== 'running') throw new HudError(`${t.name} is not running (${stateOf(t)}). Start it first`);
        const databases = state.databases?.[t.id] ?? [];
        if (databases.length === 0) return `${t.name} has no project databases yet.`;
        return databases
          .map((db) => `${db.name}: ${db.objects} ${t.databaseObjects ?? 'objects'}, ${Math.round(db.bytes / 1024)} KB, folder ${db.folder ?? 'none (not made by hud)'}, ${db.savedAt ? `saved ${new Date(db.savedAt).toISOString()}` : 'never saved'}`)
          .join('\n');
      },
    ),

    tool(
      'create_database',
      'Create a project database',
      'Create a database and its own login, for a project folder, on a running tool that keeps one per project (MongoDB, PostgreSQL, TimescaleDB, pgvector, MySQL, MariaDB, ClickHouse, CouchDB; on Temporal, a namespace without a login). The connection string is written to <folder>/env (a .hud folder, as Docker Compose projects use), never returned here.',
      {
        ...TOOL_REF,
        name: { type: 'string', pattern: '^[a-z0-9_]{1,63}$', description: 'Database name: lowercase letters, digits, underscores' },
        folder: { type: 'string', description: "The project's data folder as a full path, e.g. /Users/me/site-a/.hud. Left out: a folder in hud's home" },
      },
      ['tool', 'name'],
      { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      async ({ tool: ref, version, name, folder }, { progress }) => {
        const t = pick(await hud.state(), ref, version);
        return call(`/api/tools/${t.id}/databases`, { name, folder }, progress, 'Point the project at that env file, e.g. env_file: .hud/env in its compose.yaml.');
      },
    ),

    tool(
      'save_database',
      'Save a project database',
      "Save a project database into its project folder now (.hud/mongo/current.archive.gz), as docker compose down does. The project loads it again into an empty database.",
      { ...TOOL_REF, name: { type: 'string', description: 'Database name' } },
      ['tool', 'name'],
      { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      async ({ tool: ref, version, name }, { progress }) => {
        const t = pick(await hud.state(), ref, version);
        return call(`/api/tools/${t.id}/databases/${encodeURIComponent(name)}/save`, {}, progress);
      },
    ),

    tool(
      'inspect_container',
      'Look inside a database container',
      "What is in a database container that local.hud does not run (one a project started itself, e.g. cycleshop-mongodb): the engine and its version, which local.hud tool and version would take its databases, and every database with its size and exact count of documents or rows. Reads only; changes nothing. Use it before adopt_database.",
      {
        container: { type: 'string', description: 'The container name, as docker ps shows it' },
        user: { type: 'string', description: "The source's admin user, only if it has one and its container was not started with it (MongoDB reads MONGO_INITDB_ROOT_USERNAME, PostgreSQL POSTGRES_USER)" },
        password: { type: 'string', description: 'That user\'s password. Used once, inside the source container, and never stored' },
        port: { type: 'integer', minimum: 1, maximum: 65535, description: "The port the server listens on inside its container, when not the engine's usual one" },
      },
      ['container'],
      { readOnlyHint: true },
      async ({ container, user, password, port }) => {
        const found = await hud.post(`/api/containers/${encodeURIComponent(container)}/databases`, { user, password, port });
        const lines = [
          `${found.container}: ${found.image}, ${found.kind} ${found.serverVersion}, running${found.project ? ` (Compose project "${found.project}" in ${found.folder})` : ''}.`,
          `Its databases would go to ${found.suggested} on local.hud.`,
          found.databases.length ? 'Databases:' : 'It has no databases of its own.',
          ...found.databases.map((db) => `- ${db.name}: ${db.objects} ${found.objects}, ${Math.round(db.bytes / 1024)} KB`),
        ];
        if (found.databases.length > 1) lines.push('', 'A container can hold other projects\' databases too. Adopt only the ones this project uses, and leave the container running if anything else still needs it.');
        return lines.join('\n');
      },
    ),

    tool(
      'adopt_database',
      'Adopt a database into local.hud',
      "Copy one database out of a container local.hud does not run into a project's own database on local.hud: backed up to ~/.hud/backups first, loaded into an empty database with its own login, and checked by counting both sides. The source container is only read, never changed or stopped. The connection string is written to <folder>/env, never returned. Afterwards, point the project at it (its compose service becomes the local.hud provider; get_tool shows the example) and stop its old container when nothing else uses it.",
      {
        container: { type: 'string', description: 'The container to copy from, as docker ps shows it' },
        database: { type: 'string', description: 'The database in it to copy, as inspect_container lists it' },
        folder: { type: 'string', description: "The project's data folder as a full path, e.g. /Users/me/site-a/.hud, as its compose service mounts it" },
        name: { type: 'string', pattern: '^[a-z0-9_]{1,63}$', description: "The database's name on local.hud. Left out: the project folder's name, which is what Docker Compose will ask for (site-a becomes site_a)" },
        tool: { type: 'string', description: 'The local.hud tool version to adopt into, e.g. "mongo-8". Left out: the oldest one at least as new as the source' },
        user: { type: 'string', description: "The source's admin user, only if it has one and its container was not started with it (MongoDB reads MONGO_INITDB_ROOT_USERNAME, PostgreSQL POSTGRES_USER)" },
        password: { type: 'string', description: 'That user\'s password. Used once, inside the source container, and never stored' },
        port: { type: 'integer', minimum: 1, maximum: 65535, description: "The port the server listens on inside its container, when not the engine's usual one" },
      },
      ['container', 'database', 'folder'],
      { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      async (args, { progress }) => call('/api/adopt', args, progress, 'Next: make the project read <folder>/env (or its own config), switch its compose service to the local.hud provider, and stop the old container once nothing else uses it.'),
    ),

    tool(
      'sync_catalog',
      'Sync the catalog',
      'Fetch the tool files from GitHub, so tools added since this local.hud was released become available. Changes nothing that runs.',
      {},
      [],
      { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      async (_args, { progress }) => call('/api/catalog/sync', {}, progress),
    ),

    tool(
      'read_docs',
      'Read the documentation',
      "local.hud's own documentation, as shipped with this version. Without a page, lists the pages.",
      { page: { type: 'string', description: 'A page slug from the list, e.g. "add-a-tool"' } },
      [],
      { readOnlyHint: true },
      async ({ page }) => {
        if (!page) {
          const { pages } = await hud.get('/api/docs');
          return pages.map((entry) => `${entry.slug}: ${entry.title}. ${entry.about}`).join('\n');
        }
        return (await hud.get(`/api/docs/${encodeURIComponent(page)}`)).markdown;
      },
    ),
  ];
}

export const INSTRUCTIONS = `local.hud runs shared dev tools (databases, caches, search, queues, mail) once per machine, for every project. Each tool version has one address that works from containers on the plane network and from the host, e.g. postgres-16.hud.localhost:54316.

Start with hud_status. Use list_tools to find a tool, get_tool for its addresses and the compose.yaml a project needs, start_tool before a project uses it. Prefer the compose example from get_tool over inventing connection settings. To move a project off a database container of its own, use inspect_container, then adopt_database for each database the project uses. Deleting data and reading admin passwords are left to a person in the HUD page.`;
