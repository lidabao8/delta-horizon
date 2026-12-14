import type { Vec2 } from '../math/vec2';
import { isSideways, massParts } from '../vessel/assemble';
import { splitAtDecouplers } from '../vessel/staging';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import type { SimContext } from './context';
import { rebuild, unitOf, unitsOf, type Edge, type Unit, type Units } from './dock';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { shareCharge } from './charge';
import { inheritClock } from './shipClock';
import { NO_TRANSLATE, scienceOf, type VesselState, type WorldState } from './state';
import { isTargetMode } from '../flight/sas';

/**
 * Splitting a merged (docked) vessel (Milestone 7b): one function for
 * decouplers fired anywhere in it and for undocking. The vessel is broken
 * into units (each owner's parts), each unit cut at its fired decouplers;
 * the pieces that stay joined through docks (except a dock being undone) make
 * one vessel each. The piece holding the vessel's own root stays the vessel
 * (same id, still flown); a piece holding a partner's root gets that
 * partner's stored identity back; any other piece is new debris, carrying the
 * partners docked to it. Every piece starts where its parts were, moving as
 * that part of the vessel was moving (v + ω × offset), turned by 180° when
 * its root was a turned partner. Pushes (a decoupler's eject impulse, the
 * undocking push) act in pairs, so momentum is conserved; a push at a point
 * beside a piece's center of mass also turns it, so angular momentum is
 * conserved too.
 */

/** A push on a piece: an impulse at a point, both in the whole vessel's frame (along the nose, across to its left). */
export interface Push {
  /** A part of the piece the push acts on (by its merged id). */
  readonly partId: string;
  /** The impulse (N·s) along and across. */
  readonly alongNs: number;
  readonly acrossNs: number;
  /** Where it acts, or null for through the piece's center of mass (no turn). */
  readonly at: { readonly alongM: number; readonly acrossM: number } | null;
}

export interface Split {
  readonly world: WorldState;
  /** Every vessel the split made, the kept one first. */
  readonly pieces: readonly VesselState[];
  readonly events: readonly SimEvent[];
}

/** A unit cut at its decouplers: each sub-unit is a piece of one owner's parts. */
interface SubUnit extends Unit {
  /** It holds the owner's root, so it keeps the owner's identity. */
  readonly identity: boolean;
  /** The unit it came from. */
  readonly from: number;
}

/**
 * Splits `vessel` (merged, or with nothing docked) at `decouplerIds` (merged
 * ids) and, with `undock`, at that dock (its two ports' merged ids), and
 * applies `pushes`. `nextId` gives ids for new debris.
 */
