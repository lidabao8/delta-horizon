import { Container, Graphics } from 'pixi.js';
import type { Vec2 } from '../../sim/math/vec2';
import type { Assembly, StackPart } from '../../sim/vessel/assemble';
import { drawVessel } from '../flightView/vesselGraphic';

const MIN_ZOOM = 8;
const MAX_ZOOM = 160;
const GRID_COLOR = 0x1c2a3f;
const GRID_MAJOR_COLOR = 0x2a3d5c;
const SELECT_COLOR = 0x6fb3ff;
const HANDLE_PX = 7;

export type BuilderHandle = 'length' | 'diameter';

export interface BuilderFrame {
  readonly assembly: Assembly;
  readonly selectedId: string | null;
  /** Whether the selected part can be resized, so handles are shown. */
  readonly selectedIsTank: boolean;
  /** The gap a dragged part would drop into (0 is above the top part), or null. */
  readonly insertionIndex: number | null;
  /** A part being dragged, drawn at the cursor, with the position of its centre in metres. */
  readonly ghost: { readonly assembly: Assembly; readonly at: Vec2 } | null;
  readonly screenWidth: number;
  readonly screenHeight: number;
}

/**
 * The builder view: a metre grid with the rocket standing on it, base at the
 * origin. It also answers questions about what is under the cursor, since
 * it is the one that knows where everything is drawn.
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
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, usableHeight / Math.max(assembly.heightM, 4)));
    this.pan = { x: 0, y: 0 };
  }

  zoomBy(wheelDeltaY: number): void {
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * Math.exp(-wheelDeltaY * 0.0015)));
  }

  panBy(dxPx: number, dyPx: number): void {
    this.pan = { x: this.pan.x + dxPx, y: this.pan.y + dyPx };
  }

  /** Converts a screen position to metres: x from the rocket's axis, y up from its base. */
  toMetres(screenX: number, screenY: number): Vec2 {
    return { x: (screenX - this.origin.x) / this.zoom, y: (this.origin.y - screenY) / this.zoom };
  }

  /** The part under a point (metres), with a little slack so narrow parts are easy to hit. */
  partAt(assembly: Assembly, point: Vec2): StackPart | null {
    const slackM = 6 / this.zoom;
    for (const part of assembly.parts) {
      const halfWidth = part.diameterM / 2 + slackM;
      if (point.y >= part.bottomM && point.y < part.bottomM + part.heightM && Math.abs(point.x) <= halfWidth) {
        return part;
      }
    }
    return null;
  }

  /** The resize handle of `part` under a point, if any. */
  handleAt(part: StackPart, point: Vec2): BuilderHandle | null {
    const reach = (HANDLE_PX + 5) / this.zoom;
    const top = part.bottomM + part.heightM;
    if (Math.abs(point.x) <= reach && Math.abs(point.y - top) <= reach) return 'length';
    if (Math.abs(point.x - part.diameterM / 2) <= reach && Math.abs(point.y - part.centreM) <= reach) return 'diameter';
    return null;
  }

  /** The gap nearest to height `yM`: 0 above the top part, up to the number of parts below the bottom one. */
  gapAt(assembly: Assembly, yM: number): number {
    let best = 0;
    let bestDistance = Infinity;
    assembly.parts.forEach((part, index) => {
      const top = part.bottomM + part.heightM;
      if (Math.abs(yM - top) < bestDistance) {
        bestDistance = Math.abs(yM - top);
        best = index;
      }
    });
    if (Math.abs(yM) < bestDistance) best = assembly.parts.length;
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

    const selected = frame.assembly.parts.find((part) => part.instanceId === frame.selectedId);
    if (selected) {
      const half = selected.diameterM / 2;
      g.rect(-half - 2 * px, selected.bottomM - 2 * px, selected.diameterM + 4 * px, selected.heightM + 4 * px).stroke({
        width: 2 * px,
        color: SELECT_COLOR,
      });
      if (frame.selectedIsTank) {
        const size = HANDLE_PX * px;
        for (const [x, y] of [
          [0, selected.bottomM + selected.heightM],
          [half, selected.centreM],
        ] as const) {
          g.rect(x - size, y - size, 2 * size, 2 * size).fill(SELECT_COLOR).stroke({ width: 1.5 * px, color: 0x0b0f17 });
        }
      }
    }

    if (frame.insertionIndex !== null) {
      const parts = frame.assembly.parts;
      const y = frame.insertionIndex >= parts.length ? 0 : parts[frame.insertionIndex]!.bottomM + parts[frame.insertionIndex]!.heightM;
      const half = Math.max(frame.assembly.maxDiameterM / 2 + 0.6, 1.4);
      g.rect(-half, y - 2 * px, 2 * half, 4 * px).fill(0xf2c14e);
      g.poly([-half - 10 * px, y + 6 * px, -half, y, -half - 10 * px, y - 6 * px]).fill(0xf2c14e);
      g.poly([half + 10 * px, y + 6 * px, half, y, half + 10 * px, y - 6 * px]).fill(0xf2c14e);
    }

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
