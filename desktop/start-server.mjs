// Runs inside Electron's bundled Node (ELECTRON_RUN_AS_NODE=1). Mirrors
// scripts/pinokio-start.mjs: the Vite dev server is the whole app (client plus
// API proxies), bound to loopback only.
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = realpathSync(path.resolve(process.env.GEV_ROOT || process.cwd()));
const port = Number.parseInt(process.env.PORT, 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('[Desktop] No valid port supplied.');
  process.exit(1);
}

process.chdir(ROOT);
const { createServer } = await import(
  pathToFileURL(path.join(ROOT, 'node_modules', 'vite', 'dist', 'node', 'index.js')).href
);
const server = await createServer({
  root: ROOT,
  server: { host: '127.0.0.1', port, strictPort: true, open: false },
});
await server.listen();
console.log(`[Desktop] Ready at http://127.0.0.1:${port}/`);

const stop = async () => {
  // An open stream must not keep the server alive after the window is gone.
  setTimeout(() => process.exit(0), 3000).unref();
  try { await server.close(); } finally { process.exit(0); }
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('disconnect', stop);
