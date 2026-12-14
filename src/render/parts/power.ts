import { PALETTE, mixColor, shade } from '../palette';
import { trefoil } from './engines';
import { mountPlate } from './science';
import { flange, grille, hazard, led, lod, pipe, rivets, stringers, sx, type Pen } from './kit';
import { emissive, inEmissionPass } from './emissive';
import { emittedColor, glowWeight, GLOW_START_K } from '../blackbody';

/**
 * Power (Milestone PA, family G): the battery pack and cell, solar cells, the two solar arrays and the radiator (folded or extended),
 * the RTG and the fission reactor.
 */

/** A battery pack: a green case between dark straps, a window of five charge bars, two terminals with a cable, and a bolted foot. */
export function drawBatteryPack(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const bodyTop = y + h * 0.88;
  g.rect(cx - r, y, d, bodyTop - y).fill(PALETTE.batteryCase);
  stringers(g, cx, y, bodyTop, r, r, 6, shade(PALETTE.batteryCase, 1.18), d * 0.01, 2);
  for (const t of [0.14, 0.8]) g.rect(cx - r, y + h * t, d, h * 0.07).fill(PALETTE.metalBlack);
  const winW = r * 1.1;
  const winH = h * 0.44;
  const winY = y + h * 0.27;
  g.roundRect(cx - winW / 2, winY, winW, winH, winW * 0.05).fill(PALETTE.screen);
  const cells = 5;
  const cw = (winW * 0.86) / cells;
  for (let i = 0; i < cells; i += 1) {
    const x0 = cx - winW * 0.43 + i * cw;
    const level = [0.95, 0.8, 0.9, 0.65, 0.85][i]!;
    g.rect(x0 + cw * 0.12, winY + winH * 0.1, cw * 0.76, winH * 0.8).fill(PALETTE.chargeEmpty);
    g.rect(x0 + cw * 0.12, winY + winH * 0.1, cw * 0.76, winH * 0.8 * level).fill(level > 0.7 ? PALETTE.chargeFull : PALETTE.accentAmber);
  }
  led(g, cx + r * 0.75, y + h * 0.5, h * 0.025, PALETTE.accentGreen);
  // Terminals and cable on top.
  for (const [dx, color] of [[-0.45, PALETTE.accentRed], [0.45, PALETTE.metalBlack]] as const) {
    g.rect(cx + dx * r - r * 0.07, bodyTop, r * 0.14, h * 0.1).fill(PALETTE.metalLight);
    g.rect(cx + dx * r - r * 0.1, bodyTop + h * 0.08, r * 0.2, h * 0.04).fill(color);
  }
  g.rect(cx - 0.45 * r, bodyTop + h * 0.02, 0.9 * r, h * 0.035).fill(PALETTE.metalBlack);
  rivets(g, cx, y + h * 0.175, r, Math.min(0.02, h * 0.02), PALETTE.metalLight, 0.12);
}

/** A battery cell (surface-mounted): on its bolted plate, a green cell with a pale label, a charge gauge and a terminal at each end. */
export function drawBatteryCell(g: Pen, cx: number, y: number, w: number, h: number): void {
  mountPlate(g, cx, y, w, h);
  const bw = w * 0.66;
  const bh = h * 0.56;
  const by = y + (h - bh) / 2;
  g.roundRect(cx - bw / 2, by, bw, bh, bh * 0.2).fill(PALETTE.batteryGreen);
  g.rect(cx - bw * 0.3, by + bh * 0.2, bw * 0.6, bh * 0.6).fill(PALETTE.labelPale);
  if (lod(1)) for (let k = 0; k < 4; k += 1) g.rect(cx - bw * 0.24 + k * bw * 0.13, by + bh * 0.3, bw * 0.09, bh * 0.4).fill(k < 3 ? PALETTE.chargeFull : PALETTE.chargeEmpty);
  g.rect(cx - bw / 2 - w * 0.04, by + bh * 0.3, w * 0.04, bh * 0.4).fill(PALETTE.accentRed);
  g.rect(cx + bw / 2, by + bh * 0.3, w * 0.04, bh * 0.4).fill(PALETTE.metalBlack);
}

