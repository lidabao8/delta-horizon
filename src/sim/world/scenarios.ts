import { surfaceStateAt } from '../bodies/rotation';
import { getBody } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import { assemble } from '../vessel/assemble';
import { splitAtDecoupler, stageList } from '../vessel/staging';
import type { SimContext } from './context';
import { spawnInFlight, spawnOnPad } from './spawn';
import { emptyWorld, type WorldState } from './state';

/**
 * A ready-made world for tests and for the dev-only scenario menu. Each one
 * is built from the given rocket rather than stored, so it always matches
 * the current part values and world format.
 */
export interface Scenario {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  build(sim: SimContext, rocket: Blueprint): WorldState;
}

/** The rocket with its first stage already dropped, if it has one. */
function withoutFirstStage(rocket: Blueprint, sim: SimContext): Blueprint {
  const first = stageList(assemble(rocket, sim.catalog)).find((action) => action.kind === 'decouple');
  return first?.kind === 'decouple' ? splitAtDecoupler(rocket, first.decouplerId).upper : rocket;
}

const rootBody = (sim: SimContext) => getBody(sim.bodies, sim.bodies.rootId);

export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'pad',
    name: 'On the pad',
    description: 'The rocket on the launch pad, fuelled and ready.',
    build: (sim, rocket) => spawnOnPad(emptyWorld(), rocket, sim.bodies.rootId, sim).world,
  },
  {
    id: 'low-orbit',
    name: 'Low orbit',
    description: 'First stage gone, in a circular orbit 80 km up, flying east.',
    build: (sim, rocket) => {
      const body = rootBody(sim);
      const radiusM = body.radiusM + 80_000;
      const speedMS = Math.sqrt(body.mu / radiusM);
      // Over the launch site's starting position, moving the way the body spins.
      const direction = Math.sign(body.rotationRateRadS) || 1;
      return spawnInFlight(
        emptyWorld(),
        withoutFirstStage(rocket, sim),
        body.id,
        { r: { x: 0, y: radiusM }, v: { x: -direction * speedMS, y: 0 } },
        direction > 0 ? Math.PI : 0,
        sim,
        true,
      ).world;
    },
  },
  {
    id: 'falling',
    name: 'Falling from 3 km',
    description: 'First stage gone, 3 km above the launch site with no speed over the ground.',
    build: (sim, rocket) => {
      const body = rootBody(sim);
      const longitudeRad = body.launchSite?.longitudeRad ?? Math.PI / 2;
      const state = surfaceStateAt(body, longitudeRad, 0, 3000);
      return spawnInFlight(emptyWorld(), withoutFirstStage(rocket, sim), body.id, state, longitudeRad, sim, true)
        .world;
    },
  },
];

export function findScenario(id: string): Scenario {
  const scenario = SCENARIOS.find((candidate) => candidate.id === id);
  if (!scenario) throw new Error(`Unknown scenario "${id}".`);
  return scenario;
}
