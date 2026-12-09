import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { PROTOCOL_VERSIONS, checkArguments, serve } from '../src/mcp/protocol.js';
import { hudTools } from '../src/mcp/tools.js';
import { HudError } from '../src/utils/errors.js';

/** An MCP session over in-memory streams: send a message, read what comes back. */
function session(options) {
  const input = new PassThrough();
  const output = new PassThrough();
  const received = [];
  let buffer = '';
  output.on('data', (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      received.push(JSON.parse(buffer.slice(0, end)));
      buffer = buffer.slice(end + 1);
    }
  });
  const done = serve({ ...options, input, output });
  let next = 1;
  return {
    received,
    raw: (line) => input.write(`${line}\n`),
    notify: (method, params) => input.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`),
    async request(method, params) {
      const id = next++;
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      for (let i = 0; i < 200; i += 1) {
        const answer = received.find((message) => message.id === id);
        if (answer) return answer;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new Error(`no answer to ${method}`);
    },
    close: () => {
      input.end();
      return done;
    },
  };
}

const echo = {
  name: 'echo',
  description: 'Says it back',
  inputSchema: { type: 'object', properties: { text: { type: 'string' }, times: { type: 'integer', minimum: 1, maximum: 3 } }, required: ['text'] },
  annotations: { readOnlyHint: true },
  async run({ text, times = 1 }, { progress }) {
    progress('thinking');
    if (text === 'boom') throw new HudError('it went boom', { hint: 'Try another word' });
    return text.repeat(times);
  },
};

test('it speaks MCP: initialize, list tools, call them, and answer pings', async () => {
  const s = session({ info: { name: 'local.hud', version: '9.9.9' }, instructions: 'Start with hud_status.', tools: [echo] });

  const init = await s.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  assert.deepEqual(init.result, {
    protocolVersion: '2025-03-26',
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: 'local.hud', version: '9.9.9' },
    instructions: 'Start with hud_status.',
  });
  // A version it does not know gets the newest it does.
  assert.equal((await s.request('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, PROTOCOL_VERSIONS[0]);
  s.notify('notifications/initialized');

  assert.deepEqual((await s.request('tools/list')).result.tools, [
    { name: 'echo', description: 'Says it back', inputSchema: echo.inputSchema, annotations: { readOnlyHint: true } },
  ]);
  assert.deepEqual((await s.request('ping')).result, {});

  const said = await s.request('tools/call', { name: 'echo', arguments: { text: 'hi', times: 2 }, _meta: { progressToken: 'p1' } });
  assert.deepEqual(said.result, { content: [{ type: 'text', text: 'hihi' }], isError: false });
  assert.deepEqual(
    s.received.find((message) => message.method === 'notifications/progress').params,
    { progressToken: 'p1', progress: 1, message: 'thinking' },
    'progress is reported when the client asked for it',
  );

  // A tool that fails tells the model why, as a result; the session goes on.
  assert.deepEqual((await s.request('tools/call', { name: 'echo', arguments: { text: 'boom' } })).result, {
    content: [{ type: 'text', text: 'it went boom\nTry another word' }],
    isError: true,
  });
  await s.close();
});

test('it refuses what it cannot do, in the protocol\'s terms', async () => {
  const s = session({ info: { name: 'x', version: '0' }, tools: [echo] });
  assert.equal((await s.request('resources/list')).error.code, -32601);
  assert.equal((await s.request('tools/call', { name: 'nope', arguments: {} })).error.code, -32602);
  s.raw('{not json');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(s.received.at(-1).error.code, -32700);
  const bad = await s.request('tools/call', { name: 'echo', arguments: { text: 'hi', times: 9 } });
  assert.deepEqual(bad.result, { content: [{ type: 'text', text: 'echo: "times" must be at most 3' }], isError: true });
  await s.close();
});

test('arguments are checked against the tool\'s schema before it runs', () => {
  const schema = {
    properties: { tool: { type: 'string' }, lines: { type: 'integer', minimum: 10 }, state: { type: 'string', enum: ['running'] }, name: { type: 'string', pattern: '^[a-z]+$' } },
    required: ['tool'],
  };
  assert.equal(checkArguments(schema, { tool: 'mail' }), null);
  assert.equal(checkArguments(schema, {}), '"tool" is required');
  assert.equal(checkArguments(schema, { tool: 7 }), '"tool" must be a string');
  assert.equal(checkArguments(schema, { tool: 'a', lines: 1.5 }), '"lines" must be a whole number');
  assert.equal(checkArguments(schema, { tool: 'a', lines: 2 }), '"lines" must be at least 10');
  assert.equal(checkArguments(schema, { tool: 'a', state: 'sideways' }), '"state" must be one of: running');
  assert.match(checkArguments(schema, { tool: 'a', name: 'Bad Name' }), /"name" does not have the right form/);
  assert.match(checkArguments(schema, { tool: 'a', colour: 'red' }), /there is no argument "colour"\. The arguments are: tool, lines, state, name/);
  assert.equal(checkArguments(schema, ['a']), 'the arguments must be an object');
});

// ---------------------------------------------------------------------------
// The tools, against a HUD that is only pretend
// ---------------------------------------------------------------------------

const version = (kind, title, id, v, state, extra = {}) => ({
  id, kind, title, version: v, name: v ? `${title} ${v}` : title, state, busy: null,
  summary: `${title} for the tests.`, category: 'databases', model: null, speaks: ['redis'], for: ['caching'],
  image: `${kind}:${v ?? 'latest'}`, host: `${id}.hud.localhost`, ports: [{ name: 'main', port: 6300 + Number(v ?? 0) }],
  connect: [{ label: 'URL', value: `redis://${id}.hud.localhost:6307/0` }], usage: null, hasDatabases: false, memory: null, cpu: null, ...extra,
});

