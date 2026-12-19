import type { Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { isStageable } from '../data/partSchema';
import { assemble, type Assembly, type StackPart } from './assemble';

/** What one press of the stage key does. */
export type StageAction =
  | { readonly kind: 'ignite'; readonly engineId: string }
  | {
      readonly kind: 'decouple';
      readonly decouplerId: string;
      /** The engine left at the bottom once the stage has gone, lit in the same press. */
      readonly igniteEngineId: string | null;
    }
  | { readonly kind: 'parachute'; readonly parachuteIds: readonly string[] };

/** The parts of a vessel's state that decide what the next stage is. */
export interface StagingState {
  readonly engineIgnited: boolean;
  readonly parachuteStowed: boolean;
}

const lowest = (assembly: Assembly): StackPart | undefined => assembly.core.at(-1);

/** The engine that can fire: the lowest part, if it is an engine. */
export function activeEngine(assembly: Assembly): StackPart | null {
  const part = lowest(assembly);
  return part?.def.engine ? part : null;
}

/**
 * The tanks an engine at the bottom of the stack drains: every tank above it
 * up to the next decoupler.
 */
export function feedingTanks(assembly: Assembly): StackPart[] {
  const tanks: StackPart[] = [];
  for (let index = assembly.core.length - 2; index >= 0; index -= 1) {
    const part = assembly.core[index]!;
    if (part.def.decoupler) break;
    if (part.propellantCapacityKg > 0) tanks.push(part);
  }
  return tanks;
}

/**
 * What the stage key does next, or null when there is nothing left to stage.
 * In order: light the lowest engine; then drop the lowest decoupler with
 * everything below it and light the engine that exposes; and once no
 * decoupler remains, open the parachute.
 */
export function nextStageAction(assembly: Assembly, state: StagingState): StageAction | null {
  const engine = activeEngine(assembly);
  if (engine && !state.engineIgnited) return { kind: 'ignite', engineId: engine.instanceId };

  for (let index = assembly.core.length - 1; index >= 0; index -= 1) {
    const part = assembly.core[index]!;
    if (!part.def.decoupler) continue;
    const above = assembly.core[index - 1];
    return {
      kind: 'decouple',
      decouplerId: part.instanceId,
      igniteEngineId: above?.def.engine ? above.instanceId : null,
    };
  }

  const parachuteIds = assembly.core.filter((part) => part.def.parachute).map((part) => part.instanceId);
  if (parachuteIds.length > 0 && state.parachuteStowed) return { kind: 'parachute', parachuteIds };
  return null;
}

/** The whole staging sequence of a stack that has not been staged yet, first press first. */
export function stageList(assembly: Assembly): StageAction[] {
  const actions: StageAction[] = [];
  let parts = assembly.core;
  let state: StagingState = { engineIgnited: false, parachuteStowed: true };
  for (;;) {
    const action = nextStageAction({ ...assembly, core: parts }, state);
    if (!action) return actions;
    actions.push(action);
    if (action.kind === 'ignite') {
      state = { ...state, engineIgnited: true };
    } else if (action.kind === 'decouple') {
      parts = parts.slice(0, parts.findIndex((part) => part.instanceId === action.decouplerId));
      state = { ...state, engineIgnited: action.igniteEngineId !== null };
    } else {
      state = { ...state, parachuteStowed: false };
    }
  }
}

/**
 * Gives every part the stage key fires its stage number, replacing any it
 * had. The core column follows the sequence `stageList` describes, one press
 * per action: light the lowest engine; drop the lowest decoupler with
 * everything below it, lighting the engine that exposes in the same press;
 * finally the parachutes. Side stacks fit around that: their engines light
 * with the first press, and their radial decouplers drop on the presses
 * straight after it, outermost ring first (twins together), before the core
 * drops anything. An engine nothing exposes joins the first stage (it can
 * never fire); side-column parachutes open with the core's; anything else
 * left over fires last. A single stack gets exactly the `stageList` sequence.
 *
 * 2026-12-17 (the user: "make the auto staging just smarter, so more intelligently categorizes stages"):
 * - a side engine hung straight on an upper stage of the core (no radial decoupler between) lights with that stage's engine,
 *   when the decoupler under the stage drops, not at lift-off;
 * - a core whose bottom is not an engine, flown by side engines, no longer drops its bottom part or opens its parachutes
 *   in the lift-off press: the core's first action gets its own press, after the side rings;
 * - a fairing opens in a press of its own, after the press that lights the stage it stands on and before the core's next
 *   action (it used to open last, after the parachutes and after its payload had left).
 *
 * 2026-12-19 (the user: "engines and decouplers should ideally be paired according to what makes sense, so a decoupler which
 * shrouds an engine goes in the same stage, also engines lower get staged first"):
 * - a side column (a booster) with stack decouplers of its own stages like a little core: its lowest engine lights at lift-off,
 *   then each of its stack decouplers drops bottom up, lighting the engine it shrouds in the same press, before the side
 *   rings drop (the engine above a booster's decoupler used to light at lift-off, and the decoupler dropped last);
 * - a decoupler at the very bottom of a column that shrouds an engine drops in the press that lights that engine, at
 *   lift-off for the core and the boosters alike (a core whose first press drops its bottom shroud is not held back).
 */
export function autoStage(blueprint: Blueprint, catalog: Catalog): Blueprint {
  const byId = new Map(blueprint.parts.map((part) => [part.id, part]));
  const defOf = (id: string) => catalog.parts[byId.get(id)?.partId ?? ''];
  // A radial mount (`fixed`) never separates: what it holds is staged with the core, not as a ring.
  const isRadial = (id: string) => {
    const radial = defOf(id)?.radialDecoupler;
    return Boolean(radial && !radial.fixed);
  };
  /** How many radial decouplers lie between a part and the root, the part itself included: its ring. */
  const ringOf = (id: string): number => {
    let ring = 0;
    for (let current = byId.get(id); current; current = current.attachedTo ? byId.get(current.attachedTo.instanceId) : undefined) {
      if (isRadial(current.id)) ring += 1;
    }
    return ring;
  };
  const rings = blueprint.parts.filter((part) => isRadial(part.id)).map((part) => ringOf(part.id));
  const outermost = rings.length > 0 ? Math.max(...rings) : 0;

  const assembly = assemble(blueprint, catalog);
  const actions = stageList(assembly);
  const coreIndex = new Map(assembly.core.map((part, index) => [part.instanceId, index]));
  /** The core part a part hangs from (itself for a core part), or null if it hangs from none. */
  const coreHost = (id: string): string | null => {
    for (let current = byId.get(id); current; current = current.attachedTo ? byId.get(current.attachedTo.instanceId) : undefined) {
      if (coreIndex.has(current.id)) return current.id;
    }
    return null;
  };
  /** Whether an action belongs in the lift-off press: lighting an engine, or dropping a bottom shroud with the engine it covers. */
  const atLiftOff = (action: StageAction | undefined): boolean =>
    action !== undefined && (action.kind === 'ignite' || (action.kind === 'decouple' && action.igniteEngineId !== null));

  // Each side column with stack decouplers of its own runs a little sequence: what lights at lift-off, then its drops.
  const sideColumns = assembly.columns.filter((column) => column.length > 0 && !coreIndex.has(column[0]!.instanceId));
  const sideSequences = sideColumns.map((column) => {
    const list = stageList({ ...assembly, core: column }).filter((action) => action.kind !== 'parachute');
    const first = atLiftOff(list[0]) ? list[0]! : null;
    return { first, drops: first ? list.slice(1) : list };
  });
  const sideDepth = Math.max(0, ...sideSequences.map((sequence) => sequence.drops.length));

  // Side engines light with the first press. When the core's own first action does not belong there (its bottom is a tank,
  // say) and side engines light that press, the core's sequence starts after the side rings instead.
  const sideEngines = blueprint.parts.filter((part) => defOf(part.id)?.engine && !coreIndex.has(part.id));
  const shift = actions.length > 0 && !atLiftOff(actions[0]) && sideEngines.length > 0 ? 1 : 0;
  const coreStage = (index: number): number => (index === 0 && !shift ? 0 : index + sideDepth + outermost + shift);

  const stageById = new Map<string, number>();
  let parachuteStage = null as number | null;
  /** Every stage number from `from` on moves one press later, to make room for a press at `from`. */
  const makeRoom = (from: number) => {
    for (const [id, stage] of stageById) if (stage >= from) stageById.set(id, stage + 1);
    if (parachuteStage !== null && parachuteStage >= from) parachuteStage += 1;
  };
  const place = (action: StageAction, stage: number) => {
    if (action.kind === 'ignite') stageById.set(action.engineId, stage);
    else if (action.kind === 'decouple') {
      stageById.set(action.decouplerId, stage);
      if (action.igniteEngineId !== null) stageById.set(action.igniteEngineId, stage);
    }
  };

  /** The action, by index, that leaves each core part's stage at the bottom: the lift-off press (-1) for the lowest stage. */
  const segmentOf = new Map<string, number>();
  {
    let segment = -1;
    for (let index = assembly.core.length - 1; index >= 0; index -= 1) {
      const part = assembly.core[index]!;
      const dropped = actions.findIndex((action) => action.kind === 'decouple' && action.decouplerId === part.instanceId);
      segmentOf.set(part.instanceId, segment);
      if (dropped >= 0) segment = dropped;
    }
  }
  /** The press that lights a core segment (-1: lift-off, press 0). */
  const segmentStage = (segment: number): number => (segment < 0 ? 0 : coreStage(segment));
  /** The first core action after a segment is lit. */
  const nextCoreAction = (segment: number): number => (segment < 0 ? (shift ? 0 : 1) : segment + 1);

  actions.forEach((action, index) => {
    const stage = coreStage(index);
    if (action.kind === 'parachute') {
      parachuteStage = stage;
      for (const id of action.parachuteIds) stageById.set(id, stage);
    } else place(action, stage);
  });
  // Side columns: lift-off, then their own drops on the presses straight after it, bottom up (twins and parallel boosters together).
  for (const { first, drops } of sideSequences) {
    if (first) place(first, 0);
    drops.forEach((action, index) => place(action, 1 + index));
  }
  for (const part of blueprint.parts) {
    if (isRadial(part.id)) stageById.set(part.id, 1 + sideDepth + outermost - ringOf(part.id));
  }
  // Side engines on no ring that would light at lift-off light with the stage of the core they hang from instead.
  for (const part of sideEngines) {
    if ((stageById.get(part.id) ?? 0) !== 0 || ringOf(part.id) > 0) continue;
    const host = coreHost(part.id);
    const segment = host === null ? -1 : (segmentOf.get(host) ?? -1);
    if (segment >= 0) stageById.set(part.id, segmentStage(segment));
  }
  // Fairings: a press of their own just before the core's next action after their stage is lit (at the end if there is none).
  const fairingsBySlot = new Map<number, string[]>();
  for (const part of blueprint.parts) {
    if (!defOf(part.id)?.fairing) continue;
    const host = coreHost(part.id);
    const next = nextCoreAction(host === null ? -1 : (segmentOf.get(host) ?? -1));
    const slot = next < actions.length ? coreStage(next) : Infinity;
    fairingsBySlot.set(slot, [...(fairingsBySlot.get(slot) ?? []), part.id]);
  }
  for (const slot of [...fairingsBySlot.keys()].sort((a, b) => b - a)) {
    const at = Number.isFinite(slot) ? slot : stageById.size === 0 ? 0 : Math.max(...stageById.values()) + 1;
    makeRoom(at);
    for (const id of fairingsBySlot.get(slot)!) stageById.set(id, at);
  }
  // Launch clamps (Milestone UX) get the press after the first engines light, and everything after moves one press on.
  // Only a design that carries a clamp changes.
  const clamps = blueprint.parts.filter((part) => defOf(part.id)?.launchClamp).map((part) => part.id);
  if (clamps.length > 0) {
    makeRoom(1);
    for (const id of clamps) stageById.set(id, 1);
  }
  const last = stageById.size === 0 ? -1 : Math.max(...stageById.values());
  return {
    ...blueprint,
    parts: blueprint.parts.map((part) => {
      const { stage: _old, ...rest } = part;
      const def = catalog.parts[part.partId];
      if (!def || !isStageable(def)) return rest;
      // Parachutes, and inflatable heat shields (Milestone 12t), fire with the core's parachutes: the press for coming home.
      const withChutes = (def.parachute || def.heatShield?.inflatedDiameterM) && parachuteStage !== null;
      const fallback = def.engine ? 0 : withChutes ? parachuteStage! : last + 1;
      return { ...rest, stage: stageById.get(part.id) ?? fallback };
    }),
  };
}

/** What one stage holds, by kind. */
export interface StageContents {
  readonly engines: number;
  readonly decouplers: number;
  readonly radialDecouplers: number;
  readonly parachutes: number;
  /** Milestone UX: launch clamps released and inflatable shields inflated; present only when there are some. */
  readonly clamps?: number;
  readonly shields?: number;
}

/** What the parts of stage `stage` are. */
export function stageContents(blueprint: Blueprint, catalog: Catalog, stage: number): StageContents {
  const count = (kind: (def: NonNullable<Catalog['parts'][string]>) => unknown) =>
    blueprint.parts.filter((part) => part.stage === stage && kind(catalog.parts[part.partId]!)).length;
  return {
    engines: count((def) => def.engine),
    decouplers: count((def) => def.decoupler),
    radialDecouplers: count((def) => def.radialDecoupler),
    parachutes: count((def) => def.parachute),
    ...(count((def) => def.launchClamp) > 0 ? { clamps: count((def) => def.launchClamp) } : {}),
    ...(count((def) => def.heatShield?.inflatedDiameterM) > 0 ? { shields: count((def) => def.heatShield?.inflatedDiameterM) } : {}),
  };
}

/** Whether the player has edited this design's staging: every part the stage key fires has a number. */
export function hasManualStaging(blueprint: Blueprint, catalog: Catalog): boolean {
  const stageable = blueprint.parts.filter((part) => {
    const def = catalog.parts[part.partId];
    return def !== undefined && isStageable(def);
  });
  return stageable.length > 0 && stageable.every((part) => part.stage !== undefined);
}

/** A design's staging as it will fly: its own stage numbers if the player set them, otherwise the automatic sequence. */
export const withStages = (blueprint: Blueprint, catalog: Catalog): Blueprint =>
  hasManualStaging(blueprint, catalog) ? blueprint : autoStage(blueprint, catalog);

/** A part's stored stage number, or null if it has none. */
export const stageOf = (blueprint: Blueprint, instanceId: string): number | null =>
  blueprint.parts.find((part) => part.id === instanceId)?.stage ?? null;

/** The stage the next press fires: the lowest stage number at or after `nextStage` that some part has, or null. */
export function nextStageToFire(blueprint: Blueprint, nextStage: number): number | null {
  let lowest: number | null = null;
  for (const part of blueprint.parts) {
    if (part.stage !== undefined && part.stage >= nextStage && (lowest === null || part.stage < lowest)) lowest = part.stage;
  }
  return lowest;
}

/** The ids of a part and everything attached beyond it, away from the root. */
function subtreeIds(blueprint: Blueprint, rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const part of blueprint.parts) {
      if (!ids.has(part.id) && part.attachedTo && ids.has(part.attachedTo.instanceId)) {
        ids.add(part.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** The parts of `blueprint` whose ids are in `ids`, in the same order, with mirror links to parts left behind dropped. */
const piece = (blueprint: Blueprint, ids: ReadonlySet<string>, name: string, rootId: string | null): Blueprint => ({
  ...blueprint,
  name,
  parts: blueprint.parts
    .filter((part) => ids.has(part.id))
    .map((part) => {
      const { mirror, ...rest } = part;
      const kept = mirror !== undefined && ids.has(mirror) ? { ...rest, mirror } : rest;
      return part.id === rootId ? { ...kept, attachedTo: null } : kept;
    }),
});

export interface Split {
  /** What keeps the root, and the name. */
  readonly kept: Blueprint;
  /** One piece per decoupler that fires, rooted at it: the decoupler and everything beyond it. */
  readonly pieces: readonly { readonly decouplerId: string; readonly blueprint: Blueprint }[];
}

/**
 * Splits a blueprint at several decouplers at once. Each decoupler leaves
 * with everything attached beyond it (away from the root); the rest keeps the
 * root and the name. A decoupler inside another one's piece simply goes with
 * that piece. Throws if a decoupler is missing or is the root.
 */
export function splitAtDecouplers(blueprint: Blueprint, decouplerIds: readonly string[]): Split {
  for (const id of decouplerIds) {
    const part = blueprint.parts.find((candidate) => candidate.id === id);
    if (!part || part.attachedTo === null) {
      throw new Error(`Cannot split "${blueprint.name}" at "${id}": nothing would remain above it.`);
    }
  }
  const subtrees = decouplerIds.map((id) => ({ id, ids: subtreeIds(blueprint, id) }));
  const outermost = subtrees.filter(({ id }) => !subtrees.some((other) => other.id !== id && other.ids.has(id)));
  const leaving = new Set(outermost.flatMap(({ ids }) => [...ids]));
  const remaining = new Set(blueprint.parts.filter((part) => !leaving.has(part.id)).map((part) => part.id));
  return {
    kept: piece(blueprint, remaining, blueprint.name, null),
    pieces: outermost.map(({ id, ids }) => ({ decouplerId: id, blueprint: piece(blueprint, ids, `${blueprint.name} debris`, id) })),
  };
}

/** Splits a blueprint at one decoupler: it and everything beyond it become `lower`; the rest stays as `upper`. */
export function splitAtDecoupler(blueprint: Blueprint, decouplerId: string): { upper: Blueprint; lower: Blueprint } {
  const { kept, pieces } = splitAtDecouplers(blueprint, [decouplerId]);
  return { upper: kept, lower: pieces[0]!.blueprint };
}
