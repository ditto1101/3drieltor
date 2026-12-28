import { resolve } from 'node:path';
import { sqliteStore } from './store.mjs';
import { createApp } from './app.mjs';

const root = resolve(import.meta.dirname, '..');
const store = sqliteStore(process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : resolve(root, 'server/data'));
const port = Number(process.env.PORT ?? 8132), host = process.env.HOST ?? '127.0.0.1';
const app = createApp({ store, site: resolve(root, process.env.SITE_DIR ?? 'dist'), origins: (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean), trustProxy: process.env.TRUST_PROXY === '1' });
app.listen(port, host, () => console.log(`3drieltor: http://${host}:${port}`));
const sweep = () => store.sweep().catch((e) => console.error('sweep', e));
sweep(); setInterval(sweep, 6 * 3600e3).unref();
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => app.close(() => { store.close(); process.exit(0); }) && app.closeAllConnections());
