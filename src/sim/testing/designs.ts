import type { Blueprint } from '../data/blueprintSchema';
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
    ['stage-1-tank', 'tank', { diameterM: 1.25, lengthM: 10 }],
    ['stage-1-engine', 'engine-a'],
  ]);
