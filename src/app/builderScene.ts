import type { BuilderHandle, BuilderView } from '../render/builderView/builderView';
import type { Blueprint } from '../sim/data/blueprintSchema';
import { getBody } from '../sim/bodies/system';
import { assemble, type Assembly } from '../sim/vessel/assemble';
import { blueprintFromStack, designIssues } from '../sim/vessel/blueprint';
import { addPart, movePart, newDesign, removePart, renameDesign, resizeTank, setThrustLimit } from '../sim/vessel/builder';
import { staged, vesselStats } from '../sim/vessel/deltaV';
import { amend, canRedo, canUndo, record, redo, startHistory, undo, type History } from '../sim/vessel/history';
import type { SimContext } from '../sim/world/context';
import type { BuilderPanel } from '../ui/builderPanel';
import type { Action } from './bindings';
import { allowed, lockedIssues, type Allowed } from '../sim/career/tech';

/** A press must move this far before it counts as a drag rather than a click. */
const DRAG_THRESHOLD_PX = 5;
const LENGTH_SNAP_M = 0.1;
const DIAMETER_SNAP_M = 0.05;

type Gesture =
  | { readonly kind: 'pan'; lastX: number; lastY: number }
  | { readonly kind: 'resize'; readonly handle: BuilderHandle; readonly partId: string }
  | { readonly kind: 'move'; readonly partId: string; readonly startX: number; readonly startY: number; dragging: boolean }
  | {
      readonly kind: 'palette';
      readonly partId: string;
      readonly ghost: Assembly;
      readonly startX: number;
      readonly startY: number;
      dragging: boolean;
    };

const snap = (value: number, step: number): number => Math.round(value / step) * step;

/**
 * The builder: it owns the design being edited and its undo history, turns
 * mouse gestures into the pure builder operations, and tells the view and
 * the panel what to show. All changes to the design go through `edit`.
 */
export class BuilderScene {
  private history: History<Blueprint>;
  private selectedId: string | null = null;
  private gesture: Gesture | null = null;
  private cursor = { x: 0, y: 0 };
  /** Edits with the same tag (one drag, one slider movement) share a single undo step. */
  private continuousTag: string | null = null;
  private engineerPanelOpen = false;
  private active = false;
  private fitted = false;
  private readonly gravityMS2: number;
  /** What the game's research allows (everything in Sandbox). */
  private rules: Allowed;
  /** Career only: why the design cannot be launched beyond research (too heavy, too dear). */
  private launchIssues: readonly string[] = [];

  constructor(
    private readonly sim: SimContext,
    design: Blueprint,
    private readonly view: BuilderView,
    private readonly panel: BuilderPanel,
    private readonly canvas: HTMLCanvasElement,
    private readonly onChange: (design: Blueprint) => void,
  ) {
    this.history = startHistory(design);
    this.rules = allowed(null, sim.catalog);
    const root = getBody(sim.bodies, sim.bodies.rootId);
    this.gravityMS2 = root.mu / root.radiusM ** 2;

    canvas.addEventListener('pointerdown', (event) => this.onCanvasDown(event));
    window.addEventListener('pointermove', (event) => this.onMove(event));
    window.addEventListener('pointerup', (event) => this.onUp(event));
    canvas.addEventListener(
      'wheel',
      (event) => {
        if (this.active) this.view.zoomBy(event.deltaY);
      },
      { passive: true },
    );
  }

  get design(): Blueprint {
    return this.history.present;
  }

  /** Why the design cannot be launched: problems with the stack, and anything not researched yet. */
  get issues(): string[] {
    return [
      ...designIssues(this.design, this.sim.catalog),
      ...lockedIssues(this.design, this.rules, this.sim.catalog),
      ...this.launchIssues,
    ];
  }

  /** Sets the career's reasons the design cannot be launched (its mass and cost), recomputed every frame. */
  setLaunchIssues(issues: readonly string[]): void {
    this.launchIssues = issues;
  }

  /** Sets what research allows. Locked parts cannot be added; sizes and thrust limits stay within reach. */
  setRules(rules: Allowed): void {
    this.rules = rules;
  }

