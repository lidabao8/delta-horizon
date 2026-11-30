import type { Vec2 } from '../math/vec2';
import type { Assembly } from '../vessel/assemble';
import { massProps } from '../vessel/massProps';
import { dockPlacement, vesselAssembly } from '../vessel/merged';
import { faceCentre, openPorts, type PortFacing } from '../vessel/ports';
import type { SimContext } from './context';
import { joinRecords } from './dock';
import { poolCharge } from './charge';
import type { SimEvent } from './events';
import type { VesselState } from './state';

/**
 * Capture (Milestone 7b step B4): after each step, before vessels collide,
 * two open ports that meet slowly and straight join their vessels into one.
 * Only the flown vessel docks (with another vessel in physics around the same
 * body, debris never). The merged vessel keeps the flown vessel's id,
 * attitude and controls; it sits at the pair's combined center of mass,
 * moving as the pair moved, and turns at the rate that keeps the pair's
 * angular momentum about that center. Only the partner's attitude snaps to
 * the docked pose.
 */

type Physics = Extract<VesselState['motion'], { kind: 'physics' }>;

/** Vessels whose centers are farther apart than this cannot have ports meeting (m): no vessel is half this long. */
const NEAR_M = 200;

/** An open port placed in the world: its face's middle, the way it faces, and how that point moves. */
interface PlacedPort {
  readonly id: string;
  readonly side: boolean;
  readonly at: Vec2;
  readonly facing: Vec2;
  readonly velocity: Vec2;
}

const portCache = new WeakMap<Assembly, ReturnType<typeof openPorts>>();
const cachedOpenPorts = (assembly: Assembly) => {
  let ports = portCache.get(assembly);
  if (!ports) {
    ports = openPorts(assembly);
    portCache.set(assembly, ports);
  }
  return ports;
};

/** A vessel's open ports in the world, and its mass properties. */
function placedPorts(vessel: VesselState, sim: SimContext) {
  const motion = vessel.motion as Physics;
  const assembly = vesselAssembly(vessel, sim.catalog);
  const props = massProps(assembly, vessel.propellant);
  const c = Math.cos(vessel.angleRad);
  const s = Math.sin(vessel.angleRad);
  const world = (along: number, across: number): Vec2 => ({ x: along * c - across * s, y: along * s + across * c });
  const directions: Record<PortFacing, Vec2> = { up: world(1, 0), down: world(-1, 0), left: world(0, 1), right: world(0, -1) };
  const ports: PlacedPort[] = cachedOpenPorts(assembly).map(({ part, facing }) => {
    const face = faceCentre(part, facing);
    const offset = world(face.alongM - props.comM, face.acrossM - props.comAcrossM);
    return {
      id: part.instanceId,
      side: facing === 'left' || facing === 'right',
      at: { x: motion.r.x + offset.x, y: motion.r.y + offset.y },
      facing: directions[facing],
      velocity: { x: motion.v.x - vessel.angularRateRadS * offset.y, y: motion.v.y + vessel.angularRateRadS * offset.x },
    };
  });
  return { assembly, props, ports };
}

/** The best pair of ports meeting within the limits, or null: the closest faces. */
function meeting(flown: VesselState, other: VesselState, sim: SimContext) {
  const tuning = sim.catalog.tuning.docking;
  const ours = placedPorts(flown, sim);
  if (ours.ports.length === 0) return null;
  const theirs = placedPorts(other, sim);
  let best: { hostPortId: string; portId: string; distanceM: number } | null = null;
  for (const a of ours.ports) {
    for (const b of theirs.ports) {
      if (a.side !== b.side) continue;
      const distanceM = Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y);
      if (distanceM > tuning.captureDistanceM || (best && distanceM >= best.distanceM)) continue;
      // Facing each other: the two faces' directions nearly opposite.
      if (a.facing.x * b.facing.x + a.facing.y * b.facing.y > -Math.cos(tuning.captureMaxAngleRad)) continue;
      // Slow enough in every direction, and closing (not stopped or parting).
      const relative = { x: b.velocity.x - a.velocity.x, y: b.velocity.y - a.velocity.y };
      if (Math.hypot(relative.x, relative.y) > tuning.captureMaxSpeedMS) continue;
      const closingMS = -(relative.x * a.facing.x + relative.y * a.facing.y);
      if (closingMS < tuning.captureMinClosingMS) continue;
      // The two must fit together as the merged vessel will have them.
      if ('refused' in dockPlacement(ours.assembly, a.id, theirs.assembly, b.id)) continue;
      best = { hostPortId: a.id, portId: b.id, distanceM };
    }
  }
  return best ? { ...best, ours, theirs } : null;
}

/**
 * Docks the flown vessel with one vessel whose port meets one of its ports
 * within the limits (the closest such pair). Mutates `vessels` and `events`.
 */
