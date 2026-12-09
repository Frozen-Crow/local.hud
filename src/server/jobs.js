import { HudError } from '../utils/errors.js';

/**
 * Work the HUD was asked to do: start a tool, save a database, and so on.
 *
 * A job runs in the background so the request that started it returns at once.
 * The page follows it through the state stream, which also means a job is
 * still visible after the page is reloaded. One job runs per tool at a time.
 */
export class Jobs {
  #jobs = [];
  #busy = new Map();
  #listeners = new Set();
  #nextId = 1;

  /**
   * Set by the monitor: called when a job's work has ended and before the job
   * is reported as ended, so the report comes with the state the job caused.
   *
   * @type {(() => Promise<void>) | undefined}
   */
  settle;

  onChange(listener) {
    this.#listeners.add(listener);
  }

  /** Tool id -> what is being done to it right now. */
  busy() {
    return new Map(this.#busy);
  }

  /** The latest jobs, newest first. */
  recent(limit = 25) {
    return this.#jobs.slice(0, limit).map((job) => ({ ...job }));
  }

  /**
   * @param {{ tool: string, action: string, title: string }} what
   * @param {(progress: (message: string) => void) => Promise<string | void>} work
   *   resolves with a short result to show, or throws
   * @returns {{ id: number }}
   */
  start({ tool, action, title }, work) {
    if (this.#busy.has(tool)) {
      throw new HudError(`${tool} is busy (${this.#busy.get(tool)}). Try again when it has finished`);
    }
    const job = {
      id: this.#nextId++,
      tool,
      action,
      title,
      status: 'running',
      message: '',
      startedAt: Date.now(),
      finishedAt: null,
    };
    this.#jobs.unshift(job);
    this.#jobs.length = Math.min(this.#jobs.length, 100);
    this.#busy.set(tool, action);
    this.#notify();

    const progress = (message) => {
      job.message = message;
      this.#notify();
    };
    const settle = () => Promise.resolve(this.settle?.()).catch(() => {});
    job.done = Promise.resolve()
      .then(() => work(progress))
      .then(
        async (result) => {
          await settle();
          job.status = 'done';
          job.message = result ?? '';
        },
        async (err) => {
          await settle();
          job.status = 'failed';
          job.message = [err.message, err instanceof HudError ? err.hint : null].filter(Boolean).join('. ');
          if (!(err instanceof HudError)) console.error(err);
        },
      )
      .finally(() => {
        job.finishedAt = Date.now();
        this.#busy.delete(tool);
        this.#notify();
      });
    // `done` is for tests and for callers that want to wait; it is not state.
    Object.defineProperty(job, 'done', { enumerable: false });
    return job;
  }

  #notify() {
    for (const listener of this.#listeners) listener();
  }
}
