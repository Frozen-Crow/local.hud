// Copies what the site shows about the catalog out of the real tool files,
// so the site never lists a tool, version or logo that local.hud does not have.
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const { CATALOG_DIR, loadCatalog, loadTaxonomy } = await import(join(root, 'src', 'core', 'catalog.js'));

const taxonomy = loadTaxonomy();
const names = (list) => Object.fromEntries(taxonomy[list].map((entry) => [entry.key, entry.name]));
const category = names('categories');
const speaks = names('speaks');

const tools = loadCatalog().map((d) => ({
  kind: d.kind,
  name: d.name,
  summary: d.summary,
  category: category[d.category],
  speaks: d.speaks.map((key) => speaks[key]),
  versions: d.versions ?? [],
  logo: d.logoFile ? `/logos/${d.kind}.svg` : null,
}));

const logos = join(here, '..', 'public', 'logos');
rmSync(logos, { recursive: true, force: true });
mkdirSync(logos, { recursive: true });
for (const file of readdirSync(CATALOG_DIR).filter((name) => name.endsWith('.svg'))) copyFileSync(join(CATALOG_DIR, file), join(logos, file));

const versions = tools.reduce((sum, tool) => sum + Math.max(1, tool.versions.length), 0);
const out = { tools, counts: { tools: tools.length, versions }, categories: taxonomy.categories.map((c) => c.name) };
writeFileSync(join(here, '..', 'app', 'data', 'catalog.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(`catalog: ${tools.length} tools, ${versions} versions`);
