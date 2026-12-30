import '@fontsource-variable/gabarito';
import './style.css';
import * as THREE from 'three';
import { createCameraRig } from './camera.js';
import { createCharacter, resolveLook } from './character.js';
import { createHome, WORK_SPOT } from './homes.js';
import { layoutColony } from './layout.js';
import { createPanel } from './panel.js';
import { agents } from './roster.js';
import { createRuns } from './runs.js';
import { calm, el, seeded } from './util.js';
import { createVisits } from './visits.js';
import { createWorld } from './world.js';

const canvas = document.querySelector('#scene');
const labels = document.querySelector('#labels');
document.querySelector('#count').textContent = `${agents.length} ${agents.length === 1 ? 'agent lives' : 'agents live'} here`;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
const layout = layoutColony(agents.length);
const world = createWorld(scene, layout);
const rig = createCameraRig(canvas, layout.radius);
const runs = createRuns(showRun);
const panel = createPanel(document.querySelector('#panel'), {
  runs,
  onClose: closePanel,
  onEdit: openForm,
  onSaved: (name) => reloadTo(name),
  onRemoved: () => reloadTo(null),
  onOpenRun: (run) => {
    select(residents.find((r) => r.agent.name === run.agent));
    panel.showRun(run.id);
    showRun(runs.latest(run.agent));
  },
  onTab: () => showRun(runs.latest(selected.agent.name)),
});

const residents = agents.map((agent, i) => {
  const look = resolveLook(agent, i);
  const plot = new THREE.Group();
  plot.position.set(layout.plots[i].x, 0, layout.plots[i].z);
  plot.rotation.y = layout.plots[i].rotation;

  const home = createHome(look.home, look.color);
  const character = createCharacter(look, seeded(i * 97 + 5));

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.15, 1.42, 48),
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;

  plot.add(home.group, character.root, ring);
  scene.add(plot);

  const label = el('button', '', agent.name);
  label.type = 'button';
  const note = el('span');
  label.append(note);
  const bubble = el('p', 'bubble');
  bubble.hidden = true;
  const tag = el('div', 'tag');
  tag.style.setProperty('--agent', look.color);
  tag.append(bubble, label);
  labels.append(tag);

  const spot = layout.plots[i];
  const resident = { agent, look, spot, plot, home, character, ring, tag, bubble, label, note, lift: 0, seen: null };
  plot.userData.resident = resident;
  label.addEventListener('click', () => select(resident));
  label.addEventListener('pointerenter', () => (hovered = resident));
  label.addEventListener('pointerleave', () => (hovered = null));
  return resident;
});

const visits = createVisits(residents, {
  say({ bubble }, text) {
    if (text) bubble.textContent = text;
    bubble.hidden = !text;
  },
  onArrive: (resident) => resident === selected && rig.following && focusOn(resident),
});

// The open agent is remembered, so it is still open after a reload.
const OPEN_KEY = 'agent-colony:open';

let formOpen = false;
let selected = null;
let hovered = null;
const point = new THREE.Vector3();

function updateInset() {
  const { offsetWidth, offsetHeight } = panel.root;
  const sheet = innerWidth <= 720;
  const open = selected || formOpen;
  rig.setInset(open && !sheet ? offsetWidth : 0, open && sheet ? offsetHeight : 0);
}

const PAIR_WIDTH = 5.5; // room for two agents standing together

function focusOn(resident) {
  const { agent, character } = resident;
  const yard = visits.yardOf(resident);
  const visiting = yard && yard !== resident;
  // An agent on a visit is seen from in front of its neighbour's home.
  const { plot } = yard ?? resident;
  // A working agent is at its station, or on its way there.
  const atStation = yard === resident && runs.latest(agent.name)?.status === 'running';
  if (atStation || visiting) plot.localToWorld(point.set(WORK_SPOT.x, 0, WORK_SPOT.z));
  if (visiting) point.lerp(character.root.getWorldPosition(new THREE.Vector3()), 0.5);
  else if (!atStation) character.root.getWorldPosition(point);
  point.setY(0);
  rig.focus(point, plot.position.clone().negate().normalize(), character.height, visiting ? PAIR_WIDTH : 0);
}

const pageTitle = document.title;
const waitingList = document.querySelector('#waiting');

/** Says which agents need an answer, wherever the camera is and in the browser tab. */
function showWaiting() {
  const waiting = residents.filter((r) => r.waiting);
  document.title = waiting.length ? `(${waiting.length}) Needs you: ${pageTitle}` : pageTitle;
  waitingList.replaceChildren(
    ...waiting.filter((r) => r !== selected).map((resident) => {
      const button = el('button', '', `${resident.agent.name} needs your answer`);
      button.type = 'button';
      button.addEventListener('click', () => select(resident));
      return button;
    }),
  );
}

const NOTES = { running: 'working', done: 'done', failed: 'failed', stopped: '' };

