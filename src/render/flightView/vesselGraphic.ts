import type { Graphics } from 'pixi.js';
import { isSideways, partUp, type Assembly, type StackPart } from '../../sim/vessel/assemble';
import { PALETTE } from '../palette';
import { portFacing } from '../../sim/vessel/ports';
import { drawAdapter, drawCapsule, drawFairing, drawNoseCone, drawProbeCore } from '../parts/command';
import { drawLongAntenna, drawDish, drawRelayDish, drawSmallRelay, drawWhip } from '../parts/comms';
import { drawRcsBlock, drawReactionWheel } from '../parts/control';
import { drawEngine, engineKind, nozzleExitWidthM, swings } from '../parts/engines';
import { drawAntimatterReactor, drawPowerPlant, drawRing, drawTrap } from '../parts/antimatter';
import { drawDustShield, drawLaserArray, drawLightSail, drawMagSail, drawRamjet, drawWhipple } from '../parts/interstellar';
import { drawAtmoScoop, drawCryoCooler, drawCryoTank, drawInflatableTank, drawMagneticScoop, drawSphereTank, type JoinedFaces } from '../parts/fusion';
import { neighborFace } from '../../sim/vessel/inflatableRules';
import { smoothPen, withTier, type Tier } from '../parts/kit';
import { drawBatteryCell, drawBatteryPack, drawFoldingWing, drawReactor, drawRtg, drawSolarCells, drawWingHousing } from '../parts/power';
import { drawChutePack, drawDroguePack, drawHeatShield, drawInflatableShield, drawLegShape } from '../parts/recovery';
import { drawBarometer, drawDeepFieldCamera, drawMagnetometer, drawMediumSampler, drawSeismometer, drawThermometer } from '../parts/science';
import { drawBeamSpan, drawDecouplerCage, drawRadialDecoupler, drawRadialMount, drawShroud, drawSidePort, drawStackPort, drawStrut, drawStrutSpan, drawTank, drawTaperedDecoupler } from '../parts/structure';
import { shroudsOf } from './shrouds';
import { leanGraphics, leanOf } from './lean';
import { LEG_HOUSING_M, LEG_PAD_M, legPose, type LegPose } from './legs';
import { inflationSize, isInflatedTank } from './inflation';

/**
 * Draws a vessel from its parts. Coordinates are metres with the origin at
 * the centre of the core column's base, x across and y up the axis, so the
 * drawing only needs to change when the parts do (or the legs move). The
 * sim's "left" (positive across, counter-clockwise from the axis) is −x here:
 * with the nose up, it is on the left of the screen. Landing legs are drawn
 * `legsOut` of the way out (0 folded, as the builder shows them; 1 fully out).
 */
export function drawVessel(
  g: Graphics,
  assembly: Assembly,
  legsOut = 0,
  animatedBells = false,
  panels: Readonly<Record<string, number>> = {},
  tier: Tier = 2,
  inflations: Readonly<Record<string, number>> = {},
  radiatorTempK = 0,
  /** How far each leg's shock strut is pushed in (m), by part id (2026-12-12): its foot is drawn that much closer. Absent: none. */
  legCompression: Readonly<Record<string, number>> = {},
): void {
  withTier(tier, () => drawVesselNow(g, assembly, legsOut, animatedBells, panels, inflations, radiatorTempK, legCompression));
}

/**
 * The detail tier for a vessel `heightM` tall drawn at `pxPerM`: the screen scale's tier (`tierFor`), so a rocket seen far off keeps
 * only its silhouettes and main colours. Kept here so the flight view and the builder agree.
 */
export { tierFor } from '../parts/kit';

