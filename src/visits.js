import { WORK_SPOT } from './homes.js';
import { calm, markdown } from './util.js';

/** Where a visitor stands: in the yard, facing whoever is at work there. */
const VISITOR_SPOT = { x: -0.6, z: 4.5 };
const HOST_FACING = Math.atan2(VISITOR_SPOT.x - WORK_SPOT.x, VISITOR_SPOT.z - WORK_SPOT.z);

const FIRE_WALK = 3.9; // how far from the campfire agents walk around it
const YARD = 5.6; // where a plot's stone path begins, from its home
const PACE = 3;
const LONGEST_WALK = 7; // seconds; far neighbours are walked to faster

const ASK_AT_LEAST = 3.5; // seconds a request is up, even if the answer is already in
const ASK_AT_MOST = 8;
const WAIT_FOR_HOST = 45; // seconds a finished answer waits for its giver to come home
const OLD_NEWS = 30_000; // ms after which an answered request is no longer acted out

const BUBBLE_LENGTH = 110;

function excerpt(text) {
  const content = markdown(text);
  for (const lineBreak of content.querySelectorAll('br')) lineBreak.replaceWith(' ');
  const plain = content.textContent.replace(/\s+/g, ' ').trim();
  if (plain.length <= BUBBLE_LENGTH) return plain;
  return `${plain.slice(0, BUBBLE_LENGTH).replace(/\s+\S*$/, '')}…`;
}

/** World points from one plot to a spot in another, along the stone paths and around the campfire. */
export function findRoute(from, to, spot) {
  const polar = ({ x, z }) => ({ angle: Math.atan2(x, z), distance: Math.hypot(x, z) });
  const at = (angle, distance) => ({ x: Math.sin(angle) * distance, z: Math.cos(angle) * distance });
  const a = polar(from);
  const b = polar(to);
  const turn = Math.atan2(Math.sin(b.angle - a.angle), Math.cos(b.angle - a.angle));
  const corners = Math.max(1, Math.ceil(Math.abs(turn) / 0.3));

  const points = [at(a.angle, Math.max(FIRE_WALK, a.distance - YARD))];
  for (let i = 0; i <= corners; i++) points.push(at(a.angle + (turn * i) / corners, FIRE_WALK));
  points.push(at(b.angle, Math.max(FIRE_WALK, b.distance - YARD)), toWorld(to, spot));
  return points;
}

const toWorld = ({ x, z, rotation }, spot) => ({
  x: x + spot.x * Math.cos(rotation) + spot.z * Math.sin(rotation),
  z: z - spot.x * Math.sin(rotation) + spot.z * Math.cos(rotation),
});
const toLocal = ({ x, z, rotation }, point) => ({
  x: (point.x - x) * Math.cos(rotation) - (point.z - z) * Math.sin(rotation),
  z: (point.x - x) * Math.sin(rotation) + (point.z - z) * Math.cos(rotation),
});

/**
 * Acts out the requests agents make: the asker walks over, asks, waits for the
 * answer and walks home. The runs never wait for any of this, so a quick answer
 * is held back until the asker has arrived to hear it.
 *
 * Residents need an `agent`, a `character` and their `spot` in the layout.
 * `say(resident, text)` shows a speech bubble, or removes it when there is no
 * text. `onArrive(resident)` is called at the end of every walk.
 */
