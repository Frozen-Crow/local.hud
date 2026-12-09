import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { catalog } from '../src/core/catalog.js';
import { containerState, ensureInstance, prepareHome } from '../src/core/plane.js';

/**
 * Every tool file, for real: `npm run test:catalog`
 *
 * Each tool is started on a plane of its own ("hudcat", ports +600, its own
 * home), has to become ready, and is then held to what its file says: every
 * port answers, every web page opens, its password exists and stays out of
 * its environment. It is removed with its data before the next one starts, so
 * the whole catalog never runs at once.
 *
 *   HUD_TOOLS=redis,mail npm run test:catalog   only those tool files
 *   HUD_PULL=1 npm run test:catalog             also tools whose image is not on this machine
 */

const enabled = process.env.HUD_IT === '1';
const PLANE = 'hudcat';
const OFFSET = 600;
const only = (process.env.HUD_TOOLS ?? '').split(',').map((kind) => kind.trim()).filter(Boolean);
const tools = catalog({ plane: PLANE, portOffset: OFFSET }).filter((tool) => only.length === 0 || only.includes(tool.kind));

const sh = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' });

/** Resolves when something accepts a connection on a local port. */
function answers(port) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port, timeout: 5_000 });
    socket.once('connect', () => resolve(socket.destroy()));
    socket.once('timeout', () => reject(new Error(`nothing answers on 127.0.0.1:${port}`)));
    socket.once('error', reject);
  });
}

describe('every tool in the catalog, on a real plane', { skip: !enabled && 'set HUD_IT=1 to run (needs Docker)' }, () => {
  let root;
  let home;
  let config;

  const planeCompose = (...args) => sh('docker', ['compose', '-p', PLANE, '-f', join(home, 'compose.yaml'), ...args]);

  before(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'hud-catalog-')));
    home = join(root, 'home');
    ({ config } = await prepareHome(home, { plane: PLANE, portOffset: OFFSET }));
  });

  after(() => {
    if (home && existsSync(join(home, 'compose.yaml'))) planeCompose('down', '-v');
    sh('docker', ['network', 'rm', PLANE]);
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it('HUD_TOOLS names tool files that exist', () => {
    assert.ok(tools.length > 0, `no tool file matches HUD_TOOLS=${process.env.HUD_TOOLS}`);
  });

  for (const tool of tools) {
    it(`${tool.id} starts, becomes ready and keeps what its file says`, async (t) => {
      if (sh('docker', ['image', 'inspect', '-f', '{{.Id}}', tool.image]).status !== 0 && process.env.HUD_PULL !== '1') {
        t.skip(`${tool.image} is not on this machine. Set HUD_PULL=1 to download it`);
        return;
      }

      try {
        await ensureInstance(home, config, tool, { force: true });
        assert.equal(await containerState(tool), 'healthy');

        const [container] = JSON.parse(sh('docker', ['container', 'inspect', tool.container]).stdout);
        assert.ok(container.State.Health, `${tool.id} has a health check, so "ready" means something`);
        assert.ok(
          container.NetworkSettings.Networks[PLANE].Aliases.includes(tool.host),
          `other containers reach it as ${tool.host}`,
        );

        // One address everywhere: the port answers on the host under the number the file gives it.
        for (const { name, port } of tool.ports) {
          await answers(port).catch((err) => assert.fail(`port "${name}": ${err.message}`));
          const bindings = container.NetworkSettings.Ports[`${port}/tcp`] ?? [];
          assert.deepEqual(bindings.map((b) => `${b.HostIp}:${b.HostPort}`), [`127.0.0.1:${port}`], `port "${name}" is on loopback only`);
        }

        for (const entry of tool.connect.filter((found) => found.link)) {
          const page = await fetch(entry.value, { signal: AbortSignal.timeout(10_000) });
          assert.ok(page.status < 400, `"${entry.label}" (${entry.value}) answered ${page.status}`);
        }

        if (tool.passwordFile) {
          const password = sh('docker', ['exec', tool.container, 'cat', tool.passwordFile]).stdout.trim();
          assert.ok(password.length >= 16, `${tool.passwordFile} holds a generated password`);
          assert.ok(!container.Config.Env.some((line) => line.includes(password)), 'the password is not in the environment');
        }

        const volumes = sh('docker', ['volume', 'ls', '-q']).stdout.split('\n');
        for (const volume of tool.volumes) assert.ok(volumes.includes(`${PLANE}_${volume}`), `volume ${volume} exists`);

        // Whatever the image keeps has a name, so "Remove, keep data" keeps it
        // and nothing is left behind that no one can find again.
        const nameless = container.Mounts.filter(
          (mount) => mount.Type === 'volume' && !tool.volumes.includes(mount.Name.replace(`${PLANE}_`, '')),
        ).map((mount) => mount.Destination);
        assert.deepEqual(
          nameless,
          [],
          `the image keeps data in ${nameless.join(', ')}. List it under "volumes" to keep it, or under "service.tmpfs" to drop it`,
        );
      } finally {
        // Make room for the next tool, whatever happened to this one.
        planeCompose('rm', '--stop', '--force', '-v', tool.service);
        for (const volume of tool.volumes) sh('docker', ['volume', 'rm', '-f', `${PLANE}_${volume}`]);
      }
    });
  }
});
