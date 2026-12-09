const COMMANDS = new Set(['up', 'down', 'stop', 'metadata']);

/**
 * Parse what Compose passes after `hud compose`.
 *
 *   --project-name=site-a up --engine=mongo --version=7 mongodb
 *   --project-name site-a down mongodb
 *   metadata
 *
 * @param {string[]} argv
 * @returns {{ project?: string, command?: string, service?: string, options: Record<string, string> }}
 */
export function parseComposeArgs(argv) {
  /** @type {Record<string, string>} */
  const options = {};
  let project;
  let command;
  let service;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      let value = eq === -1 ? 'true' : arg.slice(eq + 1);
      if (key === 'project-name' && !command) {
        if (eq === -1) value = argv[(i += 1)];
        project = value;
      } else {
        options[key] = value;
      }
    } else if (!command && COMMANDS.has(arg)) {
      command = arg;
    } else {
      service = arg;
    }
  }
  return { project, command, service, options };
}

/**
 * Parse flags for hud's own commands: `--name value`, `--name=value`, `--flag`.
 *
 * @param {string[]} argv
 * @param {{ value?: string[], boolean?: string[] }} spec
 */
export function parseFlags(argv, { value = [], boolean = [] } = {}) {
  /** @type {Record<string, string | boolean>} */
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      rest.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    if (boolean.includes(key)) {
      flags[key] = true;
    } else if (value.includes(key)) {
      const next = eq === -1 ? argv[(i += 1)] : arg.slice(eq + 1);
      if (next === undefined) throw new Error(`--${key} needs a value`);
      flags[key] = next;
    } else {
      throw new Error(`unknown option --${key}`);
    }
  }
  return { flags, rest };
}
