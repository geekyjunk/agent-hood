import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { createApp, isLocal } from './app.js';

const ROOT = path.join(import.meta.dirname, '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
};
const RULES = "default-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Serves the built page from dist. */
async function servePage(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost');
  const dist = path.join(ROOT, 'dist');
  const file = path.join(dist, pathname === '/' ? 'index.html' : pathname);
  const type = TYPES[path.extname(file)];
  if (req.method !== 'GET' || !type || !file.startsWith(dist + path.sep)) return res.writeHead(404).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': type, 'x-content-type-options': 'nosniff', 'content-security-policy': RULES });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found. Run npm run build first.');
  }
}

/** Runs agent-hood without Vite. Tries each of `ports` in turn; 0 means any free one. */
export async function serve({ ports, ...options }) {
  let port;
  const hood = await createApp({
    loadHandwritten: async () => (await import('../agents.js')).agents,
    ...options,
    port: () => port,
  });
  const server = createServer((req, res) => {
    const fail = () => (res.headersSent ? res.end() : res.writeHead(500).end());
    if (!isLocal(req)) return res.writeHead(403).end();
    hood.handle(req, res, (error) => (error ? fail() : servePage(req, res).catch(fail)));
  });

  for (const candidate of ports) {
    const problem = await new Promise((resolve) => {
      server.once('error', resolve);
      server.listen(candidate, 'localhost', () => {
        server.off('error', resolve);
        resolve(null);
      });
    });
    if (!problem) break;
    if (problem.code !== 'EADDRINUSE' || candidate === ports.at(-1)) throw problem;
  }
  port = server.address().port;

  return {
    ...hood,
    url: `http://localhost:${port}`,
    async close() {
      await hood.close();
      server.close();
      server.closeAllConnections();
    },
  };
}
