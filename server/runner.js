import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { ASK_TOOL, checkRequest, helperAccess, introduce } from './town.js';

// What each access level means to Claude Code. Anything it would ask about is
// passed on to the page, and the agent waits for the answer.
const PERMISSION_MODES = { read: 'manual', edit: 'acceptEdits', full: 'auto' };
const MAX_STEPS = 400;
const TOWN_TIMEOUT = 2 * 60 * 60 * 1000; // how long an agent may wait for a neighbour
const MAX_RUNS = 10; // kept for each agent

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent';

/** Agents started from here should use the user's own login, not a parent Claude session's. */
export function cleanEnv() {
  if (!process.env.CLAUDECODE) return process.env;
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(CLAUDE|ANTHROPIC_)/.test(key)));
}

function resolveFolder(input) {
  const folder = path.resolve(String(input ?? '').trim().replace(/^~(?=\/|$)/, homedir()));
  if (!String(input ?? '').trim() || !statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`There is no folder at ${input || '(empty)'}.`);
  }
  return folder;
}

function describeTool({ name, input = {} }, folder) {
  if (name === ASK_TOOL) return { kind: 'tool', name: `Ask ${input.name ?? 'a neighbour'}`, text: String(input.request ?? '').slice(0, 400) };
  const detail = input.skill ?? input.file_path ?? input.path ?? input.command ?? input.pattern ?? input.url ?? input.query ?? input.description ?? '';
  return { kind: 'tool', name, text: String(detail).replaceAll(`${folder}/`, '').slice(0, 400) };
}

/**
 * What "Allow for this run" would allow, from Claude Code's own suggestions.
 * It only ever lasts for this run; nothing is written to the user's settings.
 */
function rememberable(suggestions = []) {
  const rules = suggestions.filter((s) => s.type === 'addRules' && s.behavior === 'allow');
  if (rules.length) {
    const names = rules.flatMap((s) => s.rules.map((rule) => (rule.ruleContent ? `${rule.toolName}(${rule.ruleContent})` : `every use of ${rule.toolName}`)));
    return { label: names.join(', '), updates: rules.map((s) => ({ ...s, destination: 'session' })) };
  }
  const edits = suggestions.find((s) => s.type === 'setMode' && s.mode === 'acceptEdits');
  return edits ? { label: 'all file edits in this folder, and simple file commands there such as touch, mv and rm', updates: [{ ...edits, destination: 'session' }] } : null;
}

/**
 * Claude Code loads an agent file's `skills` only for subagents, not for an
 * agent run directly as it is here, so the agent is told to load them itself.
 */
function defineAgent(agent, introduction) {
  const definition = { description: agent.does || agent.role || agent.name, prompt: agent.systemPrompt.trim() };
  for (const key of ['model', 'tools', 'disallowedTools']) if (agent[key]) definition[key] = agent[key];
  if (agent.skills?.length) {
    definition.prompt += `\n\nBefore you start, load each of these skills with the Skill tool and follow it where it applies: ${agent.skills.join(', ')}. If one cannot be loaded, carry on without it and say so in your final answer.`;
    if (definition.tools && !definition.tools.includes('Skill')) definition.tools = [...definition.tools, 'Skill'];
  }
  if (introduction) {
    definition.prompt += introduction;
    if (definition.tools) definition.tools = [...definition.tools, ASK_TOOL];
  }
  return definition;
}

/**
 * Starts agents through the `claude` command and keeps track of their runs.
 * `loadAgents` gives the current agents, and `townUrl` is where a running agent
 * can reach its neighbours. `limit` is how many may work at once, and `past` are
 * runs from earlier sessions.
 */
