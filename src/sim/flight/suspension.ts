import type { Body } from '../bodies/system';
import { terrainHeightM } from '../bodies/terrain';
import type { Vec2 } from '../math/vec2';
import type { Assembly } from '../vessel/assemble';
import { deployedLegs, type ContactShape, type MassProps } from '../vessel/massProps';

/**
 * Landing legs with shock struts (2026-12-12, the user: "lander legs should squish realistically depending on angle, speed, mass …
 * a little sliding if sideways … landing tilted should squish the inner landing gear more … similar to KSP").
 *
 * Each deployed leg with a `suspension` has one foot: the outer edge of its foot pad, the point its contact rectangle always had
 * lowest. While a foot is pressed into the ground its strut is compressed by that much (up to its stroke): the spring pushes the
 * vessel up along the ground's normal, the damper takes energy out, and friction at the foot holds it or lets it slide. The vessel
 * stays one rigid body: the feet only add forces at their points, so a foot off the centre of mass also turns it, and a tilted
 * vessel loads its lower foot first and hardest. A strut pressed past its stroke bottoms out on a hard stop.
 */
export interface Foot {
  readonly legId: string;
  /** Where the foot is, from the centre of mass: toward the nose, and across (a quarter turn counter-clockwise from the axis). */
  readonly alongM: number;
  readonly acrossM: number;
  readonly strokeM: number;
  readonly springNPerM: number;
  readonly damperNsPerM: number;
  /** The leg's crash tolerance: a foot meeting the ground faster than this breaks the leg off. */
  readonly crashToleranceMS: number;
}

/** The deployed legs with shock struts, as feet relative to the centre of mass. Empty when there are none. */
export function vesselFeet(assembly: Assembly, props: Pick<MassProps, 'comM' | 'comAcrossM'>): Foot[] {
  const feet: Foot[] = [];
  for (const leg of deployedLegs(assembly)) {
    const part = assembly.allParts.find((candidate) => candidate.instanceId === leg.id);
    const suspension = part?.def.leg?.suspension;
    if (!part || !suspension) continue;
    feet.push({
      legId: leg.id,
      alongM: leg.footM - props.comM,
      acrossM: leg.footAcrossM - props.comAcrossM,
      strokeM: suspension.strokeM,
      springNPerM: suspension.springNPerM,
      damperNsPerM: suspension.damperNsPerM,
      crashToleranceMS: part.def.crashToleranceMS,
    });
  }
  return feet;
}

/** The contact shape without the legs that have feet: their feet stand in for them. */
export function shapeWithoutFeet(shape: ContactShape, feet: readonly Foot[]): ContactShape {
  if (feet.length === 0) return shape;
  const ids = new Set(feet.map((foot) => foot.legId));
  return shape.filter((rect) => !ids.has(rect.bottomPartId));
}

/** The hard shape plus a point at each foot, for placing a standing vessel with its lowest point on the ground. */
export function shapeWithFeet(hardShape: ContactShape, feet: readonly Foot[]): ContactShape {
  return [
    ...hardShape,
    ...feet.map((foot) => ({ alongMinM: foot.alongM, alongMaxM: foot.alongM, acrossMinM: foot.acrossM, acrossMaxM: foot.acrossM, bottomPartId: foot.legId })),
  ];
}

/** A foot's place in the world (the body's non-rotating axes). */
export function footPoint(r: Vec2, angleRad: number, foot: Pick<Foot, 'alongM' | 'acrossM'>): Vec2 {
  const ax = Math.cos(angleRad);
  const ay = Math.sin(angleRad);
  return { x: r.x + ax * foot.alongM - ay * foot.acrossM, y: r.y + ay * foot.alongM + ax * foot.acrossM };
}

/** The ground under a point: how far the point is pressed into it (along the ground's normal; negative above it) and that normal. */
export interface GroundAt {
  readonly depthM: number;
  readonly normal: Vec2;
}

/** A small step in angle (rad) for the slope of the terrain, about half a metre on the inner worlds. */
const SLOPE_STEP_M = 0.5;

