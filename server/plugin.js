import path from 'node:path';
import { readOptions } from './options.js';
import { cleanEnv, createRunner } from './runner.js';
import { createStore } from './store.js';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * This API can run commands on the computer, so only agent-hood's own page, on
 * this computer, may use it. Other websites and other devices are turned away.
 */
function isTrusted(req) {
  const { host = '', origin } = req.headers;
  if (!LOOPBACK.has(req.socket.remoteAddress)) return false;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return false;
  if (origin ? origin !== `http://${host}` : req.method !== 'GET') return false;
  return req.method === 'GET' || req.headers['content-type'] === 'application/json';
}

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 200_000) throw new Error('That is too long.');
  }
  return JSON.parse(body || '{}');
}

/** Adds the agent-running API to the Vite dev server. */
export function colonyServer() {
  return {
    name: 'agent-hood',
    apply: 'serve',
    configureServer(server) {
      const listeners = new Set();
      const send = (res, data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
      const runner = createRunner((run) => listeners.forEach((res) => send(res, { runs: [run] })));

      const store = createStore(path.join(server.config.root, 'created-agents.json'));
      const mustBeIdle = (name) => {
        if (runner.isRunning(name)) throw new Error(`${name} is working. Stop it or let it finish first.`);
      };

      server.httpServer?.on('close', runner.stopAll);
      process.on('exit', runner.stopAll);

      server.middlewares.use('/api', async (req, res) => {
        const reply = (status, data) => {
          res.writeHead(status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(data));
        };
        if (!isTrusted(req)) return reply(403, { error: 'Only the agent-hood page on this computer can do that.' });

        const route = `${req.method} ${req.url.split('?')[0]}`;
        if (route === 'GET /events') {
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
          send(res, { runs: runner.list(), defaultFolder: path.dirname(server.config.root) });
          listeners.add(res);
          req.on('close', () => listeners.delete(res));
          return;
        }
        try {
          if (route === 'POST /run') {
            const body = await readJson(req);
            // Read fresh each time, so edits to an agent apply to the next run.
            const { agents } = await server.ssrLoadModule('/src/roster.js');
            return reply(200, runner.start(agents.find((a) => a.name === body.agent), body));
          }
          if (route === 'POST /answer') {
            runner.answer(await readJson(req));
            return reply(200, {});
          }
          if (route === 'POST /stop') {
            runner.stop((await readJson(req)).id);
            return reply(200, {});
          }
          if (route === 'GET /options') {
            return reply(200, await readOptions(path.dirname(server.config.root), cleanEnv()));
          }
          if (route === 'POST /save') {
            const { agent, original } = await readJson(req);
            if (original) mustBeIdle(original);
            const { agents } = await server.ssrLoadModule('/agents.js');
            const saved = await store.save(agent, original, agents.map((a) => a.name));
            if (original) runner.rename(original, saved.name);
            return reply(200, saved);
          }
          if (route === 'POST /remove') {
            const { name } = await readJson(req);
            mustBeIdle(name);
            await store.remove(name);
            runner.rename(name, null);
            return reply(200, {});
          }
          reply(404, { error: 'Not found.' });
        } catch (error) {
          reply(400, { error: error.message });
        }
      });
    },
  };
}
