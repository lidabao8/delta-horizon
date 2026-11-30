import type { Graphics } from 'pixi.js';
import { isSideways, partUp, type Assembly, type StackPart } from '../../sim/vessel/assemble';
import { PALETTE, shade } from '../palette';
import { portFacing } from '../../sim/vessel/ports';
import { drawSprite } from '../sprites';
import { tankSkin } from '../tankSkins';
import { drawEngine, drawFacets, drawShroud, swings } from './engineGraphic';
import { shroudsOf } from './shrouds';
import { OUTLINE_COLOR, OUTLINE_M, shadeProfile, shadeSolid } from './shading';
import { LEG_HOUSING_M, LEG_PAD_M, legPose, type LegPose } from './legs';

/**
 * Draws a vessel from its parts. Coordinates are metres with the origin at
 * the centre of the core column's base, x across and y up the axis, so the
 * drawing only needs to change when the parts do (or the legs move). The
 * sim's "left" (positive across, counter-clockwise from the axis) is −x here:
 * with the nose up, it is on the left of the screen. Landing legs are drawn
 * `legsOut` of the way out (0 folded, as the builder shows them; 1 fully out).
 */
export function drawVessel(g: Graphics, assembly: Assembly, legsOut = 0, animatedBells = false, panels: Readonly<Record<string, number>> = {}): void {
  g.clear();
  // A part turned end for end (a docked partner's, Milestone 7b) is drawn upside down about its own centre:
  // its sides are already right where it sits, only its top and bottom swap.
  const pen = (part: StackPart): Graphics => (part.reversed ? (upsideDown(g, part.centreM) as unknown as Graphics) : g);
  // A part lying on its side (Milestone SFS) is drawn upright about its own centre, then every point is turned a quarter about it.
  const drawTurned = (part: StackPart): void => {
    const upright: StackPart = { ...part, turns: undefined, bottomM: part.centreM - part.heightM / 2 };
    drawPart(quarterTurned(g, drawnX(part), part.centreM, part.turns === 1 ? 1 : 3) as unknown as Graphics, upright, assembly);
  };
  // Engines under an opaque shroud keep their nozzle in the hull drawing (a shroud hides the swing).
  const covered = new Set(animatedBells ? shroudsOf(assembly, true).flatMap((shroud) => shroud.engineIds) : []);
  // Side parts behind, then each column bottom first, so each part overlaps the one below it cleanly.
  for (const part of assembly.sideParts) {
    if (part.def.leg) drawLeg(pen(part), legPose(assembly, part, legsOut, part.reversed === true));
    else drawPart(pen(part), part, assembly, animatedBells && swings(part.def) && !part.reversed, !part.reversed, panels[part.instanceId] ?? 0);
  }
  // In the builder the shroud stands behind the engine, which shows in front of its panels (as in the reference).
  if (!animatedBells) for (const shroud of shroudsOf(assembly, false)) drawShroud(g, shroud.cx, shroud.bottomY, shroud.heightM, shroud.diameterM, shroud.topDiameterM);
  for (const column of [...assembly.columns].reverse()) {
    for (let index = column.length - 1; index >= 0; index -= 1) {
      const part = column[index]!;
      if (isSideways(part)) drawTurned(part);
      else drawPart(pen(part), part, assembly, animatedBells && swings(part.def) && !covered.has(part.instanceId), !part.reversed);
    }
  }
  // Launched, the shroud is opaque over what it covers.
  if (animatedBells) for (const shroud of shroudsOf(assembly, true)) drawShroud(g, shroud.cx, shroud.bottomY, shroud.heightM, shroud.diameterM, shroud.topDiameterM);
  // Surface-mounted parts sit in front of their host.
  for (const part of assembly.overlays ?? []) drawOverlay(g, part);
}

