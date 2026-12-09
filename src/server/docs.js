import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HudError } from '../utils/errors.js';

/**
 * The documentation the HUD shows. The pages are the Markdown files that are
 * in the repository anyway, so what the page says is what this copy of hud
 * does, and there is one place to edit each of them.
 */

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** In the order the page lists them. `file` is the path in the repository. */
export const PAGES = [
  { slug: 'overview', title: 'Overview', about: 'What local.hud is and how projects use its tools', file: 'README.md' },
  { slug: 'agents', title: 'Use it from an AI agent', about: 'The MCP server, and what an agent can do', file: 'docs/agents.md' },
  { slug: 'add-a-tool', title: 'Add a tool', about: 'The tool file format, field by field', file: 'catalog/README.md' },
  { slug: 'the-page', title: 'How the page works', about: 'Every button, state and filter', file: 'ui/SPEC.md' },
  { slug: 'contributing', title: 'Contributing', about: 'Where each kind of change starts', file: 'CONTRIBUTING.md' },
];

export function docsIndex() {
  return PAGES;
}

export function docsPage(slug) {
  const page = PAGES.find((found) => found.slug === slug);
  if (!page) throw new HudError(`there is no documentation page called "${slug}"`);
  return { ...page, markdown: readFileSync(`${ROOT}${page.file}`, 'utf8') };
}
