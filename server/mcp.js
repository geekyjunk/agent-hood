import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const HEARTBEAT = 15_000;

const askNeighbour = {
  name: 'ask_neighbour',
  description: 'Ask another agent in Agent Hood for help. It does the work in the same folder, which can take minutes, and its answer comes back here.',
  _meta: { 'anthropic/alwaysLoad': true }, // so agents see its inputs before they first use it
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: "The neighbour's name, as it is in your list" },
      request: { type: 'string', description: 'What you need, with everything they must know. They cannot see your conversation.' },
    },
    required: ['name', 'request'],
  },
};

/**
 * The entrance the agents use. Every run has its own token, which is how the
 * runner knows who is asking.
 */
export function createTownEntrance(runner) {
  return async (req, res) => {
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    // Agents never send an origin; a web page always does.
    if (req.headers.origin || !runner.knows(token)) return res.writeHead(401).end();
    if (req.method !== 'POST') return res.writeHead(405).end();

    const gone = new AbortController();
    res.on('close', () => gone.abort());

    const server = new Server({ name: 'town', version: '1.0.0' }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [askNeighbour] }));
    server.setRequestHandler(CallToolRequestSchema, async ({ params }, { sendNotification }) => {
      // Shows Claude Code that the neighbour is still at it, so it keeps waiting.
      const progressToken = params._meta?.progressToken;
      let progress = 0;
      const heartbeat = setInterval(() => {
        if (progressToken === undefined) return;
        sendNotification({ method: 'notifications/progress', params: { progressToken, progress: ++progress } }).catch(() => {});
      }, HEARTBEAT);
      try {
        if (params.name !== askNeighbour.name) throw new Error('There is no such tool.');
        const text = await runner.ask(token, params.arguments ?? {}, gone.signal);
        return { content: [{ type: 'text', text }] };
      } catch (problem) {
        return { isError: true, content: [{ type: 'text', text: problem.message }] };
      } finally {
        clearInterval(heartbeat);
      }
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  };
}