/**
 * The ground at point `p`: its height from the body's terrain (`rotationRad` is the body's turn at that moment; left out, or on a
 * body with no terrain, the ground is the bare radius), and its normal, tipped by the slope.
 */
export function groundAt(body: Body, p: Vec2, rotationRad?: number): GroundAt {
  const radiusM = Math.hypot(p.x, p.y);
  const upX = p.x / radiusM;
  const upY = p.y / radiusM;
  if (body.terrain === null || rotationRad === undefined) return { depthM: body.radiusM - radiusM, normal: { x: upX, y: upY } };
  const longitudeRad = Math.atan2(p.y, p.x) - rotationRad;
  const groundM = body.radiusM + terrainHeightM(body, longitudeRad);
  const stepRad = SLOPE_STEP_M / body.radiusM;
  // ρ'(θ): how fast the ground's radius grows counter-clockwise.
  const slope = (terrainHeightM(body, longitudeRad + stepRad) - terrainHeightM(body, longitudeRad - stepRad)) / (2 * stepRad);
  // The surface S(θ) = ρ(θ)·up has tangent ρ'·up + ρ·east, so its outward normal is ρ·up − ρ'·east (east = up turned a quarter counter-clockwise).
  const nx = groundM * upX + slope * upY;
  const ny = groundM * upY - slope * upX;
  const length = Math.hypot(nx, ny);
  const cosSlope = groundM / length;
  return { depthM: (groundM - radiusM) * cosSlope, normal: { x: nx / length, y: ny / length } };
}

/**
 * A foot's spring stiffness for a vessel that is `effectiveKg` hard to move at the foot: the leg's own, but a very light vessel
 * gets a softer spring, so its bounce stays well within what a 60 Hz step can follow.
 */
export const footSpringNPerM = (foot: Pick<Foot, 'springNPerM'>, effectiveKg: number, maxNaturalFrequencyRadS: number): number =>
  Math.min(foot.springNPerM, effectiveKg * maxNaturalFrequencyRadS ** 2);

/** How hard a vessel is to move at a foot straight along local vertical (`upAngleRad`): its mass and, through the lever, its inertia. */
export function verticalEffectiveKg(foot: Pick<Foot, 'alongM' | 'acrossM'>, angleRad: number, upAngleRad: number, massKg: number, inertiaKgM2: number): number {
  const d = footPoint({ x: 0, y: 0 }, angleRad, foot);
  const lever = d.x * Math.sin(upAngleRad) - d.y * Math.cos(upAngleRad);
  return 1 / (1 / massKg + (lever * lever) / inertiaKgM2);
}

/** What the feet do in one step. */
export interface FeetStep {
  readonly r: Vec2;
  readonly v: Vec2;
  readonly angularRateRadS: number;
  /** How many feet are on the ground. */
  readonly touching: number;
  /** A leg whose foot met the ground faster than it can take (the first such), and that speed; the caller breaks it off. */
  readonly brokenLegId: string | null;
  readonly brokenSpeedMS: number;
}

export interface FeetInput {
  readonly body: Body;
  /** The body's turn at the end of the step (for its terrain). */
  readonly rotationRad: number;
  readonly r: Vec2;
  readonly v: Vec2;
  readonly angleRad: number;
  readonly angularRateRadS: number;
  readonly massKg: number;
  readonly inertiaKgM2: number;
  readonly dtS: number;
  readonly feet: readonly Foot[];
  readonly frictionCoefficient: number;
  readonly maxNaturalFrequencyRadS: number;
  /** A foot this fast into the ground breaks its leg (false in a game with no crash damage). */
  readonly legsCanBreak: boolean;
}

/**
 * The feet's push on the vessel over one step, given its state at the end of the step's free flight. Each foot in the ground gives
 * one impulse at its point: the spring (k × compression × dt, held to the stroke), the damper (taken implicitly, so it never makes
 * the step unstable), never pulling the vessel down; past the stroke a hard stop takes out the rest of the speed into the ground and
 * lifts the vessel back to the end of the stroke. Friction takes out the foot's sliding speed, up to μ × the push; beyond that
 * the foot slides. The feet are solved together over a few passes, so they share the load.
 */
