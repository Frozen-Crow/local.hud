import { createInterface } from 'node:readline';

/**
 * The Model Context Protocol, as much of it as a server of tools needs:
 * JSON-RPC 2.0 messages, one per line, over stdin and stdout.
 *
 * stdout carries the protocol and nothing else, so anything meant for a
 * person goes to stderr.
 */

/** Newest first. A client asking for one of these gets it; any other gets the first. */
export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

/**
 * Check a tool call's arguments against the tool's schema, as far as the
 * schemas here go: an object of strings and integers, some required, some
 * from a list, nothing else. Returns what is wrong, or null.
 */
export function checkArguments(schema, args) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return 'the arguments must be an object';
  for (const name of schema.required ?? []) {
    if (args[name] === undefined) return `"${name}" is required`;
  }
  for (const [name, value] of Object.entries(args)) {
    const rule = schema.properties?.[name];
    if (!rule) return `there is no argument "${name}". The arguments are: ${Object.keys(schema.properties ?? {}).join(', ') || 'none'}`;
    if (rule.type === 'string' && typeof value !== 'string') return `"${name}" must be a string`;
    if (rule.type === 'integer' && !Number.isInteger(value)) return `"${name}" must be a whole number`;
    if (rule.minimum !== undefined && value < rule.minimum) return `"${name}" must be at least ${rule.minimum}`;
    if (rule.maximum !== undefined && value > rule.maximum) return `"${name}" must be at most ${rule.maximum}`;
    if (rule.enum && !rule.enum.includes(value)) return `"${name}" must be one of: ${rule.enum.join(', ')}`;
    if (rule.pattern && !new RegExp(rule.pattern).test(value)) return `"${name}" does not have the right form (${rule.pattern})`;
  }
  return null;
}

/**
 * @param {{
 *   info: { name: string, version: string },
 *   instructions?: string,
 *   tools: { name: string, title?: string, description: string, inputSchema: object, annotations?: object,
 *            run: (args: object, context: { progress: (message: string) => void }) => Promise<string> }[],
 *   input?: NodeJS.ReadableStream,
 *   output?: NodeJS.WritableStream,
 * }} options
 * @returns {Promise<void>} resolves when the client closes the connection
 */
export function serve({ info, instructions, tools, input = process.stdin, output = process.stdout }) {
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  const send = (message) => output.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const reply = (id, result) => send({ id, result });
  const fail = (id, code, message) => send({ id, error: { code, message } });

  const methods = {
    initialize(params) {
      const asked = params?.protocolVersion;
      return {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: info,
        ...(instructions ? { instructions } : {}),
      };
    },
    ping: () => ({}),
    'tools/list': () => ({
      tools: tools.map(({ name, title, description, inputSchema, annotations }) => ({
        name,
        ...(title ? { title } : {}),
        description,
        inputSchema,
        ...(annotations ? { annotations } : {}),
      })),
    }),
    async 'tools/call'(params) {
      const tool = byName.get(params?.name);
      if (!tool) throw Object.assign(new Error(`there is no tool called "${params?.name}"`), { code: INVALID_PARAMS });
      // Progress goes to the client only when it asked for it, with a token.
      const token = params?._meta?.progressToken;
      let step = 0;
      const progress = (message) => {
        if (token === undefined) return;
        step += 1;
        send({ method: 'notifications/progress', params: { progressToken: token, progress: step, message } });
      };
      const wrong = checkArguments(tool.inputSchema, params.arguments ?? {});
      if (wrong) return { content: [{ type: 'text', text: `${tool.name}: ${wrong}` }], isError: true };
      try {
        const text = await tool.run(params.arguments ?? {}, { progress });
        return { content: [{ type: 'text', text }], isError: false };
      } catch (err) {
        // A tool that could not do its job says why, as a result the model can read.
        const hint = err.hint ? `\n${err.hint}` : '';
        return { content: [{ type: 'text', text: `${err.message}${hint}` }], isError: true };
      }
    },
  };

  async function handle(message) {
    if (message?.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      if (message && 'id' in message && !('method' in message)) return; // a reply to us; we ask nothing
      return fail(message?.id ?? null, INVALID_REQUEST, 'not a JSON-RPC 2.0 request');
    }
    const isRequest = 'id' in message;
    const method = methods[message.method];
    if (!isRequest) return; // notifications (initialized, cancelled) need no answer
    if (!method) return fail(message.id, METHOD_NOT_FOUND, `method "${message.method}" is not supported`);
    try {
      reply(message.id, await method(message.params));
    } catch (err) {
      fail(message.id, err.code ?? INTERNAL_ERROR, err.message);
    }
  }

  return new Promise((resolve) => {
    const lines = createInterface({ input, crlfDelay: Infinity });
    const pending = new Set();
    lines.on('line', (line) => {
      if (!line.trim()) return;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        fail(null, PARSE_ERROR, 'not valid JSON');
        return;
      }
      // Requests run side by side: a slow start does not hold up a quick status.
      const done = handle(message).finally(() => pending.delete(done));
      pending.add(done);
    });
    lines.on('close', () => Promise.allSettled([...pending]).then(() => resolve()));
  });
}
