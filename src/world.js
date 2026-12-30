import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { add, ball, box, fuse, mat, seeded, tube } from './util.js';

const HORIZON = '#d8eef0';
const SEA_LEVEL = -0.75;

// The coastline wobble, shared by the island mesh and the sea shader (foam).
const coast = (a) => 1 + 0.05 * Math.sin(3 * a + 1) + 0.035 * Math.sin(5 * a + 2.3) + 0.02 * Math.sin(9 * a + 0.7);
const COAST_GLSL = `
  float coast(float a) {
    return 1.0 + 0.05 * sin(3.0 * a + 1.0) + 0.035 * sin(5.0 * a + 2.3) + 0.02 * sin(9.0 * a + 0.7);
  }`;

function createIsland(radius) {
  const rings = 60;
  const segments = 160;
  const positions = [];
  const colors = [];
  const indices = [];
  const grass = new THREE.Color('#94bf63');
  const lush = new THREE.Color('#7fae55');
  const sand = new THREE.Color('#f0d9a4');
  const color = new THREE.Color();

  for (let r = 0; r <= rings; r++) {
    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const d = (r / rings) * 1.15;
      const reach = d * radius * coast(a);
      const x = Math.cos(a) * reach;
      const z = Math.sin(a) * reach;
      const drop = THREE.MathUtils.smoothstep(d, 0.82, 1.15);
      positions.push(x, -drop * 2.6, z);
      const patch = 0.5 + 0.5 * Math.sin(x * 0.45 + 1.3) * Math.cos(z * 0.38);
      color.copy(grass).lerp(lush, patch).lerp(sand, THREE.MathUtils.smoothstep(d, 0.86, 0.9));
      colors.push(color.r, color.g, color.b);
    }
  }
  const row = segments + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segments; s++) {
      const i = r * row + s;
      indices.push(i, i + 1, i + row, i + 1, i + row + 1, i + row);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  mesh.receiveShadow = true;
  return mesh;
}

function createSea(radius) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      radius: { value: radius },
      horizon: { value: new THREE.Color(HORIZON) },
      shallow: { value: new THREE.Color('#7fd0cb') },
      deep: { value: new THREE.Color('#46a3b5') },
    },
    vertexShader: `
      varying vec2 p;
      void main() {
        p = position.xy * vec2(1.0, -1.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform float time, radius;
      uniform vec3 horizon, shallow, deep;
      ${COAST_GLSL}
      void main() {
        float d = length(p) / (radius * coast(atan(p.y, p.x)));
        vec3 color = mix(shallow, deep, smoothstep(0.95, 1.6, d));

        float ripple = sin(p.x * 0.55 + time * 0.5 + sin(p.y * 0.32) * 2.0)
                     * sin(p.y * 0.8 - time * 0.35 + sin(p.x * 0.21) * 2.0);
        color += 0.05 * smoothstep(0.72, 0.9, ripple);

        // Foam rolls in towards the beach and fades out to sea.
        float wobble = 0.012 * sin(p.x * 1.3 + time) * sin(p.y * 1.1);
        float wave = fract((d + wobble) * 11.0 + time * 0.12);
        float foam = smoothstep(0.86, 0.93, wave) * (1.0 - smoothstep(0.98, 1.2, d));
        color = mix(color, vec3(1.0), foam * 0.75);

        color = mix(color, horizon, smoothstep(radius * 2.0, radius * 11.0, length(p)));
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sea = new THREE.Mesh(new THREE.CircleGeometry(radius * 14, 96), material);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = SEA_LEVEL;
  return sea;
}

function createSky(radius) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      horizon: { value: new THREE.Color(HORIZON) },
      zenith: { value: new THREE.Color('#6db4d6') },
    },
    vertexShader: `
      varying vec3 dir;
      void main() {
        dir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 dir;
      uniform vec3 horizon, zenith;
      void main() {
        gl_FragColor = vec4(mix(horizon, zenith, smoothstep(0.02, 0.6, normalize(dir).y)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(radius * 15, 32, 16), material);
}

function createCampfire() {
  const group = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    add(group, ball(0.24), '#b9bdb8', Math.sin(a) * 0.95, 0.1, Math.cos(a) * 0.95).scale.y = 0.75;
  }
  for (let i = 0; i < 3; i++) {
    const log = add(group, tube(0.11, 0.11, 1.3, 10), '#8a5a3b', 0, 0.2, 0);
    log.rotation.set(Math.PI / 2, 0, (i / 3) * Math.PI);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const seat = add(group, tube(0.3, 0.3, 1.9, 14), '#a8734c', Math.sin(a) * 2.5, 0.28, Math.cos(a) * 2.5);
    seat.rotation.set(0, a, Math.PI / 2);
  }
  fuse(group);
  const flames = [['#f4682c', 0.42, 1.1], ['#ffc53d', 0.26, 0.75]].map(([color, r, h]) => {
    const geometry = new THREE.ConeGeometry(r, h, 12);
    geometry.translate(0, h / 2, 0);
    const flame = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color }));
    flame.position.set(0, 0.2, color === '#ffc53d' ? 0.12 : 0);
    group.add(flame);
    return flame;
  });
  return { group, flames };
}