export function splitVessel(
  world: WorldState,
  vessel: VesselState,
  cut: { readonly decouplerIds: readonly string[]; readonly undock?: { readonly hostPortId: string; readonly portId: string } },
  pushes: readonly Push[],
  sim: SimContext,
  /**
   * Undocking's push (B5): the two pieces holding `fromPartId` and `toPartId`
   * pushed apart at the point `at` along `normal` (a unit vector in the whole
   * frame, from the first piece toward the second), so that the two faces
   * separate at `speedMS`, turning included.
   */
  separation?: {
    readonly fromPartId: string;
    readonly toPartId: string;
    readonly at: { readonly alongM: number; readonly acrossM: number };
    readonly normal: { readonly along: number; readonly across: number };
    readonly speedMS: number;
  },
): Split {
  const catalog = sim.catalog;
  const whole = vesselAssembly(vessel, catalog);
  const wholeProps = massProps(whole, vessel.propellant);
  const wholePart = new Map(massParts(whole).map((part) => [part.instanceId, part]));
  const { r, v, angleRad, angularRateRadS } = vesselKinematics(vessel, world.timeS, sim);
  const units = unitsOf(vessel);

  // Cut each unit at its own fired decouplers.
  let nextVesselNumber = world.nextVesselNumber;
  const subUnits: SubUnit[] = [];
  const subOf = new Map<string, number>(); // merged part id → sub-unit
  units.units.forEach((unit, index) => {
    const own = cut.decouplerIds.map((id) => unitOf(units.units, id)).filter((found) => found.unit === index).map((found) => found.id);
    const tanksOf = (ids: Set<string>) => Object.fromEntries(Object.entries(unit.propellant).filter(([id]) => ids.has(id)));
    const addSub = (sub: SubUnit) => {
      for (const part of sub.state.blueprint.parts) subOf.set(unit.prefix + part.id, subUnits.length);
      subUnits.push(sub);
    };
    if (own.length === 0) {
      addSub({ ...unit, identity: true, from: index });
      return;
    }
    const split = splitAtDecouplers(unit.state.blueprint, own);
    const keptIds = new Set(split.kept.parts.map((part) => part.id));
    addSub({ state: { ...unit.state, blueprint: split.kept, science: scienceOf(unit.state.science, keptIds) }, propellant: tanksOf(keptIds), prefix: unit.prefix, lead: unit.lead, identity: true, from: index });
    for (const piece of split.pieces) {
      const ids = new Set(piece.blueprint.parts.map((part) => part.id));
      const id = `vessel-${nextVesselNumber}`;
      nextVesselNumber += 1;
      addSub({
        state: { ...noProgram(unit.state), id, name: piece.blueprint.name, blueprint: piece.blueprint, isDebris: true, nextStage: unit.state.nextStage, nodes: [], records: [], science: scienceOf(unit.state.science, ids), sasMode: 'off', disabledEngines: [] },
        propellant: tanksOf(ids),
        prefix: unit.prefix,
        lead: unit.lead,
        identity: false,
        from: index,
      });
    }
  });

  // Dock edges between sub-units, without the one being undone.
  const undone = cut.undock ? new Set([cut.undock.hostPortId, cut.undock.portId]) : null;
  const edges: Edge[] = [];
  for (const edge of units.edges) {
    const aId = units.units[edge.a]!.prefix + edge.aPort;
    const bId = units.units[edge.b]!.prefix + edge.bPort;
    if (undone && undone.has(aId) && undone.has(bId)) continue;
    edges.push({ a: subOf.get(aId)!, aPort: edge.aPort, b: subOf.get(bId)!, bPort: edge.bPort });
  }
  const pieces: Units = { units: subUnits, edges };

  // Group the sub-units the remaining docks join.
  const group = subUnits.map((_, index) => index);
  const find = (index: number): number => (group[index] === index ? index : (group[index] = find(group[index]!)));
  for (const edge of edges) group[find(edge.a)] = find(edge.b);
  const groups = new Map<number, number[]>();
  subUnits.forEach((_, index) => groups.set(find(index), [...(groups.get(find(index)) ?? []), index]));

  // Each group's root: the vessel's own (it stays the vessel), else a partner's identity, else the first piece.
  const ordered = [...groups.values()].sort((a, b) => (a.includes(0) ? -1 : b.includes(0) ? 1 : a[0]! - b[0]!));
  const axis: Vec2 = { x: Math.cos(angleRad), y: Math.sin(angleRad) };
  const left: Vec2 = { x: -axis.y, y: axis.x };
  const built = ordered.map((members) => {
    // Else the group's lead (the vessel it arrived as), else any partner's identity, else the first piece.
    const leader = members.find((index) => subUnits[index]!.identity && subUnits[index]!.state.id === subUnits[index]!.lead);
    const root = members.includes(0) ? 0 : (leader ?? members.find((index) => subUnits[index]!.identity) ?? members[0]!);
    // Where the group's parts are in the whole vessel, and their mass.
    let massKg = 0;
    let alongMoment = 0;
    let acrossMoment = 0;
    for (const index of members) {
      const sub = subUnits[index]!;
      for (const part of sub.state.blueprint.parts) {
        const placed = wholePart.get(sub.prefix + part.id)!;
        const mass = placed.dryMassKg + (placed.propellantCapacityKg > 0 ? (vessel.propellant[placed.instanceId] ?? 0) : 0);
        massKg += mass;
        alongMoment += mass * placed.centreM;
        acrossMoment += mass * placed.acrossM;
      }
    }
    const comAlongM = alongMoment / massKg;
    const comAcrossM = acrossMoment / massKg;
    const turned = wholePart.get(subUnits[root]!.prefix + subUnits[root]!.state.blueprint.parts[0]!.id)!.dockTurned === true;
    return { members, root, massKg, comAlongM, comAcrossM, turned };
  });

  const pieceOf = (partId: string) => built.findIndex((piece) => piece.members.includes(subOf.get(partId)!));
  // The piece the player keeps flying: the one holding the capsule the vessel is controlled from (B6), else its own root's.
  const flownIndex = vessel.controlPartId !== null && subOf.has(vessel.controlPartId) ? pieceOf(vessel.controlPartId) : 0;
  // Each piece's push: a change of velocity (along, across in the whole frame) and of turn rate.
  const dv = built.map(() => ({ along: 0, across: 0, turn: 0 }));
  const records = built.map((piece, index) => {
    const flown = index === flownIndex;
    const own = subUnits[piece.root]!;
    // A piece left behind keeps its own SAS mode, but one pointing at a target holds instead (it has none).
    const restingMode = own.identity ? (isTargetMode(own.state.sasMode) ? 'hold' : own.state.sasMode) : 'off';
    const base: VesselState = {
      ...vessel,
      throttle: flown ? vessel.throttle : 0,
      steer: flown ? vessel.steer : 0,
      translate: flown ? vessel.translate : NO_TRANSLATE,
      sasMode: flown ? vessel.sasMode : restingMode,
    };
    // Every piece carries the clock of the vessel it came from (Milestone R): a partner undocked does not get back its old one.
    return inheritClock(vessel, rebuild(pieces, piece.root, base, flown ? vessel.controlPartId : null, (edge) => piece.members.includes(edge.a) && piece.members.includes(edge.b)).vessel);
  });
  const inertias = records.map((record) => massProps(vesselAssembly(record, catalog), record.propellant).inertiaKgM2);
  const allPushes: Push[] = [...pushes];
  if (separation) {
    const from = pieceOf(separation.fromPartId);
    const to = pieceOf(separation.toPartId);
    if (from >= 0 && to >= 0 && from !== to) {
      // The impulse that parts the two faces at the speed asked, each piece's turn included (as the collision pass's).
      const arm = (index: number) => {
        const piece = built[index]!;
        const along = separation.at.alongM - piece.comAlongM;
        const across = separation.at.acrossM - piece.comAcrossM;
        return along * separation.normal.across - across * separation.normal.along;
      };
      const armFrom = arm(from);
      const armTo = arm(to);
      const impulse =
        separation.speedMS /
        (1 / built[from]!.massKg + 1 / built[to]!.massKg + (armFrom * armFrom) / inertias[from]! + (armTo * armTo) / inertias[to]!);
      allPushes.push(
        { partId: separation.toPartId, alongNs: impulse * separation.normal.along, acrossNs: impulse * separation.normal.across, at: separation.at },
        { partId: separation.fromPartId, alongNs: -impulse * separation.normal.along, acrossNs: -impulse * separation.normal.across, at: separation.at },
      );
    }
  }
  for (const push of allPushes) {
    const index = pieceOf(push.partId);
    if (index < 0) continue;
    const piece = built[index]!;
    dv[index]!.along += push.alongNs / piece.massKg;
    dv[index]!.across += push.acrossNs / piece.massKg;
    if (push.at) {
      const armAlong = push.at.alongM - piece.comAlongM;
      const armAcross = push.at.acrossM - piece.comAcrossM;
      dv[index]!.turn += (armAlong * push.acrossNs - armAcross * push.alongNs) / inertias[index]!;
    }
  }

  const movedPieces = records.map((record, index) => {
    const piece = built[index]!;
    const offAlong = piece.comAlongM - wholeProps.comM;
    const offAcross = piece.comAcrossM - wholeProps.comAcrossM;
    const rx = r.x + axis.x * offAlong + left.x * offAcross;
    const ry = r.y + axis.y * offAlong + left.y * offAcross;
    const ox = rx - r.x;
    const oy = ry - r.y;
    const push = dv[index]!;
    const vx = v.x - angularRateRadS * oy + axis.x * push.along + left.x * push.across;
    const vy = v.y + angularRateRadS * ox + axis.y * push.along + left.y * push.across;
    const turnedAngle = piece.turned ? angleRad + Math.PI : angleRad;
    return {
      ...record,
      bodyId: vessel.bodyId,
      motion: { kind: 'physics' as const, r: { x: rx, y: ry }, v: { x: vx, y: vy } },
      angleRad: turnedAngle,
      angularRateRadS: angularRateRadS + push.turn,
      // The flown piece keeps the direction it held (turned with its frame); a piece left behind holds where it points.
      sasHoldAngleRad: index === flownIndex ? (piece.turned ? vessel.sasHoldAngleRad + Math.PI : vessel.sasHoldAngleRad) : turnedAngle,
      parachute: pieceParachute(record, vessel.parachute, catalog),
    };
  });

  // The charge is shared out by capacity (Milestone 9).
  const placedPieces = shareCharge(vessel, movedPieces, { catalog });

  // The flown piece first; it takes the vessel's place in the world, and the flight, its target and its "warp to" go with it.
  const kept = placedPieces[flownIndex]!;
  const others = placedPieces.filter((_, index) => index !== flownIndex);
  const wasFlown = world.activeVesselId === vessel.id;
  const nextWorld: WorldState = {
    ...world,
    vessels: [...world.vessels.map((other) => (other.id === vessel.id ? kept : other)), ...others],
    nextVesselNumber,
    activeVesselId: wasFlown ? kept.id : world.activeVesselId,
    target: wasFlown && world.target && world.target.vesselId === vessel.id ? { ...world.target, vesselId: kept.id } : world.target,
    warpTarget: wasFlown && kept.id !== vessel.id && world.warpTarget?.vesselId === vessel.id ? null : world.warpTarget,
  };
  const events: SimEvent[] =
    cut.decouplerIds.length > 0 && others.length > 0
      ? [
          {
            type: 'stageSeparated',
            timeS: world.timeS,
            vesselId: vessel.id,
            debrisId: others[0]!.id,
            decouplerId: cut.decouplerIds[0]!,
            debrisIds: others.map((piece) => piece.id),
            decouplerIds: [...cut.decouplerIds],
          },
        ]
      : [];
  return { world: nextWorld, pieces: [kept, ...others], events };
}

