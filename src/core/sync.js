import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { HudError } from '../utils/errors.js';
import { CATALOG_DIR, checkDefinition, checkTaxonomy } from './catalog.js';

/**
 * Bringing the catalog up to date from GitHub, without reinstalling hud.
 *
 * The tool files, their logos and the taxonomy are downloaded from the
 * `catalog/` folder of the repository hud came from, into `<home>/catalog`.
 * From then on that copy is read on top of the one that shipped (catalog.js).
 *
 * What comes down is checked like any tool file. A tool file cannot reach
 * outside its container (see SERVICE_KEYS in catalog.js), and a logo is only
 * ever shown as an image, so a sync cannot do more than add tools to the list.
 * A file this hud is too old to understand is kept out of use and reported.
 */

const MAX_FILES = 400;
const MAX_BYTES = { yaml: 64 * 1024, svg: 48 * 1024 };
const STAMP = '.synced.json';

/** Where the synced copy of a plane's catalog lives. */
export const syncedDir = (home) => join(home, 'catalog');

/**
 * The repository this copy of hud came from, as package.json records it.
 *
 * @returns {{ owner: string, name: string, branch: string, url: string } | null}
 */
export function repository() {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const url = String(pkg.repository?.url ?? pkg.repository ?? '');
  const match = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(url);
  if (!match) return null;
  return { owner: match[1], name: match[2], branch: 'main', url: `https://github.com/${match[1]}/${match[2]}` };
}

/** When the catalog was last synced for this plane, or null. */
export function lastSync(home) {
  try {
    return JSON.parse(readFileSync(join(syncedDir(home), STAMP), 'utf8'));
  } catch {
    return null;
  }
}

/** Go back to the catalog that shipped with hud. */
export function forgetSync(home) {
  rmSync(syncedDir(home), { recursive: true, force: true });
}

async function download(fetcher, url, what) {
  let response;
  try {
    response = await fetcher(url, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'local.hud' },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new HudError(`could not reach GitHub for ${what}: ${err.message}`, { hint: 'Check the connection and try again' });
  }
  if (response.status === 403 || response.status === 429) {
    throw new HudError('GitHub is limiting requests from this address for now', { hint: 'Try again in a few minutes' });
  }
  if (!response.ok) throw new HudError(`GitHub answered ${response.status} for ${what}`);
  return response;
}

/**
 * Download the catalog and put it in place.
 *
 * @param {string} home
 * @param {{ fetcher?: typeof fetch, repo?: ReturnType<typeof repository> }} [options]
 * @returns {Promise<{ added: string[], updated: string[], unchanged: number, problems: string[], at: number }>}
 */
export async function syncCatalog(home, { fetcher = fetch, repo = repository() } = {}) {
  if (!repo) throw new HudError('this copy of hud does not say which repository it came from, so it has nowhere to sync with');
  const raw = `https://raw.githubusercontent.com/${repo.owner}/${repo.name}/`;

  const listing = await (
    await download(fetcher, `https://api.github.com/repos/${repo.owner}/${repo.name}/contents/catalog?ref=${repo.branch}`, 'the list of tool files')
  ).json();
  if (!Array.isArray(listing)) throw new HudError('GitHub did not return the list of tool files');

  // Only what a catalog is made of, from where it should come, in sizes that make sense.
  const wanted = listing.filter(
    (entry) =>
      entry.type === 'file' &&
      /^[a-z][a-z0-9]*\.(yaml|svg)$/.test(entry.name) &&
      entry.size <= MAX_BYTES[entry.name.split('.').pop()] &&
      String(entry.download_url).startsWith(raw),
  );
  if (wanted.length > MAX_FILES) throw new HudError('the catalog on GitHub has more files than a catalog should');
  if (!wanted.some((entry) => entry.name === 'taxonomy.yaml')) {
    throw new HudError('the catalog on GitHub has no taxonomy.yaml. It may be older than this hud: nothing was changed');
  }

  const files = await Promise.all(
    wanted.map(async (entry) => ({ name: entry.name, text: await (await download(fetcher, entry.download_url, entry.name)).text() })),
  );

  // Check before anything is replaced. The taxonomy has to be right for any of
  // it to be usable. A tool file that is not is still saved and reported: the
  // overlay skips it the same way, and a newer hud may understand it.
  const taxonomy = checkTaxonomy(parse(files.find((file) => file.name === 'taxonomy.yaml').text));
  const problems = [];
  const added = [];
  const updated = [];
  let unchanged = 0;
  for (const file of files) {
    if (file.name.endsWith('.svg')) {
      if (!/^\s*<svg[\s>]/.test(file.text)) throw new HudError(`${file.name} from GitHub is not an SVG image: nothing was changed`);
      continue;
    }
    if (file.name === 'taxonomy.yaml') continue;
    try {
      checkDefinition(file.name.slice(0, -'.yaml'.length), parse(file.text), taxonomy);
    } catch (err) {
      problems.push(err instanceof HudError ? err.message : `catalog/${file.name}: not valid YAML`);
      continue;
    }
    const kind = file.name.slice(0, -'.yaml'.length);
    const before = [join(syncedDir(home), file.name), join(CATALOG_DIR, file.name)].find((path) => existsSync(path));
    if (!before) added.push(kind);
    else if (readFileSync(before, 'utf8') !== file.text) updated.push(kind);
    else unchanged += 1;
  }

  // Swap the folder in one step, so a crash leaves the old catalog or the new one.
  const at = Date.now();
  const next = `${syncedDir(home)}.next`;
  const old = `${syncedDir(home)}.old`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(next, { recursive: true });
  for (const file of files) writeFileSync(join(next, file.name), file.text);
  // Which hud synced it: a copy synced by an older hud is set aside after an upgrade (see catalog.js).
  const hud = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
  writeFileSync(join(next, STAMP), `${JSON.stringify({ at, from: repo.url, branch: repo.branch, files: files.length, hud }, null, 2)}\n`);
  rmSync(old, { recursive: true, force: true });
  if (existsSync(syncedDir(home))) renameSync(syncedDir(home), old);
  renameSync(next, syncedDir(home));
  rmSync(old, { recursive: true, force: true });

  return { added: added.sort(), updated: updated.sort(), unchanged, problems, at };
}

/** One sentence for what a sync did. */
export function describeSync({ added, updated, unchanged, problems }) {
  const parts = [];
  if (added.length) parts.push(`${added.length} new (${added.join(', ')})`);
  if (updated.length) parts.push(`${updated.length} updated (${updated.join(', ')})`);
  if (!added.length && !updated.length) parts.push(`already up to date, ${unchanged} tools`);
  if (problems.length) parts.push(`${problems.length} not usable with this version of hud`);
  return parts.join(', ');
}