function pretendHud(tools, { jobs = [] } = {}) {
  const asked = [];
  const state = {
    version: '0.1.2', plane: { name: 'hud' }, docker: { ok: true, version: '29' }, catalog: { syncedAt: null },
    taxonomy: { categories: [{ key: 'databases', name: 'Databases' }], speaks: [{ key: 'redis', name: 'Redis protocol' }], models: [], for: [] },
    tools, jobs, databases: {},
  };
  return {
    asked,
    hud: {
      state: async () => state,
      url: async () => 'http://hud.localhost:4830',
      get: async (path) => (asked.push(['GET', path]), { logs: 'ready to accept connections\n' }),
      run: async (path, body) => {
        asked.push(['RUN', path, body]);
        return { title: 'Start Redis 7', status: 'done', message: 'Running' };
      },
    },
  };
}

const byName = (hud) => Object.fromEntries(hudTools(hud).map((tool) => [tool.name, tool]));
const progress = { progress: () => {} };

test('a tool is named by its id, or by its kind and a version; a kind with several versions has to say which', async () => {
  const { hud, asked } = pretendHud([
    version('redis', 'Redis', 'redis-8', '8', 'absent'),
    version('redis', 'Redis', 'redis-7', '7', 'stopped'),
    version('mail', 'Mail catcher', 'mail', null, 'absent'),
  ]);
  const tools = byName(hud);
  await tools.start_tool.run({ tool: 'redis-7' }, progress);
  await tools.start_tool.run({ tool: 'redis', version: '8.2' }, progress);
  await tools.start_tool.run({ tool: 'mail' }, progress);
  assert.deepEqual(asked.map(([, path]) => path), ['/api/tools/redis-7/start', '/api/tools/redis-8/start', '/api/tools/mail/start']);
  await assert.rejects(() => tools.start_tool.run({ tool: 'redis' }, progress), /several versions: redis-8, redis-7\. Say which one/);
  await assert.rejects(() => tools.start_tool.run({ tool: 'redis', version: '5' }, progress), /Redis has no version 5\. It has: 8, 7/);
  await assert.rejects(() => tools.start_tool.run({ tool: 'nope' }, progress), /there is no tool "nope"/);
});