/** A surface-mounted part (an instrument, a cell, a light, an antenna, a fairing): drawn on its own, so it looks the same loose, in the parts list, placed and in flight. */
export function drawOverlay(g: Graphics, part: StackPart): void {
  const cx = drawnX(part);
  const w = part.diameterM;
  const h = part.heightM;
  if (part.def.fairing) {
    // A fairing: a pale translucent shell, ogive-topped, over what it covers, with a seam down the middle.
    const half = w / 2;
    const top = part.centreM + h / 2;
    const shoulder = top - h * 0.28;
    g.poly([cx - half, part.centreM - h / 2, cx + half, part.centreM - h / 2, cx + half, shoulder, cx + half * 0.55, top - h * 0.08, cx, top, cx - half * 0.55, top - h * 0.08, cx - half, shoulder]).fill({ color: PALETTE.fairingShell, alpha: 0.82 });
    shadeSolid(g, cx, part.centreM - h / 2, shoulder - (part.centreM - h / 2), half);
    g.rect(cx - 0.012, part.centreM - h / 2, 0.024, h * 0.9).fill({ color: 0x000000, alpha: 0.3 });
    return;
  }
  const bottom = part.centreM - h / 2;
  const id = part.def.id;
  if (id === 'thermometer') {
    // KSP's 2HOT: a silver drum with a copper-red cap and a thin probe.
    g.rect(cx - w * 0.22, bottom, w * 0.44, h * 0.7).fill(0xcfd4da);
    g.rect(cx - w * 0.22, bottom + h * 0.5, w * 0.44, h * 0.1).fill(0x8a8f98);
    g.circle(cx, bottom + h * 0.7, w * 0.22).fill(0xc04030);
    g.rect(cx - w * 0.03, bottom + h * 0.7, w * 0.06, h * 0.3).fill(0x8a8f98);
  } else if (id === 'barometer') {
    // KSP's PresMat: a gold drum with a blue band and vent slits.
    g.rect(cx - w * 0.3, bottom, w * 0.6, h * 0.85).fill(0xd9a441);
    g.rect(cx - w * 0.3, bottom + h * 0.45, w * 0.6, h * 0.2).fill(0x3f6fb4);
    for (let i = 0; i < 3; i += 1) g.rect(cx - w * 0.22 + i * w * 0.16, bottom + h * 0.12, w * 0.06, h * 0.2).fill(0x5a431a);
    g.rect(cx - w * 0.3, bottom + h * 0.85, w * 0.6, h * 0.1).fill(0xaeb4be);
  } else if (id === 'magnetometer') {
    // A pale box with a yellow stripe and two booms ending in balls.
    g.rect(cx - w * 0.3, bottom, w * 0.6, h * 0.65).fill(0xdfe3ea);
    g.rect(cx - w * 0.3, bottom + h * 0.25, w * 0.6, h * 0.14).fill(0xe0b23a);
    g.rect(cx - w * 0.04, bottom + h * 0.65, w * 0.08, h * 0.35).fill(0x6a717d);
    g.circle(cx, bottom + h, w * 0.07).fill(0xc04030);
    g.rect(cx + w * 0.3, bottom + h * 0.4, w * 0.2, h * 0.08).fill(0x6a717d);
    g.circle(cx + w * 0.5, bottom + h * 0.44, w * 0.06).fill(0xc04030);
  } else if (id === 'seismometer') {
    // A white box on an orange plate, with a dark ground spike and a little antenna.
    g.rect(cx - w * 0.32, bottom + h * 0.22, w * 0.64, h * 0.55).fill(0xe9ebee);
    g.rect(cx - w * 0.4, bottom + h * 0.1, w * 0.8, h * 0.14).fill(0xd9662f);
    g.poly([cx - w * 0.08, bottom + h * 0.1, cx + w * 0.08, bottom + h * 0.1, cx, bottom]).fill(0x3a3f48);
    g.rect(cx + w * 0.2, bottom + h * 0.77, w * 0.04, h * 0.23).fill(0x6a717d);
  } else {
    if (part.def.solar) {
      // Solar cells: a thin silver frame round a grid of blue cells, each two-toned (a lighter upper half) with silver bus lines.
      g.rect(cx - w / 2, bottom, w, h).fill(0xaeb7c4);
      const cols = Math.max(3, Math.round(w / 0.07));
      const rows = 2;
      const pad = Math.min(w, h) * 0.08;
      const cw = (w - 2 * pad) / cols;
      const rh = (h - 2 * pad) / rows;
      for (let i = 0; i < cols; i += 1) {
        for (let j = 0; j < rows; j += 1) {
          const x0 = cx - w / 2 + pad + i * cw;
          const y0 = bottom + pad + j * rh;
          g.rect(x0 + cw * 0.06, y0 + rh * 0.06, cw * 0.88, rh * 0.88).fill(0x2a4f9b);
          g.rect(x0 + cw * 0.06, y0 + rh * 0.5, cw * 0.88, rh * 0.44).fill(0x3a66b8);
          g.rect(x0 + cw * 0.46, y0 + rh * 0.06, cw * 0.08, rh * 0.88).fill(0x9db8e6);
        }
      }
    } else if (part.def.battery) {
      // A battery cell: a green cylinder with a pale label band and a terminal.
      g.rect(cx - w * 0.3, bottom, w * 0.6, h * 0.8).fill(PALETTE.batteryBody);
      g.rect(cx - w * 0.3, bottom + h * 0.3, w * 0.6, h * 0.22).fill(0xd8e4dc);
      g.rect(cx - w * 0.12, bottom + h * 0.8, w * 0.24, h * 0.2).fill(0xaeb4be);
    } else if (part.def.fuelCell) {
      // A fuel cell: a copper-brown drum with a dark band and a vent on top.
      g.rect(cx - w * 0.32, bottom, w * 0.64, h * 0.82).fill(0xb0704a);
      g.rect(cx - w * 0.32, bottom + h * 0.4, w * 0.64, h * 0.14).fill(0x3a3f48);
      g.rect(cx - w * 0.1, bottom + h * 0.82, w * 0.2, h * 0.18).fill(0x8a8f98);
    } else if (part.def.antenna) {
      // A whip antenna: a thin mast on a small foot, ending in a ball.
      g.rect(cx - w * 0.5, bottom, w, h * 0.08).fill(0x6a717d);
      g.rect(cx - w * 0.14, bottom + h * 0.08, w * 0.28, h * 0.86).fill(0xcfd4da);
      g.circle(cx, bottom + h * 0.95, w * 0.26).fill(0xe0b23a);
    } else if (part.def.light) {
      // A lamp: a small grey housing with a warm lens.
      g.rect(cx - w * 0.3, bottom, w * 0.6, h * 0.45).fill(0x6a717d);
      g.circle(cx, bottom + h * 0.62, Math.min(w, h * 1.6) * 0.3).fill(0xf2d56b);
    } else {
      g.circle(cx, part.centreM, Math.min(w, h) * 0.35).fill(0xe0a030);
    }
  }
}

