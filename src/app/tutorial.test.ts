import { describe, expect, it } from 'vitest';
import { starterRocket } from '../sim/testing/catalog';
import { testSim } from '../sim/testing/sim';
import type { Command } from '../sim/world/commands';
import type { SimEvent } from '../sim/world/events';
import { flightReadouts } from '../sim/world/readouts';
import { spawnOnPad } from '../sim/world/spawn';
import { activeVessel, emptyWorld, type WorldState } from '../sim/world/state';
import { tickWorld } from '../sim/world/warp';
import {
  HOP_APOAPSIS_M,
  TUTORIAL_START,
  TUTORIAL_STEPS,
  advanceTutorial,
  currentStep,
  nextStep,
  stepIndex,
  type TutorialContext,
  type TutorialState,
} from './tutorial';

const sim = testSim();

const decouplersLeft = (world: WorldState): number =>
  activeVessel(world)?.blueprint.parts.filter((part) => sim.catalog.parts[part.partId]?.decoupler).length ?? 0;

const flightContext = (world: WorldState, events: readonly SimEvent[]): TutorialContext => {
  const vessel = activeVessel(world);
  return {
    mode: 'flight',
    engineerPanelOpen: false,
    readouts: vessel ? flightReadouts(vessel, world.timeS, sim) : null,
    events,
    activeVesselId: world.activeVesselId,
    decouplersLeft: decouplersLeft(world),
  };
};
const placeContext = (mode: TutorialContext['mode'], engineerPanelOpen = false): TutorialContext => ({
  mode,
  engineerPanelOpen,
  readouts: null,
  events: [],
  activeVesselId: null,
  decouplersLeft: 0,
});

/** Walks through the space centre and builder steps as a player would, ending on the pad. */
function throughBuilder(): TutorialState {
  let state = TUTORIAL_START;
  state = advanceTutorial(state, placeContext('spaceCentre'));
  expect(currentStep(state)?.id).toBe('welcome');
  state = advanceTutorial(state, placeContext('builder')); // clicked Builder
  expect(currentStep(state)?.id).toBe('rocket');
  state = nextStep(state); // read it, pressed Next
  state = advanceTutorial(state, placeContext('builder', true)); // pressed Tab
  expect(currentStep(state)?.id).toBe('engineerRead');
  state = nextStep(state);
  expect(currentStep(state)?.id).toBe('launch');
  return state;
}

/** What a player does when shown each flight step, following its words. */
function playerCommands(stepId: string, world: WorldState): Command[] {
  const vessel = activeVessel(world);
  if (!vessel) return [];
  const readouts = flightReadouts(vessel, world.timeS, sim);
  switch (stepId) {
    case 'throttle':
      return [{ type: 'setThrottle', value: 1 }];
    case 'ignite':
      return [{ type: 'stage' }];
    case 'climb':
      return (readouts.apoapsisAltitudeM ?? 0) > HOP_APOAPSIS_M ? [{ type: 'setThrottle', value: 0 }] : [];
    case 'stage1':
    case 'stage2':
    case 'parachute':
      return [{ type: 'stage' }];
    default:
      return [];
  }
}

/** Flies the tutorial's flight steps from the pad, one key press per step, as the tutorial asks. */
function flyTutorial(state: TutorialState, world: WorldState, maxTicks = 60 * 900) {
  const seen: string[] = [];
  const allEvents: SimEvent[] = [];
  let acted = '';
  for (let tick = 0; tick < maxTicks; tick += 1) {
    const step = currentStep(state);
    if (!step || step.id === 'finished' || step.id === 'lost') break;
    if (seen.at(-1) !== step.id) seen.push(step.id);
    // One press per instruction, as a player would (the climb step waits for its moment).
    const commands = acted === step.id && step.id !== 'climb' ? [] : playerCommands(step.id, world);
    if (commands.length > 0) acted = step.id;
    const result = tickWorld(world, commands, sim);
    world = result.world;
    allEvents.push(...result.events);
    state = advanceTutorial(state, flightContext(world, result.events));
  }
  return { state, world, seen, events: allEvents };
}

