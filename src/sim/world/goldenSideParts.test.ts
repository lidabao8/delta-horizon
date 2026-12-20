import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { boosterRocket } from '../testing/designs';
import { golden, normalise, record, type Script } from '../testing/golden';
import { LEGS_STOWED, legLander, overLumen } from '../testing/landers';
import { testSim } from '../testing/sim';
import { assemble, fullPropellant } from '../vessel/assemble';
import { staged, vesselStats } from '../vessel/deltaV';
import { dragProfile } from '../vessel/drag';
import { contactShape, massProps, standingHeightM } from '../vessel/massProps';
import { stageContents } from '../vessel/staging';
import type { Command } from './commands';
import { flightReadouts } from './readouts';
import { findScenario } from './scenarios';
import { spawnOnPad } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';

/**
 * Golden regression for Milestone 3b: what boosted, crossfed, lopsided and
 * legged vessels did when Milestone 3 steps 2–5 were finished, recorded
 * before 3b changed anything. Like the stack-only records in
 * `golden.test.ts`, every number must match bit-for-bit; a failure means a
 * change has altered how these vessels fly, which needs the user's agreement.
 *
 * These records are separate from the stack-only ones so that recording them
 * never rewrote an older file. To re-record only these (when a change to
 * flight is meant): `UPDATE_GOLDEN=1 npx vitest run src/sim/world/goldenSideParts.test.ts`.
 */

const sim = testSim();
const EVERY = 120;

const propellantOf = (world: WorldState, tankId: string): number | null => {
  const vessel = activeVessel(world);
  if (!vessel || !vessel.blueprint.parts.some((part) => part.id === tankId)) return null;
  return vessel.propellant[tankId] ?? 0;
};

const altitude = (world: WorldState): number => {
  const vessel = activeVessel(world);
  return vessel ? flightReadouts(vessel, world.timeS, sim).altitudeM : 0;
};

/**
 * A boosted ascent, staged from the tanks themselves rather than from any
 * readout (so a later change to the HUD's figures cannot change the script):
 * light everything, push east at 1 km, SAS prograde, drop the boosters when
 * both booster tanks are dry, drop the core when its tank is dry. 4× warp
 * for a while in the middle.
 */
// The push east is 30 ticks (100 until 2026-12-20): every engine gimbals since Milestone 5, and the 2026-12-19 rebalance's
// heavier rockets turned over and crashed with the long push.
const boostedAscent = (kickTicks = 30): Script => {
  let kickAt = -1;
  return (tick, world) => {
    const commands: Command[] = [];
    if (tick === 0) commands.push({ type: 'stage' }, { type: 'setThrottle', value: 1 });
    if (kickAt < 0 && tick > 0 && altitude(world) > 1000) {
      kickAt = tick;
      commands.push({ type: 'setSteer', value: -1 });
    }
    if (kickAt > 0 && tick === kickAt + kickTicks) commands.push({ type: 'setSteer', value: 0 });
    if (kickAt > 0 && tick === kickAt + 340) commands.push({ type: 'setSasMode', mode: 'prograde' });
    if (tick === 2400) commands.push({ type: 'setWarp', index: 3 });
    if (tick === 4200) commands.push({ type: 'setWarp', index: 0 });
    if (tick > 0) {
      const left = propellantOf(world, 'bt-l');
      const right = propellantOf(world, 'bt-r');
      const core = propellantOf(world, 'core');
      if (left !== null && right !== null && left <= 0 && right <= 0) commands.push({ type: 'stage' });
      else if (left === null && right === null && core !== null && core <= 0) commands.push({ type: 'stage' });
    }
    return commands;
  };
};

/** Lights the lopsided rocket's engines at full throttle and leaves it to swing. */
const lopsidedBurn: Script = (tick) => (tick === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: 1 }] : []);

/** Presses the legs key once, at the start. */
const pressG: Script = (tick) => (tick === 0 ? [{ type: 'toggleLegs' }] : []);
const coast: Script = () => [];

/** 30 m above Lumen, coming down at 3 m/s with the nose 0.4 rad (23°) off vertical, legs stowed: about 10 m/s at touchdown. */
const fallingLander = (withLegs: boolean): WorldState =>
  overLumen(legLander(withLegs), LEGS_STOWED, { gapM: 30, descentMS: 3, tiltRad: 0.4 });

