# The HUD page

What the page shows and what every button on it does. The code in `ui/src`
follows this file.

Two parts are checked by `npm test` against the code, and are marked
**checked**: the badge words and the buttons table. Change the spec and the
code in the same pull request, or the test fails. The rules for versions, for
finding a tool and for links in the documentation are tested as rules, in
`test/ui-spec.test.js` and `test/browse.test.js`.

A tool's card is drawn from its file in [`catalog/`](../catalog/README.md).
[Where a tool file shows up](#where-a-tool-file-shows-up) lists which field
puts what on the page. Buttons are not in tool files: every tool gets the same
ones, by the rules below.

## The page

The page has two places, **Tools** and **Docs**, with links to both in the
header. The address says which one is open, so a reload or a shared link
lands on the same place.

Tools, from top to bottom:

- **Header.** The name, the links to Tools and Docs, the plane's name when it
  is not `hud`, how many versions are running and the memory they use
  together, a Docker badge (`Docker <version>` or `Docker is down`), and a
  link to the project on GitHub.
- **A notice when Docker is down.** It says so and, on macOS, has a
  **Start Docker Desktop** button. Cards are dimmed and nothing on them can be
  used until Docker answers.
- **The toolbar.** See [Finding a tool](#finding-a-tool).
- **Cards, under headings.** One card per tool file. The headings are the
  catalog's categories, in the catalog's order, unless another grouping is
  chosen. Under a heading, cards are ordered by name. A heading says how many
  cards are under it, and a category says in a few words what it is.
- **The catalog.** See [The catalog](#the-catalog).
- **Activity.** The last 8 things asked of the HUD, newest first, each with how
  it ended.
- **Footer.** The version of local.hud and the plane's home folder.

Clicking a tool's name opens its [panel](#the-panel) over the right side of
the page.

## Finding a tool

The catalog has more tools than anyone uses at once. The toolbar narrows the
cards three ways, which work together.

**Search.** One box. Every word typed has to be found in a tool, in any of:
its name, its summary, its image, its versions, and the names of its category,
data model, protocols and uses. So `redis` finds Redis and also Valkey, which
speaks the Redis protocol; `sql` finds every SQL database; `postgres 18` finds
PostgreSQL. The `/` key puts the cursor in the box. Escape empties it.

**Filters.** They come from [the taxonomy](../catalog/README.md#taxonomy) and
from what is running:

| Filter | Where | Values |
| --- | --- | --- |
| Category | a row of chips | The catalog's categories |
| State | a row of chips | Running, Stopped, Not provisioned |
| Data model | the **Filters** menu | Relational, Document, Key-value and so on |
| Speaks | the **Filters** menu, and the chips on each card | The protocols and APIs a client can use |
| Good for | the **Filters** menu | What people reach for a tool to do |

- Within one filter, a tool has to match **any** of the chosen values. Across
  filters it has to match **all** of them. Search and filters apply together.
- Every value shows a count: how many tools choosing it would show, with the
  search and the other filters applied. A value that leads nowhere is greyed.
- A tool with several versions is in every state one of its versions is in. It
  is "Not provisioned" only when none of its versions has a container.
- While anything narrows the list, a line says `8 of 21 tools` and lists what
  is switched on. Each item removes itself when clicked, and **Clear all**
  removes everything, the search included.
- When nothing matches, the page says so and offers **Show every tool**.

**Group by.** What the cards are put under: Category (as it starts), Data
model, What it speaks, What it is good for, State, or No groups. A tool with
several values for the grouping is listed under each of them. A tool with
none is listed last, under Other. A heading with no cards is not shown. The
choice is kept in this browser. The search and filters are not: they start
empty on every visit.

## A card

One card per tool, however many versions the tool comes in. A card shows one
version at a time, and everything on it is about that version: the badge, the
addresses, the numbers and the buttons.

| Part | What it shows |
| --- | --- |
| Logo | The tool's mark on a white tile, or its initial when the catalog has no logo for it. |
| Name | The tool's name, beside the logo. Clicking it opens the panel on **Connect**. |
| Version | See [Versions](#versions). |
| Badge | The state of the version shown, under the name. See [States](#states). |
| Summary | One line on what the tool is for. |
| Speaks | One chip per protocol or API. Clicking one filters the page by it, and clicking it again takes the filter away. |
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
- **Databases** opens the panel on **Databases**. The card and the tab use
  the tool's own word for them, `projects.called` in its file: **Namespaces**
  for Temporal. It shows how many there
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
  behind. For a tool that keeps its data on another (`needs`), it drops that
  database too, and the question says so. On a tool others keep their data on,
  the question names them.

A button always acts on the version the card or panel shows, never on the
others.

## The catalog

A section under the cards says where the list of tools comes from and how to
add to it:

- How many tools there are, and whether the list is the one that came with
  this copy of local.hud or was synced from GitHub, and how long ago.
- **Sync catalog** fetches the tool files, logos and taxonomy from the
  project's `catalog/` folder on GitHub. New tools and newer versions of tool
  files appear at once, without reinstalling. It shows in Activity, with what
  was added and updated. `hud sync` in a terminal does the same.
- **Add a tool** opens the documentation on writing a tool file.
- **Ask for one on GitHub** opens a new issue.

A synced file that this copy of local.hud is too old to read is not used. The
section lists such files, and everything else keeps working. A sync never
removes a tool, and it changes nothing that is running until that tool is
started again.

## Documentation

**Docs** shows the project's own Markdown files as pages, read from this
installation, so they describe the version that is running:

| Page | File |
| --- | --- |
| Overview | `README.md` |
| Use it from an AI agent | `docs/agents.md` |
| Add a tool | `catalog/README.md` |
| How the page works | `ui/SPEC.md` |
| Contributing | `CONTRIBUTING.md` |

- A list on the left has the pages, and under the open one its sections.
- A link to another of these pages opens it here. A link to a heading scrolls
  to it. A link to any other file opens that file on GitHub, in a new tab.
- Above each page is the file it comes from and **Edit this page on GitHub**.
- Under the list are links to the project, to its issues and to the tool
  files on GitHub.

The address of a page is `#docs/<page>`, or `#docs/<page>/<heading>`.

## The panel

Opened by a tool's name, **How to connect**, **Logs** or **Databases**. Closed
by the ✕, by Escape, or by clicking outside it. Its address is
`#<version id>/<tab>`, so a reload or a shared link lands on the same panel.

**Top:** the tool's name, the version selector, the badge, the image, the
uptime, and the panel's buttons from the table above. Under it is a link to
the tool's file on GitHub, which is where everything on the panel comes from.
A tool with `needs` adds a line naming the tool and database it keeps its data
in, and that starting it starts that first. The tool it is on says which tools
keep their data there.

**Tabs:**

- **Connect.** Every `connect` entry, the secret ones included. A secret is
  shown masked. Copying it reads the password from the running tool at that
  moment, so the version has to be running. Below is **Use it from a
  project**: the tool file's `usage`, as a sentence and a `compose.yaml`
  example with a copy button, filled in for the version shown.
- **Databases.** Only for tools with `projects`, and named what the tool
  calls them. A tool without saved copies (no `projects.archive`) has no Size
  or Saved copy column and no **Save**; one without logins (`projects.login:
  false`) copies its settings, the variables a project needs, in place of a
  connection string. One row per project database:
  its name and folder, how many documents or rows it holds (the tool file's
  `projects.objects`), size, and the age and size of its saved
  copy. **New database** creates one. **Save** writes a copy into its project
  folder now. The clipboard button copies its connection string. **Delete
  database…**, under ⋯, drops it after you type its name.
- **Logs.** The last 400 lines the version wrote. **Follow** reads them again
  every 3 seconds. **Refresh** reads them now.

## Where a tool file shows up

| Field in `catalog/<tool>.yaml` | On the page |
| --- | --- |
| `name` | The card's and the panel's name. With a version: "MongoDB 7" in Activity and in questions. |
| `summary` | The line under the name. |
| `category` | The heading the card is under, and the Category filter. |
| `model` | The Data model filter and grouping. |
| `speaks` | The chips on the card, and the Speaks filter and grouping. |
| `for` | The Good for filter and grouping. |
| `<kind>.svg` beside the file | The logo on the card. |
| `versions` | The version selector, and one entry per version in its list. |
| `image` | The body of a card that is not provisioned, and the top of the panel. |
| `connect` | The addresses on the card and in **Connect**. `link` makes one a link. `secret` keeps one off the card. |
| `usage` | **Use it from a project** in **Connect**. |
| `projects` | The **Databases** button and tab. |
| `needs` | The line under the panel's top on both tools, and what **Provision** and **Delete with all data…** do. |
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
| `ui/src/lib/browse.js` | Search, filters, their counts, and grouping. |
| `ui/src/lib/route.js` | What the address after the `#` means. |
| `ui/src/lib/markdown.js` | Where a link in a documentation page leads. |

`test/ui-spec.test.js` reads this file and fails when the badge words or the
buttons table differ from those rules. `test/browse.test.js` tests the rest.
