# The HUD page

What the page shows and what every button on it does. The code in `ui/src`
follows this file.

Two parts are checked by `npm test` against the code, and are marked
**checked**: the badge words and the buttons table. Change the spec and the
code in the same pull request, or the test fails.

A tool's card is drawn from its file in [`catalog/`](../catalog/README.md).
[Where a tool file shows up](#where-a-tool-file-shows-up) lists which field
puts what on the page. Buttons are not in tool files: every tool gets the same
ones, by the rules below.

## The page

From top to bottom:

- **Header.** The name, the plane's name when it is not `hud`, how many
  versions are running and the memory they use together, and a Docker badge
  (`Docker <version>` or `Docker is down`).
- **A notice when Docker is down.** It says so and, on macOS, has a
  **Start Docker Desktop** button. Cards are dimmed and nothing on them can be
  used until Docker answers.
- **Cards, under headings.** One heading per `group`: Databases first, then
  Services, then any other heading by name. Under a heading, cards are ordered
  by name. There is one card per tool file.
- **Activity.** The last 8 things asked of the HUD, newest first, each with how
  it ended.
- **Footer.** The version of local.hud and the plane's home folder.

Clicking a tool's name opens its [panel](#the-panel) over the right side of
the page.

## A card

One card per tool, however many versions the tool comes in. A card shows one
version at a time, and everything on it is about that version: the badge, the
addresses, the numbers and the buttons.

| Part | What it shows |
| --- | --- |
| Name | The tool's name. Clicking it opens the panel on **Connect**. |
| Version | See [Versions](#versions). |
| Badge | The state of the version shown. See [States](#states). |
| Summary | One line on what the tool is for. |
| "Also running" | The other versions that are up. See [Versions](#versions). |
| Body | Depends on the state. See [States](#states). |
| Buttons | See [Buttons](#buttons). |

### States

**Checked:** the badge words.

| Badge | Means | The card's body shows |
| --- | --- | --- |
| Not provisioned | It has no container: never started, or removed. | Its image, and whether that is already on this machine or is downloaded on the first start. |
| Stopped | Its container exists and is not running. | "Stopped. Its data is kept and it uses no memory." |
| Starting | Its container runs and its check has not passed yet. | Addresses and numbers, as for Running. |
| Running | Its container runs and its check passes. | Its [addresses](#addresses), then CPU, memory and uptime, and a bar for its memory as a share of what Docker has. |
| Unhealthy | Its container runs and its check fails. | Addresses and numbers, as for Running. |
| Unknown | Docker is down, so nothing is known. | "Docker is not running, so there is nothing to show for it yet." |

While the HUD is doing something to a version, its badge says what in place of
the state (Starting, Stopping, Restarting, Removing, Deleting, Creating
database, Saving, Deleting database), and the body shows a spinner with the
latest progress. A tool does one thing at a time.

### Versions

A tool file lists its versions newest first. Each version is its own
container with its own address, port and data, so versions run side by side.

- **More than one version:** a selector next to the name. Its list has every
  version with a status dot and its state in words, and a check mark on the
  one shown.
- **One version:** the number next to the name, with nothing to choose.
- **No versions:** nothing next to the name.

The selector changes which version the card shows. It never starts or stops
anything.

Which version a card shows:

1. The one you picked, for as long as the catalog has it. The pick is kept in
   this browser.
2. Until you pick one: the newest version that is up (starting, running or
   unhealthy).
3. If none is up: the newest that is stopped.
4. Otherwise the newest.

So a card you have never touched follows what is in use: when a project brings
up MongoDB 7, the MongoDB card shows 7.

A version that is up is never hidden. When the card shows one version and
others are up, a line under the summary says `Also running: 7, 6`. Each number
is a button that switches the card to that version.

The header counts each running version on its own.

The panel has the same selector, and the card and the panel always show the
same version. The address of an open panel names the version:
`#mongo-7/connect`.

### Addresses

One row per `connect` entry of the tool file, in the file's order: a label,
the value, and a copy button.

- An entry marked `link` is a web address: the value is a link that opens the
  page in a new tab.
- An entry marked `secret` has a password in it. It is not on the card. The
  panel shows it with the password masked.

Addresses are on the card while the version is up.

### Buttons

**Checked:** this table.

`yes` the button is there and can be pressed. `off` it is there and disabled.
`–` it is not there.

| Button | Where | Not provisioned | Stopped | Starting | Running | Unhealthy | While a job runs | Only for tools with |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Provision | card, panel | yes | – | – | – | – | off | |
| Start | card, panel | – | yes | – | – | – | off | |
| Stop | card, panel | – | – | yes | yes | yes | off | |
| Databases | card | – | – | – | yes | – | yes | `projects` |
| How to connect | card menu | yes | yes | yes | yes | yes | yes | |
| Logs | card menu | off | yes | yes | yes | yes | yes | |
| Restart | card menu, panel menu | off | off | yes | yes | yes | off | |
| Remove, keep data | card menu, panel menu | off | yes | yes | yes | yes | off | |
| Delete with all data… | card menu, panel menu | yes | yes | yes | yes | yes | off | `volumes` |

"card" and "panel" are buttons in the row at the bottom of the card and at the
top of the panel. "menu" is an item under the **⋯** button next to them. While
Docker is down a tool has no buttons.

What each one does:

- **Provision** starts a version for the first time. Its image is downloaded
  if it is not on this machine.
- **Start** starts a stopped version. **Stop** stops it. Both keep its data.
- **Databases** opens the panel on **Databases**, and shows how many there
  are.
- **How to connect** opens the panel on **Connect**. **Logs** opens it on
  **Logs**.
- **Restart** restarts the container and waits until the tool is ready.
- **Remove, keep data** asks first, then stops the version and removes its
  container. Its data stays and is used again by the next **Provision**. For a
  tool without volumes it reads **Remove**.
- **Delete with all data…** removes the container and deletes its volumes. It
  cannot be undone, so you type the version's id (`mongo-7`) to confirm. It can
  be used on a version that is not provisioned, because **Remove** leaves data
  behind.

A button always acts on the version the card or panel shows, never on the
others.

## The panel

Opened by a tool's name, **How to connect**, **Logs** or **Databases**. Closed
by the ✕, by Escape, or by clicking outside it. Its address is
`#<version id>/<tab>`, so a reload or a shared link lands on the same panel.

**Top:** the tool's name, the version selector, the badge, the image, the
uptime, and the panel's buttons from the table above.

**Tabs:**

- **Connect.** Every `connect` entry, the secret ones included. A secret is
  shown masked. Copying it reads the password from the running tool at that
  moment, so the version has to be running. Below is **Use it from a
  project**: the tool file's `usage`, as a sentence and a `compose.yaml`
  example with a copy button, filled in for the version shown.
- **Databases.** Only for tools with `projects`. One row per project database:
  its name and folder, documents, size, and the age and size of its saved
  copy. **New database** creates one. **Save** writes a copy into its project
  folder now. The clipboard button copies its connection string. **Delete
  database…**, under ⋯, drops it after you type its name.
- **Logs.** The last 400 lines the version wrote. **Follow** reads them again
  every 3 seconds. **Refresh** reads them now.

## Where a tool file shows up

| Field in `catalog/<tool>.yaml` | On the page |
| --- | --- |
| `name` | The card's and the panel's name. With a version: "MongoDB 7" in Activity and in questions. |
| `group` | The heading the card is under. |
| `summary` | The line under the name. |
| `versions` | The version selector, and one entry per version in its list. |
| `image` | The body of a card that is not provisioned, and the top of the panel. |
| `connect` | The addresses on the card and in **Connect**. `link` makes one a link. `secret` keeps one off the card. |
| `usage` | **Use it from a project** in **Connect**. |
| `projects` | The **Databases** button and tab. |
| `volumes` | Whether there is a **Delete with all data…**, and whether Remove says "keep data". |
| `ports`, `service`, `password_file` | Nothing by themselves. They decide what the addresses are and whether a password can be copied. |

## Changing the page

The rules live in three small files with no Vue in them, and the components
draw from those:

| File | Decides |
| --- | --- |
| `ui/src/lib/states.js` | The states, the badge words, the words for jobs. |
| `ui/src/lib/buttons.js` | Every button: where it is, when it is there, when it can be pressed. |
| `ui/src/lib/versions.js` | Which version a card shows, and the "Also running" line. |

`test/ui-spec.test.js` reads this file and fails when the badge words or the
buttons table differ from those rules.
