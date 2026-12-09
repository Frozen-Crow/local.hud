import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { HudError } from './errors.js';

/**
 * Run a command and collect its output.
 *
 * `stdin` and `stdout` take streams for the cases where the data is a database
 * dump and must not be held in memory.
 *
 * @param {string} cmd
 * @param {string[]} args
 * @param {{
 *   env?: NodeJS.ProcessEnv,
 *   cwd?: string,
 *   input?: string,
 *   stdin?: import('node:stream').Readable,
 *   stdout?: import('node:stream').Writable,
 *   timeoutMs?: number,
 * }} [opts]
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
export async function run(cmd, args, opts = {}) {
  const child = spawn(cmd, args, {
    cwd: opts.cwd,
    env: opts.env ?? process.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  // A Docker that is starting or shutting down can leave its CLI hanging.
  // Callers that poll give a limit and get an ordinary failure back.
  const timer = opts.timeoutMs
    ? setTimeout(() => {
        stderr += `\n"${cmd} ${args[0] ?? ''}" did not finish within ${opts.timeoutMs / 1000}s`;
        child.kill('SIGKILL');
      }, opts.timeoutMs)
    : null;

  const exited = new Promise((resolve, reject) => {
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(
        err.code === 'ENOENT' ? new HudError(`"${cmd}" is not installed or not on PATH`) : err,
      );
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code ?? 1);
    });
  });
  let streamError;
  const streams = [];

  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    stderr += chunk;
  });

  if (opts.stdout) {
    // If the destination fails (disk full, no permission) the command would
    // block forever on a pipe nobody reads. Stop it instead.
    streams.push(
      pipeline(child.stdout, opts.stdout).catch((err) => {
        streamError ??= err;
        child.kill('SIGKILL');
      }),
    );
  } else {
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      stdout += chunk;
    });
  }

  if (opts.stdin) {
    streams.push(
      pipeline(opts.stdin, child.stdin).catch((err) => {
        // The command closing its stdin early is its own business; its exit
        // code tells the story. A source we could not read is ours.
        if (err.code !== 'EPIPE' && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') {
          streamError ??= err;
          child.kill('SIGKILL');
        }
      }),
    );
  } else {
    child.stdin.on('error', () => {});
    child.stdin.end(opts.input ?? '');
  }

  const code = await exited;
  await Promise.all(streams);
  if (streamError) throw new HudError(streamError.message);
  return { code, stdout, stderr };
}

/**
 * The environment for hud's own `docker compose` calls.
 *
 * Compose hands a provider the calling project's COMPOSE_PROJECT_NAME, and the
 * user's shell may carry COMPOSE_FILE and friends. None of them may leak into
 * a command that is meant for the plane.
 */
export function planeEnv(env = process.env) {
  const clean = {};
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith('COMPOSE_')) clean[key] = value;
  }
  return clean;
}
