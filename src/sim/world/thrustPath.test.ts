import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { warpIndexOf } from '../testing/golden';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { staged } from '../vessel/deltaV';
import type { Command } from './commands';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { thrustPath } from './thrustPath';
import { tickWorld } from './warp';

const sim = testSim();
const tuning = sim.catalog.tuning;
const cradle = getBody(sim.bodies, 'cradle');
const RAILS_1000 = warpIndexOf(tuning, 'rails', 1000);

function run(world: WorldState, count: number, script: (tick: number) => Command[] = () => []): WorldState {
  let current = world;
  for (let tick = 0; tick < count; tick += 1) {
    current = tickWorld(current, script(tick), sim).world;
  }
  return current;
}

function fusionShip(engine = 'fusion-drive'): WorldState {
  const blueprint = staged(
    blueprintFromStack('Torch', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } },
      { id: 'engine', partId: engine },
    ]),
    sim.catalog,
  );
  // Radiators enough for the engine's waste heat, extended (Milestone F step F3): two for the Drive, ten for the Torch.
  const wasteW = sim.catalog.parts[engine]?.engine?.fusion?.wasteW ?? 0;
  const count = Math.ceil(wasteW / sim.catalog.parts['radiator']!.radiator!.rejectW);
  const radiators = Array.from({ length: count }, (_, index) => ({ id: `radiator-${index}`, node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: 0.4 + Math.floor(index / 2) * 0.8 }));
  const withRadiators = { ...blueprint, parts: [...blueprint.parts, ...radiators.map(({ id, node, alongM }) => ({ id, partId: 'radiator', attachedTo: { instanceId: 'tank', node, alongM } }))] };
  const radiusM = cradle.radiusM + 1_000_000;
  const speedMS = Math.sqrt(cradle.mu / radiusM);
  const world = spawnInFlight(emptyWorld(), withRadiators, 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: speedMS } }, Math.PI / 2, sim).world;
  // The engine is already lit and spooled up: these tests are about burn warp, not ignition (see fusionIgnition.test.ts).
  const vessel = world.vessels[0]!;
  const fusion = sim.catalog.parts[engine]?.engine?.fusion ? { fusion: { engine: { status: 'hot' as const, litAtS: -1000, share: 1 } } } : {};
  const panels = Object.fromEntries(radiators.map(({ id }) => [id, { out: true, atS: -1000 }]));
  return { ...world, vessels: [{ ...vessel, panels, ...fusion }] };
}

const startBurnWarp = (engine = 'fusion-drive'): WorldState =>
  run(fusionShip(engine), 2, (tick) =>
    tick === 0
      ? [{ type: 'stage' }, { type: 'setThrottle', value: 1 }, { type: 'setSasMode', mode: 'prograde' } as Command]
      : [{ type: 'setWarp', index: RAILS_1000 }],
  );

describe('thrustPath (Milestone F)', () => {
  it('matches where tickWorld takes the vessel over the same number of ticks', () => {
    const start = startBurnWarp('fusion-drive');
    const ticks = 30;
    const actual = run(start, ticks);
    const path = thrustPath(start, sim, actual.timeS - start.timeS);

    const startVessel = activeVessel(start)!;
    const endVessel = activeVessel(actual)!;
    expect(startVessel.motion.kind).toBe('physics');
    expect(endVessel.motion.kind).toBe('physics');
    if (startVessel.motion.kind !== 'physics' || endVessel.motion.kind !== 'physics') return;

    expect(path.length).toBe(ticks + 1);
    const first = path[0]!;
    expect(first.bodyId).toBe(startVessel.bodyId);
    expect(first.x).toBe(startVessel.motion.r.x);
    expect(first.y).toBe(startVessel.motion.r.y);

    const last = path[path.length - 1]!;
    expect(last.bodyId).toBe(endVessel.bodyId);
    expect(Math.hypot(last.x - endVessel.motion.r.x, last.y - endVessel.motion.r.y)).toBeLessThan(1e-3);
  });

  it('stops when the burn runs out of fuel and matches tickWorld at burnout', () => {
    const start = startBurnWarp('fusion-torch');
    const path = thrustPath(start, sim);
    expect(path.length).toBeGreaterThan(2);

    const ticks = path.length - 1;
    const actual = run(start, ticks);
    const endVessel = activeVessel(actual)!;
    // At burnout the ship goes back on rails where it stopped (2026-12-04), so its state there is the rails epoch.
    expect(endVessel.motion.kind).toBe('rails');
    if (endVessel.motion.kind !== 'rails') return;
    expect(endVessel.motion.t0).toBe(actual.timeS);

    const last = path[path.length - 1]!;
    expect(last.bodyId).toBe(endVessel.bodyId);
    expect(Math.hypot(last.x - endVessel.motion.r0.x, last.y - endVessel.motion.r0.y)).toBeLessThan(1e-3);
    expect(actual.timeS - start.timeS).toBeLessThan(tuning.fusion!.burnWarp.pathAheadS);
  });

  it('returns an empty path when no burn-warp burn is active or aheadS is non-positive', () => {
    expect(thrustPath(emptyWorld(), sim)).toEqual([]);
    expect(thrustPath(fusionShip(), sim)).toEqual([]);
    expect(thrustPath(startBurnWarp(), sim, 0)).toEqual([]);

    const chemBlueprint = staged(
      blueprintFromStack('Chem', [
        { id: 'capsule', partId: 'capsule' },
        { id: 'tank', partId: 'tank' },
        { id: 'engine', partId: 'engine-l' },
      ]),
      sim.catalog,
    );
    const radiusM = cradle.radiusM + 1_000_000;
    const chem = spawnInFlight(emptyWorld(), chemBlueprint, 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(cradle.mu / radiusM) } }, Math.PI / 2, sim).world;
    const litChem = run(chem, 1, () => [{ type: 'stage' }, { type: 'setThrottle', value: 1 }]);
    expect(thrustPath(litChem, sim, 100)).toEqual([]);
  });

  it('does not mutate the input world state', () => {
    const start = startBurnWarp('fusion-drive');
    const beforeTimeS = start.timeS;
    const beforeFuel = activeVessel(start)!.propellant['tank'];
    const path = thrustPath(start, sim, 200);
    expect(path.length).toBeGreaterThan(2);
    expect(start.timeS).toBe(beforeTimeS);
    expect(activeVessel(start)!.propellant['tank']).toBe(beforeFuel);
  });
});