  get allowed(): Allowed {
    return this.rules;
  }

  /** Whether the engineer's panel is showing. */
  get engineerOpen(): boolean {
    return this.engineerPanelOpen;
  }

  setActive(active: boolean): void {
    this.active = active;
    this.gesture = null;
  }

  /** Opens a different design, starting a new undo history. */
  open(design: Blueprint): void {
    this.history = startHistory(design);
    this.selectedId = null;
    this.continuousTag = null;
    this.fitted = false;
    this.onChange(design);
  }

  startNew(): void {
    this.open(newDesign('Untitled rocket', this.sim.catalog));
  }

  rename(name: string): void {
    this.edit(renameDesign(this.design, name));
  }

  setThrustLimit(fraction: number, done: boolean): void {
    const limited = Math.max(fraction, this.rules.minThrustLimit);
    if (this.selectedId) this.edit(setThrustLimit(this.design, this.sim.catalog, this.selectedId, limited), 'thrust');
    if (done) this.continuousTag = null;
  }

  undo(): void {
    this.history = undo(this.history);
    this.afterHistoryJump();
  }

  redo(): void {
    this.history = redo(this.history);
    this.afterHistoryJump();
  }

  deleteSelected(): void {
    if (!this.selectedId) return;
    const next = removePart(this.design, this.selectedId);
    if (next !== this.design) this.selectedId = null;
    this.edit(next);
  }

  /** A palette part was pressed. It becomes a drag if the pointer moves, otherwise a click. */
  beginPaletteDrag(partId: string, event: PointerEvent): void {
    const ghost = assemble(blueprintFromStack('ghost', [{ id: 'ghost', partId }]), this.sim.catalog);
    this.gesture = { kind: 'palette', partId, ghost, startX: event.clientX, startY: event.clientY, dragging: false };
    this.cursor = { x: event.clientX, y: event.clientY };
  }

  /** Handles a key action. Returns true if the builder used it. */
  handleAction(action: Action): boolean {
    switch (action) {
      case 'undo':
        this.undo();
        return true;
      case 'redo':
        this.redo();
        return true;
      case 'deleteSelected':
        this.deleteSelected();
        return true;
      case 'toggleEngineerPanel':
        this.engineerPanelOpen = !this.engineerPanelOpen;
        return true;
      case 'pause':
        this.selectedId = null;
        return true;
      default:
        return false;
    }
  }

  frame(screenWidth: number, screenHeight: number): void {
    const assembly = assemble(this.design, this.sim.catalog);
    if (!this.fitted) {
      this.view.fit(assembly, screenHeight);
      this.fitted = true;
    }
    const selected = assembly.core.find((part) => part.instanceId === this.selectedId) ?? null;
    const point = this.view.toMetres(this.cursor.x, this.cursor.y);
    const dropping =
      this.gesture && (this.gesture.kind === 'move' || this.gesture.kind === 'palette') && this.gesture.dragging
        ? this.gesture
        : null;

    this.view.update({
      assembly,
      selectedId: this.selectedId,
      selectedIsTank: Boolean(selected?.def.tank),
      insertionIndex: dropping && this.overCanvas() ? this.view.gapAt(assembly, point.y) : null,
      ghost: dropping?.kind === 'palette' ? { assembly: dropping.ghost, at: point } : null,
      screenWidth,
      screenHeight,
    });

    this.panel.update({
      name: this.design.name,
      selected,
      canDeleteSelected: selected !== null && assembly.core.length > 1,
      canUndo: canUndo(this.history),
      canRedo: canRedo(this.history),
      issues: this.issues,
      stats: vesselStats(staged(this.design, this.sim.catalog), this.sim.catalog, { gravityMS2: this.gravityMS2 }),
      engineerPanelOpen: this.engineerPanelOpen,
      minThrustLimit: this.rules.minThrustLimit,
      lockedParts: this.rules.parts ? this.sim.catalog.partList.filter((part) => !this.rules.parts!.has(part.id)).map((part) => part.id) : [],
    });
  }

