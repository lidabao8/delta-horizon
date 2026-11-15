import { elementsFromState } from './elements';
import { propagateKepler, type StateVector } from './kepler';

/**
 * The closest approach of two vessels coasting around the same body
 * (Milestone 7 step A4). Like the encounter search for a child body, there is
 * no formula for it: both orbits are sampled with the shared Kepler code,
 * every dip in the distance between them is narrowed down, and the lowest is
 * returned. The existing encounter search is not used or changed.
 */
export interface Approach {
  /** Seconds from the states given. Zero when they are closest right now. */
  readonly inS: number;
  /** Distance between the two centers of mass then (m). */
  readonly distanceM: number;
  /** Their speed relative to each other then (m/s). */
  readonly relativeSpeedMS: number;
  /** Each vessel's state then, relative to the body. */
  readonly a: StateVector;
  readonly b: StateVector;
}

/** Samples per orbit of the faster of the two: the distance between two orbits has no dip narrower than this. */
const SAMPLES_PER_ORBIT = 240;
/** The most samples one search takes, whatever the span. */
const MAX_SAMPLES = 20_000;
/** A dip is narrowed until it is known this well (s). */
const TIME_TOLERANCE_S = 1e-3;

/**
 * The closest the two come within the next `spanS` seconds. `a` and `b` are
 * their states now, around a body of gravitational parameter `mu`. The
 * caller chooses the span: it must end before either leaves the body's
 * sphere, enters air or lands, because neither coasts on this orbit after
 * that.
 */
export function closestApproach(a: StateVector, b: StateVector, mu: number, spanS: number): Approach {
  const at = (inS: number): Approach => {
    const sa = propagateKepler(a, mu, inS);
    const sb = propagateKepler(b, mu, inS);
    return {
      inS,
      distanceM: Math.hypot(sa.r.x - sb.r.x, sa.r.y - sb.r.y),
      relativeSpeedMS: Math.hypot(sa.v.x - sb.v.x, sa.v.y - sb.v.y),
      a: sa,
      b: sb,
    };
  };
  const distance = (inS: number): number => at(inS).distanceM;
  if (!(spanS > 0)) return at(0);

  const periods = [elementsFromState(a, mu).periodS, elementsFromState(b, mu).periodS].filter((periodS) => Number.isFinite(periodS));
  const wantedStepS = periods.length > 0 ? Math.min(...periods) / SAMPLES_PER_ORBIT : spanS / (3 * SAMPLES_PER_ORBIT);
  const count = Math.max(2, Math.min(MAX_SAMPLES, Math.ceil(spanS / wantedStepS)));
  const stepS = spanS / count;

  // Every sample no higher than its neighbours brackets a dip; the two ends count when the distance rises away from them.
  const samples: number[] = [];
  for (let index = 0; index <= count; index += 1) samples.push(distance(index * stepS));
  let bestS = 0;
  let bestM = samples[0]!;
  const consider = (inS: number, distanceM: number): void => {
    if (distanceM < bestM) {
      bestS = inS;
      bestM = distanceM;
    }
  };
  consider(spanS, samples[count]!);
  for (let index = 1; index < count; index += 1) {
    const here = samples[index]!;
    if (here > samples[index - 1]! || here > samples[index + 1]!) continue;
    let lo = (index - 1) * stepS;
    let hi = (index + 1) * stepS;
    for (let i = 0; i < 60 && hi - lo > TIME_TOLERANCE_S; i += 1) {
      const first = lo + (hi - lo) / 3;
      const second = hi - (hi - lo) / 3;
      if (distance(first) < distance(second)) hi = second;
      else lo = first;
    }
    const inS = (lo + hi) / 2;
    consider(inS, distance(inS));
  }
  return at(bestS);
}
