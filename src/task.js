import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { createQuestions } from './questions.js';
import { el } from './util.js';

export const ACCESS = {
  read: 'Look around, and ask me about the rest',
  edit: 'Edit files, and ask me about the rest',
  full: 'Work alone, with automatic safety checks',
};
const STATUS = { running: 'Working', done: 'Finished', failed: 'Failed', stopped: 'Stopped' };
const FOLDER_KEY = 'agent-colony:folder';

// Unsent tasks survive closing the panel or switching agents.
const drafts = new Map();
let fieldId = 0;

export function field(label, input) {
  const wrap = el('div', 'field');
  const caption = el('label', '', label);
  input.id = caption.htmlFor = `field-${++fieldId}`;
  wrap.append(caption, input);
  return wrap;
}

function duration(run) {
  const seconds = Math.round(((run.endedAt ?? Date.now()) - run.startedAt) / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

const stepText = (step) => (step.kind === 'tool' ? [step.name, step.text].filter(Boolean).join(': ') : step.text);

/** The part of the panel that gives an agent a task and shows how it is going. */
export function createTaskView(agent, runs) {
  const root = el('div', 'task');

  const form = el('form');
  const task = el('textarea');
  task.rows = 4;
  task.value = drafts.get(agent.name) ?? '';
  task.addEventListener('input', () => drafts.set(agent.name, task.value));

  const folder = el('input');
  folder.type = 'text';
  folder.spellcheck = false;
  folder.value = localStorage.getItem(FOLDER_KEY) || runs.defaultFolder();

  const access = el('select');
  for (const [value, label] of Object.entries(ACCESS)) access.append(new Option(label, value));
  access.value = agent.access in ACCESS ? agent.access : 'read';

  const submit = el('button', 'primary', `Run ${agent.name}`);
  const error = el('p', 'error');
  error.setAttribute('role', 'alert');
  form.append(
    el('h3', '', 'Give it a task'),
    field('Task', task),
    field('Folder to work in', folder),
    field('Permissions', access),
    error,
    submit,
  );
  if (!agent.systemPrompt?.trim()) {
    submit.disabled = true;
    error.textContent = 'This agent needs a system prompt before it can run.';
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    submit.disabled = true;
    try {
      await runs.start({ agent: agent.name, task: task.value, folder: folder.value, access: access.value });
      localStorage.setItem(FOLDER_KEY, folder.value);
      drafts.delete(agent.name);
      task.value = '';
    } catch (problem) {
      error.textContent = problem.message;
    }
    submit.disabled = false;
  });

  const report = el('section', 'report');
  const status = el('h3');
  status.setAttribute('aria-live', 'polite');
  const stop = el('button', 'secondary', 'Stop');
  stop.type = 'button';
  const brief = el('p', 'brief');
  const now = el('p', 'now');
  const result = el('div', 'result');
  const refused = el('div', 'refused');
  const history = el('details');
  const summary = el('summary');
  const steps = el('ol');
  history.append(summary, steps);
  const questions = createQuestions(agent.name, runs);
  const top = el('div', 'report-top');
  top.append(status, stop);
  report.append(top, brief, questions.root, now, result, refused, history);
  root.append(report, form);

  let shown = null;
  stop.addEventListener('click', () => {
    stop.disabled = true;
    runs.stop(shown.id).catch((problem) => {
      now.textContent = problem.message;
      stop.disabled = false;
    });
  });

  function update(run) {
    report.hidden = !run;
    const running = run?.status === 'running';
    form.hidden = running;
    if (!run) return;
    if (run.id !== shown?.id) {
      steps.replaceChildren();
      stop.disabled = false;
    }
    shown = run;
    const waiting = run.questions.length > 0;
    questions.update(run);
    report.dataset.status = run.status;
    status.textContent = waiting ? 'Waiting for you' : running ? STATUS.running : `${STATUS[run.status]} after ${duration(run)}`;
    stop.hidden = !running;
    brief.textContent = run.task;
    now.hidden = !running || waiting;
    now.textContent = run.steps.length ? stepText(run.steps.at(-1)) : 'Starting up';

    result.hidden = running;
    if (!running) {
      result.innerHTML = DOMPurify.sanitize(marked.parse(run.result, { breaks: true }), {
        FORBID_TAGS: ['img', 'picture', 'video', 'audio', 'svg', 'style', 'form', 'input', 'button'],
        FORBID_ATTR: ['style', 'class', 'id'],
      });
      for (const link of result.querySelectorAll('a')) Object.assign(link, { target: '_blank', rel: 'noreferrer' });
    }

    refused.hidden = !run.refused.length;
    if (run.refused.length) {
      const list = el('ul');
      for (const item of run.refused) list.append(el('li', '', item));
      refused.replaceChildren(el('p', '', 'It did not get permission for these:'), list);
    }

    history.hidden = !run.steps.length;
    summary.textContent = `${run.steps.length} ${run.steps.length === 1 ? 'step' : 'steps'}`;
    steps.replaceChildren(...run.steps.map((step) => el('li', step.kind, stepText(step))));
  }

  update(runs.latest(agent.name));
  return { root, update };
}