export function createVisits(residents, { say, onArrive }) {
  const known = new Map(); // ask id -> visit
  const queues = new Map(residents.map((r) => [r, []])); // asker -> visits, the first being under way
  const places = new Map(residents.map((r) => [r, r])); // who is in whose yard
  const find = (name) => residents.find((r) => r.agent.name === name);

  const current = (resident) => queues.get(resident).find((visit) => visit.stage !== 'planned');
  const visitsTo = (host) => residents.map(current).filter((visit) => visit?.host === host);
  const isHome = (resident) => places.get(resident) === resident && !resident.character.travelling;

  function walk(resident, to, spot, facing) {
    const { character } = resident;
    const route = findRoute(places.get(resident).spot, to.spot, spot).map((point) => toLocal(resident.spot, point));
    let length = 0;
    let last = character.root.position;
    for (const point of route) {
      length += Math.hypot(point.x - last.x, point.z - last.z);
      last = point;
    }
    places.set(resident, to);
    character.travel(route, facing, Math.max(PACE, length / LONGEST_WALK));
  }

  /** The host hears out a visitor before it leaves on a visit of its own. */
  const isNeeded = (resident) =>
    visitsTo(resident).some(({ stage, time }) => stage === 'going' || stage === 'answering' || (stage === 'asking' && time < ASK_AT_LEAST));

  function enter(visit, stage) {
    visit.stage = stage;
    visit.time = 0;
    const { guest, host, ask } = visit;
    if (stage === 'asking') {
      guest.character.talk(visit.facing);
      say(guest, visit.request);
    } else if (stage === 'answering') {
      say(guest, '');
      guest.character.talk(null);
      if (isHome(host)) host.character.talk(HOST_FACING);
      visit.reply = ask.status === 'done' ? excerpt(ask.reply) || 'Done.' : 'Sorry, I could not finish that.';
      say(host, visit.reply);
    }
  }

  function end(visit) {
    const { guest, host, stage } = visit;
    say(guest, '');
    guest.character.talk(null);
    if (stage === 'answering') {
      say(host, '');
      host.character.talk(null);
    }
    queues.get(guest).shift();
  }

  function depart(visit) {
    const { guest, host } = visit;
    visit.stage = 'going';
    // Facings are in the frame of the walker's own plot.
    visit.facing = calm ? WORK_SPOT.facing : HOST_FACING + Math.PI + host.spot.rotation - guest.spot.rotation;
    if (!calm && places.get(guest) !== host) walk(guest, host, VISITOR_SPOT, visit.facing);
  }

  function advance(visit, dt) {
    const { guest, host, ask } = visit;
    visit.time += dt;
    if (visit.stage === 'going') {
      if (guest.character.travelling) return;
      if (ask.status === 'stopped') return end(visit);
      enter(visit, 'asking');
      onArrive(guest);
    } else if (visit.stage === 'asking') {
      if (visit.time > ASK_AT_MOST && guest.character.talking) {
        guest.character.talk(null);
        say(guest, '');
      }
      if (ask.status === 'waiting') return;
      if (ask.status === 'stopped') return end(visit);
      visit.held = (visit.held ?? 0) + dt;
      if (visit.time < ASK_AT_LEAST) return;
      // A host that asked someone itself does that first, then answers.
      const ready = isHome(host) && !queues.get(host).length;
      if (ready || visit.held > WAIT_FOR_HOST) enter(visit, 'answering');
    } else if (visit.time > 3 + visit.reply.length * 0.045) end(visit);
  }

  return {
    /** Takes in what an agent has asked so far in its latest run. */
    track(run) {
      for (const ask of run.asks) {
        const visit = known.get(ask.id);
        if (visit) {
          if (visit.ask.status === 'waiting' && ask.status !== 'waiting') visit.settledAt = performance.now();
          visit.ask = ask;
        } else if (ask.status === 'waiting') {
          // Requests that were over before the page opened are not acted out.
          const guest = find(run.agent);
          const host = find(ask.to);
          if (!guest || !host) continue;
          const added = { ask, guest, host, request: excerpt(ask.request), stage: 'planned', time: 0 };
          known.set(ask.id, added);
          queues.get(guest).push(added);
        }
      }
    },

    update(dt) {
      for (const [guest, queue] of queues) {
        const { character } = guest;
        if (queue[0] && queue[0].stage !== 'planned') advance(queue[0], dt);
        while (queue[0]?.stage === 'planned' && performance.now() - queue[0].settledAt > OLD_NEWS) queue.shift();
        if (character.travelling || (queue[0] && queue[0].stage !== 'planned')) continue;

        if (queue[0]) {
          if (!isNeeded(guest)) depart(queue[0]);
        } else if (places.get(guest) !== guest) {
          walk(guest, guest, WORK_SPOT, WORK_SPOT.facing);
          guest.returning = true;
        } else if (guest.returning) {
          guest.returning = false;
          character.settle();
          onArrive(guest);
        }
      }
    },

    /** Whether an agent has to stay at its station for a visitor. */
    isHosting: (resident) => visitsTo(resident).length > 0,

    /** Whose yard an agent is standing in, or null while it walks. */
    yardOf: (resident) => (resident.character.travelling ? null : places.get(resident)),

    /** Agents standing together, as [host, visitor]. */
    pairs: () =>
      residents
        .filter((r) => places.get(r) !== r && !r.character.travelling && isHome(places.get(r)))
        .map((r) => [places.get(r), r]),
  };
}
