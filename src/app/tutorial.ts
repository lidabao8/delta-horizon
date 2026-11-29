import type { SimEvent } from '../sim/world/events';
import type { FlightReadouts } from '../sim/world/readouts';
import type { Action } from './bindings';

/**
 * The guided first launch: a short hop straight up with the starter rocket,
 * dropping the stages and landing under the parachute. Each step says what
 * to do, points at the control it is about, and moves on by itself when the
 * game shows it has been done. Pure, so a test can play it through.
 */

export type TutorialPlace = 'spaceCentre' | 'builder' | 'flight';

/** What the game knows right now, for moving the tutorial along. */
export interface TutorialContext {
  readonly mode: 'menu' | 'spaceCentre' | 'builder' | 'flight' | 'tracking';
  readonly engineerPanelOpen: boolean;
  /** The flown vessel's readouts, or null when nothing is flown (or it was destroyed). */
  readonly readouts: FlightReadouts | null;
  /** Sim events since the last check. */
  readonly events: readonly SimEvent[];
  readonly activeVesselId: string | null;
  /** Decouplers left on the flown vessel: 2 on the full starter rocket, 0 on the lander. */
  readonly decouplersLeft: number;
}

export interface TutorialStep {
  readonly id: string;
  readonly place: TutorialPlace;
  readonly title: string;
  /** Paragraphs; `key` names the key bound to an action. */
  readonly body: (key: (action: Action) => string) => readonly string[];
  /** The control to point at (a `guideTarget` name). */
  readonly target: string | null;
  /** Whether the step is finished. Steps without it wait for the player to press Next. */
  readonly done?: (context: TutorialContext) => boolean;
}

/** The apoapsis at which the hop's engine should be cut. */
export const HOP_APOAPSIS_M = 8_000;

const active = (context: TutorialContext, type: SimEvent['type']): boolean =>
  context.events.some((event) => event.type === type && event.vesselId === context.activeVesselId);

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'welcome',
    place: 'spaceCentre',
    title: 'Welcome to Delta Horizon',
    body: () => [
      'This short tutorial takes you through a first flight: a hop straight up, dropping the stages, and a landing under the parachute.',
      'Rockets are designed in the builder. Click Builder.',
    ],
    target: 'builder',
    done: (context) => context.mode === 'builder',
  },
  {
    id: 'rocket',
    place: 'builder',
    title: 'The starter rocket',
    body: () => [
      'This is the Lumen Starter. It can fly all the way to Lumen and land there.',
      'Parts stack from top to bottom: the parachute, the capsule, then the lander’s tank and engine. Below them are two more stages, each a decoupler, a tank and an engine.',
      'Stages are used from the bottom up: the lowest engine fires first, and each decoupler drops everything below it.',
      'To change the rocket, drag parts from the list onto it, or drag a part off it. A part let go away from the rocket stays loose, grayed out, and does not fly.',
    ],
    target: null,
  },
  {
    id: 'engineer',
    place: 'builder',
    title: 'The engineer’s panel',
    body: (key) => [`Press ${key('toggleEngineerPanel')} to open the engineer’s panel.`],
    target: null,
    done: (context) => context.engineerPanelOpen,
  },
  {
    id: 'engineerRead',
    place: 'builder',
    title: 'Reading the numbers',
    body: () => [
      'Each row is a stage. Δv is how much that stage can change your speed. TWR is thrust against weight: above 1 it can lift off.',
      'Engines work better in vacuum than in air, so there are two figures for each. Reaching orbit around Cradle takes about 3,400 m/s.',
    ],
    target: 'engineer',
  },
  {
    id: 'launch',
    place: 'builder',
    title: 'To the launch pad',
    body: () => ['Click Launch to put the rocket on the pad.'],
    target: 'launch',
    done: (context) => context.mode === 'flight',
  },
  {
    id: 'throttle',
    place: 'flight',
    title: 'Throttle up',
    body: (key) => [
      'Your height is at the top of the screen, which way you point is the ball at the bottom, the throttle is the arc beside it, the stages are down the left edge, and every figure is in the Flight data window on the right.',
      `Set full throttle: press ${key('throttleFull')}.`,
    ],
    target: 'throttle',
    done: (context) => (context.readouts?.throttle ?? 0) >= 0.99,
  },
  {
    id: 'ignite',
    place: 'flight',
    title: 'Lift-off',
    body: (key) => [`Press ${key('stage')} to light the engine. Each press of ${key('stage')} activates the next stage.`],
    target: null,
    done: (context) => active(context, 'liftoff') || (context.readouts?.missionTimeS ?? null) !== null,
  },
  {
    id: 'climb',
    place: 'flight',
    title: 'Climbing',
    body: (key) => [
      'SAS is on Hold (lit in the SAS menu beside the dial), so the rocket keeps pointing straight up by itself.',
      `Watch Apoapsis: the highest point you would reach if the engine stopped now. When it passes ${HOP_APOAPSIS_M / 1000} km, cut the engine with ${key('throttleCut')}.`,
    ],
    target: 'apoapsis',
    // Cut, or burnt out: either way the engine has stopped.
    done: (context) => context.readouts !== null && !context.readouts.thrusting,
  },
  {
    id: 'stage1',
    place: 'flight',
    title: 'Drop the first stage',
    body: (key) => [`The rocket coasts upwards. Press ${key('stage')} to drop the first stage. It falls away on its own.`],
    target: null,
    done: (context) => context.decouplersLeft <= 1,
  },
  {
    id: 'stage2',
    place: 'flight',
    title: 'Drop the second stage',
    body: (key) => [
      `A hop does not need the second stage either. Press ${key('stage')} again to drop it, leaving the lander: capsule, tank, engine and parachute.`,
    ],
    target: null,
    done: (context) => context.decouplersLeft === 0,
  },
  {
    id: 'parachute',
    place: 'flight',
    title: 'Arm the parachute',
    body: (key) => [
      `Press ${key('stage')} once more to arm the parachute.`,
      'An armed parachute waits, and opens by itself on the way down, below 1 km and once you are slow enough for it to hold. The Parachute line says what it is waiting for: “too high”, “climbing” or “too fast”.',
    ],
    target: 'parachute',
    done: (context) => {
      const status = context.readouts?.parachute;
      return status === 'armed' || status === 'deployed';
    },
  },
  {
    id: 'descent',
    place: 'flight',
    title: 'Coming down',
    body: (key) => [
      'To land safely you must touch down upright, slowly and without sliding sideways. When the parachute opens, SAS turns to Retrograde: the lander hangs tail-down beneath it and lands upright.',
      `Watch Vertical speed: below 8 m/s at touchdown is safe for the engine. ${key('warpUp')} speeds up time (up to 16× in the air, slowing to 4× by itself near the ground and under the parachute) and ${key('warpDown')} slows it again.`,
    ],
    target: 'vertical',
    done: (context) => context.readouts !== null && context.readouts.landed,
  },
  {
    id: 'finished',
    place: 'flight',
    title: 'Landed!',
    body: (key) => [
      'That is a whole flight: build, launch, stage and land.',
      `The next goal is orbit: climb, lean east with ${key('rotateRight')} as you go up, and build up sideways speed until the periapsis is above the atmosphere. Hints will appear along the way.`,
      'Later systems explain themselves the first time you meet them: maneuver nodes, docking and RCS, probes and their power and radio, re-entry heat, and the other worlds. Right click any part in flight for what it can do.',
      'You can turn the tutorial and the hints off in Settings.',
    ],
    target: null,
  },
];

