import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { warpIndexOf } from '../testing/golden';
import { testSim } from '../testing/sim';
import { staged } from '../vessel/deltaV';
import { blueprintFromStack } from '../vessel/blueprint';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { burnStepS } from './burnWarp';
import { tickWorld, warpFactor } from './warp';

/** Milestone F: burn warp, thrusting at rails speeds with burn-warp engines. */

const sim = testSim();
const tuning = sim.catalog.tuning;
const cradle = getBody(sim.bodies, 'cradle');
const RAILS_1000 = warpIndexOf(tuning, 'rails', 1000);

function run(world: WorldState, count: number, script: (tick: number) => Command[] = () => []) {
  const events: SimEvent[] = [];
  let current = world;
  for (let tick = 0; tick < count; tick += 1) {
    const result = tickWorld(current, script(tick), sim);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}

/** A fusion ship in a circular orbit 1,000 km above Cradle, nose prograde. */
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

const lit = (tick: number): Command[] => (tick === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: 1 }, { type: 'setSasMode', mode: 'prograde' } as Command] : tick === 1 ? [{ type: 'setWarp', index: RAILS_1000 }] : []);

const energy = (world: WorldState): number => {
  const vessel = activeVessel(world)!;
  if (vessel.motion.kind !== 'physics') throw new Error('not in physics');
  const { r, v } = vessel.motion;
  return (v.x ** 2 + v.y ** 2) / 2 - cradle.mu / Math.hypot(r.x, r.y);
};

describe('burn warp (Milestone F)', () => {
  it('a fusion drive keeps burning at 1000×, raising the orbit, and burns its fuel', () => {
    const start = fusionShip();
    const { world } = run(start, 61, lit);
    expect(warpFactor(world, tuning)).toBe(1000);
    const vessel = activeVessel(world)!;
    expect(vessel.motion.kind).toBe('physics');
    expect(world.timeS).toBeGreaterThan(500);
    expect(energy(world)).toBeGreaterThan(energy(start));
    expect(vessel.propellant['tank']!).toBeLessThan(start.vessels[0]!.propellant['tank']!);
  });

  it('matches the same burn flown in physics at 1× closely', () => {
    const warped = run(fusionShip(), 3, lit).world;
    // Fly the same span at 1×, with the same commands and no warp.
    const spanS = warped.timeS;
    const steps = Math.round(spanS * 60);
    const flown = run(fusionShip(), steps, (tick) => (tick === 0 ? lit(0) : []));
    const a = activeVessel(warped)!.motion as { r: { x: number; y: number } };
    const b = activeVessel(flown.world)!.motion as { r: { x: number; y: number } };
    expect(Math.abs(flown.world.timeS - spanS)).toBeLessThan(0.02);
    expect(Math.hypot(a.r.x - b.r.x, a.r.y - b.r.y)).toBeLessThan(50);
  });

  it('a Torch burning at about 1 g (2026-12-04) takes short steps and still matches physics at 1× closely', () => {
    const lit0 = run(fusionShip('fusion-torch'), 1, lit).world;
    const vessel = activeVessel(lit0)!;
    const burn = sim.catalog.tuning.fusion!.burnWarp;
    expect(burnStepS(vessel, sim)).toBeLessThan(burn.maxStepDvMS * 2);
    const warped = run(fusionShip('fusion-torch'), 9, lit).world;
    const flown = run(fusionShip('fusion-torch'), Math.round(warped.timeS * 60), (tick) => (tick === 0 ? lit(0) : [])).world;
    const a = activeVessel(warped)!.motion as { r: { x: number; y: number }; v: { x: number; y: number } };
    const b = activeVessel(flown)!.motion as { r: { x: number; y: number }; v: { x: number; y: number } };
    // About 6 km/s gained and 1,000 km flown in some 130 s; the rest of the gap is SAS turning in physics (burn warp holds the nose exactly).
    expect(Math.hypot(b.v.x, b.v.y)).toBeGreaterThan(7000);
    expect(Math.hypot(a.r.x - b.r.x, a.r.y - b.r.y)).toBeLessThan(1000);
    expect(Math.hypot(a.v.x - b.v.x, a.v.y - b.v.y)).toBeLessThan(15);
  });

  it('a burn cut during burn warp leaves the engines cold on rails: opening the throttle lights them again (no free restart)', () => {
    const burning = run(fusionShip(), 3, lit).world;
    const coasting = run(burning, 2, () => [{ type: 'setThrottle', value: 0 }]);
    expect(activeVessel(coasting.world)!.motion.kind).toBe('rails');
    expect(activeVessel(coasting.world)!.fusion).toBeUndefined();
    const again = run(coasting.world, 2, () => [{ type: 'setThrottle', value: 1 }]);
    expect(again.events.filter((event) => event.type === 'fusionIgnited')).toHaveLength(1);
  });

  it('a chemical engine is still refused warp past 4×', () => {
    const blueprint = staged(blueprintFromStack('Chem', [{ id: 'capsule', partId: 'capsule' }, { id: 'tank', partId: 'tank' }, { id: 'engine', partId: 'engine-l' }]), sim.catalog);
    const radiusM = cradle.radiusM + 1_000_000;
    const world = spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(cradle.mu / radiusM) } }, Math.PI / 2, sim).world;
    const { world: after, events } = run(world, 3, lit);
    expect(warpFactor(after, tuning)).toBeLessThanOrEqual(4);
    expect(events.some((event) => event.type === 'warpRefused')).toBe(true);
  });

  it('when the fuel runs out, the ship goes back on rails and warp carries on', () => {
    const { world, events } = run(fusionShip('fusion-torch'), 300, lit);
    expect(events.some((event) => event.type === 'engineBurnout')).toBe(true);
    expect(activeVessel(world)!.motion.kind).toBe('rails');
    expect(warpFactor(world, tuning)).toBe(1000);
  });
});

describe('switching fusion fuel (Milestone F)', () => {
  it('a fusion engine switches fuel at any time; a tank only when empty', () => {
    const world = fusionShip();
    const switched = run(world, 1, () => [{ type: 'toggleFusionFuel', partId: 'engine' }, { type: 'toggleFusionFuel', partId: 'tank' }]).world;
    const vessel = activeVessel(switched)!;
    expect(vessel.blueprint.parts.find((part) => part.id === 'engine')!.params?.fuel).toBe('helium3');
    // The tank holds deuterium, so it keeps it.
    expect(vessel.blueprint.parts.find((part) => part.id === 'tank')!.params?.fuel).toBeUndefined();
  });
});

describe('a part lost during burn warp (2026-12-19)', () => {
  // The user: the "part lost" message could repeat. Burn warp dropped the step's cut, so the part stayed on, still over its limit,
  // and was "lost" again on every step after.
  it('is lost once: burn warp ends, and the next physics step breaks the vessel there', () => {
    const burning = run(fusionShip(), 2, lit).world;
    expect(warpFactor(burning, tuning)).toBe(1000);
    const vessel = activeVessel(burning)!;
    const roasting = { ...vessel, heat: { timeS: burning.timeS, tempsK: { tank: 1e6 }, ablatorKg: {} } };
    const { world, events } = run({ ...burning, vessels: burning.vessels.map((each) => (each.id === vessel.id ? roasting : each)) }, 30);
    const lost = events.filter((event) => event.type === 'partLost');
    expect(lost).toHaveLength(1);
    expect(lost[0]).toMatchObject({ partId: 'tank', cause: 'heat' });
    expect(activeVessel(world)!.blueprint.parts.map((part) => part.id)).toEqual(['capsule']);
  });
});