const treeKinds = {
  pine(tree) {
    add(tree, tube(0.14, 0.2, 0.9, 8), '#8a5a3b', 0, 0.45, 0);
    for (let i = 0; i < 3; i++) {
      add(tree, new THREE.ConeGeometry(1.05 - i * 0.25, 1.35, 14), '#43835a', 0, 1.35 + i * 0.75, 0);
    }
  },
  light: (tree) => leafyTree(tree, '#6ba04b'),
  dark: (tree) => leafyTree(tree, '#5a9450'),
};

function leafyTree(tree, leaf) {
  add(tree, tube(0.15, 0.22, 1.4, 8), '#8a5a3b', 0, 0.7, 0);
  add(tree, ball(0.95), leaf, 0, 2.1, 0);
  add(tree, ball(0.65), leaf, 0.6, 1.75, 0.25);
  add(tree, ball(0.6), leaf, -0.55, 1.8, -0.2);
}

const pickTree = (random) => ({
  kind: random() < 0.45 ? 'pine' : random() < 0.5 ? 'light' : 'dark',
  size: 0.8 + random() * 0.55,
  turn: random() * Math.PI * 2,
});

/** Draws all trees of a kind together, and lets each sway on its own. */
function createTrees(trees) {
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const kinds = Object.entries(treeKinds).map(([kind, build]) => {
    const model = new THREE.Group();
    build(model);
    const { geometry, material } = fuse(model);
    const members = trees.flatMap((tree, i) => (tree.kind === kind ? [{ ...tree, phase: i * 1.7 }] : []));
    const mesh = new THREE.InstancedMesh(geometry, material, members.length);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false; // they stand all over the island
    group.add(mesh);
    return { mesh, members };
  });
  return {
    group,
    sway(time) {
      for (const { mesh, members } of kinds) {
        members.forEach(({ x, z, size, turn, phase }, i) => {
          dummy.position.set(x, 0, z);
          dummy.scale.setScalar(size);
          dummy.rotation.set(0, turn, Math.sin(time * 1.1 + phase) * 0.022);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}

function createBird() {
  const bird = new THREE.Group();
  const wings = [-1, 1].map((side) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.22, 0, 0, -0.22, side * 1.1, 0, -0.12], 3));
    geometry.computeVertexNormals();
    const wing = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }));
    bird.add(wing);
    return wing;
  });
  const body = add(bird, ball(0.16), '#ffffff');
  body.scale.z = 2.4;
  return { bird, wings };
}

function createBoat() {
  const boat = new THREE.Group();
  const hull = add(boat, new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), '#a8553a', 0, 0.35, 0);
  hull.scale.set(0.65, 0.6, 1.5);
  add(boat, tube(1, 1, 0.06), '#e6c48e', 0, 0.36, 0).scale.set(0.62, 1, 1.45);
  add(boat, tube(0.05, 0.05, 2.6, 8), '#8a5a3b', 0, 1.6, 0.2);
  const sail = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(1.35, 0), new THREE.Vector2(0, 2.1)]);
  const cloth = new THREE.MeshStandardMaterial({ color: '#ffffff', side: THREE.DoubleSide });
  add(boat, new THREE.ShapeGeometry(sail), cloth, 0, 0.75, 0.12).rotation.y = Math.PI / 2;
  fuse(boat);
  return boat;
}

