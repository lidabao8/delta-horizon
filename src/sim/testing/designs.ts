import type { Blueprint, PartInstance } from '../data/blueprintSchema';
import { blueprintFromStack } from '../vessel/blueprint';

/**
 * Test support: the rockets a careful career player builds, one per
 * launchpad. Shared by the career balance tests and the golden regression
 * tests, so both fly exactly the same designs.
 */

type Part = [id: string, partId: string, params?: Record<string, number>];

export const stack = (name: string, parts: Part[]): Blueprint =>
  blueprintFromStack(name, parts.map(([id, partId, params]) => ({ id, partId, ...(params ? { params } : {}) })));

export const capsuleParts: Part[] = [
  ['chute', 'parachute'],
  ['capsule', 'capsule'],
];

/** The first launchpad (2.7 t): the starting tank, as long as it fits. */
export const sounder = stack('Sounder', [...capsuleParts, ['tank', 'tank', { diameterM: 1, lengthM: 1.25 }], ['engine', 'engine-a']]);

/** The second launchpad (4.5 t): one stage, a longer tank. */
export const spaceHopper = stack('Space hopper', [
  ...capsuleParts,
  ['tank', 'tank', { diameterM: 1, lengthM: 3.3 }],
  ['engine', 'engine-a'],
]);

/** The third launchpad (9 t): two stages, the upper one keeping enough to come home. */
export const orbiter = stack('Orbiter', [
  ...capsuleParts,
  ['lander-tank', 'tank', { diameterM: 1.25, lengthM: 1.2 }],
  ['lander-engine', 'engine-a', { thrustLimit: 0.5 }],
  ['decoupler', 'decoupler'],
  ['stage-tank', 'tank', { diameterM: 1.25, lengthM: 3.7 }],
  ['stage-engine', 'engine-a'],
]);

/** The fourth launchpad (30 t): the starter rocket's stages on 1.25 m tanks, with the lander engine at `landerThrust`. */
export const lumenRocket = (name: string, landerThrust: number): Blueprint =>
  stack(name, [
    ...capsuleParts,
    ['lander-tank', 'tank', { diameterM: 1.25, lengthM: 2 }],
    ['lander-engine', 'engine-a', { thrustLimit: landerThrust }],
    ['decoupler-2', 'decoupler'],
    ['stage-2-tank', 'tank', { diameterM: 1.25, lengthM: 4 }],
    ['stage-2-engine', 'engine-a'],
    ['decoupler-1', 'decoupler'],
    // 9.5 m, the longest tank since the 2026-11-30 0.8 scale (it was 10 m, which no launch check accepts now).
    ['stage-1-tank', 'tank', { diameterM: 1.25, lengthM: 9.5 }],
    ['stage-1-engine', 'engine-a'],
  ]);

export interface BoosterOptions {
  /** Radial decouplers let the boosters' propellant flow to the core. */
  readonly crossfeed?: boolean;
  /** Which sides get a booster. Both sides are mirrored twins. */
  readonly sides?: readonly ('left' | 'right')[];
  readonly coreLengthM?: number;
  readonly boosterLengthM?: number;
  /** A second core stage above a stack decoupler (upper tank and engine). */
  readonly upperStage?: boolean;
}

/**
 * A core (capsule, optional upper stage, 1.25 m tank, Engine A) with boosters
 * on radial decouplers 2 m below the top of the core tank: each a nose cone,
 * a 1 m tank and an Engine A.
 */
export function boosterRocket({
  crossfeed = false,
  sides = ['left', 'right'],
  coreLengthM = 4,
  boosterLengthM = 3,
  upperStage = false,
}: BoosterOptions = {}): Blueprint {
  const parts: PartInstance[] = [{ id: 'capsule', partId: 'capsule', attachedTo: null }];
  let above = 'capsule';
  if (upperStage) {
    parts.push(
      { id: 'upper-tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 1.5 }, attachedTo: { instanceId: above, node: 'bottom' } },
      { id: 'upper-engine', partId: 'engine-a', params: { thrustLimit: 0.5 }, attachedTo: { instanceId: 'upper-tank', node: 'bottom' } },
      { id: 'decoupler', partId: 'decoupler', attachedTo: { instanceId: 'upper-engine', node: 'bottom' } },
    );
    above = 'decoupler';
  }
  parts.push(
    { id: 'core', partId: 'tank', params: { diameterM: 1.25, lengthM: coreLengthM }, attachedTo: { instanceId: above, node: 'bottom' } },
    { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'core', node: 'bottom' } },
  );
  const both = sides.length === 2;
  for (const side of sides) {
    const s = side === 'left' ? 'l' : 'r';
    const o = side === 'left' ? 'r' : 'l';
    const twin = (id: string) => (both ? { mirror: `${id}-${o}` } : {});
    parts.push(
      { id: `rd-${s}`, partId: 'radial-decoupler', ...twin('rd'), ...(crossfeed ? { params: { crossfeed: true } } : {}), attachedTo: { instanceId: 'core', node: side, alongM: 2 } },
      { id: `bt-${s}`, partId: 'tank', ...twin('bt'), params: { diameterM: 1, lengthM: boosterLengthM }, attachedTo: { instanceId: `rd-${s}`, node: side } },
      { id: `be-${s}`, partId: 'engine-a', ...twin('be'), attachedTo: { instanceId: `bt-${s}`, node: 'bottom' } },
      { id: `nc-${s}`, partId: 'nose-cone', ...twin('nc'), attachedTo: { instanceId: `bt-${s}`, node: 'top' } },
    );
  }
  return { formatVersion: 5, name: 'Boosters', parts };
}

