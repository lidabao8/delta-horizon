import { describe, expect, it } from 'vitest';
import { predictPatches } from '../orbit/patches';
import { starterRocket } from '../testing/catalog';
import { Pilot } from '../testing/flights';
import { golden, normalise, worldSnapshot } from '../testing/golden';
import { testSim } from '../testing/sim';
import { vesselKinematics } from './kinematics';
import { groundClearanceM } from './rails';
import { findScenario } from './scenarios';

/**
 * Golden regression for Milestone 11, step 11a-1, taken before Halcyon becomes
 * the root body: the whole scripted Cradle to Lumen mission (pad, orbit,
 * transfer, rails warp to Lumen, correction, landing), with the world at each
 * stage and the map's predicted patches at the end of the transfer burn. The
 * root change must leave every number as it is, bit for bit. Recorded once on
 * the untouched code; to re-record (only when a change to flight is meant):
 * `UPDATE_GOLDEN=1 npx vitest run src/sim/world/goldenMission.test.ts`.
 */
const sim = testSim();

function mission() {
  const pilot = new Pilot(findScenario('pad').build(sim, starterRocket()), sim);
  const stages: unknown[] = [];
  const mark = (label: string) => stages.push({ label, world: worldSnapshot(pilot.world) });
  // A pitch program since the 2026-12-19 rebalance (its upper stage pushes less than its weight); re-recorded 2026-12-20.
  pilot.flyToOrbitProgram();
  mark('in orbit');
  pilot.transferToLumen();
  mark('transfer burn done');
  const vessel = pilot.vessel();
  const { r, v } = vesselKinematics(vessel, pilot.world.timeS, sim);
  const patches = predictPatches({ r, v }, vessel.bodyId, pilot.world.timeS, sim.bodies, {
    clearanceM: groundClearanceM(vessel, sim),
    searchOrbits: 1,
    maxPatches: 3,
  });
  pilot.arriveAtLumen(40_000);
  mark('arrived at Lumen');
  pilot.descendTo(150_000);
  pilot.landUnderPower([]);
  mark('landed');
  return normalise({ stages, patches, events: pilot.events.map((event) => ({ ...event })) });
}

describe('the whole Cradle to Lumen mission, as it was before Milestone 11', () => {
  it('flies and predicts exactly as recorded', () => {
    const fresh = mission();
    const recorded = golden('golden/mission-cradle-lumen.json', () => fresh);
    expect(fresh).toEqual(recorded);
    expect(fresh.events.some((event: { type: string; bodyId?: string }) => event.type === 'landed' && event.bodyId === 'lumen')).toBe(true);
  }, 240_000);
});
