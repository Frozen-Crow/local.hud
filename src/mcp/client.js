import { hudHome } from '../core/plane.js';
import { ensureRunning } from '../server/index.js';
import { HudError } from '../utils/errors.js';

/**
 * How the MCP server reaches the HUD: through the same HTTP API the page uses.
 *
 * So whatever an agent does goes through the HUD's own checks, takes its
 * turn with whatever the page is doing, and shows up in its Activity.
 */
export function createHudClient({ home = hudHome(), ensure = ensureRunning } = {}) {
  let base = null;

  async function address() {
    if (!base) {
      const hud = await ensure(home);
      base = `http://127.0.0.1:${hud.port}`;
    }
    return base;
  }

  async function request(method, path, body) {
    const url = await address();
    let response;
    try {
      response = await fetch(url + path, {
        method,
        // The HUD takes changes only from its own origin, as JSON.
        headers: method === 'GET' ? {} : { origin: url, 'content-type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      base = null; // it may have been stopped: start it again next time
      throw new HudError('the HUD is not answering', { hint: 'Start it by running: hud' });
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new HudError(data?.error ?? `the HUD answered ${response.status}`, { hint: data?.hint ?? undefined });
    return data;
  }

  return {
    get: (path) => request('GET', path),
    post: (path, body) => request('POST', path, body),
    state: () => request('GET', '/api/state'),
    url: async () => (await address()).replace('127.0.0.1', 'hud.localhost'),

    /**
     * Start a job and wait for it to end. Reports its progress as it goes.
     *
     * @returns {Promise<{ status: 'done' | 'failed', message: string, title: string }>}
     */
    async run(path, body, { progress = () => {}, timeoutMs = 10 * 60_000 } = {}) {
      const { job } = await request('POST', path, body);
      const until = Date.now() + timeoutMs;
      let said = '';
      for (;;) {
        const found = (await request('GET', '/api/state')).jobs.find((item) => item.id === job.id);
        if (found && found.status !== 'running') return found;
        if (found?.message && found.message !== said) progress((said = found.message));
        if (Date.now() > until) {
          throw new HudError(`${job.title} is still running after ${Math.round(timeoutMs / 60_000)} minutes`, {
            hint: 'It goes on in the HUD. Ask for the status again later',
          });
        }
        await new Promise((resolve) => setTimeout(resolve, 700));
      }
    },
  };
}
