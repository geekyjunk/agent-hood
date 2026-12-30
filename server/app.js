import { homedir } from 'node:os';
import path from 'node:path';
import { checkClaude } from './claude.js';
import { readJsonFile, writeJsonFile } from './files.js';
import { createHistory } from './history.js';
import { createTownEntrance } from './mcp.js';
import { readOptions } from './options.js';
import { cleanEnv, createRunner } from './runner.js';
import { createStore } from './store.js';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
export const DEFAULT_LIMIT = 6; // agents working at once

/** From this computer, to this computer by name, so no other device or website name gets in. */
export const isLocal = (req) =>
  LOOPBACK.has(req.socket.remoteAddress) && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '');

/**
 * This API can run commands on the computer, so only agent-hood's own page, on
 * this computer, may use it. Other websites and other devices are turned away.
 */
function isTrusted(req) {
  const { host = '', origin } = req.headers;
  if (!isLocal(req)) return false;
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

/**
 * Everything behind the page: the agents, their runs and the API.
 *
 *   agentsFile       where agents made in the page are kept
 *   dataDir          where runs and settings are kept
 *   loadHandwritten  gives the agents in agents.js
 *   defaultFolder    the folder suggested for a task
 *   port             gives the port the server listens on
 *   key              if set, the page must send it with every request
 */
export async function createApp({ agentsFile, dataDir, loadHandwritten, defaultFolder = '', port, key }) {
  const pages = new Set(); // open event streams
  const watchers = new Set();
  const settingsFile = path.join(dataDir, 'settings.json');
  const settings = { limit: DEFAULT_LIMIT, ...(await readJsonFile(settingsFile, {})) };

  const store = createStore(agentsFile);
  // Read fresh each time, so edits to an agent apply to the next run.
  const loadAgents = async () => [
    ...(await loadHandwritten()),
    ...(await store.list()).map((agent) => ({ ...agent, created: true })),
  ];

  const send = (res, data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const sentSteps = new WeakMap(); // run -> how many of its steps the pages have
  const savedStatus = new WeakMap(); // run -> its status when it was last saved

  /** Sends only the steps that are new, so long runs do not get slower to follow. */
  function publish(run) {
    const total = run.dropped + run.steps.length;
    const steps = run.steps.slice(Math.max(0, (sentSteps.get(run) ?? 0) - run.dropped));
    sentSteps.set(run, total);
    if (pages.size) for (const res of pages) send(res, { change: { ...run, steps } });
    if (savedStatus.get(run) !== run.status) {
      savedStatus.set(run, run.status);
      history.save();
    }
    for (const watcher of watchers) watcher(run);
  }

  const history = createHistory(path.join(dataDir, 'runs.json'), () => runner.list());
  const runner = createRunner(publish, {
    loadAgents,
    townUrl: () => `http://localhost:${port()}/mcp`,
    limit: () => settings.limit,
    past: await history.load(),
  });
  const enterTown = createTownEntrance(runner);

  const mustBeIdle = (name) => {
    if (runner.isRunning(name)) throw new Error(`${name} is working. Stop it or let it finish first.`);
  };

  const routes = {
    'GET /agents': loadAgents,
    'GET /options': () => readOptions(defaultFolder || homedir(), cleanEnv()),
    'GET /claude': async () => ({ state: await checkClaude(cleanEnv()) }),
    async 'POST /run'(req) {
      const body = await readJson(req);
      return runner.start(await loadAgents(), body);
    },
    'POST /answer': async (req) => runner.answer(await readJson(req)),
    'POST /stop': async (req) => runner.stop((await readJson(req)).id),
    async 'POST /save'(req) {
      const { agent, original } = await readJson(req);
      if (original) mustBeIdle(original);
      const saved = await store.save(agent, original, (await loadHandwritten()).map((a) => a.name));
      if (original) {
        runner.rename(original, saved.name);
        history.save();
      }
      return saved;
    },
    async 'POST /remove'(req) {
      const { name } = await readJson(req);
      mustBeIdle(name);
      await store.remove(name);
      runner.rename(name, null);
      history.save();
    },
  };

  async function api(req, res, route) {
    const reply = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (!isTrusted(req) || (key && req.headers['x-agent-hood-key'] !== key)) {
      return reply(403, { error: 'Only the agent-hood page on this computer can do that.' });
    }
    if (route === 'GET /events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      send(res, { runs: runner.list(), defaultFolder });
      pages.add(res);
      req.on('close', () => pages.delete(res));
      return;
    }
    if (!Object.hasOwn(routes, route)) return reply(404, { error: 'Not found.' });
    try {
      reply(200, (await routes[route](req)) ?? {});
    } catch (error) {
      reply(400, { error: error.message });
    }
  }

  return {
    /** Answers a request for the API or from an agent, and leaves the rest to `next`. */
    handle(req, res, next) {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (pathname === '/mcp') {
        if (!isLocal(req)) return res.writeHead(403).end();
        enterTown(req, res).catch(next);
      } else if (pathname.startsWith('/api/')) {
        api(req, res, `${req.method} ${pathname.slice(4)}`).catch(next);
      } else next();
    },

    /** Calls `watcher` with a run whenever it changes. */
    watch: (watcher) => watchers.add(watcher),
    working: () => runner.list().filter((run) => run.status === 'running'),
    limit: () => settings.limit,
    setLimit(limit) {
      settings.limit = limit;
      return writeJsonFile(settingsFile, settings);
    },

    /** Stops every agent, waits for them to end, and saves the runs. */
    async close() {
      await runner.shutdown();
      history.close();
      for (const res of pages) res.end();
    },
    /** For when there is no time left to wait. */
    closeNow() {
      runner.stopAll();
      history.close();
    },
  };
}
