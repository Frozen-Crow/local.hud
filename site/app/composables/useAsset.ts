import { joinURL } from 'ufo';

/**
 * The address of a file in public/, wherever the site is served from:
 * at the root, or under a path such as /local.hud/ on GitHub Pages.
 */
export function useAsset() {
  const { baseURL } = useRuntimeConfig().app;
  return (path: string) => joinURL(baseURL, path);
}
