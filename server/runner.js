import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

// What each access level means to Claude Code. Anything it would ask about is
// passed on to the page, and the agent waits for the answer.
const PERMISSION_MODES = { read: 'manual', edit: 'acceptEdits', full: 'auto' };
const MAX_STEPS = 400;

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
function defineAgent(agent) {
  const definition = { description: agent.does || agent.role || agent.name, prompt: agent.systemPrompt.trim() };
  for (const key of ['model', 'tools', 'disallowedTools']) if (agent[key]) definition[key] = agent[key];
  if (agent.skills?.length) {
    definition.prompt += `\n\nBefore you start, load each of these skills with the Skill tool and follow it where it applies: ${agent.skills.join(', ')}. If one cannot be loaded, carry on without it and say so in your final answer.`;
    if (definition.tools && !definition.tools.includes('Skill')) definition.tools = [...definition.tools, 'Skill'];
  }
  return definition;
}

/** Starts agents through the `claude` command and keeps track of their runs. */
export function createRunner(notify) {
  const runs = new Map(); // agent name -> its latest run
  const children = new Map(); // run id -> process
  const pending = new Map(); // question id -> what is needed to answer it

  function finish(run, status, result) {
    if (run.status !== 'running') return;
    run.status = status;
    run.result = result ?? run.result;
    run.endedAt = Date.now();
    for (const { id } of run.questions) pending.delete(id);
    run.questions = [];
    notify(run);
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
      if (run.steps.length > MAX_STEPS) run.steps.splice(0, run.steps.length - MAX_STEPS);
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

  return {
    list: () => [...runs.values()],

    start(agent, { task, folder, access }) {
      if (!agent) throw new Error('That agent does not live here any more.');
      if (!agent.systemPrompt?.trim()) throw new Error(`${agent.name} needs a system prompt before it can run.`);
      if (typeof task !== 'string' || !task.trim()) throw new Error('Write a task first.');
      if (!Object.hasOwn(PERMISSION_MODES, access)) throw new Error('Choose what the agent may do.');
      if (runs.get(agent.name)?.status === 'running') throw new Error(`${agent.name} is already working.`);

      const id = slug(agent.name);

      const run = {
        id: randomUUID(),
        agent: agent.name,
        task: task.trim(),
        folder: resolveFolder(folder),
        access,
        status: 'running',
        steps: [],
        refused: [],
        questions: [],
        result: '',
        startedAt: Date.now(),
        endedAt: null,
      };

      const child = spawn(
        'claude',
        [
          '--print', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json',
          '--agents', JSON.stringify({ [id]: defineAgent(agent) }), '--agent', id,
          '--permission-mode', PERMISSION_MODES[access], '--permission-prompt-tool', 'stdio',
        ],
        { cwd: run.folder, env: cleanEnv(), stdio: ['pipe', 'pipe', 'pipe'] },
      );
      runs.set(agent.name, run);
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
      write(child, { type: 'user', message: { role: 'user', content: run.task } });

      notify(run);
      return run;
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
      const child = children.get(id);
      if (!child) return;
      const run = [...runs.values()].find((r) => r.id === id);
      child.kill('SIGTERM');
      setTimeout(() => children.has(id) && child.kill('SIGKILL'), 5000).unref();
      finish(run, 'stopped', 'You stopped this run. Anything it had already changed is still there.');
    },

    isRunning: (name) => runs.get(name)?.status === 'running',

    /** Keeps an agent's last run with it when it is renamed; null forgets it. */
    rename(from, to) {
      const run = runs.get(from);
      if (!run || from === to) return;
      runs.delete(from);
      if (to) runs.set(to, Object.assign(run, { agent: to }));
    },

    stopAll() {
      for (const child of children.values()) child.kill('SIGTERM');
    },
  };
}