/** A step for when the rocket was lost; the tutorial waits there until the flight is reverted. */
export const LOST_STEP: TutorialStep = {
  id: 'lost',
  place: 'flight',
  title: 'The rocket was lost',
  body: (key) => [`Open the pause menu with ${key('pause')} and choose Revert to launch to try again from the pad.`],
  target: null,
};

export const stepIndex = (id: string): number => TUTORIAL_STEPS.findIndex((step) => step.id === id);

/** Where the tutorial is: a step, or lost (waiting for a revert), or finished. */
export interface TutorialState {
  readonly index: number;
  readonly lost: boolean;
}

export const TUTORIAL_START: TutorialState = { index: 0, lost: false };

/**
 * Moves the tutorial on. A step that is done gives way to the next. Going
 * back to an earlier place (the builder, the space centre) or reverting the
 * flight returns to the first step for that place, and losing the rocket
 * waits for a revert.
 */
export function advanceTutorial(state: TutorialState, context: TutorialContext): TutorialState {
  const launched = context.readouts !== null && context.readouts.missionTimeS !== null;
  const afterLiftoff = state.index > stepIndex('ignite');

  // The rocket is gone once nothing is left to fly.
  const destroyed = active(context, 'destroyed') || context.readouts === null;
  if (context.mode === 'flight' && afterLiftoff && !state.lost && destroyed && currentStep(state)?.id !== 'finished') {
    return { index: state.index, lost: true };
  }
  if (state.lost) {
    // Reverting puts a fresh rocket on the pad.
    if (context.mode === 'flight' && context.readouts && !launched) return { index: stepIndex('throttle'), lost: false };
    if (context.mode === 'builder') return { index: stepIndex('launch'), lost: false };
    if (context.mode === 'spaceCentre') return { index: stepIndex('welcome'), lost: false };
    return state;
  }

  const step = TUTORIAL_STEPS[state.index];
  if (!step) return state;
  // The last step stays put wherever the player goes after landing; Finish ends it.
  if (step.id === 'finished') return state;
  // Launched before the builder steps were done (Launch early, or the launchpad): carry on from the pad.
  if (step.place !== 'flight' && context.mode === 'flight' && context.readouts && !launched) {
    return { index: stepIndex('throttle'), lost: false };
  }
  // Back in the builder or the space centre while a flight step is showing: carry on from there.
  if (step.place === 'flight' && context.mode === 'builder') return { index: stepIndex('launch'), lost: false };
  if (step.place !== 'spaceCentre' && context.mode === 'spaceCentre') return { index: stepIndex('welcome'), lost: false };
  // Reverted to launch partway through the flight.
  if (context.mode === 'flight' && afterLiftoff && context.readouts && !launched && step.id !== 'finished') {
    return { index: stepIndex('throttle'), lost: false };
  }
  return step.done?.(context) ? { index: state.index + 1, lost: false } : state;
}

/** The step to show, or null when the tutorial is over. */
export const currentStep = (state: TutorialState): TutorialStep | null =>
  state.lost ? LOST_STEP : (TUTORIAL_STEPS[state.index] ?? null);

/** The player pressed Next on a step that waits for it. */
export const nextStep = (state: TutorialState): TutorialState => ({ index: state.index + 1, lost: false });
