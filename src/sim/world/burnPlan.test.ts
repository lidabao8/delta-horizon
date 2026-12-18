import { describe, expect, it } from 'vitest';
import { bodyRootStateAt, getBody } from '../bodies/system';
import { anchorPath, pathFromNow } from '../../app/pathAnchor';
import { elementsFromState } from '../orbit/elements';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { warpIndexOf } from '../testing/golden';
import { testSim } from '../testing/sim';
import { staged } from '../vessel/deltaV';
import { blueprintFromStack } from '../vessel/blueprint';
import { insertBurnAt, planFromDraft, planTimeline, TEMPLATES } from '../../ui/flightPlanEditor';
import { stopSpeedMS, validPlan, type PlanProgram } from './burnPlan';
import { programReadout } from './burnProgram';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { planStepSpans, programPath } from './programPath';
import { railsBlocker } from './rails';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld } from './warp';

/** Flight plans (2026-12-17): steps flown one after the other, with the map's path drawn before the start. */

const sim = testSim();
const cradle = getBody(sim.bodies, 'cradle');
const RAILS_1000 = warpIndexOf(sim.catalog.tuning, 'rails', 1000);

/** A fusion ship in a circular orbit 1,000 km above Cradle, its engine lit with the throttle shut (as in `flipBurn.test.ts`). */
function ship(): WorldState {
  const engine = 'fusion-drive';
  const blueprint = staged(
    blueprintFromStack('Plan test', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } },
      { id: 'engine', partId: engine },
    ]),
    sim.catalog,
  );
  const wasteW = sim.catalog.parts[engine]!.engine!.fusion!.wasteW;
  const count = Math.ceil(wasteW / sim.catalog.parts['radiator']!.radiator!.rejectW);
  const radiators = Array.from({ length: count }, (_, index) => ({
    id: `radiator-${index}`,
    partId: 'radiator',
    attachedTo: { instanceId: 'tank', node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: 0.4 + Math.floor(index / 2) * 0.8 },
  }));
  const radiusM = cradle.radiusM + 1_000_000;
  const world = spawnInFlight(
    emptyWorld(),
    { ...blueprint, parts: [...blueprint.parts, ...radiators] },
    'cradle',
    { r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(cradle.mu / radiusM) } },
    Math.PI / 2,
    sim,
  ).world;
  const vessel = world.vessels[0]!;
  const panels = Object.fromEntries(radiators.map(({ id }) => [id, { out: true, atS: -1000 }]));
  const fusion = { engine: { status: 'hot' as const, litAtS: -1000, share: 1 } };
  return tickWorld({ ...world, vessels: [{ ...vessel, panels, fusion }] }, [{ type: 'stage' }, { type: 'setThrottle', value: 0 }], sim).world;
}

const template = (name: string, targetId: string): PlanProgram => {
  const found = TEMPLATES.find((entry) => entry.name === name)!;
  const plan = planFromDraft(targetId, found.steps());
  if (typeof plan === 'string') throw new Error(plan);
  return plan;
};

/** Flies a plan at 1000× warp (asked for again whenever it stopped) until it ends or `ticks` run out. */
function fly(world: WorldState, plan: PlanProgram, ticks: number) {
  const first = tickWorld(world, [{ type: 'setBurnProgram', program: plan }], sim);
  const events: SimEvent[] = [...first.events];
  let current = first.world;
  let railed = false;
  for (let tick = 0; tick < ticks; tick += 1) {
    const commands: Command[] = current.warpIndex !== RAILS_1000 && tick % 30 === 0 ? [{ type: 'setWarp', index: RAILS_1000 }] : [];
    const result = tickWorld(current, commands, sim);
    current = result.world;
    events.push(...result.events);
    const vessel = activeVessel(current);
    if (vessel?.burnProgram?.kind === 'plan' && vessel.motion.kind === 'rails') railed = true;
    if (result.events.some((event) => event.type === 'burnProgramEnded') || !vessel) break;
  }
  return { world: current, events, railed };
}

const orbitAround = (world: WorldState) => {
  const vessel = activeVessel(world)!;
  if (vessel.motion.kind !== 'physics') throw new Error(`not in physics: ${vessel.motion.kind}`);
  const motion = { r: vessel.motion.r, v: vessel.motion.v };
  return { bodyId: vessel.bodyId, ...elementsFromState(motion, getBody(sim.bodies, vessel.bodyId).mu) };
};

