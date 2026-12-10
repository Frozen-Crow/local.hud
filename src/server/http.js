import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { logoFile } from '../core/catalog.js';
import { HudError } from '../utils/errors.js';
import * as actions from './actions.js';
import { docsIndex, docsPage } from './docs.js';

/**
 * The HUD's HTTP server: the page, a small JSON API, and a stream of state.
 *
 * It can start and delete containers, so it must only obey its own page.
 * It listens on loopback, answers only when the Host header names it (which
 * stops a hostile site from reaching it through a DNS name it controls), and
 * accepts changes only from its own origin as JSON (which stops another site's
 * page from submitting them through the visitor's browser). It sends no CORS
 * headers, so no other origin can read its answers either.
 */

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

const NOT_BUILT = `The HUD page has not been built yet.

Run this in the local.hud folder, then reload:

  npm install && npm run build
`;

/** The names a browser may use for this server. */
export function allowedHosts(port) {
  return ['hud.localhost', 'localhost', '127.0.0.1', '[::1]'].map((host) => `${host}:${port}`);
}

/**
 * @param {{
 *   ctx: import('./actions.js').Context,
 *   monitor: import('./monitor.js').Monitor,
 *   uiDir: string,
 *   version: string,
 * }} options
 */
export function createHudServer({ ctx, monitor, uiDir, version }) {
  const streams = new Set();
  let hosts = [];

  const routes = [
    ['GET', /^\/api\/ping$/, () => ({ name: 'local.hud', version, plane: ctx.config.plane })],
    ['GET', /^\/api\/state$/, () => monitor.current()],
    ['POST', /^\/api\/docker\/start$/, () => started(actions.startDocker(ctx))],
    ['POST', /^\/api\/catalog\/sync$/, () => started(actions.syncCatalog(ctx))],
    ['POST', /^\/api\/catalog\/reload$/, () => actions.reloadTools(ctx)],
    ['GET', /^\/api\/docs$/, () => ({ pages: docsIndex() })],
    ['GET', /^\/api\/docs\/([\w-]+)$/, ([slug]) => docsPage(slug)],
    ['GET', /^\/api\/tools\/([\w-]+)\/logs$/, async ([id], { query }) => ({
      logs: await actions.toolLogs(ctx, id, query.get('lines')),
    })],
    ['GET', /^\/api\/tools\/([\w-]+)\/connect$/, async ([id]) => ({
      connect: await actions.toolConnect(ctx, id),
    })],
    ['POST', /^\/api\/tools\/([\w-]+)\/databases$/, ([id], { body }) =>
      started(actions.createDatabase(ctx, id, body))],
    ['POST', /^\/api\/tools\/([\w-]+)\/databases\/([\w-]+)\/save$/, ([id, name]) =>
      started(actions.saveDatabase(ctx, id, name))],
    ['GET', /^\/api\/tools\/([\w-]+)\/databases\/([\w-]+)\/uri$/, async ([id, name]) => ({
      uri: await actions.databaseUri(ctx, id, name),
    })],
    ['DELETE', /^\/api\/tools\/([\w-]+)\/databases\/([\w-]+)$/, ([id, name]) =>
      started(actions.removeDatabase(ctx, id, name))],
    // A container hud does not run: what is in it, and copying one of its databases in.
    ['POST', /^\/api\/containers\/([\w.-]+)\/databases$/, async ([container], { body }) =>
      actions.inspectContainer(ctx, container, { user: body?.user, password: body?.password, port: body?.port })],
    ['POST', /^\/api\/adopt$/, (_, { body }) => started(actions.adoptDatabase(ctx, body ?? {}))],
    ['POST', /^\/api\/tools\/([\w-]+)\/([a-z]+)$/, ([id, action]) =>
      started(actions.runToolAction(ctx, id, action))],
  ];

  async function handle(req, res) {
    const url = new URL(req.url, 'http://hud.localhost');
    if (!hosts.includes(req.headers.host)) return send(res, 403, { error: 'this address is not the HUD' });

    if (url.pathname === '/api/events' && req.method === 'GET') return stream(req, res);
    const logo = req.method === 'GET' && /^\/api\/catalog\/logo\/([a-z][a-z0-9]*)\.svg$/.exec(url.pathname);
    if (logo) return image(res, logo[1]);
    if (!url.pathname.startsWith('/api/')) return page(req, res, url.pathname);

    const changes = req.method !== 'GET';
    if (changes) {
      const origin = req.headers.origin;
      if (!origin || !hosts.includes(origin.replace(/^http:\/\//, ''))) {
        return send(res, 403, { error: 'changes are only accepted from the HUD page itself' });
      }
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
        return send(res, 415, { error: 'send changes as application/json' });
      }
    }

    for (const [method, pattern, handler] of routes) {
      const match = method === req.method && pattern.exec(url.pathname);
      if (!match) continue;
      try {
        const body = changes ? await readJson(req) : undefined;
        return send(res, 200, await handler(match.slice(1), { query: url.searchParams, body }));
      } catch (err) {
        if (err instanceof HudError) {
          return send(res, 400, { error: err.message, hint: err.hint ?? null });
        }
        console.error(err);
        return send(res, 500, { error: `unexpected error: ${err.message}` });
      }
    }
    return send(res, 404, { error: 'the HUD has no such address' });
  }

  /**
   * A tool's logo. It may have come from a catalog sync, so it is only ever
   * handed out as an image that can run nothing and load nothing.
   */
  function image(res, kind) {
    let file = null;
    try {
      file = logoFile(kind);
    } catch {
      // A catalog that cannot be read has no logos.
    }
    if (!file || !existsSync(file)) return send(res, 404, { error: 'the catalog has no logo for that tool' });
    res.writeHead(200, {
      'content-type': 'image/svg+xml',
      'content-length': statSync(file).size,
      'cache-control': 'max-age=300',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'x-content-type-options': 'nosniff',
    });
    createReadStream(file).pipe(res);
  }

  /** Server-sent events: the whole state, again whenever it changes. */
  function stream(req, res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    });
    const write = (state) => res.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
    res.write('retry: 2000\n\n');
    const unwatch = monitor.watch(write);
    // A page that just connected gets the state as it is now, read from Docker
    // first if nobody has been watching. Later messages are changes only.
    monitor.current(5_000).then(write, () => {});
    const heartbeat = setInterval(() => res.write(': still here\n\n'), 20_000);
    streams.add(res);
    req.on('close', () => {
      clearInterval(heartbeat);
      unwatch();
      streams.delete(res);
    });
  }

  function page(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'not allowed' });
    if (!existsSync(join(uiDir, 'index.html'))) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end(NOT_BUILT);
    }
    // Anything that is not a built file is a view of the single-page app.
    const wanted = normalize(join(uiDir, decodeURIComponent(pathname)));
    const inside = wanted === uiDir || wanted.startsWith(uiDir + sep);
    const isFile = inside && existsSync(wanted) && statSync(wanted).isFile();
    const file = isFile ? wanted : join(uiDir, 'index.html');
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      // Built assets carry a hash in their name; the page itself must stay fresh.
      'cache-control': file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    return createReadStream(file).pipe(res);
  }

  const listener = (req, res) => {
    handle(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) send(res, 500, { error: 'unexpected error' });
      else res.end();
    });
  };

  // Browsers may try either loopback address for a *.localhost name.
  const servers = [createServer(listener), createServer(listener)];

  return {
    /** @returns {Promise<number>} the port it listens on */
    async listen(port) {
      const actual = await listenOn(servers[0], port, '127.0.0.1');
      await listenOn(servers[1], actual, '::1').catch(() => {
        // A machine without IPv6 loopback still has the IPv4 one.
      });
      hosts = allowedHosts(actual);
      return actual;
    },
    async close() {
      for (const res of streams) res.end();
      await Promise.all(
        servers.map(
          (server) =>
            new Promise((done) => {
              if (!server.listening) return done();
              server.close(() => done());
              server.closeAllConnections?.();
            }),
        ),
      );
    },
  };
}

/** What a request that started a job gets back. */
function started(job) {
  return { job: { id: job.id, title: job.title } };
}

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(text);
}

async function readJson(req) {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 64 * 1024) throw new HudError('that request is too large');
  }
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HudError('that request is not valid JSON');
  }
}

function listenOn(server, port, host) {
  return new Promise((done, fail) => {
    const onError = (err) => {
      fail(
        err.code === 'EADDRINUSE'
          ? new HudError(`port ${port} is already in use`, {
              hint: 'Another HUD may be running (hud stop), or set HUD_PORT to another port',
            })
          : err,
      );
    };
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      done(server.address().port);
    });
  });
}