/**
 * A folding wing seen from the front: `fold` 0 is folded flat against its mount (nothing shows), 1 fully out. Three panels hinged in a
 * zigzag, so while it moves each shows a narrower, shaded face; a solar wing has blue cells with silver lines, a radiator a pale
 * surface with hot ribs. `x0` is the mount's outer edge, `outward` is +1 or −1 in the drawing.
 */
function drawFoldingWing(g: Graphics, x0: number, y: number, h: number, outward: number, fold: number, base: number, accent: number, kind: 'solar' | 'radiator'): void {
  const f = Math.min(1, Math.max(0, fold));
  const lengthM = h * 0.9;
  const panels = 3;
  const panelM = lengthM / panels;
  const projected = panelM * Math.sin((f * Math.PI) / 2);
  let x = x0;
  for (let k = 0; k < panels; k += 1) {
    const left = outward > 0 ? x : x - projected;
    const shadeK = f >= 1 ? 1 : k % 2 === 0 ? 1 : 0.72;
    g.rect(left, y, projected, h).fill(shade(base, shadeK));
    if (kind === 'solar') {
      for (let c = 1; c < 3; c += 1) g.rect(left + (projected * c) / 3 - 0.006, y, 0.012, h).fill(accent);
      for (let r = 1; r < 6; r += 1) g.rect(left, y + (h * r) / 6 - 0.006, projected, 0.012).fill(accent);
    } else {
      for (let r = 1; r < 8; r += 1) g.rect(left, y + (h * r) / 8 - 0.008, projected, 0.016).fill(accent);
    }
    g.rect(outward > 0 ? left + projected - 0.012 : left, y, 0.012, h).fill(0xaeb7c4);
    x += outward * projected;
  }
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
  return assembly.allParts.filter((part) => swings(part.def) && !isSideways(part) && !part.reversed && !covered.has(part.instanceId));
}