test('asking for what is already so is not an error, and nothing is sent', async () => {
  const { hud, asked } = pretendHud([version('redis', 'Redis', 'redis-7', '7', 'running'), version('mail', 'Mail catcher', 'mail', null, 'absent')]);
  const tools = byName(hud);
  assert.match(await tools.start_tool.run({ tool: 'redis-7' }, progress), /^Redis 7 is already running/);
  assert.match(await tools.stop_tool.run({ tool: 'mail' }, progress), /Mail catcher is not running \(not provisioned\)/);
  assert.match(await tools.remove_tool.run({ tool: 'mail' }, progress), /there is nothing to remove/);
  await assert.rejects(() => tools.restart_tool.run({ tool: 'mail' }, progress), /is not running \(not provisioned\)\. Use start_tool/);
  assert.deepEqual(asked, []);
});

test('a job that fails is an error, with the reason the HUD gave', async () => {
  const { hud } = pretendHud([version('redis', 'Redis', 'redis-7', '7', 'running')]);
  hud.run = async () => ({ title: 'Stop Redis 7', status: 'failed', message: 'Docker said no' });
  await assert.rejects(() => byName(hud).stop_tool.run({ tool: 'redis-7' }, progress), /Stop Redis 7 failed: Docker said no/);
});

test('an agent sees addresses with passwords masked, and cannot delete data or read a password', async () => {
  const secret = { label: 'URL', value: 'postgres://hud:********@postgres-16.hud.localhost:54316/hud', secret: true };
  const { hud } = pretendHud([version('postgres', 'PostgreSQL', 'postgres-16', '16', 'running', { connect: [secret] })]);
  const text = await byName(hud).get_tool.run({ tool: 'postgres-16' }, progress);
  assert.match(text, /postgres:\/\/hud:\*{8}@postgres-16/);
  assert.match(text, /password hidden; a person can copy it from the HUD/);
  const names = Object.keys(byName(hud));
  for (const forbidden of ['purge', 'delete', 'password', 'secret', 'connect']) {
    assert.ok(!names.some((name) => name.includes(forbidden)), `no tool for "${forbidden}"`);
  }
  // Every tool is described for the model, and says whether it changes anything.
  for (const tool of hudTools(hud)) {
    assert.ok(tool.description.length > 20, tool.name);
    assert.equal(typeof tool.annotations.readOnlyHint, 'boolean', tool.name);
    if (!tool.annotations.readOnlyHint) assert.equal(tool.annotations.destructiveHint, false, `${tool.name} destroys nothing`);
  }
});

test('the catalog can be searched by name, protocol, use and state', async () => {
  const { hud } = pretendHud([
    version('redis', 'Redis', 'redis-7', '7', 'running'),
    version('valkey', 'Valkey', 'valkey-9', '9', 'absent'),
    version('mail', 'Mail catcher', 'mail', null, 'absent', { speaks: ['smtp'], for: ['email'], category: 'platform' }),
  ]);
  const list = byName(hud).list_tools;
  const titles = async (args) => (await list.run(args, progress)).split('\n').filter((line) => !line.startsWith(' ')).map((line) => line.split(' [')[0]);
  assert.deepEqual(await titles({ query: 'redis protocol' }), ['Redis', 'Valkey']);
  assert.deepEqual(await titles({ state: 'running' }), ['Redis']);
  assert.deepEqual(await titles({ category: 'platform' }), ['Mail catcher']);
  assert.match(await list.run({ query: 'nothing like this' }, progress), /^No tool matches/);
  assert.match(await byName(hud).hud_status.run({}, progress), /Running \(1, 0 MB\):\n- Redis 7 \(redis-7\): running/);
});
