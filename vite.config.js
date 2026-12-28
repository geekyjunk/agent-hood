import { defineConfig } from 'vite';
import { colonyServer } from './server/plugin.js';

export default defineConfig({
  plugins: [colonyServer()],
  server: { port: 5190 },
  build: { chunkSizeWarningLimit: 900 },
});
