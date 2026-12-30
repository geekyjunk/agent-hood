# Agent Hood

**Move your AI agents out of the terminal and into a beachfront villa.**
They get the ocean view. You get the permission requests.

![A 3D island with four AI agents, each beside its own home](docs/island.jpg)

Agent Hood is a small 3D world where each of your AI agents has a character, a home and a job. Click one to read its system prompt, give it a task, and watch it work. The tasks are real: they run through Claude Code on your own computer.

## Built with

![Three.js](https://img.shields.io/badge/Three.js-000000?logo=threedotjs&logoColor=white&style=for-the-badge)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white&style=for-the-badge)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black&style=for-the-badge)
![HTML5](https://img.shields.io/badge/HTML5-E34F26?logo=html5&logoColor=white&style=for-the-badge)
![CSS](https://img.shields.io/badge/CSS-663399?logo=css&logoColor=white&style=for-the-badge)
![Node.js](https://img.shields.io/badge/Node.js-5FA04E?logo=nodedotjs&logoColor=white&style=for-the-badge)
![Claude Code](https://img.shields.io/badge/Claude_Code-D97757?logo=claude&logoColor=white&style=for-the-badge)

## Give an agent a task

Click an agent, write a task, choose the folder it works in and what it may do, then press Run. The agent walks to its station and works while the panel shows each step. The run gets its own tab in the panel, next to the agent's details, and stays there as its last run. Once there are several, you can go back to earlier ones.

![The Reviewer's panel, with a task ready to run](docs/agent.jpg)

| Permissions | What happens |
| --- | --- |
| Look around, and ask me about the rest | Anything that needs approval waits for your answer |
| Edit files, and ask me about the rest | File edits in the folder go ahead, and so do simple file commands there such as `touch`, `mv` and `rm` |
| Work alone, with automatic safety checks | Claude Code's auto mode decides, and can refuse things |

Several agents can work at once. Runs continue if you close the panel or reload the page. They end when Agent Hood stops. The last 10 runs of each agent are saved, so you can still read them next time. Up to 6 agents can work at once, unless you change that.

## Answer when it asks

An agent that needs your approval stops and waves at you. You see exactly what it wants to do, and can allow it once, allow it for the rest of the run, or deny it and say what to do instead.

!["Worker wants to run this command", with buttons to allow or deny it](docs/permission.jpg)

"Allow for this run" is forgotten when the run ends. Your Claude Code settings are never changed.

## Neighbours help each other

Every agent knows who else lives here and what they do. While it works on your task, it can ask a neighbour for help: Worker might have Reviewer check a fix, for example. The neighbour does the work as a run of its own, and its answer goes back to the agent that asked. The run tab shows what was asked and answered, with links between the two runs.

You can watch it happen, too: the agent walks over to its neighbour's home, and speech bubbles show the start of the request and the answer. This is only animation, so it never slows a run down and uses no tokens. With reduced motion turned on, agents stay at home and only the bubbles appear.

- A helper works in the same folder and never gets more access than the agent that asked. If the asker has tools taken away, its helpers ask you about anything that needs approval.
- A task can make 5 requests, in chains of up to 2 helpers. An agent can't ask someone who is busy or already part of the task.
- Stopping an agent also stops everyone helping it.
- Each helper is a full Claude Code run, so tasks that use helpers use more of your plan.

## Create your own agents

Press New agent, then give it a name, a system prompt and any of the skills installed on your computer.

![The form for a new agent](docs/new-agent.jpg)

Agents made this way are saved in `created-agents.json`, and their panel has Edit and Remove. Each run is told to load the agent's skills before it starts. Skills that only a person can start are not listed.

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

## Where things are

| Path | What it does |
| --- | --- |
| `agents.js`, `created-agents.json` | The agents |
| `electron/` | The desktop app: its window, menus, menu bar item and notifications |
| `server/app.js`, `server/runner.js` | The API, and starting and following the agents |
| `server/serve.js`, `server/plugin.js` | The same server on its own, and inside Vite |
| `server/store.js`, `server/history.js` | Saving new agents and past runs |
| `server/town.js`, `server/mcp.js` | The rules for asking neighbours, and the tool agents ask with |
| `src/main.js` | Selection, picking and the render loop |
| `src/world.js`, `src/layout.js` | The island, and who lives where |
| `src/character.js`, `src/homes.js` | How agents and their homes look and move |
| `src/camera.js`, `src/panel.js` | Camera flights and the info panel |
| `src/task.js`, `src/runs.js` | The task form, results and the link to the server |
| `src/talk.js` | What an agent asked its neighbours, and their answers |
| `src/visits.js` | Walking to a neighbour, and who says what when |
| `src/questions.js` | Permission requests and questions from agents |
| `src/agent-form.js` | The form for new agents |
| `test/` | Tests for the server and the neighbour rules, run with `npm test` |

## Run it locally

Agent Hood runs only on your own computer for now; it can't be hosted in the cloud. The agents work in your local folders, through your own Claude Code login, and the server accepts requests only from the page on the same computer.

You need:

- [Node.js](https://nodejs.org) 22 or newer
- [Claude Code](https://code.claude.com/docs), installed and signed in. Run `claude` once in a terminal to check.

1. Get the code and install it:

   ```bash
   git clone https://github.com/geekyjunk/agent-hood.git
   cd agent-hood
   npm install
   ```

2. Start it:

   ```bash
   npm run dev
   ```

3. Open http://localhost:5190.

Press Ctrl+C in the terminal to stop it. `npm start` does the same with the finished page, for when you are not changing the code.

### As a desktop app

There is a desktop app for Macs with Apple silicon. It still needs Claude Code on the computer. To make it, use Node.js 22.12 or newer:

```bash
npm run package
```

Open the `.dmg` file this puts in `release/`, then drag Agent Hood to Applications. The app is not signed by a registered Apple developer, so a Mac that downloaded it will refuse to open it at first. If you trust where it came from, go to System Settings, Privacy & Security, and choose Open Anyway.

- Closing the window leaves your agents working. The house in the menu bar shows who is busy or needs you, and brings the island back.
- You get a notification when an agent finishes or needs your answer while you are doing something else. Click it to go to that agent.
- Quitting stops your agents, after asking you.
- The Agents menu sets how many can work at once.

While changing the code, `npm run app` opens the app without packaging it.

The app keeps its agents and runs in `~/Library/Application Support/Agent Hood`, apart from the ones in this folder.

Each task uses your Claude Code account and counts towards its usage. Agents can read, and with your permission change, files in the folder you choose, so only use folders you trust.
