import { Container, Graphics } from 'pixi.js';
import type { Vec2 } from '../../sim/math/vec2';
import type { Assembly, StackPart } from '../../sim/vessel/assemble';
import { drawVessel, drawnX } from '../flightView/vesselGraphic';

const MIN_ZOOM = 8;
const MAX_ZOOM = 160;
const GRID_COLOR = 0x1c2a3f;
const GRID_MAJOR_COLOR = 0x2a3d5c;
const SELECT_COLOR = 0x6fb3ff;
const HANDLE_PX = 7;

export type BuilderHandle = 'length' | 'diameter';

/** Which column: the core (null), or the side column held by this radial decoupler. */
export type ColumnKey = string | null;

/** Where a dragged part would go. */
export type DropTarget =
  /** Into a column at a gap (0 is above its top part), shown as a bar at height `y` across the column at `x`. */
  | { readonly kind: 'column'; readonly column: ColumnKey; readonly index: number; readonly x: number; readonly y: number; readonly halfWidth: number }
  /** A side part onto the side of a tank or capsule, `alongM` below its top; shown at (`x`, `y`). */
  | { readonly kind: 'side'; readonly parentId: string; readonly node: 'left' | 'right'; readonly alongM: number; readonly x: number; readonly y: number };

/** Centre of mass full and empty, and the first stage's centre of thrust, in drawing metres. */
export interface BuilderMarkers {
  readonly comFull: Vec2;
  readonly comEmpty: Vec2;
  /** At the base of the stage's engines; `warning` when its thrust would turn the rocket. */
  readonly thrust: { readonly at: Vec2; readonly warning: boolean } | null;
}

export interface BuilderFrame {
  readonly assembly: Assembly;
  readonly selectedId: string | null;
  /** Whether the selected part can be resized, so handles are shown. */
  readonly selectedIsTank: boolean;
  /** Where a dragged part would drop, or null. */
  readonly dropTarget: DropTarget | null;
  /** A part being dragged, drawn at the cursor, with the position of its centre in metres. */
  readonly ghost: { readonly assembly: Assembly; readonly at: Vec2 } | null;
  readonly markers: BuilderMarkers | null;
  readonly screenWidth: number;
  readonly screenHeight: number;
}

/** How far beyond a part's side a side part can be dropped onto it (m). */
const SIDE_REACH_M = 1.2;
/** Side parts snap to this along their parent (m). */
export const SIDE_SNAP_M = 0.1;
const MARKER_COLOR = 0xf2c14e;
const WARNING_COLOR = 0xe2584d;

/** The column key of each of an assembly's columns: the core, then the radial decoupler holding each side column. */
export function columnKeys(assembly: Assembly): ColumnKey[] {
  const byId = new Map(assembly.allParts.map((part) => [part.instanceId, part]));
  return assembly.columns.map((column, index) => {
    if (index === 0) return null;
    const held = column.find((part) => part.parentId !== null && byId.get(part.parentId)?.def.radialDecoupler);
    return held?.parentId ?? null;
  });
}

/**
 * The builder view: a metre grid with the rocket standing on it, base at the
 * origin. It also answers questions about what is under the cursor, since
 * it is the one that knows where everything is drawn. Drawing x is the sim's
 * across negated: the sim's left is the screen's left with the nose up.
 */
export class BuilderView {
  readonly container = new Container();
  private readonly grid = new Graphics();
  private readonly world = new Container();
  private readonly hull = new Graphics();
  private readonly overlay = new Graphics();
  private readonly ghost = new Graphics();
  private drawn: Assembly | null = null;
  private ghostDrawn: Assembly | null = null;
  private zoom = 40;
  private pan: Vec2 = { x: 0, y: 0 };
  private origin: Vec2 = { x: 0, y: 0 };

  constructor() {
    this.world.addChild(this.hull, this.ghost, this.overlay);
    this.container.addChild(this.grid, this.world);
  }