/**
 * The eject pushes of fired decouplers, for `splitVessel`: each decoupler's
 * impulse on the piece leaving with it, and the opposite on the piece it was
 * mounted on, through their centers of mass. A stack decoupler pushes along
 * its own axis (toward its own tail for the leaving piece); a radial one
 * outward from the part it is mounted on.
 */
export function decouplerPushes(vessel: VesselState, decouplerIds: readonly string[], sim: SimContext): Push[] {
  const whole = vesselAssembly(vessel, sim.catalog);
  const byId = new Map(whole.allParts.map((part) => [part.instanceId, part]));
  return decouplerIds.flatMap((id) => {
    const decoupler = byId.get(id);
    const parent = decoupler?.parentId ? byId.get(decoupler.parentId) : undefined;
    if (!decoupler || !parent) return [];
    const impulseNs = decoupler.def.decoupler?.ejectImpulseNs ?? decoupler.def.radialDecoupler?.ejectImpulseNs ?? 0;
    // A stack decoupler pushes the piece leaving with it away from what it holds: down for one below its parent (always so in the core), up for one above it (a column hanging from the side of a part can have one).
    const leavesUp = !decoupler.reversed && decoupler.centreM > parent.centreM;
    if (isSideways(decoupler) || isSideways(parent) || (decoupler.turns !== undefined && decoupler.dockTurned !== true)) {
      // A decoupler or a part lying on its side: the piece leaves along the line from what holds it to the decoupler.
      const dAlong = decoupler.centreM - parent.centreM;
      const dAcross = decoupler.acrossM - parent.acrossM;
      const length = Math.hypot(dAlong, dAcross) || 1;
      const [along, across] = [(impulseNs * dAlong) / length, (impulseNs * dAcross) / length];
      return [
        { partId: id, alongNs: along, acrossNs: across, at: null },
        { partId: parent.instanceId, alongNs: -along, acrossNs: -across, at: null },
      ];
    }
    const along = decoupler.def.radialDecoupler ? 0 : decoupler.reversed ? impulseNs : leavesUp ? impulseNs : -impulseNs;
    const across = decoupler.def.radialDecoupler ? (decoupler.acrossM - parent.acrossM > 0 ? impulseNs : -impulseNs) : 0;
    return [
      { partId: id, alongNs: along, acrossNs: across, at: null },
      { partId: parent.instanceId, alongNs: -along, acrossNs: -across, at: null },
    ];
  });
}

