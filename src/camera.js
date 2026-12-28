import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { calm } from './util.js';

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Orbit camera that can also fly to an agent and back. */
export function createCameraRig(canvas, radius) {
  const camera = new THREE.PerspectiveCamera(36, 1, 0.5, radius * 32);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;
  controls.minDistance = 5;
  controls.maxPolarAngle = 1.48;

  let flight = null;
  let returnTo = null;
  // How far the panel pushes the centre of the view, in pixels.
  const shift = new THREE.Vector2();
  const shiftGoal = new THREE.Vector2();

  const overview = () => {
    const distance = radius * 2.35 * Math.max(1, 1.35 / camera.aspect);
    return {
      position: new THREE.Vector3(0.06, 0.56, 0.95).normalize().multiplyScalar(distance),
      target: new THREE.Vector3(0, 0, 0),
    };
  };

  function flyTo(view) {
    if (calm) {
      camera.position.copy(view.position);
      controls.target.copy(view.target);
      shift.copy(shiftGoal);
      return;
    }
    flight = { t: 0, from: { position: camera.position.clone(), target: controls.target.clone() }, to: view };
  }

  controls.addEventListener('start', () => (flight = null));

  function resize(width, height) {
    camera.aspect = width / height;
    controls.maxDistance = radius * 3.4 * Math.max(1, 1.35 / camera.aspect);
    applyShift(width, height);
  }

  function applyShift(width = canvas.clientWidth, height = canvas.clientHeight) {
    camera.setViewOffset(width, height, shift.x, shift.y, width, height);
  }

  return {
    camera,

    start(width, height) {
      resize(width, height);
      const view = overview();
      camera.position.copy(view.position);
      controls.target.copy(view.target);
      controls.update();
    },

    resize,

    /** `position` is the agent's feet; `front` points from its home to the campfire. */
    focus(position, front, height) {
      returnTo ??= { position: camera.position.clone(), target: controls.target.clone() };
      const target = position.clone().setY(height * 0.5);
      const side = new THREE.Vector3(front.z, 0, -front.x);
      const view = target.clone().addScaledVector(front, 9.5).addScaledVector(side, -2.6);
      view.y += 2.3;
      flyTo({ position: view, target });
    },

    release() {
      if (returnTo) flyTo(returnTo);
      returnTo = null;
    },

    setInset(right, bottom) {
      shiftGoal.set(right / 2, bottom / 2);
    },

    update(dt) {
      if (flight) {
        flight.t = Math.min(1, flight.t + dt / 1.2);
        const k = ease(flight.t);
        camera.position.lerpVectors(flight.from.position, flight.to.position, k);
        controls.target.lerpVectors(flight.from.target, flight.to.target, k);
        if (flight.t === 1) flight = null;
      }
      const reach = Math.hypot(controls.target.x, controls.target.z);
      if (reach > radius) {
        // Move the camera with the target so panning stops at the shore.
        const pull = radius / reach - 1;
        camera.position.x += controls.target.x * pull;
        camera.position.z += controls.target.z * pull;
        controls.target.x *= 1 + pull;
        controls.target.z *= 1 + pull;
      }
      controls.update();
      if (!shift.equals(shiftGoal)) {
        shift.lerp(shiftGoal, calm ? 1 : Math.min(1, dt * 5));
        if (shift.distanceTo(shiftGoal) < 0.3) shift.copy(shiftGoal);
        applyShift();
      }
    },
  };
}
