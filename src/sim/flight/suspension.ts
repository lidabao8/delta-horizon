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
  /**
   * A rigid point of the hull (2026-12-12, the user: "make it like ksp where even non landing leg parts can land"): a corner of a
   * part's contact rectangle, `legId` naming that part. It has no spring: the ground stops it dead (no bounce) and holds it by
   * friction. `strokeM` is how far it may sink before it is lifted straight out.
   */
  readonly hull?: true;
}

/**
 * A hull point may sink this far (m) into the ground before the vessel is lifted straight back out (by position only, so no bounce
 * comes of it). A little give, so a vessel resting on the ground is not moved every step.
 */
export const HULL_MAX_SINK_M = 0.004;

/** How far to each side of the center of mass the points on the ground must reach for the vessel to count as held up (2026-12-12). */
const SUPPORT_MARGIN_M = 0.001;

/**
 * The hull's rigid points (2026-12-12): each corner of the contact shape, once (corners shared by two parts count once, for the
 * part listed first). `crashToleranceMS` gives each part's crash tolerance: a point meeting the ground faster breaks that part.
 */
export function hullPoints(shape: ContactShape, crashToleranceMS: (partId: string) => number): Foot[] {
  const points: Foot[] = [];
  const seen = new Set<string>();
  for (const rect of shape) {
    for (const alongM of [rect.alongMinM, rect.alongMaxM]) {
      for (const acrossM of [rect.acrossMinM, rect.acrossMaxM]) {
        const key = `${alongM}|${acrossM}`;
        if (seen.has(key)) continue;
        seen.add(key);
        points.push({
          legId: rect.bottomPartId,
          alongM,
          acrossM,
          strokeM: HULL_MAX_SINK_M,
          springNPerM: 0,
          damperNsPerM: 0,
          crashToleranceMS: crashToleranceMS(rect.bottomPartId),
          hull: true,
        });
      }
    }
  }
  return points;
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
  // 2026-12-13: a gas giant's ground is its floor, far below the cloud tops (as `surfaceRadiusM`).
  if (body.gasGiant) return { depthM: body.radiusM - body.gasGiant.floorDepthM - radiusM, normal: { x: upX, y: upY } };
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
  /** The vessel's angle after the step (a hull point's lift may turn it a hair, 2026-12-12). */
  readonly angleRad: number;
  readonly angularRateRadS: number;
  /** How many feet are on the ground. */
  readonly touching: number;
  /**
   * A leg whose foot met the ground faster than it can take (the first such), and that speed; the caller breaks it off. A hull
   * point too (2026-12-12): then `brokenIsHull` is true and the id names the part that hit.
   */
  readonly brokenLegId: string | null;
  readonly brokenSpeedMS: number;
  readonly brokenIsHull: boolean;
  /**
   * Whether the points pushing on it from the ground hold the vessel up from both sides of its center of mass, seen across the pull of gravity
   * (2026-12-12). Only then can it be at rest: on one corner, or on points all to one side, it is still rocking or tipping.
   */
  readonly supported: boolean;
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
  /**
   * Where the vessel was at the start of the step (2026-12-12): a point that was off the ground then is a fresh hit, judged by its
   * whole speed against the ground (sliding in counts, as in KSP); one already on the ground only by its speed into it. Left out:
   * only the speed into the ground counts.
   */
  readonly start?: { readonly r: Vec2; readonly angleRad: number; readonly rotationRad: number };
}

/**
 * The feet's push on the vessel over one step, given its state at the end of the step's free flight. Each foot in the ground gives
 * one impulse at its point: the spring (k × compression × dt, held to the stroke), the damper (taken implicitly, so it never makes
 * the step unstable), never pulling the vessel down; past the stroke a hard stop takes out the rest of the speed into the ground and
 * lifts the vessel back to the end of the stroke. Friction takes out the foot's sliding speed, up to μ × the push; beyond that
 * the foot slides. The feet are solved together over a few passes, so they share the load.
 */
/**
 * Passes over the feet in one step: enough for two to share a load, and (2026-12-13, raised from 8) for a vessel resting on two corners
 * to come out with no leftover turning (8 left it a millimetre a second's rocking, undone by the ground each step but never ended).
 */
