# agent-hood

A 3D island where each of your AI agents lives. Click one to read what it does and its system prompt, and to give it a task.

    npm install
    npm run dev

Then open http://localhost:5190.

## Add an agent

Press New agent, then give it a name, a system prompt and any skills. Agents made this way are saved in
`created-agents.json`, and their panel has Edit and Remove.

Each run is told to load the agent's skills before it starts. Skills that only a person can start are not listed.

You can also add an entry to `agents.js` by hand. Only `name` is required, plus `systemPrompt` if it should run:

```js
{
  name: 'Scout',
  role: 'Researcher',
  does: 'Finds and summarises sources.',
  systemPrompt: `You are a careful researcher...`,
}
```

The comment at the top of `agents.js` lists every field, including colour, hat, prop and home.

## Run an agent

Click an agent, write a task, choose the folder and what it may do, then press Run. It runs through the `claude`
command on this computer, with your Claude Code login, settings and usage. Only use folders you trust.

- Look around, and ask me about the rest: anything that needs approval waits for your answer
- Edit files, and ask me about the rest: the same, but file edits in the folder go ahead, and so do simple file commands there such as touch, mv and rm
- Work alone, with automatic safety checks: Claude Code's auto mode decides, and can refuse things

When an agent needs an answer it stops and waves, and a yellow button names it. Open it to allow or deny.
"Allow for this run" is forgotten when the run ends; your Claude Code settings are never changed.

Runs continue if you close the panel or reload the page. They end, and their results are lost, when the dev server stops.
The API behind this accepts requests only from the agent-hood page on this computer.

## Where things are

- `agents.js`, `created-agents.json`: the agents
- `server/`: starts the agents and streams their progress
- `src/agent-form.js`: the form for new agents
- `src/task.js`, `src/runs.js`: the task form, results and the link to the server
- `src/questions.js`: permission requests and questions from agents
- `src/main.js`: selection, picking and the render loop
- `src/character.js`, `src/homes.js`: how agents and their homes look and move
- `src/world.js`, `src/layout.js`: the island, and who lives where
- `src/camera.js`, `src/panel.js`: camera flights and the info panel
