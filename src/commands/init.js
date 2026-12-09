import { lookup } from 'node:dns/promises';
import { catalog } from '../core/catalog.js';
import {
  composeFile,
  dockerVersions,
  ensureNetwork,
  hudHome,
  prepareHome,
  withPlaneLock,
} from '../core/plane.js';
import { parseFlags } from '../utils/args.js';
import { HudError } from '../utils/errors.js';

const USAGE = `Usage: hud init [--plane <name>] [--port-offset <n>]

Sets up this machine without opening the HUD: creates the shared Docker network
and writes the plane's Compose file. The HUD does the same on its own when it
starts, so this is only needed in scripts.

  --plane <name>       name of the plane, its network and its containers (default: hud)
  --port-offset <n>    added to every port the plane publishes (default: 0)

Both options exist for running a second plane beside the real one, together
with HUD_HOME=<folder>.`;

/**
 * `hud init`: everything a machine needs before a project can ask for a tool.
 *
 * It starts nothing. Tools start the first time they are asked for, and each
 * one generates its own root password inside its own volume, so init writes no
 * secret to the host.
 *
 * @param {string[]} argv
 * @returns {Promise<number>} exit code
 */
export async function initCommand(argv, { out = console.log } = {}) {
  let flags;
  try {
    ({ flags } = parseFlags(argv, { value: ['plane', 'port-offset'], boolean: ['help'] }));
  } catch (err) {
    throw new HudError(err.message, { hint: 'Run: hud init --help' });
  }
  if (flags.help) {
    out(USAGE);
    return 0;
  }

  const docker = await dockerVersions();
  const home = hudHome();
  const { config, planeFile } = await prepareHome(home, {
    plane: flags.plane,
    portOffset: flags['port-offset'] === undefined ? undefined : Number(flags['port-offset']),
  });
  const networkCreated = await withPlaneLock(home, () => ensureNetwork(config));

  const hosts = catalog(config).map((tool) => tool.host);
  const address = await lookup(hosts[0]).then(
    (found) => found.address,
    () => null,
  );
  const loopback = address === '::1' || Boolean(address?.startsWith('127.'));

  out('hud init');
  out(`  docker       ${docker.engine} with Compose ${docker.compose}`);
  out(`  home         ${home}`);
  out(`  network      ${config.plane} (${networkCreated ? 'created' : 'already there'})`);
  out(`  plane file   ${composeFile(home)} (${planeFile})`);
  if (loopback) {
    out(`  hostnames    ${hosts[0]} resolves to ${address}`);
  } else {
    out(`  hostnames    ${hosts[0]} does NOT resolve to this machine (got ${address ?? 'nothing'})`);
    out('               Apps run on the host will not find the plane. Add this line to /etc/hosts:');
    out(`               127.0.0.1 ${hosts.join(' ')}`);
  }
  if (planeFile === 'updated') {
    out('');
    out('The plane file changed. Tools that are already running keep their old');
    out('definition until they are recreated:');
    out(`  docker compose -p ${config.plane} -f ${composeFile(home)} up -d`);
  }
  out('');
  out('Ready. Run "hud" to open the HUD and start tools from there.');
  return 0;
}
