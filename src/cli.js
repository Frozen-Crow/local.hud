import { composeCommand } from './commands/compose.js';
import { openCommand, serveCommand, statusCommand, stopCommand } from './commands/hud.js';
import { initCommand } from './commands/init.js';
import { mcpCommand } from './commands/mcp.js';
import { syncCommand } from './commands/sync.js';
import { version } from './server/index.js';
import { HudError } from './utils/errors.js';
import * as protocol from './utils/protocol.js';

const HELP = `local.hud: provision, monitor and manage shared local dev tools from one page

Usage:
  hud               Open the HUD in your browser, starting it if needed.
  hud stop          Stop the HUD. Tools on the plane keep running.
  hud status        Say whether the HUD is running, and where.
  hud serve         Run the HUD in this terminal instead of in the background.
  hud sync          Bring the catalog of tools up to date from GitHub.
  hud mcp           Serve the HUD to AI agents over MCP (stdio). See the Docs.
                    --built-in goes back to the one that shipped.

Plumbing:
  hud compose ...   Called by Docker Compose for services with provider type "hud".
  hud init          Set this machine up without opening the HUD (for scripts).

  hud --version
  hud --help`;

/** @param {string[]} argv */
export async function main(argv) {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case undefined:
      case 'open':
        process.exitCode = await openCommand(rest);
        break;
      case 'serve':
        process.exitCode = await serveCommand(rest);
        break;
      case 'stop':
        process.exitCode = await stopCommand(rest);
        break;
      case 'status':
        process.exitCode = await statusCommand(rest);
        break;
      case 'compose':
        process.exitCode = await composeCommand(rest);
        break;
      case 'sync':
        process.exitCode = await syncCommand(rest);
        break;
      case 'mcp':
        process.exitCode = await mcpCommand(rest);
        break;
      case 'init':
        process.exitCode = await initCommand(rest);
        break;
      case 'version':
      case '--version':
      case '-v':
        console.log(version());
        break;
      case 'help':
      case '--help':
      case '-h':
        console.log(HELP);
        break;
      default:
        if (command.startsWith('--')) process.exitCode = await openCommand(argv);
        else throw new HudError(`unknown command "${command}"`, { hint: 'Run: hud --help' });
    }
  } catch (err) {
    process.exitCode = 1;
    const known = err instanceof HudError;
    const message = known ? err.message : `unexpected error: ${err.message}`;
    if (command === 'compose') {
      // Compose shows this line as the reason the command failed.
      protocol.error([message, known ? err.hint : undefined].filter(Boolean).join('. '));
    } else {
      console.error(`hud: ${message}`);
      if (known && err.hint) console.error(`     ${err.hint}`);
    }
    if (!known) console.error(err.stack);
  }
}
