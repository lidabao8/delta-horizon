import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { tickWorld } from './warp';
import { spawnLanded } from './spawn';
import { emptyWorld } from './state';
import { withStoredPlaces } from '../vessel/placement';
import { sounder } from '../testing/designs';
import { getBody } from '../bodies/system';
import { terrainHeightM } from '../bodies/terrain';
import { bodyRotationAt } from '../bodies/rotation';
import { landedPose, lowestCorner } from '../flight/contact';
import { assemble, fullPropellant } from '../vessel/assemble';
import { contactShape, massProps, standingHeightM } from '../vessel/massProps';

/**
 * Standing on a slope (2026-12-11): a landed vessel stands upright on its uphill edge with no corner buried, so it can lift off.
 * It used to stand with its middle on the ground, an uphill corner below it, and every lift-off landed it again on the next step.
 */
describe('lift-off from a slope', () => {
  const sim = testSim();
  /** The steepest longitude of a body's hills. */
  const steepest = (id: string): number => {
    const body = getBody(sim.bodies, id);
    let best = 0;
    let at = 0;
    for (let i = 0; i < 20000; i += 1) {
      const lon = (i / 20000) * 2 * Math.PI;
      const d = 1 / body.radiusM;
      const slope = Math.abs(terrainHeightM(body, lon + d) - terrainHeightM(body, lon - d)) / 2;
      if (slope > best) (best = slope), (at = lon);
    }
    return at;
  };

  it.each(['cradle', 'rust', 'pip'])('on %s a rocket stands with no corner below the ground and leaves it, even at low throttle', (id) => {
    let world = spawnLanded(emptyWorld(), withStoredPlaces(sounder, sim.catalog), id, steepest(id), sim).world;
    const body = getBody(sim.bodies, id);
    expect(world.vessels[0]!.motion.kind).toBe('landed');
    // The pose itself: no corner of it below the ground.
    const assembly = assemble(withStoredPlaces(sounder, sim.catalog), sim.catalog);
    const props = massProps(assembly, fullPropellant(assembly));
    const shape = contactShape(assembly, props, true);
    const pose = landedPose(body, steepest(id), standingHeightM(assembly, props, true), 0, shape);
    expect(lowestCorner(body, pose.r, pose.angleRad, shape, bodyRotationAt(body, 0)).altitudeM).toBeGreaterThanOrEqual(-1e-9);
    let landings = 0;
    for (let tick = 0; tick < 120; tick += 1) {
      const result = tickWorld(world, tick === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: 0.3 }] : [], sim);
      world = result.world;
      landings += result.events.filter((event) => event.type === 'landed').length;
    }
    expect(landings).toBe(0);
    expect(world.vessels[0]!.motion.kind).not.toBe('landed');
  });
});
