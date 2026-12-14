import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { spawnInFlight } from './spawn';
import { emptyWorld } from './state';
import { stepPhysics } from './step';

/**
 * 2026-12-13 (the user: "tune re-entry so that you need a heat shield more for Vesper"): Vesper's thick air has a heat factor
 * (`atmosphere.heatFactor` 150). An ordinary entry without a shield burns (`scriptedLandings.test.ts`); here, a shielded capsule
 * comes down safely from a slow decay out of low orbit, and even a bare one survives only such a shallow, patient decay.
 */
const sim = testSim();
const vesper = sim.bodies.bodies['vesper']!;
const bare = blueprintFromStack('A', [{ id: 'chute', partId: 'parachute' }, { id: 'capsule', partId: 'capsule' }]);
const shielded = blueprintFromStack('S', [{ id: 'chute', partId: 'parachute' }, { id: 'capsule', partId: 'capsule' }, { id: 'shield', partId: 'heat-shield' }]);

/** Enters 1 km below the top of the air from an orbit 20 km above it with its low point at 56 km, shield (or base) first. */
function lostComingDown(design: typeof bare): boolean {
  const top = vesper.atmosphere!.topAltitudeM;
  const r0 = vesper.radiusM + top - 1000;
  const apoR = vesper.radiusM + top + 20_000;
  const periR = vesper.radiusM + top * 0.4;
  const a = (apoR + periR) / 2;
  const e = (apoR - periR) / (apoR + periR);
  const v0 = Math.sqrt(vesper.mu * (2 / r0 - 1 / a));
  const vt = Math.sqrt(vesper.mu * a * (1 - e * e)) / r0;
  const dir = Math.sign(vesper.rotationRateRadS) || 1;
  const state = { r: { x: 0, y: r0 }, v: { x: -dir * vt, y: -Math.sqrt(v0 * v0 - vt * vt) } };
  const hold = Math.atan2(state.v.y, state.v.x) + Math.PI;
  let world = spawnInFlight(emptyWorld(), design, 'vesper', state, hold, sim).world;
  world = { ...world, vessels: world.vessels.map((v) => ({ ...v, sasMode: 'hold' as const, sasHoldAngleRad: hold, velocityReference: 'surface' as const })) };
  for (let i = 0; i < 60 * 1500; i += 1) {
    const step = stepPhysics(world, sim);
    world = step.world;
    if (step.events.some((event) => event.type === 'destroyed' && event.cause === 'heat')) return true;
    const vessel = world.vessels[0];
    if (!vessel || vessel.motion.kind !== 'physics') break;
    if (Math.hypot(vessel.motion.r.x, vessel.motion.r.y) - vesper.radiusM < 3000) break;
  }
  return false;
}

describe('Vesper re-entry heat', () => {
  it('a bare capsule survives only a shallow decay from low orbit', () => {
    expect(lostComingDown(bare)).toBe(false);
  });
  it('brings a shielded capsule down safely', () => {
    expect(lostComingDown(shielded)).toBe(false);
  });
});