/** Solar cells (surface-mounted): a bolted silver frame round two rows of blue cells, each with a lighter top half and a bus line. */
export function drawSolarCells(g: Pen, cx: number, bottom: number, w: number, h: number): void {
  mountPlate(g, cx, bottom, w, h);
  const pad = Math.min(w, h) * 0.16;
  const cols = Math.max(3, Math.round(w / 0.07));
  const rows = 2;
  const cw = (w - 2 * pad) / cols;
  const rh = (h - 2 * pad) / rows;
  for (let i = 0; i < cols; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const x0 = cx - w / 2 + pad + i * cw;
      const y0 = bottom + pad + j * rh;
      g.rect(x0 + cw * 0.06, y0 + rh * 0.06, cw * 0.88, rh * 0.88).fill(PALETTE.solarCell);
      if (lod(1)) g.rect(x0 + cw * 0.06, y0 + rh * 0.5, cw * 0.88, rh * 0.44).fill(PALETTE.solarCellLight);
      if (lod(2)) g.rect(x0 + cw * 0.46, y0 + rh * 0.06, cw * 0.08, rh * 0.88).fill(PALETTE.solarGridLine);
    }
  }
}

/** Which stowed housing a folding part has: each reads differently at a glance, even as a palette thumbnail. */
export type WingHousing = 'solar' | 'solar-large' | 'radiator';

/**
 * A folding part's housing, folded or not. `outward` +1 or −1 in the drawing.
 * - **solar**: a slim white box with dark end caps, one window on the folded blue stack, a hinge drum on its outer side.
 * - **solar-large**: gold foil end bands, two stacked windows, a zigzag truss boom between them, and twin hinge drums.
 * - **radiator**: a dark grey box with copper manifolds at each end and orange coolant pipes running between them, no window.
 */
export function drawWingHousing(g: Pen, cx: number, y: number, h: number, d: number, outward: number, kind: WingHousing): void {
  const half = d / 2;
  const cap = Math.min(0.12, h * 0.08);
  if (kind === 'radiator') {
    g.rect(cx - half, y, d, h).fill(PALETTE.metalDark);
    for (const at of [y, y + h - cap * 1.2]) {
      g.rect(cx - half, at, d, cap * 1.2).fill(PALETTE.copper);
      if (lod(1)) g.rect(cx - half, at + cap * 0.45, d, cap * 0.3).fill(shade(PALETTE.copper, 0.7));
    }
    for (const k of [-0.5, 0, 0.5]) pipe(g, cx + half * k, y + cap * 1.2, y + h - cap * 1.2, d * 0.08, PALETTE.coolant, 0);
    if (lod(2)) for (let at = y + cap * 2; at < y + h - cap * 2; at += 0.25) g.rect(cx - half, at, d, 0.02).fill(PALETTE.metalBlack);
    return;
  }
  const large = kind === 'solar-large';
  g.rect(cx - half, y, d, h).fill(PALETTE.hullWhite);
  g.rect(cx - half, y, d, cap).fill(large ? PALETTE.foilGold : PALETTE.metalDark);
  g.rect(cx - half, y + h - cap, d, cap).fill(large ? PALETTE.foilGold : PALETTE.metalDark);
  const wx = cx - half * 0.55;
  const window = (from: number, to: number): void => {
    g.rect(wx, from, d * 0.55, to - from).fill(PALETTE.solarCell);
    if (!lod(1)) return;
    const lines = Math.max(3, Math.round((to - from) / 0.25));
    for (let k = 1; k < lines; k += 1) g.rect(wx, from + ((to - from) * k) / lines - 0.006, d * 0.55, 0.012).fill(PALETTE.solarGridLine);
  };
  const top = y + h - cap * 1.6;
  const bottom = y + cap * 1.6;
  if (large) {
    // Two windows with a truss boom between them.
    const mid = y + h / 2;
    const gap = Math.min(0.3, h * 0.12);
    window(bottom, mid - gap);
    window(mid + gap, top);
    g.rect(cx - half, mid - gap, d, 2 * gap).fill(PALETTE.metalMid);
    if (lod(1)) {
      const n = 3;
      for (let k = 0; k < n; k += 1) {
        const a = mid - gap + (2 * gap * k) / n;
        const b = a + (2 * gap) / n;
        g.poly([cx - half, a, cx - half + d * 0.12, a, cx + half, b, cx + half - d * 0.12, b]).fill(PALETTE.metalDark);
      }
    }
  } else window(bottom, top);
  // Hinge drums on the outer edge: one long one, or two for the large array.
  const hx = cx + outward * half * 0.72;
  const drums = large ? [[y + cap, y + h / 2 - Math.min(0.3, h * 0.12)], [y + h / 2 + Math.min(0.3, h * 0.12), y + h - cap]] : [[y + cap, y + h - cap]];
  for (const [from, to] of drums) {
    g.rect(hx - half * 0.22, from!, half * 0.44, to! - from!).fill(PALETTE.metalMid);
    if (lod(2)) for (let at = from! + 0.1; at < to! - 0.05; at += 0.3) g.rect(hx - half * 0.28, at, half * 0.56, 0.03).fill(PALETTE.metalDark);
  }
}

