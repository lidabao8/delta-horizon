/**
 * Milestone T: Lantern's beam (`docs/milestone-t.md` 1.6). Two opposite beams along the neutron star's magnetic axis turn with its
 * spin; each is `beamHalfWidthDeg` either side of the axis. A vessel in its sphere is heated on every part (through the same code
 * as Ember's day side) by the peak flux, falling with the square of the distance, for the share of the time a beam is on it.
 *
 * The share is worked out exactly from the two angles at the ends of a step, so a 1/60 s physics step never misses a beam that
 * passes between its ends. In rails warp the vessel's orbit and the spin are both fast against a tick, so the time average is used:
 * the beams' duty times the time average of 1/r² along the arc.
 */
import { getBody, type Body } from '../bodies/system';
import { ambientCatchUp, ambientTimeToFailureS } from '../flight/heat';
import { propagateKepler, type StateVector } from '../orbit/kepler';
import { vesselAssembly } from '../vessel/merged';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { railsStateAt, toPhysics } from './rails';
import type { VesselState, WorldState } from './state';

type Pulsar = NonNullable<NonNullable<Body['compact']>['pulsar']>;

const TWO_PI = 2 * Math.PI;

/** The beam of the vessel's body when it is a pulsar (Lantern), else null. */
export function pulsarOf(body: Body): Pulsar | null {
  return body.compact?.pulsar ?? null;
}

/** The share of each turn a point is inside one of the two beams: 2 × width / 2π, about 5.6% for 5° half-widths. */
export const beamDuty = (pulsar: Pulsar): number => (2 * pulsar.beamHalfWidthDeg * (Math.PI / 180)) / Math.PI;

/** Peak flux (W/m²) at `radiusM` from the pulsar's centre: zero beyond its reach. */
export function beamPeakFluxWm2(pulsar: Pulsar, radiusM: number): number {
  if (!(radiusM > 0) || radiusM > pulsar.reachM) return 0;
  return pulsar.peakFluxWm2 * (pulsar.referenceM / radiusM) ** 2;
}

/** The axis's angle at `timeS` (rad, unwrapped). */
export const beamAxisRad = (body: Body, pulsar: Pulsar, timeS: number): number => pulsar.axisAtEpochRad + body.rotationRateRadS * timeS;

/**
 * Length of the beams' cover on the unwrapped angle x (the axis's angle less the direction to the vessel) from a fixed origin up to
 * x: beams sit at every multiple of π and reach `half` either side. F(x₂) − F(x₁) is the angle in the beam between x₁ and x₂.
 */
function coverTo(x: number, half: number): number {
  const shifted = x + half;
  const turns = Math.floor(shifted / Math.PI);
  const rest = shifted - turns * Math.PI;
  return turns * 2 * half + Math.min(rest, 2 * half);
}

/** Seconds a vessel in direction `directionRad` from the pulsar spends in a beam between home times `fromS` and `toS`. */
export function secondsInBeam(body: Body, pulsar: Pulsar, directionRad: number, fromS: number, toS: number): number {
  const rate = body.rotationRateRadS;
  if (!(toS > fromS) || rate === 0) return 0;
  const half = pulsar.beamHalfWidthDeg * (Math.PI / 180);
  const x1 = beamAxisRad(body, pulsar, fromS) - directionRad;
  const x2 = beamAxisRad(body, pulsar, toS) - directionRad;
  const covered = rate > 0 ? coverTo(x2, half) - coverTo(x1, half) : coverTo(x1, half) - coverTo(x2, half);
  return Math.min(toS - fromS, Math.max(0, covered / Math.abs(rate)));
}

