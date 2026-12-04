import { bodyStateAt, getBody, type Body, type BodySystem } from '../bodies/system';
import type { StateVector } from './kepler';
import { planetWindow } from './interplanetary';
import { transferWindow, type TransferRefusal } from './transfer';

/**
 * The transfer planner (Milestone 12p): the next window to a target body, from the vessel's orbit. Read-only: it changes nothing in
 * the world; "Place node" puts its answer through the ordinary node command.
 *
 * Routes:
 * - **moon:** the target orbits the body the vessel orbits (Lumen or Pip from Cradle orbit, or a planet from an orbit around the
 *   star). This is Milestone 4's Lumen helper (`transferWindow`), for any such target.
 * - **planet:** the target orbits the same star as the planet the vessel orbits (`interplanetary.ts`). A moon of such a planet is
 *   planned to its planet first (Flint goes by Rust): `plannedId` says which body the plan reaches.
 */
export type TransferPlan =
  | {
      readonly kind: 'window';
      readonly route: 'moon' | 'planet';
      /** The body the transfer reaches: the target, or the planet of a target moon. */
      readonly plannedId: string;
      /** When the burn should be centered (world time) and its prograde Δv. */
      readonly burnAtS: number;
      readonly progradeMS: number;
      /** When the vessel gets there (world time). */
      readonly arriveAtS: number;
      /** A rough Δv to stop into a low circular orbit at arrival (the arrival speed is not refined). */
      readonly captureMS: number;
    }
  | { readonly kind: 'refused'; readonly reason: TransferPlanRefusal };

export type TransferPlanRefusal = TransferRefusal | 'sameBody' | 'unsupported';

/** The orbit the capture estimate stops into: above the air (if any) by a tenth of the body's radius. */
export const captureRadiusM = (body: Body): number => body.radiusM + (body.atmosphere?.topAltitudeM ?? 0) + 0.1 * body.radiusM;

/** The prograde burn at closest approach that turns an arrival at `vInfMS` into a circular orbit of `radiusM` (vis-viva). */
export const captureBurnMS = (mu: number, radiusM: number, vInfMS: number): number =>
  Math.sqrt(vInfMS ** 2 + (2 * mu) / radiusM) - Math.sqrt(mu / radiusM);

export interface PlanOptions {
  readonly maxEccentricity: number;
}

/** The plan to `targetId` from a vessel at `state` around `bodyId` at `timeS`. */
export function planTransfer(state: StateVector, bodyId: string, targetId: string, timeS: number, bodies: BodySystem, options: PlanOptions): TransferPlan {
  if (targetId === bodyId) return { kind: 'refused', reason: 'sameBody' };
  const target = getBody(bodies, targetId);
  if (target.parentId === bodyId) return moonPlan(state, bodyId, target, timeS, bodies, options);
  const planet = getBody(bodies, bodyId);
  if (planet.parentId === null) return { kind: 'refused', reason: 'unsupported' };
  // A planet of the same star, or a moon of one (planned to its planet first).
  const planned = target.parentId === planet.parentId ? target : target.parentId !== null ? getBody(bodies, target.parentId) : null;
  if (!planned || planned.parentId !== planet.parentId || planned.id === planet.id) return { kind: 'refused', reason: 'unsupported' };
  const window = planetWindow(state, planet, planned, timeS, bodies, options.maxEccentricity);
  if (window.kind === 'refused') return window;
  return {
    kind: 'window',
    route: 'planet',
    plannedId: planned.id,
    burnAtS: window.burnAtS,
    progradeMS: window.progradeMS,
    arriveAtS: window.arriveAtS,
    captureMS: captureBurnMS(planned.mu, captureRadiusM(planned), window.arrivalVInfMS),
  };
}

function moonPlan(state: StateVector, bodyId: string, target: Body, timeS: number, bodies: BodySystem, options: PlanOptions): TransferPlan {
  const window = transferWindow(state, bodyId, target.id, timeS, bodies, options.maxEccentricity);
  if (window.kind === 'refused') return window;
  const parent = getBody(bodies, bodyId);
  const arriveAtS = window.burnAtS + window.transferS;
  // The transfer's far point is at the target's distance then; the target passes at its own speed, nearly along the same line.
  const there = bodyStateAt(target, arriveAtS);
  const farM = Math.hypot(there.r.x, there.r.y);
  // The transfer's semi-major axis, from its half-period: transferS = π √(a³ / μ).
  const axisM = Math.cbrt(parent.mu * (window.transferS / Math.PI) ** 2);
  const transferSpeedMS = Math.sqrt(Math.max(0, parent.mu * (2 / farM - 1 / axisM)));
  const vInfMS = Math.abs(Math.hypot(there.v.x, there.v.y) - transferSpeedMS);
  return {
    kind: 'window',
    route: 'moon',
    plannedId: target.id,
    burnAtS: window.burnAtS,
    progradeMS: window.progradeMS,
    arriveAtS,
    captureMS: captureBurnMS(target.mu, captureRadiusM(target), vInfMS),
  };
}
