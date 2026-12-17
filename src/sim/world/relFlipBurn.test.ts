import { describe, expect, it } from 'vitest';
import { getBody, starOf } from '../bodies/system';
import { G0_MS2 } from '../constants';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { flipBurnTimes } from '../math/relativity';
import { testSimWithoutMedium } from '../testing/sim';
import { staged } from '../vessel/deltaV';
import { blueprintFromStack } from '../vessel/blueprint';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { planTrip, REL_ARRIVAL_SHARE, relTrip, tripPropellantKg } from './relPlanner';
import { vesselKinematics } from './kinematics';
import { relFlipRefusal, relTripActive, stagingM } from './relFlipBurn';
import { bodyStarStateAt } from '../bodies/system';
import { shipTimeS } from './shipClock';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld, warpLevels } from './warp';

/** Milestone R step R7: the relativistic planner and the flip and burn to another star. */
// Milestone I: these flights measure time and propellant only; the medium (dust on an unshielded front) is left out.
const sim = testSimWithoutMedium();
const tuning = sim.catalog.tuning;
const C = SPEED_OF_LIGHT_MS;
const YEAR_S = 365.25 * 86_400;
const TOP = warpLevels(tuning).length - 1;

describe('the relativistic planner', () => {
  it('with the same push both ways it is the closed form of R1', () => {
    for (const cruise of [null, 0.3 * C]) {
      const trip = relTrip(4e16, G0_MS2, cruise, 1);
      const times = flipBurnTimes(4e16, G0_MS2, cruise);
      expect(trip.shipS / times.shipS).toBeCloseTo(1, 12);
      expect(trip.homeS / times.homeS).toBeCloseTo(1, 12);
      expect(trip.topSpeedMS / times.topSpeedMS).toBeCloseTo(1, 12);
      expect(trip.depart.distanceM + trip.cruise.distanceM + trip.arrive.distanceM).toBeCloseTo(4e16, -3);
    }
  });

  it('brakes at 0.8 of the push: the burns meet where their distances add up, the braking burn the longer', () => {
    const trip = relTrip(4e16, G0_MS2, null);
    expect(trip.cruise.distanceM / 4e16).toBeLessThan(1e-9);
    expect(trip.arrive.distanceM / trip.depart.distanceM).toBeCloseTo(1 / 0.8, 9);
    expect(trip.arrive.shipS / trip.depart.shipS).toBeCloseTo(1 / 0.8, 9);
    // Slower than the symmetric trip, faster than braking at 0.8 all the way.
    expect(trip.shipS).toBeGreaterThan(flipBurnTimes(4e16, G0_MS2, null).shipS);
    expect(trip.shipS).toBeLessThan(flipBurnTimes(4e16, 0.8 * G0_MS2, null).shipS);
  });

  it('a cruise below the peak adds a coast, timed at γ', () => {
    const trip = relTrip(4e16, G0_MS2, 0.3 * C);
    expect(trip.topSpeedMS / (0.3 * C)).toBeCloseTo(1, 12);
    expect(trip.cruise.homeS / trip.cruise.shipS).toBeCloseTo(trip.topGamma, 12);
    expect(trip.cruise.distanceM).toBeGreaterThan(0);
  });

  it('propellant from the relativistic rocket equation', () => {
    // Δφ = (v_e/c)·ln(m₀/m₁) for each burn: with φ = (v_e/c)·ln 2, each burn halves the mass.
    const exhaust = 0.1 * C;
    expect(tripPropellantKg(1000, 0.1 * Math.log(2), exhaust)).toBeCloseTo(750, 9);
  });
});

/** A torch ship of about 150 t (just over 1 g at full thrust) in a circular orbit 1,000 km above Cradle, engine hot. */
function torchAtCradle(): WorldState {
  const cradle = getBody(sim.bodies, 'cradle');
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
  const radiusM = cradle.radiusM + 1_000_000;
  const world = spawnInFlight(
    emptyWorld(),
    withRadiators,
    'cradle',
    { r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(cradle.mu / radiusM) } },
    Math.PI / 2,
    sim,
  ).world;
  const vessel = world.vessels[0]!;
  const panels = Object.fromEntries(radiators.map(({ id }) => [id, { out: true, atS: -1000 }]));
  return {
    ...world,
    rules: { ...world.rules, infinitePropellant: true as const },
    vessels: [
      {
        ...vessel,
        panels,
        fusion: { engine: { status: 'hot' as const, litAtS: -1000, share: 1 } },
      },
    ],
  };
}