function drawVesselNow(
  graphics: Graphics,
  assembly: Assembly,
  legsOut: number,
  animatedBells: boolean,
  panels: Readonly<Record<string, number>>,
  inflations: Readonly<Record<string, number>>,
  radiatorTempK: number,
  legCompression: Readonly<Record<string, number>>,
): void {
  graphics.clear();
  // Every part is drawn through a pen that keeps small circles round (Milestone PA).
  const g = smoothPen(graphics);
  // A part turned end for end (a docked partner's, Milestone 7b) is drawn upside down about its own centre:
  // its sides are already right where it sits, only its top and bottom swap.
  const pen = (part: StackPart): Graphics => (part.reversed ? (upsideDown(g, part.centreM) as unknown as Graphics) : g);
  // A part lying on its side (Milestone SFS) is drawn upright about its own centre, then every point is turned a quarter about it.
  const drawTurned = (part: StackPart, fold = 0): void => {
    const upright: StackPart = { ...part, turns: undefined, bottomM: part.centreM - part.heightM / 2 };
    drawPart(quarterTurned(g, drawnX(part), part.centreM, part.turns === 1 ? 1 : 3) as unknown as Graphics, upright, assembly, false, fold, inflations[part.instanceId], radiatorTempK);
  };
  // Engines under an opaque shroud keep their nozzle in the hull drawing (a shroud hides the swing).
  const shrouds = shroudsOf(assembly, animatedBells);
  const covered = new Set(animatedBells ? shrouds.flatMap((shroud) => shroud.engineIds) : []);
  // 2026-12-19 (the user: the decoupler's "bottom cylindrical part sticks out since it goes straight up"): where an engine is
  // tucked down into a decoupler, the shroud starts at the engine's bottom, inside the decoupler, and goes up on its own slope.
  // The decoupler is drawn only up to that foot, so above it there is only the shroud's diagonal.
  const shroudFoot = new Map(shrouds.map((shroud) => [shroud.decouplerId, shroud.bottomY]));
  const trimmed = (part: StackPart): StackPart | null => {
    const foot = part.def.decoupler ? shroudFoot.get(part.instanceId) : undefined;
    if (foot === undefined || foot >= part.bottomM + part.heightM - 1e-9) return part;
    const heightM = foot - part.bottomM;
    if (heightM <= 1e-6) return null;
    const fraction = part.topFraction ?? 1;
    const topFraction = 1 + (fraction - 1) * (heightM / part.heightM);
    return { ...part, heightM, ...(topFraction < 1 - 1e-9 ? { topFraction } : { topFraction: undefined }) };
  };
  // Side parts behind, then each column bottom first, so each part overlaps the one below it cleanly.
  // A part hung on a slanted wall leans against it (2026-12-01).
  const placedPen = (part: StackPart): Graphics => {
    const lean = leanOf(assembly, part);
    return lean ? (smoothPen(leanGraphics(graphics, lean)) as unknown as Graphics) : pen(part);
  };
  // 2026-12-19 (the user: panels and other structural and aesthetic parts "layered and overlap behind other parts so you can
  // aesthetically bridge any gaps in diameter"): beams and panels go first, behind every other part, so only what shows past the
  // parts in front is seen. Among themselves they stack in the order they were placed.
  const overlays = assembly.overlays ?? [];
  for (const part of overlays) if (drawnBehind(part)) drawOverlay(g, part);
  for (const part of assembly.sideParts) {
    if (part.def.leg) drawLeg(pen(part), legPose(assembly, part, legsOut, part.reversed === true, legCompression[part.instanceId] ?? 0));
    // A side part turned a quarter (2026-12-04), like a Radial Mount on top of a lying tank.
    else if (isSideways(part)) drawTurned(part, panels[part.instanceId] ?? 0);
    else drawPart(placedPen(part), part, assembly, animatedBells && swings(part.def) && !part.reversed && !leanOf(assembly, part), panels[part.instanceId] ?? 0, inflations[part.instanceId], radiatorTempK);
  }
  for (const column of [...assembly.columns].reverse()) {
    for (let index = column.length - 1; index >= 0; index -= 1) {
      const whole = column[index]!;
      if (isSideways(whole)) {
        drawTurned(whole);
        continue;
      }
      const part = trimmed(whole);
      if (part === null) continue;
      drawPart(
        placedPen(part),
        part,
        assembly,
        animatedBells && swings(part.def) && !covered.has(part.instanceId) && !leanOf(assembly, part),
        0,
        inflations[part.instanceId],
      );
    }
  }
  // The shroud: glass over the engine in the builder, opaque once launched.
  for (const shroud of shrouds) drawShroud(g, shroud.cx, shroud.bottomY, shroud.heightM, shroud.diameterM, shroud.topDiameterM, animatedBells);
  // Other surface-mounted parts sit in front of their host.
  for (const part of overlays) if (!drawnBehind(part)) drawOverlay(g, part);
}