/** The drawing calls `drawPart` and `drawLeg` make, with every y mirrored about `centreY`. */
function upsideDown(g: Graphics, centreY: number) {
  const y = (value: number) => 2 * centreY - value;
  const pen = {
    rect: (x: number, top: number, w: number, h: number) => (g.rect(x, y(top) - h, w, h), pen),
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
    poly: (points: number[]) => (g.poly(flat(points)), pen),
    moveTo: (x: number, y: number) => (g.moveTo(...point(x, y)), pen),
    lineTo: (x: number, y: number) => (g.lineTo(...point(x, y)), pen),
    fill: (style: Parameters<Graphics['fill']>[0]) => (g.fill(style), pen),
    stroke: (style: Parameters<Graphics['stroke']>[0]) => (g.stroke(style), pen),
  };
  return pen;
}

/**
 * A stack decoupler as in SFS (the drawing used when the sprite is not): a dark studded ring at the foot, a glassy cage of
 * pale vertical ribs with the funnel of the stage above showing through, and a light collar with a small funnel on top.
 */
function drawDecouplerCage(g: Graphics, cx: number, y: number, h: number, d: number): void {
  const half = d / 2;
  const at = (_t: number, k: number): number => cx + half * k;
  // The reference's decoupler: a light ring of eleven facets, each darker on its left and white on its right, between a darker
  // lower lip and two bands at the top; the top edge, on the engine's side, is amber with a dark arrow so the way round is plain.
  const lip = h * 0.1;
  const upper = h * 0.34;
  const ringH = h - lip - upper;
  g.rect(cx - half, y, d, lip).fill(0xc2c2c2);
  drawFacets(g, at, y + lip, ringH, (f) => shade(0xffffff, 0.6 + 0.4 * f));
  g.rect(cx - half, y + lip + ringH, d, upper * 0.35).fill(0xc5c5c5);
  g.rect(cx - half, y + lip + ringH + upper * 0.35, d, upper * 0.3).fill(0xe8e8e8);
  g.rect(cx - half, y + h - upper * 0.35, d, upper * 0.35).fill(PALETTE.decouplerStripe);
  g.poly([cx - half * 0.12, y + h - upper * 0.3, cx + half * 0.12, y + h - upper * 0.3, cx, y + h - upper * 0.05]).fill(0x2d3139);
}

/** A landing leg: the hinge housing at the top of its mount, the strut, and the foot pad. */
function drawLeg(g: Graphics, pose: LegPose): void {
  const { hinge, foot, padWidthM, strutM } = pose;
  const half = padWidthM / 2;
  // The strut, a thick line from the hinge to the top of the pad.
  const padTop = { x: foot.x, y: foot.y + LEG_PAD_M };
  const dx = padTop.x - hinge.x;
  const dy = padTop.y - hinge.y;
  const length = Math.hypot(dx, dy) || 1;
  const nx = (-dy / length) * (strutM / 2);
  const ny = (dx / length) * (strutM / 2);
  g.poly([hinge.x + nx, hinge.y + ny, padTop.x + nx, padTop.y + ny, padTop.x - nx, padTop.y - ny, hinge.x - nx, hinge.y - ny]).fill(PALETTE.legStrut);
  g.rect(foot.x - half, foot.y, padWidthM, LEG_PAD_M).fill(PALETTE.legPad);
  g.rect(hinge.x - half, hinge.y - LEG_HOUSING_M / 2, padWidthM, LEG_HOUSING_M).fill(PALETTE.legHousing);
}

/** Where a part is drawn across: the sim's positive across is the drawing's −x. */
export const drawnX = (part: { readonly acrossM: number }): number => -part.acrossM;