describe('the guided first launch', () => {
  it('takes a new player from the space centre to a parachute landing, following its words alone', () => {
    let state = throughBuilder();
    const world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    state = advanceTutorial(state, flightContext(world, [])); // clicked Launch
    expect(currentStep(state)?.id).toBe('throttle');

    const flight = flyTutorial(state, world);
    const summary = `${flight.seen.join(' > ')} | ${flight.events.map((event) => event.type).join(', ')}`;
    expect(currentStep(flight.state)?.id, summary).toBe('finished');
    expect(flight.seen, summary).toEqual(['throttle', 'ignite', 'climb', 'stage1', 'stage2', 'parachute', 'descent']);
    const landed = flight.events.find((event) => event.type === 'landed' && event.vesselId === 'vessel-1');
    expect(landed, summary).toBeDefined();
    expect(flight.events.some((event) => event.type === 'destroyed' && event.vesselId === 'vessel-1'), summary).toBe(false);
  }, 60_000);

  it('still lands if the player lets the first stage burn out instead of cutting the engine', () => {
    let state = advanceTutorial(throughBuilder(), flightContext(spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world, []));
    let world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    // Throttle up and launch, then never press X.
    world = tickWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], sim).world;
    state = advanceTutorial(state, flightContext(world, []));
    state = advanceTutorial(state, flightContext(world, []));
    expect(currentStep(state)?.id).toBe('climb');
    for (let tick = 0; tick < 60 * 400 && currentStep(state)?.id === 'climb'; tick += 1) {
      const result = tickWorld(world, [], sim);
      world = result.world;
      state = advanceTutorial(state, flightContext(world, result.events));
    }
    expect(currentStep(state)?.id).toBe('stage1');
    // Burnt out with the throttle still up; dropping the stage lights the next engine, so cut it as the next steps go.
    world = tickWorld(world, [{ type: 'setThrottle', value: 0 }], sim).world;
    const flight = flyTutorial(state, world, 60 * 1200);
    expect(currentStep(flight.state)?.id, flight.seen.join(' > ')).toBe('finished');
  }, 60_000);

  it('waits for a revert when the rocket is lost, then starts again from the pad', () => {
    const pad = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    let state: TutorialState = { index: stepIndex('descent'), lost: false };
    const destroyed: SimEvent = {
      type: 'destroyed',
      timeS: 1,
      vesselId: 'vessel-1',
      vesselName: 'Lumen Starter',
      isDebris: false,
      bodyId: 'cradle',
      longitudeRad: 0,
      cause: 'vertical speed',
      descentSpeedMS: 40,
      horizontalSpeedMS: 0,
      tiltRad: 0,
    };
    state = advanceTutorial(state, { ...flightContext(emptyWorld(), [destroyed]), activeVesselId: 'vessel-1' });
    expect(currentStep(state)?.id).toBe('lost');
    // Nothing to fly: it keeps waiting.
    state = advanceTutorial(state, flightContext(emptyWorld(), []));
    expect(currentStep(state)?.id).toBe('lost');
    // Revert to launch: a fresh rocket on the pad.
    state = advanceTutorial(state, flightContext(pad, []));
    expect(currentStep(state)?.id).toBe('throttle');
  });

  it('goes back to the right step after a revert, or a return to the builder or the space centre', () => {
    const pad = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    const midFlight: TutorialState = { index: stepIndex('stage2'), lost: false };
    expect(currentStep(advanceTutorial(midFlight, flightContext(pad, [])))?.id).toBe('throttle');
    expect(currentStep(advanceTutorial(midFlight, placeContext('builder')))?.id).toBe('launch');
    expect(currentStep(advanceTutorial(midFlight, placeContext('spaceCentre')))?.id).toBe('welcome');
  });

  it('stays on its last step wherever the player goes after landing', () => {
    const finished: TutorialState = { index: stepIndex('finished'), lost: false };
    expect(currentStep(advanceTutorial(finished, placeContext('spaceCentre')))?.id).toBe('finished');
    expect(currentStep(advanceTutorial(finished, placeContext('builder')))?.id).toBe('finished');
  });

  it('carries on from the pad if the player launches before the builder steps are done', () => {
    const pad = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    for (const id of ['welcome', 'engineer', 'engineerRead']) {
      expect(currentStep(advanceTutorial({ index: stepIndex(id), lost: false }, flightContext(pad, [])))?.id).toBe('throttle');
    }
  });

  it('starts again from the space centre if the player goes there after losing the rocket', () => {
    expect(currentStep(advanceTutorial({ index: stepIndex('descent'), lost: true }, placeContext('spaceCentre')))?.id).toBe('welcome');
  });

  it('has a step for each part of the flight the plan asks for, each with words and somewhere to be', () => {
    const ids = TUTORIAL_STEPS.map((step) => step.id);
    for (const id of ['launch', 'ignite', 'stage1', 'parachute', 'descent', 'finished']) expect(ids).toContain(id);
    for (const step of TUTORIAL_STEPS) expect(step.body((action) => action).join(' ').length).toBeGreaterThan(20);
  });
});

describe('the tutorial’s words for Milestone 4', () => {
  it('points at the SAS menu when it talks about SAS', () => {
    const climb = TUTORIAL_STEPS.find((step) => step.id === 'climb')!;
    expect(climb.body(() => 'X').join(' ')).toMatch(/SAS menu/);
  });

  it('gives the faster warp levels and when they slow by themselves', () => {
    const descent = TUTORIAL_STEPS.find((step) => step.id === 'descent')!;
    expect(descent.body(() => 'X').join(' ')).toMatch(/up to 16× in the air, slowing to 4× by itself/);
  });
});
