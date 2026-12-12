/**
 * Which ways out of a flight the pause menu and end screens offer (2026-12-12, the user: "make it so i can always revert to
 * builder or space center"). Pure, so the choices can be tested without the game.
 */

export interface FlightExitState {
  /** The game's rules allow reverting (one preset turns it off). */
  readonly revertAllowed: boolean;
  /** The world as it was before this flight's launch is kept, so the launch can be undone. */
  readonly preLaunchKept: boolean;
  /** Leaving the flown vessel on its own is refused right now (engine running, inside an atmosphere). */
  readonly leaveBlocked: boolean;
}

export interface FlightExits {
  /** Reverts that undo the launch: back to the builder or the space center with the world as it was. */
  readonly revertTo: readonly ('builder' | 'spaceCentre')[];
  /** Places the flight can be left for (the world goes on); the space center is always one. */
  readonly leaveTo: readonly ('spaceCentre' | 'tracking' | 'builder')[];
  /** Leaving now removes the flown vessel, because it cannot be left on its own. */
  readonly leavingLosesVessel: boolean;
}

export function flightExits(state: FlightExitState): FlightExits {
  const canUndoLaunch = state.revertAllowed && state.preLaunchKept;
  return {
    revertTo: canUndoLaunch ? ['builder', 'spaceCentre'] : [],
    // The builder is a place to leave for only when it cannot be reverted to, so it is never offered twice.
    leaveTo: ['spaceCentre', ...(state.leaveBlocked ? [] : ['tracking' as const]), ...(canUndoLaunch ? [] : ['builder' as const])],
    leavingLosesVessel: state.leaveBlocked,
  };
}