export function capture(vessels: VesselState[], activeVesselId: string | null, timeS: number, sim: SimContext, events: SimEvent[]): void {
  const flownIndex = vessels.findIndex((vessel) => vessel.id === activeVesselId);
  const flown = vessels[flownIndex];
  if (!flown || flown.isDebris || flown.motion.kind !== 'physics') return;
  // Cheap first: a vessel with no open port, or nothing near it, never docks.
  if (cachedOpenPorts(vesselAssembly(flown, sim.catalog)).length === 0) return;
  const here = flown.motion.r;
  const near = (other: VesselState) => other.motion.kind === 'physics' && Math.hypot(other.motion.r.x - here.x, other.motion.r.y - here.y) < NEAR_M;
  let best: (NonNullable<ReturnType<typeof meeting>> & { index: number }) | null = null;
  for (let index = 0; index < vessels.length; index += 1) {
    const other = vessels[index]!;
    if (index === flownIndex || other.isDebris || other.bodyId !== flown.bodyId || !near(other)) continue;
    const found = meeting(flown, other, sim);
    if (found && (!best || found.distanceM < best.distanceM)) best = { ...found, index };
  }
  if (!best) return;
  const { index, hostPortId, portId, ours, theirs } = best;
  const other = vessels[index]!;
  const a = flown.motion as Physics;
  const b = other.motion as Physics;
  const ma = ours.props.massKg;
  const mb = theirs.props.massKg;
  const total = ma + mb;
  // The pair's center of mass and its velocity, kept exactly.
  const rc = { x: (ma * a.r.x + mb * b.r.x) / total, y: (ma * a.r.y + mb * b.r.y) / total };
  const vc = { x: (ma * a.v.x + mb * b.v.x) / total, y: (ma * a.v.y + mb * b.v.y) / total };
  // Its angular momentum about that center: each one's spin, and each one's motion around it.
  const orbit = (m: number, r: Vec2, v: Vec2) => m * ((r.x - rc.x) * (v.y - vc.y) - (r.y - rc.y) * (v.x - vc.x));
  const angularMomentum =
    ours.props.inertiaKgM2 * flown.angularRateRadS + theirs.props.inertiaKgM2 * other.angularRateRadS + orbit(ma, a.r, a.v) + orbit(mb, b.r, b.v);

  // The partner's maneuver nodes go: they were planned for a path it no longer flies on its own.
  const joined = joinRecords(flown, { ...other, nodes: [], docked: other.docked.map((dock) => ({ ...dock, partner: { ...dock.partner, nodes: [] } })) }, hostPortId, portId);
  const pooled = poolCharge(joined, flown, other, sim);
  const merged = massProps(vesselAssembly(joined, sim.catalog), joined.propellant);
  vessels[flownIndex] = {
    ...pooled,
    motion: { kind: 'physics', r: rc, v: vc },
    angularRateRadS: angularMomentum / merged.inertiaKgM2,
  };
  vessels.splice(index, 1);
  events.push({ type: 'docked', timeS, vesselId: flown.id, partnerId: other.id, partnerName: other.name, hostPortId, portId });
}

/**
 * A soft pull between ports (2026-11-30): when the flown vessel has an open port within `attractDistanceM` of another
 * vessel's open port of the same kind, the two roughly facing each other and not moving apart fast, the flown vessel's
 * velocity is nudged toward that port (strongest when close), so a careful approach settles into a dock instead of drifting
 * past. Mutates `vessels`. Deterministic; nothing else pulls.
 */
export function attract(vessels: VesselState[], activeVesselId: string | null, dtS: number, sim: SimContext): void {
  const tuning = sim.catalog.tuning.docking;
  const rangeM = tuning.attractDistanceM;
  const accel = tuning.attractAccelMS2;
  if (!rangeM || !accel) return;
  const flownIndex = vessels.findIndex((vessel) => vessel.id === activeVesselId);
  const flown = vessels[flownIndex];
  if (!flown || flown.isDebris || flown.motion.kind !== 'physics') return;
  if (cachedOpenPorts(vesselAssembly(flown, sim.catalog)).length === 0) return;
  const here = flown.motion.r;
  let pull: { x: number; y: number; distanceM: number; relX: number; relY: number } | null = null;
  const ours = placedPorts(flown, sim);
  for (const other of vessels) {
    if (other === flown || other.isDebris || other.bodyId !== flown.bodyId || other.motion.kind !== 'physics') continue;
    if (Math.hypot(other.motion.r.x - here.x, other.motion.r.y - here.y) > NEAR_M) continue;
    if (cachedOpenPorts(vesselAssembly(other, sim.catalog)).length === 0) continue;
    const theirs = placedPorts(other, sim);
    for (const a of ours.ports) {
      for (const b of theirs.ports) {
        if (a.side !== b.side) continue;
        const dx = b.at.x - a.at.x;
        const dy = b.at.y - a.at.y;
        const distanceM = Math.hypot(dx, dy);
        if (distanceM > rangeM || distanceM < 1e-6 || (pull && distanceM >= pull.distanceM)) continue;
        // Facing each other to within about 25 degrees.
        if (a.facing.x * b.facing.x + a.facing.y * b.facing.y > -0.9) continue;
        // Not tearing past: the relative speed must be modest.
        const relX = b.velocity.x - a.velocity.x;
        const relY = b.velocity.y - a.velocity.y;
        if (Math.hypot(relX, relY) > 2) continue;
        pull = { x: dx / distanceM, y: dy / distanceM, distanceM, relX, relY };
      }
    }
  }
  if (!pull) return;
  // Steer the approach toward a gentle closing speed (slower the nearer, always within what a capture accepts), with the
  // sideways drift taken out: the change in velocity is capped, so it is a nudge, never a shove.
  const closingMS = Math.min(0.3, 0.08 + 0.1 * pull.distanceM);
  const wantX = pull.relX + pull.x * closingMS;
  const wantY = pull.relY + pull.y * closingMS;
  const wanted = Math.hypot(wantX, wantY);
  const maxDv = accel * dtS;
  const scale = wanted > maxDv ? maxDv / wanted : 1;
  const v = flown.motion.v;
  vessels[flownIndex] = { ...flown, motion: { kind: 'physics', r: flown.motion.r, v: { x: v.x + wantX * scale, y: v.y + wantY * scale } } };
}
