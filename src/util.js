import * as THREE from 'three';

export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** Repeatable random numbers, so the island looks the same on every load. */
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const materials = new Map();
export function mat(color) {
  if (!materials.has(color)) {
    materials.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.85 }));
  }
  return materials.get(color);
}

/** Adds a shadow-casting mesh to `parent` and returns it. */
export function add(parent, geometry, color, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, typeof color === 'object' ? color : mat(color));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const ball = (r) => new THREE.SphereGeometry(r, 24, 16);
export const tube = (top, bottom, h, sides = 24) => new THREE.CylinderGeometry(top, bottom, h, sides);
