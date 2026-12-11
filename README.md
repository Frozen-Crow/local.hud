# local.hud

One page to provision, monitor and manage the dev tools your projects share.

Instead of a MongoDB, a Redis, a Temporal and a mail catcher in every project's
compose file, each runs once on this machine. The HUD is where you start and
stop them, see what they use, read their logs and manage the databases on them.

## Install

Needs Node 20 or newer, and Docker with a recent Docker Compose: one that
supports provider services, which is how projects get their databases.

Give Docker room for what you run. Docker Desktop starts with a few gigabytes
of memory, and a handful of databases, a Temporal and your projects' own
containers fill that quickly: every Docker command, and so the HUD, slows
down. 8 GB is comfortable for a busy plane (Docker Desktop: **Settings**,
**Resources**). The HUD shows what each tool uses on its card.

```sh
npm install -g local.hud
hud                        # starts the HUD and opens http://hud.localhost:4830
```

To update, run `npm install -g local.hud@latest`, then `hud stop && hud`. The
tools keep running through an update, and their data stays where it was.
`hud sync` fetches tools added to the catalog since your version was
released, without updating local.hud itself. `hud --version` says which
version you have.

After an update the page shows the catalog your new version shipped with: a
copy synced by the version before is set aside, so a stale file can never hide
a newer one. Press **Sync catalog** (or run `hud sync`) to bring in what was
added on GitHub since.

Right after a release, npm can answer `No matching version found` for a few
minutes, because it remembers the list of versions from before. Add
`--prefer-online` to make it ask again:
`npm install -g local.hud@latest --prefer-online`.

**Coming from 0.2?** Update rather than sync. 0.3.0 brings a database per
project to PostgreSQL, TimescaleDB, MySQL, MariaDB, ClickHouse and CouchDB,
tools that keep their data on another (Unleash on PostgreSQL), and 18 new
tools. A 0.2 copy cannot read those tool files, so `hud sync` skips them and
says so. Nothing else changes for what you run: the tools you have keep their
data, and MongoDB project databases and their `.hud/` folders work as before.