/**
 * Whether a surface-mounted part is drawn behind the rest of the vessel (2026-12-19): beams and panels are, unless set to draw in front
 * (2026-12-20: a per-part choice in the builder's part menu; the Pipe starts in front); instruments, cells, struts are not.
 */
export const drawnBehind = (part: StackPart): boolean => Boolean(part.def.beam) && !part.inFront;

/** A surface-mounted part (an instrument, a cell, an antenna, a fairing): drawn on its own, so it looks the same loose, in the parts list, placed and in flight. */
export function drawOverlay(g: Graphics, part: StackPart): void {
  const cx = drawnX(part);
  const w = part.diameterM;
  const h = part.heightM;
  const bottom = part.centreM - h / 2;
  const def = part.def;
  if (def.beam) drawBeamSpan(g, cx, part.centreM, part.strutSpan ?? { x: 0, y: h }, w, def.beam.look);
  else if (def.strut) {
    // A strut placed end to end (2026-11-30) is drawn along its span; an older one stands upright.
    if (part.strutSpan) drawStrutSpan(g, cx, part.centreM, part.strutSpan, w);
    else drawStrut(g, cx, bottom, h, w);
  } else if (def.fairing) drawFairing(g, cx, bottom, h, w);
  else if (def.id === 'thermometer') drawThermometer(g, cx, bottom, w, h);
  else if (def.id === 'barometer') drawBarometer(g, cx, bottom, w, h);
  else if (def.id === 'magnetometer') drawMagnetometer(g, cx, bottom, w, h);
  else if (def.id === 'seismometer') drawSeismometer(g, cx, bottom, w, h);
  else if (def.id === 'medium-sampler') drawMediumSampler(g, cx, bottom, w, h);
  else if (def.id === 'deep-field-camera') drawDeepFieldCamera(g, cx, bottom, w, h);
  else if (def.solar) drawSolarCells(g, cx, bottom, w, h);
  else if (def.battery) drawBatteryCell(g, cx, bottom, w, h);
  else if (def.fuelCell) {
    // Retired: a copper drum with a dark band and a vent on top.
    g.rect(cx - w * 0.32, bottom, w * 0.64, h * 0.82).fill(PALETTE.copper);
    g.rect(cx - w * 0.32, bottom + h * 0.4, w * 0.64, h * 0.14).fill(PALETTE.metalBlack);
    g.rect(cx - w * 0.1, bottom + h * 0.82, w * 0.2, h * 0.18).fill(PALETTE.metalMid);
  } else if (def.antenna) {
    if (def.id === 'long-antenna') drawLongAntenna(g, cx, bottom, w, h);
    else drawWhip(g, cx, bottom, w, h);
  } else if (def.light) {
    // Retired: a small grey housing with a warm lens.
    g.rect(cx - w * 0.3, bottom, w * 0.6, h * 0.45).fill(PALETTE.metalMid);
    g.circle(cx, bottom + h * 0.62, Math.min(w, h * 1.6) * 0.3).fill(PALETTE.lampLens);
  } else g.circle(cx, part.centreM, Math.min(w, h) * 0.35).fill(PALETTE.accentAmber);
}

/** Whether an engine sits straight above a stack decoupler, which shrouds it. */
export function isShrouded(column: readonly StackPart[], index: number): boolean {
  const part = column[index]!;
  const below = column[index + 1];
  // A spent decoupler (nothing left below it) never shrouds, whichever piece of the split keeps it.
  return !!(part.def.engine && below?.def.decoupler && column[index + 2] !== undefined && !isSideways(part) && !isSideways(below) && !part.reversed && !below.reversed);
}

