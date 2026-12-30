import * as THREE from 'three';
import { HOMES, WORK_SPOT } from './homes.js';
import { add, ball, box, calm, fuse, tube } from './util.js';

const INK = '#22262e';
const SKIN = '#fbe3cb';
const WOOD = '#8a5a3b';
export const COLORS = {
  Amber: '#f2a01f',
  Blue: '#3563c9',
  Crimson: '#b5304b',
  Teal: '#2c8f7b',
  Purple: '#8450a8',
  Orange: '#e2683c',
  Olive: '#5c7f2f',
  Pink: '#d15a94',
};
const colorList = Object.values(COLORS);

const capsule = (r, length) => new THREE.CapsuleGeometry(r, length, 8, 24);

const shapes = {
  stout: { head: 1.74, shoulder: 1.15, reach: 0.66, build: (g, c) => add(g, capsule(0.62, 0.3), c, 0, 0.86, 0) },
  tall: { head: 2.12, shoulder: 1.5, reach: 0.46, build: (g, c) => add(g, capsule(0.42, 0.9), c, 0, 1.05, 0) },
  robe: {
    head: 1.85,
    shoulder: 1.3,
    reach: 0.46,
    build(g, c) {
      add(g, tube(0.34, 0.8, 1.35), c, 0, 0.83, 0);
      add(g, tube(0.82, 0.82, 0.12), '#ffffff', 0, 0.2, 0);
      add(g, box(0.3, 0.42, 0.12), '#ffffff', 0, 1.3, 0.42).rotation.x = -0.3;
    },
  },
};

