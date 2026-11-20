import { DOCK_SEPARATOR, type DockedPartner, type PartnerState, type VesselState } from './state';

/**
 * Docked vessels' records (Milestone 7b). A merged vessel is a set of units
 * (one owner's parts each: the vessel's own, each partner's) joined by dock
 * edges. Joining two vessels, flattening a vessel whose partners have
 * partners of their own, and splitting a vessel (decouplers, undocking) all
 * break vessels into units and rebuild them: one unit is the root, the
 * others become its partners in the order a walk outward from the root meets
 * them, so each partner is placed after the one it docks to, and each
 * partner's port is its own part. The sim keeps docks flat this way: no
 * partner holds partners of its own. Only records: where a merged vessel is
 * and how it moves is the caller's.
 */

/** What a vessel keeps of its own as a docked partner. */
export function asPartner(vessel: VesselState): PartnerState {
  const { propellant: _p, bodyId: _b, motion: _m, angleRad: _a, angularRateRadS: _r, throttle: _t, steer: _s, translate: _tr, legs: _l, parachute: _c, ...rest } = vessel;
  return rest;
}

/** The first free dock id of a vessel: `d1`, then `d2`, … */
export function nextDockId(vessel: Pick<VesselState, 'docked'>): string {
  for (let n = 1; ; n += 1) {
    const id = `d${n}`;
    if (!vessel.docked.some((dock) => dock.dockId === id)) return id;
  }
}

/** One owner's parts in a merged vessel. */
export interface Unit {
  /** The owner's own record, with no partners. */
  readonly state: PartnerState;
  /** Its tanks' propellant, by its own part ids. */
  readonly propellant: Readonly<Record<string, number>>;
  /** Its parts' prefix in the merged vessel it came from: '' for the vessel's own, `d1/` for a partner's. */
  readonly prefix: string;
  /** The id of the vessel it arrived with (see `DockedPartner.lead`); the vessel's own unit's is its own id. */
  readonly lead: string;
}

/** A dock between two units: unit `a`'s port `aPort` and unit `b`'s port `bPort`, by their own part ids. */
export interface Edge {
  readonly a: number;
  readonly aPort: string;
  readonly b: number;
  readonly bPort: string;
}

/** A merged vessel as units and dock edges; unit 0 is the vessel's own. */
export interface Units {
  readonly units: readonly Unit[];
  readonly edges: readonly Edge[];
}

/** Which unit a merged id belongs to, and the part's own id there: the unit with the longest prefix that fits. */
export function unitOf(units: readonly Unit[], mergedId: string): { readonly unit: number; readonly id: string } {
  // Pieces of one owner cut apart share its prefix: the one that has the part is meant.
  let best = -1;
  units.forEach((unit, index) => {
    if (!mergedId.startsWith(unit.prefix) || mergedId.slice(unit.prefix.length).includes(DOCK_SEPARATOR)) return;
    if (!unit.state.blueprint.parts.some((part) => part.id === mergedId.slice(unit.prefix.length))) return;
    if (best < 0 || unit.prefix.length > units[best]!.prefix.length) best = index;
  });
  if (best < 0) throw new Error(`No unit holds "${mergedId}"`);
  return { unit: best, id: mergedId.slice(units[best]!.prefix.length) };
}

/** Breaks a vessel (flat or not) into units and dock edges. */
export function unitsOf(vessel: VesselState): Units {
  const units: Unit[] = [];
  const edges: Edge[] = [];
  const add = (state: PartnerState & { readonly docked: VesselState['docked'] }, propellant: Readonly<Record<string, number>>, prefix: string, lead: string): number => {
    const index = units.length;
    const own = Object.fromEntries(Object.entries(propellant).filter(([id]) => !id.includes(DOCK_SEPARATOR)));
    units.push({ state: { ...state, docked: [], controlPartId: null }, propellant: own, prefix, lead });
    for (const dock of state.docked) {
      const inner = `${dock.dockId}${DOCK_SEPARATOR}`;
      const theirs = Object.fromEntries(
        Object.entries(propellant)
          .filter(([id]) => id.startsWith(inner))
          .map(([id, kg]) => [id.slice(inner.length), kg]),
      );
      const child = add(dock.partner, theirs, prefix + inner, dock.lead);
      // Both ports by their merged ids, then each resolved to the unit that owns it.
      const host = unitOf(units, prefix + dock.hostPortId);
      const port = unitOf(units, prefix + inner + dock.portId);
      void child;
      edges.push({ a: host.unit, aPort: host.id, b: port.unit, bPort: port.id });
    }
    return index;
  };
  add(asPartner(vessel), vessel.propellant, '', vessel.id);
  return { units, edges };
}