function drawPart(g: Graphics, part: StackPart, assembly: Assembly, bellApart = false, upright = false, fold = 0): void {
  const y = part.bottomM;
  const h = part.heightM;
  const d = part.diameterM;
  const half = d / 2;
  const cx = drawnX(part);
  // A sprite, for a part drawn upright with a real pen (not turned or flipped) and with its nozzle not drawn apart for the gimbal swing.
  if (upright && !bellApart && !part.skin && part.topFraction === undefined && drawSprite(g, part.def, cx, y, h, d)) return;
  // A surface-mounted part on its own (loose, in the parts list, or being carried) is drawn as it is on a vessel.
  if (part.def.overlay) {
    drawOverlay(g, part);
    return;
  }
  // A landing leg that is the root of a loose piece (not a side part of anything) is still drawn as a leg, folded.
  if (part.def.leg) {
    drawLeg(g, legPose(assembly, part, 0));
    return;
  }
  /** A polygon given relative to the part's centre line. */
  const poly = (points: number[]) => g.poly(points.map((value, index) => (index % 2 === 0 ? value + cx : value)));
  const rect = (x: number, ry: number, w: number, rh: number) => g.rect(cx + x, ry, w, rh);

  if (part.def.command?.uncrewed) {
    // A probe core (KSP's Probodobodyne): a dark grey drum wrapped in gold foil, with a lighter top plate and a small dish.
    rect(-half, y, d, h).fill(0x5c6470);
    rect(-half, y + h * 0.18, d, h * 0.36).fill(0xd9a441);
    rect(-half, y + h * 0.2, d, h * 0.05).fill(0xa87a2c);
    rect(-half, y + h * 0.46, d, h * 0.05).fill(0xa87a2c);
    rect(-half, y + h * 0.82, d, h * 0.18).fill(0xaeb4be);
    rect(-half, y, d, h * 0.08).fill(0x3d434c);
    poly([-d * 0.16, y + h, d * 0.16, y + h, d * 0.1, y + h * 0.9, -d * 0.1, y + h * 0.9]).fill(0xdfe3ea);
  } else if (part.def.command) {
    // A capsule in the style of KSP's Mk1 pod and SFS's: a white cone with a dark heat shield at its base, a grey band with an orange
    // line, a round porthole with a glass highlight, two hatch seams, and a docking cap on top.
    const topHalf = 0.3 * d;
    const halfAt = (t: number): number => half - (half - topHalf) * t;
    poly([-half, y, half, y, topHalf, y + h, -topHalf, y + h]).fill(PALETTE.capsule);
    // Shadow down both sides of the cone, following its edges: the same on the left and the right.
    for (const side of [-1, 1]) {
      g.poly([cx + side * halfAt(0), y, cx + side * halfAt(0) * 0.8, y, cx + side * halfAt(1) * 0.8, y + h, cx + side * halfAt(1), y + h]).fill({ color: 0x000000, alpha: 0.18 });
      g.poly([cx + side * halfAt(0) * 0.8, y, cx + side * halfAt(0) * 0.62, y, cx + side * halfAt(1) * 0.62, y + h, cx + side * halfAt(1) * 0.8, y + h]).fill({ color: 0x000000, alpha: 0.07 });
    }
    const shield = 0.14;
    poly([-halfAt(0), y, halfAt(0), y, halfAt(shield), y + h * shield, -halfAt(shield), y + h * shield]).fill(0x4a4038);
    poly([-halfAt(shield), y + h * shield, halfAt(shield), y + h * shield, halfAt(shield + 0.025), y + h * (shield + 0.025), -halfAt(shield + 0.025), y + h * (shield + 0.025)]).fill(0x8a6a52);
    poly([-halfAt(0.3), y + h * 0.3, halfAt(0.3), y + h * 0.3, halfAt(0.37), y + h * 0.37, -halfAt(0.37), y + h * 0.37]).fill(PALETTE.capsuleShade);
    poly([-halfAt(0.37), y + h * 0.37, halfAt(0.37), y + h * 0.37, halfAt(0.4), y + h * 0.4, -halfAt(0.4), y + h * 0.4]).fill(0xd9662f);
    // Two hatch seams, and the porthole: a grey rim, dark glass, a lighter lower half and a highlight.
    rect(-0.2 * d, y + h * 0.43, 0.015, h * 0.46).fill({ color: 0x000000, alpha: 0.16 });
    rect(0.2 * d, y + h * 0.43, 0.015, h * 0.4).fill({ color: 0x000000, alpha: 0.16 });
    g.circle(cx, y + h * 0.62, d * 0.14).fill(0x9aa1ab);
    g.circle(cx, y + h * 0.62, d * 0.115).fill(PALETTE.window);
    g.circle(cx, y + h * 0.6, d * 0.085).fill(0x2f4a6b);
    g.circle(cx - d * 0.04, y + h * 0.65, d * 0.03).fill({ color: 0xffffff, alpha: 0.45 });
    // The docking cap.
    rect(-topHalf * 0.7, y + h * 0.95, topHalf * 1.4, h * 0.05).fill(0xcfd3da);
    rect(-topHalf * 0.5, y + h * 0.99, topHalf * 1.0, h * 0.012).fill(0x7d8490);
  } else if (part.def.engine) {
    drawEngine(g, part.def, cx, y, h, d, 0, !bellApart);
  } else if (part.def.tank) {
    const band = Math.min(0.14, h * 0.12);
    // Milestone LF: the tank's colour scheme (white by default).
    const skin = tankSkin(part.skin);
    rect(-half, y, d, h).fill(skin.body);
    if (skin.pattern === 'stripes' && skin.accent !== undefined) {
      for (let at = y + band + 0.5; at + 0.3 < y + h - band; at += 1.4) rect(-half, at, d, 0.3).fill(skin.accent);
    } else if (skin.pattern === 'halves' && skin.accent !== undefined) {
      const sections = Math.max(1, Math.round((h - 2 * band) / 1.6));
      for (let i = 0; i < sections; i += 1) {
        const from = y + band + ((h - 2 * band) * i) / sections;
        rect(i % 2 === 0 ? -half : 0, from, half, (h - 2 * band) / sections).fill(skin.accent);
      }
    }
    rect(-half, y, d, band).fill(skin.band);
    rect(-half, y + h - band, d, band).fill(skin.band);
    // Panel seams every metre or so, and a row of rivets along each band (Milestone LF: SFS-style surface detail).
    const panels = Math.max(1, Math.round((h - 2 * band) / 1.1));
    for (let i = 1; i < panels; i += 1) rect(-half, y + band + ((h - 2 * band) * i) / panels - 0.012, d, 0.024).fill({ color: 0x000000, alpha: 0.16 });
    const rivets = Math.max(3, Math.round(d / 0.28));
    for (let i = 0; i < rivets; i += 1) {
      const x = -half + (d * (i + 0.5)) / rivets;
      g.circle(cx + x, y + band * 0.5, Math.min(0.025, band * 0.18)).fill({ color: 0x000000, alpha: 0.3 });
      g.circle(cx + x, y + h - band * 0.5, Math.min(0.025, band * 0.18)).fill({ color: 0x000000, alpha: 0.3 });
    }
    // Lit from the left: the cylinder is rounded by shading.
    shadeSolid(g, cx, y, h, half);
  } else if (part.def.heatShield) {
    // A heat shield: a shallow dished disc of dark ablator, wide at the face that meets the air (its bottom) and capped by a thin plate.
    poly([-half, y, half, y, half * 0.82, y + h * 0.7, -half * 0.82, y + h * 0.7]).fill(PALETTE.ablator);
    rect(-half * 0.82, y + h * 0.7, d * 0.82, h * 0.3).fill(PALETTE.engineBlock);
    shadeSolid(g, cx, y, h * 0.7, half, half * 0.82);
    rect(-half * 0.5, y + h * 0.1, d * 0.5, h * 0.12).fill({ color: 0x000000, alpha: 0.25 });
  } else if (part.def.decoupler || part.def.radialDecoupler) {
    const topHalf = part.def.decoupler && part.topFraction !== undefined ? half * part.topFraction : half;
    if (topHalf < half) {
      // A tapering stack decoupler: straight sides from its full width at the foot to `topFraction` of it at the top.
      poly([-half, y, half, y, topHalf, y + h, -topHalf, y + h]).fill(PALETTE.decoupler);
      poly([-half + (half - topHalf) * 0.3, y + h * 0.3, half - (half - topHalf) * 0.3, y + h * 0.3, topHalf + (half - topHalf) * 0.3, y + h * 0.7, -topHalf - (half - topHalf) * 0.3, y + h * 0.7]).fill(PALETTE.decouplerStripe);
      shadeProfile(g, cx, y, h, (t) => half + (topHalf - half) * t);
      return;
    }
    if (part.def.decoupler) {
      drawDecouplerCage(g, cx, y, h, d);
      return;
    }
    rect(-half, y, d, h).fill(PALETTE.decoupler);
    rect(-half * 0.4, y, d * 0.4, h).fill(PALETTE.decouplerStripe);
    shadeSolid(g, cx, y, h, half);
  } else if (part.def.dockingPort) {
    // A docking port: a dark collar with a bright plate on its open face, so the player sees which way it points.
    // Drawn in the part's own frame: a turned stack port's open face is its own top or bottom.
    const merged = portFacing(assembly, part);
    const facing = part.reversed && (merged === 'up' || merged === 'down') ? (merged === 'up' ? 'down' : 'up') : merged;
    if (part.def.dockingPort.kind === 'stack') {
      poly([-half, y, half, y, half * 0.8, y + h, -half * 0.8, y + h]).fill(PALETTE.decoupler);
      shadeSolid(g, cx, y, h, half, half * 0.8);
      const plate = Math.min(0.08, h * 0.3);
      if (facing === 'up') rect(-half * 0.8, y + h - plate, d * 0.8, plate).fill(PALETTE.portFace);
      if (facing === 'down') rect(-half, y, d, plate).fill(PALETTE.portFace);
    } else {
      rect(-half, y, d, h).fill(PALETTE.decoupler);
      shadeSolid(g, cx, y, h, half);
      const plate = Math.min(0.08, d * 0.3);
      // The sim's left is the drawing's −x.
      if (facing === 'left') rect(-half, y + h * 0.1, plate, h * 0.8).fill(PALETTE.portFace);
      if (facing === 'right') rect(half - plate, y + h * 0.1, plate, h * 0.8).fill(PALETTE.portFace);
    }
  } else if (part.def.rcs) {
    // An RCS block: a dark housing with a nozzle at each end and one facing outward.
    rect(-half, y, d, h).fill(PALETTE.decoupler);
    shadeSolid(g, cx, y, h, half);
    const nozzle = Math.min(d, h) * 0.35;
    rect(-nozzle / 2, y + h - nozzle * 0.4, nozzle, nozzle * 0.8).fill(PALETTE.decouplerStripe);
    rect(-nozzle / 2, y - nozzle * 0.4, nozzle, nozzle * 0.8).fill(PALETTE.decouplerStripe);
    const outward = part.acrossM > 0 ? -1 : 1;
    rect(outward > 0 ? half - nozzle * 0.4 : -half - nozzle * 0.4, y + h / 2 - nozzle / 2, nozzle * 0.8, nozzle).fill(PALETTE.decouplerStripe);
  } else if (part.def.radiator) {
    // A radiator (Milestone 12t): a long pale panel with ribs.
    rect(-half, y, d, h).fill(PALETTE.fairingShell);
    for (let i = 1; i < 6; i += 1) rect(-half, y + (h * i) / 6 - 0.01, d, 0.02).fill(PALETTE.decouplerStripe);
    if (fold > 0) drawFoldingWing(g, cx + (part.acrossM > 0 ? -half : half), y, h, part.acrossM > 0 ? -1 : 1, fold, 0xe8eaee, 0xc8643c, 'radiator');
  } else if (part.def.generator) {
    // An RTG (Milestone 12t): a dark finned cylinder.
    rect(-half * 0.6, y, d * 0.6, h).fill(PALETTE.engineBlock);
    for (let i = 0; i < 4; i += 1) rect(-half, y + (h * (i + 0.5)) / 4 - 0.02, d, 0.04).fill(PALETTE.engineBell);
    shadeSolid(g, cx, y, h, half);
  } else if (part.def.reactor) {
    // A fission reactor (Milestone 12t): a heavy drum with a warning band.
    rect(-half, y, d, h).fill(PALETTE.engineBlock);
    rect(-half, y + h * 0.42, d, h * 0.16).fill(PALETTE.padLight);
    shadeSolid(g, cx, y, h, half);
  } else if (part.def.reactionWheel) {
    // A reaction wheel (Milestone 12t): a squat ring.
    rect(-half, y, d, h).fill(PALETTE.probeBody);
    rect(-half * 0.5, y + h * 0.2, d * 0.5, h * 0.6).fill(PALETTE.tankBand);
    shadeSolid(g, cx, y, h, half);
  } else if (part.def.solar) {
    // A solar array: a long blue panel with a grid.
    rect(-half, y, d, h).fill(PALETTE.solarPanel);
    for (let i = 1; i < 4; i += 1) rect(-half, y + (h * i) / 4 - 0.01, d, 0.02).fill(PALETTE.solarGrid);
    if (fold > 0) drawFoldingWing(g, cx + (part.acrossM > 0 ? -half : half), y, h, part.acrossM > 0 ? -1 : 1, fold, PALETTE.solarPanel, PALETTE.solarGrid, 'solar');
  } else if (part.def.antenna) {
    // A dish: a bowl on a short mast.
    rect(-d * 0.06, y, d * 0.12, h * 0.55).fill(PALETTE.decouplerStripe);
    poly([-half, y + h, half, y + h, half * 0.5, y + h * 0.55, -half * 0.5, y + h * 0.55]).fill(PALETTE.dish).stroke({ width: OUTLINE_M, color: OUTLINE_COLOR });
  } else if (part.def.battery) {
    rect(-half, y, d, h).fill(PALETTE.batteryBody);
    rect(-half, y + h * 0.4, d, h * 0.2).fill(PALETTE.tankBand);
    shadeSolid(g, cx, y, h, half);
  } else if (part.def.parachute) {
    g.roundRect(cx - half, y, d, h, Math.min(half, h) * 0.6).fill(PALETTE.parachutePack);
    rect(-half, y, d, h * 0.25).fill(PALETTE.capsuleShade);
    shadeSolid(g, cx, y, h, half);
  } else if (part.def.shape === 'cone') {
    // An ogive: curved sides closing to a small rounded tip.
    const points: number[] = [];
    const steps = 10;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      points.push(half * (0.06 + 0.94 * (1 - t) ** 0.62), y + h * t);
    }
    for (let i = steps; i >= 0; i -= 1) points.push(-points[i * 2]!, points[i * 2 + 1]!);
    poly(points).fill(PALETTE.capsule);
    rect(-half, y, d, Math.min(0.1, h * 0.1)).fill(PALETTE.tankBand);
    shadeProfile(g, cx, y, h, (t) => half * (0.06 + 0.94 * (1 - t) ** 0.62), 10);
  } else if (part.def.shape === 'taper') {
    // An adapter (Milestone 12t): straight sides from its full width down to `topFraction` of it at the narrow end.
    const top = half * (part.def.topFraction ?? 0.5);
    poly([-half, y, half, y, top, y + h, -top, y + h]).fill(PALETTE.tank);
    rect(-half, y, d, Math.min(0.1, h * 0.1)).fill(PALETTE.tankBand);
    shadeProfile(g, cx, y, h, (t) => half - (half - top) * t, 4);
  } else {
    rect(-half, y, d, h).fill(PALETTE.tankBand);
    shadeSolid(g, cx, y, h, half);
  }
}

