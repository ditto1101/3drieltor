import { defineConfig } from 'vite';

// transformers.js loads its runtime from jsDelivr; the 27 MB copy Vite finds in the package is never requested.
const withoutUnusedRuntime = { name: 'without-unused-runtime', generateBundle(_, files) { for (const f in files) if (/ort-wasm.*\.wasm$/.test(f)) delete files[f]; } };

export default defineConfig({
  plugins: [withoutUnusedRuntime],
  base: './', // the same build works on GitHub Pages (/3drieltor/) and on your own server (/)
  // The map's worker is named .js: some servers do not know .mjs and browsers then refuse to run it.
  build: { target: 'es2022', assetsInlineLimit: 2048, rolldownOptions: { output: { assetFileNames: (a) => (a.names?.[0]?.endsWith('.mjs') ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]') } } },
  worker: { format: 'es', plugins: () => [withoutUnusedRuntime] },
  server: { port: 5190, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8132', '/files': 'http://127.0.0.1:8132' } },
});
