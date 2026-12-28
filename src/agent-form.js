import { agents } from './roster.js';
import { COLORS, resolveLook } from './character.js';
import { ACCESS, field } from './task.js';
import { el } from './util.js';

const DRAFT_KEY = 'agent-colony:new-agent';

function group(legend, ...children) {
  const node = el('fieldset');
  node.append(el('legend', '', legend), ...children);
  return node;
}

/** The form that makes a new agent, or edits one made here. */
export function createAgentForm(agent, { runs, onSaved, onCancel }) {
  const look = resolveLook(agent ?? {}, agent ? agents.indexOf(agent) : agents.length);
  const draft = agent ?? JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? '{}');
  const form = el('form', 'agent-form');

  const text = (key, tag = 'input') => {
    const input = el(tag);
    input.name = key;
    input.value = draft[key] ?? '';
    return input;
  };
  const name = text('name');
  name.maxLength = 40;
  const role = text('role');
  role.maxLength = 80;
  const does = text('does', 'textarea');
  does.rows = 2;
  const systemPrompt = text('systemPrompt', 'textarea');
  systemPrompt.rows = 9;

  const skillList = el('div', 'skills', 'Looking for your skills');
  const otherSkills = el('input');
  otherSkills.spellcheck = false;
  otherSkills.value = (draft.skills ?? []).join(', ');

  const model = el('select');
  model.append(new Option('Your Claude Code default', ''));
  if (draft.model) model.append(new Option(draft.model, draft.model));
  model.value = draft.model ?? '';

  const access = el('select');
  for (const [value, label] of Object.entries(ACCESS)) access.append(new Option(label, value));
  access.value = draft.access ?? 'read';

  const swatches = el('div', 'swatches');
  const chosen = draft.color ?? look.color;
  const palette = Object.entries(COLORS);
  if (!Object.values(COLORS).includes(chosen)) palette.unshift(['Current', chosen]);
  for (const [label, value] of palette) {
    const radio = el('input');
    Object.assign(radio, { type: 'radio', name: 'color', value, checked: value === chosen, title: label });
    radio.setAttribute('aria-label', label);
    radio.style.setProperty('--swatch', value);
    swatches.append(radio);
  }

  const error = el('p', 'error');
  error.setAttribute('role', 'alert');
  const submit = el('button', 'primary', agent ? 'Save changes' : 'Create agent');
  const cancel = el('button', 'secondary', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', onCancel);
  const actions = el('div', 'actions');
  actions.append(submit, cancel);

  form.append(
    field('Name', name),
    field('Role (optional)', role),
    field('What it does (optional)', does),
    field('System prompt', systemPrompt),
    group('Skills', skillList, field('Other skills by name, separated by commas', otherSkills)),
    field('Model', model),
    field('Permissions, unless you choose otherwise for a task', access),
    group('Colour', swatches),
    error,
    actions,
  );

  const read = () => ({
    name: name.value,
    role: role.value,
    does: does.value,
    systemPrompt: systemPrompt.value,
    skills: [
      ...[...skillList.querySelectorAll('input:checked')].map((box) => box.value),
      ...otherSkills.value.split(',').map((s) => s.trim()).filter(Boolean),
    ],
    model: model.value,
    access: access.value,
    color: swatches.querySelector(':checked').value,
  });

  // Keeps an unfinished new agent if the panel closes or the page reloads.
  const keep = () => !agent && sessionStorage.setItem(DRAFT_KEY, JSON.stringify(read()));
  form.addEventListener('input', keep);

  runs.options().then(({ skills, models }) => {
    const wanted = new Set(otherSkills.value.split(',').map((s) => s.trim()).filter(Boolean));
    skillList.replaceChildren(
      ...skills.map((skill) => {
        const row = el('label', 'skill');
        const box = el('input');
        Object.assign(box, { type: 'checkbox', value: skill.name, checked: wanted.delete(skill.name) });
        const about = el('span');
        about.append(el('b', '', skill.name), el('small', '', skill.description));
        row.append(box, about);
        return row;
      }),
    );
    if (!skills.length) skillList.textContent = 'No skills found on this computer. You can still name one below.';
    otherSkills.value = [...wanted].join(', ');

    const current = model.value;
    for (const { value, label } of models) if (value !== current) model.append(new Option(label, value));
    const known = models.find((m) => m.value === current);
    if (known) model.selectedOptions[0].text = known.label;
  }).catch((problem) => (skillList.textContent = problem.message));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    submit.disabled = true;
    const { shape, hat, prop, home } = look;
    try {
      const saved = await runs.save({ ...read(), shape, hat, prop, home }, agent?.name);
      if (!agent) sessionStorage.removeItem(DRAFT_KEY);
      onSaved(saved.name);
    } catch (problem) {
      error.textContent = problem.message;
      submit.disabled = false;
    }
  });

  return { form, name };
}
