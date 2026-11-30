import { nextSasMode, type SasMode, type VelocityReference } from '../sim/flight/sas';
import type { Command } from '../sim/world/commands';
import type { Action } from './bindings';

/** How fast the throttle keys move the throttle: empty to full in two seconds. */
export const THROTTLE_RATE_PER_S = 0.5;

/** The control state the commands are worked out against. */
export interface ControlState {
  readonly throttle: number;
  readonly steer: number;
  readonly sasMode: SasMode;
  readonly velocityReference: VelocityReference;
  /** The RCS translation in force; left out counts as none. */
  readonly translate?: { readonly along: number; readonly across: number };
  /** The world's current warp level, as a position in the list of levels. */
  readonly warpIndex: number;
  /** Whether there is a maneuver node, which makes SAS maneuver mode available. */
  readonly hasNode?: boolean;
  /** Whether there is a target, which makes SAS target and anti-target available. */
  readonly hasTarget?: boolean;
  /** The SAS modes the SAS key steps through (in a career, only those researched). */
  readonly sasModes?: readonly SasMode[];
}

/** The "warp to" keys and the target each one asks for. */
const WARP_TO: Partial<Record<Action, 'apoapsis' | 'periapsis' | 'soi'>> = {
  warpToApoapsis: 'apoapsis',
  warpToPeriapsis: 'periapsis',
  warpToSoi: 'soi',
};

/** The timewarp keys. These work whether or not a vessel is being flown (a "warp to" needs one; the sim ignores it otherwise). */
export function warpCommands(pressed: readonly Action[], warpIndex: number): Command[] {
  const commands: Command[] = [];
  let index = warpIndex;
  for (const action of pressed) {
    const target = WARP_TO[action];
    if (target) {
      commands.push({ type: 'setWarpTarget', kind: target });
      continue;
    }
    if (action !== 'warpUp' && action !== 'warpDown' && action !== 'warpStop') continue;
    // The sim clamps the level to the list and refuses rails warp when it is not allowed.
    index = action === 'warpStop' ? 0 : Math.max(0, index + (action === 'warpUp' ? 1 : -1));
    commands.push({ type: 'setWarp', index });
  }
  return commands;
}

/**
 * Turns the keys held and pressed during one fixed step into sim commands.
 * A command is only sent when it changes something, so an idle step sends none.
 */
export function flightCommands(
  held: ReadonlySet<Action>,
  pressed: readonly Action[],
  vessel: ControlState | undefined,
  dtS: number,
): Command[] {
  if (!vessel) return [];
  const commands: Command[] = [];

  const steer = (held.has('rotateLeft') ? 1 : 0) - (held.has('rotateRight') ? 1 : 0);
  if (steer !== vessel.steer) commands.push({ type: 'setSteer', value: steer });

  // RCS translation: the arrow keys move the vessel along and across its axis.
  const along = (held.has('rcsForward') ? 1 : 0) - (held.has('rcsBack') ? 1 : 0);
  const across = (held.has('rcsLeft') ? 1 : 0) - (held.has('rcsRight') ? 1 : 0);
  const translate = vessel.translate ?? { along: 0, across: 0 };
  if (along !== translate.along || across !== translate.across) commands.push({ type: 'setTranslate', along, across });

  let throttle = vessel.throttle;
  if (held.has('throttleUp')) throttle += THROTTLE_RATE_PER_S * dtS;
  if (held.has('throttleDown')) throttle -= THROTTLE_RATE_PER_S * dtS;
  for (const action of pressed) {
    if (action === 'throttleFull') throttle = 1;
    if (action === 'throttleCut') throttle = 0;
  }
  throttle = Math.min(1, Math.max(0, throttle));
  if (throttle !== vessel.throttle) commands.push({ type: 'setThrottle', value: throttle });

  commands.push(...warpCommands(pressed, vessel.warpIndex));

  let sasMode = vessel.sasMode;
  let reference = vessel.velocityReference;
  for (const action of pressed) {
    if (action === 'stage') commands.push({ type: 'stage' });
    if (action === 'toggleLegs') commands.push({ type: 'toggleLegs' });
    if (action === 'toggleRcs') commands.push({ type: 'toggleRcs' });
    // Action groups (Milestone UX): keys 1 to 9.
    const group = /^actionGroup([1-9])$/.exec(action);
    if (group) commands.push({ type: 'actionGroup', group: Number(group[1]) });
    if (action === 'cycleSas') {
      sasMode = nextSasMode(sasMode, vessel.hasNode ?? false, vessel.sasModes, vessel.hasTarget ?? false);
      commands.push({ type: 'setSasMode', mode: sasMode });
    }
    if (action === 'toggleVelocityReference') {
      reference = reference === 'orbit' ? 'surface' : 'orbit';
      commands.push({ type: 'setVelocityReference', reference });
    }
  }
  return commands;
}
