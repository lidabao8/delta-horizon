import type { Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { alongSpanM, assemble, type Assembly, type StackPart } from './assemble';
import { faceCentre, portFacing } from './ports';
import { DOCK_SEPARATOR } from '../world/state';

/**
 * A docked vessel's merged shape (Milestone 7b). Docked vessels fly as one
 * and every part of both works. Each partner is assembled by itself (with its
 * own partners, recursively) and placed rigidly: turned 180° in the plane
 * (along and across both change sign) when its port faces the same way as
 * the host's, kept the same way up when they face opposite ways, and moved so
 * the two port faces meet. Its parts' ids get the dock's prefix (`d1/tank`).
 * A vessel with nothing docked has exactly the assembly of its blueprint.
 */

/** What a vessel needs for its merged shape: its own parts and its docks (structurally `VesselState`'s fields). */
export interface Dockable {
  readonly blueprint: Blueprint;
  readonly docked: readonly { readonly dockId: string; readonly hostPortId: string; readonly portId: string; readonly partner: Dockable }[];
}

/** Where a partner goes: turned or not, and the offset its own frame is moved by. */
export interface DockPlacement {
  readonly reversed: boolean;
  readonly alongM: number;
  readonly acrossM: number;
}

/**
 * Where a partner sits when its port `portId` meets the host's port
 * `hostPortId`, or why it cannot: a part that is not a port, a port closed on
 * both ends or already docked, or a stack port meeting a side port.
 */
export function dockPlacement(host: Assembly, hostPortId: string, partner: Assembly, portId: string): DockPlacement | { readonly refused: string } {
  const hostPort = host.allParts.find((part) => part.instanceId === hostPortId);
  const partnerPort = partner.allParts.find((part) => part.instanceId === portId);
  if (!hostPort?.def.dockingPort) return { refused: `"${hostPortId}" is not a docking port of the vessel` };
  if (!partnerPort?.def.dockingPort) return { refused: `"${portId}" is not a docking port of the partner` };
  const taken = (assembly: Assembly, id: string) => (assembly.docks ?? []).some((dock) => dock.hostPortId === id || dock.portId === id);
  if (taken(host, hostPortId)) return { refused: `port "${hostPortId}" is already docked` };
  if (taken(partner, portId)) return { refused: `port "${portId}" of the partner is already docked` };
  const hostFacing = portFacing(host, hostPort);
  const partnerFacing = portFacing(partner, partnerPort);
  if (!hostFacing || !partnerFacing) return { refused: 'a port with parts on both ends cannot dock' };
  const stack = (facing: string) => facing === 'up' || facing === 'down';
  if (stack(hostFacing) !== stack(partnerFacing)) return { refused: 'a stack port and a side port cannot dock' };
  const reversed = hostFacing === partnerFacing;
  const hostFace = faceCentre(hostPort, hostFacing);
  const partnerFace = faceCentre(partnerPort, partnerFacing);
  return reversed
    ? { reversed, alongM: hostFace.alongM + partnerFace.alongM, acrossM: hostFace.acrossM + partnerFace.acrossM }
    : { reversed, alongM: hostFace.alongM - partnerFace.alongM, acrossM: hostFace.acrossM - partnerFace.acrossM };
}

/** The host's merged assembly with one more partner placed. */
function attach(host: Assembly, partner: Assembly, dockId: string, portId: string, hostPortId: string, place: DockPlacement): Assembly {
  const prefix = `${dockId}${DOCK_SEPARATOR}`;
  const columnOffset = host.columns.length;
  const moved = new Map<StackPart, StackPart>();
  for (const part of [...partner.allParts, ...(partner.overlays ?? [])]) {
    const { reversed: _wasReversed, turns: wasTurns, dockTurned: wasDockTurned, ...rest } = part;
    const dockTurned = place.reversed !== (wasDockTurned === true);
    // Turned end for end (a half turn more) when the partner docked the other way up; a quarter-turned part stays a quarter off.
    const turns = (((wasTurns ?? 0) + (place.reversed ? 2 : 0)) % 4) as 0 | 1 | 2 | 3;
    const placed: StackPart = {
      ...rest,
      instanceId: prefix + part.instanceId,
      parentId: part.parentId === null ? null : prefix + part.parentId,
      bottomM: place.reversed ? place.alongM - (part.bottomM + alongSpanM(part)) : part.bottomM + place.alongM,
      centreM: place.reversed ? place.alongM - part.centreM : part.centreM + place.alongM,
      acrossM: place.reversed ? place.acrossM - part.acrossM : part.acrossM + place.acrossM,
      column: part.column < 0 ? -1 : part.column + columnOffset,
      ...(turns === 2 ? { reversed: true as const } : {}),
      ...(turns !== 0 ? { turns } : {}),
      ...(dockTurned ? { dockTurned: true as const } : {}),
    };
    moved.set(part, placed);
  }
  const map = (part: StackPart) => moved.get(part)!;
  const partnerParts = partner.allParts.map(map);
  const overlays = host.overlays || partner.overlays ? [...(host.overlays ?? []), ...(partner.overlays ?? []).map(map)] : undefined;
  return {
    core: host.core,
    allParts: [...host.allParts, ...partnerParts],
    columns: [...host.columns, ...partner.columns.map((column) => column.map(map))],
    sideParts: [...host.sideParts, ...partner.sideParts.map(map)],
    heightM: host.heightM,
    maxDiameterM: host.maxDiameterM,
    lowestM: partnerParts.reduce((lowest, part) => Math.min(lowest, part.bottomM), host.lowestM),
    docks: [
      ...(host.docks ?? []),
      { hostPortId, portId: prefix + portId },
      ...(partner.docks ?? []).map((dock) => ({ hostPortId: prefix + dock.hostPortId, portId: prefix + dock.portId })),
    ],
    ...(overlays ? { overlays } : {}),
  };
}

/**
 * Builds the merged assembly step by step, one dock at a time; `refused`
 * says which dock cannot be placed and why (the save checks report it).
 */
function build(vessel: Dockable, catalog: Catalog): { assembly: Assembly } | { refused: string } {
  let merged = assemble(vessel.blueprint, catalog);
  for (const dock of vessel.docked) {
    const partner = build(dock.partner, catalog);
    if ('refused' in partner) return { refused: `${dock.dockId}: ${partner.refused}` };
    const place = dockPlacement(merged, dock.hostPortId, partner.assembly, dock.portId);
    if ('refused' in place) return { refused: `${dock.dockId}: ${place.refused}` };
    merged = attach(merged, partner.assembly, dock.dockId, dock.portId, dock.hostPortId, place);
  }
  return { assembly: merged };
}

const cache = new WeakMap<Catalog, WeakMap<object, WeakMap<Blueprint, Assembly>>>();

/**
 * A vessel's assembly: its blueprint's, the very same object, when nothing
 * is docked; otherwise its merged shape, cached per `docked` list and
 * blueprint. Every reader of a flying vessel's parts goes through this.
 * Saves are checked on load (`dockRefusal`), so a vessel in the world always
 * has a shape; one that does not is a bug, and throws.
 */
export function vesselAssembly(vessel: Dockable, catalog: Catalog): Assembly {
  if (vessel.docked.length === 0) return assemble(vessel.blueprint, catalog);
  let perCatalog = cache.get(catalog);
  if (!perCatalog) {
    perCatalog = new WeakMap();
    cache.set(catalog, perCatalog);
  }
  let perDocked = perCatalog.get(vessel.docked);
  if (!perDocked) {
    perDocked = new WeakMap();
    perCatalog.set(vessel.docked, perDocked);
  }
  let assembly = perDocked.get(vessel.blueprint);
  if (!assembly) {
    const built = build(vessel, catalog);
    if ('refused' in built) throw new Error(`A docked vessel has no shape: ${built.refused}`);
    assembly = built.assembly;
    perDocked.set(vessel.blueprint, assembly);
  }
  return assembly;
}

/** Why a vessel's docks cannot be placed, or null when they can (for the save checks). */
export function dockRefusal(vessel: Dockable, catalog: Catalog): string | null {
  if (vessel.docked.length === 0) return null;
  const built = build(vessel, catalog);
  return 'refused' in built ? built.refused : null;
}

/**
 * How the capsule a vessel is controlled from is turned against the vessel
 * (Milestone 7b step B6): π when it is a docked partner's capsule turned end
 * for end, π/2 or 3π/2 for a capsule placed on its side, else 0. SAS and the attitude dial point that capsule's nose; the
 * hull, its drawing and its contact keep the vessel's own angle.
 */
export function controlOffsetRad(vessel: { readonly controlPartId: string | null }, assembly: Assembly): number {
  if (vessel.controlPartId === null) return 0;
  const part = assembly.allParts.find((candidate) => candidate.instanceId === vessel.controlPartId);
  return part?.def.command && part.turns !== undefined ? part.turns * (Math.PI / 2) : 0;
}
