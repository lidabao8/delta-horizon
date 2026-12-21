import { Container, Graphics } from 'pixi.js';
import { BUILDER_LIGHT, PartLightingFilter, litShapes } from '../partLighting';
import type { Vec2 } from '../../sim/math/vec2';
import { acrossSpanM, alongSpanM, type Assembly, type StackPart } from '../../sim/vessel/assemble';
import { drawVessel, drawnBehind, drawnX } from '../flightView/vesselGraphic';
import { tierFor, type Tier } from '../parts/kit';
import { drawBeamSpan, drawStrutSpan, type BeamLook } from '../parts/structure';
import { inflatedBounds, inflatedDiameterM } from '../../sim/vessel/inflatableRules';

/** Where a dragged part would snap, for the old drop marks (unused by the free builder, which shows the ghost instead). */
export type DropTarget = never;

const MIN_ZOOM = 8;
const MAX_ZOOM = 160;
/** Milestone LF: an SFS-style blueprint-blue build area. */
export const BACKDROP_COLOR = 0x1f4470;
export const GRID_COLOR = 0x2b5585;
export const GRID_MAJOR_COLOR = 0x4677ad;
/** The floor line under the rocket. */
export const FLOOR_COLOR = 0x9fc3ea;
const SELECT_COLOR = 0x7ff0ff;
/** The staging list's pointer on the rocket. */
const HIGHLIGHT_COLOR = 0xffc23a;
/** The dashed outline of an Inflatable Sphere's inflated size (Milestone F). */
const INFLATED_OUTLINE_COLOR = 0xbfe6ff;
const HANDLE_PX = 7;
/** The carried part and, in mirror mode, its twin's preview are drawn fully shaded, never faded (2026-12-11, 2026-12-12). */
const GHOST_ALPHA = 1;
const TWIN_GHOST_ALPHA = 1;
/** The mirror axis line (table x = 0), shown in mirror mode. */
const AXIS_COLOR = 0x6fb3ff;

/** A resize handle, by the side of the part's drawn box it sits on (2026-12-05: one on each side). */
export type BuilderHandle = 'top' | 'bottom' | 'left' | 'right';

/** A grip of a part placed end to end (2026-12-19): its first end, its second end, or (a beam or panel) either side, for its width. */
export type SpanGrip = 'a' | 'b' | 'left' | 'right';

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
  /**
   * A selected part lying loose on the table (2026-12-16, the user: "make it so you can resize non connected parts"): outlined, with
   * its resize handles when it can be resized; `offset` is where its loose section is drawn from (table metres).
   */
  readonly looseSelected?: { readonly part: StackPart; readonly offset: Vec2; readonly handles: boolean } | null;
  /** Whether the length handle is at the bottom of the selected part (it grows toward the tail). */
  /**
   * A part or section being carried, drawn with its drawing origin at `offset`
   * (metres); `snapped` when letting go now would join it to the rocket,
   * otherwise it would stay loose.
   */
  readonly ghost: { readonly assembly: Assembly; readonly offset: Vec2; readonly snapped: boolean } | null;
  /** Parts picked by a drag rectangle, as boxes in the rocket's own coordinates (metres); they are outlined. */
  readonly multiBoxes?: readonly { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }[];
  /** Parts the staging list points at (hovered or dragged), outlined (2026-12-05). */
  readonly highlightIds?: readonly string[];
  /** A strut being placed (2026-11-30): its first end and the pointer, in the rocket's drawing metres (the same point until the first end is set). */
  readonly strutPreview?: { readonly a: Vec2; readonly b: Vec2; readonly look?: BeamLook; readonly widthM?: number } | null;
  /** In mirror mode the other half of what is being placed, on the other side of the rocket. */
  readonly ghostTwin?: { readonly assembly: Assembly; readonly offset: Vec2; readonly snapped: boolean } | null;
  /** Loose sections left on the workbench, each drawn with its drawing origin at `offset`. */
  readonly loose: readonly { readonly assembly: Assembly; readonly offset: Vec2 }[];
  /** When true, pulse a warning outline around all loose sections; pass indices to highlight specific ones. */
  readonly highlightLoose?: boolean | readonly number[];
  /** Parts that overlap another part (2026-12-11), as boxes in table metres: outlined in red. */
  readonly overlapBoxes?: readonly { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }[];
  /** Mirror mode is on: the mirror axis (table x = 0) is drawn. */
  readonly mirrorAxis?: boolean;
  readonly markers: BuilderMarkers | null;
  /** The fuel flow of the selected engine: arrows from each tank it draws on to the engine, tier 0 first, in the rocket's drawing metres. */
  readonly flow: readonly { readonly from: Vec2; readonly to: Vec2; readonly tier: number }[];
  /** Docking port arrows and alignment ticks, in the rocket's drawing metres. */
  readonly portMarks: readonly { readonly at: Vec2; readonly dir: Vec2; readonly kind: 'face' | 'align' }[];
  /** Where the rocket (its hull, selection and markers) is drawn, from the default place, in metres. */
  readonly rocketOffset: Vec2;
  /**
   * A point the grid lines pass through (table metres): the rocket's centre line and its root part's base, which placing snaps
   * to (2026-12-05), so the drawn grid and the snapping grid are the same. Absent: the table's origin.
   */
  readonly gridOrigin?: Vec2 | null;
  readonly screenWidth: number;
  /** The strip between the parts list and the staging column (screen px), where the rocket stands; null for 52% of the width. */
  readonly freeSpan?: { readonly left: number; readonly right: number } | null;
  readonly screenHeight: number;
}