describe('flight plans', () => {
  it('builds the ready-made plans from the window and refuses what makes no sense', () => {
    const flip = template('Flip at halfway', 'lumen');
    expect(flip.steps.map((step) => step.kind)).toEqual(['burn', 'brake', 'program']);
    expect(validPlan(flip, sim.bodies)).toBe(true);
    expect(validPlan(template('Burn, coast, brake', 'lumen'), sim.bodies)).toBe(true);
    // Target steps with no target, a started plan, an unknown body, a throttle of 0, a coast that burns Δv.
    expect(planFromDraft(null, TEMPLATES[0]!.steps())).toMatch(/Step 1 needs a target/);
    expect(validPlan({ ...flip, index: 1 }, sim.bodies)).toBe(false);
    expect(validPlan({ ...flip, targetId: 'nowhere' }, sim.bodies)).toBe(false);
    expect(validPlan({ ...flip, steps: [{ kind: 'brake', throttle: 0 }] }, sim.bodies)).toBe(false);
    expect(validPlan({ kind: 'plan', index: 0, steps: [{ kind: 'coast', until: { kind: 'deltaV', ms: 10 } }] }, sim.bodies)).toBe(false);
    // Orbit-only steps need no target.
    expect(validPlan({ kind: 'plan', index: 0, steps: [{ kind: 'burn', aim: 'prograde', throttle: 0.5, until: { kind: 'deltaV', ms: 100 } }] }, sim.bodies)).toBe(true);
  });

  it('stops from the speed √(2·0.8·a·d), and below light speed when relativity is on', () => {
    expect(stopSpeedMS(10, 1e6, false)).toBeCloseTo(Math.sqrt(2 * 0.8 * 10 * 1e6), 6);
    expect(stopSpeedMS(10, 1e6, true) / stopSpeedMS(10, 1e6, false)).toBeCloseTo(1, 6);
    expect(stopSpeedMS(100, 1e20, true)).toBeLessThan(SPEED_OF_LIGHT_MS);
    expect(stopSpeedMS(100, 1e20, true)).toBeGreaterThan(0.99 * SPEED_OF_LIGHT_MS);
  });

  it('burns a set Δv prograde and ends, the apoapsis raised', () => {
    const plan: PlanProgram = { kind: 'plan', index: 0, steps: [{ kind: 'burn', aim: 'prograde', throttle: 1, until: { kind: 'deltaV', ms: 200 } }] };
    const before = orbitAround(ship());
    const { world, events } = fly(ship(), plan, 20_000);
    expect(events.find((event) => event.type === 'burnProgramEnded')).toMatchObject({ kind: 'plan', reason: 'done' });
    const after = orbitAround(world);
    expect(after.semiMajorAxisM).toBeGreaterThan(before.semiMajorAxisM);
  });

  it('flies "Flip at halfway" to Lumen: full thrust, flip, brake, circularize, ending in orbit there', () => {
    const plan = template('Flip at halfway', 'lumen');
    const { world, events } = fly(ship(), plan, 30_000);
    expect(events.filter((event) => event.type === 'destroyed')).toEqual([]);
    expect(events.filter((event) => event.type === 'burnPlanStep').map((event) => (event as { index: number }).index)).toEqual([0, 1, 2]);
    expect(events.find((event) => event.type === 'burnProgramEnded' && event.kind === 'plan')).toMatchObject({ reason: 'done' });
    const orbit = orbitAround(world);
    expect(orbit.bodyId).toBe('lumen');
    expect(orbit.eccentricity).toBeLessThan(0.05);
  }, 60_000);

  it('flies "Burn, coast, brake" to Lumen: the coast goes on rails and warp stops before the brake', () => {
    const plan = template('Burn, coast, brake', 'lumen');
    const { world, events, railed } = fly(ship(), plan, 60_000);
    expect(railed).toBe(true);
    expect(events.some((event) => event.type === 'warpStopped' && event.reason === 'flip')).toBe(true);
    expect(events.filter((event) => event.type === 'destroyed')).toEqual([]);
    expect(events.find((event) => event.type === 'burnProgramEnded' && event.kind === 'plan')).toMatchObject({ reason: 'done' });
    expect(orbitAround(world).bodyId).toBe('lumen');
  }, 60_000);

  it('may go on rails only while it rests', () => {
    const world = ship();
    const vessel = activeVessel(world)!;
    const coast: PlanProgram = { kind: 'plan', targetId: 'lumen', index: 0, steps: [{ kind: 'coast', until: { kind: 'time', s: 100 } }] };
    expect(railsBlocker({ ...vessel, burnProgram: coast }, sim)).toBe('thrusting');
    expect(railsBlocker({ ...vessel, burnProgram: { ...coast, stepStartS: 0 } }, sim)).toBeNull();
    const burn: PlanProgram = { kind: 'plan', index: 0, stepStartS: 0, steps: [{ kind: 'burn', aim: 'prograde', throttle: 1, until: { kind: 'time', s: 10 } }] };
    expect(railsBlocker({ ...vessel, burnProgram: burn }, sim)).toBe('thrusting');
  });

  it('draws the path before the start, reaching Lumen, and shows the step it flies', () => {
    const world = ship();
    const plan = template('Burn, coast, brake', 'lumen');
    // As the map flies it (20,000 steps at most, a little each frame): the whole plan, ending in orbit round Lumen.
    const path = programPath(world, sim, plan, 20_000);
    expect(path).not.toBeNull();
    expect(path!.complete).toBe(true);
    expect(path!.burn.at(-1)!.bodyId).toBe('lumen');
    expect(path!.after.length).toBeGreaterThan(10);
    const started = tickWorld(world, [{ type: 'setBurnProgram', program: plan }], sim).world;
    const readout = programReadout(activeVessel(started)!, started.timeS, sim);
    expect(readout?.plan).toMatchObject({ index: 0, count: 4 });
  });

  it('flies a burn picked on the map: coasts to the picked time, then burns the node Δv held at its angle to prograde', () => {
    const world = ship();
    const atS = world.timeS + 600;
    const plan: PlanProgram = {
      kind: 'plan',
      index: 0,
      steps: [
        { kind: 'coast', until: { kind: 'at', s: atS } },
        { kind: 'node', progradeMS: 150, radialMS: 0, throttle: 1 },
      ],
    };
    expect(validPlan(plan, sim.bodies)).toBe(true);
    expect(validPlan({ ...plan, steps: [{ kind: 'node', progradeMS: Number.NaN, radialMS: 0, throttle: 1 }] }, sim.bodies)).toBe(false);
    // The map's path marks the burn where the picked time comes.
    const path = programPath(world, sim, plan, 20_000);
    expect(path!.complete).toBe(true);
    const burnMark = path!.marks.find((mark) => mark.index === 1)!;
    expect(burnMark.timeS).toBeGreaterThanOrEqual(atS - 1e-6);
    expect(burnMark.timeS).toBeLessThan(atS + 60);
    expect(path!.after.every((point) => point.timeS !== undefined)).toBe(true);
    const before = orbitAround(world);
    const { world: flown, events } = fly(world, plan, 30_000);
    expect(events.find((event) => event.type === 'burnProgramEnded')).toMatchObject({ kind: 'plan', reason: 'done' });
    expect(flown.timeS).toBeGreaterThan(atS);
    const after = orbitAround(flown);
    expect(after.semiMajorAxisM).toBeGreaterThan(before.semiMajorAxisM * 1.05);
  });

  it('adds a burn where a click on the path lands: inside a coast, after a burning step, or past the end', () => {
    const drafts = TEMPLATES[1]!.steps(); // burn, coast, brake, program
    const timeline = planTimeline(
      [
        { index: 0, timeS: 0 },
        { index: 1, timeS: 100 },
        { index: 2, timeS: 500 },
        { index: 3, timeS: 900 },
        { index: 4, timeS: 1000 },
      ],
      drafts.length,
    );
    expect(timeline).toEqual({ starts: [0, 100, 500, 900], endS: 1000 });
    const inCoast = insertBurnAt(drafts, timeline, 300);
    if (typeof inCoast === 'string') throw new Error(inCoast);
    expect(inCoast.drafts.map((step) => step.kind)).toEqual(['burn', 'coast', 'node', 'coast', 'brake', 'program']);
    expect(inCoast.drafts[1]).toMatchObject({ until: 'at', untilValue: '300' });
    expect(inCoast.node).toBe(2);
    const inBurn = insertBurnAt(drafts, timeline, 50);
    if (typeof inBurn === 'string') throw new Error(inBurn);
    expect(inBurn.drafts.map((step) => step.kind)).toEqual(['burn', 'node', 'coast', 'brake', 'program']);
    expect(inBurn.words).toMatch(/after step 1/);
    const pastEnd = insertBurnAt(drafts, timeline, 2000);
    if (typeof pastEnd === 'string') throw new Error(pastEnd);
    expect(pastEnd.drafts.map((step) => step.kind)).toEqual(['burn', 'coast', 'brake', 'program', 'coast', 'node']);
    expect(pastEnd.node).toBe(5);
    // A step passed within one tick starts with the next; a step never reached cannot be clicked.
    expect(planTimeline([{ index: 0, timeS: 0 }, { index: 2, timeS: 40 }], 4)).toEqual({ starts: [0, 40, 40, Number.POSITIVE_INFINITY], endS: null });
  });
  it('draws a planned burn with its handles, smooth curves, the engine part marked, each step timed, and on past an escape', () => {
    const world = ship();
    const atS = world.timeS + 600;
    const plan = (progradeMS: number): PlanProgram => ({
      kind: 'plan',
      index: 0,
      steps: [
        { kind: 'coast', until: { kind: 'at', s: atS } },
        { kind: 'node', progradeMS, radialMS: 0, throttle: 1 },
      ],
    });
    // A new burn (no Δv yet) is passed within one tick, but still gets its mark, so the map shows its handles (2026-12-17).
    const blank = programPath(world, sim, plan(0), 20_000)!;
    expect(blank.marks.map((mark) => mark.index)).toEqual([0, 1, 2]);
    // The coast is drawn in small turns round the body (no few-sided polygon): under 1° a point.
    const turn = (points: readonly { x: number; y: number; bodyId: string }[]): number => {
      let most = 0;
      for (let i = 1; i < points.length; i += 1) {
        const a = points[i - 1]!;
        const b = points[i]!;
        if (a.bodyId !== b.bodyId) continue;
        most = Math.max(most, Math.abs(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y)));
      }
      return most;
    };
    expect(turn(blank.burn)).toBeLessThan(Math.PI / 180);
    expect(turn(blank.after)).toBeLessThan(Math.PI / 180);
    // A real burn: its engine part is marked lit and timed; the coast before it is not.
    const burn = programPath(world, sim, plan(500), 20_000)!;
    expect(burn.burn.some((point) => point.lit)).toBe(true);
    expect(burn.burn.filter((point) => (point.timeS ?? 0) < atS - 1).some((point) => point.lit)).toBe(false);
    const spans = planStepSpans(burn);
    expect(spans[0]!.spanS).toBeCloseTo(600, -1);
    expect(spans[0]!.burnS).toBe(0);
    expect(spans[1]!.burnS).toBeGreaterThan(0);
    expect(spans[1]!.spanS).toBeCloseTo(spans[1]!.burnS, 0);
    // Past escape speed the dashed path goes on out of Cradle's sphere and round the star, instead of ending (2026-12-17).
    const escape = programPath(world, sim, plan(4000), 20_000)!;
    const bodies = [...new Set(escape.after.map((point) => point.bodyId))];
    expect(bodies[0]).toBe('cradle');
    expect(bodies.length).toBeGreaterThan(1);
    expect(escape.after.length).toBeGreaterThan(100);
  });

  it('draws the path joined where it crosses into another sphere, each step tagged, and from the vessel on (2026-12-18)', () => {
    const world = ship();
    const atS = world.timeS + 600;
    const plan: PlanProgram = {
      kind: 'plan',
      index: 0,
      steps: [
        { kind: 'coast', until: { kind: 'at', s: atS } },
        { kind: 'node', progradeMS: 4000, radialMS: 0, throttle: 1 },
      ],
    };
    const path = programPath(world, sim, plan, 20_000)!;
    const all = [...path.burn, ...path.after];
    // Each point says which step flies it: the coast, then the burn.
    expect(path.burn.filter((point) => (point.timeS ?? 0) < atS - 1).every((point) => point.step === 0)).toBe(true);
    expect(path.burn.some((point) => point.step === 1)).toBe(true);
    // Put together across spheres, the line has no gap where it leaves Cradle: no jump there is bigger than the usual step.
    const joined = anchorPath(all, (bodyId) => bodyRootStateAt(sim.bodies, bodyId, world.timeS).r);
    expect(joined.legs.length).toBeGreaterThan(1);
    const jumps: number[] = [];
    for (let i = 1; i < joined.points.length; i += 1) {
      const a = joined.points[i - 1]!;
      const b = joined.points[i]!;
      jumps.push(Math.hypot(b.x - a.x, b.y - a.y));
    }
    const crossings = all.flatMap((point, i) => (i > 0 && all[i - 1]!.bodyId !== point.bodyId ? [i] : []));
    expect(crossings.length).toBeGreaterThan(0);
    const usual = [...jumps].sort((a, b) => a - b)[Math.floor(jumps.length / 2)]!;
    for (const at of crossings) expect(jumps[at - 1]!).toBeLessThan(Math.max(usual, 1));
    // Later in the flight, the path starts at the vessel: what is flown is dropped.
    const laterS = atS + 100;
    const here = { x: 1, y: 2, bodyId: 'cradle', timeS: laterS };
    const rest = pathFromNow(all, laterS, here);
    expect(rest[0]).toMatchObject({ x: 1, y: 2, bodyId: 'cradle', step: 1 });
    expect(rest.slice(1).every((point) => (point.timeS ?? 0) > laterS)).toBe(true);
  });
});
