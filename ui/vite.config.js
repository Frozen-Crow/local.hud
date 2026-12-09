import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

// The built page is served by the hud server itself, from ui/dist.
//
// `npm run dev` serves it from Vite instead and passes API calls on to a
// running HUD. The HUD only obeys its own page, so the proxy presents each
// call as coming from there.
const hud = `hud.localhost:${process.env.HUD_PORT || 4830}`;

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${process.env.HUD_PORT || 4830}`,
        headers: { host: hud, origin: `http://${hud}` },
      },
    },
  },
});
