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
| `list_databases` | The project databases on a tool that keeps one per project (MongoDB, PostgreSQL, TimescaleDB, pgvector, MySQL, MariaDB, ClickHouse, CouchDB) |
| `create_database` | A database and login for a project folder. The connection string goes to the folder's `env` file |
| `save_database` | Save a project database into its folder now |
| `sync_catalog` | Fetch the tools added on GitHub since this version |
| `read_docs` | These pages |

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
