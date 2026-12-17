import { bodyRootStateAt } from '../bodies/system';
import { linkRateShare } from '../math/interstellar';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import type { Vec2 } from '../math/vec2';
import { extendedSet, powerSummary } from '../power/summary';
import { segmentHitsSphere } from '../power/sunlight';
import { vesselAssembly } from '../vessel/merged';
import { chargeOf, radioWorks } from './charge';
import type { SimContext } from './context';
import { vesselKinematics } from './kinematics';
import type { VesselState, WorldState } from './state';

/**
 * The comm network (Milestone 9). The ground station is the home world itself (the network is all over it, so the home world never
 * blocks a link to its own station). A vessel is a node when its radio works. Two nodes link when they are no further apart than the
 * shorter of their two ranges and no body stands between them; a link carries on only through a relay. There is no signal delay, and a
 * lost link never stops the player controlling a vessel: it only stops it sending science home.
 */

export const STATION_ID = 'station';

export interface CommNode {
  readonly id: string;
  /** Position relative to the root body's centre (m). */
  readonly rootR: Vec2;
  readonly rangeM: number;
  readonly relay: boolean;
}

/** Where a vessel's link stands, for the HUD. */
export type LinkState = 'linked' | 'range' | 'blocked' | 'noRadio' | 'noPower';

export interface VesselLink {
  readonly state: LinkState;
  /** Links in the path to the ground station (1: direct), or 0 when there is no path. */
  readonly hops: number;
  /** The nodes the signal passes through, from the vessel to the station (the station's id last); empty when not linked. */
  readonly path: readonly string[];
  /**
   * Milestone I: the share of the full data rate the first link carries, (range/d)² beyond range and the Doppler factor
   * (1−β)/(1+β) of the vessel's speed away from the node it sends to. Only on a linked vessel faster than 1% of c; absent: full rate.
   * A readout only: sending is still instant and costs the same.
   */
  readonly rateShare?: number;
}

export interface CommNetwork {
  readonly timeS: number;
  readonly nodes: readonly CommNode[];
  /** Every link of the routes in use: from each connected node to the node it sends through. */
  readonly links: readonly { readonly a: string; readonly b: string }[];
  readonly byVessel: Readonly<Record<string, VesselLink>>;
}

interface Occluder {
  readonly bodyId: string;
  readonly centre: Vec2;
  readonly radiusM: number;
}

const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Where a vessel is relative to the root body's centre at the world's time. */
export function vesselRootPosition(vessel: VesselState, timeS: number, sim: SimContext): Vec2 {
  const host = bodyRootStateAt(sim.bodies, vessel.bodyId, timeS).r;
  const { r } = vesselKinematics(vessel, timeS, sim);
  return { x: host.x + r.x, y: host.y + r.y };
}