/**
 * A radiator panel's colour at `temperatureK` (2026-12-12, the user: smooth changes and "heat colors more realistic to hot
 * objects"): its plain colour while cool, blending smoothly into the light of a hot object (`render/blackbody.ts`): dull dark red
 * from about 800 K, red by 1,000 K, orange by 1,500 K. In the self-lit pass (`inEmissionPass`) only the light it gives off is drawn.
 */
export function radiatorGlowColor(temperatureK: number): number {
  if (inEmissionPass()) return emittedColor(temperatureK);
  return mixColor(PALETTE.radiatorPanel, emittedColor(temperatureK), glowWeight(temperatureK));
}

/** The coolant tubes run hotter than the panel between them, so they lead the glow; cool, they keep their copper colour. */
export const TUBE_HOTTER = 1.06;

/** Whether a radiator at `temperatureK` glows at all (its tubes, the hottest part, are past the start of the glow). */
export function radiatorGlows(temperatureK: number): boolean {
  return temperatureK * TUBE_HOTTER > GLOW_START_K;
}

/** A radiator's coolant tube colour at the panel's `temperatureK`. */
export function radiatorTubeColor(temperatureK: number): number {
  const tubeK = temperatureK * TUBE_HOTTER;
  if (inEmissionPass()) return emittedColor(tubeK);
  return mixColor(PALETTE.coolant, emittedColor(tubeK), glowWeight(tubeK));
}

/**
 * A folding wing seen face on: `fold` 0 folded flat (nothing shows), 1 fully out. A yoke from the housing, then three panels hinged in
 * a zigzag, each framed; solar panels carry blue cells with lighter tops and bus lines, radiator panels coolant tubes between top and
 * bottom manifolds, glowing at `temperatureK` (a radiator's panel temperature; 0 or absent: cool). While moving each panel shows a narrower, shaded face. `x0` is the housing's outer edge, `outward` +1 or −1.
 */
/**
 * How far a folding wing drawn by `drawFoldingWing` reaches out from its housing's outer face (m), `fold` of the way open: its yoke
 * and three panels. 2026-12-12: the flight view's right-click finds a part by its open wing with this, so keep the two in step.
 */
export function foldingWingSpanM(h: number, fold: number): number {
  const f = Math.min(1, Math.max(0, fold));
  if (f <= 0) return 0;
  return Math.min(0.12, h * 0.06) * f + h * 0.9 * Math.sin((f * Math.PI) / 2);
}

