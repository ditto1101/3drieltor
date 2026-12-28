import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // the same build works on GitHub Pages (/3drieltor/) and on your own server (/)
  build: { target: 'es2022', assetsInlineLimit: 2048 },
  worker: { format: 'es' },
  server: { port: 5190, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8132', '/files': 'http://127.0.0.1:8132' } },
});
