import path from 'node:path';
import { serve } from './serve.js';

const root = path.join(import.meta.dirname, '..');
const hood = await serve({
  ports: [Number(process.env.PORT) || 5190],
  agentsFile: path.join(root, 'created-agents.json'),
  dataDir: path.join(root, 'saved-runs'),
  defaultFolder: path.dirname(root),
}).catch((error) => {
  console.error(error.code === 'EADDRINUSE' ? 'Agent Hood is already running, or something else uses its port.' : error.message);
  process.exit(1);
});
console.log(`Agent Hood is at ${hood.url}`);

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => hood.close().then(() => process.exit()));