// Hats sit on a head of radius 0.46 centred on the origin.
const hats = {
  hardhat(g) {
    const dome = new THREE.SphereGeometry(0.52, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    add(g, dome, '#ffd23e', 0, 0.2, -0.03);
    add(g, tube(0.57, 0.57, 0.07), '#ffd23e', 0, 0.21, 0.04);
    add(g, box(0.14, 0.12, 0.6), '#ffffff', 0, 0.68, -0.03);
  },
  beret(g) {
    const top = add(g, ball(0.55), INK, 0.08, 0.36, -0.04);
    top.scale.y = 0.36;
    top.rotation.z = -0.22;
    add(g, tube(0.04, 0.04, 0.16, 8), INK, 0.12, 0.6, -0.04);
  },
  wig(g) {
    for (let row = 0; row < 4; row++) {
      for (const side of [-1, 1]) add(g, ball(0.17), '#f1efe9', side * 0.45, 0.2 - row * 0.21, -0.05);
    }
    for (let i = 0; i < 5; i++) {
      const a = (i / 4 - 0.5) * 2.2;
      add(g, ball(0.2), '#f1efe9', Math.sin(a) * 0.4, 0.2 + Math.cos(a) * 0.24, 0.02);
    }
    add(g, ball(0.44), '#f1efe9', 0, 0.08, -0.12);
  },
  antenna(g) {
    add(g, tube(0.03, 0.03, 0.45, 8), INK, 0, 0.6, 0);
    add(g, ball(0.12), '#ffd23e', 0, 0.86, 0);
  },
};

// Props point along the hand's +z: forward with the arm down, up with it raised.
const props = {
  hammer(g) {
    add(g, tube(0.05, 0.05, 0.85, 8), WOOD, 0, 0, 0.3).rotation.x = Math.PI / 2;
    add(g, box(0.24, 0.52, 0.24), '#6d7580', 0, 0, 0.72);
  },
  magnifier(g) {
    add(g, tube(0.05, 0.05, 0.45, 8), INK, 0, 0, 0.15).rotation.x = Math.PI / 2;
    add(g, new THREE.TorusGeometry(0.27, 0.05, 10, 28), '#e0b64a', 0, 0, 0.62).rotation.x = Math.PI / 2;
    const glass = new THREE.MeshStandardMaterial({ color: '#d9f3f7', transparent: true, opacity: 0.45, roughness: 0.1 });
    add(g, tube(0.26, 0.26, 0.02), glass, 0, 0, 0.62).castShadow = false;
  },
  gavel(g) {
    add(g, tube(0.045, 0.045, 0.7, 8), WOOD, 0, 0, 0.25).rotation.x = Math.PI / 2;
    add(g, tube(0.16, 0.16, 0.46, 16), '#6e4028', 0, 0, 0.62);
  },
  book(g, color) {
    add(g, box(0.5, 0.14, 0.62), color, 0, 0, 0.2);
    add(g, box(0.46, 0.09, 0.64), '#ffffff', 0.04, 0, 0.21);
  },
};

// Raised-arm angle for each prop while working, given seconds.
const workMotion = {
  hammer: (t) => -1.15 - Math.pow(Math.abs(Math.sin(t * 3.4)), 0.7) * 1.25,
  magnifier: (t) => -1.55 + Math.sin(t * 1.3) * 0.16,
  gavel: (t) => -1.2 - Math.max(0, Math.sin(t * 6)) * (t % 3 < 1.6 ? 0.8 : 0),
  book: (t) => -1.1 + Math.sin(t * 1.1) * 0.06,
};

const choose = (table, key, index) => {
  const keys = Object.keys(table);
  return key in table ? key : keys[index % keys.length];
};

/** Fills in any looks the data file leaves out. */
export function resolveLook(agent, index) {
  return {
    color: agent.color ?? colorList[index % colorList.length],
    shape: choose(shapes, agent.shape, index),
    hat: choose(hats, agent.hat, index),
    prop: choose(props, agent.prop, index),
    home: HOMES.includes(agent.home) ? agent.home : HOMES[index % HOMES.length],
  };
}

const turnTowards = (from, to, amount) => {
  const diff = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + diff * Math.min(1, amount);
};

export function createCharacter(look, random) {
  const shape = shapes[look.shape];
  const root = new THREE.Group();
  root.scale.setScalar(1.2);
  const body = new THREE.Group();
  root.add(body);

  shape.build(body, look.color);

  const head = new THREE.Group();
  head.position.y = shape.head;
  body.add(head);
  add(head, ball(0.46), SKIN);
  const eyes = new THREE.Group();
  eyes.position.set(0, 0.02, 0.43);
  head.add(eyes);
  for (const x of [-0.17, 0.17]) add(eyes, ball(0.065), INK, x);
  for (const x of [-0.29, 0.29]) add(head, ball(0.08), '#f2a98f', x, -0.11, 0.36).scale.z = 0.4;
  hats[look.hat](head);

  const feet = [-0.24, 0.24].map((x) => {
    const foot = add(root, ball(0.2), INK, x, 0.13, 0.06);
    foot.scale.set(0.85, 0.65, 1.3);
    return foot;
  });

  const [leftArm, rightArm] = [1, -1].map((side) => {
    const arm = new THREE.Group();
    arm.position.set(side * shape.reach, shape.shoulder, 0.05);
    arm.rotation.z = side * 0.22;
    add(arm, capsule(0.13, 0.42), look.color, 0, -0.25, 0);
    add(arm, ball(0.15), SKIN, 0, -0.58, 0);
    body.add(arm);
    return arm;
  });
  const hand = new THREE.Group();
  hand.position.y = -0.58;
  rightArm.add(hand);
  props[look.prop](hand, look.color);

  // Only what moves on its own stays a separate part.
  fuse(eyes);
  fuse(head, [eyes]);
  fuse(leftArm);
  fuse(rightArm);
  fuse(body, [head, leftArm, rightArm]);

  // Generous invisible target so agents are easy to click from far away.
  const target = new THREE.Mesh(capsule(1, 1.6), new THREE.MeshBasicMaterial({ visible: false }));
  target.position.y = 1.4;
  root.add(target);

  root.position.set(-0.6 + random(), 0, 4.2);

  let busy = false;
  let waiting = false;
  let state = 'idle';
  let timer = calm ? Infinity : 0.5 + random() * 2;
  let destination = null;
  let route = []; // what is left of a walk to or from a neighbour
  let pace = 0;
  let talkFacing = null; // which way it faces while it talks
  let facing = 0;
  let stride = 0;
  let workTime = 0;
  let hop = 0;
  let greeted = 0;
  let nextBlink = 1 + random() * 3;

  function nextMove() {
    if (state === 'walk' && destination === WORK_SPOT) {
      state = 'work';
      facing = WORK_SPOT.facing;
      timer = busy ? Infinity : 5 + random() * 4;
      workTime = 0;
    } else if (state === 'walk') {
      state = 'idle';
      timer = 1.2 + random() * 2.5;
    } else {
      const toWork = state === 'idle' && random() < 0.6;
      destination = toWork ? WORK_SPOT : { x: -2.4 + random() * 3.2, z: 3.4 + random() * 2.2 };
      state = 'walk';
    }
  }

  /** Moves towards a point in the plot, and says whether it got there. */
  function stepTo(point, step) {
    const dx = point.x - root.position.x;
    const dz = point.z - root.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= step) return true;
    facing = Math.atan2(dx, dz);
    root.position.x += (dx / distance) * step;
    root.position.z += (dz / distance) * step;
    return false;
  }

  return {
    root,
    height: (shape.head + 0.95) * 1.2,

    get travelling() {
      return state === 'travel';
    },
    get talking() {
      return talkFacing !== null;
    },

    /** Walks through `points`, then stands there facing `finalFacing` until told otherwise. */
    travel(points, finalFacing, speed) {
      route = points.map((point) => ({ ...point }));
      route.at(-1).facing = finalFacing;
      pace = speed;
      state = 'travel';
    },

    /** Back at its station after a visit, it picks up its own life again. */
    settle() {
      state = 'walk';
      destination = WORK_SPOT;
    },

    /** Talks while facing `angle`; null ends it. */
    talk(angle) {
      talkFacing = angle;
    },

    greet() {
      hop = calm ? 0 : 1;
      greeted = 0;
    },

    /** A waiting agent stops, turns to the camera and waves until it gets an answer. */
    setWaiting(value) {
      if (value && !waiting) greeted = 0;
      waiting = value;
    },

    /** A busy agent goes to its station and works there until told otherwise. */
    setBusy(value) {
      if (value === busy) return;
      busy = value;
      if (state === 'travel' || state === 'visit') return;
      if (!busy) {
        state = 'idle';
        timer = calm ? Infinity : 1;
      } else if (calm) {
        root.position.set(WORK_SPOT.x, 0, WORK_SPOT.z);
        facing = WORK_SPOT.facing;
      } else {
        state = 'walk';
        destination = WORK_SPOT;
      }
    },

    /** `faceAngle` is the local direction of the camera, or null when it has no reason to look. */
    update(dt, time, faceAngle) {
      const away = state === 'travel' || state === 'visit';
      const talking = talkFacing !== null && !waiting;
      const selected = faceAngle !== null && (waiting || (!busy && !away && !talking));
      let walking = false;

      if (selected) {
        greeted += dt;
        root.rotation.y = turnTowards(root.rotation.y, faceAngle, calm ? 1 : dt * 7);
      } else if (talking && state !== 'travel' && state !== 'walk') {
        root.rotation.y = turnTowards(root.rotation.y, talkFacing, calm ? 1 : dt * 6);
      } else {
        if (state === 'travel') {
          walking = true;
          if (stepTo(route[0], pace * dt)) {
            const { facing: finalFacing } = route.shift();
            if (!route.length) {
              state = 'visit';
              facing = finalFacing;
            }
          }
        } else if (state === 'walk') {
          walking = !stepTo(destination, 1.25 * dt);
          if (!walking) nextMove();
        } else if (state === 'visit') {
          // Stays put until the visit is over.
        } else if ((timer -= dt) <= 0) nextMove();
        root.rotation.y = turnTowards(root.rotation.y, facing, calm ? 1 : dt * 6);
      }

      if (calm) return;

      stride += walking ? dt * (state === 'travel' ? 14 : 9) : 0;
      const swing = walking ? Math.sin(stride) : 0;
      feet.forEach((foot, i) => {
        const phase = i ? swing : -swing;
        foot.position.z = 0.06 + phase * 0.26;
        foot.position.y = 0.13 + Math.max(0, walking ? Math.cos(stride) * (i ? 1 : -1) : 0) * 0.14;
      });

      hop = Math.max(0, hop - dt * 1.9);
      root.position.y = Math.sin(hop * Math.PI) * 0.65;
      body.position.y = walking ? Math.abs(Math.cos(stride)) * 0.07 : 0;
      body.scale.y = 1 + Math.sin(time * 2.2 + stride) * 0.012;
      body.rotation.z = swing * 0.05;

      const working = state === 'work' && !selected && !talking;
      if (working) workTime += dt;
      const ease = Math.min(1, dt * 14);
      const gesture = talking ? Math.sin(time * 5) * 0.3 - 0.4 : 0;
      const rightAngle = working ? workMotion[look.prop](workTime) : gesture - 0.25 - swing * 0.35;
      rightArm.rotation.x += (rightAngle - rightArm.rotation.x) * ease;

      // Wave on being selected, then relax.
      const waving = selected && (waiting ? greeted % 3.5 < 2.2 : greeted < 2.2);
      const leftZ = waving ? 2.5 + Math.sin(greeted * 11) * 0.3 : 0.22;
      leftArm.rotation.z += (leftZ - leftArm.rotation.z) * ease;
      leftArm.rotation.x += (swing * 0.6 - leftArm.rotation.x) * ease;

      head.rotation.y = state === 'idle' && !selected && !talking ? Math.sin(time * 0.9 + stride) * 0.45 : 0;
      head.rotation.x = working ? 0.18 : talking ? Math.sin(time * 6.5) * 0.1 : 0;

      nextBlink -= dt;
      if (nextBlink < 0) nextBlink = 2 + random() * 3.5;
      eyes.scale.y = nextBlink < 0.13 ? 0.12 : 1;
    },
  };
}
