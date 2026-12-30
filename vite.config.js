import { defineConfig } from 'vite';
import { colonyServer } from './server/plugin.js';

export default defineConfig({
  plugins: [colonyServer()],
  server: { port: 5190, watch: { ignored: ['**/release/**'] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