/** Reflects an agent's latest run in the world and, if it is open, the panel. */
function showRun(run) {
  const resident = run && residents.find((r) => r.agent.name === run.agent);
  if (!resident) return;
  const { character, label, note } = resident;
  const running = run.status === 'running';
  const isNew = resident.runId !== run.id;
  resident.runId = run.id;
  const waiting = run.questions.length > 0;
  resident.waiting = waiting;
  resident.running = running;
  visits.track(run);
  character.setWaiting(waiting);
  label.classList.toggle('needs-you', waiting);
  showWaiting();

  if (resident === selected) panel.updateRun(run);

  // The outcome stays on the label until someone opens the run to read it.
  if (resident === selected && !running && panel.showsRun()) resident.seen = run.id;
  // A helper's outcome goes to the agent that asked, so it is not news for you.
  const asked = running && run.asks.find((ask) => ask.status === 'waiting');
  const old = run.past || resident.seen === run.id || (run.parentId && !running);
  note.textContent = waiting ? 'needs you' : asked ? `asking ${asked.to}` : old ? '' : NOTES[run.status];
  label.dataset.status = run.status;

  if (resident === selected && isNew && running) focusOn(resident);
}

/** Shows the form for a new agent, or for editing one made here. */
function openForm(agent) {
  if (!agent) select(null);
  formOpen = true;
  const color = agent ? residents.find((r) => r.agent === agent).look.color : resolveLook({}, agents.length).color;
  panel.openForm(agent, new THREE.Color(color));
  updateInset();
}

function closePanel() {
  if (selected && formOpen) {
    // Cancelling an edit goes back to the agent.
    const resident = selected;
    formOpen = false;
    panel.open(resident.agent, new THREE.Color(resident.look.color), 'about');
  } else if (formOpen) {
    formOpen = false;
    panel.close();
    updateInset();
    newAgent.focus({ preventScroll: true });
  } else select(null);
}

/** The island is built once from the list of agents, so a changed list reloads it. */
function reloadTo(name) {
  if (name) sessionStorage.setItem(OPEN_KEY, name);
  else sessionStorage.removeItem(OPEN_KEY);
  location.reload();
}

const newAgent = document.querySelector('#new-agent');
newAgent.addEventListener('click', () => openForm(null));

function select(resident) {
  if (resident === selected && !formOpen) return;
  formOpen = false;
  const previous = selected;
  selected = resident;
  previous?.label.removeAttribute('aria-pressed');

  if (resident) {
    const { agent, look, plot, character, label } = resident;
    sessionStorage.setItem(OPEN_KEY, agent.name);
    label.setAttribute('aria-pressed', 'true');
    // Opens on the run while there is something new in it.
    const run = runs.latest(agent.name);
    const news = run && !run.past && (run.status === 'running' || resident.seen !== run.id);
    panel.open(agent, new THREE.Color(look.color), news ? 'run' : 'about');
    character.greet();
    focusOn(resident);
    showRun(run);
  } else {
    sessionStorage.removeItem(OPEN_KEY);
    panel.close();
    rig.release();
    previous?.label.focus({ preventScroll: true });
  }
  updateInset();
  showWaiting();
}

// Picking: an agent or its home, told apart from the drags that move the camera.
const raycaster = new THREE.Raycaster();
const plots = residents.map((r) => r.plot);
function pick(event) {
  const pointer = new THREE.Vector2((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2);
  raycaster.setFromCamera(pointer, rig.camera);
  let node = raycaster.intersectObjects(plots)[0]?.object;
  while (node && !node.userData.resident) node = node.parent;
  return node?.userData.resident ?? null;
}

let press = null;
canvas.addEventListener('pointerdown', (event) => {
  press = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
});
canvas.addEventListener('pointermove', (event) => {
  if (event.buttons) return;
  hovered = pick(event);
  canvas.style.cursor = hovered ? 'pointer' : '';
});
canvas.addEventListener('pointerleave', () => (hovered = null));
canvas.addEventListener('pointerup', (event) => {
  if (!press || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6) return;
  const resident = pick(event);
  if (resident) select(resident);
});
addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closePanel();
});

const CLAUDE_HELP = {
  missing: 'Claude Code is not installed, or Agent Hood cannot find it. Agents need it to run.',
  'signed-out': 'Claude Code is not signed in. Run "claude" in a terminal and sign in, so agents can run.',
};
const notice = document.querySelector('#notice');

/** Says what to do if agents cannot run on this computer. */
async function checkClaude() {
  const { state } = await runs.claude().catch(() => ({}));
  const help = CLAUDE_HELP[state];
  notice.replaceChildren();
  if (!help) return;
  const again = el('button', 'secondary', 'Check again');
  again.type = 'button';
  again.addEventListener('click', () => {
    again.disabled = true;
    checkClaude();
  });
  notice.append(el('p', '', help), again);
  if (state === 'missing') {
    const guide = el('a', '', 'How to install it');
    Object.assign(guide, { href: 'https://code.claude.com/docs/en/setup', target: '_blank', rel: 'noreferrer' });
    notice.append(guide);
  }
}
checkClaude();

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  rig.resize(innerWidth, innerHeight);
  updateInset();
}
rig.start(innerWidth, innerHeight);
resize();
addEventListener('resize', resize);
// The desktop app can ask for an agent, in the address or once the page is open.
const wanted = decodeURIComponent(location.hash.slice(1));
if (wanted) history.replaceState(null, '', '/');
const residentCalled = (name) => residents.find((r) => r.agent.name === name) ?? null;
select(residentCalled(wanted) ?? residentCalled(sessionStorage.getItem(OPEN_KEY)));
window.agentHood?.onOpenAgent((name) => select(residentCalled(name)));

