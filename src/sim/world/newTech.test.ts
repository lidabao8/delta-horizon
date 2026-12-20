import { describe, expect, it } from 'vitest';
import { G0_MS2 } from '../constants';
import type { Blueprint } from '../data/blueprintSchema';
import { powerSummary } from '../power/summary';
import { probeInOrbit, probeInOrbitOut } from '../testing/probes';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { vesselAssembly } from '../vessel/merged';
import { withStoredPlaces } from '../vessel/placement';
import { availableTorqueNm, electricDrawW, engineStatus } from './advanceVessel';
import { advanceCharge, powerReadout } from './charge';
import { toRails } from './rails';
import { stepWorld } from './step';
import { flightReadouts } from './readouts';
import { spawnInFlight } from './spawn';
import { emptyWorld } from './state';
import { tickWorld } from './warp';
import type { SimEvent } from './events';
import { capsuleParts, stack } from '../testing/designs';
import { activeVessel, type VesselState, type WorldState } from './state';

/** Milestone 12t: electric engines, RTGs, reactors with radiators, and the reaction wheel. */
const sim = testSim();
const catalog = sim.catalog;

/** A probe core over `parts` (stack parts, top first), with `sides` hung in mirrored pairs on the first tank. */
function craft(parts: [string, string, Record<string, number>?][], sides: string[] = []): Blueprint {
  const base = blueprintFromStack('Craft', [{ id: 'core', partId: 'probe-core' }, ...parts.map(([id, partId, params]) => ({ id, partId, ...(params ? { params } : {}) }))]);
  const tank = parts.find(([, partId]) => partId === 'tank')![0];
  const hung = sides.flatMap((partId, index) => (['left', 'right'] as const).map((node) => ({ id: `${partId}-${index}-${node}`, partId, attachedTo: { instanceId: tank, node, alongM: 0.3 } })));
  return withStoredPlaces({ ...base, parts: [...base.parts, ...hung] }, catalog);
}

const ionProbe = craft([
  ['pack', 'battery-pack'],
  ['tank', 'tank', { diameterM: 0.8, lengthM: 0.6 }],
  ['ion', 'engine-ion'],
]);

/** The probe in a 200 km orbit with its engine lit at full throttle and `chargeJ` in its batteries. */
function lit(chargeJ: number): WorldState {
  const made = probeInOrbit(sim, ionProbe, 'cradle', 200_000);
  const world = made.world;
  const vessel = { ...activeVessel(world)!, chargeJ, sasMode: 'off' as const };
  return stepWorld({ ...world, vessels: [vessel] }, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim).world;
}

const run = (world: WorldState, seconds: number): WorldState => {
  let current = world;
  for (let i = 0; i < seconds * 60; i += 1) current = stepWorld(current, [], sim).world;
  return current;
};

describe('electric engines (Milestone 12t)', () => {
  it('an ion engine draws its power while it burns, and stops when the battery is empty', () => {
    const start = lit(20_000);
    const vessel = activeVessel(start)!;
    const assembly = vesselAssembly(vessel, catalog);
    expect(engineStatus(vessel, assembly).burning).toBe(true);
    expect(electricDrawW(vessel, assembly)).toBeCloseTo(1_000, 6);
    // 1,025 W (engine and core) from 20 kJ: empty in about 20 s.
    const later = activeVessel(run(start, 30))!;
    expect(later.chargeJ).toBe(0);
    expect(engineStatus(later, vesselAssembly(later, catalog)).burning).toBe(false);
    expect(electricDrawW(later, vesselAssembly(later, catalog))).toBe(0);
  });

  it('burns propellant at thrust / (Isp g0), the rocket equation’s mass flow (about 0.038 kg/s)', () => {
    const start = lit(1_000_000);
    const before = activeVessel(start)!.propellant['tank']!;
    const after = activeVessel(run(start, 10))!.propellant['tank']!;
    const engine = catalog.parts['engine-ion']!.engine!;
    expect((before - after) / 10).toBeCloseTo(engine.thrustVacN / (engine.ispVacS * G0_MS2), 4);
  });

  it('the Power panel shows the engine’s draw', () => {
    const vessel = activeVessel(lit(1_000_000))!;
    const readout = powerReadout(vessel, 0, sim, electricDrawW(vessel, vesselAssembly(vessel, catalog)))!;
    expect(readout.drawW).toBeGreaterThan(1_000);
  });

  it('a vessel with no electric engine is untouched by the new rules (no draw, nothing to burn on)', () => {
    const plain = craft([['tank', 'tank', { diameterM: 0.8, lengthM: 0.6 }], ['engine', 'engine-l']]);
    const vessel = activeVessel(probeInOrbit(sim, plain, 'cradle', 200_000).world)!;
    expect(electricDrawW(vessel, vesselAssembly(vessel, catalog))).toBe(0);
    expect(powerSummary(vesselAssembly(vessel, catalog))).toMatchObject({ generatorW: 0, radiatorRejectW: 0, electric: false });
  });
});

