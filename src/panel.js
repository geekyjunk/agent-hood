import { createAgentForm } from './agent-form.js';
import { createTaskView } from './task.js';
import { el } from './util.js';

function readableOn(hex) {
  const [r, g, b] = [hex >> 16, (hex >> 8) & 255, hex & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.22 ? '#17282e' : '#ffffff';
}

/** The two sides of an open agent: who it is, and its latest run once it has one. */
function createTabs(about, run, onPick) {
  const root = el('div', 'tabs');
  root.setAttribute('role', 'tablist');
  const panes = { about, run };
  const tabs = {};
  let current;

  function show(name) {
    current = name;
    for (const [key, tab] of Object.entries(tabs)) {
      tab.setAttribute('aria-selected', key === name);
      tab.tabIndex = key === name ? 0 : -1;
      panes[key].hidden = key !== name;
    }
  }
  function pick(name) {
    show(name);
    onPick();
  }

  for (const [key, pane] of Object.entries(panes)) {
    const tab = el('button', '', 'About');
    tab.type = 'button';
    tab.id = `tab-${key}`;
    pane.id = `pane-${key}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', pane.id);
    pane.setAttribute('role', 'tabpanel');
    pane.setAttribute('aria-labelledby', tab.id);
    tab.addEventListener('click', () => pick(key));
    tabs[key] = tab;
    root.append(tab);
  }
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    pick(current === 'about' ? 'run' : 'about');
    tabs[current].focus();
  });

  return {
    root,
    show,
    focus: () => tabs[current].focus({ preventScroll: true }),
    current: () => current,
    update(latest) {
      root.hidden = !latest;
      if (!latest) return;
      const waiting = latest.questions.length > 0;
      tabs.run.textContent = waiting ? 'Needs you' : latest.status === 'running' ? 'Current run' : 'Last run';
      tabs.run.classList.toggle('needs-you', waiting);
    },
  };
}

export function createPanel(root, { runs, onClose, onSaved, onEdit, onRemoved, onTab, onOpenRun }) {
  let taskView = null;
  let tabs = null;
  let runId = null;

  const section = (title, body) => {
    const node = el('section');
    node.append(el('h3', '', title), body);
    return node;
  };

  function show(title, subtitle, color, ...body) {
    root.style.setProperty('--agent', `#${color.getHexString()}`);
    root.style.setProperty('--on-agent', readableOn(color.getHex()));
    const head = el('div', 'panel-head');
    const name = el('h2', '', title);
    name.id = 'panel-name';
    const close = el('button', 'close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close panel');
    close.innerHTML =
      '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
    close.addEventListener('click', onClose);
    head.append(name, el('p', '', subtitle), close);
    root.replaceChildren(head, ...body);
    root.inert = false;
    root.classList.add('open');
    return close;
  }

  /** Edit and remove, for agents made with the form. */
  function manage(agent) {
    const node = el('div', 'manage');
    const error = el('p', 'error');
    error.setAttribute('role', 'alert');
    const button = (label, className, onClick) => {
      const b = el('button', className, label);
      b.type = 'button';
      b.addEventListener('click', onClick);
      return b;
    };
    const actions = el('div', 'actions');
    const rest = () => actions.replaceChildren(
      button('Edit agent', 'secondary', () => onEdit(agent)),
      button('Remove', 'secondary', confirm),
    );
    function confirm() {
      const keep = button('Keep', 'secondary', rest);
      actions.replaceChildren(
        el('p', '', `Remove ${agent.name} for good? Its prompt is deleted too.`),
        button(`Remove ${agent.name}`, 'primary', () =>
          runs.remove(agent.name).then(onRemoved, (problem) => (error.textContent = problem.message))),
        keep,
      );
      keep.focus();
    }
    rest();
    node.append(actions, error);
    return node;
  }

  return {
    root,

    /** Shows the form for a new agent, or for editing `agent`. */
    openForm(agent, color) {
      taskView = tabs = null;
      const { form, name } = createAgentForm(agent, { runs, onSaved, onCancel: onClose });
      const body = el('div', 'panel-body');
      body.append(form);
      show(agent ? `Edit ${agent.name}` : 'New agent', '', color, body);
      name.focus({ preventScroll: true });
    },

    /** Shows an agent, on its 'about' or its 'run' tab. */
    open(agent, color, tab) {
      const body = el('div', 'panel-body');
      if (agent.does) body.append(section('What it does', el('p', '', agent.does)));
      taskView = createTaskView(agent, runs, onOpenRun);
      body.append(taskView.form);

      const details = Object.entries({
        Model: agent.model,
        Tools: agent.tools?.join(', '),
        'Not allowed': agent.disallowedTools?.join(', '),
        Skills: agent.skills?.join(', '),
        ...agent.details,
      }).filter(([, value]) => value);
      if (details.length) {
        const list = el('dl');
        for (const [label, value] of details) list.append(el('dt', '', label), el('dd', '', String(value)));
        body.append(list);
      }
      body.append(section('System prompt', el('pre', '', agent.systemPrompt?.trim() || 'No system prompt yet.')));
      if (agent.source) body.append(el('p', 'source', `From ${agent.source}`));

      if (agent.created) body.append(manage(agent));

      const runBody = el('div', 'panel-body');
      runBody.append(taskView.report);
      tabs = createTabs(body, runBody, () => {
        // "Needs you" always leads to the question, even from an earlier run.
        if (runs.latest(agent.name)?.questions.length) taskView.show(null);
        onTab();
      });
      const latest = runs.latest(agent.name);
      runId = latest?.id;
      tabs.update(latest);
      tabs.show(tab);

      show(agent.name, agent.role, color, tabs.root, body, runBody).focus({ preventScroll: true });
    },

    /** Takes in a change to the open agent's latest run. */
    updateRun(run) {
      if (!tabs) return;
      // Pressing Run disables the button, which drops the focus onto the page.
      const { activeElement } = document;
      const hadFocus = activeElement === document.body || taskView.form.contains(activeElement);
      taskView.update();
      tabs.update(run);
      if (run.id === runId) return;
      runId = run.id;
      taskView.show(null);
      tabs.show('run');
      if (hadFocus) tabs.focus();
    },

    /** Shows one of the open agent's runs. */
    showRun(id) {
      taskView.show(id);
      tabs.show('run');
      tabs.focus();
    },

    showsRun: () => tabs?.current() === 'run',

    close() {
      taskView = tabs = null;
      root.classList.remove('open');
      root.inert = true;
    },
  };
}
