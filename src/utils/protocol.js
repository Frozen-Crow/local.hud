/**
 * The Docker Compose provider protocol: one JSON object per line on stdout.
 * https://github.com/docker/compose/blob/main/docs/extension.md
 *
 * Nothing else may be written to stdout while Compose is listening.
 */

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

/** Shown by Compose as the service's current state. */
export const info = (text) => send({ type: 'info', message: `hud: ${text}` });

/** Shown by Compose as the reason the command failed. Compose then stops. */
export const error = (text) => send({ type: 'error', message: `hud: ${text}` });

/** Injected into dependent services as <SERVICE>_<name>. */
export const setenv = (name, value) => send({ type: 'setenv', message: `${name}=${value}` });

/** Injected into dependent services under exactly this name. */
export const rawsetenv = (name, value) => send({ type: 'rawsetenv', message: `${name}=${value}` });

/** Whether the Compose that is calling us understands a message type. */
export function accepts(type, env = process.env) {
  return (env.COMPOSE_PROVIDER_MESSAGES ?? '').split(',').includes(type);
}

/**
 * Ask Compose for this service as it resolved it. The answer has the same
 * shape as the service's entry in `docker compose config --format json`, with
 * relative bind-mount sources already made absolute against the project
 * directory.
 *
 * @returns {Promise<Record<string, any> | null>} null when Compose does not answer
 */
export function requestServiceConfig({
  input = process.stdin,
  ask = () => send({ type: 'get-service-config' }),
  timeoutMs = 15_000,
} = {}) {
  return new Promise((resolve) => {
    let buffer = '';
    const finish = (value) => {
      clearTimeout(timer);
      input.off('data', onData);
      input.off('end', onEnd);
      // We need nothing more from Compose, and an open stdin would keep the
      // process alive after the work is done.
      input.destroy();
      resolve(value);
    };
    const onData = (chunk) => {
      buffer += chunk;
      const newline = buffer.indexOf('\n');
      if (newline === -1) return;
      try {
        finish(JSON.parse(buffer.slice(0, newline)));
      } catch {
        finish(null);
      }
    };
    const onEnd = () => finish(null);
    const timer = setTimeout(() => finish(null), timeoutMs);

    input.setEncoding('utf8');
    input.on('data', onData);
    input.on('end', onEnd);
    ask();
  });
}
