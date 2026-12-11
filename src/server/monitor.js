import { statSync } from 'node:fs';
import { catalog, readCatalog } from '../core/catalog.js';
import * as projects from '../core/projects.js';
import { ensureNetwork, withPlaneLock, writePlaneFile } from '../core/plane.js';
import { lastSync, repository } from '../core/sync.js';
import { tail } from '../utils/errors.js';
import { run } from '../utils/exec.js';

/**
 * What the HUD shows: Docker, every tool in the catalog, and the project
 * databases on the tools that have them.
 *
 * The monitor polls Docker only while somebody is watching. With no page open
 * it does nothing, so an idle HUD costs nothing.
 *
 * One round of polling has two parts. The first reads which containers exist
 * and how they are (quick), plus the slower facts when they are due. The
 * second measures CPU and memory, which takes Docker about two seconds.
 * Watchers hear after each part, so a change of state is never held back by
 * the measurement.
 */

const FAST_MS = 3_000; // pause between rounds
const SLOW_MS = 15_000; // how often databases and local images are read
const DOCKER_TIMEOUT_MS = 15_000;

const UNITS = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, KIB: 1024, MIB: 1024 ** 2, GIB: 1024 ** 3, TIB: 1024 ** 4 };

/** "265.8MiB" -> bytes */
export function parseSize(text) {
  const match = /^([\d.]+)\s*([A-Za-z]+)$/.exec(String(text).trim());
  if (!match) return null;
  const unit = UNITS[match[2].toUpperCase()];
  return unit ? Math.round(Number(match[1]) * unit) : null;
}

/** One line of `docker stats --format '{{json .}}'` -> what the HUD needs. */
export function parseStats(line) {
  const row = JSON.parse(line);
  const [used, limit] = String(row.MemUsage ?? '').split('/');
  return {
    name: row.Name,
    cpu: Number.parseFloat(row.CPUPerc) || 0,
    memory: { used: parseSize(used ?? ''), limit: parseSize(limit ?? '') },
  };
}

/**
 * What a container's `docker inspect` State means for the person looking.
 *
 * @returns {{ state: 'absent' | 'running' | 'starting' | 'unhealthy' | 'stopped', startedAt: string | null, exitCode: number | null }}
 */
export function describeContainer(container) {
  if (!container) return { state: 'absent', startedAt: null, exitCode: null };
  const s = container.State ?? {};
  const health = s.Health?.Status ?? 'none';
  if (s.Running && !s.Restarting) {
    const state = health === 'starting' ? 'starting' : health === 'unhealthy' ? 'unhealthy' : 'running';
    return { state, startedAt: s.StartedAt ?? null, exitCode: null };
  }
  if (s.Restarting) return { state: 'starting', startedAt: null, exitCode: null };
  return { state: 'stopped', startedAt: null, exitCode: s.ExitCode ?? null };
}

export class Monitor {
  /**
   * @param {{ home: string, config: import('../core/plane.js').PlaneConfig, version: string, jobs: import('./jobs.js').Jobs }} options
   */
  constructor({ home, config, version, jobs }) {
    this.home = home;
    this.config = config;
    this.version = version;
    this.jobs = jobs;
    this.tools = catalog(config);
    this.listeners = new Set();
    this.timer = null;
    this.round = null; // the round of polling that is running, if any
    this.lastSlow = 0;
    this.collectedAt = 0;
    this.sent = '';

    this.docker = { ok: false, error: 'Checking Docker' };
    this.containers = new Map();
    this.stats = new Map();
    this.images = new Set();
    this.databases = {};

    // Progress of a job is in memory, so it is shown at once. A job that ends
    // waits for `settle()` first, so its result arrives with the state it caused.
    jobs.onChange(() => this.#tell());
    jobs.settle = () => this.settle();
  }

  /**
   * The catalog changed on disk (a sync): take the new list of tools, bring
   * the plane file in line with it, and tell whoever is watching.
   */
  reload() {
    this.tools = catalog(this.config);
    writePlaneFile(this.home, this.config);
    this.lastSlow = 0;
    this.#tell();
  }

  /** Subscribe to state changes. Polling runs while at least one subscriber exists. */
  watch(listener) {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.#loop();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) clearTimeout(this.timer);
    };
  }

