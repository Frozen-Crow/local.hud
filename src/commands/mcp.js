import { createHudClient } from '../mcp/client.js';
import { serve } from '../mcp/protocol.js';
import { INSTRUCTIONS, hudTools } from '../mcp/tools.js';
import { version } from '../server/index.js';

/**
 * `hud mcp`: an MCP server on stdin and stdout, for agents such as Claude Code.
 *
 * It starts the HUD if it is not running, and acts through it.
 */
export async function mcpCommand() {
  await serve({
    info: { name: 'local.hud', title: 'local.hud', version: version() },
    instructions: INSTRUCTIONS,
    tools: hudTools(createHudClient()),
  });
  return 0;
}