/** Ticks the world, asking for the top warp level as a player would, but not in the ticks right after warp stopped (to line up). */
function flyUntil(start: WorldState, done: (world: WorldState) => boolean, most: number): { world: WorldState; events: SimEvent[]; topSpeedMS: number } {
  let world = start;
  const events: SimEvent[] = [];
  let topSpeedMS = 0;
  let waitTicks = 0;
  for (let tick = 0; tick < most && !done(world); tick += 1) {
    const result = tickWorld(world, world.warpIndex < TOP && waitTicks <= 0 ? [{ type: 'setWarp', index: TOP }] : [], sim);
    events.push(...result.events);
    waitTicks = result.events.some((event) => event.type === 'warpStopped') ? 600 : waitTicks - 1;
    world = result.world;
    const flown = activeVessel(world);
    if (!flown?.burnProgram) break;
    if (flown.motion.kind === 'physics') topSpeedMS = Math.max(topSpeedMS, Math.hypot(flown.motion.v.x, flown.motion.v.y));
  }
  return { world, events, topSpeedMS };
}

describe('flip and burn to another star', () => {
  it('flies 1 g from Cradle orbit to Gloam: Cinder’s system within 1% of the planner’s ship and home times, then an orbit of Gloam', () => {
    let world = tickWorld(torchAtCradle(), [{ type: 'stage' }], sim).world;
    const start = activeVessel(world)!;
    const plan = planTrip(start, 'gloam', world.timeS, sim, G0_MS2, null, true)!;
    expect(plan).not.toBeNull();
    expect(plan.maxAccelMS2).toBeGreaterThan(G0_MS2);
    expect(plan.propellant).toEqual({ kind: 'infinite' });
    world = tickWorld(
      world,
      [
        {
          type: 'setBurnProgram',
          program: { kind: 'flipBurn', bodyId: 'gloam', accelMS2: G0_MS2 },
        } as Command,
      ],
      sim,
    ).world;
    const homeStart = world.timeS;
    const shipStart = shipTimeS(activeVessel(world)!, world.timeS);

    const inCinder = (at: WorldState): boolean => starOf(sim.bodies, activeVessel(at)?.bodyId ?? 'cradle')?.id === 'cinder';
    const out = flyUntil(world, inCinder, 20_000);
    world = out.world;
    const arrived = activeVessel(world)!;
    expect(inCinder(world)).toBe(true);
    // The deep levels end at the edge of Cinder's sphere: the program flies on from there, toward Gloam.
    expect(arrived.burnProgram).toMatchObject({
      kind: 'flipBurn',
      bodyId: 'gloam',
      interstellar: true,
    });
    // The planner's trip ends at its arrival point, a little inside the sphere: fly on to there (today's flip and burn, toward Gloam).
    const reachM = REL_ARRIVAL_SHARE * getBody(sim.bodies, 'cinder').soiRadiusM;
    const reached = flyUntil(
      world,
      (at) => {
        const flown = activeVessel(at)!;
        return flown.bodyId !== 'cinder' || Math.hypot(vesselKinematics(flown, at.timeS, sim).r.x, vesselKinematics(flown, at.timeS, sim).r.y) <= reachM;
      },
      20_000,
    ).world;
    const homeS = reached.timeS - homeStart;
    const shipS = shipTimeS(activeVessel(reached)!, reached.timeS) - shipStart;
    expect(Math.abs(homeS / plan.homeS - 1)).toBeLessThan(0.01);
    expect(Math.abs(shipS / plan.shipS - 1)).toBeLessThan(0.01);
    // The tracking law flies a little under the profile at the top (its throttle follows the error); it gets within a few percent.
    expect(out.topSpeedMS / plan.topSpeedMS).toBeGreaterThan(0.95);
    expect(out.topSpeedMS / plan.topSpeedMS).toBeLessThan(1.001);
    console.log(
      `1 g Cradle→Gloam: planner ship ${(plan.shipS / YEAR_S).toFixed(4)} y, home ${(plan.homeS / YEAR_S).toFixed(4)} y, top ${(plan.topSpeedMS / C).toFixed(4)}c; ` +
        `flown to the arrival point ship ${(shipS / YEAR_S).toFixed(4)} y, home ${(homeS / YEAR_S).toFixed(4)} y, top ${(out.topSpeedMS / C).toFixed(4)}c`,
    );

    // On among Cinder's planets (Gloam often passes behind the star on the way in): today's flip and burn, then Circularize.
    const atGloam = flyUntil(reached, (at) => !activeVessel(at)?.burnProgram, 200_000);
    const orbiting = activeVessel(atGloam.world)!;
    expect(atGloam.events.filter((event) => event.type === 'burnProgramEnded')).toMatchObject([{ kind: 'circularize', reason: 'done' }]);
    expect(orbiting.bodyId).toBe('gloam');
  });

  it('arriving with Gloam on the far side of Cinder, it stops at the staging point, waits for Gloam, and then reaches its orbit (Milestone I)', () => {
    const base = tickWorld(torchAtCradle(), [{ type: 'stage' }], sim).world;
    const vessel = activeVessel(base)!;
    // Just inside Cinder's sphere, nearly at rest, on the far side of the star from Gloam as it is now.
    const gloamAt = bodyStarStateAt(sim.bodies, 'gloam', base.timeS).r;
    const gloamDir = Math.atan2(gloamAt.y, gloamAt.x);
    const reachM = REL_ARRIVAL_SHARE * getBody(sim.bodies, 'cinder').soiRadiusM;
    const r = { x: -Math.cos(gloamDir) * reachM, y: -Math.sin(gloamDir) * reachM };
    const v = { x: (r.x / reachM) * -20, y: (r.y / reachM) * -20 };
    const world: WorldState = {
      ...base,
      vessels: [{ ...vessel, bodyId: 'cinder', motion: { kind: 'physics' as const, r, v }, burnProgram: { kind: 'flipBurn' as const, bodyId: 'gloam', accelMS2: G0_MS2, interstellar: true as const } }],
    };
    const stageM = stagingM(sim.bodies, 'gloam')!;
    expect(stageM).toBeCloseTo(3 * Math.hypot(gloamAt.x, gloamAt.y), -6);
    let closestM = Infinity;
    let staged = false;
    const out = flyUntil(
      world,
      (at) => {
        const flown = activeVessel(at)!;
        if (flown.bodyId === 'cinder') {
          const here = vesselKinematics(flown, at.timeS, sim).r;
          closestM = Math.min(closestM, Math.hypot(here.x, here.y));
        }
        if (flown.burnProgram?.kind === 'flipBurn' && flown.burnProgram.staged) staged = true;
        return !flown.burnProgram;
      },
      400_000,
    );
    const ended = out.events.filter((event) => event.type === 'burnProgramEnded');
    expect(ended).toMatchObject([{ kind: 'circularize', reason: 'done' }]);
    expect(activeVessel(out.world)!.bodyId).toBe('gloam');
    expect(staged).toBe(true);
    // It never went near the star (the old failure ended about 4×10⁸ m from Cinder's center).
    expect(closestM).toBeGreaterThan(4.5e8);
    console.log(`Far-side Gloam arrival: stage ${(stageM / 1e9).toFixed(2)} Gm, closest to Cinder ${(closestM / 1e9).toFixed(3)} Gm, ${((out.world.timeS - world.timeS) / 86_400).toFixed(2)} d`);
  });

  it('a trip inside one system never takes the relativistic law, and keeps today’s refusals', () => {
    const world = torchAtCradle();
    const vessel = world.vessels[0]!;
    const program = { kind: 'flipBurn' as const, bodyId: 'ember' };
    expect(relTripActive(vessel, program, sim)).toBe(false);
    expect(relFlipRefusal(vessel, program, world.timeS, [], sim)).toBeUndefined();
  });
});
