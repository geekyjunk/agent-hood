import { createQuestions } from './questions.js';
import { createTalk } from './talk.js';
import { el, markdown } from './util.js';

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

/** A labelled input. `row` is what to show if the input has something beside it. */
export function field(label, input, row = input) {
  const wrap = el('div', 'field');
  const caption = el('label', '', label);
  input.id = caption.htmlFor = `field-${++fieldId}`;
  wrap.append(caption, row);
  return wrap;
}

function duration(run) {
  const seconds = Math.round(((run.endedAt ?? Date.now()) - run.startedAt) / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

const stepText = (step) => (step.kind === 'tool' ? [step.name, step.text].filter(Boolean).join(': ') : step.text);

/** The form that gives an agent a task, and the report that shows how its latest run is going. */
export function createTaskView(agent, runs, onOpenRun) {
  const form = el('form');
  const task = el('textarea');
  task.rows = 4;
  task.value = drafts.get(agent.name) ?? '';
  task.addEventListener('input', () => drafts.set(agent.name, task.value));

  const folder = el('input');
  folder.type = 'text';
  folder.spellcheck = false;
  folder.value = localStorage.getItem(FOLDER_KEY) || runs.defaultFolder();

  // The desktop app can show the system's own folder picker.
  const folderRow = el('div', 'folder');
  folderRow.append(folder);
  if (window.agentHood) {
    const choose = el('button', 'secondary', 'Choose');
    choose.type = 'button';
    choose.setAttribute('aria-label', 'Choose a folder');
    choose.addEventListener('click', async () => {
      const chosen = await window.agentHood.chooseFolder(folder.value);
      if (chosen) folder.value = chosen;
    });
    folderRow.append(choose);
  }

  const access = el('select');
  for (const [value, label] of Object.entries(ACCESS)) access.append(new Option(label, value));
  access.value = agent.access in ACCESS ? agent.access : 'read';

  const submit = el('button', 'primary', `Run ${agent.name}`);
  const error = el('p', 'error');
  error.setAttribute('role', 'alert');
  form.append(
    el('h3', '', 'Give it a task'),
    field('Task', task),
    field('Folder to work in', folder, folderRow),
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
  const picker = el('select');
  const pick = field('Run', picker);
  const asker = el('button', 'link');
  asker.type = 'button';
  asker.addEventListener('click', () => onOpenRun(runs.get(shown.parentId)));
  const talk = createTalk(runs, onOpenRun);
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
  report.append(pick, top, asker, brief, questions.root, now, result, refused, talk.root, history);

  let shown = null;
  stop.addEventListener('click', () => {
    stop.disabled = true;
    runs.stop(shown.id).catch((problem) => {
      now.textContent = problem.message;
      stop.disabled = false;
    });
  });

  let viewing = null; // the id of an earlier run, or null to follow the latest
  let listed = '';
  function show(id) {
    viewing = id === runs.latest(agent.name)?.id ? null : id;
    update();
  }
  picker.addEventListener('change', () => show(picker.value));

  function listRuns(list, run) {
    pick.hidden = list.length < 2;
    const ids = list.map((r) => r.id).join();
    if (ids !== listed) {
      listed = ids;
      picker.replaceChildren(...list.toReversed().map((r, i) => {
        const start = new Date(r.startedAt);
        const day = start.toDateString() === new Date().toDateString() ? {} : { day: 'numeric', month: 'short' };
        const time = start.toLocaleString([], { ...day, hour: 'numeric', minute: '2-digit' });
        const from = r.parentId ? `for ${r.chain.at(-2)}: ` : '';
        return new Option(`${i ? time : `Latest, ${time}`}, ${from}${r.task.replace(/\s+/g, ' ').slice(0, 60)}`, r.id);
      }));
    }
    picker.value = run.id;
  }

  function update() {
    const list = runs.of(agent.name);
    const run = list.find((r) => r.id === viewing) ?? list.at(-1);
    form.hidden = list.at(-1)?.status === 'running';
    if (!run) return;
    listRuns(list, run);
    talk.update(run);
    // An earlier run stays as it is while the latest one moves on.
    if (run === shown) return;
    const running = run.status === 'running';
    let from = run.dropped - (shown?.dropped ?? 0);
    if (run.id !== shown?.id) {
      steps.replaceChildren();
      from = 0;
      stop.disabled = false;
    }
    shown = run;
    const waiting = run.questions.length > 0;
    const asked = running && run.asks.find((ask) => ask.status === 'waiting');
    questions.update(run);
    report.dataset.status = run.status;
    status.textContent = waiting ? 'Waiting for you' : asked ? `Waiting for ${asked.to}` : running ? STATUS.running : run.endedAt ? `${STATUS[run.status]} after ${duration(run)}` : STATUS[run.status];
    stop.hidden = !running;
    asker.hidden = !run.parentId;
    asker.textContent = run.parentId ? `Asked by ${run.chain.at(-2)}` : '';
    asker.disabled = !runs.get(run.parentId);
    brief.textContent = run.task;
    now.hidden = !running || waiting || Boolean(asked);
    now.textContent = run.steps.length ? stepText(run.steps.at(-1)) : 'Starting up';

    result.hidden = running;
    if (!running) result.replaceChildren(markdown(run.result));

    refused.hidden = !run.refused.length;
    if (run.refused.length) {
      const list = el('ul');
      for (const item of run.refused) list.append(el('li', '', item));
      refused.replaceChildren(el('p', '', 'It did not get permission for these:'), list);
    }

    history.hidden = !run.steps.length;
    summary.textContent = `${run.steps.length} ${run.steps.length === 1 ? 'step' : 'steps'}`;
    // Steps never change, so only the new ones are added.
    for (; from > 0; from--) steps.firstChild?.remove();
    for (const step of run.steps.slice(steps.childElementCount)) steps.append(el('li', step.kind, stepText(step)));
  }

  update();
  return { form, report, update, show };
}
