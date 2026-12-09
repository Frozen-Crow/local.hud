import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { checkConfig } from '../src/core/plane.js';
import { allowedHosts, createHudServer } from '../src/server/http.js';
import { hudUrl, wantedPort } from '../src/server/index.js';
import { Jobs } from '../src/server/jobs.js';
import { describeContainer, parseSize, parseStats } from '../src/server/monitor.js';
import { HudError } from '../src/utils/errors.js';

// None of this touches Docker. The server is given a monitor that answers
// from memory, and only requests that stop before any action are sent.

test('parseSize reads the sizes Docker prints', () => {
  assert.equal(parseSize('265.8MiB'), 278_711_501);
  assert.equal(parseSize('3.825GiB'), 4_107_062_477);
  assert.equal(parseSize(' 5.1kB '), 5100);
  assert.equal(parseSize('0B'), 0);
  assert.equal(parseSize('n/a'), null);
});

test('parseStats turns one line of docker stats into numbers', () => {
  const line = JSON.stringify({ Name: 'hud-mongo-7', CPUPerc: '0.96%', MemUsage: '152MiB / 3.825GiB', PIDs: '48' });
  assert.deepEqual(parseStats(line), {
    name: 'hud-mongo-7',
    cpu: 0.96,
    memory: { used: 159_383_552, limit: 4_107_062_477 },
  });
});

test('describeContainer says what a container state means to a person', () => {
  const started = '2026-12-08T20:00:00Z';
  const running = (health) => ({ State: { Running: true, StartedAt: started, ...(health ? { Health: { Status: health } } : {}) } });
  assert.deepEqual(describeContainer(undefined), { state: 'absent', startedAt: null, exitCode: null });
  assert.equal(describeContainer(running('healthy')).state, 'running');
  assert.equal(describeContainer(running('healthy')).startedAt, started);
  assert.equal(describeContainer(running()).state, 'running', 'a tool without a health check is up when it runs');
  assert.equal(describeContainer(running('starting')).state, 'starting');
  assert.equal(describeContainer(running('unhealthy')).state, 'unhealthy');
  assert.equal(describeContainer({ State: { Running: true, Restarting: true } }).state, 'starting');
  assert.deepEqual(describeContainer({ State: { Running: false, ExitCode: 137 } }), {
    state: 'stopped',
    startedAt: null,
    exitCode: 137,
  });
});

test('the HUD has one address, and a port that can be moved', () => {
  assert.equal(hudUrl(4830), 'http://hud.localhost:4830');
  assert.equal(wantedPort({}), 4830);
  assert.equal(wantedPort({ HUD_PORT: '4899' }), 4899);
  assert.equal(wantedPort({ HUD_PORT: '0' }), 0, 'any free port');
  assert.throws(() => wantedPort({ HUD_PORT: 'eighty' }), HudError);
  assert.deepEqual(allowedHosts(4830), ['hud.localhost:4830', 'localhost:4830', '127.0.0.1:4830', '[::1]:4830']);
});

describe('jobs', () => {
  test('a job runs in the background and reports how it ended', async () => {
    const jobs = new Jobs();
    const changes = [];
    jobs.onChange(() => changes.push(jobs.recent()[0].status));

    const job = jobs.start({ tool: 'redis-7', action: 'start', title: 'Start Redis 7' }, async (progress) => {
      progress('Starting');
      return 'Running';
    });
    assert.equal(jobs.busy().get('redis-7'), 'start');
    assert.equal(jobs.recent()[0].status, 'running');
    await job.done;

    assert.equal(jobs.busy().size, 0);
    assert.deepEqual(
      { ...jobs.recent()[0], startedAt: 0, finishedAt: 0 },
      { id: job.id, tool: 'redis-7', action: 'start', title: 'Start Redis 7', status: 'done', message: 'Running', startedAt: 0, finishedAt: 0 },
    );
    assert.deepEqual(changes, ['running', 'running', 'done']);
  });

  test('one job per tool at a time; other tools are not held up', async () => {
    const jobs = new Jobs();
    let release;
    const first = jobs.start({ tool: 'mongo-7', action: 'restart', title: 'Restart' }, () => new Promise((r) => (release = r)));
    assert.throws(
      () => jobs.start({ tool: 'mongo-7', action: 'stop', title: 'Stop' }, async () => {}),
      (err) => err instanceof HudError && /mongo-7 is busy \(restart\)/.test(err.message),
    );
    const other = jobs.start({ tool: 'redis-7', action: 'stop', title: 'Stop' }, async () => 'Stopped');
    await other.done;
    release();
    await first.done;
    assert.equal(jobs.busy().size, 0);
  });

  test('a failed job keeps the reason and the hint', async () => {
    const jobs = new Jobs();
    const job = jobs.start({ tool: 'mail', action: 'start', title: 'Start' }, async () => {
      throw new HudError('could not start mail: port is already allocated', { hint: 'Look at: docker logs hud-mail' });
    });
    await job.done;
    assert.equal(jobs.recent()[0].status, 'failed');
    assert.equal(jobs.recent()[0].message, 'could not start mail: port is already allocated. Look at: docker logs hud-mail');
  });

  test('a job is reported as ended only after the state it caused has been read', async () => {
    const jobs = new Jobs();
    const order = [];
    jobs.settle = async () => {
      order.push(`settle while ${jobs.recent()[0].status}`);
    };
    const job = jobs.start({ tool: 'temporal', action: 'stop', title: 'Stop' }, async () => {
      order.push('work');
    });
    await job.done;
    assert.deepEqual(order, ['work', 'settle while running']);
    assert.equal(jobs.recent()[0].status, 'done');
  });
});

