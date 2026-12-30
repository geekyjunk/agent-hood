import * as THREE from 'three';
import { add, ball, box, fuse, tube } from './util.js';

const PLASTER = '#f4efe4';
const TIMBER = '#8a5a3b';
const STONE = '#c9ccc6';
const DARK = '#3b3a40';

/** Where every agent stands to work: beside its station, facing it. */
export const WORK_SPOT = { x: 1.35, z: 4.1, facing: Math.PI / 2 };
const STATION = { x: 2.75, z: 4.1 };

function gableRoof(width, depth, height, color) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(0, height);
  shape.lineTo(width / 2, 0);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geometry.translate(0, 0, -depth / 2);
  return [geometry, color];
}

function station(group) {
  const s = new THREE.Group();
  s.position.set(STATION.x, 0, STATION.z);
  group.add(s);
  return s;
}

const builders = {
  workshop(g, color) {
    add(g, box(4.4, 2.3, 3), PLASTER, 0, 1.15, 0);
    add(g, ...gableRoof(5.1, 3.6, 1.5, color), 0, 2.3, 0);
    add(g, box(1.7, 1.7, 0.1), DARK, -0.6, 0.85, 1.5);
    add(g, box(2, 0.18, 0.3), TIMBER, -0.6, 1.79, 1.55);
    add(g, box(0.8, 0.7, 0.1), '#a9d5dc', 1.35, 1.35, 1.5);
    add(g, box(0.6, 1.9, 0.6), STONE, 1.4, 3.2, -0.6);
    add(g, box(0.8, 0.8, 0.8), TIMBER, -2.75, 0.4, 1.3).rotation.y = 0.3;
    add(g, box(0.6, 0.6, 0.6), '#a8734c', -2.7, 1.1, 1.3).rotation.y = -0.2;

    const s = station(g);
    add(s, tube(0.42, 0.5, 0.65, 12), TIMBER, 0, 0.32, 0);
    add(s, box(0.45, 0.3, 0.6), DARK, 0, 0.8, 0);
    add(s, box(0.5, 0.18, 1.15), DARK, 0, 1.02, 0);
    return { smoke: new THREE.Vector3(1.4, 4.3, -0.6) };
  },

  lookout(g, color) {
    add(g, tube(1.25, 1.65, 4.2), PLASTER, 0, 2.1, 0);
    add(g, tube(1.36, 1.41, 0.4), color, 0, 2.7, 0);
    add(g, box(0.95, 1.6, 0.2), TIMBER, 0, 0.8, 1.55);
    add(g, ball(0.32), '#a9d5dc', 0, 3.4, 1.12).scale.z = 0.4;
    add(g, tube(1.95, 1.7, 0.25), TIMBER, 0, 4.3, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      add(g, tube(0.07, 0.07, 1.3, 8), TIMBER, Math.sin(a) * 1.6, 5, Math.cos(a) * 1.6);
    }
    add(g, new THREE.ConeGeometry(2.25, 1.6, 24), color, 0, 6.4, 0);
    const scope = add(g, tube(0.16, 0.24, 1.5, 14), DARK, 0, 5.05, 0.9);
    scope.rotation.x = Math.PI / 2 - 0.25;

    // A board of pinned pages to read through.
    const s = station(g);
    s.rotation.y = -Math.PI / 2;
    for (const x of [-0.65, 0.65]) add(s, tube(0.07, 0.07, 2.1, 8), TIMBER, x, 1.05, 0);
    add(s, box(1.6, 1.15, 0.1), '#a8734c', 0, 1.5, 0);
    for (const [x, y, h] of [[-0.45, 1.55, 0.7], [0.08, 1.6, 0.55], [0.52, 1.45, 0.65]]) {
      add(s, box(0.4, h, 0.03), '#ffffff', x, y, 0.07);
      add(s, box(0.26, 0.06, 0.02), '#5aa36a', x, y + 0.12, 0.09);
      add(s, box(0.26, 0.06, 0.02), '#d2604f', x, y - 0.04, 0.09);
    }
    return {};
  },

  court(g, color) {
    add(g, box(5.2, 0.25, 4), STONE, 0, 0.12, 0.2);
    add(g, box(4.8, 0.25, 3.6), STONE, 0, 0.37, 0.1);
    add(g, box(4, 2.4, 2.2), PLASTER, 0, 1.7, -0.4);
    add(g, box(0.95, 1.7, 0.1), color, 0, 1.35, 0.72);
    for (const x of [-1.9, -0.95, 0.95, 1.9]) {
      add(g, tube(0.2, 0.24, 2.2, 16), '#ffffff', x, 1.6, 1.35);
      add(g, box(0.55, 0.16, 0.55), STONE, x, 2.75, 1.35);
    }
    add(g, box(4.8, 0.3, 3.4), PLASTER, 0, 2.98, 0.1);
    add(g, ...gableRoof(4.9, 3.4, 1.25, color), 0, 3.13, 0.1);
    add(g, tube(0.42, 0.42, 0.08), PLASTER, 0, 3.6, 1.82).rotation.x = Math.PI / 2;

    const s = station(g);
    add(s, box(0.7, 0.95, 0.9), TIMBER, 0, 0.47, 0);
    add(s, box(0.9, 0.12, 1.15), '#a8734c', 0, 1, 0);
    add(s, tube(0.2, 0.22, 0.1, 16), DARK, -0.1, 1.1, 0);
    return {};
  },

  cottage(g, color) {
    add(g, box(3.6, 2, 3), PLASTER, 0, 1, 0);
    add(g, ...gableRoof(4.4, 3.6, 1.9, color), 0, 2, 0);
    add(g, box(0.9, 1.5, 0.1), TIMBER, 0, 0.75, 1.5);
    for (const x of [-1.15, 1.15]) add(g, box(0.65, 0.65, 0.1), '#a9d5dc', x, 1.2, 1.5);
    add(g, box(0.5, 1.4, 0.5), STONE, -1.1, 3.3, -0.5);

    const s = station(g);
    add(s, box(0.9, 0.5, 1.8), TIMBER, 0, 0.25, 0);
    for (let i = 0; i < 5; i++) {
      add(s, ball(0.22), '#5f9a48', (i % 2) * 0.3 - 0.15, 0.62, i * 0.36 - 0.72);
      add(s, ball(0.1), color, (i % 2) * 0.3 - 0.15, 0.85, i * 0.36 - 0.72);
    }
    return { smoke: new THREE.Vector3(-1.1, 4.1, -0.5) };
  },
};

export const HOMES = Object.keys(builders);

export function createHome(kind, color) {
  const group = new THREE.Group();
  const { smoke } = (builders[kind] ?? builders.cottage)(group, color);
  fuse(group);
  const puffs = [];
  if (smoke) {
    for (let i = 0; i < 4; i++) {
      const material = new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, depthWrite: false });
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), material);
      group.add(puff);
      puffs.push(puff);
    }
  }

  return {
    group,
    update(time) {
      puffs.forEach((puff, i) => {
        const t = (time * 0.16 + i / puffs.length) % 1;
        puff.position.set(smoke.x + t * 0.9, smoke.y + t * 2.6, smoke.z);
        puff.scale.setScalar(0.5 + t * 1.3);
        puff.material.opacity = Math.min(1, t * 6) * (1 - t) * 0.75;
      });
    },
  };
}
