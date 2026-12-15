import { describe, expect, it } from 'vitest';
import { bodyRootStateAt, getBody } from '../bodies/system';
import { G0_MS2 } from '../constants';
import { testSimWithoutMedium } from '../testing/sim';
import { staged } from '../vessel/deltaV';
import { blueprintFromStack } from '../vessel/blueprint';
import type { SimEvent } from './events';
import { arrivalM, flipRefusal } from './flipBurn';
import { vesselKinematics } from './kinematics';
import { arrivalPoint, planTrip, REL_ARRIVAL_SHARE } from './relPlanner';
import { relFlipRefusal, relTripActive, stagingM } from './relFlipBurn';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld, warpLevels } from './warp';

/**
 * Milestone T step T9: trips to the new targets. Lantern and the Maw have no planets, so a trip there ends in a circle at their
 * arrival orbit (`arrivalOrbitM`); a trip to Soot flies the relativistic law on through Kindle's sphere to Spark's, then stages there.
 */
const sim = testSimWithoutMedium();
const TOP = warpLevels(sim.catalog.tuning).length - 1;

/**
 * The torch ship of R's trip tests (about 150 t, just over 1 g at full thrust, radiators out, engine hot), with infinite propellant,
 * in `bodyId`'s sphere at `r`, nearly at rest, staged, flying a trip to `programBodyId` that came from another star.
 */
function torchAt(bodyId: string, r: { x: number; y: number }, programBodyId: string): WorldState {
  const blueprint = staged(
    blueprintFromStack('Torch', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'ballast', partId: 'tank', params: { diameterM: 4, lengthM: 8.5 } },
      { id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } },
      { id: 'engine', partId: 'fusion-torch' },
    ]),
    sim.catalog,
  );
  const wasteW = sim.catalog.parts['fusion-torch']?.engine?.fusion?.wasteW ?? 0;
  const count = Math.ceil(wasteW / sim.catalog.parts['radiator']!.radiator!.rejectW);
  const radiators = Array.from({ length: count }, (_, index) => ({
    id: `radiator-${index}`,
    partId: 'radiator',
    attachedTo: { instanceId: 'tank', node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: 0.4 + Math.floor(index / 2) * 0.8 },
  }));
  const size = Math.hypot(r.x, r.y);
  const world = spawnInFlight(
    emptyWorld(),
    { ...blueprint, parts: [...blueprint.parts, ...radiators] },
    bodyId,
    { r, v: { x: (-r.x / size) * 20, y: (-r.y / size) * 20 } },
    Math.atan2(-r.y, -r.x),
    sim,
  ).world;
  const vessel = world.vessels[0]!;
  const ready: WorldState = {
    ...world,
    rules: { ...world.rules, infinitePropellant: true as const },
    vessels: [{ ...vessel, panels: Object.fromEntries(radiators.map(({ id }) => [id, { out: true, atS: -1000 }])), fusion: { engine: { status: 'hot' as const, litAtS: -1000, share: 1 } } }],
  };
  const lit = tickWorld(ready, [{ type: 'stage' }], sim).world;
  return {
    ...lit,
    vessels: lit.vessels.map((one) => ({ ...one, burnProgram: { kind: 'flipBurn' as const, bodyId: programBodyId, accelMS2: G0_MS2, interstellar: true as const } })),
  };
}

function flyUntilDone(start: WorldState, most: number): { world: WorldState; events: SimEvent[] } {
  let world = start;
  const events: SimEvent[] = [];
  let waitTicks = 0;
  for (let tick = 0; tick < most; tick += 1) {
    const result = tickWorld(world, world.warpIndex < TOP && waitTicks <= 0 ? [{ type: 'setWarp', index: TOP }] : [], sim);
    events.push(...result.events);
    waitTicks = result.events.some((event) => event.type === 'warpStopped') ? 600 : waitTicks - 1;
    world = result.world;
    if (!activeVessel(world)?.burnProgram) break;
  }
  return { world, events };
}