/** Passes over the feet in one step (enough for two to share a load). */
const FOOT_PASSES = 8;

interface FootContact {
  readonly foot: Foot;
  readonly px: number;
  readonly py: number;
  readonly dx: number;
  readonly dy: number;
  readonly nx: number;
  readonly ny: number;
  readonly depthM: number;
  readonly inverseNormal: number;
  readonly inverseTangent: number;
  readonly springImpulse: number;
  pushImpulse: number;
  frictionImpulse: number;
}

export function stepFeet(input: FeetInput): FeetStep {
  const { body, massKg, inertiaKgM2, dtS } = input;
  const omega = body.rotationRateRadS;
  let rx = input.r.x;
  let ry = input.r.y;
  let vx = input.v.x;
  let vy = input.v.y;
  let w = input.angularRateRadS;
  let touching = 0;
  let brokenLegId: string | null = null;
  let brokenSpeedMS = 0;
  const apply = (dx: number, dy: number, jx: number, jy: number): void => {
    vx += jx / massKg;
    vy += jy / massKg;
    w += (dx * jy - dy * jx) / inertiaKgM2;
  };
  // The foot's velocity against the ground under it (which turns with the body).
  const footVelocity = (contact: Pick<FootContact, 'px' | 'py' | 'dx' | 'dy'>): Vec2 => ({
    x: vx - w * contact.dy + omega * contact.py,
    y: vy + w * contact.dx - omega * contact.px,
  });
  const contacts: FootContact[] = [];
  for (const foot of input.feet) {
    const p = footPoint({ x: rx, y: ry }, input.angleRad, foot);
    const ground = groundAt(body, p, input.rotationRad);
    if (ground.depthM <= 0) continue;
    touching += 1;
    const n = ground.normal;
    const dx = p.x - rx;
    const dy = p.y - ry;
    const partial = { foot, px: p.x, py: p.y, dx, dy, nx: n.x, ny: n.y };
    const along = footVelocity(partial);
    const normalSpeed = along.x * n.x + along.y * n.y;
    if (input.legsCanBreak && -normalSpeed > foot.crashToleranceMS) {
      if (brokenLegId === null) {
        brokenLegId = foot.legId;
        brokenSpeedMS = -normalSpeed;
      }
      continue;
    }
    // How hard the vessel is to move at this point along the normal: its mass and, through the lever, its inertia.
    const leverN = dx * n.y - dy * n.x;
    const inverseNormal = 1 / massKg + (leverN * leverN) / inertiaKgM2;
    const leverT = dx * n.x + dy * n.y;
    const inverseTangent = 1 / massKg + (leverT * leverT) / inertiaKgM2;
    const springNPerM = footSpringNPerM(foot, 1 / inverseNormal, input.maxNaturalFrequencyRadS);
    contacts.push({
      ...partial,
      depthM: ground.depthM,
      inverseNormal,
      inverseTangent,
      springImpulse: springNPerM * Math.min(ground.depthM, foot.strokeM) * dtS,
      pushImpulse: 0,
      frictionImpulse: 0,
    });
  }
  // All feet together: a few passes, each foot correcting its share given what the others now do, so two feet that touch at once
  // share the load instead of the first one taking it all.
  for (let pass = 0; pass < FOOT_PASSES; pass += 1) {
    for (const c of contacts) {
      // The damper is taken implicitly: the push is spring + c × (speed into the ground after the push), never pulling.
      let along = footVelocity(c);
      const normalSpeed = along.x * c.nx + along.y * c.ny;
      const damping = c.foot.damperNsPerM * dtS;
      const wanted = (c.springImpulse - damping * normalSpeed - c.pushImpulse) / (1 + damping * c.inverseNormal);
      const push = Math.max(0, c.pushImpulse + wanted);
      apply(c.dx, c.dy, c.nx * (push - c.pushImpulse), c.ny * (push - c.pushImpulse));
      c.pushImpulse = push;
      // Friction along the ground, up to μ × the push: it holds the foot, or lets it slide.
      const tx = -c.ny;
      const ty = c.nx;
      along = footVelocity(c);
      const slideMS = along.x * tx + along.y * ty;
      const limit = input.frictionCoefficient * c.pushImpulse;
      const friction = Math.max(-limit, Math.min(limit, c.frictionImpulse - slideMS / c.inverseTangent));
      apply(c.dx, c.dy, tx * (friction - c.frictionImpulse), ty * (friction - c.frictionImpulse));
      c.frictionImpulse = friction;
    }
  }
  for (const c of contacts) {
    if (c.depthM <= c.foot.strokeM) continue;
    // Bottomed out: the hard stop takes out the rest of the speed into the ground and lifts the vessel back to the end of the stroke.
    const along = footVelocity(c);
    const stillIn = along.x * c.nx + along.y * c.ny;
    if (stillIn < 0) {
      const stop = -stillIn / c.inverseNormal;
      apply(c.dx, c.dy, c.nx * stop, c.ny * stop);
    }
    // Lift it back out, counting what an earlier foot's lift already did along this foot's normal (two feet must not both lift it).
    const outM = c.depthM - c.foot.strokeM - ((rx - input.r.x) * c.nx + (ry - input.r.y) * c.ny);
    if (outM > 0) {
      rx += c.nx * outM;
      ry += c.ny * outM;
    }
  }
  return { r: { x: rx, y: ry }, v: { x: vx, y: vy }, angularRateRadS: w, touching, brokenLegId, brokenSpeedMS };
}

