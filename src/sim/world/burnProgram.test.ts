import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { elementsFromState } from '../orbit/elements';
import { warpIndexOf } from '../testing/golden';
import { testSim } from '../testing/sim';
import { staged } from '../vessel/deltaV';
import { blueprintFromStack } from '../vessel/blueprint';
import { speedForApsisMS, type BurnProgram } from './burnProgram';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld, warpFactor } from './warp';
import { programPath } from './programPath';
import { nodeInfo } from './maneuverInfo';

/** Burn programs (2026-12-05, `docs/design-constant-thrust.md` part 1). */

const sim = testSim();
const tuning = sim.catalog.tuning;
const cradle = getBody(sim.bodies, 'cradle');
const RAILS_1000 = warpIndexOf(tuning, 'rails', 1000);

function run(world: WorldState, count: number, script: (tick: number) => Command[] = () => [], until?: (events: readonly SimEvent[]) => boolean) {
  const events: SimEvent[] = [];
  let current = world;
  for (let tick = 0; tick < count; tick += 1) {
    const result = tickWorld(current, script(tick), sim);
    current = result.world;
    events.push(...result.events);
    if (until?.(result.events)) break;
  }
  return { world: current, events };
}

/** A ship in a circular orbit `altitudeM` above Cradle, nose prograde, its engine lit with the throttle shut. */
function ship(engine: string, altitudeM = 1_000_000, tankLengthM = 4): WorldState {
  const blueprint = staged(
    blueprintFromStack('Program test', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'tank', partId: engine.startsWith('fusion') ? 'cryo-tank' : 'tank', params: { diameterM: 2, lengthM: tankLengthM } },
      { id: 'engine', partId: engine },
    ]),
    sim.catalog,
  );
  const wasteW = sim.catalog.parts[engine]?.engine?.fusion?.wasteW ?? 0;
  const count = Math.ceil(wasteW / sim.catalog.parts['radiator']!.radiator!.rejectW);
  const radiators = Array.from({ length: count }, (_, index) => ({ id: `radiator-${index}`, node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: 0.4 + Math.floor(index / 2) * 0.8 }));
  const withRadiators = { ...blueprint, parts: [...blueprint.parts, ...radiators.map(({ id, node, alongM }) => ({ id, partId: 'radiator', attachedTo: { instanceId: 'tank', node, alongM } }))] };
  const radiusM = cradle.radiusM + altitudeM;
  const world = spawnInFlight(emptyWorld(), withRadiators, 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(cradle.mu / radiusM) } }, Math.PI / 2, sim).world;
  const vessel = world.vessels[0]!;
  const fusion = sim.catalog.parts[engine]?.engine?.fusion ? { fusion: { engine: { status: 'hot' as const, litAtS: -1000, share: 1 } } } : {};
  const panels = Object.fromEntries(radiators.map(({ id }) => [id, { out: true, atS: -1000 }]));
  // Lit by its stage with the throttle shut, as a player would leave it before handing over to a program.
  const lit = tickWorld({ ...world, vessels: [{ ...vessel, panels, ...fusion }] }, [{ type: 'stage' }, { type: 'setThrottle', value: 0 }], sim).world;
  return lit;
}

const orbit = (world: WorldState) => {
  const vessel = activeVessel(world)!;
  if (vessel.motion.kind !== 'physics') throw new Error('not in physics');
  return elementsFromState({ r: vessel.motion.r, v: vessel.motion.v }, getBody(sim.bodies, vessel.bodyId).mu);
};

const start = (program: BurnProgram) => (tick: number): Command[] => (tick === 0 ? [{ type: 'setBurnProgram', program }] : []);
const ended = (events: readonly SimEvent[]) => events.some((event) => event.type === 'burnProgramEnded');

