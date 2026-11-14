import type { Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { isStageable } from '../data/partSchema';
import { assemble, type Assembly, type StackPart } from './assemble';
import { blueprintFromStack } from './blueprint';
import { coreColumn } from './tree';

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
 * had. For a stack this is the sequence `stageList` describes, one press per
 * action: light the lowest engine; drop the lowest decoupler with everything
 * below it, lighting the engine that exposes in the same press; finally the
 * parachutes. An engine that nothing exposes joins the first stage (it can
 * never fire). Anything else left over (side parts, until side staging
 * exists) fires after the parachutes.
 */
export function autoStage(blueprint: Blueprint, catalog: Catalog): Blueprint {
  const stageById = new Map<string, number>();
  stageList(assemble(blueprint, catalog)).forEach((action, stage) => {
    if (action.kind === 'ignite') stageById.set(action.engineId, stage);
    else if (action.kind === 'decouple') {
      stageById.set(action.decouplerId, stage);
      if (action.igniteEngineId !== null) stageById.set(action.igniteEngineId, stage);
    } else for (const id of action.parachuteIds) stageById.set(id, stage);
  });
  const last = stageById.size === 0 ? -1 : Math.max(...stageById.values());
  return {
    ...blueprint,
    parts: blueprint.parts.map((part) => {
      const { stage: _old, ...rest } = part;
      const def = catalog.parts[part.partId];
      if (!def || !isStageable(def)) return rest;
      return { ...rest, stage: stageById.get(part.id) ?? (def.engine ? 0 : last + 1) };
    }),
  };
}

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

/**
 * Splits a blueprint at a decoupler. The decoupler and everything below it
 * become `lower`; everything above stays as `upper` and keeps the name.
 */
export function splitAtDecoupler(
  blueprint: Blueprint,
  decouplerId: string,
): { upper: Blueprint; lower: Blueprint } {
  const stack = coreColumn(blueprint);
  const index = stack.findIndex((part) => part.id === decouplerId);
  if (index <= 0) {
    throw new Error(`Cannot split "${blueprint.name}" at "${decouplerId}": nothing would remain above it.`);
  }
  const entries = stack.map((part) => ({
    id: part.id,
    partId: part.partId,
    ...(part.params ? { params: part.params } : {}),
    ...(part.stage !== undefined ? { stage: part.stage } : {}),
  }));
  return {
    upper: blueprintFromStack(blueprint.name, entries.slice(0, index)),
    lower: blueprintFromStack(`${blueprint.name} debris`, entries.slice(index)),
  };
}
