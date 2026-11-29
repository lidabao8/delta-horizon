import { surfaceStateAt } from '../bodies/rotation';
import { terrainHeightM } from '../bodies/terrain';
import { getBody } from '../bodies/system';
import { parseBlueprint, type Blueprint } from '../data/blueprintSchema';
import { assemble, fullPropellant } from '../vessel/assemble';
import { massProps, standingHeightM } from '../vessel/massProps';
import { spawnInFlight } from '../world/spawn';
import { activeVessel, emptyWorld, LEGS_OUT, type LegsState, type WorldState } from '../world/state';
import { testSim } from './sim';

/** Test support: a small lander and a way to drop it onto Lumen. Shared by the legs tests, the goldens and the scripted landing. */

export { LEGS_OUT };
export const LEGS_STOWED: LegsState = { deployed: false, changedAtS: null };

/** A lander: capsule, 1.25 m × 2 m tank and Engine A at 10%, with a leg on each side of the tank's foot (or none). */
export function legLander(withLegs = true): Blueprint {
  const legs = withLegs
    ? [
        { id: 'leg-l', partId: 'landing-leg', mirror: 'leg-r', attachedTo: { instanceId: 'tank', node: 'left', alongM: 2 } },
        { id: 'leg-r', partId: 'landing-leg', mirror: 'leg-l', attachedTo: { instanceId: 'tank', node: 'right', alongM: 2 } },
      ]
    : [];
  return parseBlueprint(
    {
      formatVersion: 4,
      name: withLegs ? 'Legged lander' : 'Lander',
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'engine', partId: 'engine-a', params: { thrustLimit: 0.1 }, attachedTo: { instanceId: 'tank', node: 'bottom' } },
        ...legs,
      ],
    },
    'lander',
  );
}

export interface OverLumen {
  /** Height of the lowest point above the ground (m). */
  readonly gapM?: number;
  /** Speed towards the ground (m/s). */
  readonly descentMS?: number;
  /** Nose off vertical (rad). */
  readonly tiltRad?: number;
}

/**
 * The lander over Lumen with its lowest point `gapM` above the ground, coming
 * down at `descentMS`, nose `tiltRad` off vertical, legs as given, SAS off.
 */
export function overLumen(blueprint: Blueprint, legs: LegsState, { gapM = 0.05, descentMS = 5, tiltRad = 0 }: OverLumen = {}): WorldState {
  const sim = testSim();
  const lumen = getBody(sim.bodies, 'lumen');
  const assembly = assemble(blueprint, sim.catalog);
  const props = massProps(assembly, fullPropellant(assembly));
  const longitudeRad = 0.3;
  // Tilted, a corner sits lower than the base: start a little higher so the gap is to that corner.
  const standM = standingHeightM(assembly, props, legs.deployed) + gapM + 2 * Math.sin(Math.abs(tiltRad));
  // Milestone LF: above the ground there, which on Lumen has low hills.
  const state = surfaceStateAt(lumen, longitudeRad, 0, standM + terrainHeightM(lumen, longitudeRad));
  const radiusM = Math.hypot(state.r.x, state.r.y);
  const up = { x: state.r.x / radiusM, y: state.r.y / radiusM };
  const world = spawnInFlight(
    emptyWorld(),
    blueprint,
    'lumen',
    { r: state.r, v: { x: state.v.x - descentMS * up.x, y: state.v.y - descentMS * up.y } },
    Math.atan2(state.r.y, state.r.x) + tiltRad,
    sim,
  ).world;
  return { ...world, vessels: [{ ...activeVessel(world)!, legs, sasMode: 'off' }] };
}
