/**
 * Where the page is, kept in the address after the #, so a reload or a shared
 * link lands on the same thing.
 *
 *   (nothing)                the tools
 *   mongo-7/logs             the tools, with the panel of one version open on a tab
 *   docs/add-a-tool          a documentation page
 *   docs/add-a-tool/ports    the same page, at a heading
 */
export function parseRoute(hash) {
  const [first = '', second = '', third = ''] = String(hash).replace(/^#\/?/, '').split('/');
  if (first === 'docs') return { view: 'docs', slug: second || 'overview', anchor: third || null };
  return { view: 'tools', tool: first || null, tab: second || 'connect' };
}

export const docsHash = (slug, anchor = null) => `#docs/${slug}${anchor ? `/${anchor}` : ''}`;
export const toolHash = (id, tab = 'connect') => (id ? `#${id}/${tab}` : '');
