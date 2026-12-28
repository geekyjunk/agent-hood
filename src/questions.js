import { el } from './util.js';

let groupId = 0;

const button = (label, className, onClick) => {
  const b = el('button', className, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
};

/** Everything the agent wants to do, in full, so nothing is approved unseen. */
function describe({ tool, input }) {
  if (tool === 'Bash') return [el('pre', '', input.command)];
  if (tool === 'Edit') {
    return [
      el('p', 'path', input.file_path),
      el('p', '', input.replace_all ? 'Replace every' : 'Replace'),
      el('pre', '', input.old_string),
      el('p', '', 'with'),
      el('pre', '', input.new_string || '(nothing)'),
    ];
  }
  if (tool === 'Write') return [el('p', 'path', input.file_path), el('pre', '', input.content)];
  return [el('pre', '', JSON.stringify(input, null, 2))];
}

const TITLES = { Bash: 'run this command', Edit: 'edit this file', Write: 'write this file', WebFetch: 'open this web page' };

function permissionCard(agentName, question, send) {
  const card = el('div', 'ask');
  card.append(el('h4', '', `${agentName} wants to ${TITLES[question.tool] ?? `use ${question.tool}`}`));
  if (question.tool === 'Bash' && question.description) card.append(el('p', '', question.description));
  card.append(...describe(question));

  const note = el('input');
  note.type = 'text';
  note.setAttribute('aria-label', 'If you deny it, what should it do instead? (optional)');
  note.placeholder = 'If you deny it: what to do instead';
  const actions = el('div', 'actions');
  actions.append(
    button('Allow once', 'primary', () => send({ decision: 'once' })),
    button('Deny', 'secondary', () => send({ decision: 'deny', note: note.value })),
  );
  if (question.remember) {
    actions.append(button('Allow for this run', 'secondary', () => send({ decision: 'run' })));
    actions.append(el('p', 'fine', `"Allow for this run" covers ${question.remember}.`));
  }
  card.append(note, actions);
  return card;
}

function questionCard(agentName, question, send) {
  const card = el('form', 'ask');
  card.append(el('h4', '', `${agentName} has a question`));
  const readers = question.input.questions.map((q) => {
    const set = el('fieldset');
    set.append(el('legend', '', q.question));
    const name = `ask-${++groupId}`;
    for (const option of q.options ?? []) {
      const row = el('label', 'skill');
      const box = el('input');
      Object.assign(box, { type: q.multiSelect ? 'checkbox' : 'radio', name, value: option.label });
      const about = el('span');
      about.append(el('b', '', option.label), el('small', '', option.description));
      row.append(box, about);
      set.append(row);
    }
    const other = el('input');
    other.type = 'text';
    other.placeholder = 'Or answer in your own words';
    other.setAttribute('aria-label', 'Or answer in your own words');
    set.append(other);
    card.append(set);
    return () => [
      q.question,
      other.value.trim() || [...set.querySelectorAll(':checked')].map((box) => box.value).join(', '),
    ];
  });
  const missing = el('p', 'error');
  const actions = el('div', 'actions');
  actions.append(
    el('button', 'primary', 'Send answer'),
    button('Skip', 'secondary', () => send({ decision: 'deny', note: 'They skipped the question. Use your best judgement.' })),
  );
  card.append(missing, actions);
  card.addEventListener('submit', (event) => {
    event.preventDefault();
    const answers = readers.map((read) => read());
    if (answers.some(([, answer]) => !answer)) missing.textContent = 'Answer every question, or skip.';
    else send({ decision: 'once', answers: Object.fromEntries(answers) });
  });
  return card;
}

/** The questions an agent is waiting on. Cards keep what you typed while others come and go. */
export function createQuestions(agentName, runs) {
  const root = el('div', 'asks');
  root.setAttribute('role', 'alert');
  const cards = new Map();

  return {
    root,
    update(run) {
      const open = new Set(run.questions.map((q) => q.id));
      for (const [id, card] of cards) {
        if (open.has(id)) continue;
        card.remove();
        cards.delete(id);
      }
      for (const question of run.questions) {
        if (cards.has(question.id)) continue;
        const make = question.tool === 'AskUserQuestion' ? questionCard : permissionCard;
        const error = el('p', 'error');
        const card = make(agentName, question, async (answer) => {
          const buttons = [...card.querySelectorAll('button')];
          buttons.forEach((b) => (b.disabled = true));
          try {
            await runs.answer({ run: run.id, question: question.id, ...answer });
          } catch (problem) {
            error.textContent = problem.message;
            buttons.forEach((b) => (b.disabled = false));
          }
        });
        card.append(error);
        cards.set(question.id, card);
        root.append(card);
        requestAnimationFrame(() => card.scrollIntoView({ block: 'nearest' }));
      }
      root.hidden = !cards.size;
    },
  };
}