const boosters = (crossfeed: boolean): Blueprint => boosterRocket({ crossfeed, upperStage: true });

const flights: Record<string, () => { world: WorldState; script: () => Script; ticks: number }> = {
  'boosters-ascent': () => ({ world: spawnOnPad(emptyWorld(), boosters(false), 'cradle', sim).world, script: boostedAscent, ticks: 7200 }),
  'boosters-crossfeed-ascent': () => ({ world: spawnOnPad(emptyWorld(), boosters(true), 'cradle', sim).world, script: boostedAscent, ticks: 7200 }),
  'lopsided-burn': () => ({ world: findScenario('side-parts').build(sim, boosters(false)), script: () => lopsidedBurn, ticks: 480 }),
  'legs-deployed-landing': () => ({ world: fallingLander(true), script: () => pressG, ticks: 600 }),
  'legs-stowed-landing': () => ({ world: fallingLander(true), script: () => coast, ticks: 600 }),
  'legless-landing': () => ({ world: fallingLander(false), script: () => coast, ticks: 600 }),
};

describe('golden regression: boosted, lopsided and legged flights fly exactly as at the end of Milestone 3 step 7', () => {
  it.each(Object.keys(flights))('%s', (name) => {
    const { world, script, ticks } = flights[name]!();
    const fresh = () => {
      const { checkpoints, events } = record(world, sim, script(), ticks, EVERY, true);
      return { checkpoints, events };
    };
    const stored = golden(`golden/side-parts/flight-${name}.json`, fresh);
    expect(normalise(fresh())).toEqual(stored);
  }, 60_000);
});

const lopsided = (): Blueprint => activeVessel(findScenario('side-parts').build(sim, boosters(false)))!.blueprint;

const designs: Record<string, () => Blueprint> = {
  boosters: () => boosters(false),
  'boosters-crossfeed': () => boosters(true),
  'boosters-no-upper': () => boosterRocket(),
  lopsided,
  'legs-lander': () => legLander(true),
};

/** Everything the readouts and the sim derive from a design before it flies, side parts included. */
function designFigures(blueprint: Blueprint) {
  const assembly = assemble(blueprint, sim.catalog);
  const full = fullPropellant(assembly);
  const empty = Object.fromEntries(Object.keys(full).map((id) => [id, 0]));
  const withStages = staged(blueprint, sim.catalog);
  const stageNumbers = [...new Set(withStages.parts.flatMap((part) => (part.stage === undefined ? [] : [part.stage])))].sort((a, b) => a - b);
  const tuning = sim.catalog.tuning;
  const control = { minRadS2: tuning.turnAcceleration.minRadS2, maxRadS2: tuning.turnAcceleration.maxRadS2, warnFraction: tuning.thrustOffsetWarnFraction };
  const fullProps = massProps(assembly, full);
  return {
    parts: assembly.allParts.map((part) => ({
      id: part.instanceId,
      diameterM: part.diameterM,
      heightM: part.heightM,
      bottomM: part.bottomM,
      centreM: part.centreM,
      acrossM: part.acrossM,
      dryMassKg: part.dryMassKg,
      propellantCapacityKg: part.propellantCapacityKg,
    })),
    heightM: assembly.heightM,
    lowestM: assembly.lowestM,
    massFull: fullProps,
    massEmpty: massProps(assembly, empty),
    drag: dragProfile(assembly),
    contactStowed: contactShape(assembly, fullProps, false),
    contactOut: contactShape(assembly, fullProps, true),
    standingStowedM: standingHeightM(assembly, fullProps, false),
    standingOutM: standingHeightM(assembly, fullProps, true),
    stages: withStages.parts.map((part) => ({ id: part.id, stage: part.stage ?? null })),
    stageContents: stageNumbers.map((stage) => ({ stage, ...stageContents(withStages, sim.catalog, stage) })),
    statsCradle: vesselStats(withStages, sim.catalog, { gravityMS2: 9.80665, control }),
    statsLumen: vesselStats(withStages, sim.catalog, { gravityMS2: 1.6, seaLevelPressurePa: 0, control }),
  };
}

describe('golden regression: design figures of boosted, lopsided and legged designs', () => {
  it.each(Object.keys(designs))('%s', (name) => {
    const fresh = () => designFigures(designs[name]!());
    expect(normalise(fresh())).toEqual(golden(`golden/side-parts/design-${name}.json`, fresh));
  });
});
