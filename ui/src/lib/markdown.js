import { Marked } from 'marked';
import { docsHash } from './route.js';

/**
 * Turning the repository's Markdown into a page of the HUD.
 *
 * The files are written to read well on GitHub, so their links are relative
 * paths. Here a link to another documentation page opens that page in the
 * HUD, a link to a heading scrolls to it, and a link to any other file opens
 * that file on GitHub.
 */

/** The id GitHub gives a heading, so the same anchors work in both places. */
export function headingId(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

/** "catalog/README.md" + "../ui/SPEC.md" -> "ui/SPEC.md" */
export function resolvePath(from, to) {
  const parts = from.split('/').slice(0, -1);
  for (const part of to.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}

/**
 * Where a link in a documentation page leads.
 *
 * @param {string} href  as written in the Markdown
 * @param {{ slug: string, file: string }} page  the page it is written in
 * @param {{ slug: string, file: string }[]} pages  every documentation page
 * @param {{ url: string, branch: string } | null} repo
 * @returns {{ href: string, outside: boolean }}
 */
export function resolveLink(href, page, pages, repo) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return { href, outside: true };
  const [path, anchor = null] = href.split('#');
  if (path === '') return { href: docsHash(page.slug, anchor), outside: false };
  const file = resolvePath(page.file, path);
  const target = pages.find((found) => found.file === file);
  if (target) return { href: docsHash(target.slug, anchor), outside: false };
  if (!repo) return { href: '#', outside: false };
  const kind = /\.[a-z0-9]+$/i.test(file) ? 'blob' : 'tree';
  return { href: `${repo.url}/${kind}/${repo.branch}/${file}${anchor ? `#${anchor}` : ''}`, outside: true };
}

const escapeAttribute = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const plain = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/**
 * Markdown to HTML, with the headings found on the way.
 *
 * The Markdown comes from this installation's own files, the same place the
 * code comes from, so it is trusted as the code is.
 *
 * @returns {{ html: string, headings: { id: string, text: string, depth: number }[] }}
 */
export function renderDoc(markdown, page, pages, repo) {
  const headings = [];
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        const text = plain(html);
        const id = headingId(text);
        headings.push({ id, text, depth });
        return `<h${depth} id="${escapeAttribute(id)}">${html}</h${depth}>\n`;
      },
      link({ href, tokens }) {
        const target = resolveLink(href, page, pages, repo);
        const outside = target.outside ? ' target="_blank" rel="noreferrer"' : '';
        return `<a href="${escapeAttribute(target.href)}"${outside}>${this.parser.parseInline(tokens)}</a>`;
      },
    },
  });
  return { html: marked.parse(markdown), headings };
}