/** Puts every name, and what its agent is saying, above the agent. */
function placeTags(dt) {
  for (const resident of residents) {
    const { character, tag } = resident;
    character.root.getWorldPosition(point);
    point.y += character.height;
    point.project(rig.camera);
    tag.hidden = point.z > 1;
    resident.inView = point.y > -1 && point.y < 2;
    resident.x = ((point.x + 1) / 2) * innerWidth;
    resident.y = ((1 - point.y) / 2) * innerHeight;
    resident.liftGoal = 0;
  }

  // Agents standing together would cover each other's names, so one goes above
  // the other: whoever is speaking, or else the visitor.
  for (const [host, visitor] of visits.pairs()) {
    const [upper, lower] = host.bubble.hidden ? [visitor, host] : [host, visitor];
    if (upper.tag.hidden || lower.tag.hidden) continue;
    const apart = Math.abs(upper.x - lower.x) > (upper.tag.offsetWidth + lower.tag.offsetWidth) / 2 + 6;
    const top = lower.y - lower.tag.offsetHeight - 6;
    if (!apart && upper.y - upper.tag.offsetHeight < lower.y) upper.liftGoal = Math.max(0, upper.y - top);
  }

  const sheet = innerWidth <= 720;
  const right = innerWidth - (panel.root.classList.contains('open') && !sheet ? panel.root.offsetWidth : 0);
  for (const resident of residents) {
    const { tag, bubble } = resident;
    let { x } = resident;
    resident.lift += (resident.liftGoal - resident.lift) * (calm ? 1 : Math.min(1, dt * 9));
    let y = resident.y - resident.lift;
    // What an agent in view says stays in view too.
    if (!bubble.hidden && resident.inView && x > 0 && x < right) {
      const half = tag.offsetWidth / 2 + 12;
      x = Math.max(half, Math.min(right - half, x));
      y = Math.max(y, tag.offsetHeight + 12);
    }
    tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }
}

// Drawing takes most of the power, so fast displays get about 60 frames a second,
// 30 once nobody has touched the page for a while and no agent is busy, and 10 if
// the user is also in another window. A hidden page is not drawn at all.
const FRAME_GAP = 10.5; // ms, below one frame at 60 to 90 Hz and above one at 100 Hz or more
const QUIET_FRAME_GAP = 30;
const IDLE_FRAME_GAP = 95; // quiet, and the user is in another window
const QUIET_AFTER = 20_000;
let lastTouched = performance.now();
for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'resize']) {
  addEventListener(type, () => (lastTouched = performance.now()), { passive: true, capture: true });
}
function frameGap() {
  const untouched = performance.now() - lastTouched;
  const busy = residents.some((r) => r.running || r.character.travelling || !r.bubble.hidden);
  if (!document.hasFocus() && untouched > 2000) return busy ? QUIET_FRAME_GAP : IDLE_FRAME_GAP;
  return busy || untouched < QUIET_AFTER ? FRAME_GAP : QUIET_FRAME_GAP;
}

const before = new THREE.Vector3();
let last = 0;
let time = 0;
renderer.setAnimationLoop((now) => {
  if (now - last < frameGap()) return;
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (!calm) time += dt;

  world.update(time);
  visits.update(dt);

  for (const resident of residents) {
    const { plot, home, character, ring, label } = resident;
    const isSelected = resident === selected;
    let faceAngle = null;
    if (isSelected || resident.waiting) {
      const eye = plot.worldToLocal(point.copy(rig.camera.position));
      faceAngle = Math.atan2(eye.x - character.root.position.x, eye.z - character.root.position.z);
    }
    home.update(time);
    character.setBusy(Boolean(resident.running) || visits.isHosting(resident));
    before.copy(character.root.position);
    const travelling = character.travelling;
    character.update(dt, time, faceAngle);
    if (isSelected && travelling) {
      point.copy(character.root.position).sub(before).applyQuaternion(plot.quaternion);
      rig.follow(point.x, point.z);
    }

    ring.visible = isSelected || resident === hovered;
    ring.position.set(character.root.position.x, 0.12, character.root.position.z);
    ring.scale.setScalar(isSelected ? 1 + Math.sin(time * 3) * 0.05 : 0.9);
    ring.material.opacity = isSelected ? 1 : 0.6;
    label.classList.toggle('hover', resident === hovered);
  }

  rig.update(dt);
  rig.camera.updateMatrixWorld();
  placeTags(dt);

  renderer.render(scene, rig.camera);
});
