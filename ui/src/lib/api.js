/**
 * The one module that talks to the HUD server. Components reach it through
 * the composables, never directly.
 *
 * In the built page the API is on the same origin. `VITE_API_URL` exists for
 * pointing a dev build somewhere else.
 */
const BASE = import.meta.env.VITE_API_URL ?? '';

export class ApiError extends Error {
  constructor(message, hint = null) {
    super(message);
    this.name = 'ApiError';
    this.hint = hint;
  }
}

async function request(method, path, body) {
  let response;
  try {
    response = await fetch(BASE + path, {
      method,
      headers: method === 'GET' ? {} : { 'content-type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    throw new ApiError('The HUD is not answering', 'Start it again by running: hud');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(data?.error ?? `The HUD answered with status ${response.status}`, data?.hint);
  }
  return data;
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body),
  delete: (path) => request('DELETE', path),
};

/** The address of something the HUD server hands out as a file, such as a tool's logo. */
export const fileUrl = (path) => BASE + path;

/** The live stream of state. The browser reconnects it on its own. */
export function openStateStream() {
  return new EventSource(`${BASE}/api/events`);
}
