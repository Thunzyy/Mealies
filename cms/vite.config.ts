import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

// shared/ sits outside cms/: resolve its zod from cms/node_modules so `npm ci` in cms/ is enough and one copy is bundled.
const zod = fileURLToPath(new URL('./node_modules/zod/index.js', import.meta.url));

export default defineConfig({
  plugins: [tailwindcss()],
  resolve: { alias: [{ find: /^zod$/, replacement: zod }], dedupe: ['zod'] },
  build: { outDir: 'dist' },
  server: { proxy: { '/api': 'http://127.0.0.1:8787', '/media': 'http://127.0.0.1:8787' } },
});
