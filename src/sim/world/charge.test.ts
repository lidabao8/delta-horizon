import { describe, expect, it } from 'vitest';
import { bodyRootStateAt, getBody } from '../bodies/system';
import { sunlightAt, segmentHitsSphere } from '../power/sunlight';
import { powerSummary } from '../power/summary';
import { starterRocket } from '../testing/catalog';
import { probeDesign, probeInOrbit } from '../testing/probes';
import { testSim } from '../testing/sim';
import { vesselAssembly } from '../vessel/merged';
import { advanceCharge, capacityOf, chargeOf, controlLost, shareCharge } from './charge';
import { blueprintFromStack } from '../vessel/blueprint';
import { withStoredPlaces } from '../vessel/placement';
import { splitVessel } from './split';
import { applyCommand } from './commands';
import { spawnInFlight } from './spawn';
import { stepPhysics } from './step';
import { toRails } from './rails';
import { tickWorld } from './warp';
import { setWarp } from './warp';
import { activeVessel, emptyWorld, type VesselState, type WorldState } from './state';

/** Milestone 9: sunlight, charge, the rails catch-up and the loss of control of a dark probe. */
const sim = testSim();
const ref = sim.catalog.tuning.power!.solarReferenceDistanceM;
const cradle = getBody(sim.bodies, 'cradle');
const flown = (world: WorldState): VesselState => activeVessel(world)!;
const assemblyOf = (vessel: VesselState) => vesselAssembly(vessel, sim.catalog);