const MARKER_COLOR = 0xf2c14e;
const WARNING_COLOR = 0xe2584d;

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
  private readonly looseLayer = new Container();
  private looseDrawn: readonly Assembly[] = [];
  private readonly looseOverlay = new Graphics();
  private looseDrawnTier: Tier = 2;
  private highlightSinceMs: number | null = null;
  private drawn: Assembly | null = null;
  private ghostDrawn: Assembly | null = null;
  private readonly ghostB = new Graphics();
  private ghostBDrawn: Assembly | null = null;
  private readonly ghostBLight = new PartLightingFilter();
  private zoom = 40;
  private drawnTier: Tier = 2;
  private pan: Vec2 = { x: 0, y: 0 };
  private origin: Vec2 = { x: 0, y: 0 };

  private readonly hullLight = new PartLightingFilter();
  private readonly ghostLight = new PartLightingFilter();

  constructor() {
    this.hull.filters = [this.hullLight];
    this.ghost.filters = [this.ghostLight];
    this.ghostB.filters = [this.ghostBLight];
    this.world.addChild(this.looseLayer, this.hull, this.ghost, this.ghostB, this.overlay, this.looseOverlay);
    this.container.addChild(this.grid, this.world);
  }

  /** Screen pixels per metre on the table. */
  get pixelsPerMetre(): number {
    return this.zoom;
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

  /** Zooms by a wheel step about a screen point: the point of the table under the cursor stays under it. */
  zoomAt(wheelDeltaY: number, screenX: number, screenY: number): void {
    const before = this.toMetres(screenX, screenY);
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * Math.exp(-wheelDeltaY * 0.0015)));
    this.pan = { x: this.pan.x + (screenX - (this.origin.x + before.x * this.zoom)), y: this.pan.y + (screenY - (this.origin.y - before.y * this.zoom)) };
  }

  panBy(dxPx: number, dyPx: number): void {
    this.pan = { x: this.pan.x + dxPx, y: this.pan.y + dyPx };
  }

  /** Converts table metres to a screen position (the inverse of `toMetres`). */
  toScreen(x: number, y: number): Vec2 {
    return { x: this.origin.x + x * this.zoom, y: this.origin.y - y * this.zoom };
  }

  /** Converts a screen position to drawing metres: x across from the core's axis, y up from its base. */
  toMetres(screenX: number, screenY: number): Vec2 {
    return { x: (screenX - this.origin.x) / this.zoom, y: (this.origin.y - screenY) / this.zoom };
  }

  /** The part under a point (metres), with a little slack so narrow parts are easy to hit. The last drawn (on top) wins. */
  partAt(assembly: Assembly, point: Vec2): StackPart | null {
    return pickPart(assembly, point, 6 / this.zoom);
  }

  /** The grip of a part placed end to end under a point (drawing metres), if any (2026-12-19). */
  spanGripAt(part: StackPart, point: Vec2): SpanGrip | null {
    const reach = (HANDLE_PX + 5) / this.zoom;
    for (const [grip, at] of spanGrips(part)) if (Math.abs(point.x - at.x) <= reach && Math.abs(point.y - at.y) <= reach) return grip;
    return null;
  }

  /** The resize handle of `part` under a point, if any: one in the middle of each side of its drawn box. */
  handleAt(part: StackPart, point: Vec2): BuilderHandle | null {
    const reach = (HANDLE_PX + 5) / this.zoom;
    for (const [handle, at] of handlePoints(part)) if (Math.abs(point.x - at.x) <= reach && Math.abs(point.y - at.y) <= reach) return handle;
    return null;
  }

  /** The frame last drawn, for the 3D view (3D look plan, L5). */
  lastFrame: BuilderFrame | null = null;

  /** 3D look plan, L5 (2026-12-21): with the 3D look on, the 3D view draws the backdrop, the grid, the rocket and loose sections. */
  setLook3d(on: boolean): void {
    this.grid.renderable = !on;
    this.hull.renderable = !on;
    this.looseLayer.renderable = !on;
  }

  /** What the 3D view needs: where table metre (0, 0) is on screen, the scale, and the point the grid lines pass through. */
  get view3d(): { readonly origin: Vec2; readonly zoom: number; readonly gridStepM: number } {
    return { origin: this.origin, zoom: this.zoom, gridStepM: this.zoom >= 18 ? 1 : 5 };
  }

  update(frame: BuilderFrame): void {
    this.lastFrame = frame;
    // Milestone LF: the rocket stands between the parts list (left) and the staging stack (right), a little right of centre.
    this.origin = {
      x: (frame.freeSpan ? (frame.freeSpan.left + frame.freeSpan.right) / 2 : frame.screenWidth * 0.52) + this.pan.x,
      y: frame.screenHeight * 0.86 + this.pan.y,
    };
    this.world.position.set(this.origin.x, this.origin.y);
    this.world.scale.set(this.zoom, -this.zoom);

    this.hull.position.set(frame.rocketOffset.x, frame.rocketOffset.y);
    this.overlay.position.set(frame.rocketOffset.x, frame.rocketOffset.y);
    this.drawGrid(frame.screenWidth, frame.screenHeight, frame.gridOrigin ?? null);
    // Milestone PA: the finest details appear only when zoomed in close enough to see them.
    const tier = tierFor(this.zoom);
    if (this.drawn !== frame.assembly || this.drawnTier !== tier) {
      this.drawnTier = tier;
      drawVessel(this.hull, frame.assembly, 0, false, {}, tier);
      this.hullLight.setShapes(litShapes(frame.assembly));
      this.drawn = frame.assembly;
    }
    // Milestone LF: the same part lighting as in flight, from the builder's fixed light.
    this.hullLight.setLight(this.hull, BUILDER_LIGHT, 1);

    const px = 1 / this.zoom;
    const g = this.overlay;
    g.clear();

    const selected = frame.assembly.allParts.find((part) => part.instanceId === frame.selectedId);
    if (selected) drawSelection(g, selected, frame.selectedIsTank, { x: 0, y: 0 }, px);
    // A selected part placed end to end (2026-12-19): outlined along its span, with its grips.
    const spanSelected = (frame.assembly.overlays ?? []).find((part) => part.instanceId === frame.selectedId && part.strutSpan);
    if (spanSelected) drawSpanSelection(g, spanSelected, { x: 0, y: 0 }, px);

    // Milestone F: each packed Inflatable Sphere shows the sphere it will become, dashed, where the overlap check puts it.
    for (const part of frame.assembly.allParts) {
      if (!part.def.tank?.inflatable || part.diameterM >= (inflatedDiameterM(part) ?? 0)) continue;
      const bounds = inflatedBounds(part, frame.assembly);
      const radiusM = (bounds.alongMax - bounds.alongMin) / 2;
      const cx = -(bounds.acrossMin + bounds.acrossMax) / 2;
      const cy = (bounds.alongMin + bounds.alongMax) / 2;
      const dashes = Math.max(12, Math.round((2 * Math.PI * radiusM) / (14 * px)));
      for (let i = 0; i < dashes; i += 2) {
        const a0 = (i / dashes) * 2 * Math.PI;
        const a1 = ((i + 1) / dashes) * 2 * Math.PI;
        g.moveTo(cx + radiusM * Math.cos(a0), cy + radiusM * Math.sin(a0)).arc(cx, cy, radiusM, a0, a1);
      }
      g.stroke({ width: 1.5 * px, color: INFLATED_OUTLINE_COLOR, alpha: 0.8 });
    }

    if (frame.markers) this.drawMarkers(g, frame.markers, px);
    frame.flow.forEach((arrow) => {
      const color = arrow.tier === 0 ? 0x6fb3ff : 0x9aa7bd;
      g.moveTo(arrow.from.x, arrow.from.y).lineTo(arrow.to.x, arrow.to.y).stroke({ width: 2 * px, color, alpha: 0.9 });
      const dx = arrow.to.x - arrow.from.x;
      const dy = arrow.to.y - arrow.from.y;
      const length = Math.hypot(dx, dy) || 1;
      const ux = dx / length;
      const uy = dy / length;
      g.poly([arrow.to.x, arrow.to.y, arrow.to.x - ux * 12 * px + uy * 5 * px, arrow.to.y - uy * 12 * px - ux * 5 * px, arrow.to.x - ux * 12 * px - uy * 5 * px, arrow.to.y - uy * 12 * px + ux * 5 * px]).fill(color);
    });
    if (frame.strutPreview) {
      const { a, b } = frame.strutPreview;
      if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-6) {
        const preview = frame.strutPreview;
        if (preview.look) drawBeamSpan(g, (a.x + b.x) / 2, (a.y + b.y) / 2, { x: b.x - a.x, y: b.y - a.y }, preview.widthM ?? 0.5, preview.look);
        else drawStrutSpan(g, (a.x + b.x) / 2, (a.y + b.y) / 2, { x: b.x - a.x, y: b.y - a.y }, 0.125);
        g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 1.5 * px, color: SELECT_COLOR, alpha: 0.7 });
      }
      for (const end of [a, b]) g.circle(end.x, end.y, 6 * px).stroke({ width: 2 * px, color: SELECT_COLOR });
    }
    for (const part of frame.highlightIds && frame.highlightIds.length > 0 ? frame.assembly.allParts : []) {
      if (!frame.highlightIds!.includes(part.instanceId)) continue;
      const x = drawnX(part) - acrossSpanM(part) / 2;
      g.rect(x - 3 * px, part.bottomM - 3 * px, acrossSpanM(part) + 6 * px, alongSpanM(part) + 6 * px).fill({ color: HIGHLIGHT_COLOR, alpha: 0.18 }).stroke({ width: 2.5 * px, color: HIGHLIGHT_COLOR });
    }
    for (const box of frame.multiBoxes ?? []) {
      // Outline only (2026-12-12, the user: "make them not gray out when selected"): no wash over the part.
      g.rect(box.x0 - 2 * px, box.y0 - 2 * px, box.x1 - box.x0 + 4 * px, box.y1 - box.y0 + 4 * px).stroke({ width: 2 * px, color: SELECT_COLOR });
    }
    for (const mark of frame.portMarks) {
      if (mark.kind === 'align') {
        g.rect(mark.at.x - 10 * px, mark.at.y - px, 20 * px, 2 * px).fill(0x6fd38a);
        continue;
      }
      const tip = { x: mark.at.x + mark.dir.x * 22 * px, y: mark.at.y + mark.dir.y * 22 * px };
      const side = { x: -mark.dir.y * 7 * px, y: mark.dir.x * 7 * px };
      g.poly([tip.x, tip.y, mark.at.x + side.x, mark.at.y + side.y, mark.at.x - side.x, mark.at.y - side.y]).fill(0x6fd38a);
    }
    this.updateLoose(frame.loose, tier);
    this.drawLooseHighlight(frame.loose, frame.highlightLoose, px);
    // Drawn over the loose layer's warning (table metres): the mirror axis, and a red outline round each overlapping part.
    const tg = this.looseOverlay;
    if (frame.mirrorAxis) {
      const reach = 4000 / this.zoom;
      for (let y = -reach; y < reach; y += 16 * px) tg.rect(-0.75 * px, y, 1.5 * px, 9 * px);
      tg.fill({ color: AXIS_COLOR, alpha: 0.55 });
    }
    if (frame.looseSelected) drawSelection(tg, frame.looseSelected.part, frame.looseSelected.handles, frame.looseSelected.offset, px);
    for (const box of frame.overlapBoxes ?? []) {
      tg.rect(box.x0 - 2 * px, box.y0 - 2 * px, box.x1 - box.x0 + 4 * px, box.y1 - box.y0 + 4 * px).fill({ color: WARNING_COLOR, alpha: 0.12 }).stroke({ width: 2 * px, color: WARNING_COLOR });
    }

    if (frame.ghost) {
      if (this.ghostDrawn !== frame.ghost.assembly) {
        drawVessel(this.ghost, frame.ghost.assembly);
        this.ghostLight.setShapes(litShapes(frame.ghost.assembly));
        this.ghostDrawn = frame.ghost.assembly;
      }
      this.ghost.visible = true;
      this.ghost.alpha = GHOST_ALPHA;
      this.ghost.position.set(frame.ghost.offset.x, frame.ghost.offset.y);
      this.ghostLight.setLight(this.ghost, BUILDER_LIGHT, 1);
    } else {
      this.ghost.visible = false;
    }
    const twin = frame.ghost ? frame.ghostTwin : null;
    if (twin) {
      if (this.ghostBDrawn !== twin.assembly) {
        drawVessel(this.ghostB, twin.assembly);
        this.ghostBLight.setShapes(litShapes(twin.assembly));
        this.ghostBDrawn = twin.assembly;
      }
      this.ghostB.visible = true;
      this.ghostB.alpha = TWIN_GHOST_ALPHA;
      this.ghostB.position.set(twin.offset.x, twin.offset.y);
      this.ghostBLight.setLight(this.ghostB, BUILDER_LIGHT, 1);
    } else {
      this.ghostB.visible = false;
    }
  }

  /** Loose sections: drawn at full opacity, just like the rocket. */
  private updateLoose(loose: BuilderFrame['loose'], tier: Tier): void {
    const same = this.looseDrawnTier === tier && loose.length === this.looseDrawn.length && loose.every((piece, index) => piece.assembly === this.looseDrawn[index]);
    if (!same) {
      for (const child of this.looseLayer.removeChildren()) child.destroy();
      for (const piece of loose) {
        const graphic = new Graphics();
        drawVessel(graphic, piece.assembly, 0, false, {}, tier);
        const light = new PartLightingFilter();
        light.setShapes(litShapes(piece.assembly));
        graphic.filters = [light];
        this.looseLayer.addChild(graphic);
      }
      this.looseDrawn = loose.map((piece) => piece.assembly);
      this.looseDrawnTier = tier;
    }
    loose.forEach((piece, index) => {
      const child = this.looseLayer.children[index]!;
      child.position.set(piece.offset.x, piece.offset.y);
      (child.filters as PartLightingFilter[] | null)?.[0]?.setLight(child, BUILDER_LIGHT, 1);
    });
  }

  /** Pulses a warning outline around highlighted loose sections. */
  private drawLooseHighlight(loose: BuilderFrame['loose'], highlight: BuilderFrame['highlightLoose'], px: number): void {
    const lg = this.looseOverlay;
    lg.clear();
    const targets = highlight === true
      ? loose
      : highlight && typeof highlight !== 'boolean'
        ? highlight.map((i) => loose[i]).filter((p): p is BuilderFrame['loose'][number] => p !== undefined)
        : [];
    if (targets.length === 0) {
      this.highlightSinceMs = null;
      return;
    }
    const now = performance.now();
    if (this.highlightSinceMs === null) this.highlightSinceMs = now;
    const elapsedS = (now - this.highlightSinceMs) / 1000;
    const pulse = 0.5 + 0.5 * Math.cos(elapsedS * Math.PI * 2 * 1.4);
    const pad = 4 * px;
    const fillAlpha = 0.06 + 0.14 * pulse;
    const strokeAlpha = 0.35 + 0.65 * pulse;
    const strokeWidth = (2.5 + 1.5 * pulse) * px;
    for (const piece of targets) {
      const bounds = this.assemblyBounds(piece.assembly);
      if (!bounds) continue;
      lg.rect(piece.offset.x + bounds.x0 - pad, piece.offset.y + bounds.y0 - pad, bounds.x1 - bounds.x0 + 2 * pad, bounds.y1 - bounds.y0 + 2 * pad)
        .fill({ color: WARNING_COLOR, alpha: fillAlpha })
        .stroke({ width: strokeWidth, color: WARNING_COLOR, alpha: strokeAlpha });
    }
  }

  private assemblyBounds(assembly: Assembly): { x0: number; y0: number; x1: number; y1: number } | null {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const part of assembly.allParts) {
      const cx = drawnX(part);
      const halfW = acrossSpanM(part) / 2;
      x0 = Math.min(x0, cx - halfW);
      x1 = Math.max(x1, cx + halfW);
      y0 = Math.min(y0, part.bottomM);
      y1 = Math.max(y1, part.bottomM + alongSpanM(part));
    }
    for (const part of assembly.overlays ?? []) {
      const cx = drawnX(part);
      const halfW = part.strutSpan ? Math.abs(part.strutSpan.x) / 2 + part.diameterM / 2 : part.diameterM / 2;
      const halfH = part.strutSpan ? Math.abs(part.strutSpan.y) / 2 + part.diameterM / 2 : part.heightM / 2;
      x0 = Math.min(x0, cx - halfW);
      x1 = Math.max(x1, cx + halfW);
      y0 = Math.min(y0, part.centreM - halfH);
      y1 = Math.max(y1, part.centreM + halfH);
    }
    return x0 < x1 && y0 < y1 ? { x0, y0, x1, y1 } : null;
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

  private drawGrid(width: number, height: number, through: Vec2 | null): void {
    const g = this.grid;
    g.clear();
    g.rect(0, 0, width, height).fill(BACKDROP_COLOR);
    // One line per metre (every fifth brighter), or per five when zoomed far out; zoomed in, a dim, faint line at each half metre.
    // The lines pass through `through` (the rocket's centre line and base), else through the table's origin.
    const stepM = this.zoom >= 18 ? 1 : 5;
    const stepPx = stepM * this.zoom;
    const gx = this.origin.x + (through?.x ?? 0) * this.zoom;
    const gy = this.origin.y - (through?.y ?? 0) * this.zoom;
    if (stepM === 1 && this.zoom >= 30) {
      const half = stepPx / 2;
      const alpha = Math.min(0.4, (this.zoom - 30) / 60 + 0.12);
      const firstHalfX = gx - Math.ceil(gx / stepPx) * stepPx + half;
      for (let x = firstHalfX; x <= width; x += stepPx) g.rect(Math.round(x), 0, 1, height).fill({ color: GRID_COLOR, alpha });
      const firstHalfY = gy - Math.ceil(gy / stepPx) * stepPx + half;
      for (let y = firstHalfY; y <= height; y += stepPx) g.rect(0, Math.round(y), width, 1).fill({ color: GRID_COLOR, alpha });
    }
    const firstX = gx - Math.ceil(gx / stepPx) * stepPx;
    for (let x = firstX, i = Math.round((firstX - gx) / stepPx); x <= width; x += stepPx, i += 1) {
      g.rect(Math.round(x), 0, 1, height).fill(i % 5 === 0 ? GRID_MAJOR_COLOR : GRID_COLOR);
    }
    const firstY = gy - Math.ceil(gy / stepPx) * stepPx;
    for (let y = firstY, i = Math.round((firstY - gy) / stepPx); y <= height; y += stepPx, i += 1) {
      g.rect(0, Math.round(y), width, 1).fill(i % 5 === 0 ? GRID_MAJOR_COLOR : GRID_COLOR);
    }
    // The floor the rocket stands on: a bright line. 2026-12-17 (the user): no dark band below it, so the blue grid goes all the way down.
    const floorY = Math.round(this.origin.y);
    g.rect(0, floorY, width, 3).fill(FLOOR_COLOR);
  }
}

