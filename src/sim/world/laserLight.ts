import { bodyRootStateAt } from '../bodies/system';
import { segmentHitsSphere } from '../power/sunlight';
import type { LaserBeam } from '../flight/fieldForces';
import { vesselAssembly } from '../vessel/merged';
import { vesselRootPosition } from './comms';
import type { SimContext } from './context';
import { carriesSail } from './fieldParams';
import type { VesselState, WorldState } from './state';

/**
 * Milestone I: laser light on light sails (`docs/milestone-i.md`, section 1.4). Every vessel whose laser array is switched on (A's
 * machines; one without power has switched itself off) shines on every light sail in the world it can see: a planet, moon or star
 * on the straight line between them blocks the beam (2026-12-19, the plan's line of sight). A sail on rails that is not flown is
 * pushed through `backgroundSails.ts` (2026-12-19).
 */

/** The switched-on arrays: each vessel's position in the root frame and its arrays' power and range. */
function arraysOn(world: WorldState, sim: SimContext, timeS: number): { readonly vesselId: string; readonly x: number; readonly y: number; readonly powerW: number; readonly rangeM: number }[] {
  const out: { vesselId: string; x: number; y: number; powerW: number; rangeM: number }[] = [];
  for (const vessel of world.vessels) {
    const machines = vessel.machines;
    if (!machines) continue;
    const assembly = vesselAssembly(vessel, sim.catalog);
    let at: { x: number; y: number } | null = null;
    for (const part of assembly.allParts) {
      const array = part.def.laserArray;
      if (!array || machines[part.instanceId] !== true) continue;
      at ??= vesselRootPosition(vessel, timeS, sim);
      out.push({ vesselId: vessel.id, x: at.x, y: at.y, powerW: array.powerW, rangeM: array.rangeM });
    }
  }
  return out;
}

/** Whether a body (not the space between the stars) stands on the straight line from `a` to `b` (root frame) at `timeS`. */
function lineBlocked(a: { x: number; y: number }, b: { x: number; y: number }, timeS: number, sim: SimContext): boolean {
  for (const body of sim.bodies.list) {
    if (body.isSpace || !(body.radiusM > 0)) continue;
    if (segmentHitsSphere(a, b, bodyRootStateAt(sim.bodies, body.id, timeS).r, body.radiusM)) return true;
  }
  return false;
}

/** The switched-on arrays (on other vessels) that can see `vessel` at `timeS`. */
function arraysSeeing(vessel: VesselState, world: WorldState, timeS: number, sim: SimContext) {
  const arrays = arraysOn(world, sim, timeS).filter((array) => array.vesselId !== vessel.id);
  if (arrays.length === 0) return arrays;
  const at = vesselRootPosition(vessel, timeS, sim);
  return arrays.filter((array) => !lineBlocked(array, at, timeS, sim));
}

/** Whether any vessel has a laser array switched on (cheap: by catalog id first). */
function anyArrayOn(world: WorldState, sim: SimContext): boolean {
  return world.vessels.some((vessel) => vessel.machines !== undefined && Object.keys(vessel.machines).length > 0 && arraysOn({ ...world, vessels: [vessel] }, sim, world.timeS).length > 0);
}

/** The beams on `vessel` at `timeS`, in its parent body's frame. Empty without a light sail or a switched-on array elsewhere. */
export function beamsOn(vessel: VesselState, world: WorldState, timeS: number, sim: SimContext): LaserBeam[] {
  if (!sim.catalog.tuning.interstellar || !carriesSail(vesselAssembly(vessel, sim.catalog))) return [];
  const arrays = arraysSeeing(vessel, world, timeS, sim);
  if (arrays.length === 0) return [];
  const host = bodyRootStateAt(sim.bodies, vessel.bodyId, timeS).r;
  return arrays.map((array) => ({ xM: array.x - host.x, yM: array.y - host.y, powerW: array.powerW, rangeM: array.rangeM }));
}

/**
 * The world with `laserLit` set on every vessel that has a light sail and light on it, and dropped from every other. A world with
 * no light sail and nothing lit comes back as it is.
 */
export function markLitSails(world: WorldState, sim: SimContext): WorldState {
  if (!sim.catalog.tuning.interstellar) return world;
  const sails = world.vessels.filter((vessel) => !vessel.isDebris && carriesSail(vesselAssembly(vessel, sim.catalog)));
  if (sails.length === 0 && !world.vessels.some((vessel) => vessel.laserLit)) return world;
  const lit = sails.length > 0 && anyArrayOn(world, sim);
  let changed = false;
  const vessels = world.vessels.map((vessel) => {
    const want = lit && sails.includes(vessel) && arraysSeeing(vessel, world, world.timeS, sim).length > 0;
    if (want === (vessel.laserLit === true)) return vessel;
    changed = true;
    if (want) return { ...vessel, laserLit: true as const };
    const { laserLit: _lit, ...rest } = vessel;
    return rest;
  });
  return changed ? { ...world, vessels } : world;
}
