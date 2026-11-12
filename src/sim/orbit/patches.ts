import { bodyStateAt, getBody, type BodySystem } from '../bodies/system';
import { findNextEvent, type ClosestApproach, type EventOptions, type OrbitEventKind } from './events';
import { propagateKepler, type StateVector } from './kepler';

/** One stretch of a predicted trajectory: a conic around a single body. */
export interface Patch {
  readonly bodyId: string;
  /** World time and state (relative to the body) at the start of the patch. */
  readonly startS: number;
  readonly state: StateVector;
  /** World time at which the patch ends, or Infinity if nothing is found to end it. */
  readonly endS: number;
  /** What ends it. 'none' means the orbit simply continues. */
  readonly end: Exclude<OrbitEventKind, 'searchHorizon'> | 'none';
  /** The nearest pass of a child body, when one was looked for and no encounter found. Its time is a world time. */
  readonly closest: (Omit<ClosestApproach, 'inS'> & { readonly atS: number }) | null;
}

export interface PatchOptions extends EventOptions {
  readonly maxPatches: number;
}

/**
 * Predicts the chain of patches ahead of a coasting vessel, using the same
 * event finder as rails warp. Each sphere-of-influence change starts a new
 * patch around the new body; entering an atmosphere or hitting the ground
 * ends the prediction.
 */
export function predictPatches(
  state: StateVector,
  bodyId: string,
  timeS: number,
  system: BodySystem,
  options: PatchOptions,
): Patch[] {
  const patches: Patch[] = [];
  let current = state;
  let currentBodyId = bodyId;
  let startS = timeS;

  while (patches.length < options.maxPatches) {
    const body = getBody(system, currentBodyId);
    const { event, closest } = findNextEvent(current, body, startS, system, options);
    const base = {
      bodyId: currentBodyId,
      startS,
      state: current,
      closest: closest ? { childId: closest.childId, distanceM: closest.distanceM, atS: startS + closest.inS } : null,
    };
    if (!event || event.kind === 'searchHorizon') {
      patches.push({ ...base, endS: Infinity, end: 'none' });
      break;
    }

    const endS = startS + event.inS;
    patches.push({ ...base, endS, end: event.kind });
    if (event.kind !== 'soiExit' && event.kind !== 'soiEntry') break;

    // Carry the state across the boundary into the next body's frame.
    const atEnd = propagateKepler(current, body.mu, event.inS);
    if (event.kind === 'soiExit') {
      const shift = bodyStateAt(body, endS);
      current = {
        r: { x: atEnd.r.x + shift.r.x, y: atEnd.r.y + shift.r.y },
        v: { x: atEnd.v.x + shift.v.x, y: atEnd.v.y + shift.v.y },
      };
      currentBodyId = body.parentId!;
    } else {
      const child = getBody(system, event.childId!);
      const shift = bodyStateAt(child, endS);
      current = {
        r: { x: atEnd.r.x - shift.r.x, y: atEnd.r.y - shift.r.y },
        v: { x: atEnd.v.x - shift.v.x, y: atEnd.v.y - shift.v.y },
      };
      currentBodyId = child.id;
    }
    startS = endS;
  }
  return patches;
}