describe('trips to the new targets (Milestone T)', () => {
  it('Lantern and the Maw can be flown to and planned for; other stars still cannot', () => {
    // With engines strong enough, the data's arrival orbits; a 1 g ship stops where the pull is a tenth of its push.
    expect(arrivalM(getBody(sim.bodies, 'lantern'))).toBe(1e8);
    expect(arrivalM(getBody(sim.bodies, 'maw')) / (10 * 2.953e9)).toBeCloseTo(1, 3);
    expect(arrivalM(getBody(sim.bodies, 'lantern'), G0_MS2) / Math.sqrt((10 * getBody(sim.bodies, 'lantern').mu) / G0_MS2)).toBeCloseTo(1, 9);
    expect(arrivalM(getBody(sim.bodies, 'maw'), G0_MS2) / Math.sqrt((10 * getBody(sim.bodies, 'maw').mu) / G0_MS2)).toBeCloseTo(1, 9);
    const atLantern = torchAt('lantern', { x: 5e9, y: 0 }, 'lantern');
    const flown = activeVessel(atLantern)!;
    expect(flipRefusal(flown, { kind: 'flipBurn', bodyId: 'lantern' }, atLantern.timeS, [], sim)).toBeNull();
    expect(flipRefusal(flown, { kind: 'flipBurn', bodyId: 'kindle' }, atLantern.timeS, [], sim)).toBe('root');
    const between = torchAt('neighborhood', { x: 1e15, y: 0 }, 'maw');
    const cruiser = activeVessel(between)!;
    expect(relFlipRefusal(cruiser, { kind: 'flipBurn', bodyId: 'maw' }, between.timeS, [], sim)).toBeNull();
    expect(relFlipRefusal(cruiser, { kind: 'flipBurn', bodyId: 'kindle' }, between.timeS, [], sim)).toBe('root');
    expect(planTrip(cruiser, 'maw', between.timeS, sim, G0_MS2, null, true)).not.toBeNull();
    expect(planTrip(cruiser, 'kindle', between.timeS, sim, G0_MS2, null, true)).toBeNull();
  });

  it('a trip to Soot aims first for Spark’s sphere, flying on through Kindle’s, and stages near Soot’s orbit', () => {
    const inKindle = torchAt('kindle', { x: 2e12, y: 0 }, 'soot');
    const flown = activeVessel(inKindle)!;
    expect(relTripActive(flown, { kind: 'flipBurn', bodyId: 'soot' }, sim)).toBe(true);
    // The arrival point is on Spark's sphere, not Kindle's.
    const spark = getBody(sim.bodies, 'spark');
    const sparkAt = bodyRootStateAt(sim.bodies, 'spark', inKindle.timeS).r;
    const arrive = arrivalPoint(sim.bodies, 'soot', { x: 0, y: 0 }, inKindle.timeS);
    expect(Math.hypot(arrive.x - sparkAt.x, arrive.y - sparkAt.y) / (REL_ARRIVAL_SHARE * spark.soiRadiusM)).toBeCloseTo(1, 9);
    // Tinder stages inside Kindle's sphere, Soot inside Spark's, each three times its orbit out.
    // (Three times the distance at the start of the game; both orbits are a little eccentric.)
    expect(stagingM(sim.bodies, 'tinder')! / 7.5e10).toBeGreaterThan(0.9);
    expect(stagingM(sim.bodies, 'tinder')! / 7.5e10).toBeLessThan(1.1);
    expect(stagingM(sim.bodies, 'soot')! / 4.5e10).toBeGreaterThan(0.9);
    expect(stagingM(sim.bodies, 'soot')! / 4.5e10).toBeLessThan(1.1);
    // A trip to Tinder from within Kindle's system is no star trip.
    expect(relTripActive(flown, { kind: 'flipBurn', bodyId: 'tinder' }, sim)).toBe(false);
  });

  it('arriving in Lantern’s sphere, a 1 g ship flies in and circles where Lantern’s pull is a tenth of its push', () => {
    const reachM = 0.05 * getBody(sim.bodies, 'lantern').soiRadiusM;
    const out = flyUntilDone(torchAt('lantern', { x: 0, y: reachM }, 'lantern'), 200_000);
    expect(out.events.filter((event) => event.type === 'burnProgramEnded')).toMatchObject([{ kind: 'circularize', reason: 'done' }]);
    const flown = activeVessel(out.world)!;
    expect(flown.bodyId).toBe('lantern');
    const { r } = vesselKinematics(flown, out.world.timeS, sim);
    const circleM = arrivalM(getBody(sim.bodies, 'lantern'), G0_MS2);
    expect(Math.hypot(r.x, r.y) / circleM).toBeGreaterThan(0.9);
    expect(Math.hypot(r.x, r.y) / circleM).toBeLessThan(1.1);
  });

  it('arriving in the Maw’s sphere, a 1 g ship flies in and circles where the Maw’s pull is a tenth of its push', () => {
    const out = flyUntilDone(torchAt('maw', { x: -9e13, y: 3e13 }, 'maw'), 200_000);
    expect(out.events.filter((event) => event.type === 'burnProgramEnded')).toMatchObject([{ kind: 'circularize', reason: 'done' }]);
    const flown = activeVessel(out.world)!;
    expect(flown.bodyId).toBe('maw');
    const { r } = vesselKinematics(flown, out.world.timeS, sim);
    const circleM = arrivalM(getBody(sim.bodies, 'maw'), G0_MS2);
    expect(Math.hypot(r.x, r.y) / circleM).toBeGreaterThan(0.9);
    expect(Math.hypot(r.x, r.y) / circleM).toBeLessThan(1.1);
  });
});

describe('a flown trip to Soot (Milestone T)', () => {
  it('flies on through Kindle’s sphere into Spark’s, stages, and ends in an orbit of Soot', () => {
    const out = flyUntilDone(torchAt('kindle', { x: -1.5e12, y: 1.5e12 }, 'soot'), 400_000);
    expect(out.events.filter((event) => event.type === 'burnProgramEnded')).toMatchObject([{ kind: 'circularize', reason: 'done' }]);
    expect(activeVessel(out.world)!.bodyId).toBe('soot');
    expect(out.events.some((event) => event.type === 'soiChanged' && event.toBodyId === 'spark')).toBe(true);
  });
});
