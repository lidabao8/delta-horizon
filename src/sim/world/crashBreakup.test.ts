import { describe, expect, it } from 'vitest';
import { surfaceStateAt } from '../bodies/rotation';
import { getBody } from '../bodies/system';
import { terrainHeightM } from '../bodies/terrain';
import { blueprintFromStack } from '../vessel/blueprint';
import { Pilot } from '../testing/flights';
import { testSim } from '../testing/sim';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld } from './state';
import type { SimEvent } from './events';

/**
 * Crashes break a vessel up part by part (2026-12-01): flown into the ground upright at a few speeds. A heavy landing costs the
 * engine; a harder one the tanks too; a fast one everything.
 */
const sim = testSim();

function drop(speedMS: number, parts = [
  { id: 'chute', partId: 'parachute' },
  { id: 'capsule', partId: 'capsule' },
  { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 2 } },
  { id: 'tank2', partId: 'tank', params: { diameterM: 1, lengthM: 2 } },
  { id: 'engine', partId: 'engine-a' },
]) {
  const body = getBody(sim.bodies, sim.bodies.homeId);
  const longitudeRad = body.launchSite?.longitudeRad ?? Math.PI / 2;
  const state = surfaceStateAt(body, longitudeRad, 0, terrainHeightM(body, longitudeRad) + 12);
  const r = Math.hypot(state.r.x, state.r.y);
  const up = { x: state.r.x / r, y: state.r.y / r };
  const rocket = blueprintFromStack('Dropped', parts as never);
  const world = spawnInFlight(emptyWorld(), rocket, body.id, { r: state.r, v: { x: state.v.x - up.x * speedMS, y: state.v.y - up.y * speedMS } }, Math.atan2(up.y, up.x), sim).world;
  const pilot = new Pilot(world, sim);
    let hitMS = 0;
  for (let i = 0; i < 60 * 60 && pilot.flying; i += 1) {
    if (pilot.events.length === 0) hitMS = -pilot.read().verticalSpeedMS;
    pilot.tick();
    const flown = activeVessel(pilot.world);
    if (flown?.motion.kind === 'landed') break;
  }
  const events: SimEvent[] = pilot.events;
  const lost = events.flatMap((event) => (event.type === 'partLost' ? [event.partName] : []));
  const flown = activeVessel(pilot.world);
  return { hitMS, lost, survived: flown !== undefined, landed: flown?.motion.kind === 'landed', parts: flown?.blueprint.parts.map((part) => part.id) ?? [], events };
}

describe('crash breakup', () => {
  it('reports what each impact speed costs', () => {
    for (const speed of [5, 9, 12, 16, 22, 28, 34, 45]) {
      const result = drop(speed);
      console.log(`hits at ${result.hitMS.toFixed(1)} m/s: lost [${result.lost.join(', ')}], ${result.landed ? `landed with ${result.parts.join(', ')}` : result.survived ? 'still flying' : 'destroyed'}`);
    }
  });

  // Changed 2026-12-19 (the user's KSP-style rebalance, accepted "as is"): Engine A weighs 1.5 t, and a heavy landing now breaks
  // the tank above it too. It cost only the engine when Engine A weighed 700 kg.
  it('a heavy landing costs the engine and the tank above it; a fast crash destroys everything', () => {
    const heavy = drop(5);
    expect(heavy.lost).toEqual(['Engine A', 'Propellant Tank']);
    expect(heavy.landed).toBe(true);
    const fast = drop(45);
    expect(fast.survived).toBe(false);
  });
});
