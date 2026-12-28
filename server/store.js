import { readFile, rename, writeFile } from 'node:fs/promises';

const LIMITS = { name: 40, role: 80, does: 500, systemPrompt: 100_000, model: 80, access: 10 };
const LOOKS = ['color', 'shape', 'hat', 'prop', 'home'];

function clean(input) {
  const agent = {};
  for (const [key, limit] of Object.entries(LIMITS)) {
    const value = typeof input?.[key] === 'string' ? input[key].trim() : '';
    if (value.length > limit) throw new Error(`Keep the ${key === 'systemPrompt' ? 'system prompt' : key} under ${limit} characters.`);
    if (value) agent[key] = value;
  }
  if (!agent.name) throw new Error('Give the agent a name.');
  if (!agent.systemPrompt) throw new Error('Write a system prompt, so the agent knows how to work.');
  const skills = Array.isArray(input.skills) ? input.skills.filter((s) => typeof s === 'string').map((s) => s.trim()) : [];
  if (skills.some(Boolean)) agent.skills = [...new Set(skills.filter(Boolean))];
  for (const key of LOOKS) if (/^[#\w-]{1,20}$/.test(input[key] ?? '')) agent[key] = input[key];
  return agent;
}

/** Reads and writes created-agents.json, the agents made in the browser. */
export function createStore(file) {
  const read = async () => JSON.parse(await readFile(file, 'utf8'));
  async function write(agents) {
    await writeFile(`${file}.tmp`, `${JSON.stringify(agents, null, 2)}\n`);
    await rename(`${file}.tmp`, file);
  }
  // One change at a time, so two saves cannot overwrite each other.
  let queue = Promise.resolve();
  const inTurn = (work) => {
    const turn = queue.then(work);
    queue = turn.catch(() => {});
    return turn;
  };
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();

  return {
    /** Adds an agent, or replaces the created agent called `original`. */
    save: (input, original, handwrittenNames) =>
      inTurn(async () => {
        const agent = clean(input);
        const agents = await read();
        const index = original ? agents.findIndex((a) => a.name === original) : agents.length;
        if (index < 0) throw new Error(`${original} was not made here, so it can't be changed here.`);
        const taken = [...handwrittenNames, ...agents.filter((_, i) => i !== index).map((a) => a.name)];
        if (taken.some((name) => same(name, agent.name))) throw new Error(`There is already an agent called ${agent.name}.`);
        agents[index] = agent;
        await write(agents);
        return agent;
      }),

    remove: (name) =>
      inTurn(async () => {
        const agents = await read();
        const kept = agents.filter((a) => a.name !== name);
        if (kept.length === agents.length) throw new Error(`${name} was not made here, so it can't be removed here.`);
        await write(kept);
      }),
  };
}
