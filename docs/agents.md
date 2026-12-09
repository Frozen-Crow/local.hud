# Use it from an AI agent

`hud mcp` makes local.hud available to AI agents such as Claude Code, Cursor
or Claude Desktop, through the [Model Context Protocol](https://modelcontextprotocol.io).
An agent can then see what the plane runs, start the tool a project needs,
read its logs when it misbehaves, and write the project's `compose.yaml`
with the right addresses, without you copying anything across.

## Set it up

The server runs on your machine and talks to the agent over stdin and
stdout. It needs `hud` on your PATH, from `npm install -g local.hud`.

**Claude Code**, for every project on this machine:

```sh
claude mcp add --scope user local-hud -- hud mcp
```

**Anything that reads an `mcpServers` file** (Claude Desktop, Cursor and
others):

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
| `list_databases` | The project databases on a MongoDB version |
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
  masked. A project should not run as the admin anyway: MongoDB projects get
  a login of their own through Docker Compose or `create_database`, and that
  login's connection string is written to the project's `.hud/env`, where the
  project reads it.

## Try it

With the server added, ask the agent things like:

- "What's running on local.hud?"
- "Add Redis to this project using local.hud."
- "Postgres is unhealthy, find out why."