/** How far each foot's strut is pushed in (m, 0 to its stroke), for a vessel at `r` and `angleRad`. For drawing the legs. */
export function footCompressionsM(body: Body, r: Vec2, angleRad: number, feet: readonly Foot[], rotationRad?: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const foot of feet) {
    const depthM = groundAt(body, footPoint(r, angleRad, foot), rotationRad).depthM;
    out.set(foot.legId, Math.max(0, Math.min(foot.strokeM, depthM)));
  }
  return out;
}

/**
 * How far below "lowest point on the ground" a standing vessel sinks on its struts (m): the drop at which the springs carry its
 * `weightN`, measured straight down local vertical at its place. It sinks no further than the first strut's stroke, or until a
 * hard corner reaches the ground. `depthsAt(drop)` gives each foot's depth into the ground and the hard shape's lowest altitude.
 */
export function restingDropM(
  feet: readonly Foot[],
  /** Each foot's spring (N/m), as `footSpringNPerM` gives it for this vessel. */
  springsNPerM: readonly number[],
  weightN: number,
  depthsAt: (dropM: number) => { readonly footDepthsM: readonly number[]; readonly hardAltitudeM: number },
): number {
  if (feet.length === 0 || weightN <= 0) return 0;
  const maxStroke = Math.max(...feet.map((foot) => foot.strokeM));
  const fits = (dropM: number): boolean => {
    const at = depthsAt(dropM);
    return at.hardAltitudeM >= 0 && at.footDepthsM.every((depth, index) => depth <= feet[index]!.strokeM);
  };
  const forceAt = (dropM: number): number =>
    depthsAt(dropM).footDepthsM.reduce((sum, depth, index) => sum + springsNPerM[index]! * Math.max(0, Math.min(feet[index]!.strokeM, depth)), 0);
  // The furthest it can sink.
  let low = 0;
  let high = maxStroke + 0.5;
  if (!fits(0)) return 0;
  if (fits(high)) low = high;
  else {
    for (let pass = 0; pass < 30; pass += 1) {
      const mid = (low + high) / 2;
      if (fits(mid)) low = mid;
      else high = mid;
    }
  }
  const limitM = low;
  if (forceAt(limitM) <= weightN) return limitM;
  // Where the springs carry the weight.
  low = 0;
  high = limitM;
  for (let pass = 0; pass < 30; pass += 1) {
    const mid = (low + high) / 2;
    if (forceAt(mid) < weightN) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}
