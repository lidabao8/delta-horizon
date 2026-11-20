import { describe, expect, it } from 'vitest';
import { surfaceStateAt } from '../bodies/rotation';
import { capsuleOnly, testSim } from '../testing/sim';
import { spawnInFlight, spawnLanded } from '../world/spawn';
import { emptyWorld, type WorldState } from '../world/state';
import { tickWorld } from '../world/warp';
import { newCareer } from './state';

/** Milestone 11d: the career's firsts for the inner system, paid by the same code as Lumen's. */
const sim = testSim();
const career = () => newCareer(sim.catalog);

function after(world: WorldState, ticks = 3): WorldState {
  let current = world;
  for (let i = 0; i < ticks; i += 1) current = tickWorld(current, [], sim).world;
  return current;
}

describe('the inner system’s milestones', () => {
  it.each([
    ['rust', 'rustLanding'],
    ['ember', 'emberLanding'],
    ['flint', 'rustMoonLanding'],
    ['ash', 'rustMoonLanding'],
  ] as const)('standing on %s earns %s', (id, milestone) => {
    // Ember's day side would end a long stay, but three ticks are enough; Vesper's air is tested below with the pod, whose capsule stands it.
    const world = { ...spawnLanded(emptyWorld(), capsuleOnly(), id, Math.PI, sim).world, career: career() };
    expect(after(world).career!.milestones).toContain(milestone);
  });

  it('standing on Vesper in a capsule earns the landing; a vessel on Cradle earns none of them', () => {
    const vesper = { ...spawnLanded(emptyWorld(), capsuleOnly(), 'vesper', 0, sim).world, career: career() };
    expect(after(vesper).career!.milestones).toContain('vesperLanding');
    const home = { ...spawnLanded(emptyWorld(), capsuleOnly(), 'cradle', Math.PI / 2, sim).world, career: career() };
    const milestones = after(home).career!.milestones;
    for (const id of ['vesperLanding', 'emberLanding', 'rustLanding', 'rustMoonLanding', 'pipVisit', 'halcyonOrbit']) expect(milestones).not.toContain(id);
  });

  it('Lumen’s landing is not paid on the new worlds', () => {
    const world = { ...spawnLanded(emptyWorld(), capsuleOnly(), 'rust', Math.PI, sim).world, career: career() };
    expect(after(world).career!.milestones).not.toContain('lumenLanding');
  });

  it('coming within Pip’s sphere is "Reach Pip"', () => {
    const pip = sim.bodies.bodies['pip']!;
    const state = surfaceStateAt(pip, 0, 0, 5_000);
    const world = { ...spawnInFlight(emptyWorld(), capsuleOnly(), 'pip', { r: state.r, v: { x: 0, y: 0 } }, 0, sim).world, career: career() };
    expect(after(world).career!.milestones).toContain('pipVisit');
  });

  it('a bound orbit round Halcyon is "Orbit Halcyon"', () => {
    // Just outside Cradle's sphere, moving with Cradle: a near-circular orbit round the star at 1.5e10 m.
    const halcyon = sim.bodies.bodies['halcyon']!;
    const r = 1.5e10;
    const world = { ...spawnInFlight(emptyWorld(), capsuleOnly(), 'halcyon', { r: { x: r, y: 0 }, v: { x: 0, y: Math.sqrt(halcyon.mu / r) } }, 0, sim).world, career: career() };
    expect(after(world).career!.milestones).toContain('halcyonOrbit');
  });
});
