import { describe, expect, it } from 'vitest';
import { starterRocket } from '../testing/catalog';
import { probeDesign, probeInOrbit } from '../testing/probes';
import { testSim } from '../testing/sim';
import { spawnInFlight } from '../world/spawn';
import { activeVessel, emptyWorld, type WorldState } from '../world/state';
import { newCareer } from './state';
import { updateCareer } from './update';

/** Milestone 9: "First satellite" and "First relay". */
const sim = testSim();
const career = () => ({ ...emptyWorld(), career: newCareer(sim.catalog) });
const after = (world: WorldState) => updateCareer(world, sim).world.career!.milestones;

describe('milestones for uncrewed craft', () => {
  it('a powered probe on a closed orbit above the air is a first satellite, paid once', () => {
    const made = probeInOrbit(sim, probeDesign(sim), 'cradle', 1.2e5, 0, career());
    expect(after(made.world)).toContain('firstSatellite');
    expect(after(made.world)).not.toContain('firstRelay');
    const paid = updateCareer(made.world, sim).world;
    expect(updateCareer(paid, sim).events).toEqual([]);
  });

  it('not a probe with no charge, nor one inside the air, nor a capsule', () => {
    const dead = probeInOrbit(sim, probeDesign(sim), 'cradle', 1.2e5, 0, career());
    const flat = { ...dead.world, vessels: dead.world.vessels.map((vessel) => ({ ...vessel, chargeJ: 0 })) };
    expect(after(flat)).not.toContain('firstSatellite');
    expect(after(probeInOrbit(sim, probeDesign(sim), 'cradle', 3e4, 0, career()).world)).not.toContain('firstSatellite');
    const capsule = spawnInFlight(career(), starterRocket(), 'cradle', { r: { x: 0, y: 7.6e5 }, v: { x: -Math.sqrt(sim.bodies.bodies['cradle']!.mu / 7.6e5), y: 0 } }, 0, sim).world;
    expect(activeVessel(capsule)).toBeTruthy();
    expect(after(capsule)).not.toContain('firstSatellite');
  });

  it('a linked relay satellite on a closed orbit is a first relay', () => {
    const made = probeInOrbit(sim, probeDesign(sim, ['relay-dish']), 'cradle', 1.2e5, 0, career());
    expect(after(made.world)).toContain('firstRelay');
  });
});