  /** The state as of now: what was last read from Docker, plus the jobs as they stand. */
  get snapshot() {
    const busy = this.jobs.busy();
    const { taxonomy, problems } = readCatalog();
    return {
      version: this.version,
      time: Date.now(),
      docker: { ...this.docker, canStart: process.platform === 'darwin' },
      plane: { name: this.config.plane, home: this.home },
      // Where this hud came from, for the links to GitHub. Null for a copy that does not say.
      repo: repository(),
      // The words the page groups and filters by, and where the catalog stands.
      taxonomy,
      catalog: { syncedAt: lastSync(this.home)?.at ?? null, problems, syncing: busy.has('catalog') },
      tools: this.tools.map((tool) => {
        const usage = this.stats.get(tool.container);
        return {
          id: tool.id,
          // One card per kind: instances of one kind are its versions.
          kind: tool.kind,
          title: tool.title,
          version: tool.version,
          name: tool.name,
          summary: tool.summary,
          category: tool.category,
          model: tool.model,
          speaks: tool.speaks,
          for: tool.for,
          logo: tool.logo ? `/api/catalog/logo/${tool.kind}.svg` : null,
          source: tool.source,
          image: tool.image,
          imagePresent: this.images.has(tool.image),
          container: tool.container,
          host: tool.host,
          ports: tool.ports,
          connect: tool.connect,
          usage: tool.usage,
          hasDatabases: tool.databases,
          // What a project's database holds, for the Databases tab: documents, rows.
          databaseObjects: tool.projects?.objects ?? null,
          // What the Databases tab calls one (database, namespace), and what it can do with one.
          databaseCalled: tool.projects?.called ?? null,
          databaseSaves: Boolean(tool.projects?.archive),
          databaseLogin: tool.projects ? tool.projects.login !== false : null,
          // Databases it keeps on other tools, and the tools that keep one on it.
          needs: tool.needs.map((need) => ({ id: need.id, database: need.tenant })),
          usedBy: this.tools.filter((other) => other.needs.some((need) => need.id === tool.id)).map((other) => other.id),
          keepsData: tool.volumes.length > 0,
          // With Docker down nothing is known about a tool, which is not the same as it being absent.
          ...(this.docker.ok
            ? describeContainer(this.containers.get(tool.container))
            : { state: 'unknown', startedAt: null, exitCode: null }),
          cpu: usage?.cpu ?? null,
          memory: usage?.memory ?? null,
          busy: busy.get(tool.id) ?? null,
        };
      }),
      databases: this.databases,
      jobs: this.jobs.recent(),
    };
  }

  /** The state, read from Docker now if what we have is older than `maxAgeMs`. */
  async current(maxAgeMs = 2_000) {
    if (Date.now() - this.collectedAt > maxAgeMs) await this.#start().read;
    return this.snapshot;
  }

  /**
   * Read everything again, starting after any round that is already running,
   * and resolve as soon as containers and databases are known. Used when a job
   * has just changed something.
   */
  async settle() {
    while (this.round) await this.round.done;
    this.lastSlow = 0;
    await this.#start().read;
  }

