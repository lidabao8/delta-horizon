import type { BuilderHandle, BuilderMarkers, BuilderView, DropTarget } from '../render/builderView/builderView';
import { drawnX } from '../render/flightView/vesselGraphic';
import type { Blueprint } from '../sim/data/blueprintSchema';
import { getBody } from '../sim/bodies/system';
import { assemble, type Assembly } from '../sim/vessel/assemble';
import { blueprintFromStack, designIssues } from '../sim/vessel/blueprint';
import {
  addPart,
  addSidePart,
  columnOfPart,
  hasManualStaging,
  movePart,
  moveSidePart,
  newDesign,
  removePart,
  renameDesign,
  resetStaging,
  resizeTank,
  setCrossfeed,
  setStage,
  setThrustLimit,
} from '../sim/vessel/builder';
import { staged, vesselStats, type VesselStats } from '../sim/vessel/deltaV';
import { drainOrder } from '../sim/vessel/feed';
import { overlapIssues } from '../sim/vessel/overlap';
import type { BuilderSelectionInfo, StagingRow } from '../ui/builderPanel';
import { amend, canRedo, canUndo, record, redo, startHistory, undo, type History } from '../sim/vessel/history';
import type { SimContext } from '../sim/world/context';
import type { BuilderPanel } from '../ui/builderPanel';
import type { Action } from './bindings';
import { allowed, lockedIssues, type Allowed } from '../sim/career/tech';
import { builderMarkers } from './builderMarkers';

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
  /** The body the engineer's panel measures TWR and sea-level figures against. */
  private engineerBodyId: string;
  /** Mirror symmetry: side parts and side-column parts go on in mirrored pairs. */
  private symmetric = true;
  /** A short note to the player (a placement refused, say), until the time given. */
  private notice: { readonly text: string; readonly untilMs: number } | null = null;
  /** What research allows (everything in Sandbox). */
  private rules: Allowed;
  /** Whether the last frame's figures warned of off-centre thrust (for the one-time hint). */
  private offCentre = false;
  /** The stage chosen in the staging list (its press number), whose centre of thrust is marked; null for the first. */
  private selectedStage: number | null = null;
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
    this.engineerBodyId = sim.bodies.rootId;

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

  /** Whether the design, as last drawn, has a stage whose thrust misses the centre of mass. */
  get offCentreWarning(): boolean {
    return this.offCentre;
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

  toggleSymmetry(): void {
    this.symmetric = !this.symmetric;
  }

  setEngineerBody(bodyId: string): void {
    if (this.sim.bodies.bodies[bodyId]) this.engineerBodyId = bodyId;
  }

  setCrossfeed(on: boolean): void {
    if (this.selectedId) this.edit(setCrossfeed(this.design, this.sim.catalog, this.selectedId, on));
  }

  /** Moves a part (and its twin) to another stage; `stage` one past the last makes a new stage. */
  setStage(partId: string, stage: number): void {
    this.edit(setStage(this.design, this.sim.catalog, partId, stage));
  }

  resetStaging(): void {
    this.edit(resetStaging(this.design));
  }

  /** Chooses the stage whose centre of thrust is marked; choosing it again goes back to the first stage. */
  selectStage(stage: number): void {
    this.selectedStage = this.selectedStage === stage ? null : stage;
  }

  deleteSelected(): void {
    if (!this.selectedId) return;
    const next = removePart(this.design, this.sim.catalog, this.selectedId);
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
      case 'toggleSymmetry':
        this.toggleSymmetry();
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
    const selected = assembly.allParts.find((part) => part.instanceId === this.selectedId) ?? null;
    const point = this.view.toMetres(this.cursor.x, this.cursor.y);
    const dropping =
      this.gesture && (this.gesture.kind === 'move' || this.gesture.kind === 'palette') && this.gesture.dragging
        ? this.gesture
        : null;
    const stats = this.stats();
    const staging = this.stagingRows();
    // A chosen stage that an edit has removed falls back to the first.
    if (this.selectedStage !== null && !staging.some((row) => row.stage === this.selectedStage)) this.selectedStage = null;

    this.view.update({
      assembly,
      selectedId: this.selectedId,
      selectedIsTank: Boolean(selected?.def.tank),
      dropTarget: dropping && this.overCanvas() ? this.dropTarget(dropping.partId, dropping.kind === 'move', point) : null,
      ghost: dropping?.kind === 'palette' ? { assembly: dropping.ghost, at: point } : null,
      markers: this.markers(stats),
      screenWidth,
      screenHeight,
    });

    if (this.notice && this.notice.untilMs < performance.now()) this.notice = null;
    this.offCentre = stats.stages.some((stage) => stage.offCentre?.warning === true);
    this.panel.update({
      name: this.design.name,
      selected,
      selectedInfo: selected ? this.selectionInfo(selected.instanceId) : null,
      canDeleteSelected: selected !== null && assembly.allParts.length > 1,
      canUndo: canUndo(this.history),
      canRedo: canRedo(this.history),
      issues: this.issues,
      warnings: stats.stages.flatMap((stage) =>
        stage.offCentre?.warning
          ? [`Stage ${stage.stageNumber}: its thrust passes ${stage.offCentre.offsetM.toFixed(2)} m from the center of mass and will turn the rocket.`]
          : [],
      ),
      stats,
      engineerPanelOpen: this.engineerPanelOpen,
      engineerBodyId: this.engineerBodyId,
      engineerBodies: this.sim.bodies.list.filter((body) => body.radiusM > 0).map((body) => ({ id: body.id, name: body.name })),
      minThrustLimit: this.rules.minThrustLimit,
      lockedParts: this.rules.parts ? this.sim.catalog.partList.filter((part) => !this.rules.parts!.has(part.id)).map((part) => part.id) : [],
      symmetric: this.symmetric,
      notice: this.notice?.text ?? null,
      staging,
      selectedStage: this.selectedStage,
      manualStaging: hasManualStaging(this.design, this.sim.catalog),
    });
  }

  /** The engineer's figures for the design, against the chosen body. */
  private stats(): VesselStats {
    const body = getBody(this.sim.bodies, this.engineerBodyId);
    const tuning = this.sim.catalog.tuning;
    return vesselStats(staged(this.design, this.sim.catalog), this.sim.catalog, {
      gravityMS2: body.mu / body.radiusM ** 2,
      seaLevelPressurePa: body.atmosphere?.seaLevelPressurePa ?? 0,
      control: { minRadS2: tuning.turnAcceleration.minRadS2, maxRadS2: tuning.turnAcceleration.maxRadS2, warnFraction: tuning.thrustOffsetWarnFraction },
    });
  }

  /** Centre of mass full and empty, and the chosen stage's centre of thrust (the first stage's if none is chosen). */
  private markers(stats: VesselStats): BuilderMarkers {
    return builderMarkers(assemble(this.design, this.sim.catalog), stats, this.selectedStage);
  }

  /** Where a dragged part would go. A moved main part stays in its own column; a moved side part on its own parent. */
  private dropTarget(partId: string, moving: boolean, point: { x: number; y: number }): DropTarget | null {
    const assembly = assemble(this.design, this.sim.catalog);
    const instance = moving ? this.design.parts.find((part) => part.id === partId) : undefined;
    const def = this.sim.catalog.parts[instance?.partId ?? partId];
    if (!def) return null;
    if (def.sideMount) {
      const target = this.view.sideTargetAt(assembly, point);
      return target && (!instance || (target.kind === 'side' && target.parentId === instance.attachedTo?.instanceId)) ? target : null;
    }
    const target = this.view.columnTargetAt(assembly, point);
    return !instance || (target.kind === 'column' && target.column === columnOfPart(this.design, partId)) ? target : null;
  }

  /** What the panel shows about the selected part beyond its size: its stage, its feed, its crossfeed. */
  private selectionInfo(id: string): BuilderSelectionInfo {
    const design = staged(this.design, this.sim.catalog);
    const assembly = assemble(design, this.sim.catalog);
    const names = new Map(assembly.allParts.map((part) => [part.instanceId, describePart(part)]));
    const instance = design.parts.find((part) => part.id === id);
    return {
      stage: instance?.stage ?? null,
      drainOrder: drainOrder(assembly, id).map((tier) => tier.map((tankId) => names.get(tankId) ?? tankId)),
      crossfeed: instance?.params?.crossfeed ?? false,
      mirrored: instance?.mirror !== undefined,
    };
  }

  /** The staging list: each stage's parts, a twin pair shown once. */
  private stagingRows(): StagingRow[] {
    const design = staged(this.design, this.sim.catalog);
    const stages = [...new Set(design.parts.flatMap((part) => (part.stage === undefined ? [] : [part.stage])))].sort((a, b) => a - b);
    return stages.map((stage) => {
      const parts = design.parts.filter((part) => part.stage === stage);
      const shown = parts.filter((part) => !part.mirror || !parts.some((other) => other.id === part.mirror) || part.id < part.mirror);
      return {
        stage,
        parts: shown.map((part) => ({
          id: part.id,
          label: `${this.sim.catalog.parts[part.partId]!.name}${part.mirror && parts.some((other) => other.id === part.mirror) ? ' ×2' : ''}`,
        })),
      };
    });
  }

  /** Shows a short note in the panel. */
  private say(text: string): void {
    this.notice = { text, untilMs: performance.now() + 3500 };
  }

  /** Applies a placement, unless it would make parts overlap that did not before. */
  private place(next: Blueprint): boolean {
    const before = overlapIssues(assemble(this.design, this.sim.catalog)).length;
    if (overlapIssues(assemble(next, this.sim.catalog)).length > before) {
      this.say('There is no room there: parts would overlap.');
      return false;
    }
    this.edit(next);
    return true;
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

    const selected = assembly.allParts.find((part) => part.instanceId === this.selectedId);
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
      const part = assembly.allParts.find((candidate) => candidate.instanceId === gesture.partId);
      if (!part) return;
      const point = this.view.toMetres(event.clientX, event.clientY);
      const size =
        gesture.handle === 'length'
          ? { lengthM: Math.min(snap(point.y - part.bottomM, LENGTH_SNAP_M), this.rules.tankMaxLengthM) }
          : { diameterM: Math.min(snap(2 * Math.abs(point.x - drawnX(part)), DIAMETER_SNAP_M), this.rules.tankMaxDiameterM) };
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
    const point = this.view.toMetres(event.clientX, event.clientY);
    const catalog = this.sim.catalog;

    if (gesture.kind === 'move' && gesture.dragging && this.overCanvas()) {
      const target = this.dropTarget(gesture.partId, true, point);
      if (target?.kind === 'column') this.edit(movePart(this.design, gesture.partId, target.index));
      if (target?.kind === 'side') this.place(moveSidePart(this.design, gesture.partId, target.alongM));
    } else if (gesture.kind === 'palette') {
      if (gesture.dragging && !this.overCanvas()) return;
      if (this.rules.parts && !this.rules.parts.has(gesture.partId)) return;
      const def = catalog.parts[gesture.partId]!;
      if (def.sideMount) {
        // A side part goes where it is dropped, or, clicked, beside the selected tank or capsule.
        let target = gesture.dragging ? this.dropTarget(gesture.partId, false, point) : null;
        if (!gesture.dragging) {
          const parent = assemble(this.design, catalog).allParts.find((part) => part.instanceId === this.selectedId);
          if (parent && (parent.def.tank || parent.def.command)) {
            target = { kind: 'side', parentId: parent.instanceId, node: 'left', alongM: snap(parent.heightM / 2, 0.1), x: 0, y: 0 };
          }
        }
        if (target?.kind !== 'side') {
          this.say(`Drag the ${def.name.toLowerCase()} onto the side of a tank or the capsule.`);
          return;
        }
        const added = addSidePart(this.design, catalog, gesture.partId, target.parentId, target.node, target.alongM, this.symmetric);
        if (this.place(added.blueprint)) this.selectedId = added.id;
        return;
      }
      // Dropped on the rocket: goes in that gap. Clicked, or dropped elsewhere on the panel: goes on the bottom of the core.
      const target = gesture.dragging ? this.dropTarget(gesture.partId, false, point) : null;
      const added =
        target?.kind === 'column'
          ? addPart(this.design, catalog, gesture.partId, target.index, target.column, this.symmetric)
          : addPart(this.design, catalog, gesture.partId, assemble(this.design, catalog).core.length);
      if (this.place(added.blueprint)) this.selectedId = added.id;
    }
  }
}

/** A tank's name with its size, so the fuel flow list tells tanks apart. */
function describePart(part: { readonly def: { readonly name: string; readonly tank?: unknown }; readonly diameterM: number; readonly heightM: number }): string {
  return part.def.tank ? `${part.def.name} ${part.diameterM.toFixed(2)} × ${part.heightM.toFixed(1)} m` : part.def.name;
}
