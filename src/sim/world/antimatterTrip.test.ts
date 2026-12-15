import { describe, expect, it } from 'vitest';
import { getBody, starOf } from '../bodies/system';
import { G0_MS2 } from '../constants';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { testSimWithoutMedium } from '../testing/sim';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import { beamCoreShip } from './antimatterShips';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { planTrip, REL_ARRIVAL_SHARE } from './relPlanner';
import { shipTimeS } from './shipClock';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type VesselState, type WorldState } from './state';
import { tickWorld, warpLevels } from './warp';

/** Milestone A step A7: the reference beam-core ship flies to Cinder's system on real propellant, as the planner says. */
// Milestone I: these flights measure time and propellant only; the medium (dust on an unshielded front) is left out.
const sim = testSimWithoutMedium();
const C = SPEED_OF_LIGHT_MS;
const YEAR_S = 365.25 * 86_400;
const TOP = warpLevels(sim.catalog.tuning).length - 1;

/** The reference ship, full, in a 400 km Cradle orbit: radiators out, drive hot, stage fired. */
function shipAtCradle(): WorldState {
  const blueprint = beamCoreShip(sim);
  const cradle = getBody(sim.bodies, 'cradle');
  const radiusM = cradle.radiusM + 400_000;
  const world = spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: 0, y: radiusM }, v: { x: -Math.sqrt(cradle.mu / radiusM), y: 0 } }, Math.PI, sim).world;
  const vessel = world.vessels[0]!;
  const assembly = vesselAssembly(vessel, sim.catalog);
  const propellant = Object.fromEntries(assembly.allParts.filter((part) => part.propellantCapacityKg > 0).map((part) => [part.instanceId, part.propellantCapacityKg]));
  const panels = Object.fromEntries(blueprint.parts.filter((part) => part.partId === 'radiator').map((part) => [part.id, { out: true, atS: -1000 }]));
  return { ...world, vessels: [{ ...vessel, propellant, panels, fusion: { engine: { status: 'hot' as const, litAtS: -1000, share: 1 } } }] };
}

const massOf = (vessel: VesselState): number => massProps(vesselAssembly(vessel, sim.catalog), vessel.propellant).massKg;

const comAcross = (vessel: VesselState): number => massProps(vesselAssembly(vessel, sim.catalog), vessel.propellant).comAcrossM;

function flyUntil(start: WorldState, done: (world: WorldState) => boolean, most: number): { world: WorldState; events: SimEvent[] } {
  let world = start;
  const events: SimEvent[] = [];
  let waitTicks = 0;
  for (let tick = 0; tick < most && !done(world); tick += 1) {
    const result = tickWorld(world, world.warpIndex < TOP && waitTicks <= 0 ? [{ type: 'setWarp', index: TOP }] : [], sim);
    events.push(...result.events);
    waitTicks = result.events.some((event) => event.type === 'warpStopped') ? 600 : waitTicks - 1;
    world = result.world;
    if (!activeVessel(world)?.burnProgram) break;
  }
  return { world, events };
}

describe('a beam-core trip on real propellant (Milestone A)', () => {
  it('flies 1 g from Cradle orbit to Cinder’s arrival point: propellant, ship and home time within 1% of the planner', () => {
    let world = tickWorld(shipAtCradle(), [{ type: 'stage' }], sim).world;
    const start = activeVessel(world)!;
    const plan = planTrip(start, 'gloam', world.timeS, sim, G0_MS2, null, false)!;
    expect(plan.propellant.kind).toBe('enough');
    if (plan.propellant.kind !== 'enough') return;
    // The drive burns equal masses of the two, so what it can burn is twice the smaller store.
    const held = (prefix: string): number => Object.entries(start.propellant).filter(([id]) => id.startsWith(prefix)).reduce((sum, [, kg]) => sum + kg, 0);
    expect(plan.propellant.haveKg / (2 * Math.min(held('trap'), held('sphere')))).toBeCloseTo(1, 9);
    world = tickWorld(world, [{ type: 'setBurnProgram', program: { kind: 'flipBurn', bodyId: 'gloam', accelMS2: G0_MS2 } } as Command], sim).world;
    const homeStart = world.timeS;
    const shipStart = shipTimeS(activeVessel(world)!, world.timeS);
    const massStart = massOf(activeVessel(world)!);
    // Balanced about its axis: a lopsided ship turns under thrust, and burn warp's long steps cannot hold it.
    expect(comAcross(activeVessel(world)!)).toBe(0);

    const reachM = REL_ARRIVAL_SHARE * getBody(sim.bodies, 'cinder').soiRadiusM;
    const arrived = (at: WorldState): boolean => {
      const flown = activeVessel(at);
      if (!flown || starOf(sim.bodies, flown.bodyId)?.id !== 'cinder') return false;
      if (flown.bodyId !== 'cinder') return true;
      const { r } = vesselKinematics(flown, at.timeS, sim);
      return Math.hypot(r.x, r.y) <= reachM;
    };
    const out = flyUntil(world, arrived, 40_000);
    expect(arrived(out.world)).toBe(true);
    expect(out.events.filter((event) => event.type === 'trapFailed' || event.type === 'destroyed')).toEqual([]);
    const vessel = activeVessel(out.world)!;
    const burnedKg = massStart - massOf(vessel);
    const homeS = out.world.timeS - homeStart;
    const shipS = shipTimeS(vessel, out.world.timeS) - shipStart;
    console.log(
      `Beam-core 1 g Cradle→Cinder arrival point: planner ship ${(plan.shipS / YEAR_S).toFixed(4)} y, home ${(plan.homeS / YEAR_S).toFixed(4)} y, ` +
        `top ${(plan.topSpeedMS / C).toFixed(4)}c, propellant ${(plan.propellant.neededKg / 1000).toFixed(1)} t of ${(plan.propellant.haveKg / 1000).toFixed(1)} t; ` +
        `flown ship ${(shipS / YEAR_S).toFixed(4)} y, home ${(homeS / YEAR_S).toFixed(4)} y, propellant ${(burnedKg / 1000).toFixed(1)} t, ` +
        `mass ratio ${(massStart / (massStart - burnedKg)).toFixed(3)}; left ${JSON.stringify(Object.fromEntries(Object.entries(vessel.propellant).filter(([id]) => id.startsWith('trap'))))}`,
    );
    expect(Math.abs(burnedKg / plan.propellant.neededKg - 1)).toBeLessThan(0.01);
    expect(Math.abs(homeS / plan.homeS - 1)).toBeLessThan(0.01);
    expect(Math.abs(shipS / plan.shipS - 1)).toBeLessThan(0.01);
  });
});
