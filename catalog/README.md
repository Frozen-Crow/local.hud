# The catalog

Each YAML file in this folder is one tool the HUD can provision. A file says
what runs (an image, its ports, its volumes) and what the HUD shows for it (its
card, its addresses, how a project uses it, and where it sits among the other
tools).

Adding a tool, or a version of one, is a change to this folder only. There is
no JavaScript or Vue to write. Beside the tool files are
[`taxonomy.yaml`](taxonomy.yaml), the words tools are grouped and filtered by,
and one optional logo per tool.

People get what is added here without reinstalling: **Sync catalog** on the
page, or `hud sync` in a terminal, fetches this folder from GitHub.

## Add a tool

1. Copy the file closest to what you are adding:
   - [`redis.yaml`](redis.yaml): a server with one port.
   - [`mail.yaml`](mail.yaml): something with a web page.
   - [`postgres.yaml`](postgres.yaml): something with a password.
2. Name it `<kind>.yaml`, in lowercase letters and digits. The name becomes the
   tool's id, its address (`<kind>.hud.localhost`) and its container
   (`hud-<kind>`), so it cannot be changed later without moving people's data.
3. Fill in the [fields](#fields), and place it in the [taxonomy](#taxonomy).
4. Add its logo as `<kind>.svg` if it has one. See [Logos](#logos).
5. Run `npm test`. It checks the file and says what to fix, by field.
6. Try it. The HUD reads the catalog when it starts, so restart it
   (`hud stop && hud`) and provision the tool from its card. To keep your own
   plane out of it, use a second one: see "Development" in the
   [README](../README.md#development).
7. Run `HUD_TOOLS=<kind> npm run test:catalog`. It starts the tool on a
   throwaway plane and checks what the file promises: it becomes ready, every
   port answers, every web page opens. Needs Docker.
8. Open a pull request with the file, and the logo if there is one.

## Add a version

Add it to `versions`, newest first, and run the same checks. The new version
gets its own container, address, port and data, and an entry in the card's
version selector. Nothing happens to the versions people already run.

A version is written one of two ways:

- **`"7"`**, when the image has a tag for the major version (`mongo:7`). The
  image follows that tag.
- **`"8.19.26"`**, when it has none, or to pin one release. This is still
  version 8: its id is `elasticsearch-8` and its port is the base plus 8. The
  image runs exactly what is written, as `{{tag}}`. Put it in quotes, or YAML
  reads `26.10` as the number 26.1.

Taking a version out of `versions` takes it off the page, but leaves its
container and data on machines that had provisioned it. Say so in the pull
request.

## A complete file

```yaml
# Redis: one shared server per major version.
name: Redis
summary: One shared server with 64 numbered databases. Give each project its own number.

category: caches
model: key-value
speaks: [redis]
for: [caching, sessions, queues, pub-sub]

versions: ["8", "7"]

# ---- What runs ----
image: redis:{{version}}-alpine

ports:
  redis: 6300          # 6308 for version 8, 6307 for version 7

volumes:
  data: /data

service:
  command: ["redis-server", "--port", "{{port}}", "--databases", "64", "--save", "60", "1"]
  healthcheck:
    test: ["CMD-SHELL", "redis-cli -p {{port}} ping | grep -q PONG"]

# ---- What the HUD shows ----
connect:
  - label: URL
    value: "redis://{{host}}:{{port}}/0"

usage:
  intro: Give each project its own database number at the end of the URL (0 to 63).
  environment:
    REDIS_URL: "redis://{{host}}:{{port}}/0"
```

## Fields

Where each one appears on the page is in [`ui/SPEC.md`](../ui/SPEC.md#where-a-tool-file-shows-up).

| Field | Needed | What it is |
| --- | --- | --- |
| `name` | yes | The tool's name, without a version. At most 40 characters. |
| `summary` | yes | One line on what it is for. At most 100 characters. |
| `category` | yes | What part of a stack it is. One key from [the taxonomy](#taxonomy). |
| `model` | no | The shape of what it stores or moves. One key from the taxonomy. Leave it out for a tool that holds no data of its own. |
| `speaks` | yes | The protocols and APIs a client can use with it. One or more keys from the taxonomy. |
| `for` | yes | What people reach for it to do. One or more keys from the taxonomy. |
| `versions` | no | Major versions, newest first: `["8", "7"]`, calendar ones: `["2026"]`, or exact ones: `["8.19.26"]`. Each is its own instance. Leave it out for a tool that has one instance. |
| `image` | yes | The image, with a tag. With `versions`, the tag must use `{{version}}` or `{{tag}}`. |
| `ports` | yes | `name: number`, at least one. The first is the main one. See [Ports](#ports). |
| `volumes` | no | `name: /path/in/container` for everything the tool has to keep. |
| `password_file` | no | The path inside the container where the tool keeps the password it generated. See [Passwords](#passwords). |
| `projects` | no | How the tool gives each project its own database and login: scripts hud runs in its container. See [Project databases](#project-databases). |
| `needs` | no | Databases the tool keeps on other tools, such as Unleash on PostgreSQL. See [Tools that need another](#tools-that-need-another). |
| `service` | no | Anything else the Compose service needs: `command`, `entrypoint`, `environment`, `healthcheck`. See [The service](#the-service). |
| `connect` | yes | The addresses people copy or open, in order. See [Addresses](#addresses). |
| `usage` | no | How a project uses the tool. See [Usage](#usage). |

## Placeholders

Write these in `image`, `service`, `connect` and `usage`. hud fills them in for
each instance.

| Placeholder | Becomes | Example |
| --- | --- | --- |
| `{{id}}` | The instance's id | `mongo-7` |
| `{{version}}` | Its major version. Only in a file with `versions` | `7` |
| `{{tag}}` | Its version as the file writes it. Only in a file with `versions` | `7`, or `8.19.26` |
| `{{plane}}` | The plane, which is also the network's name | `hud` |
| `{{container}}` | Its container | `hud-mongo-7` |
| `{{host}}` | Its address, the same inside Docker and on the host | `mongo-7.hud.localhost` |
| `{{port}}` | Its first port | `27107` |
| `{{ports.<name>}}` | The port with that name | `{{ports.ui}}` → `18233` |
| `{{password}}` | Its password. Only in a `connect` value marked `secret` | shown as `********` |

## Ports

A port has **the same number inside the container and on the host**. That is
what lets one address work from another container and from an app run on the
machine. So the tool must be told to listen on `{{port}}`, not on its usual
port: see `--port {{port}}` above.

- Pick base numbers between 1025 and 60000 that no other file uses. `npm test`
  refuses a clash.
- With `versions`, the version is added to each base: base 6300 gives 6307 for
  version 7, and base 40000 gives 42026 for version 2026. Leave room above the
  base for the versions to come.
- hud publishes every port on 127.0.0.1 only.

## The service

`service` is a Docker Compose service, minus the parts hud writes so that every
tool behaves the same:

| hud writes | As |
| --- | --- |
| `image` | From `image`. |
| `container_name` | `{{container}}`. |
| `restart` | `unless-stopped`. |
| `ports` | From `ports`, on 127.0.0.1, same number on both sides. |
| `volumes` | From `volumes`, as named volumes `<id>-<name>`. |
| `networks` | The plane's network, with `{{host}}` as the alias. |

Putting one of those under `service` is refused.

What `service` can set is a short list: `command`, `entrypoint`,
`environment`, `healthcheck`, `hostname`, `init`, `shm_size`,
`stop_grace_period`, `stop_signal`, `tmpfs`, `ulimits`, `user` and
`working_dir`. Anything else is refused. A tool file can reach people through
a catalog sync, so it must not be able to reach outside its container: there
is no way to mount a folder of the host, run privileged, or join the host's
network or processes.

**Name everything the image keeps.** An image can declare folders as volumes
on its own. One that is not under `volumes` becomes a nameless volume that
"Remove, keep data" cannot keep. `npm run test:catalog` fails on it: list the
folder under `volumes` to keep it, or under `service.tmpfs` to drop it.

**Give it a `healthcheck`.** "Running" on the card means the check passes, and
a project that asks for the tool waits for it. Without one, a tool counts as
ready the moment its container starts. Give `test` only: hud sets the timing
(every 2 seconds while starting, once a minute after), and any timing you add
replaces hud's.

**Dollar signs.** Compose reads this text before the container does. Write
`$$` for a `$` meant for the container's shell. A single `${NAME:-default}` is
filled in by Compose from `~/.hud/.env`, which is how a person changes a
setting such as `HUD_MONGO_CACHE_GB`.

## Passwords

**No password goes in a file.** A tool that needs one generates it inside one
of its own volumes the first time it starts, and reads it through the image's
`_FILE` variable. [`postgres.yaml`](postgres.yaml) shows the whole pattern in
four lines. An `environment` variable whose name ends in `PASSWORD`, `SECRET`,
`TOKEN` or `API_KEY` is refused: use the image's `_FILE` variant of it.

Set `password_file` to that path. The HUD reads it from the running tool at
the moment someone copies an address, and keeps no copy.

## Addresses

`connect` is a list. Each entry has a `label` and a `value`, and can be marked:

- `link: true` for a web page (`http://…`). The HUD makes it a link.
- `secret: true` for a value with `{{password}}` in it. The HUD masks it and
  shows it in the panel only.

**List the web page first.** The first address is the one people open in a
browser, and a browser pointed at an SMTP or gRPC port shows an error. Say who
the other addresses are for in their label: "SMTP, for apps".

## Usage

`usage` is what the panel shows under "Use it from a project": a sentence and
a `compose.yaml` example.

Most tools only need the variables a project sets. The HUD writes the example
around them: a service that sets them and joins the plane's network.

```yaml
usage:
  intro: Use one namespace per project so their workflows stay apart.
  service: worker                  # the example service's name. "api" if left out
  environment:
    TEMPORAL_ADDRESS: "{{host}}:{{ports.grpc}}"
    TEMPORAL_NAMESPACE: my-project
```

When that is not enough, write the whole example as `compose` in place of
`environment`, as [`mongo.yaml`](mongo.yaml) does. It is shown as written, so
here a `$` is a `$`. It has to join the plane's network by its placeholder:
`networks: [default, {{plane}}]` on the service, and `{{plane}}` declared
`external: true` under `networks`.

## Taxonomy

With many tools on one page, people find one by what it is, what it speaks and
what it is for. [`taxonomy.yaml`](taxonomy.yaml) is the list of words for
that, and a tool file picks from it:

| Field | Answers | Picks | Example |
| --- | --- | --- | --- |
| `category` | What part of a stack is it? | one | `databases` |
| `model` | What shape is the data it holds? | one, or none | `relational` |
| `speaks` | What can a client talk to it with? | one or more | `[postgres, sql]` |
| `for` | What do people use it for? | one or more | `[transactions, analytics]` |

The page groups by any of these, filters by all of them together, and
searches their names. Two tools that speak the same protocol can stand in for
each other, which is the question `speaks` is there to answer.

A word that is not in `taxonomy.yaml` is refused. To add one, add it there in
the same pull request. The lists are kept short on purpose: a word earns its
place when it answers a question someone asks, and every word has to be used
by at least one tool.

## Logos

A tool's logo is `<kind>.svg` beside its file: `postgres.svg` for
`postgres.yaml`. It is optional. A card without one shows the tool's initial.

- A single mark, square, that reads at 28 pixels. The card puts it on a white
  tile in both themes, so use the brand's colour as it is.
- Take it from [Simple Icons](https://simpleicons.org) when the tool is
  there: those are CC0. Set `fill` on the `<svg>` to the brand colour it
  lists.
- Otherwise take the project's own mark, from its repository or website: a
  favicon or icon file is usually the mark alone. Cut a wordmark down to its
  mark (the lettering is too small to read on a card), and use the version
  made for light backgrounds. Names and marks stay the trademarks of their
  owners.
- Plain SVG: no scripts, no links, nothing loaded from elsewhere, under 48 KB.
  The HUD only ever shows it as an image. An SVG that only wraps a PNG is not
  one: a tool without a vector mark keeps its initial.

## Project databases

A tool can give each project its own database and login on the shared server.
MongoDB, PostgreSQL, TimescaleDB, pgvector, MySQL, MariaDB, ClickHouse and CouchDB do. The tool
file's `projects:` section says how, as
seven short scripts hud runs inside the tool's own container. There is no
JavaScript to write.

With one, the tool gets a **Databases** tab, `create_database` and its
friends in `hud mcp`, and projects can declare it as a Compose service:

```yaml
services:
  postgres:
    provider:
      type: hud
      options:
        engine: postgres     # the tool file's name
        version: "16"
    volumes:
      - ./.hud:/hud          # the project's data folder
```

On `docker compose up`, hud gives the project a database and login, loads the
project's saved copy into it if it is empty, and writes the connection string
to `.hud/env` and into the project's services. On `down` and `stop`, it saves
the database back into `.hud/<tool>/`.

### The section

```yaml
projects:
  objects: rows                  # what its databases hold, for the Databases tab
  archive: current.dump          # the saved copy's file name, in .hud/<tool>/
  env: [URL]                     # a service named "db" gets DB_URL
  url: "postgres://{{tenant}}:{{tenant_password}}@{{host}}:{{port}}/{{tenant}}"
  reserved: [postgres, template0, template1]   # names its own server uses
  shell: sh                      # bash or sh, whichever the image has
  prelude: |                     # shared by every script
    export PGPASSWORD="$(cat "$HUD_PASSWORD_FILE")"
  scripts:
    provision: |
      ...
```

| Field | Needed | What it is |
| --- | --- | --- |
| `called` | no | What one is called, singular: `database` (the default), `namespace`. The page names its tab and buttons with it. |
| `login` | no | `true` (the default): each project gets a login and password of its own. `false` for a server without logins, such as Temporal: a project's space then belongs to its folder alone, and there is no key. |
| `objects` | yes | What its databases hold, plural: `documents`, `rows`, `workflows`. |
| `archive` | no | The file a project's saved copy goes in. A `.gz` name must hold a gzip stream. Leave it out, with the `empty`, `dump` and `restore` scripts, for a server whose data is not worth saving: there is then no **Save**, and `down` saves nothing. |
| `env` | yes | The variables a project gets, by their endings. The service's name goes in front. A list (`[URI, URL]`) gives each one the `url`; a map gives each its own value: `{ ADDRESS: "{{host}}:{{port}}", NAMESPACE: "{{tenant}}" }`, which can use `{{url}}`, `{{tenant}}` and, with a login, `{{tenant_password}}`. |
| `url` | with a list `env` | The project's connection string. `{{tenant}}` is its database and login name, `{{tenant_password}}` its password. The other placeholders work as everywhere else, but never `{{password}}`: a project never gets the admin login. |
| `reserved` | no | Names the server uses itself. A project called one of them gets `<name>_app`. |
| `shell` | no | `sh` (the default) or `bash`. |
| `prelude` | no | Shell code put before every script: functions they share. |
| `scripts` | yes | All seven below, or the first four without saved copies. |

With logins, the section needs `password_file` on the tool: the scripts sign
in as the admin with it. `catalog/temporal.yaml` is the example without logins
or saved copies: a namespace per project, its owner kept in the namespace's
description.

### What a script gets

Each script runs as `docker exec <container> <shell> -c '<prelude><script>'`.
What it needs arrives in its environment, never in its text, so a project's
name or password can't change what the script does:

| Variable | Is |
| --- | --- |
| `HUD_PORT` | The tool's first port, inside the container |
| `HUD_PORT_<NAME>` | Each of its ports by name: `HUD_PORT_NATIVE` for a port called `native` |
| `HUD_HOST`, `HUD_CONTAINER` | Its address and container name |
| `HUD_PASSWORD_FILE` | Where the admin password is, inside the container |
| `HUD_TENANT` | The project's database and login name. Lowercase letters, digits and `_`, at most 63 |
| `HUD_TENANT_PASSWORD` | The project's password (provision only) |
| `HUD_DIR` | The project's folder, which owns the database (provision only) |
| `HUD_KEY` | A fingerprint of the project's password (provision only) |
| `HUD_ADOPT` | `1` when the person asked to take the database over (provision only) |

A script that reports something prints one line, `HUD_RESULT ` and JSON, and
exits 0. Anything else it prints is ignored, and a non-zero exit is a failure
whose last error line is shown to the person.

### The scripts

| Script | Does | Reports |
| --- | --- | --- |
| `provision` | Creates the database and its login, or checks who owns them (below) | `{"status", "owner", "empty"}` |
| `inspect` | Looks, changes nothing | `{"exists", "owner", "key", "empty"}` |
| `list` | Every project database on the server | `[{"name", "objects", "bytes", "folder"}]` |
| `remove` | Drops the database and its login | `{}` |
| `empty` | Drops the data, keeps the login and who owns it | `{}` |
| `dump` | Writes the database to stdout | nothing: the dump is the output |
| `restore` | Reads a dump from stdin into the (empty) database | nothing |

`owner` and `folder` are the folder that owns a database, or `null`. `empty`
is true when it holds no collections or tables of its own.

**Who owns a database.** A login remembers the folder it was made for and the
`HUD_KEY` it was made with, somewhere only the admin can change. MongoDB keeps
them in the user's `customData`, PostgreSQL and ClickHouse in the database's
comment, MySQL and MariaDB in a `hud.owners` table, CouchDB in the database's
security object. `provision` decides:

| When the login | status | and does |
| --- | --- | --- |
| does not exist | `created` | creates it, with this folder and key |
| has this key and folder | `ok` | nothing |
| has this key, another folder | `moved` | records this folder |
| has another key, this folder | `reset` | sets this password and key |
| has another key and folder, and `HUD_ADOPT` is `1` | `adopted` | sets this password, key and folder |
| has another key and folder | `conflict` | nothing, and reports the owner |

A login must reach its own database and nothing else.

**What hud does around the scripts**, so a tool file can't get them wrong: an
archive is loaded only into an empty database; a failed `restore` is followed
by `empty`, so the next `up` starts clean; a `dump` goes to a temporary file
and replaces the saved copy only when it exited cleanly and wrote something;
an empty database never replaces a saved copy.

### Check it

`HUD_TOOLS=<tool> HUD_IT=1 node --test test/projects.integration.test.js`
runs the tool through all of the above on a throwaway plane: create, own,
move, refuse, adopt, list, save, empty, load, load under another project's
name, a failed load, and remove. It checks the newest version of each tool;
`HUD_VERSIONS=all` checks every one. It needs one entry in the test's `WRITE`
list: how to write a record through the project's own login, and count them.

A few things the eight that exist have learned:

- **Put nothing from a project into the script's text.** Check the name and
  key against what they may be (`[a-z0-9_]`, hex) at the top of the prelude;
  pass anything else (the folder) as a query parameter, base64, or a file.
- **Keep the admin password off command lines.** Read it from
  `HUD_PASSWORD_FILE` into an environment variable or an option file the
  client reads from a pipe.
- **Use `set -o pipefail`** when a dump or restore is a pipeline, or a failed
  first step looks like success.
- **A dump that names its database** (a backup, a `CREATE DATABASE`) has to load
  under another name: the test checks it.
- **Restore as the project's login when the engine allows it** (PostgreSQL's
  `--role`). When it cannot, as with TimescaleDB, whose restore writes its own
  catalog, restore as the admin and then hand what was made to the project's
  login, so nothing in its database runs with the admin's rights.

### Adopting a database

A project that ran its own MongoDB or PostgreSQL can move its data onto hud
with the `adopt_database` MCP tool. What that takes for an engine is in the
same section, under `adopt`:

```yaml
projects:
  # … as above …
  adopt:
    images: [mongo]            # image repositories it can read from, without a tag
    shell: bash                # the source image's shell
    prelude: |                 # shared by list and dump
      …
    list: |                    # in the source container
      …
    dump: |                    # in the source container
      …
    count: |                   # in this tool's container, after the projects prelude
      …
```

| Script | Runs in | Does | Reports |
| --- | --- | --- | --- |
| `list` | the source container | Its server version, and every database with an exact count of objects and its size | `{"version", "databases": [{"name", "objects", "bytes"}]}` |
| `dump` | the source container | Writes `HUD_SOURCE_DATABASE` to stdout, in this tool's archive format, so `restore` can load it | nothing: the dump is the output |
| `count` | this tool's container | The exact number of objects in `HUD_TENANT` | `{"objects"}` |

The source scripts get `HUD_SOURCE_DATABASE`, and `HUD_SOURCE_USER`,
`HUD_SOURCE_PASSWORD` and `HUD_SOURCE_PORT` when the agent gives them. They run
inside the source container, so they can also read its own environment: the
MongoDB image's `MONGO_INITDB_ROOT_USERNAME`, the PostgreSQL image's
`POSTGRES_USER` and its trusted local socket.

hud does the rest: it never changes the source, keeps a copy in
`~/.hud/backups`, loads only into an empty database, keeps a saved copy the
folder already had, and fails unless `count` matches what `list` said.
`test/hud.integration.test.js` adopts from a plain `mongo` and `postgres`
container; a new engine adds itself there.

## Tools that need another

Some tools keep their own data in a database they do not bring: Unleash keeps
its feature flags in PostgreSQL. `needs:` names that database, and hud gives
the tool one of its own, exactly as it gives one to a Compose project:

```yaml
needs:
  - engine: postgres           # a tool file with a projects: section
    version: "18"              # one of its versions; leave out for a tool without
    env:                       # the variables the tool gets
      DATABASE_URL: "{{url}}"
```

Before the tool starts, hud starts that PostgreSQL if it is not running,
creates a database and login named `hud_<id>` (`hud_unleash_8`), and writes the
variables into `~/.hud/tools/<id>/env`, which only this tool's service reads.
That folder owns the database, by the same rules as a project folder, and holds
its login. **Delete with all data** on the tool drops the database too.

| In `env` | Becomes |
| --- | --- |
| `{{url}}` | The database's connection string, from the other tool's `projects.url` |
| `{{host}}`, `{{port}}` | The other tool's address and first port |
| `{{tenant}}` | The database's name, which is also its login |
| `{{tenant_password}}` | That login's password |

A tool that wants the parts rather than a URL uses them, as a JDBC tool would:
`KC_DB_URL: "jdbc:postgresql://{{host}}:{{port}}/{{tenant}}"`.

The rules: the other tool must be in the catalog with a `projects:` section and
the version asked for, and must need nothing itself, so starting a tool starts
at most one more. The other tool's admin password never leaves its container.
The page shows on both cards which tool keeps its data where.

## Not supported yet

- Two versions with the same major number side by side, such as 8.0 and 8.4.
  The id and the port come from the major number.
- Buttons of a tool's own. Every tool has the same buttons, listed in
  [`ui/SPEC.md`](../ui/SPEC.md#buttons).
