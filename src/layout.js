const RING = 9.5;

/**
 * Gives every agent a plot on concentric rings around the campfire.
 * A plot's local +z axis points at the campfire.
 *
 * Each ring's slots sit in the gaps of the ring inside it, so an inner home
 * never blocks the camera when it flies in to look at an outer agent.
 */
export function layoutColony(count) {
  const plots = [];
  let ring = 0;
  while (plots.length < count) {
    ring++;
    const slots = ring <= 2 ? 6 : 12;
    const offset = ring === 2 || (ring > 2 && ring % 2 === 1) ? 0.5 : 0;
    const onRing = Math.min(count - plots.length, slots);
    for (let i = 0; i < onRing; i++) {
      // The first ring spreads out evenly; later ones must keep to their slots.
      const slot = ring === 1 ? (i / onRing) * slots : Math.floor((i / onRing) * slots);
      const angle = ((slot + offset) / slots) * Math.PI * 2 + Math.PI;
      const x = Math.sin(angle) * RING * ring;
      const z = Math.cos(angle) * RING * ring;
      plots.push({ x, z, rotation: Math.atan2(-x, -z) });
    }
  }
  return { plots, radius: (RING * Math.max(1, ring) + 4) / 0.72 };
}