export function createRunner(notify, { loadAgents, townUrl, limit = () => Infinity, past = [] }) {
  const runs = new Map(past.map((run) => [run.id, run])); // run id -> run, oldest first
  const tokens = new Map(); // token -> the run that holds it, while it is running
  const helped = new Map(); // helper's run id -> tells the asker it has ended
  const children = new Map(); // run id -> process
  const pending = new Map(); // question id -> what is needed to answer it

  const latest = (name) => [...runs.values()].findLast((run) => run.agent === name);
  const isRunning = (name) => latest(name)?.status === 'running';

  function keep(run) {
    runs.set(run.id, run);
    const old = [...runs.values()].filter((r) => r.agent === run.agent).slice(0, -MAX_RUNS);
    for (const { id } of old) runs.delete(id);
  }

  function finish(run, status, result) {
    if (run.status !== 'running') return;
    run.status = status;
    run.result = result ?? run.result;
    run.endedAt = Date.now();
    for (const { id } of run.questions) pending.delete(id);
    run.questions = [];
    for (const [token, holder] of tokens) if (holder === run) tokens.delete(token);
    notify(run);
    helped.get(run.id)?.();
    helped.delete(run.id);
    // Nobody is left to use what its helpers are still doing.
    for (const other of runs.values()) {
      if (other.parentId === run.id) stopRun(other, `Stopped because ${run.agent} is no longer waiting for it.`);
    }
  }

  function stopRun(run, reason) {
    const child = children.get(run.id);
    if (!child || run.status !== 'running') return;
    child.kill('SIGTERM');
    setTimeout(() => children.has(run.id) && child.kill('SIGKILL'), 5000).unref();
    finish(run, 'stopped', `${reason} Anything it had already changed is still there.`);
  }

  const write = (child, message) => child.stdin.writable && child.stdin.write(`${JSON.stringify(message)}\n`);
  const respond = (child, id, response) =>
    write(child, { type: 'control_response', response: { subtype: 'success', request_id: id, response } });

  function closeQuestion(run, id) {
    pending.delete(id);
    run.questions = run.questions.filter((q) => q.id !== id);
    notify(run);
  }

  function handle(run, child, message) {
    if (message.type === 'control_request') {
      const { request_id: id, request } = message;
      if (request.subtype !== 'can_use_tool') {
        const error = `agent-hood cannot answer ${request.subtype}.`;
        write(child, { type: 'control_response', response: { subtype: 'error', request_id: id, error } });
        return;
      }
      if (run.status !== 'running') return;
      const remember = rememberable(request.permission_suggestions);
      pending.set(id, { run, child, input: request.input, updates: remember?.updates });
      run.questions.push({
        id,
        tool: request.tool_name,
        input: request.input,
        description: request.description ?? '',
        remember: remember?.label ?? null,
      });
      notify(run);
    } else if (message.type === 'control_cancel_request') {
      closeQuestion(run, message.request_id);
    } else if (message.type === 'assistant') {
      for (const block of message.message?.content ?? []) {
        if (block.type === 'text' && block.text.trim()) run.steps.push({ kind: 'text', text: block.text.trim() });
        if (block.type === 'tool_use') run.steps.push(describeTool(block, run.folder));
      }
      const extra = run.steps.length - MAX_STEPS;
      if (extra > 0) {
        run.steps.splice(0, extra);
        run.dropped += extra;
      }
      notify(run);
    } else if (message.type === 'result') {
      run.refused = [...new Set((message.permission_denials ?? []).map((d) => {
        const { name, text } = describeTool({ name: d.tool_name, input: d.tool_input }, run.folder);
        return text ? `${name}: ${text}` : name;
      }))];
      const text = message.result || message.errors?.join('\n') || `Stopped early (${message.subtype}).`;
      finish(run, message.is_error ? 'failed' : 'done', text);
      child.stdin.end();
    }
  }

  /** `parent` is the run that asked for this one, if an agent did. */
  function start(agents, { agent: name, task, folder, access }, parent) {
    const agent = agents.find((a) => a.name === name);
    if (!agent) throw new Error('That agent does not live here any more.');
    if (!agent.systemPrompt?.trim()) throw new Error(`${agent.name} needs a system prompt before it can run.`);
    if (typeof task !== 'string' || !task.trim()) throw new Error('Write a task first.');
    if (!Object.hasOwn(PERMISSION_MODES, access)) throw new Error('Choose what the agent may do.');
    if (isRunning(agent.name)) throw new Error(`${agent.name} is already working.`);
    const working = [...runs.values()].filter((run) => run.status === 'running').length;
    if (working >= limit()) {
      throw new Error(parent
        ? `Too many agents are working already, so ${agent.name} can't start. Carry on without them.`
        : `${working} ${working === 1 ? 'agent is' : 'agents are'} working, which is the most allowed at once. Stop one or let it finish first.`);
    }

    const id = slug(agent.name);
    const runId = randomUUID();
    const chain = [...(parent?.chain ?? []), agent.name];
    const introduction = introduce(chain, agents);

    const run = {
      id: runId,
      parentId: parent?.id ?? null,
      rootId: parent?.rootId ?? runId,
      chain,
      asks: [], // what it asked its neighbours
      requests: 0, // how many requests its whole task has made, if you gave it the task
      agent: agent.name,
      task: task.trim(),
      folder: resolveFolder(folder),
      access,
      status: 'running',
      steps: [],
      dropped: 0, // the oldest steps of a long run are let go
      refused: [],
      questions: [],
      result: '',
      startedAt: Date.now(),
      endedAt: null,
    };

    const env = { ...cleanEnv() };
    const town = [];
    if (introduction) {
      const token = randomUUID();
      tokens.set(token, run);
      // The token stays out of the arguments, which every process on the computer can read.
      env.AGENT_HOOD_TOKEN = token;
      env.MCP_TOOL_TIMEOUT = String(TOWN_TIMEOUT);
      const headers = { Authorization: 'Bearer ${AGENT_HOOD_TOKEN}' };
      town.push('--mcp-config', JSON.stringify({ mcpServers: { town: { type: 'http', url: townUrl(), headers } } }));
      town.push('--allowedTools', ASK_TOOL);
    }

    const child = spawn(
      'claude',
      [
        '--print', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json',
        '--agents', JSON.stringify({ [id]: defineAgent(agent, introduction) }), '--agent', id,
        '--permission-mode', PERMISSION_MODES[access], '--permission-prompt-tool', 'stdio', ...town,
      ],
      { cwd: run.folder, env, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    keep(run);
    children.set(run.id, child);

    let buffer = '';
    let errors = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        handle(run, child, message);
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => (errors = (errors + chunk).slice(-2000)));
    child.on('error', (error) => {
      children.delete(run.id);
      finish(run, 'failed', error.code === 'ENOENT'
        ? 'The `claude` command was not found. Install Claude Code, then restart agent-hood.'
        : error.message);
    });
    child.on('close', (code) => {
      children.delete(run.id);
      finish(run, 'failed', errors.trim() || `Claude Code exited without a result (code ${code}).`);
    });
    child.stdin.on('error', () => {}); // It can exit before reading the task; 'close' reports why.
    write(child, { type: 'control_request', request_id: 'start', request: { subtype: 'initialize' } });
    const from = parent ? `Your neighbour ${parent.agent} asks for your help. Your final answer goes back to them.\n\n` : '';
    write(child, { type: 'user', message: { role: 'user', content: from + run.task } });

    notify(run);
    return run;
  }

  return {
    list: () => [...runs.values()],
    start,
    isRunning,
    knows: (token) => tokens.has(token),

    /** Runs a neighbour for the agent holding `token`, and gives back its answer. */
    async ask(token, { name, request }, signal) {
      const agents = await loadAgents();
      const run = tokens.get(token);
      if (!run || signal?.aborted) throw new Error('Your run has ended.');
      const root = runs.get(run.rootId);
      const helper = checkRequest({ run, root, agents, name, request, isBusy: isRunning });
      const asker = agents.find((a) => a.name === run.agent);
      if (!asker) throw new Error('You do not live here any more.');

      const access = helperAccess(helper, asker, run);
      const helperRun = start(agents, { agent: helper.name, task: request, folder: run.folder, access }, run);
      root.requests++;
      const ask = { id: helperRun.id, to: helper.name, request: helperRun.task, status: 'waiting', reply: '' };
      run.asks.push(ask);
      notify(run);

      const giveUp = () => stopRun(helperRun, `Stopped because ${run.agent} is no longer waiting for it.`);
      signal?.addEventListener('abort', giveUp);
      if (helperRun.status === 'running') await new Promise((resolve) => helped.set(helperRun.id, resolve));
      signal?.removeEventListener('abort', giveUp);

      ask.status = helperRun.status;
      ask.reply = helperRun.result;
      notify(run);
      if (helperRun.status === 'done') return helperRun.result;
      if (helperRun.status === 'stopped') throw new Error(`The user stopped ${helper.name} before it finished. Carry on without them.`);
      throw new Error(`${helper.name} could not finish: ${helperRun.result}`);
    },

    /** `decision` is 'once', 'run' (until this run ends) or 'deny'. */
    answer({ run: runId, question: id, decision, note, answers }) {
      const waiting = pending.get(id);
      if (!waiting || waiting.run.id !== runId) throw new Error('That question is no longer open.');
      const { run, child, input, updates } = waiting;
      if (decision === 'deny') {
        const reason = typeof note === 'string' && note.trim();
        respond(child, id, { behavior: 'deny', message: `The user said no.${reason ? ` They added: ${reason}` : ''}` });
      } else if (decision === 'once' || (decision === 'run' && updates)) {
        const response = { behavior: 'allow', updatedInput: answers ? { ...input, answers } : input };
        if (decision === 'run') response.updatedPermissions = updates;
        respond(child, id, response);
      } else throw new Error('Choose allow or deny.');
      closeQuestion(run, id);
    },

    stop(id) {
      const run = runs.get(id);
      if (run) stopRun(run, 'You stopped this run.');
    },

    /** Keeps an agent's runs with it when it is renamed; null forgets them. */
    rename(from, to) {
      for (const run of [...runs.values()].filter((r) => r.agent === from)) {
        if (to) run.agent = to;
        else runs.delete(run.id);
      }
    },

    /** Stops every agent and waits until their processes have ended. */
    async shutdown() {
      const ended = [...children.values()].map((child) => new Promise((resolve) => child.once('close', resolve)));
      for (const run of runs.values()) stopRun(run, 'Agent Hood was closed.');
      let timer;
      await Promise.race([Promise.all(ended), new Promise((resolve) => (timer = setTimeout(resolve, 7000)))]);
      clearTimeout(timer);
    },

    stopAll() {
      for (const child of children.values()) child.kill('SIGTERM');
    },
  };
}