const FOOT_PASSES = 32;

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
  let angleRad = input.angleRad;
  let touching = 0;
  let brokenLegId: string | null = null;
  let brokenSpeedMS = 0;
  let brokenIsHull = false;
  // Where the points on the ground sit across the pull of gravity, from the center of mass (for `supported`).
  const radiusM = Math.hypot(rx, ry);
  const acrossX = -ry / radiusM;
  const acrossY = rx / radiusM;
  let leftmostM = Infinity;
  let rightmostM = -Infinity;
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
    if (ground.depthM <= 0 && !foot.hull) continue;
    const n = ground.normal;
    const dx = p.x - rx;
    const dy = p.y - ry;
    const partial = { foot, px: p.x, py: p.y, dx, dy, nx: n.x, ny: n.y };
    const along = footVelocity(partial);
    const normalSpeed = along.x * n.x + along.y * n.y;
    // A hull point still just above the ground but reaching it within the next step is held too ("speculative" contact: it may
    // come no faster than to arrive exactly on the ground), so two corners hitting a hair apart share the stop instead of the first
    // one spinning the vessel. Its hit is judged now, since it will not be met at speed later.
    if (ground.depthM <= 0 && (normalSpeed >= 0 || ground.depthM - normalSpeed * dtS <= 0)) continue;
    if (ground.depthM > 0) touching += 1;
    const fresh = input.start !== undefined && groundAt(body, footPoint(input.start.r, input.start.angleRad, foot), input.start.rotationRad).depthM <= 0;
    const hitMS = normalSpeed >= 0 ? 0 : fresh ? Math.hypot(along.x, along.y) : -normalSpeed;
    if (input.legsCanBreak && hitMS > foot.crashToleranceMS) {
      if (brokenLegId === null) {
        brokenLegId = foot.legId;
        brokenSpeedMS = hitMS;
        brokenIsHull = foot.hull === true;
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
      let along = footVelocity(c);
      const normalSpeed = along.x * c.nx + along.y * c.ny;
      let push: number;
      if (c.foot.hull) {
        // A hull point: the push stops its speed into the ground (no bounce; sinking in is undone by position below). One just above
        // the ground may come on only as fast as arrives exactly on it next step.
        const outMS = c.depthM > 0 ? 0 : c.depthM / dtS;
        push = Math.max(0, c.pushImpulse + (outMS - normalSpeed) / c.inverseNormal);
      } else {
        // The damper is taken implicitly: the push is spring + c × (speed into the ground after the push), never pulling.
        const damping = c.foot.damperNsPerM * dtS;
        const wanted = (c.springImpulse - damping * normalSpeed - c.pushImpulse) / (1 + damping * c.inverseNormal);
        push = Math.max(0, c.pushImpulse + wanted);
      }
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
  // The points that bear weight after the passes (one resting exactly on the ground, held there, counts too).
  for (const c of contacts) {
    if (c.pushImpulse <= 0) continue;
    const acrossM = c.dx * acrossX + c.dy * acrossY;
    leftmostM = Math.min(leftmostM, acrossM);
    rightmostM = Math.max(rightmostM, acrossM);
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
    // Lift it back out, counting what an earlier lift already did at this point along its normal (two must not both lift it).
    const turnedRad = angleRad - input.angleRad;
    const movedM = (rx - input.r.x - turnedRad * c.dy) * c.nx + (ry - input.r.y + turnedRad * c.dx) * c.ny;
    const outM = c.depthM - c.foot.strokeM - movedM;
    if (outM > 0) {
      if (c.foot.hull) {
        // A hull point is lifted the way a push there would move the vessel, partly turning it (2026-12-12): lifted straight up, a
        // vessel lying on two corners raised the other one off the ground, which then fell back each other step, a jitter that kept
        // it from ever counting as at rest.
        const lift = outM / c.inverseNormal;
        rx += (c.nx * lift) / massKg;
        ry += (c.ny * lift) / massKg;
        angleRad += ((c.dx * c.ny - c.dy * c.nx) * lift) / inertiaKgM2;
      } else {
        rx += c.nx * outM;
        ry += c.ny * outM;
      }
    }
  }
  // A foot held by friction stays where it is on the ground (2026-12-13): the caller moved the vessel with its velocity before the
  // ground acted on it, so a vessel held still by friction on a slope still crept down it by about gravity × step² each step (a steady
  // slide of a millimetre or more a second, which showed once landed was only a label). Where friction held (short of its limit), the point it
  // held by does not move along the ground over the step: the vessel is moved back by however far it went.
  const start = input.start;
  if (start) {
    const turnRad = input.rotationRad - start.rotationRad;
    const cosTurn = Math.cos(turnRad);
    const sinTurn = Math.sin(turnRad);
    for (const c of contacts) {
      if (c.pushImpulse <= 0 || Math.abs(c.frictionImpulse) >= input.frictionCoefficient * c.pushImpulse * (1 - 1e-9)) continue;
      // Where the point was on the ground at the start of the step (carried round with the ground), and where it is now.
      const was = footPoint(start.r, start.angleRad, c.foot);
      const now = footPoint({ x: rx, y: ry }, angleRad, c.foot);
      const slidM = (now.x - (was.x * cosTurn - was.y * sinTurn)) * -c.ny + (now.y - (was.x * sinTurn + was.y * cosTurn)) * c.nx;
      rx += c.ny * slidM;
      ry -= c.nx * slidM;
    }
  }

  return { r: { x: rx, y: ry }, v: { x: vx, y: vy }, angleRad, angularRateRadS: w, touching, brokenLegId, brokenSpeedMS, brokenIsHull, supported: leftmostM < -SUPPORT_MARGIN_M && rightmostM > SUPPORT_MARGIN_M };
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
