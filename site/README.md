# local.hud site

The marketing site for [local.hud](../README.md). Nuxt 4, Vue, Tailwind and
Headless UI, generated as static HTML so search engines and link previews see
the whole page.

```sh
npm install
npm run dev        # http://localhost:3000
npm run generate   # static site in .output/public
```

## Where things are

| Path | What |
| --- | --- |
| `app/pages/index.vue` | The page: which sections, in what order, and its title, description and link-preview tags |
| `app/layouts/marketing.vue` | The header and footer around every page |
| `app/components/marketing/` | The page's sections |
| `app/components/ui/` | Shared pieces: buttons, the copyable command, code blocks, and the Headless UI menu, tabs and questions |
| `app/data/site.ts` | The words: features, safety points, questions, commands |
| `app/assets/css/main.css` | The colours and fonts, as Tailwind theme tokens |
| `public/film/` | The launch film's poster. The film itself is on YouTube: https://youtu.be/2EER8OSqfP4 |

## The catalog

The tools section is not written by hand. `npm run sync` reads the tool files
in [`../catalog`](../catalog/README.md) and writes `app/data/catalog.json` and
`public/logos/`. `dev`, `build` and `generate` run it first, so a tool added to
the catalog shows up on the site at the next build.

## The address

Canonical links, the sitemap and the link-preview image use
`NUXT_PUBLIC_SITE_URL`. It defaults to the GitHub Pages address
`https://frozen-crow.github.io/local.hud`. Serving from a path like that also
needs `NUXT_APP_BASE_URL=/local.hud/` when generating.

## Publishing

`.github/workflows/pages.yml` builds the site and publishes it to
https://frozen-crow.github.io/local.hud/ on every push to `main` that touches
`site/`, `catalog/` or the catalog loader. It can also be run by hand from
the Actions tab.
