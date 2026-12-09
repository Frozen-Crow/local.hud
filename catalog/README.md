# The catalog

Each YAML file in this folder is one tool the HUD can provision. A file says
what runs (an image, its ports, its volumes) and what the HUD shows for it (its
card, its addresses, how a project uses it).

Adding a tool, or a version of one, is a change to this folder only. There is
no JavaScript or Vue to write.

## Add a tool

1. Copy the file closest to what you are adding:
   - [`redis.yaml`](redis.yaml): a server with one port.
   - [`mail.yaml`](mail.yaml): something with a web page.
   - [`postgres.yaml`](postgres.yaml): something with a password.
2. Name it `<kind>.yaml`, in lowercase letters and digits. The name becomes the
   tool's id, its address (`<kind>.hud.localhost`) and its container
   (`hud-<kind>`), so it cannot be changed later without moving people's data.
3. Fill in the [fields](#fields).
4. Run `npm test`. It checks the file and says what to fix, by field.
5. Try it. The HUD reads the catalog when it starts, so restart it
   (`hud stop && hud`) and provision the tool from its card. To keep your own
   plane out of it, use a second one: see "Development" in the
   [README](../README.md#development).
6. Run `HUD_TOOLS=<kind> npm run test:catalog`. It starts the tool on a
   throwaway plane and checks what the file promises: it becomes ready, every
   port answers, every web page opens. Needs Docker.
7. Open a pull request with the one file.

## Add a version

Add it to `versions`, newest first, and run the same checks. The new version
gets its own container, address, port and data, and an entry in the card's
version selector. Nothing happens to the versions people already run.

Taking a version out of `versions` takes it off the page, but leaves its
container and data on machines that had provisioned it. Say so in the pull
request.

## A complete file

```yaml
# Redis: one shared server per major version.
name: Redis
group: Databases
summary: One shared server with 64 numbered databases. Give each project its own number.

versions: ["7"]

# ---- What runs ----
image: redis:{{version}}-alpine

ports:
  redis: 6300          # 6307 for version 7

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
| `group` | yes | The heading its card goes under: `Databases`, `Services`, or a new one. |
| `summary` | yes | One line on what it is for. At most 100 characters. |
| `versions` | no | Major versions as whole numbers, newest first: `["8", "7"]`. Each is its own instance. Leave it out for a tool that has one instance. |
| `image` | yes | The image, with a tag. With `versions`, the tag must use `{{version}}`. |
| `ports` | yes | `name: number`, at least one. The first is the main one. See [Ports](#ports). |
| `volumes` | no | `name: /path/in/container` for everything the tool has to keep. |
| `password_file` | no | The path inside the container where the tool keeps the password it generated. See [Passwords](#passwords). |
| `projects` | no | `mongo`, when hud can give each project its own database on this tool. See [Project databases](#project-databases). |
| `service` | no | Anything else the Compose service needs: `command`, `entrypoint`, `environment`, `healthcheck`. See [The service](#the-service). |
| `connect` | yes | The addresses people copy or open, in order. See [Addresses](#addresses). |
| `usage` | no | How a project uses the tool. See [Usage](#usage). |

## Placeholders

Write these in `image`, `service`, `connect` and `usage`. hud fills them in for
each instance.

| Placeholder | Becomes | Example |
| --- | --- | --- |
| `{{id}}` | The instance's id | `mongo-7` |
| `{{version}}` | Its version. Only in a file with `versions` | `7` |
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
  version 7. Leave room above the base for the versions to come.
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

## Project databases

`projects: mongo` tells hud it can create a database and login per project on
this tool, when a project asks through Docker Compose or someone uses the
Databases tab. hud signs in to do that, so the file has to provide:

- a root user named `hud`, whose password is in `password_file`
- a replica set named `{{container}}`, reachable as `{{host}}:{{port}}`
- `mongosh`, `mongodump` and `mongorestore` in the image

`mongo` is the only engine so far.

## Not supported yet

- Versions that are not whole numbers, such as 8.4. The port is the base plus
  the version.
- Buttons of a tool's own. Every tool has the same buttons, listed in
  [`ui/SPEC.md`](../ui/SPEC.md#buttons).
- A database per project for anything but MongoDB.