/**
 * The part of an assembly under a point (drawing metres), with `slackM` of slack so narrow parts are easy to hit: the one drawn on top
 * wins. Surface-mounted parts in front of their host win where they are; beams and panels are behind everything (2026-12-19), so they
 * are found only where no other part is.
 */
export function pickPart(assembly: Assembly, point: Vec2, slackM: number): StackPart | null {
  const overlays = assembly.overlays ?? [];
  return overlayAt(overlays.filter((part) => !drawnBehind(part)), point, slackM)
    ?? pickStackPart([...assembly.sideParts, ...assembly.allParts.filter((p) => p.column >= 0)], point, slackM)
    ?? overlayAt([...overlays.filter(drawnBehind)].reverse(), point, slackM);
}

/** The first of `parts` (surface-mounted) under a point, with `slackM` of slack. */
function overlayAt(parts: readonly StackPart[], point: Vec2, slackM: number): StackPart | null {
  for (const part of parts) {
    if (part.strutSpan) {
      // A strut placed end to end is hit near its line, not anywhere in its bounding box.
      const sx = part.strutSpan.x;
      const sy = part.strutSpan.y;
      const ax = drawnX(part) - sx / 2;
      const ay = part.centreM - sy / 2;
      const t = Math.max(0, Math.min(1, ((point.x - ax) * sx + (point.y - ay) * sy) / Math.max(1e-9, sx * sx + sy * sy)));
      if (Math.hypot(point.x - (ax + sx * t), point.y - (ay + sy * t)) <= part.diameterM / 2 + slackM) return part;
      continue;
    }
    if (Math.abs(point.y - part.centreM) <= part.heightM / 2 + slackM && Math.abs(point.x - drawnX(part)) <= part.diameterM / 2 + slackM) return part;
  }
  return null;
}