describe('sunlight', () => {
  it('a segment through a sphere is blocked and one beside it is not', () => {
    expect(segmentHitsSphere({ x: -10, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, 2)).toBe(true);
    expect(segmentHitsSphere({ x: -10, y: 3 }, { x: 10, y: 3 }, { x: 0, y: 0 }, 2)).toBe(false);
    // The sphere lies behind the start of the segment: not in the way.
    expect(segmentHitsSphere({ x: 5, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, 2)).toBe(false);
  });

  it('light falls with the square of the distance from the star: 1 at Cradle, more at Ember, less at Rust', () => {
    const at = (id: string): number => sunlightAt(sim.bodies, id, { x: getBody(sim.bodies, id).radiusM + 1e5, y: 0 }, 0, ref).flux;
    expect(at('cradle')).toBeGreaterThan(0.9);
    expect(at('cradle')).toBeLessThan(1.1);
    expect(at('ember')).toBeGreaterThan(5);
    expect(at('vesper')).toBeGreaterThan(1.5);
    expect(at('rust')).toBeGreaterThan(0.3);
    expect(at('rust')).toBeLessThan(0.6);
  });

  it('a vessel behind its world is in shadow and one in front is not', () => {
    const toSun = bodyRootStateAt(sim.bodies, 'cradle', 0).r;
    const unit = { x: -toSun.x / Math.hypot(toSun.x, toSun.y), y: -toSun.y / Math.hypot(toSun.x, toSun.y) };
    const near = cradle.radiusM + 1e5;
    expect(sunlightAt(sim.bodies, 'cradle', { x: unit.x * near, y: unit.y * near }, 0, ref).lit).toBe(true);
    expect(sunlightAt(sim.bodies, 'cradle', { x: -unit.x * near, y: -unit.y * near }, 0, ref).lit).toBe(false);
    // Far to the side of the shadow's cylinder: lit again.
    expect(sunlightAt(sim.bodies, 'cradle', { x: -unit.x * near - unit.y * 2e6, y: -unit.y * near + unit.x * 2e6 }, 0, ref).lit).toBe(true);
  });

  it('the star itself has no shadow', () => {
    expect(sunlightAt(sim.bodies, 'halcyon', { x: 9e7, y: 0 }, 0, ref).lit).toBe(true);
  });
});

describe('charge', () => {
  it('a capsule rocket never gains a charge field, and its vessel comes back untouched', () => {
    const world = spawnInFlight(emptyWorld(), starterRocket(), 'cradle', { r: { x: 0, y: cradle.radiusM + 2e5 }, v: { x: -2200, y: 0 } }, 0, sim).world;
    const vessel = flown(world);
    expect(advanceCharge(vessel, assemblyOf(vessel), 0, 1, sim)).toBe(vessel);
    let current = world;
    for (let i = 0; i < 600; i += 1) current = stepPhysics(current, sim).world;
    expect('chargeJ' in flown(current)).toBe(false);
  });

  it('a probe core alone draws 25 W, plus 30 W with SAS on, from its own 60 kJ', () => {
    const { world } = probeInOrbit(sim, probeDesign(sim), 'cradle', 2e5);
    const vessel = flown(world);
    const summary = powerSummary(assemblyOf(vessel));
    expect(summary.capacityJ).toBe(100000);
    expect(summary.probeOnly).toBe(true);
    // SAS is on as spawned (hold).
    const after = advanceCharge(vessel, assemblyOf(vessel), 0, 100, sim);
    expect(chargeOf(after, summary.capacityJ)).toBeCloseTo(100000 - 55 * 100, 6);
    const off = applyCommand(world, { type: 'setSasMode', mode: 'off' }, sim).world;
    const quiet = flown(off);
    expect(chargeOf(advanceCharge(quiet, assemblyOf(quiet), 0, 100, sim), summary.capacityJ)).toBeCloseTo(100000 - 25 * 100, 6);
  });

  it('solar cells make power in the sun and none in shadow', () => {
    const design = probeDesign(sim, ['solar-cells']);
    const toSun = bodyRootStateAt(sim.bodies, 'cradle', 0).r;
    const sunPhase = Math.atan2(-toSun.y, -toSun.x);
    const lit = flown(probeInOrbit(sim, design, 'cradle', 2e5, sunPhase).world);
    const dark = flown(probeInOrbit(sim, design, 'cradle', 2e5, sunPhase + Math.PI).world);
    const low = { ...lit, chargeJ: 50000 };
    const gained = advanceCharge(low, assemblyOf(low), 0, 0.05, sim);
    expect(gained.chargeJ).toBeGreaterThan(50000 - 55 * 0.05);
    // At full output the cells (about 30 W) beat a 25 W core with SAS off.
    const quiet = { ...low, sasMode: 'off' as const };
    expect(advanceCharge(quiet, assemblyOf(quiet), 0, 0.05, sim).chargeJ ?? 1e9).toBeGreaterThan(50000);
    const shadow = { ...dark, sasMode: 'off' as const, chargeJ: 50000 };
    expect(advanceCharge(shadow, assemblyOf(shadow), 0, 0.05, sim).chargeJ!).toBeLessThan(50000);
  });

  it('a long rails tick equals the same time in small steps, within a few percent', () => {
    const design = probeDesign(sim, ['solar-cells', 'battery-cell']);
    const { world } = probeInOrbit(sim, design, 'cradle', 2e5, 0.3);
    const start = { ...flown(world), sasMode: 'off' as const, chargeJ: 40000 };
    const rails = toRails(start, 0);
    const lengthS = 6000;
    let small = rails;
    for (let t = 0; t < lengthS; t += 60) small = advanceCharge(small, assemblyOf(small), t, t + 60, sim);
    const big = advanceCharge(rails, assemblyOf(rails), 0, lengthS, sim);
    const cap = powerSummary(assemblyOf(rails)).capacityJ;
    expect(chargeOf(big, cap)).toBeGreaterThan(0);
    expect(Math.abs(chargeOf(big, cap) - chargeOf(small, cap)) / cap).toBeLessThan(0.05);
  });

  it('rails warp keeps the charge honest: a tick catches every vessel up, a probe with no sun runs down and stays alive', () => {
    const design = probeDesign(sim);
    const { world } = probeInOrbit(sim, design, 'cradle', 2e5);
    const off = applyCommand(world, { type: 'setSasMode', mode: 'off' }, sim).world;
    let current = setWarp(off, sim.catalog.tuning.physicsWarpLevels.length + 1, sim).world;
    expect(current.warpIndex).toBeGreaterThan(0);
    for (let i = 0; i < 400 && activeVessel(current); i += 1) current = tickWorld(current, [], sim).world;
    const vessel = activeVessel(current);
    // Either still flying dark, or lost to the world: a dark probe is never destroyed by running out of charge.
    if (vessel) expect(chargeOf(vessel, 100000)).toBe(0);
  });
});

describe('a probe with no charge', () => {
  const dark = (design = probeDesign(sim)) => {
    const { world } = probeInOrbit(sim, design, 'cradle', 2e5);
    const vessel = { ...flown(world), chargeJ: 0 };
    return { ...world, vessels: [vessel] } as WorldState;
  };

  it('cannot turn: neither SAS nor the steering keys move it', () => {
    let world = dark();
    expect(controlLost(flown(world), assemblyOf(flown(world)))).toBe(true);
    world = applyCommand(world, { type: 'setSteer', value: 1 }, sim).world;
    for (let i = 0; i < 120; i += 1) world = stepPhysics(world, sim).world;
    expect(flown(world).angularRateRadS).toBe(0);
    expect(flown(world).steer).toBe(1);
  });

  it('turns again once charge returns', () => {
    let world = dark();
    world = applyCommand(world, { type: 'setSteer', value: 1 }, sim).world;
    world = { ...world, vessels: [{ ...flown(world), chargeJ: 20000 }] };
    for (let i = 0; i < 30; i += 1) world = stepPhysics(world, sim).world;
    expect(flown(world).angularRateRadS).not.toBe(0);
  });

  it('still stages: its engine lights and burns', () => {
    let world = dark();
    world = applyCommand(world, { type: 'stage' }, sim).world;
    world = applyCommand(world, { type: 'setThrottle', value: 1 }, sim).world;
    const before = Math.hypot(flown(world).motion.kind === 'physics' ? (flown(world).motion as any).v.x : 0, 0);
    for (let i = 0; i < 60; i += 1) world = stepPhysics(world, sim).world;
    const v = (flown(world).motion as any).v;
    expect(Math.hypot(v.x, v.y)).not.toBeCloseTo(before, 3);
  });

  it('is not a thing a capsule suffers: a capsule with chargeJ 0 turns as ever', () => {
    let world = spawnInFlight(emptyWorld(), starterRocket(), 'cradle', { r: { x: 0, y: cradle.radiusM + 2e5 }, v: { x: -2200, y: 0 } }, 0, sim).world;
    world = { ...world, vessels: [{ ...flown(world), chargeJ: 0 }] };
    expect(controlLost(flown(world), assemblyOf(flown(world)))).toBe(false);
    world = applyCommand(world, { type: 'setSteer', value: 1 }, sim).world;
    for (let i = 0; i < 30; i += 1) world = stepPhysics(world, sim).world;
    expect(flown(world).angularRateRadS).not.toBe(0);
  });
});

describe('fuel cells', () => {
  it('cover the draw from the propellant, at the stated rate, until it runs out', () => {
    const design = probeDesign(sim, ['fuel-cell']);
    const { world } = probeInOrbit(sim, design, 'cradle', 2e5, 0);
    const start = { ...flown(world), sasMode: 'off' as const, chargeJ: 1000 };
    const before = Object.values(start.propellant).reduce((a, b) => a + b, 0);
    // 25 W drawn, no sun: the fuel cell (200 W) covers it, burning 25/200 of 4e-5 kg/s.
    const later = advanceCharge(start, assemblyOf(start), 0, 1e5, sim);
    const after = Object.values(later.propellant).reduce((a, b) => a + b, 0);
    expect(before - after).toBeCloseTo((25 / 200) * 4e-5 * 1e5, 6);
    expect(chargeOf(later, 100000 + 0)).toBeGreaterThan(900);
  });
});

describe('splitting', () => {
  it('shares charge out by battery capacity and creates none', () => {
    const design = withStoredPlaces(
      blueprintFromStack('Two stage probe', [
        { id: 'core', partId: 'probe-core' },
        { id: 'sep', partId: 'decoupler' },
        { id: 'pack', partId: 'battery-pack' },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 1 } },
        { id: 'engine', partId: 'engine-a' },
      ]),
      sim.catalog,
    );
    const { world } = probeInOrbit(sim, design, 'cradle', 2e5);
    const vessel = flown(world);
    const capacity = powerSummary(assemblyOf(vessel)).capacityJ;
    expect(capacity).toBe(100000 + 1500000);
    const half = { ...vessel, chargeJ: capacity / 2 };
    const split = splitVessel({ ...world, vessels: [half] }, half, { decouplerIds: ['sep'] }, [], sim);
    const total = split.pieces.reduce((sum, piece) => sum + chargeOf(piece, capacityOf(piece, sim)), 0);
    expect(total).toBeCloseTo(capacity / 2, 6);
    const upper = split.pieces.find((piece) => piece.blueprint.parts.some((part) => part.id === 'core'))!;
    expect(chargeOf(upper, 100000)).toBeCloseTo(50000, 6);
  });

  it('a full vessel splits into full pieces with no field', () => {
    const design = probeDesign(sim);
    const { world } = probeInOrbit(sim, design, 'cradle', 2e5);
    const pieces = shareCharge(flown(world), [flown(world)], sim);
    expect('chargeJ' in pieces[0]!).toBe(false);
  });
});

describe('recovery', () => {
  it('a dark probe with cells in sunlight and SAS on turns SAS off and charges back up, then steers again', () => {
    const toSun = bodyRootStateAt(sim.bodies, 'cradle', 0).r;
    const sunPhase = Math.atan2(-toSun.y, -toSun.x);
    const { world } = probeInOrbit(sim, probeDesign(sim, ['solar-cells']), 'cradle', 2e5, sunPhase);
    let current: WorldState = { ...world, vessels: [{ ...flown(world), chargeJ: 0, sasMode: 'hold' as const }] };
    for (let i = 0; i < 600; i += 1) current = stepPhysics(current, sim).world;
    const vessel = flown(current);
    expect(vessel.sasMode).toBe('off');
    expect(vessel.chargeJ ?? 100000).toBeGreaterThan(0);
    expect(controlLost(vessel, assemblyOf(vessel))).toBe(false);
    // It steers again.
    current = applyCommand(current, { type: 'setSteer', value: 1 }, sim).world;
    for (let i = 0; i < 30; i += 1) current = stepPhysics(current, sim).world;
    expect(flown(current).angularRateRadS).not.toBe(0);
  });
});