/**
 * The gimbal engines whose nozzles are drawn apart from the hull so they can swing: upright, not shrouded (a shroud
 * hides the swing). In the flight view `drawVessel(..., true)` leaves their bells out and the view draws them each frame.
 */
export function swingingEngines(assembly: Assembly): StackPart[] {
  const covered = new Set(shroudsOf(assembly, true).flatMap((shroud) => shroud.engineIds));
  return assembly.allParts.filter((part) => swings(part.def) && !isSideways(part) && !part.reversed && !covered.has(part.instanceId) && !leanOf(assembly, part));
}

/** The drawing calls `drawPart` and `drawLeg` make, with every y mirrored about `centreY`. */
function upsideDown(g: Graphics, centreY: number) {
  const y = (value: number) => 2 * centreY - value;
  const pen = {
    rect: (x: number, top: number, w: number, h: number) => (g.rect(x, y(top) - h, w, h), pen),
    ellipse: (x: number, cy: number, rx: number, ry: number) => (g.ellipse(x, y(cy), rx, ry), pen),
    roundRect: (x: number, top: number, w: number, h: number, radius: number) => (g.roundRect(x, y(top) - h, w, h, radius), pen),
    circle: (x: number, cy: number, r: number) => (g.circle(x, y(cy), r), pen),
    poly: (points: number[]) => (g.poly(points.map((value, index) => (index % 2 === 0 ? value : y(value)))), pen),
    moveTo: (x: number, cy: number) => (g.moveTo(x, y(cy)), pen),
    lineTo: (x: number, cy: number) => (g.lineTo(x, y(cy)), pen),
    fill: (style: Parameters<Graphics['fill']>[0]) => (g.fill(style), pen),
    stroke: (style: Parameters<Graphics['stroke']>[0]) => (g.stroke(style), pen),
  };
  return pen;
}

/**
 * The drawing calls `drawPart` makes, with every point turned a quarter about
 * (`cx`, `cy`): counter-clockwise for 1 (the part's top toward the screen's
 * left), clockwise for 3. Rectangles become polygons.
 */
function quarterTurned(g: Graphics, cx: number, cy: number, turns: 1 | 3) {
  const sign = turns === 1 ? 1 : -1;
  const point = (x: number, y: number): [number, number] => [cx - sign * (y - cy), cy + sign * (x - cx)];
  const flat = (points: number[]): number[] => {
    const out: number[] = [];
    for (let i = 0; i < points.length; i += 2) out.push(...point(points[i]!, points[i + 1]!));
    return out;
  };
  const pen = {
    rect: (x: number, y: number, w: number, h: number) => (g.poly(flat([x, y, x + w, y, x + w, y + h, x, y + h])), pen),
    roundRect: (x: number, y: number, w: number, h: number, _radius: number) => (g.poly(flat([x, y, x + w, y, x + w, y + h, x, y + h])), pen),
    circle: (x: number, y: number, r: number) => (g.circle(...point(x, y), r), pen),
    ellipse: (x: number, y: number, rx: number, ry: number) => (g.ellipse(...point(x, y), ry, rx), pen),
    poly: (points: number[]) => (g.poly(flat(points)), pen),
    moveTo: (x: number, y: number) => (g.moveTo(...point(x, y)), pen),
    lineTo: (x: number, y: number) => (g.lineTo(...point(x, y)), pen),
    fill: (style: Parameters<Graphics['fill']>[0]) => (g.fill(style), pen),
    stroke: (style: Parameters<Graphics['stroke']>[0]) => (g.stroke(style), pen),
  };
  return pen;
}

/** A landing leg: the hinge housing at the top of its mount, the shock strut, and the foot pad. */
function drawLeg(g: Graphics, pose: LegPose): void {
  drawLegShape(g, { hinge: pose.hinge, foot: pose.foot, padWidthM: pose.padWidthM, strutM: pose.strutM, housingM: LEG_HOUSING_M, padM: LEG_PAD_M, sleeveM: pose.sleeveM });
}

/**
 * Which faces of `part` have a part joined to them (its parent or a child), in its own drawing frame: what the vessel sees
 * as top or bottom is turned back through the part's own turns. A part drawn turned is looked up by id in the assembly.
 */