/**
 * The stacked or side part under a point (drawing metres), with `slackM` of slack across. The first hit wins, except that a
 * stack decoupler wins over any other part it shares the point with (2026-12-17, the user: "stack decoupler dosent scale, no
 * handels"): tucked up under an engine (`tuck.ts`) it is drawn in front, as the engine's shroud, but the engine came first in
 * the list, so a click on the decoupler picked the engine, which has no handles.
 */
export function pickStackPart(parts: readonly StackPart[], point: Vec2, slackM: number): StackPart | null {
  let first: StackPart | null = null;
  for (const part of parts) {
    const halfWidth = acrossSpanM(part) / 2 + slackM;
    if (point.y >= part.bottomM && point.y < part.bottomM + alongSpanM(part) && Math.abs(point.x - drawnX(part)) <= halfWidth) {
      if (part.def.decoupler && part.def.resize) return part;
      first ??= part;
    }
  }
  return first;
}

/** The four resize handles of a part, in the middle of each side of its drawn box (drawing metres). */
export function handlePoints(part: StackPart): [BuilderHandle, Vec2][] {
  const cx = drawnX(part);
  const halfAcross = acrossSpanM(part) / 2;
  const top = part.bottomM + alongSpanM(part);
  const cy = (part.bottomM + top) / 2;
  return [
    ['top', { x: cx, y: top }],
    ['bottom', { x: cx, y: part.bottomM }],
    ['left', { x: cx - halfAcross, y: cy }],
    ['right', { x: cx + halfAcross, y: cy }],
  ];
}

