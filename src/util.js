import DOMPurify from 'dompurify';
import { marked } from 'marked';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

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

// One material for everything that fuse() has joined; the colours are in the shape.
const painted = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });

/**
 * Joins everything in `group` that has a plain colour into one mesh, which the
 * graphics chip draws in one go. Parts listed in `moving` are left as they are.
 */
export function fuse(group, moving = []) {
  group.updateWorldMatrix(true, true);
  const toGroup = group.matrixWorld.clone().invert();
  const plain = new Set(materials.values());
  const meshes = [];
  const collect = (node) => {
    for (const child of node.children) {
      if (moving.includes(child)) continue;
      if (child.isMesh && plain.has(child.material)) meshes.push(child);
      collect(child);
    }
  };
  collect(group);

  const geometries = meshes.map(({ geometry, material, matrixWorld }) => {
    const copy = geometry.clone().applyMatrix4(toGroup.clone().multiply(matrixWorld));
    copy.deleteAttribute('uv');
    const { count } = copy.attributes.position;
    if (!copy.index) copy.setIndex(Array.from({ length: count }, (_, i) => i));
    const { r, g, b } = material.color;
    copy.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [r, g, b]).flat(), 3));
    return copy;
  });
  for (const mesh of meshes) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
  return add(group, mergeGeometries(geometries), painted);
}

export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const ball = (r) => new THREE.SphereGeometry(r, 24, 16);
export const tube = (top, bottom, h, sides = 24) => new THREE.CylinderGeometry(top, bottom, h, sides);

/** An agent's answer as page content, with anything that could act or load from elsewhere taken out. */
export function markdown(text) {
  const content = DOMPurify.sanitize(marked.parse(text, { breaks: true }), {
    FORBID_TAGS: ['img', 'picture', 'video', 'audio', 'svg', 'style', 'form', 'input', 'button'],
    FORBID_ATTR: ['style', 'class', 'id'],
    RETURN_DOM_FRAGMENT: true,
  });
  for (const link of content.querySelectorAll('a')) Object.assign(link, { target: '_blank', rel: 'noreferrer' });
  return content;
}
