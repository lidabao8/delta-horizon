import { PALETTE, shade } from '../palette';
import { tankSkin } from '../tankSkins';
import { band, flange, lod, rivets, type Pen } from './kit';
import { drawTank } from './structure';

/**
 * Fusion milestone part art: frosted cryogenic tank, spherical tank, packed and inflated
 * inflatable sphere, atmospheric intake scoop, magnetic collector ring, and finned cryo-cooler.
 */

const CRYO_BLUE = 0x5db8e6;
const FROST_WASH = 0xdaf0ff;
const FROST_BRIGHT = 0xf2faff;
const COIL_GLOW = 0x4db8ff;

/** Half-chord of a circle of radius `r` at vertical offset `dy` from its center. */
function sphereChord(r: number, dy: number): number {
  return Math.sqrt(Math.max(0, r * r - dy * dy));
}

/** Half-chord of an ellipse of radii (`rx`, `ry`) at vertical offset `dy` from its center. */
function ellipseChord(rx: number, ry: number, dy: number): number {
  if (ry <= 0) return 0;
  const ratio = dy / ry;
  return rx * Math.sqrt(Math.max(0, 1 - ratio * ratio));
}

/**
 * A cryogenic fusion tank: the standard tank body glazed in frost, with uneven rime bands
 * clinging to the cold bulkheads, cyan-blue trim strips on the end rings, and an insulated feed line.
 */
export function drawCryoTank(g: Pen, cx: number, y: number, h: number, d: number, skinId?: string): void {
  drawTank(g, cx, y, h, d, skinId);
  const half = d / 2;
  const ring = Math.min(0.12, h * 0.1);
  const bodyY = y + ring;
  const bodyH = Math.max(0, h - 2 * ring);
  g.rect(cx - half, bodyY, d, bodyH).fill({ color: FROST_WASH, alpha: 0.34 });
  const frostH = Math.min(bodyH * 0.3, Math.max(0.14, d * 0.22));
  if (frostH > 0) {
    const top = bodyY + bodyH;
    g.poly([
      cx - half, top,
      cx + half, top,
      cx + half, top - frostH * 0.72,
      cx + half * 0.42, top - frostH * 1.0,
      cx - half * 0.08, top - frostH * 0.58,
      cx - half * 0.56, top - frostH * 0.92,
      cx - half, top - frostH * 0.65,
    ]).fill({ color: FROST_BRIGHT, alpha: 0.56 });
    g.poly([
      cx - half, bodyY,
      cx + half, bodyY,
      cx + half, bodyY + frostH * 0.55,
      cx + half * 0.35, bodyY + frostH * 0.88,
      cx - half * 0.15, bodyY + frostH * 0.48,
      cx - half * 0.62, bodyY + frostH * 0.8,
      cx - half, bodyY + frostH * 0.52,
    ]).fill({ color: FROST_BRIGHT, alpha: 0.5 });
  }
  const trim = Math.min(0.05, ring * 0.45);
  g.rect(cx - half, bodyY - trim, d, trim).fill(CRYO_BLUE);
  g.rect(cx - half, bodyY + bodyH, d, trim).fill(CRYO_BLUE);
  if (lod(1) && bodyH > 0.15) {
    const pipeW = Math.min(0.08, d * 0.055);
    const pipeX = cx + half * 0.62;
    g.rect(pipeX - pipeW / 2, bodyY, pipeW, bodyH).fill(0x9cb3c9);
    g.rect(pipeX - pipeW * 0.2, bodyY, pipeW * 0.35, bodyH).fill(FROST_BRIGHT);
    for (const t of [0.25, 0.75]) {
      g.rect(pipeX - pipeW * 0.85, bodyY + bodyH * t - pipeW * 0.35, pipeW * 1.7, pipeW * 0.7).fill(PALETTE.metalDark);
    }
    g.rect(cx - half * 0.74, bodyY + bodyH * 0.18, d * 0.06, bodyH * 0.64).fill({ color: 0xffffff, alpha: 0.36 });
  }
  if (lod(2) && frostH > 0.08) {
    const crystal = Math.min(0.05, d * 0.03);
    for (const [kx, ky] of [[-0.55, 0.82], [0.22, 0.76], [-0.24, 0.2], [0.46, 0.26]] as const) {
      const px = cx + half * kx;
      const py = bodyY + bodyH * ky;
      g.poly([px, py + crystal, px + crystal * 0.7, py, px, py - crystal, px - crystal * 0.7, py]).fill({ color: 0xffffff, alpha: 0.65 });
    }
  }
}