/** The selection outline of a part, and its resize handles, drawn from `offset` (2026-12-16: shared by rocket and loose parts). */
function drawSelection(g: Graphics, part: StackPart, handles: boolean, offset: Vec2, px: number): void {
  const cx = drawnX(part) + offset.x;
  const bottom = part.bottomM + offset.y;
  g.rect(cx - acrossSpanM(part) / 2 - 2 * px, bottom - 2 * px, acrossSpanM(part) + 4 * px, alongSpanM(part) + 4 * px).stroke({ width: 2 * px, color: SELECT_COLOR });
  if (!handles) return;
  const size = HANDLE_PX * px;
  for (const [, { x, y }] of handlePoints(part)) {
    g.rect(x + offset.x - size, y + offset.y - size, 2 * size, 2 * size).fill(SELECT_COLOR).stroke({ width: 1.5 * px, color: 0x0b0f17 });
  }
}

/** The grips of a part placed end to end (drawing metres): its two ends, and for a beam or panel the middle of each long side. */
export function spanGrips(part: StackPart): [SpanGrip, Vec2][] {
  if (!part.strutSpan) return [];
  const cx = drawnX(part);
  const { x: sx, y: sy } = part.strutSpan;
  const grips: [SpanGrip, Vec2][] = [
    ['a', { x: cx - sx / 2, y: part.centreM - sy / 2 }],
    ['b', { x: cx + sx / 2, y: part.centreM + sy / 2 }],
  ];
  if (!part.def.beam) return grips;
  const length = Math.hypot(sx, sy) || 1;
  const nx = (-sy / length) * (part.diameterM / 2);
  const ny = (sx / length) * (part.diameterM / 2);
  grips.push(['left', { x: cx + nx, y: part.centreM + ny }], ['right', { x: cx - nx, y: part.centreM - ny }]);
  return grips;
}