/**
 * Milestone 3b's comparison on the 30 t launchpad: the same top (parachute,
 * capsule, a 3 m tank on a Vacuum Engine, a decoupler) on two kinds of
 * lower half of the same mass.
 */
const comparisonTop = (): PartInstance[] => [
  { id: 'chute', partId: 'parachute', attachedTo: null },
  { id: 'capsule', partId: 'capsule', attachedTo: { instanceId: 'chute', node: 'bottom' } },
  { id: 'upper-tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 3 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
  { id: 'upper-engine', partId: 'engine-v', attachedTo: { instanceId: 'upper-tank', node: 'bottom' } },
  { id: 'dec', partId: 'decoupler', attachedTo: { instanceId: 'upper-engine', node: 'bottom' } },
];

/**
 * Below the top: a 5 m core on Engine A with a mirrored pair of boosters (a
 * 1.25 m × 5 m tank on Engine A, under a nose cone) on radial decouplers, with
 * crossfeed off or on (asparagus).
 */
export function comparisonBoosted(crossfeed: boolean): Blueprint {
  const parts = comparisonTop();
  parts.push(
    { id: 'core', partId: 'tank', params: { diameterM: 1.25, lengthM: 5 }, attachedTo: { instanceId: 'dec', node: 'bottom' } },
    { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'core', node: 'bottom' } },
  );
  for (const [s, o, side] of [['l', 'r', 'left'], ['r', 'l', 'right']] as const) {
    parts.push(
      { id: `rd-${s}`, partId: 'radial-decoupler', mirror: `rd-${o}`, ...(crossfeed ? { params: { crossfeed: true } } : {}), attachedTo: { instanceId: 'core', node: side, alongM: 2 } },
      // 4.5 m (5 m before the 2026-12-19 rebalance, whose heavier engines and tanks took it to 31.2 t, over the 30 t launchpad).
      { id: `bt-${s}`, partId: 'tank', mirror: `bt-${o}`, params: { diameterM: 1.25, lengthM: 4.5 }, attachedTo: { instanceId: `rd-${s}`, node: side } },
      { id: `be-${s}`, partId: 'engine-a', mirror: `be-${o}`, attachedTo: { instanceId: `bt-${s}`, node: 'bottom' } },
      { id: `nc-${s}`, partId: 'nose-cone', mirror: `nc-${o}`, attachedTo: { instanceId: `bt-${s}`, node: 'top' } },
    );
  }
  return { formatVersion: 5, name: crossfeed ? 'Asparagus' : 'Boosted', parts };
}

/** Below the top: a 1.25 m × 4 m stage on Engine A, a decoupler, and a 1.5 m first stage on Engine A, its length given. */
export function comparisonStack(firstStageLengthM: number): Blueprint {
  const parts = comparisonTop();
  parts.push(
    { id: 's2-tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 4 }, attachedTo: { instanceId: 'dec', node: 'bottom' } },
    { id: 's2-engine', partId: 'engine-a', attachedTo: { instanceId: 's2-tank', node: 'bottom' } },
    { id: 'dec-1', partId: 'decoupler', attachedTo: { instanceId: 's2-engine', node: 'bottom' } },
    { id: 's1-tank', partId: 'tank', params: { diameterM: 1.5, lengthM: firstStageLengthM }, attachedTo: { instanceId: 'dec-1', node: 'bottom' } },
    { id: 's1-engine', partId: 'engine-a', attachedTo: { instanceId: 's1-tank', node: 'bottom' } },
  );
  return { formatVersion: 5, name: 'Stack', parts };
}