function joinedFaces(part: StackPart, assembly: Assembly): JoinedFaces {
  const own = assembly.allParts.find((candidate) => candidate.instanceId === part.instanceId) ?? part;
  const neighbours = assembly.allParts.filter((other) => other !== own && (other.instanceId === own.parentId || other.parentId === own.instanceId));
  const up = partUp(own);
  // The part's own left (positive across when upright), turned with it.
  const left = { along: -up.across, across: up.along };
  const faces = { top: false, bottom: false, left: false, right: false };
  for (const other of neighbours) {
    const face = neighborFace(own, other);
    const toward = face === 'top' ? { along: 1, across: 0 } : face === 'bottom' ? { along: -1, across: 0 } : face === 'plusAcross' ? { along: 0, across: 1 } : { along: 0, across: -1 };
    const alongUp = toward.along * up.along + toward.across * up.across;
    const alongLeft = toward.along * left.along + toward.across * left.across;
    if (alongUp > 0.5) faces.top = true;
    else if (alongUp < -0.5) faces.bottom = true;
    else if (alongLeft > 0.5) faces.left = true;
    else faces.right = true;
  }
  return faces;
}

/**
 * The side of a part away from its parent, in the part's own drawing (−1 or +1 along x; the sim's positive across is the
 * drawing's −x). A part turned a quarter (drawn upright, then turned) is looked up by id so its turn counts.
 */
export function outwardOf(part: StackPart, assembly: Assembly): -1 | 1 {
  const own = assembly.allParts.find((candidate) => candidate.instanceId === part.instanceId) ?? part;
  const parent = own.parentId === null ? undefined : assembly.allParts.find((candidate) => candidate.instanceId === own.parentId);
  const fallback = part.acrossM > 0 ? -1 : 1;
  if (!parent) return fallback;
  const toward = { along: own.centreM - parent.centreM, across: own.acrossM - parent.acrossM };
  if (!isSideways(own)) return toward.across > 0 ? -1 : toward.across < 0 ? 1 : fallback;
  // The part's own left (positive across when upright), turned with it.
  const up = partUp(own);
  const left = toward.along * -up.across + toward.across * up.along;
  return left > 0 ? -1 : 1;
}

/** Where a part is drawn across: the sim's positive across is the drawing's −x. */
export const drawnX = (part: { readonly acrossM: number }): number => -part.acrossM;