export function commNetwork(world: WorldState, sim: SimContext): CommNetwork {
  const timeS = world.timeS;
  const homeId = sim.bodies.homeId;
  const stationRangeM = sim.catalog.tuning.power?.stationRangeM ?? 1e12;
  // Milestone N: the space between the stars blocks nothing.
  const occluders: Occluder[] = sim.bodies.list.filter((body) => !body.isSpace).map((body) => ({ bodyId: body.id, centre: bodyRootStateAt(sim.bodies, body.id, timeS).r, radiusM: body.radiusM }));
  const station: CommNode = { id: STATION_ID, rootR: occluders.find((o) => o.bodyId === homeId)!.centre, rangeM: stationRangeM, relay: true };

  const nodes: CommNode[] = [];
  const byVessel: Record<string, VesselLink> = {};
  for (const vessel of world.vessels) {
    if (vessel.isDebris) continue;
    const assembly = vesselAssembly(vessel, sim.catalog);
    const summary = powerSummary(assembly, extendedSet(vessel.panels));
    if (summary.antennaRangeM <= 0) {
      byVessel[vessel.id] = { state: 'noRadio', hops: 0, path: [] };
      continue;
    }
    if (!radioWorks(vessel, assembly)) {
      byVessel[vessel.id] = { state: 'noPower', hops: 0, path: [] };
      continue;
    }
    nodes.push({ id: vessel.id, rootR: vesselRootPosition(vessel, timeS, sim), rangeM: summary.antennaRangeM, relay: summary.relay });
  }

  /** Whether `a` and `b` are within reach of each other, and whether a body is in the way. */
  const reach = (a: CommNode, b: CommNode): { inRange: boolean; clear: boolean } => {
    const inRange = distance(a.rootR, b.rootR) <= Math.min(a.rangeM, b.rangeM);
    if (!inRange) return { inRange, clear: false };
    const toStation = a.id === STATION_ID || b.id === STATION_ID;
    const clear = !occluders.some((o) => !(toStation && o.bodyId === homeId) && segmentHitsSphere(a.rootR, b.rootR, o.centre, o.radiusM));
    return { inRange, clear };
  };

  // Search outward from the station through relays.
  const from = new Map<string, string>([[STATION_ID, '']]);
  const hops = new Map<string, number>([[STATION_ID, 0]]);
  const queue: CommNode[] = [station];
  const blocked = new Set<string>();
  for (let head = 0; head < queue.length; head += 1) {
    const here = queue[head]!;
    for (const node of nodes) {
      if (hops.has(node.id)) continue;
      const { inRange, clear } = reach(here, node);
      if (inRange && !clear) blocked.add(node.id);
      if (!inRange || !clear) continue;
      from.set(node.id, here.id);
      hops.set(node.id, hops.get(here.id)! + 1);
      if (node.relay) queue.push(node);
    }
  }

  const links: { a: string; b: string }[] = [];
  for (const node of nodes) {
    const parent = from.get(node.id);
    if (parent === undefined) {
      // No route. Blocked if some link in range was only stopped by a body; out of range otherwise.
      byVessel[node.id] = { state: blocked.has(node.id) ? 'blocked' : 'range', hops: 0, path: [] };
      continue;
    }
    links.push({ a: node.id, b: parent });
    const path = [node.id];
    for (let at = parent; at !== ''; at = from.get(at)!) path.push(at);
    const rateShare = linkRate(node, path[1]!, world, sim, [station, ...nodes]);
    byVessel[node.id] = rateShare === null ? { state: 'linked', hops: hops.get(node.id)!, path } : { state: 'linked', hops: hops.get(node.id)!, path, rateShare };
  }
  return { timeS, nodes, links, byVessel };
}

/** Milestone I: the first link's rate share for a vessel faster than 1% of c, or null (full rate). */
function linkRate(node: CommNode, nextId: string, world: WorldState, sim: SimContext, all: readonly CommNode[]): number | null {
  const vessel = world.vessels.find((candidate) => candidate.id === node.id);
  const next = all.find((candidate) => candidate.id === nextId);
  if (!vessel || !next) return null;
  const host = bodyRootStateAt(sim.bodies, vessel.bodyId, world.timeS).v;
  const own = vesselKinematics(vessel, world.timeS, sim).v;
  const v = { x: host.x + own.x, y: host.y + own.y };
  if (Math.hypot(v.x, v.y) < 0.01 * SPEED_OF_LIGHT_MS) return null;
  const dx = node.rootR.x - next.rootR.x;
  const dy = node.rootR.y - next.rootR.y;
  const d = Math.hypot(dx, dy);
  const receding = d > 0 ? (v.x * dx + v.y * dy) / d : 0;
  return linkRateShare(d, Math.min(node.rangeM, next.rangeM), receding);
}

/** Whether a vessel can send science home right now, and if not, why not. */
export type TransmitStatus = 'ok' | 'noLink' | 'noPower';

export function transmitStatus(world: WorldState, vessel: VesselState, sim: SimContext, network: CommNetwork = commNetwork(world, sim)): TransmitStatus {
  const power = sim.catalog.tuning.power;
  if (!power) return 'ok';
  const link = network.byVessel[vessel.id];
  if (link?.state === 'noPower') return 'noPower';
  if (link?.state !== 'linked') return 'noLink';
  const summary = powerSummary(vesselAssembly(vessel, sim.catalog));
  return chargeOf(vessel, summary.capacityJ) >= power.transmitJ ? 'ok' : 'noPower';
}