/**
 * A piece's parachute after a split. A docked vessel has one parachute state
 * for all its parachutes; each piece starts from it, except that a piece
 * whose parachutes' stages have not fired comes back stowed, and one whose
 * parachute stage has fired never comes back stowed (armed instead). What a
 * single state cannot say (which half's parachute was torn or opened) is a
 * known limit.
 */
function pieceParachute(piece: VesselState, merged: VesselState['parachute'], catalog: SimContext['catalog']): VesselState['parachute'] {
  const owners: Pick<VesselState, 'blueprint' | 'nextStage'>[] = [piece, ...piece.docked.map((dock) => dock.partner)];
  const chutes = owners.flatMap((owner) =>
    owner.blueprint.parts.filter((part) => catalog.parts[part.partId]?.parachute).map((part) => ({ fired: part.stage !== undefined && part.stage < owner.nextStage })),
  );
  if (chutes.length === 0) return merged;
  if (!chutes.some((chute) => chute.fired)) return { status: 'stowed' };
  return merged.status === 'stowed' ? { status: 'armed' } : merged;
}

/** A piece's state without the burn program its parent ran (2026-12-05): a program belongs to the flown vessel alone. */
function noProgram<T extends { readonly burnProgram?: unknown }>(state: T): Omit<T, 'burnProgram'> {
  const { burnProgram: _dropped, ...rest } = state;
  return rest;
}
