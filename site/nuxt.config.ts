import tailwindcss from '@tailwindcss/vite';

// The marketing site is static: every page is generated at build time, so
// crawlers and link previews get real HTML. Nothing here talks to an API.
export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  vite: { plugins: [tailwindcss()] },
  runtimeConfig: {
    public: {
      // Where the site is served from, for canonical links, the sitemap and
      // link previews. Set NUXT_PUBLIC_SITE_URL when it gets a real address.
      siteUrl: 'https://frozen-crow.github.io/local.hud',
      repoUrl: 'https://github.com/Frozen-Crow/local.hud',
      npmUrl: 'https://www.npmjs.com/package/local.hud',
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      link: [
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700;800&family=Geist+Mono:wght@500;600;700&display=swap' },
      ],
      meta: [{ name: 'theme-color', content: '#03060a' }],
    },
  },
  nitro: { prerender: { routes: ['/', '/sitemap.xml', '/robots.txt'], crawlLinks: true } },
});
