import type { Body } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import { blueprintFromStack } from '../vessel/blueprint';
import { createSimContext, type SimContext } from '../world/context';
import { testCatalog } from './catalog';

/** Test support: sim contexts and small rockets. */

let cached: SimContext | undefined;

/** The sim context for the real data files. */
export function testSim(): SimContext {
  cached ??= createSimContext(testCatalog());
  return cached;
}

/**
 * A sim context whose root body has some properties replaced, for tests that
 * need an idealised world (no gravity, uniform air and so on).
 */
export function simWithRootBody(overrides: Partial<Body>): SimContext {
  const base = testSim();
  const root: Body = { ...base.bodies.bodies[base.bodies.rootId]!, ...overrides };
  return {
    catalog: base.catalog,
    bodies: {
      ...base.bodies,
      bodies: { ...base.bodies.bodies, [root.id]: root },
      list: base.bodies.list.map((body) => (body.id === root.id ? root : body)),
    },
  };
}

/** Capsule, one 1.25 m × 2 m tank and one engine. */
export const singleStageRocket = (thrustLimit = 1): Blueprint =>
  blueprintFromStack('Single', [
    { id: 'capsule', partId: 'capsule' },
    { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
    { id: 'engine', partId: 'engine-a', params: { thrustLimit } },
  ]);

/** A capsule on its own: no engine, no propellant. */
export const capsuleOnly = (): Blueprint => blueprintFromStack('Pod', [{ id: 'capsule', partId: 'capsule' }]);
