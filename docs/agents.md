# Use it from an AI agent

`hud mcp` makes local.hud available to any AI agent that speaks the
[Model Context Protocol](https://modelcontextprotocol.io): Claude Code, Codex,
Gemini CLI, Grok, Cursor, VS Code, Claude Desktop and others. An agent can
then see what the plane runs, start the tool a project needs, read its logs
when it misbehaves, and write the project's `compose.yaml` with the right
addresses, without you copying anything across.

## Set it up

The server runs on your machine and talks to the agent over stdin and
stdout. It needs `hud` on your PATH, from `npm install -g local.hud`.

**Agents with a command for it:**

| Agent | Command |
| --- | --- |
| Claude Code | `claude mcp add --scope user local-hud -- hud mcp` |
| Codex | `codex mcp add local-hud -- hud mcp` |
| Gemini CLI | `gemini mcp add --scope user local-hud hud mcp` |
| Grok | `grok mcp add local-hud hud mcp` |

**Cursor, Claude Desktop, Windsurf and anything else that reads an
`mcpServers` file** (for Cursor, `~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "local-hud": {
      "command": "hud",
      "args": ["mcp"]
    }
  }
}
```

**VS Code**, in `.vscode/mcp.json`:

```json
{
  "servers": {
    "local-hud": {
      "type": "stdio",
      "command": "hud",
      "args": ["mcp"]
    }
  }
}
```

The agent starts `hud mcp` when it needs it. That starts the HUD too, if it
is not running, the same way `hud` does.

## What an agent can do

| Tool | Does |
| --- | --- |
| `hud_status` | Whether Docker is up, what is running and how much memory it uses |
| `list_tools` | The catalog, narrowed by words (`redis`, `sql`, `queues`), category or state |
| `get_tool` | One tool's state, addresses, and the `compose.yaml` a project uses to reach it |
| `start_tool` | Provision a tool, or start it again, and wait until it is ready |
| `stop_tool` | Stop a tool. Its data is kept |
| `restart_tool` | Restart a tool and wait until it is ready |
| `remove_tool` | Remove a tool's container. Its data is kept |
| `tool_logs` | The last lines a tool wrote |
| `list_databases` | The project databases on a tool that keeps one per project (MongoDB, PostgreSQL, TimescaleDB, pgvector, MySQL, MariaDB, ClickHouse, CouchDB), and Temporal's namespaces |
| `create_database` | A database and login for a project folder. The connection string goes to the folder's `env` file |
| `save_database` | Save a project database into its folder now |
| `inspect_container` | What is in a database container local.hud does not run: engine, version, and every database with exact counts. Reads only |
| `adopt_database` | Copy one database out of such a container into a project's own database on local.hud: backed up first, loaded into an empty database, counted on both sides. The source is never changed |
| `sync_catalog` | Fetch the tools added on GitHub since this version |
| `read_docs` | These pages |

### Moving a project onto local.hud

A project that runs a MongoDB or PostgreSQL of its own moves in three steps,
which an agent can do on its own:

1. `inspect_container` on the old container shows its databases. One container
   can hold other projects' databases too: adopt only this project's, and leave
   it running while anything else uses it.
2. `adopt_database` copies the project's database into its folder's database
   on local.hud. A copy of the original goes to `~/.hud/backups` first, and the
   counts of documents or rows have to match on both sides.
3. The project then reads its connection string from `.hud/env` (or its own
   local config), and its compose service becomes the local.hud provider that
   `get_tool` shows. The old container can be stopped once nothing uses it.

Everything an agent does goes through the HUD, so it is checked the same way
as a click, waits its turn with whatever else is happening to that tool, and
shows up in Activity on the page.

## What it cannot do

Two things are left to you, on the page:

- **Deleting data.** "Delete with all data…" and deleting a project database
  cannot be undone, so an agent cannot do either.
- **Reading admin passwords.** An agent sees addresses with the password
  masked. A project should not run as the admin anyway: on a database that
  keeps one per project, a project gets a login of its own through Docker Compose or `create_database`, and that
  login's connection string is written to the project's `.hud/env`, where the
  project reads it.

## Try it

With the server added, ask the agent things like:

- "What's running on local.hud?"
- "Add Redis to this project using local.hud."
- "Postgres is unhealthy, find out why."