function drawPart(g: Graphics, part: StackPart, assembly: Assembly, bellApart = false, fold = 0, inflationElapsedS?: number, radiatorTempK = 0): void {
  const y = part.bottomM;
  const h = part.heightM;
  const d = part.diameterM;
  const half = d / 2;
  const cx = drawnX(part);
  const def = part.def;
  const outward = outwardOf(part, assembly);
  // A surface-mounted part on its own (loose, in the parts list, or being carried) is drawn as it is on a vessel.
  if (def.overlay) drawOverlay(g, part);
  // A landing leg that is the root of a loose piece (not a side part of anything) is still drawn as a leg, folded.
  else if (def.leg) drawLeg(g, legPose(assembly, part, 0));
  else if (def.command?.uncrewed) drawProbeCore(g, cx, y, h, d);
  else if (def.command) drawCapsule(g, cx, y, h, d);
  else if (def.engine) drawEngine(g, def, cx, y, h, d, 0, !bellApart);
  else if (def.tank?.inflatable) {
    const inflated = isInflatedTank(part);
    if (inflated && inflationElapsedS !== undefined) {
      const frame = inflationSize(inflationElapsedS, def.diameterM, def.heightM, d, h);
      drawInflatableTank(g, cx, y, frame.heightM, frame.diameterM, true, frame.unfold);
    } else {
      drawInflatableTank(g, cx, y, h, d, inflated);
    }
  }
  else if (def.tank?.trap) drawTrap(g, cx, y, h, d);
  else if (def.tank?.sphere) drawSphereTank(g, cx, y, h, d, part.skin, joinedFaces(part, assembly));
  else if (def.tank?.fusion) drawCryoTank(g, cx, y, h, d, part.skin);
  else if (def.tank) drawTank(g, cx, y, h, d, part.skin);
  else if (def.heatShield?.inflatedDiameterM) drawInflatableShield(g, cx, y, h, d, d > def.diameterM * 1.3);
  else if (def.heatShield) drawHeatShield(g, cx, y, h, d);
  else if (def.decoupler) {
    if (part.topFraction !== undefined && part.topFraction < 1) drawTaperedDecoupler(g, cx, y, h, half, half * part.topFraction);
    else drawDecouplerCage(g, cx, y, h, d);
  } else if (def.radialDecoupler?.fixed) drawRadialMount(g, cx, y, h, d);
  else if (def.radialDecoupler) drawRadialDecoupler(g, cx, y, h, d);
  else if (def.dockingPort) {
    // Drawn in the part's own frame: a turned stack port's open face is its own top or bottom.
    const merged = portFacing(assembly, part);
    const facing = part.reversed && (merged === 'up' || merged === 'down') ? (merged === 'up' ? 'down' : 'up') : merged;
    if (def.dockingPort.kind === 'stack') drawStackPort(g, cx, y, h, d, facing);
    else drawSidePort(g, cx, y, h, d, facing);
  } else if (def.rcs) drawRcsBlock(g, cx, y, h, d, outward);
  else if (def.radiator || def.solar) {
    const kind = def.radiator ? 'radiator' : 'solar';
    drawWingHousing(g, cx, y, h, d, outward, def.radiator ? 'radiator' : (def.solar?.wattsAtHome ?? 0) > 500 ? 'solar-large' : 'solar');
    if (fold > 0) drawFoldingWing(g, cx + outward * half, y, h, outward, fold, kind, def.radiator ? radiatorTempK : 0);
  } else if (def.generator) drawRtg(g, cx, y, h, d);
  else if (def.reactor) drawReactor(g, cx, y, h, d);
  // Milestone A.
  else if (def.accelerator) drawRing(g, cx, y, h, d);
  else if (def.powerPlant) drawPowerPlant(g, cx, y, h, d);
  else if (def.antimatterReactor) drawAntimatterReactor(g, cx, y, h, d);
  // Milestone I.
  else if (def.ramjet) drawRamjet(g, cx, y, h, d);
  else if (def.magSail) drawMagSail(g, cx, y, h, d);
  else if (def.laserArray) drawLaserArray(g, cx, y, h, d);
  else if (def.lightSail) drawLightSail(g, cx, y, h, d);
  else if (def.whipple) drawWhipple(g, cx, y, h, d);
  else if (def.activeDustShield) drawDustShield(g, cx, y, h, d);
  else if (def.scoop) drawAtmoScoop(g, cx, y, h, d);
  else if (def.magneticScoop) drawMagneticScoop(g, cx, y, h, d, outward, fold);
  else if (def.cryoCooler) drawCryoCooler(g, cx, y, h, d, outward);
  else if (def.reactionWheel) drawReactionWheel(g, cx, y, h, d);
  else if (def.antenna?.relay) {
    if (d >= 0.7) drawRelayDish(g, cx, y, h, d);
    else drawSmallRelay(g, cx, y, h, d);
  } else if (def.antenna) drawDish(g, cx, y, d, def.antenna.deploys ? fold : 1);
  else if (def.battery) drawBatteryPack(g, cx, y, h, d);
  else if (def.parachute?.drogue) drawDroguePack(g, cx, y, h, d);
  else if (def.parachute) drawChutePack(g, cx, y, h, d);
  else if (def.beam) drawBeamSpan(g, cx, y + h / 2, part.strutSpan ?? { x: 0, y: h }, d, def.beam.look);
  else if (def.strut) {
    if (part.strutSpan) drawStrutSpan(g, cx, part.centreM, part.strutSpan, d);
    else drawStrut(g, cx, y, h, d);
  }
  else if (def.shape === 'cone') drawNoseCone(g, cx, y, h, d);
  else if (def.shape === 'taper') drawAdapter(g, cx, y, h, d, def.topFraction ?? 0.5);
  else if (def.launchClamp) {
    // Retired: a dark lattice tower.
    g.rect(cx - half, y, d, h).fill(PALETTE.metalDark);
    for (let at = y + 0.2; at < y + h; at += 0.4) g.rect(cx - half, at, d, 0.05).fill(PALETTE.metalMid);
  } else g.rect(cx - half, y, d, h).fill(PALETTE.metalMid);
}