/**
 * A rigid spherical fusion tank: circular pressure vessel nestled between compact polar
 * mounting collars, with spherical shading, an equatorial girth belt, and meridian gore seams.
 */
/** Which faces of a part have a neighbour joined to them, in the part's own drawing frame (left is the drawing's −x). */
export interface JoinedFaces {
  readonly top: boolean;
  readonly bottom: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

const NO_FACES: JoinedFaces = { top: false, bottom: false, left: false, right: false };

/**
 * A spherical tank. It has a connector collar only where a part is joined to it (2026-12-04): none on its own, top and
 * bottom collars when stacked, and a side collar where it hangs from or holds a part on its side.
 */
export function drawSphereTank(g: Pen, cx: number, y: number, h: number, d: number, skinId?: string, joined: JoinedFaces = NO_FACES): void {
  const r = Math.min(d, h) / 2;
  const cy = y + h / 2;
  const skin = tankSkin(skinId);
  const collarHalf = r * 0.46;
  const collarH = r * 0.18;
  if (joined.bottom) {
    band(g, cx, y, y + collarH, collarHalf, collarHalf * 0.84, skin.band);
    band(g, cx, y, y + collarH * 0.28, collarHalf, collarHalf * 0.95, PALETTE.metalDark);
  }
  if (joined.top) {
    band(g, cx, y + h - collarH, y + h, collarHalf * 0.84, collarHalf, skin.band);
    band(g, cx, y + h - collarH * 0.28, y + h, collarHalf * 0.95, collarHalf, PALETTE.metalDark);
  }
  for (const [on, side] of [[joined.left, -1], [joined.right, 1]] as const) {
    if (!on) continue;
    const outer = cx + side * r;
    const inner = cx + side * (r - collarH);
    g.rect(Math.min(outer, inner), cy - collarHalf, collarH, 2 * collarHalf).fill(skin.band);
    g.rect(side > 0 ? outer - collarH * 0.28 : outer, cy - collarHalf, collarH * 0.28, 2 * collarHalf).fill(PALETTE.metalDark);
  }
  g.circle(cx, cy, r).fill(shade(skin.body, 0.82));
  g.circle(cx, cy, r * 0.95).fill(skin.body);
  g.circle(cx, cy, r * 0.95).fill({ color: FROST_WASH, alpha: 0.22 });
  g.ellipse(cx - r * 0.26, cy + r * 0.26, r * 0.34, r * 0.22).fill({ color: 0xffffff, alpha: 0.26 });
  if (lod(1)) {
    const seamW = Math.max(0.014, r * 0.015);
    const seamColor = shade(skin.body, 0.74);
    for (const k of [0.44, 0.78]) g.ellipse(cx, cy, r * k, r * 0.985).stroke({ color: seamColor, width: seamW });
    const bossHalf = r * 0.24;
    const bossH = Math.max(0.03, r * 0.045);
    // Polar plates only where a collar joins a part.
    if (joined.top) g.rect(cx - bossHalf, cy + r * 0.91, 2 * bossHalf, bossH).fill(PALETTE.metalMid);
    if (joined.bottom) g.rect(cx - bossHalf, cy - r * 0.91 - bossH, 2 * bossHalf, bossH).fill(PALETTE.metalMid);
  }
  const beltH = Math.max(0.06, r * 0.11);
  const beltHalf = sphereChord(r, beltH / 2);
  g.rect(cx - beltHalf, cy - beltH / 2, 2 * beltHalf, beltH).fill(skin.band);
  const stripeH = beltH * 0.36;
  const stripeHalf = sphereChord(r, stripeH / 2);
  g.rect(cx - stripeHalf, cy - stripeH / 2, 2 * stripeHalf, stripeH).fill(CRYO_BLUE);
  rivets(g, cx, cy, beltHalf * 0.9, Math.min(0.025, r * 0.018), PALETTE.bolt, Math.max(0.14, r * 0.14), 2);
}

/**
 * An inflatable fusion sphere: drawn as a compact pleated fabric bundle strapped to a rigid
 * mounting collar while packed, and as a pale woven-restraint sphere once inflated.
 */
export function drawInflatableTank(g: Pen, cx: number, y: number, h: number, d: number, inflated: boolean, unfold = 1): void {
  if (inflated) {
    const u = Math.max(0, Math.min(1, unfold));
    const r = Math.min(d, h) / 2;
    const rx = r + (d / 2 - r) * (1 - u);
    const ry = r + (h / 2 - r) * (1 - u);
    const cy = y + h / 2;
    const hubHalf = Math.min(0.625, rx * 0.35 + (d / 2 - rx * 0.35) * (1 - u) * 0.65);
    const hubH = Math.min(0.32, ry * 0.16 + (h * 0.22 - ry * 0.16) * (1 - u));
    band(g, cx, y, y + hubH, hubHalf, hubHalf * 0.86, PALETTE.metalDark);
    band(g, cx, y, y + hubH * 0.35, hubHalf, hubHalf * 0.95, PALETTE.metalMid);
    // A settled sphere (rx === ry) is a true circle, as before; only the in-between frames are ellipses.
    const blob = (k: number): Pen => (rx === ry ? g.circle(cx, cy, rx * k) : g.ellipse(cx, cy, rx * k, ry * k));
    blob(1).fill(0xc4d5e3);
    blob(0.96).fill(0xe6eff6);
    blob(0.96).fill({ color: FROST_WASH, alpha: 0.18 });
    g.ellipse(cx - rx * 0.28, cy + ry * 0.28, rx * 0.38, ry * 0.24).fill({ color: 0xffffff, alpha: 0.34 });
    if (lod(1)) {
      const ribW = Math.max(0.016, r * 0.012);
      const ribAlpha = 0.35 + 0.65 * u;
      for (const k of [0.32, 0.64, 0.87]) g.ellipse(cx, cy, rx * k, ry * 0.985).stroke({ color: 0x9ab0c4, width: ribW, alpha: ribAlpha });
    }
    const bandH = Math.max(0.05, ry * 0.045);
    for (const ky of [-0.46, 0, 0.46]) {
      const dy = ry * ky;
      const chord = ellipseChord(rx, ry, Math.abs(dy) + bandH / 2);
      g.rect(cx - chord, cy + dy - bandH / 2, 2 * chord, bandH).fill(ky === 0 ? 0x8ea4b8 : 0xa9bccd);
    }
    const eqH = bandH * 0.45;
    const eqHalf = ellipseChord(rx, ry, eqH / 2);
    g.rect(cx - eqHalf, cy - eqH / 2, 2 * eqHalf, eqH).fill(CRYO_BLUE);
    if (u < 1) {
      const creaseAlpha = (1 - u) * 0.6;
      if (creaseAlpha > 0.02) {
        const creaseH = Math.max(0.025, ry * 0.045);
        for (const ky of [-0.32, 0.28]) {
          const dy = ry * ky;
          const chord = ellipseChord(rx * 0.94, ry * 0.94, Math.abs(dy) + creaseH / 2);
          if (chord > 0) g.rect(cx - chord, cy + dy - creaseH / 2, 2 * chord, creaseH).fill({ color: 0x8e9fae, alpha: creaseAlpha });
        }
      }
      const strapAlpha = Math.max(0, 1 - u * 1.6);
      if (strapAlpha > 0.02) {
        const strapW = Math.max(0.04, rx * 0.14);
        const spread = 0.42 + u * 0.45;
        for (const s of [-spread, spread]) {
          g.rect(cx + rx * s - strapW / 2, y + hubH * 0.8, strapW, ry * 1.35).fill({ color: PALETTE.metalDark, alpha: strapAlpha });
        }
      }
    }
    if (lod(2) && u > 0.5) {
      const patchR = Math.max(0.04, r * 0.025);
      for (const kx of [-0.64, -0.32, 0.32, 0.64]) g.circle(cx + rx * kx, cy, patchR).fill(0x7c93a8);
    }
    return;
  }
  const half = d / 2;
  const collarH = h * 0.22;
  const radius = Math.min(d, h) * 0.1;
  g.rect(cx - half, y, d, collarH).fill(PALETTE.metalDark);
  g.rect(cx - half, y + collarH * 0.68, d, collarH * 0.24).fill(CRYO_BLUE);
  rivets(g, cx, y + collarH * 0.36, half * 0.9, Math.min(0.02, d * 0.02), PALETTE.bolt, 0.16, 1);
  g.roundRect(cx - half * 0.98, y + h * 0.21, d * 0.98, h * 0.27, radius).fill(0xd4e0ea);
  g.roundRect(cx - half * 0.93, y + h * 0.44, d * 0.93, h * 0.27, radius).fill(0xe4edf4);
  g.roundRect(cx - half * 0.84, y + h * 0.67, d * 0.84, h * 0.24, radius).fill(0xdbe6ef);
  for (const t of [0.45, 0.68]) g.rect(cx - half * 0.88, y + h * t, d * 0.88, h * 0.035).fill(0x8e9fae);
  const strapW = Math.max(0.04, d * 0.075);
  for (const s of [-0.42, 0.42]) g.rect(cx + half * s - strapW / 2, y + h * 0.2, strapW, h * 0.71).fill(PALETTE.metalDark);
  g.rect(cx - half * 0.94, y + h * 0.53, d * 0.94, h * 0.065).fill(PALETTE.metalDark);
  if (lod(1)) {
    for (const s of [-0.42, 0.42]) g.rect(cx + half * s - strapW * 0.7, y + h * 0.52, strapW * 1.4, h * 0.085).fill(PALETTE.accentAmber);
  }
  g.rect(cx - half * 0.36, y + h * 0.9, d * 0.36, h * 0.1).fill(PALETTE.metalMid);
}

/**
 * An atmospheric scoop: a heat-resistant flared intake cowl opening upward into a dark
 * compressor throat with a central supersonic diffuser cone and a cryogenic separator collar.
 */
export function drawAtmoScoop(g: Pen, cx: number, y: number, h: number, d: number): void {
  const half = d / 2;
  const waist = half * 0.84;
  band(g, cx, y, y + h * 0.42, half, waist, PALETTE.metalMid);
  flange(g, cx, y, half, Math.min(0.11, h * 0.1), PALETTE.metalDark);
  band(g, cx, y + h * 0.22, y + h * 0.3, half * 0.92, half * 0.89, CRYO_BLUE);
  band(g, cx, y + h * 0.42, y + h * 0.92, waist, half, 0x58626e);
  band(g, cx, y + h * 0.44, y + h * 0.9, waist * 0.62, half * 0.66, 0x737f8e);
  band(g, cx, y + h * 0.86, y + h * 0.94, half * 0.97, half, PALETTE.metalDark);
  // The intake mouth, its outline kept inside the part's top (2026-12-12).
  const rimW = Math.max(0.02, d * 0.022);
  const mouthRy = Math.min(h * 0.11, h * 0.12 - rimW / 2);
  g.ellipse(cx, y + h * 0.88, half * 0.86, mouthRy).fill(PALETTE.metalBlack);
  g.ellipse(cx, y + h * 0.88, half * 0.86, mouthRy).stroke({ color: PALETTE.metalLight, width: rimW });
  if (lod(1)) {
    const vaneW = Math.max(0.02, d * 0.02);
    for (const k of [-0.62, -0.3, 0.3, 0.62]) {
      g.rect(cx + half * k - vaneW / 2, y + h * 0.79, vaneW, h * 0.14).fill(PALETTE.metalDark);
    }
  }
  g.poly([cx - half * 0.32, y + h * 0.78, cx, y + h * 0.78, cx, y + h]).fill(PALETTE.metalLight);
  g.poly([cx, y + h * 0.78, cx + half * 0.32, y + h * 0.78, cx, y + h]).fill(PALETTE.metalMid);
  g.poly([cx - half * 0.1, y + h * 0.93, cx + half * 0.1, y + h * 0.93, cx, y + h]).fill(PALETTE.copper);
  rivets(g, cx, y + h * 0.05, half * 0.9, Math.min(0.025, d * 0.015), PALETTE.bolt, 0.18, 2);
}

/** Interpolated geometry for a magnetic scoop between stowed (`unfold = 0`) and deployed (`unfold = 1`). */
export interface MagScoopLayout {
  readonly unfold: number;
  readonly ease: number;
  readonly ringCx: number;
  readonly ringRx: number;
  readonly ringRy: number;
  readonly ringThick: number;
  readonly netRings: readonly number[];
  readonly spokes: number;
  readonly glowAlpha: number;
}

/** Pure layout helper for `drawMagneticScoop` at any `unfold` in `[0, 1]`. */
export function magScoopLayout(cx: number, h: number, d: number, outward: number, unfold = 0): MagScoopLayout {
  const u = Math.max(0, Math.min(1, unfold));
  const ease = u * u * (3 - 2 * u);
  const span = Math.max(h, d * 3);
  // Stowed, the ring and the clamp on its outer edge stay inside the part's width (2026-12-12: was d * 0.34).
  const stowedRx = d * 0.32;
  const stowedRy = h * 0.44;
  const deployedRx = span * 3.2;
  const deployedRy = span * 3.8;
  const ringRx = stowedRx + (deployedRx - stowedRx) * ease;
  const ringRy = stowedRy + (deployedRy - stowedRy) * ease;
  const stowedCx = cx + outward * (d * 0.08);
  const deployedCx = cx + outward * (d * 0.15 + deployedRx);
  const ringCx = stowedCx + (deployedCx - stowedCx) * ease;
  const stowedThick = Math.min(d * 0.16, h * 0.075);
  const ringThick = stowedThick * (1 + 0.6 * ease);
  const netRings = u > 0.05 ? [0.76, 0.52, 0.28] : [];
  const spokes = u > 0.05 ? 8 : 0;
  const glowAlpha = 0.14 + 0.12 * ease;
  return { unfold: u, ease, ringCx, ringRx, ringRy, ringThick, netRings, spokes, glowAlpha };
}

/**
 * A side-mounted magnetic scoop: an open superconducting collector ring held off the hull
 * by a mounting rail and support arms. At `unfold = 0` it sits stowed against the hull;
 * toward `unfold = 1` it spreads into a large net of concentric field coils.
 */
export function drawMagneticScoop(g: Pen, cx: number, y: number, h: number, d: number, outward: number, unfold = 0): void {
  const half = d / 2;
  const cy = y + h / 2;
  const hullX = cx - outward * half;
  const railW = d * 0.2;
  const railX = outward > 0 ? hullX : hullX - railW;
  g.rect(railX, y + h * 0.14, railW, h * 0.72).fill(PALETTE.metalDark);
  g.rect(outward > 0 ? hullX + railW * 0.3 : hullX - railW * 0.7, y + h * 0.18, railW * 0.4, h * 0.64).fill(PALETTE.metalMid);
  const layout = magScoopLayout(cx, h, d, outward, unfold);
  const { ease, ringCx, ringRx, ringRy, ringThick, netRings, spokes, glowAlpha } = layout;
  const fromX = hullX + outward * railW * 0.6;
  const armW = Math.max(0.025, d * 0.07);
  for (const dir of [-1, 1]) {
    const armY = cy + dir * ringRy * 0.82;
    const armX = ringCx - outward * ringRx * 0.45 * ease;
    g.moveTo(fromX, cy + dir * h * 0.28).lineTo(armX, armY).stroke({ color: PALETTE.metalMid, width: armW });
  }
  if (layout.unfold > 0.05) {
    const innerRimX = ringCx - outward * ringRx;
    g.moveTo(fromX, cy).lineTo(innerRimX, cy).stroke({ color: PALETTE.metalMid, width: armW * 1.15, alpha: ease });
  }
  const innerRx = Math.max(0.01, ringRx - ringThick * 0.4);
  const innerRy = Math.max(0.01, ringRy - ringThick * 0.4);
  g.ellipse(ringCx, cy, innerRx, innerRy).fill({ color: COIL_GLOW, alpha: glowAlpha });
  if (lod(1)) {
    g.ellipse(ringCx, cy, innerRx * 0.68, innerRy * 0.72).stroke({ color: 0x8ad8ff, width: Math.max(0.01, d * 0.022), alpha: 0.45 });
  }
  if (spokes > 0) {
    const innerK = netRings[netRings.length - 1] ?? 0.28;
    const spokeW = Math.max(0.015, ringThick * 0.28);
    for (let i = 0; i < spokes; i += 1) {
      const a = (i * 2 * Math.PI) / spokes;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      g.moveTo(ringCx + innerRx * innerK * ca, cy + innerRy * innerK * sa)
        .lineTo(ringCx + ringRx * ca, cy + ringRy * sa)
        .stroke({ color: PALETTE.metalMid, width: spokeW, alpha: 0.85 * ease });
    }
  }
  for (const k of netRings) {
    g.ellipse(ringCx, cy, ringRx * k, ringRy * k).stroke({ color: PALETTE.metalDark, width: ringThick * 0.55, alpha: 0.9 * ease });
    g.ellipse(ringCx, cy, ringRx * k, ringRy * k).stroke({ color: COIL_GLOW, width: ringThick * 0.22, alpha: 0.85 * ease });
  }
  g.ellipse(ringCx, cy, ringRx, ringRy).stroke({ color: PALETTE.metalDark, width: ringThick });
  g.ellipse(ringCx, cy, ringRx, ringRy).stroke({ color: PALETTE.metalLight, width: ringThick * 0.56 });
  g.ellipse(ringCx, cy, ringRx, ringRy).stroke({ color: COIL_GLOW, width: ringThick * 0.24 });
  const clamp = Math.max(0.04, ringThick * 1.15);
  const nodes: [number, number][] = [
    [ringCx, cy + ringRy],
    [ringCx, cy - ringRy],
    [ringCx + outward * ringRx, cy],
  ];
  if (layout.unfold > 0.2) {
    nodes.push([ringCx - outward * ringRx, cy]);
    if (lod(1)) {
      const diag = Math.SQRT1_2;
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) nodes.push([ringCx + sx * ringRx * diag, cy + sy * ringRy * diag]);
      }
    }
  }
  for (const [px, py] of nodes) {
    g.rect(px - clamp / 2, py - clamp / 2, clamp, clamp).fill(PALETTE.copper);
    if (lod(1)) g.circle(px, py, clamp * 0.24).fill(0x9be6ff);
  }
  if (lod(2)) {
    for (const t of [0.22, 0.5, 0.78]) g.circle(railX + railW / 2, y + h * t, d * 0.035).fill(PALETTE.bolt);
  }
}

