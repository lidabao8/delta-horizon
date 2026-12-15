import { laserPushN, magSailDragN, ramjetThrustN } from '../math/interstellar';

/**
 * Milestone I: the push of the interstellar medium and of laser light on a vessel (`docs/milestone-i.md`, section 1.2). All of it
 * is the push felt on board; the relativistic step splits it along and across the motion. Computed from the vessel's speed in
 * each RK4 stage.
 */

/** One laser beam on a light sail: the array's position in the vessel's parent-body frame, its power and its range. */
export interface LaserBeam {
  readonly xM: number;
  readonly yM: number;
  readonly powerW: number;
  readonly rangeM: number;
}

/** What the medium and the light do to one vessel this step. Absent from `FlightParams` when none of it applies. */
export interface FlightField {
  /** Gas density (kg/m³); 0 inside a star's system. */
  readonly densityKgM3: number;
  /** Scoop area of the switched-on ramjets (m²). */
  readonly ramjetAreaM2: number;
  readonly ramjetMinSpeedMS: number;
  readonly fusionShare: number;
  readonly pushShare: number;
  /** Field area of the switched-on magnetic sails (m²). */
  readonly magSailAreaM2: number;
  readonly maxBrakeMS2: number;
  /** Laser beams on the vessel's light sails (empty without a sail or a switched-on array). */
  readonly beams: readonly LaserBeam[];
}

/** The acceleration (m/s²) the field gives a vessel of `massKg` at this position, velocity and nose angle. */
export function fieldAcceleration(rx: number, ry: number, vx: number, vy: number, angleRad: number, massKg: number, field: FlightField): { x: number; y: number } {
  let ax = 0;
  let ay = 0;
  const speedMS = Math.hypot(vx, vy);
  if (speedMS > 0 && field.densityKgM3 > 0) {
    if (field.ramjetAreaM2 > 0 && speedMS >= field.ramjetMinSpeedMS) {
      // The ramjet pushes along its nose, and only when the scoop faces the gas: scaled by how squarely it does.
      const cos = Math.cos(angleRad);
      const sin = Math.sin(angleRad);
      const facing = (vx * cos + vy * sin) / speedMS;
      if (facing > 0) {
        const thrustN = ramjetThrustN(speedMS, field.ramjetAreaM2, field.densityKgM3, field.fusionShare, field.pushShare) * facing;
        ax += (thrustN * cos) / massKg;
        ay += (thrustN * sin) / massKg;
      }
    }
    if (field.magSailAreaM2 > 0) {
      const dragN = magSailDragN(speedMS, field.magSailAreaM2, field.densityKgM3, massKg, field.maxBrakeMS2);
      ax -= (dragN * vx) / (speedMS * massKg);
      ay -= (dragN * vy) / (speedMS * massKg);
    }
  }
  for (const beam of field.beams) {
    const dx = rx - beam.xM;
    const dy = ry - beam.yM;
    const distanceM = Math.hypot(dx, dy);
    if (distanceM <= 0) continue;
    const recedingMS = (vx * dx + vy * dy) / distanceM;
    const pushN = laserPushN(beam.powerW, distanceM, beam.rangeM, recedingMS);
    ax += (pushN * dx) / (distanceM * massKg);
    ay += (pushN * dy) / (distanceM * massKg);
  }
  return { x: ax, y: ay };
}
