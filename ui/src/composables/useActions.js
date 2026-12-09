import { api } from '../lib/api.js';
import { useToasts } from './useToasts.js';

/**
 * Everything the page can ask the HUD to do.
 *
 * Most of these start a job on the server and return at once; the result shows
 * up through the state stream. A request the server refuses becomes a toast,
 * and the function resolves to null so callers need no try/catch.
 */
export function useActions() {
  const toasts = useToasts();

  async function ask(send) {
    try {
      return await send();
    } catch (err) {
      toasts.error(err.message, err.hint);
      return null;
    }
  }

  const tool = (id) => `/api/tools/${id}`;

  return {
    startDocker: () => ask(() => api.post('/api/docker/start')),
    /** Bring the catalog up to date from GitHub. */
    syncCatalog: () => ask(() => api.post('/api/catalog/sync')),

    /** action: start | stop | restart | remove | purge */
    runTool: (id, action) => ask(() => api.post(`${tool(id)}/${action}`)),
    logs: (id, lines = 300) => ask(() => api.get(`${tool(id)}/logs?lines=${lines}`)),
    /** Connection details with passwords filled in. */
    connect: (id) => ask(() => api.get(`${tool(id)}/connect`)),

    createDatabase: (id, input) => ask(() => api.post(`${tool(id)}/databases`, input)),
    saveDatabase: (id, name) => ask(() => api.post(`${tool(id)}/databases/${name}/save`)),
    removeDatabase: (id, name) => ask(() => api.delete(`${tool(id)}/databases/${name}`)),
    databaseUri: (id, name) => ask(() => api.get(`${tool(id)}/databases/${name}/uri`)),
  };
}