export function drawFoldingWing(g: Pen, x0: number, y: number, h: number, outward: number, fold: number, kind: 'solar' | 'radiator', temperatureK = 0): void {
  const f = Math.min(1, Math.max(0, fold));
  if (f <= 0) return;
  const lengthM = h * 0.9;
  const panels = 3;
  const panelM = lengthM / panels;
  const projected = panelM * Math.sin((f * Math.PI) / 2);
  const yoke = Math.min(0.12, h * 0.06) * f;
  g.rect(outward > 0 ? x0 : x0 - yoke, y + h * 0.45, yoke, h * 0.1).fill(PALETTE.metalMid);
  let x = x0 + outward * yoke;
  const frame = Math.min(0.03, panelM * 0.04);
  for (let k = 0; k < panels; k += 1) {
    const left = outward > 0 ? x : x - projected;
    const shadeK = f >= 1 ? 1 : k % 2 === 0 ? 1 : 0.72;
    g.rect(left, y, projected, h).fill(shade(PALETTE.metalLight, shadeK));
    const inner = { x: left + frame, y: y + frame, w: Math.max(0, projected - 2 * frame), h: h - 2 * frame };
    if (kind === 'solar') {
      g.rect(inner.x, inner.y, inner.w, inner.h).fill(shade(PALETTE.solarCell, shadeK));
      const cols = 3;
      const rows = Math.max(4, Math.round(h / 0.22));
      if (lod(1)) {
        for (let r = 0; r < rows; r += 1) g.rect(inner.x, inner.y + (inner.h * (r + 0.5)) / rows, inner.w, inner.h / rows / 2).fill(shade(PALETTE.solarCellLight, shadeK));
        for (let c = 1; c < cols; c += 1) g.rect(inner.x + (inner.w * c) / cols - 0.005, inner.y, 0.01, inner.h).fill(PALETTE.solarGridLine);
      }
      if (lod(2)) for (let r = 1; r < rows; r += 1) g.rect(inner.x, inner.y + (inner.h * r) / rows - 0.004, inner.w, 0.008).fill(PALETTE.solarGridLine);
    } else {
      // A hot panel glows by itself (2026-12-12): marked so it keeps its colour in shadow.
      const panel = (): void => {
        g.rect(inner.x, inner.y, inner.w, inner.h).fill(shade(radiatorGlowColor(temperatureK), shadeK));
        if (lod(1)) {
          const tubes = 5;
          const tube = radiatorTubeColor(temperatureK);
          for (let c = 0; c < tubes; c += 1) g.rect(inner.x + (inner.w * (c + 0.5)) / tubes - 0.008, inner.y, 0.016, inner.h).fill(shade(tube, shadeK));
        }
      };
      if (radiatorGlows(temperatureK)) emissive(panel);
      else panel();
      g.rect(inner.x, inner.y, inner.w, Math.min(0.05, h * 0.03)).fill(PALETTE.copper);
      g.rect(inner.x, inner.y + inner.h - Math.min(0.05, h * 0.03), inner.w, Math.min(0.05, h * 0.03)).fill(PALETTE.copper);
    }
    // The hinge blocks on the panel's far edge.
    if (lod(1) && k < panels - 1) for (const t of [0.2, 0.8]) g.rect((outward > 0 ? left + projected : left) - 0.02, y + h * t - 0.04, 0.04, 0.08).fill(PALETTE.metalDark);
    x += outward * projected;
  }
}

/** An RTG: a dark core with a hot band and warning label, six fins at their true angles (far ones behind), a capped top, mounting feet. */
export function drawRtg(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d * 0.3;
  const bottom = y + h * 0.08;
  const top = y + h * 0.92;
  const finR = d / 2;
  const angles = [-1.47, -1.05, -0.42, 0.42, 1.05, 1.47];
  const fins = (back: boolean): void => {
    for (const theta of angles) {
      if ((Math.abs(theta) > 1) !== back) continue;
      const x0 = sx(cx, r, theta);
      const w = Math.max(0.006, d * 0.03 * Math.cos(theta));
      // The fin's outer edge stays inside the part's width (2026-12-12).
      const x1 = Math.max(cx - finR + w, Math.min(cx + finR - w, sx(cx, finR, theta)));
      g.poly([x0 - w, bottom + h * 0.05, x1 - w, bottom + h * 0.08, x1 + w, top - h * 0.08, x0 + w, top - h * 0.05]).fill(back ? PALETTE.metalBlack : PALETTE.metalDark);
      if (!back && lod(1)) g.poly([x1 - w, bottom + h * 0.08, x1 + w, bottom + h * 0.08, x1 + w, top - h * 0.08, x1 - w, top - h * 0.08]).fill(PALETTE.metalMid);
    }
  };
  fins(true);
  g.rect(cx - r, bottom, 2 * r, top - bottom).fill(PALETTE.metalDark);
  g.rect(cx - r, bottom + (top - bottom) * 0.44, 2 * r, (top - bottom) * 0.12).fill(PALETTE.accentOrange);
  for (const t of [0.2, 0.8]) g.rect(cx - r, bottom + (top - bottom) * t, 2 * r, (top - bottom) * 0.05).fill(PALETTE.metalBlack);
  trefoil(g, cx, bottom + (top - bottom) * 0.7, r * 0.32);
  fins(false);
  g.rect(cx - r * 0.9, top, 1.8 * r, h * 0.05).fill(PALETTE.metalMid);
  g.rect(cx - r * 0.45, top + h * 0.03, 0.9 * r, h * 0.05).fill(PALETTE.metalLight);
  g.rect(cx - r * 1.2, y, r * 2.4, h * 0.08).fill(PALETTE.metalDark);
}