/**
 * Builds one flat vessel from the units a walk along `edges` from `root`
 * reaches. `base` gives what a vessel has beyond its units (motion, attitude,
 * controls, parachute, legs); the root unit's own record gives the rest.
 * `controlPartId` (a merged id of the vessel the units came from, or null)
 * is renamed, and dropped when its part is not here. Returns the vessel and
 * the units it took, in the order they were met.
 */
export function rebuild(
  from: Units,
  root: number,
  base: VesselState,
  controlPartId: string | null = null,
  usable: (edge: Edge) => boolean = () => true,
): { readonly vessel: VesselState; readonly taken: readonly number[] } {
  const prefixOf = new Map<number, string>([[root, '']]);
  const order = [root];
  const docked: DockedPartner[] = [];
  for (let at = 0; at < order.length; at += 1) {
    const here = order[at]!;
    for (const edge of from.edges) {
      if (!usable(edge)) continue;
      const [near, nearPort, far, farPort] = edge.a === here ? [edge.a, edge.aPort, edge.b, edge.bPort] : edge.b === here ? [edge.b, edge.bPort, edge.a, edge.aPort] : [null, '', -1, ''];
      if (near === null || prefixOf.has(far)) continue;
      const dockId = `d${docked.length + 1}`;
      prefixOf.set(far, `${dockId}${DOCK_SEPARATOR}`);
      order.push(far);
      docked.push({ dockId, hostPortId: prefixOf.get(near)! + nearPort, portId: farPort, partner: from.units[far]!.state, lead: from.units[far]!.lead });
    }
  }
  const propellant: Record<string, number> = {};
  for (const index of order) {
    for (const [id, kg] of Object.entries(from.units[index]!.propellant)) propellant[prefixOf.get(index)! + id] = kg;
  }
  let control: string | null = null;
  if (controlPartId !== null) {
    const owner = unitOf(from.units, controlPartId);
    const prefix = prefixOf.get(owner.unit);
    // A capsule of the root's own (no prefix) is stored as null: "its own capsule".
    if (prefix !== undefined && prefix !== '') control = prefix + owner.id;
  }
  const own = from.units[root]!.state;
  const { heat: _baseHeat, ...baseRest } = base;
  const merged: VesselState = { ...baseRest, ...own, propellant, docked, controlPartId: control };
  // Heat (Milestone 10) belongs to the vessel's own parts and the partners still docked to it: the base's heat does not leak onto
  // another unit's parts (ids can collide), and entries for partners that are gone are dropped.
  const prefixes = docked.map((dock) => `${dock.dockId}${DOCK_SEPARATOR}`);
  const heat = own.heat ?? (base.id === own.id ? base.heat : undefined);
  const keep = (id: string): boolean => !id.includes(DOCK_SEPARATOR) || prefixes.some((prefix) => id.startsWith(prefix));
  const vessel: VesselState = heat
    ? {
        ...merged,
        heat: {
          timeS: heat.timeS,
          tempsK: Object.fromEntries(Object.entries(heat.tempsK).filter(([id]) => keep(id))),
          ablatorKg: Object.fromEntries(Object.entries(heat.ablatorKg).filter(([id]) => keep(id))),
        },
      }
    : merged;
  return { vessel, taken: order };
}

/**
 * The vessel with its docks flat (no partner holds partners of its own), in
 * placement order. A vessel already flat comes back as it is.
 */
export function flattened(vessel: VesselState): VesselState {
  if (vessel.docked.every((dock) => dock.partner.docked.length === 0)) return vessel;
  return rebuild(unitsOf(vessel), 0, vessel, vessel.controlPartId).vessel;
}

/**
 * The host's record with `partner` docked at `hostPortId` (the host's port,
 * by its merged id) by the partner's port `portId` (by the partner's merged
 * id): one flat vessel, with the partner's propellant under its new
 * prefixes. Motion, attitude, controls and control part stay the host's.
 */
export function joinRecords(host: VesselState, partner: VesselState, hostPortId: string, portId: string): VesselState {
  const ours = unitsOf(host);
  const theirs = unitsOf(partner);
  const offset = ours.units.length;
  const near = unitOf(ours.units, hostPortId);
  const far = unitOf(theirs.units, portId);
  // Everything that arrives with the partner arrives under its lead: undocking it gives the group back the partner's identity.
  const joined: Units = {
    units: [...ours.units, ...theirs.units.map((unit) => ({ ...unit, lead: partner.id }))],
    edges: [
      ...ours.edges,
      ...theirs.edges.map((edge) => ({ ...edge, a: edge.a + offset, b: edge.b + offset })),
      { a: near.unit, aPort: near.id, b: far.unit + offset, bPort: far.id },
    ],
  };
  return rebuild(joined, 0, host, host.controlPartId).vessel;
}