describe('the HTTP server', () => {
  let dir;
  let server;
  let port;
  const state = { version: 'test', tools: [], jobs: [] };
  const monitor = { snapshot: state, current: async () => state, watch: () => () => {} };

  const send = (method, path, headers = {}, body) =>
    new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      });
      req.on('error', reject);
      req.end(body);
    });
  const own = () => ({ host: `hud.localhost:${port}` });
  const change = (extra = {}) => ({ ...own(), origin: `http://hud.localhost:${port}`, 'content-type': 'application/json', ...extra });

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'hud-test-'));
    mkdirSync(join(dir, 'ui', 'assets'), { recursive: true });
    writeFileSync(join(dir, 'ui', 'index.html'), '<!doctype html><title>local.hud</title>');
    writeFileSync(join(dir, 'ui', 'assets', 'index-abc123.js'), 'console.log("hud")');
    writeFileSync(join(dir, 'secret.txt'), 'outside the page folder');
    const ctx = { home: join(dir, 'home'), config: checkConfig({}), jobs: new Jobs() };
    server = createHudServer({ ctx, monitor, uiDir: join(dir, 'ui'), version: 'test' });
    port = await server.listen(0);
  });
  after(async () => {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  test('answers under its own names only', async () => {
    for (const host of allowedHosts(port)) {
      assert.equal((await send('GET', '/api/ping', { host })).status, 200, host);
    }
    // A hostile site can point a name it owns at 127.0.0.1; the Host header gives it away.
    assert.equal((await send('GET', '/api/state', { host: `evil.example:${port}` })).status, 403);
    assert.equal((await send('GET', '/', { host: 'evil.example' })).status, 403);
  });

  test('reads are open to its page; state comes back as JSON with no CORS headers', async () => {
    const response = await send('GET', '/api/state', own());
    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(response.text), state);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  });

  test('changes need the page itself as origin, and JSON', async () => {
    const path = '/api/tools/redis-7/start';
    assert.equal((await send('POST', path, { ...own(), 'content-type': 'application/json' }, '{}')).status, 403, 'no origin');
    assert.equal((await send('POST', path, change({ origin: 'http://evil.example' }), '{}')).status, 403);
    assert.equal((await send('POST', path, change({ origin: `http://evil.example:${port}` }), '{}')).status, 403);
    // A plain form post is the one kind of cross-site request a browser sends without asking first.
    assert.equal((await send('POST', path, change({ 'content-type': 'application/x-www-form-urlencoded' }), 'a=b')).status, 415);
    assert.equal((await send('DELETE', '/api/tools/mongo-7/databases/site_a', own())).status, 403);
  });

  test('a request it accepts but cannot carry out is explained', async () => {
    const unknownTool = await send('POST', '/api/tools/nope/start', change(), '{}');
    assert.equal(unknownTool.status, 400);
    assert.match(JSON.parse(unknownTool.text).error, /no tool called "nope"/);

    const unknownAction = await send('POST', '/api/tools/redis-7/explode', change(), '{}');
    assert.equal(unknownAction.status, 400);

    assert.equal((await send('POST', '/api/tools/redis-7/start', change(), '{not json')).status, 400);
    assert.equal((await send('POST', '/api/tools/redis-7/databases', change(), '{"name":"x"}')).status, 400);
    assert.equal((await send('POST', '/api/tools/mongo-7/databases', change(), '{"name":"Bad Name"}')).status, 400);
    assert.equal((await send('GET', '/api/nope', own())).status, 404);
  });

  test('serves the built page, and the page for any address that is not a file', async () => {
    const page = await send('GET', '/', own());
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /text\/html/);
    assert.equal(page.headers['cache-control'], 'no-cache');

    const asset = await send('GET', '/assets/index-abc123.js', own());
    assert.match(asset.headers['content-type'], /javascript/);
    assert.match(asset.headers['cache-control'], /immutable/);

    assert.match((await send('GET', '/some/view', own())).text, /local\.hud/);
    assert.equal((await send('POST', '/', change(), '{}')).status, 405);
  });

  test('never serves a file from outside the page folder', async () => {
    for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/../../secret.txt', '/..%2fsecret.txt']) {
      const response = await send('GET', path, own());
      assert.ok(!response.text.includes('outside the page folder'), path);
    }
  });
});
