import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  envDir: fileURLToPath(new URL('../..', import.meta.url)),
  server: { proxy: { '/api': 'http://127.0.0.1:4173' } },
  build: { chunkSizeWarningLimit: 750 },
});