/**
 * A fission reactor, symmetric: full-width bolted flanges at top and bottom (so it sits solidly on whatever it joins), a containment
 * drum with a hazard band, and a central window framed in dark steel showing the control rods, copper and steel, with the core's
 * cyan glow between them; coolant pipes with valves at ±55° and a trefoil on each side.
 */
export function drawReactor(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const flangeH = h * 0.1;
  const bodyY = y + flangeH;
  const bodyTop = y + h - flangeH;
  const span = bodyTop - bodyY;
  g.rect(cx - r, bodyY, d, span).fill(PALETTE.metalMid);
  stringers(g, cx, bodyY, bodyTop, r, r, 10, shade(PALETTE.metalMid, 0.88), d * 0.012, 2);
  hazard(g, cx - r, bodyTop - span * 0.12, d, span * 0.08, span * 0.08);
  // The rod window.
  const winW = d * 0.36;
  const winY = bodyY + span * 0.12;
  const winH = span * 0.68;
  g.rect(cx - winW / 2 - d * 0.03, winY - d * 0.03, winW + d * 0.06, winH + d * 0.06).fill(PALETTE.metalDark);
  g.rect(cx - winW / 2, winY, winW, winH).fill(PALETTE.metalBlack);
  g.rect(cx - winW / 2, winY, winW, winH).fill({ color: PALETTE.accentCyan, alpha: 0.35 });
  const rods = 5;
  for (let k = 0; k < rods; k += 1) {
    const x = cx - winW / 2 + (winW * (k + 0.5)) / rods;
    const rw = (winW / rods) * 0.5;
    const top = winY + winH * (k % 2 === 0 ? 1 : 0.86);
    g.rect(x - rw / 2, winY, rw, top - winY).fill(k % 2 === 0 ? PALETTE.copper : PALETTE.metalLight);
    if (lod(2)) g.rect(x - rw * 0.3, winY, rw * 0.15, top - winY).fill(shade(k % 2 === 0 ? PALETTE.copper : PALETTE.metalLight, 1.3));
  }
  if (lod(2)) {
    for (const [fx, fy] of [[-1, 0], [1, 0], [-1, 1], [1, 1]] as const) g.circle(cx + fx * (winW / 2 + d * 0.015), winY + fy * winH, d * 0.012).fill(PALETTE.bolt);
  }
  for (const k of [-1, 1]) trefoil(g, cx + k * r * 0.62, bodyY + span * 0.36, r * 0.13);
  // Coolant pipes at ±55° with a valve each.
  for (const side of [-1, 1]) {
    const px = sx(cx, r, side * 0.97);
    pipe(g, px, bodyY, bodyTop, r * 0.045, PALETTE.metalBlack, 0);
    g.rect(px - r * 0.07, bodyY + span * 0.6, r * 0.14, span * 0.06).fill(PALETTE.accentOrange);
  }
  grille(g, cx, bodyY + span * 0.05, winW, span * 0.05, 6, PALETTE.metalDark);
  // The flanges, full width, bolted.
  flange(g, cx, y, r, flangeH, PALETTE.metalDark);
  flange(g, cx, y + h - flangeH, r, flangeH, PALETTE.metalDark, true);
}
