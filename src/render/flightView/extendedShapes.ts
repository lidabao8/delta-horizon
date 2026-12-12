import type { Vec2 } from '../../sim/math/vec2';
import { isSideways, type Assembly, type StackPart } from '../../sim/vessel/assemble';
import { magScoopLayout } from '../parts/fusion';
import { foldingWingSpanM } from '../parts/power';
import { leaned, leanOf } from './lean';
import { drawnX, outwardOf } from './vesselGraphic';

/**
 * The open shapes of moving parts (2026-12-12, the user: right-click a radiator by its extended box, not only its base). A solar
 * array's or a radiator's open wing, a magnetic scoop's open ring and a deploying dish reach well past the part's own box, which is
 * all the right-click looked at. Each shape here is a four-cornered outline in drawing metres (x across, the sim's −across; y up the
 * axis), placed exactly as `drawVessel` draws the part: turned a quarter for a part on its side, leaned for a part on a slanted wall.
 * Only side parts move when drawn (a part in a column is drawn folded), so only side parts are listed.
 */
export interface ExtendedShape {
  readonly partId: string;
  readonly corners: readonly [Vec2, Vec2, Vec2, Vec2];
}

/** The open shapes of a vessel's moving parts, `panels` being how far each is out by part id (as the flight frame carries it). */
export function extendedShapes(assembly: Assembly, panels: Readonly<Record<string, number>> | undefined): ExtendedShape[] {
  if (!panels) return [];
  const shapes: ExtendedShape[] = [];
  for (const part of assembly.sideParts) {
    const fold = panels[part.instanceId] ?? 0;
    if (fold <= 0 || part.def.leg) continue;
    // Drawn upright about its own centre first, as `drawVessel` does for a part on its side.
    const sideways = isSideways(part);
    const upright: StackPart = sideways ? { ...part, turns: undefined, bottomM: part.centreM - part.heightM / 2 } : part;
    const box = openBox(upright, outwardOf(part, assembly), fold);
    if (!box) continue;
    const place = placer(assembly, part, sideways);
    const corners: [Vec2, Vec2, Vec2, Vec2] = [
      place({ x: box.x0, y: box.y0 }),
      place({ x: box.x1, y: box.y0 }),
      place({ x: box.x1, y: box.y1 }),
      place({ x: box.x0, y: box.y1 }),
    ];
    shapes.push({ partId: part.instanceId, corners });
  }
  return shapes;
}

/** Whether a drawing point is inside a shape (its outline is convex: a rectangle, maybe turned). */
export function insideShape(shape: ExtendedShape, point: Vec2): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = shape.corners[i]!;
    const b = shape.corners[(i + 1) % 4]!;
    const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
    if (cross === 0) continue;
    const side = Math.sign(cross);
    if (sign === 0) sign = side;
    else if (side !== sign) return false;
  }
  return true;
}

interface Box {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** The box around the open part drawn upright (drawing metres), or null for a part that does not move out. */
function openBox(part: StackPart, outward: -1 | 1, fold: number): Box | null {
  const def = part.def;
  const cx = drawnX(part);
  const y = part.bottomM;
  const h = part.heightM;
  const d = part.diameterM;
  if (def.radiator || def.solar) {
    // `drawFoldingWing` starts at the housing's outer face and runs out from there.
    const face = cx + outward * (d / 2);
    const tip = face + outward * foldingWingSpanM(h, fold);
    return { x0: Math.min(face, tip), x1: Math.max(face, tip), y0: y, y1: y + h };
  }
  if (def.magneticScoop) {
    const layout = magScoopLayout(cx, h, d, outward, fold);
    const hullX = cx - outward * (d / 2);
    const rimX = layout.ringCx + outward * layout.ringRx;
    const cy = y + h / 2;
    return { x0: Math.min(hullX, rimX), x1: Math.max(hullX, rimX), y0: cy - layout.ringRy, y1: cy + layout.ringRy };
  }
  if (def.antenna?.deploys && !def.antenna.relay) {
    // `drawDish`: the dish rises on its mast and opens out as it deploys.
    const f = Math.min(1, Math.max(0, fold));
    const radius = (d / 2) * (0.3 + 0.7 * f);
    const rimY = y + d * (0.12 + 0.34 * f) + radius * 0.5;
    return { x0: cx - radius, x1: cx + radius, y0: y, y1: rimY + radius * 0.55 };
  }
  return null;
}

/** Moves a point of the upright drawing to where the part is drawn: turned a quarter, or leaned on its wall. */
function placer(assembly: Assembly, part: StackPart, sideways: boolean): (point: Vec2) => Vec2 {
  if (sideways) {
    // As `quarterTurned` in vesselGraphic.ts.
    const sign = part.turns === 1 ? 1 : -1;
    const cx = drawnX(part);
    const cy = part.centreM;
    return (point) => ({ x: cx - sign * (point.y - cy), y: cy + sign * (point.x - cx) });
  }
  const lean = leanOf(assembly, part);
  return lean ? (point) => leaned(lean, point) : (point) => point;
}