/** Everything in the scene that is not an agent or an agent's home. */
export function createWorld(scene, { plots, radius }) {
  const random = seeded(11);

  scene.add(createSky(radius));
  const sea = createSea(radius);
  scene.add(sea, createIsland(radius));

  scene.add(new THREE.HemisphereLight('#e4f5ff', '#a9b679', 1.9));
  const sun = new THREE.DirectionalLight('#fff0d2', 2.7);
  sun.position.set(-0.55, 1, 0.6).multiplyScalar(radius * 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 1, far: radius * 5 });
  sun.shadow.normalBias = 0.05;
  scene.add(sun);

  const fire = createCampfire();
  scene.add(fire.group);

  // Stepping stones from the campfire to each plot.
  const stones = [];
  for (const { x, z } of plots) {
    const length = Math.hypot(x, z);
    for (let d = 3.7; d < length - 2.2; d += 0.95) {
      const side = (random() - 0.5) * 0.5;
      stones.push([(x * d - z * side) / length, (z * d + x * side) / length, 0.34 + random() * 0.14]);
    }
  }
  const dummy = new THREE.Object3D();
  const stoneMesh = new THREE.InstancedMesh(tube(1, 1.08, 0.12, 9), mat('#e7dcc0'), stones.length);
  stones.forEach(([x, z, size], i) => {
    dummy.position.set(x, 0.03, z);
    dummy.scale.set(size, 1, size);
    dummy.rotation.y = random() * 6;
    dummy.updateMatrix();
    stoneMesh.setMatrixAt(i, dummy.matrix);
  });
  stoneMesh.receiveShadow = true;
  scene.add(stoneMesh);

  // Keeps homes, yards, paths and the view of each agent clear of trees.
  const isOpen = (x, z, margin) => {
    if (Math.hypot(x, z) < 4.5) return false;
    return plots.every((plot) => {
      const length = Math.hypot(plot.x, plot.z);
      const ux = plot.x / length;
      const uz = plot.z / length;
      const along = THREE.MathUtils.clamp(x * ux + z * uz, 0, length);
      return Math.hypot(x - ux * along, z - uz * along) > margin;
    });
  };
  const scatter = (count, margin, place) => {
    for (let placed = 0, tries = 0; placed < count && tries < count * 20; tries++) {
      const a = random() * Math.PI * 2;
      const d = Math.sqrt(random()) * 0.8;
      const x = Math.cos(a) * d * radius * coast(a);
      const z = Math.sin(a) * d * radius * coast(a);
      if (!isOpen(x, z, margin)) continue;
      place(x, z);
      placed++;
    }
  };

  const trees = [];
  scatter(Math.round(radius * 1.7), 4.4, (x, z) => {
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 1.7)) return;
    trees.push({ x, z, ...pickTree(random) });
  });
  const forest = createTrees(trees);
  scene.add(forest.group);

  const flowers = [];
  scatter(Math.round(radius * 9), 1.2, (x, z) => {
    if (plots.every((plot) => Math.hypot(plot.x - x, plot.z - z) > 3.4)) flowers.push([x, z]);
  });
  const petals = ['#ffffff', '#ffd94f', '#f2889b'].map((c) => new THREE.Color(c));
  const flowerMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 12, 8), new THREE.MeshStandardMaterial(), flowers.length);
  dummy.rotation.set(0, 0, 0);
  flowers.forEach(([x, z], i) => {
    const size = 0.8 + random() * 0.7;
    dummy.position.set(x, 0.05, z);
    dummy.scale.set(size, size * 0.5, size);
    dummy.updateMatrix();
    flowerMesh.setMatrixAt(i, dummy.matrix);
    flowerMesh.setColorAt(i, petals[i % petals.length]);
  });
  scene.add(flowerMesh);

  // The clouds drift around the island together, as one shape.
  const puffs = [];
  for (let i = 0; i < 9; i++) {
    const cloud = new THREE.Object3D();
    const shapes = Array.from({ length: 4 }, (_, j) => {
      const puff = ball(1.6 + random() * 1.4);
      return puff.scale(1, 0.65, 1).translate((j - 1.5) * 2.2, random() * 0.8, random() * 1.5);
    });
    const angle = (i / 9) * Math.PI * 2 + random() * 0.4;
    const distance = radius * (4 + random() * 1.5);
    cloud.position.set(Math.sin(angle) * distance, 9 + random() * 12, Math.cos(angle) * distance);
    cloud.rotation.y = angle;
    cloud.updateMatrix();
    puffs.push(...shapes.map((puff) => puff.applyMatrix4(cloud.matrix)));
  }
  const clouds = new THREE.Mesh(
    mergeGeometries(puffs),
    new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#cfe6ee', emissiveIntensity: 0.35 }),
  );
  scene.add(clouds);

  const birds = Array.from({ length: 5 }, (_, i) => {
    const b = createBird();
    scene.add(b.bird);
    return { ...b, phase: i * 0.16 + random() * 0.1, reach: radius * (1.1 + i * 0.07), y: 9 + (i % 3) };
  });

  const boat = createBoat();
  scene.add(boat);

  return {
    update(time) {
      sea.material.uniforms.time.value = time;
      fire.flames.forEach((flame, i) => {
        flame.scale.y = 1 + Math.sin(time * 9 + i * 2) * 0.14 + Math.sin(time * 15.7) * 0.08;
        flame.rotation.z = Math.sin(time * 6 + i) * 0.08;
      });
      forest.sway(time);
      clouds.rotation.y = time * 0.004;
      for (const { bird, wings, phase, reach, y } of birds) {
        const a = time * 0.16 + phase;
        bird.position.set(Math.sin(a) * reach, y + Math.sin(time * 0.7 + phase * 9) * 0.6, Math.cos(a) * reach);
        bird.rotation.y = a + Math.PI / 2;
        const flap = Math.sin(time * 6 + phase * 20) * 0.45;
        wings[0].rotation.z = -flap;
        wings[1].rotation.z = flap;
      }
      const a = 0.5 + time * 0.018;
      boat.position.set(Math.sin(a) * radius * 1.42, SEA_LEVEL + Math.sin(time * 1.2) * 0.07, Math.cos(a) * radius * 1.42);
      boat.rotation.set(Math.sin(time * 0.9) * 0.04, a + Math.PI / 2, Math.sin(time * 1.1) * 0.06);
    },
  };
}
