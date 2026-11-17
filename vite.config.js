import { defineConfig } from 'vite';
import { resolve } from 'node:path';
// `vite build --mode v1|v2|v3` -> dist/<edition>/
export default defineConfig(({ mode }) => {
  const ed = ['v1', 'v2', 'v3'].includes(mode) ? mode : 'v2';
  const input = { main: resolve(__dirname, 'index.html') };
  if (ed !== 'v1') input.studio = resolve(__dirname, 'generator.html');
  return {
    base: './',
    define: { 'import.meta.env.VITE_EDITION': JSON.stringify(ed) },
    build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0, outDir: `dist/${ed}`, emptyOutDir: true, rollupOptions: { input } },
    server: { host: true, port: 5173 },
  };
});
