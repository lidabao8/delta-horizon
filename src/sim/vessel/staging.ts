import type { Blueprint } from '../data/blueprintSchema';
import type { Assembly, StackPart } from './assemble';
import { blueprintFromStack, stackOrder } from './blueprint';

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

const lowest = (assembly: Assembly): StackPart | undefined => assembly.parts.at(-1);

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
  for (let index = assembly.parts.length - 2; index >= 0; index -= 1) {
    const part = assembly.parts[index]!;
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

  for (let index = assembly.parts.length - 1; index >= 0; index -= 1) {
    const part = assembly.parts[index]!;
    if (!part.def.decoupler) continue;
    const above = assembly.parts[index - 1];
    return {
      kind: 'decouple',
      decouplerId: part.instanceId,
      igniteEngineId: above?.def.engine ? above.instanceId : null,
    };
  }

  const parachuteIds = assembly.parts.filter((part) => part.def.parachute).map((part) => part.instanceId);
  if (parachuteIds.length > 0 && state.parachuteStowed) return { kind: 'parachute', parachuteIds };
  return null;
}

/** The whole staging sequence of a stack that has not been staged yet, first press first. */
export function stageList(assembly: Assembly): StageAction[] {
  const actions: StageAction[] = [];
  let parts = assembly.parts;
  let state: StagingState = { engineIgnited: false, parachuteStowed: true };
  for (;;) {
    const action = nextStageAction({ ...assembly, parts }, state);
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
 * Splits a blueprint at a decoupler. The decoupler and everything below it
 * become `lower`; everything above stays as `upper` and keeps the name.
 */
export function splitAtDecoupler(
  blueprint: Blueprint,
  decouplerId: string,
): { upper: Blueprint; lower: Blueprint } {
  const stack = stackOrder(blueprint);
  const index = stack.findIndex((part) => part.id === decouplerId);
  if (index <= 0) {
    throw new Error(`Cannot split "${blueprint.name}" at "${decouplerId}": nothing would remain above it.`);
  }
  return {
    upper: blueprintFromStack(blueprint.name, stack.slice(0, index)),
    lower: blueprintFromStack(`${blueprint.name} debris`, stack.slice(index)),
  };
}
