import { hudHome } from '../core/plane.js';
import { describeSync, forgetSync, lastSync, repository, syncCatalog } from '../core/sync.js';
import { findRunning } from '../server/index.js';
import { parseFlags } from '../utils/args.js';
import { HudError } from '../utils/errors.js';

/**
 * `hud sync`: bring the catalog up to date from GitHub.
 * `hud sync --built-in`: go back to the catalog that shipped with hud.
 */
export async function syncCommand(argv) {
  let flags;
  try {
    ({ flags } = parseFlags(argv, { boolean: ['built-in'] }));
  } catch (err) {
    throw new HudError(err.message, { hint: 'Run: hud --help' });
  }
  const home = hudHome();

  if (flags['built-in']) {
    forgetSync(home);
    console.log('Back on the catalog that shipped with this hud.');
  } else {
    const result = await syncCatalog(home);
    console.log(`Catalog synced from ${repository().url}: ${describeSync(result)}.`);
    for (const problem of result.problems) console.log(`  skipped: ${problem}`);
  }

  // A HUD that is running has the old catalog in memory. Ask it to read again.
  const running = await findRunning(home);
  if (running) {
    const origin = `http://hud.localhost:${running.port}`;
    const answer = await fetch(`http://127.0.0.1:${running.port}/api/catalog/reload`, {
      method: 'POST',
      headers: { host: `hud.localhost:${running.port}`, origin, 'content-type': 'application/json' },
      body: '{}',
    }).catch(() => null);
    console.log(answer?.ok ? 'The running HUD has picked it up.' : 'Restart the HUD to see it: hud stop && hud');
  } else if (lastSync(home) || flags['built-in']) {
    console.log('The HUD shows it the next time it starts.');
  }
  return 0;
}