describe('power that needs no sun (Milestone 12t)', () => {
  const charge = (design: Blueprint, startJ: number, seconds: number): number => {
    let vessel: VesselState = toRails({ ...activeVessel(probeInOrbit(sim, design, 'cradle', 200_000).world)!, chargeJ: startJ, sasMode: 'off' }, 0);
    const assembly = vesselAssembly(vessel, catalog);
    for (let t = 0; t < seconds; t += 60) vessel = advanceCharge(vessel, assembly, t, t + 60, sim);
    return vessel.chargeJ ?? powerSummary(assembly).capacityJ;
  };

  it('RTGs charge a probe with no sun needed: a mirrored pair makes 200 W against the core’s 25 W', () => {
    const withRtg = craft([['tank', 'tank', { diameterM: 0.8, lengthM: 0.6 }], ['engine', 'engine-l']], ['rtg']);
    // 300 s, so the core's 100 kJ battery does not fill: on rails no SAS draws.
    const gained = charge(withRtg, 10_000, 300) - 10_000;
    expect(gained).toBeCloseTo((200 - 25) * 300, -2);
  });

  it('a reactor gives power only in the share of its waste heat the radiators can reject', () => {
    const summaryOf = (sides: string[]) => powerSummary(vesselAssembly(activeVessel(probeInOrbit(sim, craft([['reactor', 'reactor'], ['tank', 'tank', { diameterM: 1.25, lengthM: 0.6 }], ['engine', 'engine-l']], sides), 'cradle', 200_000).world)!, catalog));
    expect(summaryOf([]).generatorW).toBe(0);
    // One mirrored pair of radiators rejects 6 MW, more than the reactor's 1 MW of waste: full output.
    expect(summaryOf(['radiator']).generatorW).toBe(3_000);
  });
});

describe('the reaction wheel (Milestone 12t)', () => {
  it('adds its torque to the command part’s, and nothing to a stage with no command part', () => {
    const withWheel = craft([['wheel', 'reaction-wheel'], ['tank', 'tank', { diameterM: 1.25, lengthM: 0.6 }], ['engine', 'engine-l']]);
    const vessel = activeVessel(probeInOrbit(sim, withWheel, 'cradle', 200_000).world)!;
    expect(availableTorqueNm(vesselAssembly(vessel, catalog))).toBe(400 + 3_000);
    const stageOnly = blueprintFromStack('Stage', [{ id: 'wheel', partId: 'reaction-wheel' }, { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 0.6 } }]);
    expect(availableTorqueNm(vesselAssembly({ ...vessel, blueprint: stageOnly }, catalog))).toBe(0);
  });
});

describe('the nuclear engine’s heat (Milestone 12t)', () => {
  /** A nuclear stage in orbit burning at full throttle for `seconds`, with `radiators` mirrored pairs; the peak heat and whether a part was lost. */
  function burn(radiators: number, seconds: number): { peak: number; lost: boolean } {
    const design = craft([['tank', 'tank', { diameterM: 1.25, lengthM: 4 }], ['engine', 'engine-n']], Array.from({ length: radiators }, () => 'radiator'));
    // Radiators unfold (2026-11-30): out, as a player sets them before a long burn.
    const made = probeInOrbitOut(sim, design, 'cradle', 400_000);
    let world = stepWorld({ ...made.world, vessels: [{ ...activeVessel(made.world)!, sasMode: 'off' }] }, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim).world;
    let peak = 0;
    let lost = false;
    for (let i = 0; i < seconds * 60 && activeVessel(world); i += 1) {
      const result = stepWorld(world, [], sim);
      world = result.world;
      if (result.events.some((event) => event.type === 'partLost' || event.type === 'destroyed')) lost = true;
      const vessel = activeVessel(world);
      if (vessel) peak = Math.max(peak, flightReadouts(vessel, world.timeS, sim).heatFraction);
    }
    return { peak, lost };
  }

  it('overheats in a long burn without radiators (about 7 minutes), and stays cool with one mirrored pair', () => {
    expect(burn(0, 520).lost).toBe(true);
    const cooled = burn(1, 520);
    expect(cooled.lost).toBe(false);
    expect(cooled.peak).toBeLessThan(0.6);
  }, 300_000);
});

