import { describe, expect, it } from 'vitest';
import { bodyRootStateAt, getBody } from '../bodies/system';
import { elementsFromState } from '../orbit/elements';
import { warpIndexOf } from '../testing/golden';
import { testSim } from '../testing/sim';
import { staged } from '../vessel/deltaV';
import { blueprintFromStack } from '../vessel/blueprint';
import { programBrakeAtS, programReadout, type BurnProgram } from './burnProgram';
import { arrivalM, flipBurnCruiseMS } from './flipBurn';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld } from './warp';

/** Flip and burn (2026-12-05): straight at a body, flip, brake, arrive in orbit; with or without a coast. */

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
      {
        id: 'tank',
        partId: engine.startsWith('fusion') ? 'cryo-tank' : 'tank',
        params: { diameterM: 2, lengthM: tankLengthM },
      },
      { id: 'engine', partId: engine },
    ]),
    sim.catalog,
  );
  const wasteW = sim.catalog.parts[engine]?.engine?.fusion?.wasteW ?? 0;
  const count = Math.ceil(wasteW / sim.catalog.parts['radiator']!.radiator!.rejectW);
  const radiators = Array.from({ length: count }, (_, index) => ({
    id: `radiator-${index}`,
    node: index % 2 === 0 ? ('left' as const) : ('right' as const),
    alongM: 0.4 + Math.floor(index / 2) * 0.8,
  }));
  const withRadiators = {
    ...blueprint,
    parts: [
      ...blueprint.parts,
      ...radiators.map(({ id, node, alongM }) => ({
        id,
        partId: 'radiator',
        attachedTo: { instanceId: 'tank', node, alongM },
      })),
    ],
  };
  const radiusM = cradle.radiusM + altitudeM;
  const world = spawnInFlight(
    emptyWorld(),
    withRadiators,
    'cradle',
    { r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(cradle.mu / radiusM) } },
    Math.PI / 2,
    sim,
  ).world;
  const vessel = world.vessels[0]!;
  const fusion = sim.catalog.parts[engine]?.engine?.fusion
    ? {
        fusion: { engine: { status: 'hot' as const, litAtS: -1000, share: 1 } },
      }
    : {};
  const panels = Object.fromEntries(radiators.map(({ id }) => [id, { out: true, atS: -1000 }]));
  // Lit by its stage with the throttle shut, as a player would leave it before handing over to a program.
  const lit = tickWorld({ ...world, vessels: [{ ...vessel, panels, ...fusion }] }, [{ type: 'stage' }, { type: 'setThrottle', value: 0 }], sim).world;
  return lit;
}

const start =
  (program: BurnProgram) =>
  (tick: number): Command[] =>
    tick === 0 ? [{ type: 'setBurnProgram', program }] : [];

const lumen = getBody(sim.bodies, 'lumen');

/** Runs a flip and burn at 1000× warp (warp asked for again whenever it stopped) until it ends, or `ticks` run out. */
function fly(world: WorldState, program: BurnProgram, ticks: number) {
  const events: SimEvent[] = [];
  let current = tickWorld(world, [{ type: 'setBurnProgram', program }], sim).world;
  let coasted = false;
  for (let tick = 0; tick < ticks; tick += 1) {
    const commands: Command[] = current.warpIndex !== RAILS_1000 && tick % 30 === 0 ? [{ type: 'setWarp', index: RAILS_1000 }] : [];
    const result = tickWorld(current, commands, sim);
    current = result.world;
    events.push(...result.events);
    if (activeVessel(current)?.burnProgram?.kind === 'flipBurn' && (activeVessel(current)!.burnProgram as { coasting?: true }).coasting) coasted = true;
    if (result.events.some((event) => event.type === 'burnProgramEnded') || !activeVessel(current)) break;
  }
  return { world: current, events, coasted };
}

const orbitAround = (world: WorldState) => {
  const vessel = activeVessel(world)!;
  const motion = vessel.motion.kind === 'physics' ? { r: vessel.motion.r, v: vessel.motion.v } : null;
  if (!motion) throw new Error(`not in physics: ${vessel.motion.kind}`);
  return {
    bodyId: vessel.bodyId,
    ...elementsFromState(motion, getBody(sim.bodies, vessel.bodyId).mu),
    radiusM: Math.hypot(motion.r.x, motion.r.y),
  };
};