/**
 * A side-mounted cryo-cooler: an insulated refrigeration box flush against the hull with
 * an array of outward-facing metallic heat-rejection fins.
 */
export function drawCryoCooler(g: Pen, cx: number, y: number, h: number, d: number, outward: number): void {
  const half = d / 2;
  const hullX = cx - outward * half;
  const spanX = (fromHull: number, width: number): number => (outward > 0 ? hullX + fromHull : hullX - fromHull - width);
  const boxW = d * 0.58;
  const finW = d - boxW;
  g.rect(spanX(0, boxW), y, boxW, h).fill(0xd5e3ee);
  g.rect(spanX(0, d * 0.1), y, d * 0.1, h).fill(PALETTE.metalMid);
  const capH = h * 0.09;
  g.rect(spanX(0, boxW), y, boxW, capH).fill(PALETTE.metalDark);
  g.rect(spanX(0, boxW), y + h - capH, boxW, capH).fill(PALETTE.metalDark);
  g.rect(spanX(d * 0.1, boxW - d * 0.1), y + h * 0.44, boxW - d * 0.1, h * 0.12).fill(CRYO_BLUE);
  if (lod(1)) {
    const insetW = boxW * 0.52;
    g.rect(spanX(d * 0.18, insetW), y + h * 0.17, insetW, h * 0.2).fill(0x9eb4c7);
    g.rect(spanX(d * 0.18, insetW), y + h * 0.63, insetW, h * 0.2).fill(0x9eb4c7);
  }
  if (lod(2)) {
    g.circle(spanX(boxW * 0.62, 0), y + h * 0.5, Math.min(d, h) * 0.045).fill(0x9be6ff);
    for (const at of [y + capH * 0.5, y + h - capH * 0.5]) g.circle(spanX(boxW * 0.5, 0), at, d * 0.035).fill(PALETTE.bolt);
  }
  g.rect(spanX(boxW, finW * 0.3), y + h * 0.08, finW * 0.3, h * 0.84).fill(PALETTE.metalBlack);
  const fins = 8;
  const spanY = h * 0.8;
  const step = spanY / fins;
  const finH = step * 0.52;
  for (let i = 0; i < fins; i += 1) {
    const fy = y + h * 0.1 + step * i + (step - finH) / 2;
    g.rect(spanX(boxW, finW), fy, finW, finH).fill(PALETTE.metalLight);
    if (lod(1)) g.rect(spanX(boxW, finW), fy, finW, finH * 0.35).fill(PALETTE.metalMid);
  }
}