/** The selection of a part placed end to end: an outline turned with its span, and its grips (round at the ends, square at the sides). */
function drawSpanSelection(g: Graphics, part: StackPart, offset: Vec2, px: number): void {
  if (!part.strutSpan) return;
  const cx = drawnX(part) + offset.x;
  const cy = part.centreM + offset.y;
  const { x: sx, y: sy } = part.strutSpan;
  const length = Math.hypot(sx, sy) || 1;
  const ux = sx / length;
  const uy = sy / length;
  const half = length / 2 + 2 * px;
  const across = part.diameterM / 2 + 2 * px;
  const corner = (s: number, t: number): [number, number] => [cx + ux * s - uy * t, cy + uy * s + ux * t];
  const outline = [corner(-half, -across), corner(half, -across), corner(half, across), corner(-half, across)];
  g.poly(outline.flat()).stroke({ width: 2 * px, color: SELECT_COLOR });
  const size = HANDLE_PX * px;
  for (const [grip, at] of spanGrips(part)) {
    if (grip === 'a' || grip === 'b') g.circle(at.x + offset.x, at.y + offset.y, size * 1.1).fill(SELECT_COLOR).stroke({ width: 1.5 * px, color: 0x0b0f17 });
    else g.rect(at.x + offset.x - size, at.y + offset.y - size, 2 * size, 2 * size).fill(SELECT_COLOR).stroke({ width: 1.5 * px, color: 0x0b0f17 });
  }
}