describe('burn programs', () => {
  it('finds the Hohmann speed for an apoapsis from a circular orbit', () => {
    const r = cradle.radiusM + 200_000;
    const R = cradle.radiusM + 2_000_000;
    const speed = speedForApsisMS({ x: r, y: 0 }, { x: 0, y: 1 }, R, cradle.mu)!;
    expect(speed).toBeCloseTo(Math.sqrt(cradle.mu / r) * Math.sqrt((2 * R) / (r + R)), 6);
    // Lowering: the periapsis speed formula gives the slower speed.
    const low = speedForApsisMS({ x: r, y: 0 }, { x: 0, y: 1 }, cradle.radiusM, cradle.mu)!;
    expect(low).toBeLessThan(Math.sqrt(cradle.mu / r));
  });

  it('raises the apoapsis with a chemical engine at 1× and lands on the target', () => {
    const target = 1_500_000;
    const { world, events } = run(ship('engine-v', 300_000), 60 * 120, start({ kind: 'apoapsis', altitudeM: target }), ended);
    const end = events.find((event) => event.type === 'burnProgramEnded');
    expect(end).toMatchObject({ kind: 'apoapsis', reason: 'done' });
    const vessel = activeVessel(world)!;
    expect(vessel.burnProgram).toBeUndefined();
    expect(vessel.throttle).toBe(0);
    // Within 1 km: with the KSP-style Vacuum Engine (Isp 345, 700 kg) the program stops about 530 m short.
    expect(orbit(world).apoapsisRadiusM - cradle.radiusM).toBeGreaterThan(target - 1_000);
    expect(orbit(world).apoapsisRadiusM - cradle.radiusM).toBeLessThan(target + 2_000);
  });

  it('lowers the periapsis retrograde', () => {
    const target = 50_000;
    const { world, events } = run(ship('engine-v', 300_000), 60 * 120, start({ kind: 'periapsis', altitudeM: target }), ended);
    expect(events.find((event) => event.type === 'burnProgramEnded')).toMatchObject({ reason: 'done' });
    expect(Math.abs(orbit(world).periapsisRadiusM - cradle.radiusM - target)).toBeLessThan(2_000);
  });

  it('burns a set Δv and stops', () => {
    const before = ship('engine-v', 300_000);
    const v0 = activeVessel(before)!.motion as { v: { x: number; y: number } };
    const { world } = run(before, 60 * 60, start({ kind: 'deltaV', side: 'prograde', leftMS: 100 }), ended);
    const v1 = activeVessel(world)!.motion as { v: { x: number; y: number } };
    // In a circular orbit a short prograde burn adds its Δv to the speed, less a little turning by gravity.
    const gained = Math.hypot(v1.v.x, v1.v.y) - Math.hypot(v0.v.x, v0.v.y);
    expect(gained).toBeGreaterThan(97);
    expect(gained).toBeLessThan(101);
  });

  it('circularizes an elliptical orbit', () => {
    const raised = run(ship('engine-v', 300_000), 60 * 120, start({ kind: 'apoapsis', altitudeM: 800_000 }), ended).world;
    expect(orbit(raised).eccentricity).toBeGreaterThan(0.05);
    const { world, events } = run(raised, 60 * 120, start({ kind: 'circularize' }), ended);
    expect(events.find((event) => event.type === 'burnProgramEnded')).toMatchObject({ kind: 'circularize', reason: 'done' });
    expect(orbit(world).eccentricity).toBeLessThan(0.002);
  });

  it('ends at once with no engine lit', () => {
    const world = ship('engine-v', 300_000);
    const unlit = { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, nextStage: 0 })) };
    const { events } = run(unlit, 3, start({ kind: 'deltaV', side: 'prograde', leftMS: 50 }));
    expect(events.find((event) => event.type === 'burnProgramEnded')).toMatchObject({ reason: 'noEngine' });
  });

  it('is taken over by the throttle keys and by choosing a SAS mode', () => {
    const throttled = run(ship('engine-v', 300_000), 10, (tick) => (tick === 0 ? [{ type: 'setBurnProgram', program: { kind: 'deltaV', side: 'prograde', leftMS: 500 } }] : tick === 5 ? [{ type: 'setThrottle', value: 0.5 }] : []));
    expect(throttled.events.find((event) => event.type === 'burnProgramEnded')).toMatchObject({ reason: 'takenOver' });
    expect(activeVessel(throttled.world)!.throttle).toBe(0.5);
    const sas = run(ship('engine-v', 300_000), 10, (tick) => (tick === 0 ? [{ type: 'setBurnProgram', program: { kind: 'deltaV', side: 'prograde', leftMS: 500 } }] : tick === 5 ? [{ type: 'setSasMode', mode: 'retrograde' }] : []));
    expect(activeVessel(sas.world)!.burnProgram).toBeUndefined();
    expect(activeVessel(sas.world)!.sasMode).toBe('retrograde');
  });

  it('burns a node automatically, from its start', () => {
    const world = ship('engine-v', 300_000);
    const nodeAt = world.timeS + 60;
    const { events } = run(world, 60 * 180, (tick) => (tick === 0 ? [{ type: 'setNode', timeS: nodeAt, progradeMS: 150, radialMS: 0 }, { type: 'setBurnProgram', program: { kind: 'node' } }] : []), ended);
    expect(events.some((event) => event.type === 'nodeCompleted')).toBe(true);
    const end = events.find((event) => event.type === 'burnProgramEnded');
    expect(end).toMatchObject({ kind: 'node', reason: 'done' });
    // It waited for the start (half the burn before the node), not burning at once.
    expect(end!.timeS).toBeGreaterThan(nodeAt - 60);
  });

  it('spirals a fusion ship out in burn warp, ends on the target and drops the warp', () => {
    const target = 3_000_000;
    const { world, events } = run(
      ship('fusion-drive', 1_000_000),
      4000,
      (tick) => (tick === 0 ? [{ type: 'setBurnProgram', program: { kind: 'apoapsis', altitudeM: target } }] : tick === 1 ? [{ type: 'setWarp', index: RAILS_1000 }] : []),
      ended,
    );
    expect(events.find((event) => event.type === 'burnProgramEnded')).toMatchObject({ reason: 'done' });
    expect(events.some((event) => event.type === 'warpStopped' && event.reason === 'program')).toBe(true);
    expect(warpFactor(world, tuning)).toBe(1);
    expect(Math.abs(orbit(world).apoapsisRadiusM - cradle.radiusM - target)).toBeLessThan(target * 0.01);
  });

  it('leaves a vessel with no program exactly as it was', () => {
    const world = ship('engine-v', 300_000);
    const a = run(world, 30).world;
    const b = run(world, 30).world;
    expect(a).toEqual(b);
    expect(activeVessel(a)!.burnProgram).toBeUndefined();
  });

  it('draws the program\'s path ahead, ending where flying it ends', () => {
    const target = 3_000_000;
    const program: BurnProgram = { kind: 'apoapsis', altitudeM: target };
    const world = ship('fusion-drive', 1_000_000);
    const path = programPath(world, sim, program)!;
    expect(path.complete).toBe(true);
    expect(path.burn.length).toBeGreaterThan(10);
    expect(path.after.length).toBeGreaterThan(10);
    const flown = run(world, 4000, (tick) => (tick === 0 ? [{ type: 'setBurnProgram', program }] : tick === 1 ? [{ type: 'setWarp', index: RAILS_1000 }] : []), ended).world;
    const end = path.burn[path.burn.length - 1]!;
    const at = (activeVessel(flown)!.motion as { r: { x: number; y: number } }).r;
    // The same step and the same code: the drawn end is where the flown burn ends (within a few km over thousands of km).
    expect(Math.hypot(end.x - at.x, end.y - at.y)).toBeLessThan(20_000);
  });

  it('flags a node burn that lasts a large share of the orbit as long', () => {
    const ion = ship('engine-ion', 1_000_000);
    const placed = tickWorld(ion, [{ type: 'setNode', timeS: ion.timeS + 600, progradeMS: 300, radialMS: 0 }], sim).world;
    expect(nodeInfo(activeVessel(placed)!, placed.timeS, sim)!.longBurn).toBe(true);
    const chemical = ship('engine-v', 300_000);
    const short = tickWorld(chemical, [{ type: 'setNode', timeS: chemical.timeS + 600, progradeMS: 100, radialMS: 0 }], sim).world;
    expect(nodeInfo(activeVessel(short)!, short.timeS, sim)!.longBurn).toBe(false);
  });
});