/** The average beam flux (W/m²) on a vessel at `r` (relative to the pulsar) over a physics step from `fromS` to `toS`. */
export function beamFluxOverStepWm2(body: Body, r: { x: number; y: number }, fromS: number, toS: number): number {
  const pulsar = pulsarOf(body);
  if (!pulsar || !(toS > fromS)) return 0;
  const peak = beamPeakFluxWm2(pulsar, Math.hypot(r.x, r.y));
  if (peak === 0) return 0;
  return (peak * secondsInBeam(body, pulsar, Math.atan2(r.y, r.x), fromS, toS)) / (toS - fromS);
}

/** Time average of 1/r² over `dtS` along a conic from `state`: exact for whole turns (1/ab), Simpson's rule over the rest. */
function meanInverseSquare(state: StateVector, mu: number, dtS: number): number {
  const r0 = Math.hypot(state.r.x, state.r.y);
  const inv = (s: StateVector): number => 1 / (s.r.x * s.r.x + s.r.y * s.r.y);
  if (!(dtS > 0)) return 1 / (r0 * r0);
  const v2 = state.v.x * state.v.x + state.v.y * state.v.y;
  const energy = v2 / 2 - mu / r0;
  let wholeS = 0;
  let wholeMean = 0;
  if (energy < 0) {
    const a = -mu / (2 * energy);
    const h = Math.abs(state.r.x * state.v.y - state.r.y * state.v.x);
    const b = h * Math.sqrt(a / mu);
    const period = TWO_PI * Math.sqrt((a * a * a) / mu);
    const turns = Math.floor(dtS / period);
    if (turns > 0 && b > 0) {
      wholeS = turns * period;
      wholeMean = 1 / (a * b);
    }
  }
  const restS = dtS - wholeS;
  let rest = 0;
  if (restS > 0) {
    const n = 32;
    const hS = restS / n;
    let sum = 0;
    for (let i = 0; i <= n; i += 1) {
      const weight = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
      sum += weight * inv(i === 0 ? state : propagateKepler(state, mu, i * hS));
    }
    rest = (sum * hS) / 3;
  }
  return (wholeMean * wholeS + rest) / dtS;
}

/** The time-averaged beam flux (W/m²) on a vessel on rails round a pulsar between `fromS` and `toS`. */
export function railsBeamFluxWm2(vessel: VesselState, body: Body, fromS: number, toS: number, sim: SimContext): number {
  const pulsar = pulsarOf(body);
  if (!pulsar || vessel.motion.kind !== 'rails' || !(toS > fromS)) return 0;
  const start = railsStateAt(vessel, fromS, sim);
  const mean = meanInverseSquare(start, body.mu, toS - fromS);
  // Past the reach the beam has faded: judged at the start (a vessel that far out is not on a tight orbit).
  if (Math.hypot(start.r.x, start.r.y) > pulsar.reachM) return 0;
  return beamDuty(pulsar) * pulsar.peakFluxWm2 * pulsar.referenceM * pulsar.referenceM * mean;
}

/**
 * The rails warp tick's catch-up of the beam on every vessel on rails round a pulsar, from `before` to `after`. A vessel taken over
 * a part's limit is lost (one not flown) or put back in physics, where its next step loses the part (the flown one, as dust does).
 * Every world without a pulsar comes out as it was.
 */
