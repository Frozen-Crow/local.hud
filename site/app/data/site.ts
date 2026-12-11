/** Everything the page says, in one place, so sections only lay it out. */

export const NAV = [
  { label: 'Features', href: '#features' },
  { label: 'Tools', href: '#tools' },
  { label: 'Projects', href: '#projects' },
  { label: 'Agents', href: '#agents' },
  { label: 'Open source', href: '#open-source' },
];

export const INSTALL = 'npm i -g local.hud && hud';
/**
 * How each agent adds hud's MCP server. The commands are each CLI's own
 * `mcp add`; the files are each editor's MCP config.
 */
export const AGENT_SETUP = [
  { key: 'claude', label: 'Claude Code', command: 'claude mcp add --scope user local-hud -- hud mcp' },
  { key: 'codex', label: 'Codex', command: 'codex mcp add local-hud -- hud mcp' },
  { key: 'gemini', label: 'Gemini CLI', command: 'gemini mcp add --scope user local-hud hud mcp' },
  { key: 'grok', label: 'Grok', command: 'grok mcp add local-hud hud mcp' },
  { key: 'cursor', label: 'Cursor', file: '~/.cursor/mcp.json', json: { mcpServers: { 'local-hud': { command: 'hud', args: ['mcp'] } } } },
  { key: 'vscode', label: 'VS Code', file: '.vscode/mcp.json', json: { servers: { 'local-hud': { type: 'stdio', command: 'hud', args: ['mcp'] } } } },
  { key: 'other', label: 'Any MCP client', file: 'mcpServers config', json: { mcpServers: { 'local-hud': { command: 'hud', args: ['mcp'] } } } },
];

export const FEATURES = [
  { title: 'Provision in one click', body: 'Pick a tool and press Provision. hud pulls the image, starts it, and waits for its health check, so Running means ready.' },
  { title: 'Every version, side by side', body: 'MongoDB 8, 7 and 6, PostgreSQL 19 to 16, at the same time, each on its own port with its own data. Switch with the selector on the card.' },
  { title: 'One address, everywhere', body: 'The same <tool>.hud.localhost name and port inside Docker and on your Mac. Published on 127.0.0.1 only.' },
  { title: 'Find anything', body: 'Search by name, protocol or use, then filter and group by category, data model, protocol or state. Searching redis also finds Valkey.' },
  { title: 'Watch it run', body: 'CPU, memory and uptime on every card, logs a click away, and an activity list of everything you asked and how it ended.' },
  { title: 'Docs built in', body: 'The README, the tool format and the page spec ship with hud, matching the version you run.' },
];

export const SAFETY = [
  { title: 'No passwords in files', body: 'Each tool generates its own password inside its volume. hud reads it only when you copy it, and keeps no copy.' },
  { title: 'Loopback only', body: 'Every port is published on 127.0.0.1, so nothing else on your network can reach your databases.' },
  { title: 'Only its own page', body: 'The HUD answers under its own name and takes changes only from its own page, so another site open in your browser cannot drive it.' },
  { title: 'Tool files stay in their box', body: "A tool file can't mount your folders, run privileged or join the host network, and a synced file is checked before it is used." },
];

export const MCP_TOOLS = ['hud_status', 'list_tools', 'get_tool', 'start_tool', 'stop_tool', 'restart_tool', 'remove_tool', 'tool_logs', 'list_databases', 'create_database', 'save_database', 'inspect_container', 'adopt_database', 'sync_catalog', 'read_docs'];

export const FAQ = [
  { q: 'What does it need?', a: 'Node 20 or newer, and Docker with a recent Docker Compose. Docker Desktop on macOS has both. Give Docker enough memory for what you run: 8 GB is comfortable for several databases at once.' },
  { q: 'Which systems does it run on?', a: 'It is built and tested on macOS with Docker Desktop. Linux with Docker should work, and the HUD can only start Docker for you on macOS. Windows has not been tried.' },
  { q: 'Where does my data live?', a: "In each tool's Docker volume, on your machine. A project database (MongoDB, PostgreSQL, TimescaleDB, pgvector, MySQL, MariaDB, ClickHouse or CouchDB) is also saved into the project's own folder on docker compose down, so it survives the plane being rebuilt." },
  { q: 'Do my projects have to change?', a: 'Only to point at the shared tool: join the hud network and use its address. For MongoDB, PostgreSQL, TimescaleDB, pgvector, MySQL, MariaDB, ClickHouse and CouchDB you can declare it as a Compose service and get a database and login per project. Test suites that expect MongoDB on localhost:27017 can use MongoDB for tests, which needs no login.' },
  { q: 'How do I get new tools?', a: 'Run hud sync, or press Sync catalog on the page. It fetches the tool files added on GitHub since your version, without reinstalling.' },
  { q: 'How do I update?', a: 'Run npm install -g local.hud@latest, then hud stop && hud. The tools keep running through an update, and their data stays where it was. Coming from 0.2, update rather than sync: 0.3 can read tool files that 0.2 skips. After an update, press Sync catalog to bring in tools added since your version was released.' },
  { q: 'Is it free?', a: 'Yes. It is open source under the MIT license.' },
];
