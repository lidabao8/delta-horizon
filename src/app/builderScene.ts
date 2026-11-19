import { withoutPlaces } from '../sim/vessel/placement';
import type { BuilderHandle, BuilderMarkers, BuilderView } from '../render/builderView/builderView';
import { FINE_GRID_M, GRID_M, columnTargetAt, nodeTargetAt, sideTargetAt, surfaceTargetAt, type DropTarget, type Probe } from '../render/builderView/targets';
import { drawnX } from '../render/flightView/vesselGraphic';
import type { Blueprint } from '../sim/data/blueprintSchema';
import type { PartDef } from '../sim/data/partSchema';
import type { Vec2 } from '../sim/math/vec2';
import { emptyWorkbench, type LoosePiece, type Workbench } from '../sim/save/workbench';
import { getBody } from '../sim/bodies/system';
import { assemble, type Assembly } from '../sim/vessel/assemble';
import { designIssues } from '../sim/vessel/blueprint';
import {
  defaultParams,
  hasManualStaging,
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
import { amend, canRedo, canUndo, record, redo, startHistory, undo, type History } from '../sim/vessel/history';
import { detachSection, sectionBlueprint, type Place, type Section } from '../sim/vessel/sections';
import type { SimContext } from '../sim/world/context';
import type { BuilderPanel, BuilderSelectionInfo, StagingRow } from '../ui/builderPanel';
import { builderMenuModel, type BuilderMenuAction } from '../ui/builderMenu';
import type { Action } from './bindings';
import { allowed, lockedIssues, type Allowed } from '../sim/career/tech';
import { builderMarkers, portMarks } from './builderMarkers';
import { decideDrop } from './builderDrop';
import { deltaVBudget } from '../sim/vessel/budget';
import { blockedEngineWarnings } from '../sim/vessel/builderWarnings';

/** A press must move this far before it counts as a drag rather than a click. */
const DRAG_THRESHOLD_PX = 5;
const LENGTH_SNAP_M = 0.1;
const DIAMETER_SNAP_M = 0.05;
/** With snapping off, sizes still round to this (m). */
const FREE_SIZE_STEP_M = 0.01;

/** What is being carried: a new part from the palette, a section lifted off the rocket, or a loose piece. */
interface Carry {
  readonly origin: 'new' | 'placed' | 'loose';
  readonly section: Section;
  /** The first root's piece, as a blueprint of its own, and its assembly (for drawing and sizing). */
  readonly assembly: Assembly;
  readonly rootDef: PartDef;
  /** The root part's centre in the piece's own drawing coordinates. */
  readonly rootCentre: Vec2;
  /** The rocket without the section (the rocket itself when a new part or a loose piece is carried). */
  readonly rest: Blueprint;
  /** Where the root's centre is, from the pointer, in table metres. */
  readonly grab: Vec2;
  /** The index of the carried piece in the loose list, for a loose piece. */
  readonly looseIndex: number | null;
  /** The table height the rocket's anchor had before the carry, so the rest does not drop. */
  readonly anchorY: number;
  moved: boolean;
  /** Picked up by a click: it follows the pointer until the next click. */
  sticky: boolean;
}

type Gesture =
  | { readonly kind: 'pan'; lastX: number; lastY: number }
  | { readonly kind: 'resize'; readonly handle: BuilderHandle; readonly partId: string }
  | { readonly kind: 'pressPart'; readonly partId: string; readonly startX: number; readonly startY: number; readonly copy: boolean }
  | { readonly kind: 'moveRocket'; lastX: number; lastY: number }
  | { readonly kind: 'pressLoose'; readonly index: number; readonly startX: number; readonly startY: number }
  | { readonly kind: 'carry' };

const snap = (value: number, step: number): number => Math.round(value / step) * step;

/**
 * The builder: it owns the workbench (the rocket and any loose sections) and
 * its undo history, turns mouse gestures into the pure builder operations,
 * and tells the view and the panel what to show. Parts move by drag and drop
 * only: a part (from the palette, off the rocket, or loose on the table) is
 * pressed, dragged and let go. Let go near a place it fits, it joins the
 * rocket there; let go anywhere else, it stays where it is, grayed out, loose.
 * All changes to the workbench go through `edit` and `commit`.
 */
/** The workbench with every blueprint's places taken off (see `BuilderScene.pinned`): the same object when there are none. */
function unplaced(workbench: Workbench): Workbench {
  const design = withoutPlaces(workbench.design);
  const loose = workbench.loose.map((piece) => {
    const blueprint = withoutPlaces(piece.blueprint);
    return blueprint === piece.blueprint ? piece : { ...piece, blueprint };
  });
  const same = design === workbench.design && loose.every((piece, index) => piece === workbench.loose[index]);
  return same ? workbench : { ...workbench, design, loose: same ? workbench.loose : loose };
}

export class BuilderScene {
  private history: History<Workbench>;
  private selectedId: string | null = null;
  private gesture: Gesture | null = null;
  private carry: Carry | null = null;
  private cursor = { x: 0, y: 0 };
  private altDown = false;
  /** Edits with the same tag (one drag, one slider movement) share a single undo step. */
  private continuousTag: string | null = null;
  private engineerPanelOpen = false;
  private active = false;
  private fitted = false;
  /** The body the engineer's panel measures TWR and sea-level figures against. */
  private engineerBodyId: string;
  /** Mirror symmetry: side parts and side-column parts go on in mirrored pairs. */
  private symmetric = true;
  /** Tank handles move in fixed steps (the setting "Snap tank sizes"), or freely to 0.01 m. */
  snapTankSizes: () => boolean = () => true;
  /** The setting "Snap to grid" (default on). */
  snapToGrid: () => boolean = () => true;
  private shiftDown = false;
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
  private budgetLegs: ReturnType<typeof deltaVBudget> | undefined;
  private readonly assemblies = new WeakMap<Blueprint, Assembly>();

  constructor(
    private readonly sim: SimContext,
    workbench: Workbench | Blueprint,
    private readonly view: BuilderView,
    private readonly panel: BuilderPanel,
    private readonly canvas: HTMLCanvasElement,
    private readonly onChange: (workbench: Workbench) => void,
  ) {
    this.history = startHistory(unplaced('design' in workbench ? workbench : emptyWorkbench(workbench)));
    this.rules = allowed(null, sim.catalog);
    this.engineerBodyId = sim.bodies.rootId;

    canvas.addEventListener('pointerdown', (event) => this.onCanvasDown(event));
    canvas.addEventListener('contextmenu', (event) => {
      if (!this.active) return;
      event.preventDefault();
      if (this.carry) {
        this.cancelCarry();
        return;
      }
      this.openMenu(event.clientX, event.clientY);
    });
    window.addEventListener('pointermove', (event) => this.onMove(event));
    window.addEventListener('pointerup', (event) => this.onUp(event));
    window.addEventListener('pointercancel', () => this.cancelCarry());
    // A part picked up by a click is put back if the next click lands on any panel other than the canvas or the parts list.
    window.addEventListener('pointerdown', (event) => {
      if (!this.carry?.sticky) return;
      const target = event.target as Element | null;
      if (target === canvas) return;
      // A click anywhere in the side panel puts the carried part there: it is deleted (a new part is just dropped).
      if (target?.closest('.builder-panel')) {
        this.cursor = { x: event.clientX, y: event.clientY };
        this.drop(event);
        return;
      }
      this.cancelCarry();
    });
    canvas.addEventListener(
      'wheel',
      (event) => {
        if (this.active) this.view.zoomBy(event.deltaY);
      },
      { passive: true },
    );
  }

  /** The rocket (never the loose sections, and never a part in the middle of being carried). */
  get design(): Blueprint {
    return this.history.present.design;
  }

  get workbench(): Workbench {
    return this.history.present;
  }

  /** How many loose sections are on the table. */
  get looseCount(): number {
    return this.history.present.loose.length;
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
    this.carry = null;
  }

  /** Opens a different design, starting a new undo history. Loose sections are left behind. */
  open(design: Blueprint): void {
    this.history = startHistory(emptyWorkbench(design));
    this.selectedId = null;
    this.continuousTag = null;
    this.carry = null;
    this.fitted = false;
    this.onChange(this.history.present);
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
    if (this.carry) return;
    this.history = undo(this.history);
    this.afterHistoryJump();
  }

  redo(): void {
    if (this.carry) return;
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
    if (!this.selectedId || this.carry) return;
    const next = removePart(this.design, this.sim.catalog, this.selectedId);
    if (next !== this.design) this.selectedId = null;
    this.edit(next);
  }

  /** A palette part was pressed: it is carried from now on, and a release without moving does nothing. */
  beginPaletteDrag(partId: string, event: PointerEvent): void {
    if (!this.active) return;
    if (this.carry?.sticky) {
      // Clicking the parts list while carrying drops the carried part there (deleting it).
      this.cursor = { x: event.clientX, y: event.clientY };
      this.drop(event);
      return;
    }
    if (this.carry) return;
    if (this.rules.parts && !this.rules.parts.has(partId)) return;
    const catalog = this.sim.catalog;
    const params = defaultParams(catalog, partId);
    const section: Section = { parts: [{ id: `${partId}-1`, partId, ...(params ? { params } : {}), attachedTo: null }], roots: [`${partId}-1`] };
    this.cursor = { x: event.clientX, y: event.clientY };
    this.startCarry('new', section, this.design, { x: 0, y: 0 }, null);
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
        if (this.carry) this.cancelCarry();
        else this.selectedId = null;
        return true;
      default:
        return false;
    }
  }

  // ---- Where things are on the table ---------------------------------------------------------

  /** The rocket as drawn: the design, or, during a carry, the design without the carried section. */
  private get shownDesign(): Blueprint {
    return this.carry?.rest ?? this.design;
  }

  private assemblyOf(blueprint: Blueprint): Assembly {
    let assembly = this.assemblies.get(blueprint);
    if (!assembly) {
      assembly = assemble(blueprint, this.sim.catalog);
      this.assemblies.set(blueprint, assembly);
    }
    return assembly;
  }

  /** The grid step for placing (m): the fine grid with Shift held, none with Alt or when snapping to the grid is off. */
  private gridStepM(): number {
    if (this.altDown || !this.snapToGrid()) return 0;
    return this.shiftDown ? FINE_GRID_M : GRID_M;
  }

  /** The point the loose sections are measured from: the command capsule's centre (else the first part), in rocket drawing metres. */
  private anchorOf(assembly: Assembly): Vec2 {
    const part = assembly.allParts.find((candidate) => candidate.def.command) ?? assembly.core[0];
    return part ? { x: drawnX(part), y: part.centreM } : { x: 0, y: 0 };
  }

  /** Where the rocket is drawn from the default place: the player's own offset, and during a carry a lift that keeps the anchor still. */
  private rocketOffset(assembly: Assembly): Vec2 {
    const rocket = this.history.present.rocket;
    const lift = this.carry ? this.carry.anchorY - (this.anchorOf(assembly).y + rocket.yM) : 0;
    return { x: rocket.xM, y: rocket.yM + lift };
  }

  /** A piece's assembly, and the centre of its root part in its own drawing coordinates. */
  private pieceOf(blueprint: Blueprint): { assembly: Assembly; rootCentre: Vec2 } {
    const assembly = this.assemblyOf(blueprint);
    const root = blueprint.parts.find((part) => part.attachedTo === null)!;
    const part = assembly.allParts.find((candidate) => candidate.instanceId === root.id);
    return { assembly, rootCentre: part ? { x: drawnX(part), y: part.centreM } : { x: 0, y: 0 } };
  }

  /** Each loose piece with where it is drawn (its drawing origin, in table metres), skipping the one being carried. */
  private looseDrawn(): { piece: LoosePiece; index: number; assembly: Assembly; offset: Vec2; rootCentre: Vec2 }[] {
    return this.history.present.loose.flatMap((piece, index) => {
      if (this.carry?.looseIndex === index) return [];
      const { assembly, rootCentre } = this.pieceOf(piece.blueprint);
      const offset = { x: piece.xM - rootCentre.x, y: piece.yM - rootCentre.y };
      return [{ piece, index, assembly, offset, rootCentre }];
    });
  }

  // ---- Carrying -------------------------------------------------------------------------------

  private startCarry(origin: Carry['origin'], section: Section, rest: Blueprint, grab: Vec2, looseIndex: number | null): void {
    const piece = sectionBlueprint('Section', section);
    const { assembly, rootCentre } = this.pieceOf(piece);
    const rootDef = this.sim.catalog.parts[section.parts.find((part) => part.id === section.roots[0])!.partId]!;
    const shown = this.assemblyOf(this.design);
    this.carry = {
      origin,
      section,
      assembly,
      rootDef,
      rootCentre,
      rest,
      grab,
      looseIndex,
      anchorY: this.anchorOf(shown).y + this.history.present.rocket.yM,
      moved: false,
      sticky: false,
    };
    this.gesture = { kind: 'carry' };
    this.continuousTag = null;
  }

  /** Puts everything back as it was before the carry; nothing was recorded. */
  private cancelCarry(): void {
    if (!this.carry) return;
    this.carry = null;
    this.gesture = null;
  }

  /** Where the carried root's centre is now, in table metres. */
  private carriedCentre(): Vec2 {
    const pointer = this.view.toMetres(this.cursor.x, this.cursor.y);
    return { x: pointer.x + this.carry!.grab.x, y: pointer.y + this.carry!.grab.y };
  }

  /** The place the carried section would join the rocket at its current position, with how to show it, or null. */
  private snapFor(carry: Carry, centre: Vec2): { place: Place; show: DropTarget } | null {
    const rest = this.assemblyOf(carry.rest);
    const offset = this.rocketOffset(rest);
    const point = { x: centre.x - offset.x, y: centre.y - offset.y };
    let target: DropTarget | null;
    if (carry.rootDef.sideMount) {
      target = sideTargetAt(rest, point, this.gridStepM());
    } else {
      const core = carry.assembly.core;
      const top = Math.max(...core.map((part) => part.bottomM + part.heightM)) - carry.rootCentre.y;
      const bottom = Math.min(...core.map((part) => part.bottomM)) - carry.rootCentre.y;
      const probe: Probe = { x: point.x, bottomY: point.y + bottom, topY: point.y + top };
      // Beside a tank or the capsule it hangs from the side (no decoupler); over the column it goes in a gap.
      const halfWidth = Math.max(...carry.assembly.core.map((part) => part.diameterM)) / 2;
      const column = columnTargetAt(rest, probe);
      const surface = carry.rootDef.command || carry.rootDef.decoupler ? null : surfaceTargetAt(rest, point, halfWidth, this.gridStepM());
      // Off the axis under or over a part's face (the capsule stays on the axis).
      const offAxis = carry.rootDef.command ? null : nodeTargetAt(rest, { ...probe, halfWidthM: halfWidth }, this.gridStepM());
      target = column?.kind === 'column' && column.face ? column : (surface ?? offAxis ?? column);
    }
    if (!target) return null;
    const place: Place =
      target.kind === 'column'
        ? { kind: 'column', column: target.column, index: target.index }
        : target.kind === 'node'
          ? { kind: 'node', parentId: target.parentId, node: target.node, acrossM: target.acrossM }
          : { kind: 'side', parentId: target.parentId, node: target.node, alongM: target.alongM };
    return { place, show: target };
  }

  /** Lets go of the carried section where it is. */
  private drop(event: PointerEvent): void {
    const carry = this.carry!;
    const centre = this.carriedCentre();
    this.carry = null;
    this.gesture = null;
    const element = document.elementFromPoint(event.clientX, event.clientY);
    const where = element === this.canvas ? 'rocketArea' : element?.closest('.builder-panel') ? 'palette' : 'elsewhere';
    const rest = this.assemblyOf(carry.rest);
    const result = decideDrop({
      catalog: this.sim.catalog,
      workbench: this.history.present,
      origin: carry.origin,
      section: carry.section,
      rest: carry.rest,
      looseIndex: carry.looseIndex,
      symmetric: this.symmetric,
      moved: carry.moved,
      where,
      centre,
      place: where === 'rocketArea' ? (this.snapFor(carry, centre)?.place ?? null) : null,
      axisX: this.rocketOffset(rest).x,
      rootName: carry.rootDef.name,
    });
    if (result.kind === 'note') this.say(result.text);
    else if (result.kind === 'commit') {
      this.commit(result.workbench);
      this.selectedId = result.select;
    }
  }

  frame(screenWidth: number, screenHeight: number): void {
    const shown = this.assemblyOf(this.shownDesign);
    if (!this.fitted) {
      this.view.fit(shown, screenHeight);
      this.fitted = true;
    }
    const full = this.assemblyOf(this.design);
    const selected = full.allParts.find((part) => part.instanceId === this.selectedId) ?? null;
    const stats = this.stats();
    const staging = this.stagingRows();
    // A chosen stage that an edit has removed falls back to the first.
    if (this.selectedStage !== null && !staging.some((row) => row.stage === this.selectedStage)) this.selectedStage = null;

    const carry = this.carry;
    const centre = carry ? this.carriedCentre() : null;
    const snap = carry && centre && carry.moved && this.overCanvas() ? this.snapFor(carry, centre) : null;
    const loose = this.looseDrawn();
    const rocketOffset = this.rocketOffset(shown);

    this.view.update({
      assembly: shown,
      selectedId: carry ? null : this.selectedId,
      selectedIsTank: !carry && Boolean(selected?.def.tank || selected?.def.resize),
      dropTarget: snap?.show ?? null,
      ghost:
        carry && centre && carry.moved
          ? { assembly: carry.assembly, offset: { x: centre.x - carry.rootCentre.x, y: centre.y - carry.rootCentre.y }, snapped: snap !== null }
          : null,
      loose: loose.map((entry) => ({ assembly: entry.assembly, offset: entry.offset })),
      markers: carry ? null : this.markers(stats),
      flow: carry ? [] : this.flowArrows(shown, selected?.instanceId ?? null),
      portMarks: [
        ...portMarks(shown),
        ...(carry && centre && carry.moved
          ? portMarks(carry.assembly).map((mark) => ({ ...mark, at: { x: mark.at.x + centre.x - carry.rootCentre.x - rocketOffset.x, y: mark.at.y + centre.y - carry.rootCentre.y - rocketOffset.y } }))
          : []),
      ],
      rocketOffset,
      screenWidth,
      screenHeight,
    });

    if (this.notice && this.notice.untilMs < performance.now()) this.notice = null;
    this.offCentre = stats.stages.some((stage) => stage.offCentre?.warning === true);
    this.panel.update({
      budget: { legs: this.budgetLegs ??= deltaVBudget(this.sim.bodies), haveMS: stats.totalVacuumDeltaVMS },
      name: this.design.name,
      selected,
      selectedInfo: selected ? this.selectionInfo(selected.instanceId) : null,
      canDeleteSelected: selected !== null && full.allParts.length > 1,
      canUndo: canUndo(this.history),
      canRedo: canRedo(this.history),
      issues: this.issues,
      warnings: [
        ...stats.stages.flatMap((stage) =>
          stage.offCentre?.warning
            ? [`Stage ${stage.stageNumber}: its thrust passes ${stage.offCentre.offsetM.toFixed(2)} m from the center of mass and will turn the rocket.`]
            : [],
        ),
        ...blockedEngineWarnings(full),
        ...(this.history.present.loose.length > 0
          ? [`${this.history.present.loose.length === 1 ? '1 loose section is' : `${this.history.present.loose.length} loose sections are`} on the table: not part of the rocket, not saved with the design, not launched.`]
          : []),
      ],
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

  /** Records a new state of the workbench as one undo step. */
  /** The same workbench with the rocket moved so that its capsule (the anchor) stays where it was on the table when the design changed. */
  private pinned(before: Workbench, afterPlaced: Workbench): Workbench {
    // The builder edits attachment trees and does not write places yet (Milestone SFS, session 2), so it works on blueprints without them.
    const after = unplaced(afterPlaced);
    if (after.design === before.design || after.rocket !== before.rocket) return after;
    const was = this.anchorOf(this.assemblyOf(before.design));
    const now = this.anchorOf(this.assemblyOf(after.design));
    const dy = was.y - now.y;
    const dx = was.x - now.x;
    return dx === 0 && dy === 0 ? after : { ...after, rocket: { xM: after.rocket.xM + dx, yM: after.rocket.yM + dy } };
  }

  private commit(wanted: Workbench): void {
    const present = this.history.present;
    const next = this.pinned(present, wanted);
    if (next.design === present.design && next.loose === present.loose && next.rocket === present.rocket) return;
    this.history = record(this.history, next);
    this.continuousTag = null;
    this.onChange(next);
  }

  /** Applies a new version of the design. With a tag, repeated edits fold into one undo step. */
  private edit(next: Blueprint, tag: string | null = null): void {
    if (next === this.design) return;
    const workbench = this.pinned(this.history.present, { ...this.history.present, design: next });
    this.history = tag !== null && tag === this.continuousTag ? amend(this.history, workbench) : record(this.history, workbench);
    this.continuousTag = tag;
    this.onChange(workbench);
  }

  private afterHistoryJump(): void {
    this.continuousTag = null;
    if (!this.design.parts.some((part) => part.id === this.selectedId)) this.selectedId = null;
    this.onChange(this.history.present);
  }

  private overCanvas(): boolean {
    return document.elementFromPoint(this.cursor.x, this.cursor.y) === this.canvas;
  }

  private onCanvasDown(event: PointerEvent): void {
    if (!this.active || event.button !== 0) return;
    if (this.carry?.sticky) {
      // The second click sets the carried part down.
      this.cursor = { x: event.clientX, y: event.clientY };
      this.altDown = event.altKey;
    this.shiftDown = event.shiftKey;
      this.drop(event);
      return;
    }
    if (this.carry) return;
    this.cursor = { x: event.clientX, y: event.clientY };
    this.altDown = event.altKey;
    this.shiftDown = event.shiftKey;
    const assembly = this.assemblyOf(this.design);
    const point = this.view.toMetres(event.clientX, event.clientY);
    const offset = this.rocketOffset(assembly);
    const local = { x: point.x - offset.x, y: point.y - offset.y };

    const selected = assembly.allParts.find((part) => part.instanceId === this.selectedId);
    const handle = selected?.def.tank || selected?.def.resize ? this.view.handleAt(selected, local) : null;
    if (selected && handle) {
      this.gesture = { kind: 'resize', handle, partId: selected.instanceId };
      this.continuousTag = null;
      return;
    }

    const part = this.view.partAt(assembly, local);
    if (part) {
      this.selectedId = part.instanceId;
      this.gesture = { kind: 'pressPart', partId: part.instanceId, startX: event.clientX, startY: event.clientY, copy: event.altKey };
      return;
    }
    for (const entry of [...this.looseDrawn()].reverse()) {
      if (this.view.partAt(entry.assembly, { x: point.x - entry.offset.x, y: point.y - entry.offset.y })) {
        this.selectedId = null;
        this.gesture = { kind: 'pressLoose', index: entry.index, startX: event.clientX, startY: event.clientY };
        return;
      }
    }
    this.selectedId = null;
    this.gesture = { kind: 'pan', lastX: event.clientX, lastY: event.clientY };
  }

  private onMove(event: PointerEvent): void {
    this.cursor = { x: event.clientX, y: event.clientY };
    this.altDown = event.altKey;
    this.shiftDown = event.shiftKey;
    const gesture = this.gesture;
    if (!this.active || !gesture) return;

    if (gesture.kind === 'pan') {
      this.view.panBy(event.clientX - gesture.lastX, event.clientY - gesture.lastY);
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
    } else if (gesture.kind === 'resize') {
      const assembly = this.assemblyOf(this.design);
      const part = assembly.allParts.find((candidate) => candidate.instanceId === gesture.partId);
      if (!part) return;
      const offset = this.rocketOffset(assembly);
      const raw = this.view.toMetres(event.clientX, event.clientY);
      const point = { x: raw.x - offset.x, y: raw.y - offset.y };
      const size =
        gesture.handle === 'length'
          ? { lengthM: Math.min(snap(point.y - part.bottomM, this.snapTankSizes() ? LENGTH_SNAP_M : FREE_SIZE_STEP_M), part.def.resize ? part.def.resize.maxLengthM : this.rules.tankMaxLengthM) }
          : { diameterM: Math.min(snap(2 * Math.abs(point.x - drawnX(part)), this.snapTankSizes() ? DIAMETER_SNAP_M : FREE_SIZE_STEP_M), part.def.resize ? Math.max(this.rules.tankMaxDiameterM, part.def.diameterM) : this.rules.tankMaxDiameterM) };
      this.edit(resizeTank(this.design, this.sim.catalog, gesture.partId, size), `resize-${gesture.partId}`);
    } else if (gesture.kind === 'moveRocket') {
      // The whole rocket (and the loose sections measured from it) slides on the table.
      const zoomed = this.view.toMetres(event.clientX, event.clientY);
      const before = this.view.toMetres(gesture.lastX, gesture.lastY);
      const rocket = this.history.present.rocket;
      const next = { ...this.history.present, rocket: { xM: rocket.xM + zoomed.x - before.x, yM: rocket.yM + zoomed.y - before.y } };
      this.history = this.continuousTag === 'rocket' ? amend(this.history, next) : record(this.history, next);
      this.continuousTag = 'rocket';
      this.onChange(next);
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
    } else if (gesture.kind === 'carry') {
      if (this.carry && !this.carry.moved) this.carry.moved = true;
    } else if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > DRAG_THRESHOLD_PX) {
      if (gesture.kind === 'pressPart') this.liftPart(gesture.partId, gesture.startX, gesture.startY, gesture.copy);
      else this.liftLoose(gesture.index, gesture.startX, gesture.startY);
    }
  }

  /** Arrows for the selected engine's fuel flow: each tank it draws on to the top of the engine. */
  private flowArrows(assembly: Assembly, selectedId: string | null): { from: Vec2; to: Vec2; tier: number }[] {
    const engine = assembly.allParts.find((part) => part.instanceId === selectedId && part.def.engine);
    if (!engine) return [];
    const to = { x: drawnX(engine), y: engine.bottomM + engine.heightM };
    return drainOrder(assembly, engine.instanceId).flatMap((tier, index) =>
      tier.flatMap((tankId) => {
        const tank = assembly.allParts.find((part) => part.instanceId === tankId);
        return tank ? [{ from: { x: drawnX(tank), y: tank.centreM }, to, tier: index }] : [];
      }),
    );
  }

  /** Right click on a placed part: select it and show its menu. */
  private openMenu(x: number, y: number): void {
    const assembly = this.assemblyOf(this.design);
    const offset = this.rocketOffset(assembly);
    const raw = this.view.toMetres(x, y);
    const part = this.view.partAt(assembly, { x: raw.x - offset.x, y: raw.y - offset.y });
    if (!part) return;
    this.selectedId = part.instanceId;
    const instance = staged(this.design, this.sim.catalog).parts.find((candidate) => candidate.id === part.instanceId);
    this.panel.showMenu(
      builderMenuModel({
        name: part.def.name,
        isEngine: Boolean(part.def.engine),
        thrustLimit: part.thrustLimit,
        isRadialDecoupler: Boolean(part.def.radialDecoupler),
        crossfeed: part.crossfeed,
        isTank: Boolean(part.def.tank || part.def.resize),
        stageNumber: instance?.stage !== undefined ? instance.stage + 1 : null,
        stageCount: this.stagingRows().length,
        canDelete: assembly.allParts.length > 1,
        mirrored: instance?.mirror !== undefined,
        minThrustLimit: this.rules.minThrustLimit,
      }),
      x,
      y,
    );
  }

  /** An item of the part menu was chosen, for the selected part. */
  applyMenuAction(action: BuilderMenuAction): void {
    const id = this.selectedId;
    if (!id || this.carry) return;
    const part = this.assemblyOf(this.design).allParts.find((candidate) => candidate.instanceId === id);
    if (!part) return;
    switch (action.kind) {
      case 'thrust':
        this.edit(setThrustLimit(this.design, this.sim.catalog, id, Math.max(action.fraction, this.rules.minThrustLimit)));
        break;
      case 'crossfeed':
        this.edit(setCrossfeed(this.design, this.sim.catalog, id, action.on));
        break;
      case 'resize':
        this.edit(
          resizeTank(this.design, this.sim.catalog, id, {
            ...(action.lengthDeltaM !== undefined ? { lengthM: Math.min(part.heightM + action.lengthDeltaM, this.rules.tankMaxLengthM) } : {}),
            ...(action.diameterDeltaM !== undefined ? { diameterM: Math.min(part.diameterM + action.diameterDeltaM, this.rules.tankMaxDiameterM) } : {}),
          }),
        );
        break;
      case 'stage':
        this.edit(setStage(this.design, this.sim.catalog, id, action.stage));
        break;
      case 'delete':
        this.deleteSelected();
        break;
    }
  }

  /** A press on a placed part turned into a drag: lift it with everything beyond it. */
  private liftPart(partId: string, startX: number, startY: number, copy: boolean): void {
    const assembly = this.assemblyOf(this.design);
    const part = assembly.allParts.find((candidate) => candidate.instanceId === partId);
    const result = detachSection(this.design, this.sim.catalog, partId, this.symmetric);
    this.gesture = null;
    if (!part || !result.ok) {
      this.say(result.ok ? 'That part is not on the rocket.' : result.reason);
      return;
    }
    if (result.rest === null) {
      // The capsule: the whole rocket slides on the table (a copy of everything is not offered).
      if (copy) this.say('Alt-click copies a section; the capsule is the whole rocket.');
      else this.gesture = { kind: 'moveRocket', lastX: startX, lastY: startY };
      return;
    }
    const offset = this.rocketOffset(assembly);
    const pressed = this.view.toMetres(startX, startY);
    const grab = { x: drawnX(part) + offset.x - pressed.x, y: part.centreM + offset.y - pressed.y };
    // Alt: a copy is carried and the rocket stays as it is.
    this.startCarry(copy ? 'new' : 'placed', result.section, copy ? this.design : result.rest, grab, null);
    this.carry!.moved = true;
    this.selectedId = null;
  }

  /** A press on a loose piece turned into a drag. */
  private liftLoose(index: number, startX: number, startY: number): void {
    const piece = this.history.present.loose[index];
    this.gesture = null;
    if (!piece) return;
    const root = piece.blueprint.parts.find((part) => part.attachedTo === null)!;
    const pressed = this.view.toMetres(startX, startY);
    const grab = { x: piece.xM - pressed.x, y: piece.yM - pressed.y };
    this.startCarry('loose', { parts: piece.blueprint.parts, roots: [root.id] }, this.design, grab, index);
    this.carry!.moved = true;
  }

  private onUp(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!this.active || !gesture) return;
    this.cursor = { x: event.clientX, y: event.clientY };
    this.altDown = event.altKey;
    this.shiftDown = event.shiftKey;
    this.continuousTag = null;
    if (gesture.kind === 'carry' && this.carry) {
      // A click (no movement) picks up and the part follows the pointer until the next click.
      if (!this.carry.moved && !this.carry.sticky) {
        this.carry.sticky = true;
        return;
      }
      if (this.carry.sticky) return;
      this.drop(event);
      return;
    }
    if (gesture.kind === 'pressPart') {
      // A click on a placed part picks it up too (the capsule only selects: it is the whole rocket).
      this.gesture = null;
      const root = this.design.parts.find((part) => this.sim.catalog.parts[part.partId]?.command);
      if (gesture.partId === root?.id) return;
      this.liftPart(gesture.partId, gesture.startX, gesture.startY, gesture.copy);
      if (this.carry) this.carry.sticky = true;
      return;
    }
    if (gesture.kind === 'pressLoose') {
      this.gesture = null;
      this.liftLoose(gesture.index, gesture.startX, gesture.startY);
      if (this.carry) this.carry.sticky = true;
      return;
    }
    this.gesture = null;
  }
}

/** A tank's name with its size, so the fuel flow list tells tanks apart. */
function describePart(part: { readonly def: { readonly name: string; readonly tank?: unknown }; readonly diameterM: number; readonly heightM: number }): string {
  return part.def.tank ? `${part.def.name} ${part.diameterM.toFixed(2)} × ${part.heightM.toFixed(1)} m` : part.def.name;
}
