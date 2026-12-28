import { agents as handwritten } from '../agents.js';
import created from '../created-agents.json';

/** Everyone in the colony: agents.js first, then those made with the New agent form. */
export const agents = [...handwritten, ...created.map((agent) => ({ ...agent, created: true }))];