  #loop() {
    clearTimeout(this.timer);
    if (this.listeners.size === 0) return;
    this.#start().done.finally(() => {
      if (this.listeners.size > 0) this.timer = setTimeout(() => this.#loop(), FAST_MS);
    });
  }

  /** Start a round unless one is running. `read` settles before `done`. */
  #start() {
    if (this.round) return this.round;
    let finishRead;
    const read = new Promise((resolve) => {
      finishRead = resolve;
    });
    const done = this.#poll(finishRead)
      .catch((err) => console.error(err))
      .finally(() => {
        finishRead();
        this.round = null;
      });
    this.round = { read, done };
    return this.round;
  }

  async #poll(finishRead) {
    this.docker = await this.#readDocker();
    if (!this.docker.ok) {
      this.networkReady = false; // a Docker that was reset comes back without it
      this.containers = new Map();
      this.stats = new Map();
      this.databases = {};
    } else {
      await this.#ensureNetwork();
      this.containers = await this.#readContainers();
      if (Date.now() - this.lastSlow > SLOW_MS) await this.#readSlow();
    }
    this.collectedAt = Date.now();
    this.#tell();
    finishRead();

    if (this.docker.ok) {
      this.stats = await this.#readStats();
      this.#tell();
    }
  }

  /**
   * Projects name the shared network in their compose files, and Compose looks
   * for it before it calls hud. So the HUD creates it as soon as Docker
   * answers, without waiting for the first tool to be provisioned.
   */
  async #ensureNetwork() {
    if (this.networkReady) return;
    // Usually it is there already, and finding that out needs no lock.
    const found = await run('docker', ['network', 'inspect', '-f', '{{.Name}}', this.config.plane]);
    if (found.code === 0) {
      this.networkReady = true;
      return;
    }
    // Creating it does. A tool being started holds the lock while Compose
    // works, so do not wait for it: the page must show what there is now, and
    // the next round tries again.
    try {
      await withPlaneLock(this.home, () => ensureNetwork(this.config), { timeoutMs: 2_000 });
      this.networkReady = true;
    } catch (err) {
      console.error(err.message);
    }
  }

  /** Send the state to every watcher, unless it is what they already have. */
  #tell() {
    const state = this.snapshot;
    const comparable = JSON.stringify({ ...state, time: 0 });
    if (comparable === this.sent) return;
    this.sent = comparable;
    for (const listener of this.listeners) listener(state);
  }

  async #readDocker() {
    const result = await run('docker', ['version', '--format', '{{.Server.Version}}'], {
      timeoutMs: DOCKER_TIMEOUT_MS,
    });
    if (result.code === 0) return { ok: true, version: result.stdout.trim() };
    const detail = tail(result.stderr, 1);
    const stopped = /failed to connect|cannot connect|no such file|did not finish/i.test(detail);
    return { ok: false, error: stopped ? 'Docker is not running' : detail || 'Docker is not answering' };
  }

  async #readContainers() {
    // Missing containers make the command fail; the ones that exist are still listed.
    const result = await run('docker', ['container', 'inspect', ...this.tools.map((t) => t.container)], {
      timeoutMs: DOCKER_TIMEOUT_MS,
    });
    try {
      return new Map(JSON.parse(result.stdout || '[]').map((c) => [c.Name.slice(1), c]));
    } catch {
      return this.containers;
    }
  }

  async #readStats() {
    const names = [...this.containers.values()].filter((c) => c.State?.Running).map((c) => c.Name.slice(1));
    if (names.length === 0) return new Map();
    const result = await run('docker', ['stats', '--no-stream', '--format', '{{json .}}', ...names], {
      timeoutMs: DOCKER_TIMEOUT_MS,
    });
    const stats = new Map();
    for (const line of result.stdout.split('\n').filter(Boolean)) {
      try {
        const row = parseStats(line);
        stats.set(row.name, row);
      } catch {
        // One unreadable row is not worth losing the others for.
      }
    }
    return stats;
  }

  /** The parts that change slowly and cost more to read. */
  async #readSlow() {
    this.lastSlow = Date.now();
    const images = await run('docker', ['image', 'ls', '--format', '{{.Repository}}:{{.Tag}}'], {
      timeoutMs: DOCKER_TIMEOUT_MS,
    });
    if (images.code === 0) this.images = new Set(images.stdout.split('\n').filter(Boolean));

    const databases = {};
    await Promise.all(
      this.tools
        .filter((tool) => tool.databases && describeContainer(this.containers.get(tool.container)).state === 'running')
        .map(async (tool) => {
          try {
            databases[tool.id] = (await projects.list(tool)).map((db) => ({
              ...db,
              ...savedCopy(db.folder, tool),
            }));
          } catch {
            databases[tool.id] = this.databases[tool.id] ?? [];
          }
        }),
    );
    this.databases = databases;
  }
}

/** When and how large the project's own copy of a database is, if it has one. */
function savedCopy(folder, tool) {
  if (!folder) return { savedAt: null, savedBytes: null };
  try {
    const stat = statSync(projects.archivePath(folder, tool));
    return { savedAt: stat.mtimeMs, savedBytes: stat.size };
  } catch {
    return { savedAt: null, savedBytes: null };
  }
}
