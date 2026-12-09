# Contributing

Most changes are one of a few kinds, and each has one place to start.

| You want to | Change | Read first |
| --- | --- | --- |
| Add a tool, or a version of one | One YAML file in `catalog/`, and its logo. No code. | [`catalog/README.md`](catalog/README.md) |
| Add a word people can filter by | `catalog/taxonomy.yaml`, with a tool that uses it | [`catalog/README.md`](catalog/README.md#taxonomy) |
| Change the documentation | The Markdown file itself. The page shows the same files under **Docs** | The file |
| Change what the page shows or what a button does | `ui/src`, and the spec with it | [`ui/SPEC.md`](ui/SPEC.md) |
| Change how tools are run, or the Compose provider | `src/` | "How it is put together" in the [README](README.md) |

## Set up

Needs Node 20 or newer. Docker is only needed to run tools and the Docker
checks.

```sh
git clone https://github.com/Frozen-Crow/local.hud.git && cd local.hud
npm install     # also builds the page
npm test        # a second or two, no Docker
node index.js   # runs the HUD from this folder
```

To try a change without touching the plane you work with, give your copy a
plane of its own. The commands are under "Development" in the
[README](README.md#development).

## Checks

| Command | What it checks | Needs |
| --- | --- | --- |
| `npm test` | Every tool file, the page's rules against `ui/SPEC.md`, and the unit tests | Nothing |
| `npm run test:catalog` | Every tool file for real: it starts, becomes ready, answers on its ports | Docker |
| `npm run test:integration` | The Compose provider and the HUD server against real Docker | Docker |

The Docker checks build planes of their own, on other ports, and remove them
afterwards. They are safe to run while your own plane is in use.
`HUD_TOOLS=redis npm run test:catalog` runs one tool file.

`npm test` runs on every pull request.

## What a change has to keep

- **No password in any file.** A tool generates its own inside its volume. The
  checks refuse a tool file that sets one.
- **One address everywhere.** A port has the same number inside its container
  and on the host, and is published on 127.0.0.1 only.
- **The spec and the page agree.** A change to a button, a state or the version
  rules changes `ui/SPEC.md` in the same pull request. `npm test` fails when
  they differ.
- **A tool file is enough.** If adding a tool needs a change outside
  `catalog/`, the format is missing something: change the format, and its
  description in `catalog/README.md`, rather than adding a special case for one
  tool.
- **A tool file stays inside its container.** People receive tool files
  through a catalog sync. What a file may set is a fixed list, and widening it
  is a change to review with that in mind.

## Pull requests

One change per pull request. Say what you ran, and for a tool file, that you
provisioned it from its card.