/** An engine burning now, and its output (throttle × thrust limit). */
export interface BurningEngine {
  readonly id: string;
  readonly output: number;
  /** A fusion engine's spool-up, 0 to 1 (absent for other engines). */
  readonly spool?: number;
}

/** Where a plume starts, in drawing metres, and how big it is. */
export interface PlumeSource {
  readonly id: string;
  /** The flame points toward the nose: the engine of a docked partner turned end for end (Milestone 7b). */
  readonly up?: true;
  /** An engine lying on its side: the angle the flame is turned by from pointing toward the tail (rad). */
  readonly turnRad?: number;
  /** The centre of the nozzle exit: the middle of the engine's base. */
  readonly x: number;
  readonly y: number;
  readonly nozzleWidthM: number;
  /** A fusion engine: its plume is drawn blue-white (Milestone F). */
  readonly fusion?: boolean;
  /** A fusion engine's spool-up, 0 to 1 (2026-12-12): its plume is drawn spooling below 1. */
  readonly spool?: number;
  /** An ion thruster (2026-12-12): a faint blue beam and blue light. */
  readonly electric?: true;
  /** The beam-core drive (2026-12-17): a white exhaust and white light. */
  readonly beamCore?: true;
  readonly output: number;
}

/**
 * One plume for each burning engine, at its own nozzle, sized by its own
 * output and nozzle. An engine that is not burning (not lit, or with nothing
 * left to draw) has none.
 */
export function plumeSources(assembly: Assembly, burning: readonly BurningEngine[]): PlumeSource[] {
  const sources: PlumeSource[] = [];
  for (const { id, output, spool } of burning) {
    const engine = assembly.allParts.find((part) => part.instanceId === id);
    if (!engine?.def.engine || output <= 0) continue;
    // A turned engine's nozzle is at its top in the merged vessel, and its flame points toward the nose.
    if (isSideways(engine)) {
      // Lying on its side: the nozzle is on the side its top is not, and the flame leaves that way.
      const dir = { x: partUp(engine).across, y: -partUp(engine).along };
      const reach = engine.heightM / 2;
      sources.push({ id, up: true, turnRad: Math.atan2(dir.x, -dir.y), x: drawnX(engine) + dir.x * reach, y: engine.centreM + dir.y * reach, nozzleWidthM: nozzleExitWidthM(engine.def, engine.diameterM), output, ...(engine.def.engine?.fusion ? { fusion: true, ...(spool !== undefined ? { spool } : {}) } : {}), ...(engineKind(engine.def) === 'ion' ? { electric: true as const } : {}), ...(engineKind(engine.def) === 'beamCore' ? { beamCore: true as const } : {}) });
    } else if (engine.reversed) sources.push({ id, up: true, x: drawnX(engine), y: engine.bottomM + engine.heightM, nozzleWidthM: nozzleExitWidthM(engine.def, engine.diameterM), output, ...(engine.def.engine?.fusion ? { fusion: true, ...(spool !== undefined ? { spool } : {}) } : {}), ...(engineKind(engine.def) === 'ion' ? { electric: true as const } : {}), ...(engineKind(engine.def) === 'beamCore' ? { beamCore: true as const } : {}) });
    else sources.push({ id, x: drawnX(engine), y: engine.bottomM, nozzleWidthM: nozzleExitWidthM(engine.def, engine.diameterM), output, ...(engine.def.engine?.fusion ? { fusion: true, ...(spool !== undefined ? { spool } : {}) } : {}), ...(engineKind(engine.def) === 'ion' ? { electric: true as const } : {}), ...(engineKind(engine.def) === 'beamCore' ? { beamCore: true as const } : {}) });
  }
  return sources;
}