  /** Chooses a zoom and position that show the whole rocket. */
  fit(assembly: Assembly, screenHeight: number): void {
    const usableHeight = screenHeight * 0.72;
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, usableHeight / Math.max(assembly.heightM - assembly.lowestM, 4)));
    this.pan = { x: 0, y: 0 };
  }

  zoomBy(wheelDeltaY: number): void {
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * Math.exp(-wheelDeltaY * 0.0015)));
  }

  panBy(dxPx: number, dyPx: number): void {
    this.pan = { x: this.pan.x + dxPx, y: this.pan.y + dyPx };
  }

  /** Converts a screen position to drawing metres: x across from the core's axis, y up from its base. */
  toMetres(screenX: number, screenY: number): Vec2 {
    return { x: (screenX - this.origin.x) / this.zoom, y: (this.origin.y - screenY) / this.zoom };
  }

  /** The part under a point (metres), with a little slack so narrow parts are easy to hit. */
  partAt(assembly: Assembly, point: Vec2): StackPart | null {
    const slackM = 6 / this.zoom;
    // Side parts first: they are small and sit against bigger ones.
    for (const part of [...assembly.sideParts, ...assembly.allParts.filter((p) => p.column >= 0)]) {
      const halfWidth = part.diameterM / 2 + slackM;
      if (point.y >= part.bottomM && point.y < part.bottomM + part.heightM && Math.abs(point.x - drawnX(part)) <= halfWidth) {
        return part;
      }
    }
    return null;
  }

  /** The resize handle of `part` under a point, if any. */
  handleAt(part: StackPart, point: Vec2): BuilderHandle | null {
    const reach = (HANDLE_PX + 5) / this.zoom;
    const x = point.x - drawnX(part);
    const top = part.bottomM + part.heightM;
    if (Math.abs(x) <= reach && Math.abs(point.y - top) <= reach) return 'length';
    if (Math.abs(x - part.diameterM / 2) <= reach && Math.abs(point.y - part.centreM) <= reach) return 'diameter';
    return null;
  }

  /**
   * Where a main part dropped at `point` would go: the gap nearest the cursor
   * in the column nearest it across, or the outer face of a radial decoupler
   * whose side column is still empty.
   */
  columnTargetAt(assembly: Assembly, point: Vec2): DropTarget {
    const keys = columnKeys(assembly);
    let best: DropTarget | null = null;
    let bestDistance = Infinity;
    const consider = (target: DropTarget) => {
      const distance = Math.hypot((point.x - target.x) * 1.5, point.y - target.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = target;
      }
    };
    assembly.columns.forEach((column, columnIndex) => {
      const x = drawnX(column[0]!);
      const halfWidth = Math.max(...column.map((part) => part.diameterM)) / 2 + 0.4;
      column.forEach((part, index) => consider({ kind: 'column', column: keys[columnIndex]!, index, x, y: part.bottomM + part.heightM, halfWidth }));
      consider({ kind: 'column', column: keys[columnIndex]!, index: column.length, x, y: column.at(-1)!.bottomM, halfWidth });
    });
    const held = new Set(keys);
    for (const part of assembly.sideParts) {
      if (!part.def.radialDecoupler || held.has(part.instanceId)) continue;
      const outward = Math.sign(-drawnX(part)) || 1;
      consider({ kind: 'column', column: part.instanceId, index: 0, x: drawnX(part) - outward * 0.8, y: part.centreM, halfWidth: 0.6 });
    }
    return best!;
  }

  /** Where a side part dropped at `point` would go: beside a tank or the capsule, at the cursor's height. */
  sideTargetAt(assembly: Assembly, point: Vec2): DropTarget | null {
    let best: DropTarget | null = null;
    let bestDistance = Infinity;
    for (const part of assembly.allParts) {
      if (!(part.def.tank || part.def.command)) continue;
      const top = part.bottomM + part.heightM;
      if (point.y < part.bottomM || point.y > top) continue;
      const fromAxis = point.x - drawnX(part);
      const beyond = Math.abs(fromAxis) - part.diameterM / 2;
      if (beyond < -part.diameterM / 4 || beyond > SIDE_REACH_M || beyond >= bestDistance) continue;
      bestDistance = beyond;
      const alongM = Math.min(part.heightM, Math.max(0, Math.round((top - point.y) / SIDE_SNAP_M) * SIDE_SNAP_M));
      // Drawing −x is the sim's left.
      const node = fromAxis < 0 ? 'left' : 'right';
      best = { kind: 'side', parentId: part.instanceId, node, alongM, x: drawnX(part) + Math.sign(fromAxis || 1) * (part.diameterM / 2), y: top - alongM };
    }
    return best;
  }

  update(frame: BuilderFrame): void {
    // The rocket stands left of centre, leaving room for the side panel.
    this.origin = {
      x: frame.screenWidth * 0.38 + this.pan.x,
      y: frame.screenHeight * 0.86 + this.pan.y,
    };
    this.world.position.set(this.origin.x, this.origin.y);
    this.world.scale.set(this.zoom, -this.zoom);

    this.drawGrid(frame.screenWidth, frame.screenHeight);
    if (this.drawn !== frame.assembly) {
      drawVessel(this.hull, frame.assembly);
      this.drawn = frame.assembly;
    }

    const px = 1 / this.zoom;
    const g = this.overlay;
    g.clear();

    const selected = frame.assembly.allParts.find((part) => part.instanceId === frame.selectedId);
    if (selected) {
      const half = selected.diameterM / 2;
      const cx = drawnX(selected);
      g.rect(cx - half - 2 * px, selected.bottomM - 2 * px, selected.diameterM + 4 * px, selected.heightM + 4 * px).stroke({
        width: 2 * px,
        color: SELECT_COLOR,
      });
      if (frame.selectedIsTank) {
        const size = HANDLE_PX * px;
        for (const [x, y] of [
          [cx, selected.bottomM + selected.heightM],
          [cx + half, selected.centreM],
        ] as const) {
          g.rect(x - size, y - size, 2 * size, 2 * size).fill(SELECT_COLOR).stroke({ width: 1.5 * px, color: 0x0b0f17 });
        }
      }
    }

    const target = frame.dropTarget;
    if (target?.kind === 'column') {
      const { x, y, halfWidth: half } = target;
      g.rect(x - half, y - 2 * px, 2 * half, 4 * px).fill(0xf2c14e);
      g.poly([x - half - 10 * px, y + 6 * px, x - half, y, x - half - 10 * px, y - 6 * px]).fill(0xf2c14e);
      g.poly([x + half + 10 * px, y + 6 * px, x + half, y, x + half + 10 * px, y - 6 * px]).fill(0xf2c14e);
    } else if (target?.kind === 'side') {
      g.circle(target.x, target.y, 6 * px).fill(0xf2c14e);
      g.rect(target.x - 12 * px, target.y - 1.5 * px, 24 * px, 3 * px).fill(0xf2c14e);
    }

    if (frame.markers) this.drawMarkers(g, frame.markers, px);

    if (frame.ghost) {
      if (this.ghostDrawn !== frame.ghost.assembly) {
        drawVessel(this.ghost, frame.ghost.assembly);
        this.ghostDrawn = frame.ghost.assembly;
      }
      this.ghost.visible = true;
      this.ghost.alpha = 0.7;
      this.ghost.position.set(frame.ghost.at.x, frame.ghost.at.y - frame.ghost.assembly.heightM / 2);
    } else {
      this.ghost.visible = false;
    }
  }

  /** Centre of mass full (filled) and empty (hollow), and the centre of thrust (a downward triangle). */
  private drawMarkers(g: Graphics, markers: BuilderMarkers, px: number): void {
    const r = 9 * px;
    const outline = { width: 2 * px, color: 0x0b0f17 };
    g.circle(markers.comEmpty.x, markers.comEmpty.y, r).stroke({ width: 3 * px, color: MARKER_COLOR });
    g.circle(markers.comFull.x, markers.comFull.y, r).fill(MARKER_COLOR).stroke(outline);
    // Quartered, like the usual centre-of-mass symbol.
    g.moveTo(markers.comFull.x - r, markers.comFull.y).lineTo(markers.comFull.x + r, markers.comFull.y).stroke(outline);
    g.moveTo(markers.comFull.x, markers.comFull.y - r).lineTo(markers.comFull.x, markers.comFull.y + r).stroke(outline);
    if (markers.thrust) {
      const { at, warning } = markers.thrust;
      const color = warning ? WARNING_COLOR : 0x6fd38a;
      g.poly([at.x - r, at.y, at.x + r, at.y, at.x, at.y - 1.6 * r]).fill(color).stroke(outline);
      // The line of thrust, up through the rocket.
      g.rect(at.x - px, at.y, 2 * px, 4).fill({ color, alpha: 0.6 });
    }
  }

  private drawGrid(width: number, height: number): void {
    const g = this.grid;
    g.clear();
    // One line per metre, or per five when zoomed far out.
    const stepM = this.zoom >= 18 ? 1 : 5;
    const stepPx = stepM * this.zoom;
    const firstX = this.origin.x - Math.ceil(this.origin.x / stepPx) * stepPx;
    for (let x = firstX, i = Math.round((firstX - this.origin.x) / stepPx); x <= width; x += stepPx, i += 1) {
      g.rect(Math.round(x), 0, 1, height).fill(i % 5 === 0 ? GRID_MAJOR_COLOR : GRID_COLOR);
    }
    const firstY = this.origin.y - Math.ceil(this.origin.y / stepPx) * stepPx;
    for (let y = firstY, i = Math.round((firstY - this.origin.y) / stepPx); y <= height; y += stepPx, i += 1) {
      g.rect(0, Math.round(y), width, 1).fill(i % 5 === 0 ? GRID_MAJOR_COLOR : GRID_COLOR);
    }
    // The floor the rocket stands on.
    g.rect(0, Math.round(this.origin.y), width, 2).fill(0x4a5f80);
  }
}
