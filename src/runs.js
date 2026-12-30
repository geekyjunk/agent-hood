/** Talks to the local server that runs the agents. */
export function createRuns(onRun) {
  const all = new Map(); // run id -> run
  const of = (name) => [...all.values()].filter((run) => run.agent === name).sort((a, b) => a.startedAt - b.startedAt);
  const latest = (name) => of(name).at(-1) ?? null;
  const state = { defaultFolder: '' };

  const events = new EventSource('/api/events');
  events.onmessage = ({ data }) => {
    const update = JSON.parse(data);
    if (update.change) return take(update.change);
    state.defaultFolder = update.defaultFolder;
    for (const run of update.runs) all.set(run.id, run);
    for (const run of update.runs) if (run === latest(run.agent)) onRun(run);
  };

  /** A change has everything about a run, but only the steps that are new. */
  function take(change) {
    const known = all.get(change.id);
    const steps = known ? known.steps.slice(change.dropped - known.dropped) : [];
    const run = { ...change, steps: [...steps, ...change.steps] };
    all.set(run.id, run);
    if (run === latest(run.agent)) onRun(run);
  }

  async function call(path, init) {
    let response;
    try {
      response = await fetch(`/api/${path}`, init);
    } catch {
      throw new Error('The agent-hood server is not running. Start it again.');
    }
    const data = await response.json().catch(() => ({ error: 'The agent-hood server gave no answer.' }));
    if (!response.ok) throw new Error(data.error);
    return data;
  }

  const post = (path, body) =>
    call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  return {
    latest,
    /** An agent's runs, oldest first. */
    of,
    get: (id) => all.get(id) ?? null,
    defaultFolder: () => state.defaultFolder,
    start: (request) => post('run', request),
    stop: (id) => post('stop', { id }),

    /** Answers something an agent is waiting on. */
    answer: (answer) => post('answer', answer),

    /** The skills and models Claude Code has on this computer. */
    options: () => call('options'),
    /** Whether Claude Code is 'ready', 'missing' or 'signed-out'. */
    claude: () => call('claude'),
    save: (agent, original) => post('save', { agent, original }),
    remove: (name) => post('remove', { name }),
  };
}