**From 0.3.5, Temporal gives each project a namespace of its own.** Projects
that used its `default` namespace keep working. To give one its own, declare
Temporal as a Compose service (`engine: temporal`, see
[A database per project](#a-database-per-project)) or press **New namespace**
on Temporal's card, and point the project's `TEMPORAL_NAMESPACE` at it.

**0.3.6 adds MongoDB for tests**: a plain MongoDB on `localhost:27017` with no
login, for test suites that expect one there and create and drop their own
databases (a project login can't). It takes the standard port, so stop any
other MongoDB on 27017 before starting it, and move its data across first if
you want to keep it: `mongodump --archive` from the old one,
`mongorestore --archive` into the new one.

**Keycloak keeps its realms in PostgreSQL 18** from 0.3.1.
Realms made with an earlier version stay in its old built-in database, which
it no longer reads. Export them first (each realm's **Realm settings**, then
**Action**, **Partial export**) and import them after updating.

A tool downloads its image the first time it is provisioned, not when hud is
installed. Most are a few hundred megabytes. Ollama (3.7 GB) and OpenTelemetry
(2.7 GB) are the large ones, so keep an eye on Docker's disk if you provision
many.

To uninstall, run `hud stop`, then `npm uninstall -g local.hud`. That leaves
the tools and their data in Docker, and `~/.hud`. Remove those from the HUD
first (**Delete with all data…** on each card) if you want them gone too.

To work on local.hud itself, see [CONTRIBUTING.md](CONTRIBUTING.md).

`hud` starts a small server in the background and opens the page. The server
talks to Docker and does nothing while no page is open. Starting it also sets
the machine up: it writes `~/.hud/compose.yaml` and creates the shared Docker
network.

| Command | |
| --- | --- |
| `hud` | Open the HUD, starting it if needed |
| `hud status` | Say whether it is running, and where |
| `hud stop` | Stop the HUD. The tools keep running |
| `hud serve` | Run it in this terminal instead of in the background |
| `hud sync` | Bring the catalog of tools up to date from GitHub |
| `hud mcp` | Serve the HUD to AI agents over MCP. See below |

## The page

Every tool has one card with its logo, state, addresses, CPU, memory and
uptime. A tool that comes in several versions has a version selector on its
card: each version is its own instance, and they can run side by side.

With many tools on one page, a toolbar finds the one you want: a search that
knows names, protocols and uses (`redis` also finds Valkey, `sql` finds every
SQL database), filters by category, state, data model, protocol and use, and
a choice of what the cards are grouped by.

- **Provision** starts a tool for the first time (and downloads its image if
  needed). **Stop** and **Start** keep its data.
- **Remove** takes the container away and keeps the data. **Delete with all
  data** removes both, after you type the tool's name.
- The detail panel has the connection details (passwords stay hidden until you
  copy them), a compose example for projects, and the tool's logs.
- For the databases that keep one per project (MongoDB, PostgreSQL,
  TimescaleDB, pgvector, MySQL, MariaDB, ClickHouse and CouchDB) the panel
  also lists every project database
  with its size, how many documents or rows it holds and the age of its saved
  copy. You can create one, save it into its folder, copy its connection
  string, or delete it.
- **Activity** shows what was asked of the HUD and how it ended.
- If Docker is not running the page says so, and on macOS offers to start it.

[`ui/SPEC.md`](ui/SPEC.md) is the full description: every button and when it
is there, how the version selector decides what to show, how search and
filters combine, and what each tab of the panel holds.

The same documentation is in the page itself, under **Docs**, as it is in the
copy you are running.

## The tools

Each tool is one YAML file in [`catalog/`](catalog/README.md). Adding a tool
or a version is a pull request with that one file.

| | Tools |
| --- | --- |
| Databases | ClickHouse, CouchDB, InfluxDB 3, MariaDB 12 to 10, MongoDB 8 to 6, MongoDB for tests, MySQL 9 and 8, Neo4j 2026 and 5, pgvector 19 to 16, PostgreSQL 19 to 16, TimescaleDB 18 to 16 |
| Caches | Dragonfly, Memcached, Redis 8 and 7, Valkey 9 and 8 |
| Search | Chroma, Elasticsearch 9 and 8, Meilisearch, OpenSearch 3 and 2, Qdrant, SearXNG, Typesense, Weaviate |
| Messaging | Kafka, Mosquitto (MQTT), NATS, RabbitMQ 4 and 3, Redpanda |
| Storage | Azurite (Azure Storage), Cloud Storage emulator (fake-gcs-server), S3 storage (RustFS) |
| AI | Browserless, Docling, Langflow, LiteLLM, MLflow, Ollama, Open WebUI |
| Observability | Bugsink, Jaeger, OpenTelemetry (Grafana, Tempo, Prometheus, Loki), Phoenix, Seq |
| Platform services | Keycloak, a mail catcher (smtp4dev), Moto (AWS services), n8n, Temporal, Unleash |
| Developer tools | Adminer, Kafka UI, pgAdmin, Redis Insight, WireMock |

The page is the list that counts: it shows what the catalog you are running
has. **Sync catalog** on the page, or `hud sync`, fetches the tools that were
added on GitHub since, without reinstalling. A synced tool file cannot reach
outside its container, and one that your copy is too old to read is skipped
and reported.

A tool's address is `<tool>-<version>.hud.localhost` and a port of its own:

| Tool | Address |
| --- | --- |
| MongoDB 7 | `mongo-7.hud.localhost:27107` |
| PostgreSQL 16 | `postgres-16.hud.localhost:54316` |
| Redis 7 | `redis://redis-7.hud.localhost:6307/0` |
| Temporal | `temporal.hud.localhost:17233`, its page on `:18233` |
| Mail catcher | SMTP `mail.hud.localhost:10025`, inbox on `:15080` |

Every address works unchanged from a container on the `hud` network and from an
app run directly on this machine: the name resolves to the container inside
the network and to 127.0.0.1 outside it, and each port has the same number in
both places. Ports are published on 127.0.0.1 only.

A project reaches a tool by joining the network:

```yaml
services:
  api:
    environment:
      REDIS_URL: redis://redis-7.hud.localhost:6307/3
    networks: [default, hud]

networks:
  hud:
    external: true
```

## From an AI agent

`hud mcp` is an MCP server, so any agent that speaks MCP (Claude Code, Codex,
Gemini CLI, Grok, Cursor, VS Code…) can see what the plane runs, start the
tool a project needs, read its logs, and write the project's `compose.yaml`
with the right addresses. It can also move a project onto local.hud: copy the
database out of the MongoDB or PostgreSQL container the project ran itself,
check it, and switch the project over. Ask it to "move this project's
database to local.hud". For example:

```sh
claude mcp add --scope user local-hud -- hud mcp
codex mcp add local-hud -- hud mcp
```

An agent cannot delete data or read admin passwords: those stay on the page.
[docs/agents.md](docs/agents.md) has the setup for other agents and the full
list of what an agent can do.

## A database per project

MongoDB, PostgreSQL, TimescaleDB, pgvector, MySQL, MariaDB, ClickHouse and
CouchDB go one step further: each project gets a database and login of its own on the shared
server. Temporal does the same with a namespace per project (`engine:
temporal`, no version), which gives the project `TEMPORAL_ADDRESS` and
`TEMPORAL_NAMESPACE`; a namespace has no login and no saved copy. A project declares the tool as a
service, and Docker Compose calls `hud` for it on `up`, `stop` and `down`.
With MongoDB:

```yaml
services:
  api:
    build: .
    depends_on: [mongodb]         # receives MONGODB_URI and MONGODB_URL
    env_file:
      - path: .hud/env            # the same values, see "Why env_file" below
        required: false
    networks: [default, hud]

  mongodb:
    provider:
      type: hud
      options:
        engine: mongo
        version: "7"              # 6, 7 or 8
    volumes:
      - ./.hud:/hud               # this project's data folder

networks:
  hud:
    external: true
```

| Compose runs | hud does |
| --- | --- |
| `up` | Starts that MongoDB if it is not running. Creates the project's database login. Loads `.hud/mongo/current.archive.gz` if the database is empty. Writes `.hud/env`. |
| `stop`, `down` | Saves the database to `.hud/mongo/current.archive.gz`. |

The others work the same way with their own `engine`. They give the project
`<SERVICE>_URL` (add `env: DATABASE_URL` under `options` for that name too),
and keep the saved copy in the tool's own format:

| `engine` | Saved copy |
| --- | --- |
| `mongo` | `.hud/mongo/current.archive.gz`, from mongodump |
| `postgres`, `timescaledb`, `pgvector` | `.hud/<engine>/current.dump`, from pg_dump |
| `mysql`, `mariadb` | `.hud/<engine>/current.sql.gz`, from mysqldump |
| `clickhouse` | `.hud/clickhouse/current.tar`, ClickHouse's own backup |
| `couchdb` | `.hud/couchdb/current.jsonl.gz`, one document per line, with its revisions and attachments |

A saved copy loads into a database under another project's name too.

What hud runs inside each tool to do this is in the tool's own file, in a
`projects:` section, so another database can get the same treatment from a
pull request with no code. See [Project databases](catalog/README.md#project-databases).

The database stays on the plane after `down`. The archive is the copy that
belongs to the project: it survives the plane being destroyed, and it can be
copied to another machine or another project.

- **`volumes`** names the project's data folder. Nothing is mounted anywhere:
  Compose resolves the path and hands it to hud, so it is right even when
  `docker compose -f` is run from another directory.
- **The variable name** is the service name plus `_URI`. A service called
  `mongodb` gives `MONGODB_URI`. For any other name, add `env: DATABASE_URL`
  under `options`.
- **Apps run on the host** read the same connection string from `.hud/env`:
  `node --env-file=.hud/env server.js`.

Rules it keeps:

- An archive is loaded only into an empty database.
- A failed load leaves the database empty, so the next `up` tries again.
- A failed dump never replaces the archive.
- An empty database never replaces an archive.
- A save problem never fails `docker compose down`. It is reported as a warning.
- A login can use its own database and nothing else on the server.

### Why `env_file`

Compose decides whether to recreate a container before it asks hud for the
connection string. If the string only arrives from hud, Compose sees a change
every time and recreates the service on every `docker compose up`. Reading
`.hud/env` gives Compose the same values up front, so a running container is
left alone. Without `env_file` everything still works; the service is just
recreated on each `up`.

When the connection string itself changes (another MongoDB version, a reset
login), Compose has already decided to keep the old container. hud then stops
that `up` once and asks you to run it again.

Use a service name without hyphens or dots. Compose turns `my-db` into
`MY-DB_URI`, which no shell can read. hud adds a usable `MY_DB_URI` beside it,
but such a service is recreated on each `up`.

### The data folder

```
.hud/
├── .gitignore               keeps the folder out of git
├── env                      connection strings, rewritten on every up
└── mongo/
    ├── tenant.json          this project's database login
    └── current.archive.gz   the last save
```

The login is a generated password for a server that listens on 127.0.0.1 only.
It is stored here, readable by you alone, so the project keeps the same
connection string when the plane is rebuilt. A database created from the HUD
without a folder gets one under `~/.hud/databases/`.

### Two folders, one project name

The database is named after the Compose project (`site-a` becomes `site_a`),
and it remembers the folder it was created for. If a second folder comes up
with the same project name, for example another worktree of the same repo, hud
refuses rather than share one database between them. Give the second copy its
own name (`docker compose -p site-a-fix up`), or move the database to the new
folder with `HUD_ADOPT=1 docker compose up`.

## How it is put together

- **The catalog** is the folder of tool files, with the taxonomy the page
  groups and filters by, and a logo per tool. hud checks them when it starts
  and derives everything else from them: the plane's Compose file, the cards,
  and the versions a project can ask for. A copy synced from GitHub is kept in
  `~/.hud/catalog` and read on top of the one that shipped.
- **A tool that needs another**, such as Unleash, Keycloak, n8n or Open WebUI
  on PostgreSQL, gets a database of its own there before it starts, like a
  project does. Its login
  and variables are in `~/.hud/tools/<id>/`.
- **The plane** is a Compose project named `hud`, written to
  `~/.hud/compose.yaml`, with one service per tool and version. A tool starts
  when it is provisioned from the HUD or asked for by a project, and then
  keeps running.
- **Passwords** for the databases are generated inside each tool's own
  Docker volume on first start. They are not in `~/.hud` or in the container's
  environment. The HUD reads one from the running tool at the moment you copy
  a connection string, and keeps no copy.
- **The HUD server** listens on 127.0.0.1. Because it can start and delete
  containers, it answers only under its own name and accepts changes only from
  its own page, so another website open in your browser cannot drive it.
- **Settings**: `HUD_PORT` moves the page off 4830. `HUD_MONGO_CACHE_GB=1` in
  `~/.hud/.env` raises MongoDB's cache from 0.5 GB (recreate the tool after).

Layout: `catalog/` (one file per tool), `src/core` (reading the catalog, the
plane, project databases, the project folder), `src/server` (state, actions, HTTP),
`src/commands`, and the page in `ui/` (Vue, Tailwind, Headless UI; `layouts`,
`components/ui`, `components/<feature>`, `composables`, and the page's rules
in `lib`).

## Development

```sh
npm test                    # unit tests, every tool file, the page's rules against ui/SPEC.md. No Docker
npm run test:catalog        # every tool file for real: it starts, becomes ready, answers on its ports
npm run test:integration    # the provider and the HUD server against real Docker, about a minute
npm run dev                 # the page with hot reload, talking to a running HUD
```

The Docker suites build their own planes (`hudcat`, `hudit` and `hudui`, on
other ports, each with its own home) and remove them afterwards, so they are
safe to run while the real plane is in use. To try a change by hand without
touching the real plane:

```sh
export HUD_HOME=/tmp/hud-lab HUD_PORT=4899
hud init --plane hudlab --port-offset 900
hud
```

[CONTRIBUTING.md](CONTRIBUTING.md) says where each kind of change starts.

## Not built yet

Virtual hosts for RabbitMQ and buckets for S3 per project through the same
Compose service, named snapshots and restore from the page, database names
that follow the git worktree, two releases of one major version side by side,
buttons of a tool's own, and starting the HUD at login.

## License

[MIT](LICENSE). Tool names and logos in `catalog/` belong to their owners.
Most logo files come from [Simple Icons](https://simpleicons.org) (CC0); the
rest are each project's own mark, from its repository or website.
