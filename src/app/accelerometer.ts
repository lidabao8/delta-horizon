/**
 * The g-force meter's reading (2026-12-18, the user: "add gforce meter also with m.s^2"): the acceleration the crew feels, that
 * is the proper acceleration (everything but gravity: engines, RCS, drag, chutes, the ground pushing up). It reads about 1 g on
 * the pad at home, 0 g coasting in orbit, and the engines' push in a burn.
 *
 * It is worked out in the app from the sim's states before and after each step, so the sim is untouched: the change of velocity
 * over the step, less gravity (averaged over the step's two ends). Above 1% of c, and near a compact body, it uses proper
 * velocity, whose change is the push felt on board along the motion. On rails nothing pushes, so it reads 0. When a step is too
 * long for a clean difference (rails-level burn warp, a landed vessel in rails warp) it falls back to the forces themselves:
 * thrust over mass in flight, gravity less the spin's pull on the ground.
 */
import type { Vec2 } from '../sim/math/vec2';
import { SPEED_OF_LIGHT_MS } from '../sim/math/units';
import { toProper } from '../sim/math/relativity';
import { getBody } from '../sim/bodies/system';
import { vesselKinematics } from '../sim/world/kinematics';
import { activeVessel, type WorldState } from '../sim/world/state';
import type { SimContext } from '../sim/world/context';
import type { FlightReadouts } from '../sim/world/readouts';

/** Longest step (s) the difference is trusted over; longer steps use the forces instead. */
const MAX_DIFFERENCE_STEP_S = 0.5;
/** How fast the shown value follows (s of real time), so single-step jolts do not flicker the needle. */
const SMOOTHING_S = 0.15;

interface Sample {
  readonly vesselId: string;
  readonly bodyId: string;
  readonly timeS: number;
  readonly r: Vec2;
  /** Velocity, or proper velocity above 1% of c and near a compact body. */
  readonly u: Vec2;
}

/** Gravity's pull (m/s²) at r from a point mass mu. */
function gravityAt(mu: number, r: Vec2): Vec2 {
  const radiusM = Math.hypot(r.x, r.y);
  if (radiusM <= 0 || mu === 0) return { x: 0, y: 0 };
  const k = -mu / radiusM ** 3;
  return { x: k * r.x, y: k * r.y };
}

/** The felt acceleration (m/s²) between two samples on the same body: Δu/Δt less the mean of gravity at the two ends. */
export function properAccelerationMS2(mu: number, before: Pick<Sample, 'timeS' | 'r' | 'u'>, after: Pick<Sample, 'timeS' | 'r' | 'u'>): number {
  const dt = after.timeS - before.timeS;
  const g0 = gravityAt(mu, before.r);
  const g1 = gravityAt(mu, after.r);
  const ax = (after.u.x - before.u.x) / dt - (g0.x + g1.x) / 2;
  const ay = (after.u.y - before.u.y) / dt - (g0.y + g1.y) / 2;
  return Math.hypot(ax, ay);
}

/** What a landed vessel feels at rest: gravity less the spin's outward pull, mu/r² − ω²r. */
export function restingAccelerationMS2(mu: number, radiusM: number, rotationRateRadS: number): number {
  return Math.abs(mu / (radiusM * radiusM) - rotationRateRadS * rotationRateRadS * radiusM);
}

export class Accelerometer {
  private last: Sample | null = null;
  private shown: number | null = null;

  /** The smoothed reading (m/s²), or null with no vessel. */
  get readingMS2(): number | null {
    return this.shown;
  }

  /** Forget the history (a new flight, a load). */
  reset(): void {
    this.last = null;
    this.shown = null;
  }

  /** Call after each fixed step with the new world; `realDtS` is the real time the step stood for. */
  sample(world: WorldState, sim: SimContext, readouts: FlightReadouts | null, realDtS: number): void {
    const vessel = activeVessel(world);
    if (!vessel || !readouts) {
      this.reset();
      return;
    }
    const body = getBody(sim.bodies, vessel.bodyId);
    const { r, v } = vesselKinematics(vessel, world.timeS, sim);
    const relativistic = Math.hypot(v.x, v.y) >= 0.01 * SPEED_OF_LIGHT_MS;
    // Near a compact body the state already holds proper velocity (Milestone T); elsewhere it is velocity.
    const u = body.compact && sim.catalog.tuning.relativity ? v : relativistic ? (({ ux, uy }) => ({ x: ux, y: uy }))(toProper(v.x, v.y)) : v;
    const now: Sample = { vesselId: vessel.id, bodyId: vessel.bodyId, timeS: world.timeS, r, u };
    const before = this.last;
    this.last = now;

    let raw: number;
    const dt = before ? now.timeS - before.timeS : 0;
    if (vessel.motion.kind === 'rails') {
      raw = 0;
    } else if (before && before.vesselId === now.vesselId && before.bodyId === now.bodyId && dt > 0 && dt <= MAX_DIFFERENCE_STEP_S) {
      raw = properAccelerationMS2(body.mu, before, now);
    } else if (dt === 0 && before && before.vesselId === now.vesselId) {
      return; // No time passed (paused): keep the reading.
    } else if (vessel.motion.kind === 'landed') {
      raw = restingAccelerationMS2(body.mu, Math.hypot(r.x, r.y), body.rotationRateRadS);
    } else {
      raw = readouts.massKg > 0 ? readouts.thrustN / readouts.massKg : 0;
    }
    if (!Number.isFinite(raw)) return;
    if (this.shown === null) {
      this.shown = raw;
      return;
    }
    const k = 1 - Math.exp(-Math.max(0, realDtS) / SMOOTHING_S);
    this.shown += (raw - this.shown) * k;
  }
}