  /** Applies a new version of the design. With a tag, repeated edits fold into one undo step. */
  private edit(next: Blueprint, tag: string | null = null): void {
    if (next === this.design) return;
    this.history = tag !== null && tag === this.continuousTag ? amend(this.history, next) : record(this.history, next);
    this.continuousTag = tag;
    this.onChange(next);
  }

  private afterHistoryJump(): void {
    this.continuousTag = null;
    if (!this.design.parts.some((part) => part.id === this.selectedId)) this.selectedId = null;
    this.onChange(this.design);
  }

  private overCanvas(): boolean {
    return document.elementFromPoint(this.cursor.x, this.cursor.y) === this.canvas;
  }

  private onCanvasDown(event: PointerEvent): void {
    if (!this.active || event.button !== 0) return;
    this.cursor = { x: event.clientX, y: event.clientY };
    const assembly = assemble(this.design, this.sim.catalog);
    const point = this.view.toMetres(event.clientX, event.clientY);

    const selected = assembly.core.find((part) => part.instanceId === this.selectedId);
    const handle = selected?.def.tank ? this.view.handleAt(selected, point) : null;
    if (selected && handle) {
      this.gesture = { kind: 'resize', handle, partId: selected.instanceId };
      this.continuousTag = null;
      return;
    }

    const part = this.view.partAt(assembly, point);
    if (part) {
      this.selectedId = part.instanceId;
      this.gesture = { kind: 'move', partId: part.instanceId, startX: event.clientX, startY: event.clientY, dragging: false };
    } else {
      this.selectedId = null;
      this.gesture = { kind: 'pan', lastX: event.clientX, lastY: event.clientY };
    }
  }

  private onMove(event: PointerEvent): void {
    this.cursor = { x: event.clientX, y: event.clientY };
    const gesture = this.gesture;
    if (!this.active || !gesture) return;

    if (gesture.kind === 'pan') {
      this.view.panBy(event.clientX - gesture.lastX, event.clientY - gesture.lastY);
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
    } else if (gesture.kind === 'resize') {
      const assembly = assemble(this.design, this.sim.catalog);
      const part = assembly.core.find((candidate) => candidate.instanceId === gesture.partId);
      if (!part) return;
      const point = this.view.toMetres(event.clientX, event.clientY);
      const size =
        gesture.handle === 'length'
          ? { lengthM: Math.min(snap(point.y - part.bottomM, LENGTH_SNAP_M), this.rules.tankMaxLengthM) }
          : { diameterM: Math.min(snap(2 * Math.abs(point.x), DIAMETER_SNAP_M), this.rules.tankMaxDiameterM) };
      this.edit(resizeTank(this.design, this.sim.catalog, gesture.partId, size), `resize-${gesture.partId}`);
    } else if (!gesture.dragging) {
      gesture.dragging =
        Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > DRAG_THRESHOLD_PX;
    }
  }

  private onUp(event: PointerEvent): void {
    const gesture = this.gesture;
    this.gesture = null;
    if (!this.active || !gesture) return;
    this.cursor = { x: event.clientX, y: event.clientY };
    this.continuousTag = null;

    const assembly = assemble(this.design, this.sim.catalog);
    const gap = this.view.gapAt(assembly, this.view.toMetres(event.clientX, event.clientY).y);

    if (gesture.kind === 'move' && gesture.dragging && this.overCanvas()) {
      this.edit(movePart(this.design, gesture.partId, gap));
    } else if (gesture.kind === 'palette') {
      // Dropped on the rocket: goes in that gap. Clicked, or dropped elsewhere on the panel: goes on the bottom.
      if (gesture.dragging && !this.overCanvas()) return;
      if (this.rules.parts && !this.rules.parts.has(gesture.partId)) return;
      const index = gesture.dragging ? gap : assembly.core.length;
      const added = addPart(this.design, this.sim.catalog, gesture.partId, index);
      this.selectedId = added.id;
      this.edit(added.blueprint);
    }
  }
}