describe('flip and burn', () => {
  it('flies straight to Lumen, flips, brakes and ends in orbit there', () => {
    const { world, events } = fly(ship('fusion-drive', 1_000_000), { kind: 'flipBurn', bodyId: 'lumen' }, 20_000);
    expect(events.filter((event) => event.type === 'destroyed')).toEqual([]);
    const end = events.find((event) => event.type === 'burnProgramEnded');
    // Arriving, the flip and burn turns into Circularize, which ends it.
    expect(end).toMatchObject({ kind: 'circularize', reason: 'done' });
    const orbit = orbitAround(world);
    expect(orbit.bodyId).toBe('lumen');
    expect(orbit.eccentricity).toBeLessThan(0.02);
    expect(orbit.radiusM / arrivalM(lumen)).toBeGreaterThan(0.8);
    expect(orbit.radiusM / arrivalM(lumen)).toBeLessThan(1.3);
  });

  it('coasts between the burns at the cruise speed the fuel allows, on rails, and warp stops to burn again', () => {
    const base = ship('fusion-drive', 1_000_000);
    const cruiseMS = flipBurnCruiseMS(activeVessel(base)!, 'vesper', base.timeS, sim);
    expect(cruiseMS).toBeGreaterThan(5_000);
    const { world, events, coasted } = fly(base, { kind: 'flipBurn', bodyId: 'vesper', cruiseMS }, 60_000);
    expect(coasted).toBe(true);
    expect(events.some((event) => event.type === 'warpStopped' && event.reason === 'flip')).toBe(true);
    expect(events.filter((event) => event.type === 'destroyed')).toEqual([]);
    expect(events.find((event) => event.type === 'burnProgramEnded')).toMatchObject({ kind: 'circularize', reason: 'done' });
    const orbit = orbitAround(world);
    expect(orbit.bodyId).toBe('vesper');
    expect(orbit.eccentricity).toBeLessThan(0.05);
  }, 60_000);

  it('waits, on rails, for the side of the orbit where the escape burn points the right way', () => {
    // From this orbit at time 0, prograde points away from Rust: the ship waits before burning out of Cradle's sphere.
    const { world } = fly(ship('fusion-drive', 1_000_000), { kind: 'flipBurn', bodyId: 'rust', cruiseMS: 10_000 }, 60);
    const vessel = activeVessel(world)!;
    expect(vessel.bodyId).toBe('cradle');
    expect(vessel.motion.kind).toBe('rails');
    expect(vessel.burnProgram).toMatchObject({
      kind: 'flipBurn',
      coasting: true,
    });
    expect(programReadout(vessel, world.timeS, sim)?.flip?.phase).toBe('depart');
    const burnAt = programBrakeAtS(vessel, world.timeS, sim);
    expect(burnAt).not.toBeNull();
    expect(burnAt! - world.timeS).toBeGreaterThan(60);
    // On rails the time is worked out from the saved orbit alone: asked later, or of a copy (as after a reload), it is the same.
    const copy = { ...vessel, motion: JSON.parse(JSON.stringify(vessel.motion)) };
    expect(programBrakeAtS(copy, world.timeS + 30, sim)).toBe(burnAt);
  });

  it('offers no cruise speed when the fuel cannot pay for the trip and its gravity', () => {
    const vessel = activeVessel(ship('fusion-drive', 1_000_000))!;
    // Toward the star the straight line fights its pull the whole way: too dear for this small ship.
    expect(flipBurnCruiseMS(vessel, 'ember', 0, sim)).toBe(0);
    const toLumen = flipBurnCruiseMS(vessel, 'lumen', 0, sim);
    expect(toLumen).toBeGreaterThan(0);
    expect(toLumen).toBeLessThan(flipBurnCruiseMS(vessel, 'lumen', 0, sim, 1e9));
  });

  it('refuses the star, a chemical engine, and the body it is already at', () => {
    const fusion = ship('fusion-drive', 1_000_000);
    const reasonFor = (world: WorldState, program: BurnProgram) =>
      run(world, 3, start(program)).events.find((event) => event.type === 'burnProgramEnded') as { reason?: string } | undefined;
    expect(reasonFor(fusion, { kind: 'flipBurn', bodyId: 'halcyon' })?.reason).toBe('root');
    expect(reasonFor(fusion, { kind: 'flipBurn', bodyId: 'cradle' })?.reason).toBe('sameBody');
    expect(
      reasonFor(ship('engine-v', 300_000), {
        kind: 'flipBurn',
        bodyId: 'lumen',
      })?.reason,
    ).toBe('notBurnWarp');
  });

  it('refuses when the straight line passes the star', () => {
    // A ship around the star on the far side from Rust: the line to Rust runs through Halcyon.
    const rust = getBody(sim.bodies, 'rust');
    const halcyon = getBody(sim.bodies, 'halcyon');
    const at = bodyRootStateAt(sim.bodies, 'rust', 0).r;
    const distance = Math.hypot(at.x, at.y);
    const r = {
      x: (-at.x / distance) * distance,
      y: (-at.y / distance) * distance,
    };
    const speed = Math.sqrt(halcyon.mu / distance);
    const base = ship('fusion-drive', 1_000_000);
    const vessel = activeVessel(base)!;
    const moved = {
      ...base,
      vessels: [
        {
          ...vessel,
          bodyId: 'halcyon',
          motion: {
            kind: 'physics' as const,
            r,
            v: { x: (-r.y / distance) * speed, y: (r.x / distance) * speed },
          },
        },
      ],
    };
    expect(rust.id).toBe('rust');
    const ended = run(moved, 3, start({ kind: 'flipBurn', bodyId: 'rust' })).events.find((event) => event.type === 'burnProgramEnded');
    expect(ended).toMatchObject({ reason: 'starInWay' });
  });
});
