import { bodyStateAt, getBody, type BodySystem } from '../bodies/system';
import { closestApproach } from './approach';
import { elementsFromState } from './elements';
import type { StateVector } from './kepler';
import { predictWithNode, type Patch, type PatchOptions } from './patches';
import { captureBurnMS, captureRadiusM } from './transferPlan';

/**
 * Aiming a planned burn at the target against the real prediction (Milestone 12p step 3). The planner's first guess can miss a small
 * sphere by far (Ember's is about 0.1° of its orbit), so the node's time and prograde Δv are searched until the predicted path
 * enters the target's sphere, then until its closest pass is near the capture orbit. The prediction is the one the map and rails
 * warp use (`predictWithNode`), so what this finds is what the map then shows. Read-only, run once when the player places the node.
 *
 * The score: inside the target's sphere, how far the closest pass is from the capture radius; outside it, the sphere's radius plus
 * the closest approach to the target's center on the stretch of path around the target's parent (`closestApproach`, never the
 * patch's `closest`, which names whichever child passes nearest, usually the planet just left).
 */
export interface Aim {
  readonly timeS: number;
  readonly progradeMS: number;
}

export interface AimResult {
  readonly node: Aim;
  /** Whether the predicted path after the node enters the target's sphere. */
  readonly encounter: boolean;
  /** The closest pass to the target's center then (m), or null without an encounter. */
  readonly periapsisM: number | null;
  /** The prograde burn at that pass into the capture orbit, from the predicted arrival speed; null without an encounter. */
  readonly captureMS: number | null;
}

const MAX_EVALUATIONS = 160;
const NO_PATH = 1e15;

interface Scored {
  readonly score: number;
  readonly arrival: Patch | null;
}

/**
 * The best node found from `start` toward `targetId`, from a vessel at `state` around `bodyId` at `timeS`. `stepS` is the first
 * time step (a fraction of the parking orbit's period) and `searchSpanS` how long past each patch's start a closest approach is
 * looked for when the patch has no end.
 */
export function refineTransfer(
  state: StateVector,
  bodyId: string,
  timeS: number,
  targetId: string,
  start: Aim,
  bodies: BodySystem,
  options: PatchOptions,
  stepS: number,
  searchSpanS: number,
): AimResult {
  const target = getBody(bodies, targetId);
  const parentId = target.parentId!;
  const parent = getBody(bodies, parentId);
  const wantedM = captureRadiusM(target);

  const score = (aim: Aim): Scored => {
    if (!(aim.timeS > timeS)) return { score: NO_PATH, arrival: null };
    const after = predictWithNode(state, bodyId, timeS, { timeS: aim.timeS, progradeMS: aim.progradeMS, radialMS: 0 }, bodies, options).after;
    const arrival = after.find((patch) => patch.bodyId === targetId) ?? null;
    if (arrival) return { score: Math.abs(elementsFromState(arrival.state, target.mu).periapsisRadiusM - wantedM), arrival };
    // Around the target's parent: the first patch there that is not the departure body's own (unless that is the parent).
    const around = after.find((patch) => patch.bodyId === parentId && (parentId === bodyId || patch !== after[0]));
    if (!around) return { score: NO_PATH, arrival: null };
    const spanS = Number.isFinite(around.endS) ? around.endS - around.startS : searchSpanS;
    const pass = closestApproach(around.state, bodyStateAt(target, around.startS), parent.mu, spanS);
    return { score: target.soiRadiusM + pass.distanceM, arrival: null };
  };

  let best = { aim: start, ...score(start) };
  let timeStep = stepS;
  let dvStep = Math.max(5, Math.abs(start.progradeMS) * 0.02);
  let evaluations = 1;
  while (evaluations < MAX_EVALUATIONS && (timeStep > 0.01 || dvStep > 0.001)) {
    let improved = false;
    const tries: Aim[] = [
      { timeS: best.aim.timeS + timeStep, progradeMS: best.aim.progradeMS },
      { timeS: best.aim.timeS - timeStep, progradeMS: best.aim.progradeMS },
      { timeS: best.aim.timeS, progradeMS: best.aim.progradeMS + dvStep },
      { timeS: best.aim.timeS, progradeMS: best.aim.progradeMS - dvStep },
    ];
    for (const aim of tries) {
      if (evaluations >= MAX_EVALUATIONS) break;
      const tried = score(aim);
      evaluations += 1;
      if (tried.score < best.score) {
        best = { aim, ...tried };
        improved = true;
      }
    }
    if (!improved) {
      timeStep /= 2;
      dvStep /= 2;
    }
  }

  const arrival = best.arrival;
  if (!arrival) return { node: best.aim, encounter: false, periapsisM: null, captureMS: null };
  const elements = elementsFromState(arrival.state, target.mu);
  const r = Math.hypot(arrival.state.r.x, arrival.state.r.y);
  const vInfSquared = arrival.state.v.x ** 2 + arrival.state.v.y ** 2 - (2 * target.mu) / r;
  return {
    node: best.aim,
    encounter: true,
    periapsisM: elements.periapsisRadiusM,
    captureMS: captureBurnMS(target.mu, wantedM, Math.sqrt(Math.max(0, vInfSquared))),
  };
}