export function catchUpPulsar(before: WorldState, after: WorldState, sim: SimContext): { world: WorldState; events: SimEvent[]; stopFlown: boolean } {
  const heatTuning = sim.catalog.tuning.heat;
  const fromS = before.timeS;
  const toS = after.timeS;
  if (!heatTuning || !(toS > fromS) || after.rules.heatMultiplier <= 0) return { world: after, events: [], stopFlown: false };
  const events: SimEvent[] = [];
  let changed = false;
  let stopFlown = false;
  let activeVesselId = after.activeVesselId;
  const vessels: VesselState[] = [];
  for (const vessel of after.vessels) {
    const body = getBody(sim.bodies, vessel.bodyId);
    const was = before.vessels.find((candidate) => candidate.id === vessel.id);
    if (!pulsarOf(body) || vessel.motion.kind !== 'rails' || !was || was.bodyId !== vessel.bodyId) {
      vessels.push(vessel);
      continue;
    }
    const flux = after.rules.heatMultiplier * railsBeamFluxWm2(vessel, body, fromS, toS, sim);
    if (!(flux > 0)) {
      vessels.push(vessel);
      continue;
    }
    changed = true;
    const assembly = vesselAssembly(vessel, sim.catalog);
    const result = ambientCatchUp(vessel.heat, fromS, toS, flux, assembly, heatTuning);
    const heated: VesselState = result.heat ? { ...vessel, heat: result.heat } : vessel;
    if (result.failedPartId === null) {
      vessels.push(heated);
      continue;
    }
    if (vessel.id === after.activeVesselId) {
      stopFlown = true;
      vessels.push(toPhysics(heated, toS, sim));
      continue;
    }
    events.push({ type: 'destroyed', timeS: toS, vesselId: vessel.id, vesselName: vessel.name, isDebris: vessel.isDebris, bodyId: body.id, longitudeRad: 0, cause: 'heat', descentSpeedMS: 0, horizontalSpeedMS: 0, tiltRad: 0 });
    if (vessel.id === activeVesselId) activeVesselId = null;
  }
  if (!changed) return { world: after, events, stopFlown: false };
  return { world: { ...after, vessels, activeVesselId }, events, stopFlown };
}

/** Seconds until the beam takes a part of a vessel on rails round a pulsar over its limit (Infinity elsewhere), for rails warp to stop before. */
export function pulsarHeatFailureInS(vessel: VesselState, nowS: number, sim: SimContext, heatMultiplier: number): number {
  const heatTuning = sim.catalog.tuning.heat;
  if (!heatTuning || heatMultiplier <= 0 || vessel.motion.kind !== 'rails') return Infinity;
  const body = getBody(sim.bodies, vessel.bodyId);
  const pulsar = pulsarOf(body);
  if (!pulsar) return Infinity;
  // The average over one turn of the orbit (or a day on an open path), as the catch-up will see it.
  const start = railsStateAt(vessel, nowS, sim);
  const v2 = start.v.x * start.v.x + start.v.y * start.v.y;
  const energy = v2 / 2 - body.mu / Math.hypot(start.r.x, start.r.y);
  const spanS = energy < 0 ? TWO_PI * Math.sqrt((-body.mu / (2 * energy)) ** 3 / body.mu) : 86_400;
  const flux = heatMultiplier * railsBeamFluxWm2(vessel, body, nowS, nowS + spanS, sim);
  return flux > 0 ? ambientTimeToFailureS(vessel.heat, nowS, flux, vesselAssembly(vessel, sim.catalog), heatTuning) : Infinity;
}

/**
 * 2026-12-19 (interstellar plan check): seconds until the beam takes a part of a vessel in physics round a pulsar over its limit
 * (Infinity elsewhere, landed, or in rails), for physics warp and burn warp to stop before, as rails warp does. The beam turns once a
 * second, so its average at the vessel's distance now (the same steady flux the physics step cools against) stands for the pulses.
 */
export function physicsPulsarFailureInS(vessel: VesselState, nowS: number, sim: SimContext, heatMultiplier: number): number {
  const heatTuning = sim.catalog.tuning.heat;
  if (!heatTuning || heatMultiplier <= 0 || vessel.motion.kind !== 'physics') return Infinity;
  const body = getBody(sim.bodies, vessel.bodyId);
  const pulsar = pulsarOf(body);
  if (!pulsar) return Infinity;
  const flux = heatMultiplier * beamDuty(pulsar) * beamPeakFluxWm2(pulsar, Math.hypot(vessel.motion.r.x, vessel.motion.r.y));
  return flux > 0 ? ambientTimeToFailureS(vessel.heat, nowS, flux, vesselAssembly(vessel, sim.catalog), heatTuning) : Infinity;
}