describe('the inflatable heat shield (Milestone 12t)', () => {
  /** A capsule with a shield in front entering `bodyId`'s air, the stage key (parachute and shield) pressed after 10 s. */
  function enter(shieldId: string, bodyId: string, horizontalMS: number, downMS: number, topM: number): { events: SimEvent[]; peakHeat: number; landed: boolean; speedAt10kmMS: number } {
    const pod = stack('Entry pod', [['shield', shieldId], ...capsuleParts]);
    const body = sim.bodies.bodies[bodyId]!;
    let world = spawnInFlight(emptyWorld(), pod, bodyId, { r: { x: 0, y: body.radiusM + topM } , v: { x: horizontalMS, y: -downMS } }, Math.atan2(-downMS, horizontalMS), sim).world;
    world = tickWorld(world, [{ type: 'setSasMode', mode: 'prograde' }, { type: 'setVelocityReference', reference: 'orbit' }], sim).world;
    const events: SimEvent[] = [];
    let peakHeat = 0;
    let landed = false;
    let speedAt10kmMS = NaN;
    for (let i = 0; i < 60 * 9000 && activeVessel(world) && !landed; i += 1) {
      const result = tickWorld(world, i === 600 ? [{ type: 'stage' }] : [], sim);
      world = result.world;
      events.push(...result.events);
      const vessel = activeVessel(world);
      if (!vessel) break;
      const readouts = flightReadouts(vessel, world.timeS, sim);
      peakHeat = Math.max(peakHeat, readouts.heatFraction);
      if (Number.isNaN(speedAt10kmMS) && readouts.altitudeM < 10_000) speedAt10kmMS = readouts.surfaceSpeedMS;
      landed = readouts.landed;
    }
    return { events, peakHeat, landed, speedAt10kmMS };
  }

  it('inflates with the stage key: the part is 3.25 m across (4 m before the 2026-11-30 0.8 scale), with the same mass', () => {
    const pod = stack('Entry pod', [['shield', 'inflatable-shield'], ...capsuleParts]);
    const world = spawnInFlight(emptyWorld(), pod, 'cradle', { r: { x: 0, y: 640_000 + 300_000 }, v: { x: 2_200, y: 0 } }, 0, sim).world;
    const before = vesselAssembly(activeVessel(world)!, catalog).allParts.find((part) => part.instanceId === 'shield')!;
    const after = vesselAssembly(activeVessel(tickWorld(world, [{ type: 'stage' }], sim).world)!, catalog).allParts.find((part) => part.instanceId === 'shield')!;
    expect(before.diameterM).toBe(1);
    expect(after.diameterM).toBe(3.25);
    expect(after.dryMassKg).toBe(before.dryMassKg);
  });

  // 2026-12-13: Vesper's air heats 150 times harder (`heatFactor`); the inflatable now copes up to about 2,200 m/s (was 2,700).
  it('a capsule entering Vesper at 2,200 m/s lands behind it, within its limit (its ablator wears over a wider face)', () => {
    const { events, peakHeat, landed } = enter('inflatable-shield', 'vesper', 2200, 400, 139_000);
    expect(events.some((event) => event.type === 'destroyed' || event.type === 'partLost')).toBe(false);
    expect(peakHeat).toBeLessThan(0.9);
    expect(landed).toBe(true);
  }, 120_000);

  it('brakes harder than the rigid shield in Rust’s thin air', () => {
    const rigid = enter('heat-shield', 'rust', 1500, 900, 59_000);
    const inflated = enter('inflatable-shield', 'rust', 1500, 900, 59_000);
    console.log(`Rust entry at 1,500 m/s: speed at 10 km ${rigid.speedAt10kmMS.toFixed(0)} m/s with the rigid shield, ${inflated.speedAt10kmMS.toFixed(0)} m/s inflated`);
    expect(inflated.speedAt10kmMS).toBeLessThan(rigid.speedAt10kmMS * 0.8);
  }, 120_000);
});
