import path from 'node:path';
import { createApp } from './app.js';

/** Runs the agents inside the Vite dev server, for working on agent-hood itself. */
export function colonyServer() {
  return {
    name: 'agent-hood',
    apply: 'serve',
    async configureServer(server) {
      const { root } = server.config;
      const hood = await createApp({
        agentsFile: path.join(root, 'created-agents.json'),
        dataDir: path.join(root, 'saved-runs'),
        loadHandwritten: async () => (await server.ssrLoadModule('/agents.js')).agents,
        defaultFolder: path.dirname(root),
        port: () => server.httpServer.address().port,
      });
      server.httpServer?.on('close', hood.closeNow);
      process.on('exit', hood.closeNow);
      server.middlewares.use(hood.handle);

      // The page gets the agents from the API, so Vite does not know it depends on them.
      server.watcher.on('change', (file) => {
        if (file === path.join(root, 'agents.js')) server.ws.send({ type: 'full-reload' });
      });
    },
  };
}