/** An engine burning now, and its output (throttle × thrust limit). */
export interface BurningEngine {
  readonly id: string;
  readonly output: number;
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
  readonly output: number;
}

/**
 * One plume for each burning engine, at its own nozzle, sized by its own
 * output and nozzle. An engine that is not burning (not lit, or with nothing
 * left to draw) has none.
 */
export function plumeSources(assembly: Assembly, burning: readonly BurningEngine[]): PlumeSource[] {
  const sources: PlumeSource[] = [];
  for (const { id, output } of burning) {
    const engine = assembly.allParts.find((part) => part.instanceId === id);
    if (!engine?.def.engine || output <= 0) continue;
    // A turned engine's nozzle is at its top in the merged vessel, and its flame points toward the nose.
    if (isSideways(engine)) {
      // Lying on its side: the nozzle is on the side its top is not, and the flame leaves that way.
      const dir = { x: partUp(engine).across, y: -partUp(engine).along };
      const reach = engine.heightM / 2;
      sources.push({ id, up: true, turnRad: Math.atan2(dir.x, -dir.y), x: drawnX(engine) + dir.x * reach, y: engine.centreM + dir.y * reach, nozzleWidthM: engine.diameterM * 0.8, output });
    } else if (engine.reversed) sources.push({ id, up: true, x: drawnX(engine), y: engine.bottomM + engine.heightM, nozzleWidthM: engine.diameterM * 0.8, output });
    else sources.push({ id, x: drawnX(engine), y: engine.bottomM, nozzleWidthM: engine.diameterM * 0.8, output });
  }
  return sources;
}
