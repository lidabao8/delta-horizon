import { withStoredPlaces } from '../sim/vessel/placement';
import { type Lifted, growthOf, deletePart, flipped, lift, mergePiece, newPiece, placeStrut, pairTwins, reorient, resizePlaced, rootOf, turned, twinOf, rectsOf, type Retreed } from '../sim/vessel/freeBuilder';
import type { BuilderHandle, BuilderMarkers, BuilderView } from '../render/builderView/builderView';
/** The builder's grid (m): parts snap by their edges to it, and Shift doubles its resolution. */
const GRID_M = 0.25;
const FINE_GRID_M = 0.125;
import { drawnX } from '../render/flightView/vesselGraphic';
import type { Blueprint } from '../sim/data/blueprintSchema';
import { staysUpright, type PartDef } from '../sim/data/partSchema';
import type { Vec2 } from '../sim/math/vec2';
import { blankWorkbench, emptyWorkbench, type LoosePiece, type Workbench } from '../sim/save/workbench';
import { structureNote, structurePreview } from '../sim/vessel/structurePreview';
import { getBody } from '../sim/bodies/system';
import { assemble, massParts, type Assembly } from '../sim/vessel/assemble';
import { designIssues } from '../sim/vessel/blueprint';
import {
  defaultParams,
  hasManualStaging,
  newDesign,
  renameDesign,
  resetStaging,
  restage,
  setCrossfeed,
  setSkin,
  setTaper,
  setInflatedDiameter,
  setLegDeployedAtLaunch,
  setStage,
  setThrustLimit,
} from '../sim/vessel/builder';
import { nextSkin, TANK_SKIN_ORDER, tankSkin } from '../render/tankSkins';
import { staged, vesselStats, type VesselStats } from '../sim/vessel/deltaV';
import { drainOrder } from '../sim/vessel/feed';
import { crossfeedOf } from '../sim/vessel/sizing';
import { amend, canRedo, canUndo, record, redo, startHistory, undo, type History } from '../sim/vessel/history';
import type { SimContext } from '../sim/world/context';
import type { BuilderPanel, BuilderSelectionInfo, StagingRow } from '../ui/builderPanel';
import { builderMenuModel, type BuilderMenuAction } from '../ui/builderMenu';
import type { Action } from './bindings';
import { allowed, lockedIssues, type Allowed } from '../sim/career/tech';
import { builderMarkers, portMarks } from './builderMarkers';
import { deltaVBudget } from '../sim/vessel/budget';
import { blockedEngineWarnings } from '../sim/vessel/builderWarnings';
import { launchChecklist } from '../sim/vessel/launchChecklist';

/** A press must move this far before it counts as a drag rather than a click. */
const DRAG_THRESHOLD_PX = 5;
/** With snapping off, sizes still round to this (m). */
const FREE_SIZE_STEP_M = 0.01;

/** What is being carried: a new part from the palette, a part lifted off the rocket (with what hangs beyond it), or a loose piece. */
interface Carry {
  readonly origin: 'new' | 'placed' | 'loose';
  /** The piece as a placed blueprint of its own (its root's place at 0, 0): turned and flipped while carried. */
  piece: Blueprint;
  /** Its assembly (for drawing and sizing). */
  assembly: Assembly;
  rootDef: PartDef;
  /** The root part's centre in the piece's own drawing coordinates. */
  rootCentre: Vec2;
  /** The rocket without the piece (the rocket itself when a new part or a loose piece is carried). */
  readonly rest: Blueprint;
  /** Where the root's centre is, from the pointer, in table metres. */
  readonly grab: Vec2;
  /** The index of the carried piece in the loose list, for a loose piece. */
  readonly looseIndex: number | null;
  /** The table height the rocket's anchor had before the carry, so the rest does not drop. */
  readonly anchorY: number;
  /** Mirror pairs the lift cut apart (see `Lifted.links`). */
  restore?: Pick<Lifted, 'links' | 'order'>;
  /** What lifting cut loose from the rocket besides the piece: it stays on the table. */
  orphans?: readonly LoosePiece[];
  /** The lifted part's mirror twin (still on the rocket), which goes with it in mirror mode when it is deleted. */
  twinId?: string;
  /** The twin that came off with it in mirror mode: put back loose if the piece is not set down on the rocket. */
  twinPiece?: Blueprint;
  moved: boolean;
  /** Picked up by a click: it follows the pointer until the next click. */
  sticky: boolean;
}

type Gesture =
  | { readonly kind: 'pan'; lastX: number; lastY: number }
  | { readonly kind: 'marquee'; readonly x0: number; readonly y0: number; x: number; y: number }
  | { readonly kind: 'resize'; readonly handle: BuilderHandle; readonly partId: string }
  | { readonly kind: 'pressPart'; readonly partId: string; readonly startX: number; readonly startY: number; readonly copy: boolean; readonly single: boolean }
  | { readonly kind: 'moveRocket'; lastX: number; lastY: number }
  | { readonly kind: 'pressLoose'; readonly index: number; readonly startX: number; readonly startY: number }
  | { readonly kind: 'carry' }
  | { readonly kind: 'strut'; readonly startX: number; readonly startY: number; dragging: boolean };

const snap = (value: number, step: number): number => Math.round(value / step) * step;

/** A stack decoupler's taper steps, top width over bottom: a plain cylinder, then three quarters, then a half. */
const TAPERS = [1, 0.75, 0.5];
const nextTaper = (fraction: number): { percent: number; nextPercent: number; next: number } => {
  const at = TAPERS.findIndex((step) => Math.abs(step - fraction) < 0.01);
  const next = TAPERS[(at + 1) % TAPERS.length]!;
  return { percent: Math.round(fraction * 100), nextPercent: Math.round(next * 100), next };
};

/**
 * The builder: it owns the workbench (the rocket and any loose sections) and
 * its undo history, turns mouse gestures into the pure builder operations,
 * and tells the view and the panel what to show. Parts move by drag and drop
 * only: a part (from the palette, off the rocket, or loose on the table) is
 * pressed, dragged and let go. Let go near a place it fits, it joins the
 * rocket there; let go anywhere else, it stays where it is, grayed out, loose.
 * All changes to the workbench go through `edit` and `commit`.
 */
/** The workbench with a place on every part (an old or new design written by the stacking rules gets theirs). */
function placedWorkbench(sim: SimContext, workbench: Workbench): Workbench {
  const design = withStoredPlaces(workbench.design, sim.catalog);
  const loose = workbench.loose.map((piece) => ({ ...piece, blueprint: withStoredPlaces(piece.blueprint, sim.catalog) }));
  return { ...workbench, design, loose };
}

/** What a bare table shows for its rocket. */
const NO_ASSEMBLY: Assembly = { core: [], allParts: [], columns: [], sideParts: [], heightM: 0, maxDiameterM: 0, lowestM: 0 };
const NO_STATS: VesselStats = { stages: [], totalMassKg: 0, totalVacuumDeltaVMS: 0, totalSeaLevelDeltaVMS: 0 };

export class BuilderScene {
  private history: History<Workbench>;
  private selectedId: string | null = null;
  private gesture: Gesture | null = null;
  private carry: Carry | null = null;
  private cursor = { x: 0, y: 0 };
  /** Edits with the same tag (one drag, one slider movement) share a single undo step. */
  private continuousTag: string | null = null;
  private engineerPanelOpen = false;
  /** Placing a strut end to end (2026-11-30): null when not; otherwise its first end once set, in place coordinates. */
  private strutMode: { a: Vec2 | null } | null = null;
  private active = false;
  private fitted = false;
  /** The body the engineer's panel measures TWR and sea-level figures against. */
  private engineerBodyId: string;
  /** Mirror symmetry: side parts and side-column parts go on in mirrored pairs. */
  private symmetric = true;
  /** Tank handles move in fixed steps (the setting "Snap tank sizes"), or freely to 0.01 m. */
  snapTankSizes: () => boolean = () => true;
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
  /** Parts researched but not yet used in a design (2026-12-01), marked "new" in the parts list. */
  private newParts: readonly string[] = [];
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
    this.history = startHistory(placedWorkbench(sim, 'design' in workbench ? workbench : emptyWorkbench(workbench)));
    this.rules = allowed(null, sim.catalog);
    this.engineerBodyId = sim.bodies.homeId;

    canvas.addEventListener('pointerdown', (event) => this.onCanvasDown(event));
    canvas.addEventListener('dblclick', (event) => this.onDoubleClick(event));
    canvas.addEventListener('contextmenu', (event) => {
      if (!this.active) return;
      event.preventDefault();
      if (this.strutMode) {
        this.strutMode = null;
        return;
      }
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
      if (target?.closest('.bp-parts')) {
        this.cursor = { x: event.clientX, y: event.clientY };
        this.drop(event);
        return;
      }
      this.cancelCarry();
    });
    canvas.addEventListener(
      'wheel',
      (event) => {
        if (!this.active) return;
        event.preventDefault();
        // Shift (or a pinch) zooms about the cursor; plain scrolling moves the table up and down like a page.
        if (event.shiftKey || event.ctrlKey) {
          // A browser on a Mac turns shift-scroll into sideways scroll: take whichever delta there is.
          const step = event.deltaY !== 0 ? event.deltaY : event.deltaX;
          const rect = canvas.getBoundingClientRect();
          this.view.zoomAt(event.ctrlKey ? step * 3 : step, event.clientX - rect.left, event.clientY - rect.top);
        } else this.view.panBy(-event.deltaX, -event.deltaY);
      },
      { passive: false },
    );
  }

  /** The rocket (never the loose sections, and never a part in the middle of being carried). */
  get design(): Blueprint {
    return this.history.present.design;
  }

  get workbench(): Workbench {
    return this.history.present;
  }

  /** Whether the table is bare (no rocket yet). */
  get blank(): boolean {
    return this.history.present.blank === true;
  }

  /** How many loose sections are on the table. */
  get looseCount(): number {
    return this.history.present.loose.length;
  }

  /** Why the design cannot be launched: problems with the stack, and anything not researched yet. */
  get issues(): string[] {
    if (this.blank) return ['the table is empty: place a part to start a rocket'];
    return [
      ...designIssues(this.design, this.sim.catalog),
      ...lockedIssues(this.design, this.rules, this.sim.catalog),
      ...this.launchIssues,
    ];
  }

  /** Sets the career's reasons the design cannot be launched (its mass and cost), recomputed every frame. */
  /** Sets the parts the list marks as new (researched, not yet used). */
  setNewParts(ids: readonly string[]): void {
    this.newParts = ids;
  }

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
    this.history = startHistory(placedWorkbench(this.sim, emptyWorkbench(design)));
    this.selectedId = null;
    this.continuousTag = null;
    this.carry = null;
    this.fitted = false;
    this.onChange(this.history.present);
  }

  /** A bare table: just the grid, ready for the first part. */
  startNew(): void {
    this.history = startHistory(blankWorkbench(withStoredPlaces(newDesign('Untitled rocket', this.sim.catalog), this.sim.catalog)));
    this.selectedId = null;
    this.continuousTag = null;
    this.carry = null;
    this.fitted = false;
    this.onChange(this.history.present);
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
    if (this.multi && !this.carry) {
      this.deleteMulti();
      return;
    }
    if (!this.selectedId || this.carry) return;
    // A rocket of one part: deleting it clears the rocket off the table.
    if (this.design.parts.length === 1 && this.design.parts[0]!.id === this.selectedId) {
      this.selectedId = null;
      this.commit({ ...blankWorkbench(this.design), loose: this.history.present.loose });
      return;
    }
    let result = deletePart(this.design, this.sim.catalog, this.selectedId);
    if (!result) return;
    // A twin goes with it (the menu says so).
    const twinId = this.design.parts.find((part) => part.id === this.selectedId)?.mirror;
    if (twinId !== undefined && result.rocket.parts.some((part) => part.id === twinId)) {
      const second = deletePart(result.rocket, this.sim.catalog, twinId);
      if (second) result = { rocket: second.rocket, loose: [...result.loose, ...second.loose] };
    }
    this.selectedId = null;
    this.commitRocket(result);
  }

  /** A double click on a palette part: it is picked up and stays with the pointer, no button held, until the next click. */
  carryPaletteSticky(partId: string): void {
    if (!this.active || this.carry) return;
    if (this.rules.parts && !this.rules.parts.has(partId)) return;
    if (this.startStrutMode(partId)) return;
    const catalog = this.sim.catalog;
    this.startCarry('new', newPiece(catalog, partId, defaultParams(catalog, partId)), this.design, { x: 0, y: 0 }, null);
    const carried = this.carry as Carry | null;
    if (carried) {
      carried.sticky = true;
      carried.moved = true;
    }
    this.gesture = { kind: 'carry' };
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
    if (this.startStrutMode(partId)) return;
    const catalog = this.sim.catalog;
    this.cursor = { x: event.clientX, y: event.clientY };
    this.startCarry('new', newPiece(catalog, partId, defaultParams(catalog, partId)), this.design, { x: 0, y: 0 }, null);
  }

  /**
   * A strut from the parts list is placed by its two ends (2026-11-30): a click sets the first end, then a click or the end of a drag
   * sets the second. The ends snap to the grid and need not touch anything. Returns false for any other part. Picking it again, the
   * pause key or a right click cancels.
   */
  private startStrutMode(partId: string): boolean {
    if (!this.sim.catalog.parts[partId]?.strut) return false;
    this.strutMode = this.strutMode ? null : { a: null };
    if (this.strutMode) this.say('Strut: click its first end, then click (or drag to) its second end. Esc cancels.');
    return true;
  }

  /** The pointer's place on the table in place coordinates (from the root's centre), its ends snapped to the grid. */
  private strutPoint(clientX: number, clientY: number): Vec2 {
    const point = this.view.toMetres(clientX, clientY);
    const offset = this.rocketOffset(this.design);
    const anchor = this.anchorOf(this.design);
    const rootPart = this.design.parts.find((part) => part.attachedTo === null);
    const rootRect = rootPart ? rectsOf(this.design, this.sim.catalog).get(rootPart.id) : undefined;
    const originY = rootRect ? rootRect.y0 : 0;
    const grid = this.gridStepM();
    const raw = { x: point.x - offset.x - anchor.x, y: point.y - offset.y - anchor.y };
    return { x: snap(raw.x, grid), y: originY + snap(raw.y - originY, grid) };
  }

  /** Puts the strut down from its first end to `b`. */
  private finishStrut(b: Vec2): void {
    const a = this.strutMode?.a;
    if (!a) return;
    let result = placeStrut(this.design, this.sim.catalog, a, b);
    if (!result.ok) {
      this.say(`No strut: ${result.reason}.`);
      this.strutMode = { a: null };
      return;
    }
    // In mirror mode a strut off the centre line gets its twin on the other side.
    if (this.symmetric && Math.abs(a.x + b.x) > 0.1) {
      const twin = placeStrut(result.rocket, this.sim.catalog, { x: -a.x, y: a.y }, { x: -b.x, y: b.y });
      if (twin.ok) result = { ...twin, rocket: pairTwins(twin.rocket, result.ids, twin.ids), loose: [...result.loose, ...twin.loose] };
    }
    this.strutMode = null;
    this.commitRocket(result);
    this.selectedId = null;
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
      case 'rotatePart':
      case 'rotatePartBack':
      case 'flipPart':
        this.reorientSelection(action === 'rotatePart' ? 'turn' : action === 'rotatePartBack' ? 'turnBack' : 'flip');
        return true;
      case 'toggleEngineerPanel':
        this.toggleEngineerPanel();
        return true;
      case 'zoomToFit':
        // Milestone UX: the view fits the rocket again on the next frame.
        this.fitted = false;
        return true;
      case 'pause':
        if (this.strutMode) this.strutMode = null;
        else if (this.carry) this.cancelCarry();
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
    if (this.blank && blueprint === this.history.present.design) return NO_ASSEMBLY;
    let assembly = this.assemblies.get(blueprint);
    if (!assembly) {
      assembly = assemble(blueprint, this.sim.catalog);
      this.assemblies.set(blueprint, assembly);
    }
    return assembly;
  }

  /** The grid step for placing (m): 0.25, and 0.125 with Shift held. */
  private gridStepM(): number {
    return this.shiftDown ? FINE_GRID_M : GRID_M;
  }

  /** A rocket's root centre in its own drawing coordinates: what the table is measured from, and what stays still when the design changes. */
  private anchorOf(blueprint: Blueprint): Vec2 {
    return this.pieceOf(blueprint).rootCentre;
  }

  /** Where the rocket is drawn from the default place: the player's own offset, and during a carry a lift that keeps the anchor still. */
  private rocketOffset(blueprint: Blueprint): Vec2 {
    const rocket = this.history.present.rocket;
    const lift = this.carry ? this.carry.anchorY - (this.anchorOf(blueprint).y + rocket.yM) : 0;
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

  private startCarry(origin: Carry['origin'], piece: Blueprint, rest: Blueprint, grab: Vec2, looseIndex: number | null): void {
    const { assembly, rootCentre } = this.pieceOf(piece);
    const rootDef = this.sim.catalog.parts[piece.parts.find((part) => part.attachedTo === null)!.partId]!;
    this.carry = {
      origin,
      piece,
      assembly,
      rootDef,
      rootCentre,
      rest,
      grab,
      looseIndex,
      anchorY: this.anchorOf(this.design).y + this.history.present.rocket.yM,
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

  /** Turns or flips the carried piece about its root (a new piece, the piece in hand). */
  private reorientCarry(how: 'turn' | 'turnBack' | 'flip'): void {
    const carry = this.carry!;
    if (how !== 'flip' && carry.piece.parts.some((part) => staysUpright(this.sim.catalog.parts[part.partId]!))) {
      this.say('Landing legs, launch clamps and side docking ports stay upright.');
      return;
    }
    carry.piece = how === 'flip' ? flipped(carry.piece) : turned(carry.piece, how === 'turnBack');
    const { assembly, rootCentre } = this.pieceOf(carry.piece);
    carry.assembly = assembly;
    carry.rootCentre = rootCentre;
  }

  /** Turns or flips what is carried, or the selected part where it stands. */
  private reorientSelection(how: 'turn' | 'turnBack' | 'flip'): void {
    if (this.carry) {
      this.reorientCarry(how);
      return;
    }
    if (!this.selectedId) return;
    const result = reorient(this.design, this.sim.catalog, this.selectedId, how);
    if (!result.ok) {
      this.say(`Cannot ${how === 'flip' ? 'flip' : 'turn'} it there: ${result.reason}.`);
      return;
    }
    this.selectedId = result.ids[0] ?? null;
    this.commitRocket(result);
  }

  /**
   * The nearest place a carried piece snaps to, on a grid (0.25 m; 0.125 m with Shift) and nothing else: no pull toward other
   * parts. Each axis moves the piece the least that puts one of its edges on a grid line (across, its middle line too), so
   * parts whose sizes are on the grid always meet face to face. The grid is measured from the rocket's centre line, and up
   * from the root part's base. `joins` when letting go there would attach it.
   */
  private snapFor(carry: Carry, centre: Vec2): { local: Vec2; joins: boolean; reason: string | null } {
    const rest = carry.rest;
    const offset = this.rocketOffset(rest);
    const rootDrawn = this.anchorOf(rest);
    const raw = { x: centre.x - offset.x - rootDrawn.x, y: centre.y - offset.y - rootDrawn.y };
    const catalog = this.sim.catalog;
    const grid = this.gridStepM();
    const mine = [...rectsOf(carry.piece, catalog).values()];
    const rootPart = rest.parts.find((part) => part.attachedTo === null);
    const rootRect = rootPart ? rectsOf(rest, catalog).get(rootPart.id) : undefined;
    const originY = rootRect ? rootRect.y0 : 0;
    const x0 = Math.min(...mine.map((rect) => rect.x0)) + raw.x;
    const x1 = Math.max(...mine.map((rect) => rect.x1)) + raw.x;
    const y0 = Math.min(...mine.map((rect) => rect.y0)) + raw.y;
    const y1 = Math.max(...mine.map((rect) => rect.y1)) + raw.y;
    // The smallest move that puts one of `keys` on a grid line measured from `origin`.
    const nearest = (keys: readonly number[], origin: number): number => {
      let best = 0;
      let bestSize = Infinity;
      for (const key of keys) {
        const delta = origin + snap(key - origin, grid) - key;
        if (Math.abs(delta) < bestSize - 1e-9) {
          best = delta;
          bestSize = Math.abs(delta);
        }
      }
      return best;
    };
    // A face of the rocket within half a grid step wins over the grid (2026-12-01): a part's faces need not be on the grid (a
    // 1.25 m tank puts a radial decoupler's outer face at 0.875 m), and a carried part must still be able to meet them.
    const faces = [...rectsOf(rest, catalog).values()];
    const shared = (a0: number, a1: number, b0: number, b1: number): boolean => Math.min(a1, b1) - Math.max(a0, b0) > 0.05;
    const faceMove = (axis: 'x' | 'y'): number | null => {
      let best: number | null = null;
      for (const face of faces) {
        const beside = axis === 'x' ? shared(y0, y1, face.y0, face.y1) : shared(x0, x1, face.x0, face.x1);
        if (!beside) continue;
        const moves = axis === 'x' ? [face.x1 - x0, face.x0 - x1] : [face.y1 - y0, face.y0 - y1];
        for (const move of moves) if (Math.abs(move) <= grid / 2 + 1e-9 && (best === null || Math.abs(move) < Math.abs(best))) best = move;
      }
      return best;
    };
    const at = { x: raw.x + (faceMove('x') ?? nearest([x0, x1, (x0 + x1) / 2], 0)), y: raw.y + (faceMove('y') ?? nearest([y0, y1], originY)) };
    const result = mergePiece(rest, carry.piece, catalog, at.x, at.y);
    return { local: at, joins: result.ok, reason: result.ok ? null : result.reason };
  }

  /** The table position of a rocket's root centre. */
  private rootTable(blueprint: Blueprint): Vec2 {
    const offset = this.rocketOffset(blueprint);
    const anchor = this.anchorOf(blueprint);
    return { x: offset.x + anchor.x, y: offset.y + anchor.y };
  }

  /** Lets go of the carried piece where it is. */
  private drop(event: PointerEvent): void {
    const carry = this.carry!;
    const centre = this.carriedCentre();
    const element = document.elementFromPoint(event.clientX, event.clientY);
    const where = element === this.canvas ? 'rocketArea' : element?.closest('.bp-parts') ? 'palette' : 'elsewhere';
    // Worked out while the carry still shows (the rocket is drawn lifted during it).
    const spot = where === 'rocketArea' && carry.moved ? this.snapFor(carry, centre) : null;
    const origin = this.rootTable(carry.rest);
    this.carry = null;
    this.gesture = null;
    const present = this.history.present;
    const withoutCarried = [...(carry.origin === 'loose' ? present.loose.filter((_, index) => index !== carry.looseIndex) : present.loose), ...(carry.orphans ?? [])];
    if (!carry.moved) return;
    if (present.blank && where === 'rocketArea' && carry.origin !== 'placed') {
      // On a bare table the first part set down is the rocket.
      const anchor = this.anchorOf(carry.piece);
      const step = this.gridStepM();
      const at = step > 0 ? { x: Math.round(centre.x / step) * step, y: Math.round(centre.y / step) * step } : centre;
      this.selectedId = null;
      this.commit({ design: { ...carry.piece, name: present.design.name }, loose: withoutCarried, rocket: { xM: at.x - anchor.x, yM: at.y - anchor.y } });
      return;
    }
    if (where === 'palette') {
      // Dropped on the parts list: a new part is dropped, a lifted one deleted.
      if (carry.origin === 'placed') {
        // Only the part itself is deleted (2026-12-01): what hung from it stays on the table, grayed out and loose where it was,
        // as the Delete key leaves it. In mirror mode the part's twin goes with it.
        const pickedId = rootOf(carry.piece).id;
        let result: Retreed | null = deletePart(present.design, this.sim.catalog, pickedId);
        const twinId = carry.twinId;
        if (result && this.symmetric && twinId !== undefined && result.rocket.parts.some((part) => part.id === twinId)) {
          const second = deletePart(result.rocket, this.sim.catalog, twinId);
          if (second) result = { rocket: second.rocket, loose: [...result.loose, ...second.loose] };
        }
        if (result) this.commitRocket(result, present.loose, this.rootTable(present.design));
        else this.commitRocket({ rocket: carry.rest, loose: [] }, withoutCarried, origin);
      }
      else if (carry.origin === 'loose') this.commit({ ...present, loose: withoutCarried });
      return;
    }
    if (spot?.joins) {
      let merged = mergePiece(carry.rest, carry.piece, this.sim.catalog, spot.local.x, spot.local.y, carry.restore);
      if (merged.ok && this.symmetric && carry.origin !== 'loose' && Math.abs(spot.local.x) > 0.05) {
        const twin = mergePiece(merged.rocket, twinOf(carry.piece), this.sim.catalog, -spot.local.x, spot.local.y);
        if (twin.ok) merged = { ...twin, rocket: pairTwins(twin.rocket, merged.ids, twin.ids), loose: [...merged.loose, ...twin.loose] };
      }
      if (merged.ok) {
        // A part set down from the parts list is not selected (no part window pops up over the build); one moved stays selected.
        this.selectedId = carry.origin === 'placed' ? (merged.ids[0] ?? null) : null;
        this.commitRocket(merged, withoutCarried, origin);
        return;
      }
    } else if (spot?.reason && spot.reason !== 'it would join nothing') {
      // It would overlap the rocket: it stays where it was let go, grayed out and loose (as in SFS), not snapped back.
      this.say(`Loose: it does not fit there (${spot.reason}), so it is not part of the rocket.`);
      const piece: LoosePiece = { blueprint: carry.piece, xM: centre.x, yM: centre.y };
      this.commit({ ...present, design: carry.origin === 'placed' ? carry.rest : this.design, loose: [...withoutCarried, piece, ...this.looseTwin(carry, centre)] });
      return;
    }
    // Anywhere else it stays on the table where it is, grayed out, loose.
    const loose: LoosePiece = { blueprint: carry.piece, xM: centre.x, yM: centre.y };
    const rest = carry.origin === 'placed' ? carry.rest : this.design;
    this.commit({ ...present, design: rest, loose: [...withoutCarried, loose, ...this.looseTwin(carry, centre)] });
    if (carry.origin === 'new') this.say('Loose: it touches nothing, so it is not part of the rocket.');
  }

  /** The mirror image of each carried piece, made once so its drawing is too. */
  private readonly twinPieces = new WeakMap<Blueprint, Blueprint>();

  /** The twin that came off with a part in mirror mode, left loose on the other side of the rocket when the part is not set down on it. */
  private looseTwin(carry: Carry, centre: Vec2): LoosePiece[] {
    if (!carry.twinPiece) return [];
    const axisX = this.rootTable(carry.rest).x;
    return [{ blueprint: twinOf(carry.piece), xM: 2 * axisX - centre.x, yM: centre.y }];
  }

  /** In mirror mode the other half of a part being placed: its mirror image on the other side of the rocket, shown as the preview too. */
  private twinGhost(carry: Carry | null, spot: { readonly local: Vec2; readonly joins: boolean } | null, rocketOffset: Vec2): { assembly: Assembly; offset: Vec2; snapped: boolean } | null {
    if (!carry || !carry.moved || !this.symmetric || carry.origin === 'loose') return null;
    const root = this.anchorOf(carry.rest);
    // Where the carried part is, from the rocket's root: its snap spot, or (where it fits nowhere, overlapping) where it is held.
    const centre = this.carriedCentre();
    const local = spot?.local ?? (centre ? { x: centre.x - (rocketOffset.x + root.x), y: centre.y - (rocketOffset.y + root.y) } : null);
    if (!local || Math.abs(local.x) <= 0.05) return null;
    let mirrored = this.twinPieces.get(carry.piece);
    if (!mirrored) {
      mirrored = twinOf(carry.piece);
      this.twinPieces.set(carry.piece, mirrored);
    }
    const twin = this.pieceOf(mirrored);
    const at = { x: rocketOffset.x + root.x - local.x, y: rocketOffset.y + root.y + local.y };
    return { assembly: twin.assembly, offset: { x: at.x - twin.rootCentre.x, y: at.y - twin.rootCentre.y }, snapped: spot?.joins === true };
  }

  /** Records a changed rocket, with what came apart from it left on the table where it was, and keeps staging in step. `origin` is where the rocket's root centre was. */
  private commitRocket(result: Pick<Retreed, 'loose'> & { readonly rocket: Blueprint }, keep: readonly LoosePiece[] = this.history.present.loose, origin: Vec2 = this.rootTable(this.design)): void {
    const next = restage(this.design, result.rocket, this.sim.catalog);
    const coming = result.loose.map((entry) => ({ blueprint: entry.blueprint, xM: origin.x + entry.at.x, yM: origin.y + entry.at.y }));
    this.commit({ ...this.history.present, design: next, loose: [...keep, ...coming] });
  }

  frame(screenWidth: number, screenHeight: number): void {
    const shown = this.assemblyOf(this.shownDesign);
    if (!this.fitted) {
      this.view.fit(shown, screenHeight);
      this.fitted = true;
    }
    const full = this.assemblyOf(this.design);
    const selected = massParts(full).find((part) => part.instanceId === this.selectedId) ?? null;
    const stats = this.stats();
    const staging = this.stagingRows();
    // A chosen stage that an edit has removed falls back to the first.
    if (this.selectedStage !== null && !staging.some((row) => row.stage === this.selectedStage)) this.selectedStage = null;

    const carry = this.carry;
    const centre = carry ? this.carriedCentre() : null;
    const spot = carry && centre && carry.moved && this.overCanvas() ? this.snapFor(carry, centre) : null;
    const loose = this.looseDrawn();
    const rocketOffset = this.rocketOffset(this.shownDesign);

    this.view.update({
      assembly: shown,
      selectedId: carry ? null : this.selectedId,
      selectedIsTank: !carry && Boolean(selected?.def.tank || selected?.def.resize) && selected?.turns === undefined,
      handleAtBottom: selected !== null && this.growsDown(full, selected),
      ghost:
        carry && centre && carry.moved
          ? { assembly: carry.assembly, offset: ghostOffset(carry, centre, spot, rocketOffset, this.anchorOf(carry.rest)), snapped: spot?.joins === true }
          : null,
      multiBoxes: this.multiBoxes(rocketOffset),
      strutPreview: this.strutPreview(),
      ghostTwin: this.twinGhost(carry, spot, rocketOffset),
      loose: loose.map((entry) => ({ assembly: entry.assembly, offset: entry.offset })),
      highlightLoose: performance.now() < this.looseFlashUntilMs,
      markers: carry ? null : this.markers(stats),
      flow: carry ? [] : this.flowArrows(shown, selected?.instanceId ?? null),
      portMarks: [
        ...portMarks(shown),
        ...(carry && centre && carry.moved
          ? portMarks(carry.assembly).map((mark) => {
              const offset = ghostOffset(carry, centre, spot, rocketOffset, this.anchorOf(carry.rest));
              return { ...mark, at: { x: mark.at.x + offset.x - rocketOffset.x, y: mark.at.y + offset.y - rocketOffset.y } };
            })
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
      canDeleteSelected: selected !== null && (selected.parentId !== null || this.design.parts.length === 1),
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
        ...this.checklist,
        ...(this.history.present.loose.length > 0
          ? [`${this.history.present.loose.length === 1 ? '1 loose section is' : `${this.history.present.loose.length} loose sections are`} on the table: not part of the rocket, not saved with the design, not launched.`]
          : []),
      ],
      stats,
      engineerPanelOpen: this.engineerPanelOpen,
      engineerBodyId: this.engineerBodyId,
      structureNote: this.blank ? '' : structureNote(structurePreview(this.assemblyOf(this.design), getBody(this.sim.bodies, this.engineerBodyId), this.sim.catalog.tuning), this.sim.catalog.tuning),
      engineerBodies: this.sim.bodies.list.filter((body) => !body.isStar).map((body) => ({ id: body.id, name: body.name })),
      minThrustLimit: this.rules.minThrustLimit,
      lockedParts: this.rules.parts ? this.sim.catalog.partList.filter((part) => !this.rules.parts!.has(part.id)).map((part) => part.id) : [],
      newParts: this.newParts,
      symmetric: this.symmetric,
      notice: this.notice?.text ?? null,
      staging,
      selectedStage: this.selectedStage,
      manualStaging: !this.blank && hasManualStaging(this.design, this.sim.catalog),
    });
  }

  /** The engineer's figures for the design, against the chosen body. */
  private stats(): VesselStats {
    if (this.blank) return NO_STATS;
    const body = getBody(this.sim.bodies, this.engineerBodyId);
    const tuning = this.sim.catalog.tuning;
    try {
      return vesselStats(staged(this.design, this.sim.catalog), this.sim.catalog, {
        gravityMS2: body.mu / body.radiusM ** 2,
        seaLevelPressurePa: body.atmosphere?.seaLevelPressurePa ?? 0,
        control: { minRadS2: tuning.turnAcceleration.minRadS2, maxRadS2: tuning.turnAcceleration.maxRadS2, warnFraction: tuning.thrustOffsetWarnFraction },
      });
    } catch {
      // A half-built rocket (a decoupler with nothing above it, say) has no stage figures yet; the builder must not stop drawing.
      return NO_STATS;
    }
  }

  /** Centre of mass full and empty, and the chosen stage's centre of thrust (the first stage's if none is chosen). */
  private markers(stats: VesselStats): BuilderMarkers {
    if (this.blank) return builderMarkers(NO_ASSEMBLY, stats, null);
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
      crossfeed: instance ? crossfeedOf(this.sim.catalog.parts[instance.partId]!, instance.params) : false,
      mirrored: instance?.mirror !== undefined,
    };
  }

  /** The staging list: each stage's parts, a twin pair shown once. */
  /** Shows or hides the engineer's panel (the Tab key, or the builder's toolbar). */
  toggleEngineerPanel(): void {
    this.engineerPanelOpen = !this.engineerPanelOpen;
  }

  private stagingRows(): StagingRow[] {
    if (this.blank) return [];
    const design = staged(this.design, this.sim.catalog);
    const stages = [...new Set(design.parts.flatMap((part) => (part.stage === undefined ? [] : [part.stage])))].sort((a, b) => a - b);
    return stages.map((stage) => {
      const parts = design.parts.filter((part) => part.stage === stage);
      const shown = parts.filter((part) => !part.mirror || !parts.some((other) => other.id === part.mirror) || part.id < part.mirror);
      return {
        stage,
        parts: shown.map((part) => ({
          id: part.id,
          partId: part.partId,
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
  private pinned(before: Workbench, after: Workbench): Workbench {
    if (after.design === before.design || after.rocket !== before.rocket) return after;
    const was = this.anchorOf(before.design);
    const now = this.anchorOf(after.design);
    const dy = was.y - now.y;
    const dx = was.x - now.x;
    return dx === 0 && dy === 0 ? after : { ...after, rocket: { xM: after.rocket.xM + dx, yM: after.rocket.yM + dy } };
  }

  private commit(wanted: Workbench): void {
    const present = this.history.present;
    // Loose parts are single parts: a loose section falls apart into the parts it was made of, each movable on its own.
    const single = wanted.loose.some((piece) => piece.blueprint.parts.length > 1) ? { ...wanted, loose: wanted.loose.flatMap(explodeLoose) } : wanted;
    const next = this.pinned(present, single);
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

  /**
   * A double click on a part picks it up and it stays with the pointer, with no button held, until the next click sets it down
   * (a loose part is picked up the same way; the root part slides the whole rocket instead).
   */
  private onDoubleClick(event: MouseEvent): void {
    if (!this.active || event.button !== 0 || this.carry) return;
    this.cursor = { x: event.clientX, y: event.clientY };
    const point = this.view.toMetres(event.clientX, event.clientY);
    const offset = this.rocketOffset(this.design);
    const local = { x: point.x - offset.x, y: point.y - offset.y };
    const part = this.view.partAt(this.assemblyOf(this.design), local);
    if (part) {
      this.liftPart(part.instanceId, event.clientX, event.clientY, false, true);
    } else {
      for (const entry of [...this.looseDrawn()].reverse()) {
        if (this.view.partAt(entry.assembly, { x: point.x - entry.offset.x, y: point.y - entry.offset.y })) {
          this.liftLoose(entry.index, event.clientX, event.clientY);
          break;
        }
      }
    }
    const carried = this.carry as Carry | null;
    if (carried) carried.sticky = true;
    this.gesture = carried ? { kind: 'carry' } : null;
  }

  private onCanvasDown(event: PointerEvent): void {
    if (this.active && event.button === 1 && !this.carry) {
      // The middle button drags the table.
      event.preventDefault();
      this.gesture = { kind: 'pan', lastX: event.clientX, lastY: event.clientY };
      return;
    }
    if (!this.active || event.button !== 0) return;
    if (this.carry?.sticky) {
      // The second click sets the carried part down.
      this.cursor = { x: event.clientX, y: event.clientY };
      this.shiftDown = event.shiftKey;
      this.drop(event);
      return;
    }
    if (this.carry) return;
    if (this.strutMode) {
      this.cursor = { x: event.clientX, y: event.clientY };
      this.shiftDown = event.shiftKey;
      const point = this.strutPoint(event.clientX, event.clientY);
      if (!this.strutMode.a) {
        this.strutMode.a = point;
        this.gesture = { kind: 'strut', startX: event.clientX, startY: event.clientY, dragging: false };
      } else this.finishStrut(point);
      return;
    }
    this.multi = null;
    this.cursor = { x: event.clientX, y: event.clientY };
    this.shiftDown = event.shiftKey;
    const assembly = this.assemblyOf(this.design);
    const point = this.view.toMetres(event.clientX, event.clientY);
    const offset = this.rocketOffset(this.design);
    const local = { x: point.x - offset.x, y: point.y - offset.y };

    const selected = massParts(assembly).find((part) => part.instanceId === this.selectedId);
    const handle = (selected?.def.tank || selected?.def.resize) && selected.turns === undefined ? this.view.handleAt(selected, local, this.growsDown(assembly, selected)) : null;
    if (selected && handle) {
      this.gesture = { kind: 'resize', handle, partId: selected.instanceId };
      this.continuousTag = null;
      return;
    }

    const part = this.view.partAt(assembly, local);
    if (part) {
      this.selectedId = part.instanceId;
      this.gesture = { kind: 'pressPart', partId: part.instanceId, startX: event.clientX, startY: event.clientY, copy: event.altKey, single: !(event.ctrlKey || event.metaKey) };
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
    this.multi = null;
    // A drag on empty table draws a rectangle that picks every part it touches, even a little (the wheel scrolls the table).
    this.gesture = { kind: 'marquee', x0: event.clientX, y0: event.clientY, x: event.clientX, y: event.clientY };
  }

  private onMove(event: PointerEvent): void {
    this.cursor = { x: event.clientX, y: event.clientY };
    this.shiftDown = event.shiftKey;
    const gesture = this.gesture;
    if (!this.active || !gesture) return;

    if (gesture.kind === 'marquee') {
      gesture.x = event.clientX;
      gesture.y = event.clientY;
      this.showMarquee(gesture);
    } else if (gesture.kind === 'pan') {
      this.view.panBy(event.clientX - gesture.lastX, event.clientY - gesture.lastY);
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
    } else if (gesture.kind === 'resize') {
      const assembly = this.assemblyOf(this.design);
      const part = massParts(assembly).find((candidate) => candidate.instanceId === gesture.partId);
      if (!part) return;
      const offset = this.rocketOffset(this.design);
      const raw = this.view.toMetres(event.clientX, event.clientY);
      const point = { x: raw.x - offset.x, y: raw.y - offset.y };
      const size =
        gesture.handle === 'length'
          ? { lengthM: Math.min(snap(this.growsDown(assembly, part) ? part.bottomM + part.heightM - point.y : point.y - part.bottomM, this.snapTankSizes() ? this.gridStepM() : FREE_SIZE_STEP_M), part.def.resize ? part.def.resize.maxLengthM : this.rules.tankMaxLengthM) }
          : { diameterM: Math.min(snap(2 * Math.abs(point.x - drawnX(part)), this.snapTankSizes() ? this.gridStepM() : FREE_SIZE_STEP_M), part.def.resize ? Math.max(this.rules.tankMaxDiameterM, part.def.diameterM) : this.rules.tankMaxDiameterM) };
      this.resize(gesture.partId, size, `resize-${gesture.partId}`);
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
    } else if (gesture.kind === 'strut') {
      if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > DRAG_THRESHOLD_PX) gesture.dragging = true;
    } else if (gesture.kind === 'carry') {
      if (this.carry && !this.carry.moved) this.carry.moved = true;
    } else if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > DRAG_THRESHOLD_PX) {
      if (gesture.kind === 'pressPart') this.liftPart(gesture.partId, gesture.startX, gesture.startY, gesture.copy, gesture.single);
      else this.liftLoose(gesture.index, gesture.startX, gesture.startY);
    }
  }

  /** Whether a standing part grows toward the tail when it is lengthened (the part it hangs from is above it). */
  private growsDown(_assembly: Assembly, part: { readonly instanceId: string }): boolean {
    return growthOf(this.design, part.instanceId).y < 0;
  }

  /** Resizes a tank on the rocket; what hangs past it moves, and a size that would overlap is refused with a note. */
  private resize(partId: string, size: { lengthM?: number; diameterM?: number }, tag: string | null = null): void {
    const result = resizePlaced(this.design, this.sim.catalog, partId, size);
    if (!result.ok) {
      this.say(`It does not fit: ${result.reason}.`);
      return;
    }
    const next = restage(this.design, result.rocket, this.sim.catalog);
    this.edit(next, tag);
    if (result.loose.length > 0) this.say('Some parts came loose when the tank changed size.');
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
    const offset = this.rocketOffset(this.design);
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
        ...(part.def.tank ? { skin: { name: tankSkin(part.skin).name, next: nextSkin(part.skin), nextName: tankSkin(nextSkin(part.skin) ?? undefined).name, current: part.skin ?? null, swatches: TANK_SKIN_ORDER.map((id) => ({ id: id === 'white' ? null : id, name: tankSkin(id).name, color: tankSkin(id).body, band: tankSkin(id).band })) } } : {}),
        ...(part.def.leg ? { legAtLaunch: { deployed: instance?.params?.deployedAtLaunch === true } } : {}),
        ...(part.def.decoupler && part.def.resize ? { taper: nextTaper(part.topFraction ?? 1) } : {}),
        ...(part.def.tank?.inflatable
          ? { inflatedSize: { diameterM: part.inflatedDiameterM ?? part.def.tank.inflatable.defaultDiameterM, minM: part.def.tank.inflatable.minDiameterM, maxM: part.def.tank.inflatable.maxDiameterM } }
          : {}),
        stageNumber: instance?.stage !== undefined ? instance.stage + 1 : null,
        stageCount: this.stagingRows().length,
        canDelete: part.parentId !== null,
        canTurn: part.parentId !== null && !staysUpright(part.def),
        mirrored: instance?.mirror !== undefined,
        minThrustLimit: this.rules.minThrustLimit,
        // Parts an action group can do something with (Milestone UX).
        ...(part.def.engine || part.def.leg || part.def.parachute || part.def.light || part.def.heatShield?.inflatedDiameterM || part.def.tank?.inflatable ? { group: instance?.group ?? null } : {}),
      }),
      x,
      y,
    );
  }

  /** An item of the part menu was chosen, for the selected part. */
  applyMenuAction(action: BuilderMenuAction): void {
    const id = this.selectedId;
    if (!id || this.carry) return;
    const part = massParts(this.assemblyOf(this.design)).find((candidate) => candidate.instanceId === id);
    if (!part) return;
    switch (action.kind) {
      case 'thrust':
        this.edit(setThrustLimit(this.design, this.sim.catalog, id, Math.max(action.fraction, this.rules.minThrustLimit)));
        break;
      case 'crossfeed':
        this.edit(setCrossfeed(this.design, this.sim.catalog, id, action.on));
        break;
      case 'resize':
        this.resize(id, {
          ...(action.lengthDeltaM !== undefined ? { lengthM: Math.min(part.heightM + action.lengthDeltaM, this.rules.tankMaxLengthM) } : {}),
          ...(action.diameterDeltaM !== undefined ? { diameterM: Math.min(part.diameterM + action.diameterDeltaM, this.rules.tankMaxDiameterM) } : {}),
        });
        break;
      case 'turn':
      case 'turnBack':
      case 'flip':
        this.reorientSelection(action.kind);
        break;
      case 'stage':
        this.edit(setStage(this.design, this.sim.catalog, id, action.stage));
        break;
      case 'delete':
        this.deleteSelected();
        break;
      case 'legLaunch':
        this.edit(setLegDeployedAtLaunch(this.design, this.sim.catalog, id, action.deployed));
        break;
      case 'taper':
        this.edit(setTaper(this.design, this.sim.catalog, id, action.topFraction));
        break;
      case 'inflatedSize':
        this.edit(setInflatedDiameter(this.design, this.sim.catalog, id, action.diameterM));
        break;
      case 'skin':
        this.edit(setSkin(this.design, this.sim.catalog, id, action.skin));
        break;
      case 'subassembly':
        // Saving goes through the library, which the game holds: see `selectedPiece`.
        break;
      case 'group': {
        // The part and its mirror twin share a group (Milestone UX).
        const twin = this.design.parts.find((candidate) => candidate.id === id)?.mirror;
        this.edit({
          ...this.design,
          parts: this.design.parts.map((candidate) => {
            if (candidate.id !== id && candidate.id !== twin) return candidate;
            const { group: _old, ...rest } = candidate;
            return action.group === null ? rest : { ...rest, group: action.group };
          }),
        });
        break;
      }
    }
  }

  /**
   * The selected part and everything hanging from it, as a piece of its own named after the part (Milestone UX: subassemblies),
   * or the whole rocket when its root is selected. Null with nothing selected.
   */
  selectedPiece(): Blueprint | null {
    if (!this.selectedId || this.blank || this.carry) return null;
    const root = this.design.parts.find((part) => part.attachedTo === null);
    const def = this.sim.catalog.parts[this.design.parts.find((part) => part.id === this.selectedId)?.partId ?? ''];
    const piece = this.selectedId === root?.id ? this.design : lift(this.design, this.sim.catalog, this.selectedId)?.piece;
    return piece ? { ...piece, name: this.selectedId === root?.id ? `${this.design.name} assembly` : `${def?.name ?? 'Part'} section` } : null;
  }

  /** Picks up a saved subassembly (Milestone UX): it follows the pointer until the next click, like a part from the list. */
  carryPiece(piece: Blueprint): void {
    if (!this.active || this.carry) return;
    this.startCarry('new', piece, this.design, { x: 0, y: 0 }, null);
    this.carry!.sticky = true;
  }

  /** The pre-launch checklist for the design (Milestone UX): empty when there is nothing to warn about. */
  get checklist(): string[] {
    if (this.blank) return [];
    // Worked out once per design (it assembles the rocket and its stages), not every frame.
    const looseSections = this.looseCount;
    if (this.checklistFor?.design !== this.design || this.checklistFor.looseSections !== looseSections) {
      this.checklistFor = { design: this.design, looseSections, warnings: launchChecklist(this.design, this.sim.catalog, getBody(this.sim.bodies, this.sim.bodies.homeId), looseSections) };
    }
    return this.checklistFor.warnings;
  }
  private checklistFor: { readonly design: Blueprint; readonly looseSections: number; readonly warnings: string[] } | null = null;

  /** The loose sections pulse a warning outline for a few seconds (when the player tries to launch with some left on the table). */
  private looseFlashUntilMs = 0;
  flashLoose(): void {
    this.looseFlashUntilMs = performance.now() + 3000;
  }

  /** A press on a placed part turned into a drag: lift it with everything beyond it (Ctrl or Cmd: just the part; Alt: a copy). */
  private liftPart(partId: string, startX: number, startY: number, copy: boolean, single = false): void {
    const assembly = this.assemblyOf(this.design);
    const part = massParts(assembly).find((candidate) => candidate.instanceId === partId);
    this.gesture = null;
    if (!part) return;
    const root = this.design.parts.find((candidate) => candidate.attachedTo === null);
    if (partId === root?.id) {
      // The rocket's root: the whole rocket slides on the table.
      if (copy) this.say('Option-drag copies a part; the root part is the whole rocket.');
      else this.gesture = { kind: 'moveRocket', lastX: startX, lastY: startY };
      return;
    }
    const lifted = lift(this.design, this.sim.catalog, partId, single);
    if (!lifted) return;
    const offset = this.rocketOffset(this.design);
    const pressed = this.view.toMetres(startX, startY);
    const grab = { x: drawnX(part) + offset.x - pressed.x, y: part.centreM + offset.y - pressed.y };
    // Alt: a copy is carried and the rocket stays as it is.
    if (copy) this.startCarry('new', lifted.piece, this.design, grab, null);
    else {
      // What the lift cut loose stays on the table where it was.
      const origin = { x: offset.x + this.anchorOf(this.design).x, y: offset.y + this.anchorOf(this.design).y };
      const orphans = lifted.loose.map((entry) => ({ blueprint: entry.blueprint, xM: origin.x + entry.at.x, yM: origin.y + entry.at.y }));
      // In mirror mode the twin comes off with it, so both leave the rocket together and both show as the preview.
      let rest = lifted.rest;
      let twinPiece: Blueprint | undefined;
      const twinId = this.design.parts.find((candidate) => candidate.id === partId)?.mirror;
      if (this.symmetric && twinId !== undefined && rest.parts.some((candidate) => candidate.id === twinId)) {
        const second = lift(rest, this.sim.catalog, twinId, single);
        if (second) {
          rest = second.rest;
          twinPiece = second.piece;
          orphans.push(...second.loose.map((entry) => ({ blueprint: entry.blueprint, xM: origin.x + entry.at.x, yM: origin.y + entry.at.y })));
        }
      }
      this.startCarry('placed', lifted.piece, rest, grab, null);
      if (twinPiece) this.carry!.twinPiece = twinPiece;
      this.carry!.orphans = orphans;
      this.carry!.restore = { links: lifted.links, order: lifted.order };
      const twin = this.design.parts.find((candidate) => candidate.id === partId)?.mirror;
      if (twin !== undefined) this.carry!.twinId = twin;
    }
    this.carry!.moved = true;
    this.selectedId = null;
  }

  /** A press on a loose piece turned into a drag. */
  private liftLoose(index: number, startX: number, startY: number): void {
    const piece = this.history.present.loose[index];
    this.gesture = null;
    if (!piece) return;
    const pressed = this.view.toMetres(startX, startY);
    const grab = { x: piece.xM - pressed.x, y: piece.yM - pressed.y };
    this.startCarry('loose', piece.blueprint, this.design, grab, index);
    this.carry!.moved = true;
  }

  private onUp(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!this.active || !gesture) return;
    this.cursor = { x: event.clientX, y: event.clientY };
    this.shiftDown = event.shiftKey;
    this.continuousTag = null;
    if (gesture.kind === 'carry' && this.carry) {
      // A click (no movement) does not pick a part up: only a double click does (it then stays with the pointer).
      if (!this.carry.moved && !this.carry.sticky) {
        this.cancelCarry();
        return;
      }
      if (this.carry.sticky) return;
      this.drop(event);
      return;
    }
    if (gesture.kind === 'strut') {
      // The end of a drag sets the second end; a click leaves the first end set and waits for a second click.
      this.gesture = null;
      if (gesture.dragging) this.finishStrut(this.strutPoint(event.clientX, event.clientY));
      return;
    }
    if (gesture.kind === 'pressPart') {
      // A click on a placed part only selects it.
      this.gesture = null;
      return;
    }
    if (gesture.kind === 'pressLoose') {
      this.gesture = null;
      return;
    }
    if (gesture.kind === 'marquee') {
      this.gesture = null;
      this.hideMarquee();
      this.pickInRectangle(gesture.x0, gesture.y0, event.clientX, event.clientY);
      return;
    }
    this.gesture = null;
  }

  /** The strut being placed, from its first end to the pointer, in the rocket's drawing metres; or where its first end would go. */
  private strutPreview(): { a: Vec2; b: Vec2 } | null {
    if (!this.strutMode) return null;
    const anchor = this.anchorOf(this.design);
    const b = this.strutPoint(this.cursor.x, this.cursor.y);
    const a = this.strutMode.a ?? b;
    return { a: { x: a.x + anchor.x, y: a.y + anchor.y }, b: { x: b.x + anchor.x, y: b.y + anchor.y } };
  }

  /** The parts picked by a drag rectangle: placed parts and loose ones, by their ids and indices. */
  private multi: { parts: string[]; loose: number[] } | null = null;
  private marqueeEl: HTMLDivElement | null = null;

  private showMarquee(m: { x0: number; y0: number; x: number; y: number }): void {
    if (!this.marqueeEl) {
      this.marqueeEl = document.createElement('div');
      this.marqueeEl.style.cssText = 'position:fixed;border:1px solid #7ff0ff;background:rgba(127,240,255,0.12);pointer-events:none;z-index:50';
      document.body.append(this.marqueeEl);
    }
    const left = Math.min(m.x0, m.x);
    const top = Math.min(m.y0, m.y);
    Object.assign(this.marqueeEl.style, { left: `${left}px`, top: `${top}px`, width: `${Math.abs(m.x - m.x0)}px`, height: `${Math.abs(m.y - m.y0)}px`, display: 'block' });
  }

  private hideMarquee(): void {
    if (this.marqueeEl) this.marqueeEl.style.display = 'none';
  }

  /** Picks every part the screen rectangle touches (a part counts if any of it is inside). */
  private pickInRectangle(x0: number, y0: number, x1: number, y1: number): void {
    const left = Math.min(x0, x1);
    const right = Math.max(x0, x1);
    const top = Math.min(y0, y1);
    const bottom = Math.max(y0, y1);
    if (right - left < 4 && bottom - top < 4) return;
    const touches = (cx: number, cy: number, w: number, h: number): boolean => {
      const a = this.view.toScreen(cx - w / 2, cy + h / 2);
      const b = this.view.toScreen(cx + w / 2, cy - h / 2);
      return b.x >= left && a.x <= right && b.y >= top && a.y <= bottom;
    };
    const offset = this.rocketOffset(this.design);
    const placed = this.assemblyOf(this.design);
    const parts = [...placed.allParts, ...(placed.overlays ?? [])].filter((part) => touches(drawnX(part) + offset.x, part.centreM + offset.y, part.diameterM, part.heightM)).map((part) => part.instanceId);
    const loose: number[] = [];
    this.looseDrawn().forEach((entry) => {
      if (entry.assembly.allParts.some((part) => touches(drawnX(part) + entry.offset.x, part.centreM + entry.offset.y, part.diameterM, part.heightM))) loose.push(entry.index);
    });
    this.multi = parts.length + loose.length > 0 ? { parts, loose } : null;
    this.selectedId = parts.length === 1 && loose.length === 0 ? parts[0]! : null;
    if (this.multi) this.say(`${parts.length + loose.length} selected. Delete removes them.`);
  }

  /** The boxes of the multi-selection, in the rocket's own coordinates, for the outline. */
  private multiBoxes(rocketOffset: Vec2): { x0: number; y0: number; x1: number; y1: number }[] {
    if (!this.multi) return [];
    const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const placed = this.assemblyOf(this.design);
    for (const part of [...placed.allParts, ...(placed.overlays ?? [])]) {
      if (this.multi.parts.includes(part.instanceId)) boxes.push({ x0: drawnX(part) - part.diameterM / 2, y0: part.centreM - part.heightM / 2, x1: drawnX(part) + part.diameterM / 2, y1: part.centreM + part.heightM / 2 });
    }
    this.looseDrawn().forEach((entry) => {
      if (!this.multi!.loose.includes(entry.index)) return;
      for (const part of entry.assembly.allParts) {
        boxes.push({ x0: drawnX(part) + entry.offset.x - rocketOffset.x - part.diameterM / 2, y0: part.centreM + entry.offset.y - rocketOffset.y - part.heightM / 2, x1: drawnX(part) + entry.offset.x - rocketOffset.x + part.diameterM / 2, y1: part.centreM + entry.offset.y - rocketOffset.y + part.heightM / 2 });
      }
    });
    return boxes;
  }

  /** Deletes everything the drag rectangle picked: its placed parts (never the root) and its loose parts. */
  private deleteMulti(): void {
    const multi = this.multi;
    if (!multi) return;
    this.multi = null;
    let rocket = this.design;
    const root = rocket.parts.find((part) => part.attachedTo === null)?.id;
    const loose: LoosePiece[] = [...this.history.present.loose];
    for (const id of multi.parts) {
      if (id === root) continue;
      const result = deletePart(rocket, this.sim.catalog, id);
      if (!result) continue;
      rocket = result.rocket;
      loose.push(...result.loose.map((entry) => ({ blueprint: entry.blueprint, xM: this.rootTable(this.design).x + entry.at.x, yM: this.rootTable(this.design).y + entry.at.y })));
    }
    const kept = loose.filter((_, index) => index >= this.history.present.loose.length || !multi.loose.includes(index));
    this.selectedId = null;
    this.commit({ ...this.history.present, design: restage(this.design, rocket, this.sim.catalog), loose: kept });
  }
}

/** Where a carried piece's drawing origin goes: on the snapped place when there is one, else under the pointer. */
function ghostOffset(carry: Carry, centre: Vec2, spot: { readonly local: Vec2 } | null, rocketOffset: Vec2, rootDrawn: Vec2): Vec2 {
  const at = spot ? { x: rocketOffset.x + rootDrawn.x + spot.local.x, y: rocketOffset.y + rootDrawn.y + spot.local.y } : centre;
  return { x: at.x - carry.rootCentre.x, y: at.y - carry.rootCentre.y };
}

/** A loose piece as one loose piece for each of its parts, each where it lay (a part keeps its turn and flip, loses its links). */
export function explodeLoose(piece: LoosePiece): LoosePiece[] {
  if (piece.blueprint.parts.length <= 1) return [piece];
  return piece.blueprint.parts.map((part) => {
    const { mirror: _mirror, stage: _stage, attachedTo: _attached, place, ...rest } = part;
    const at = place ?? { x: 0, y: 0, rot: 0, flip: false };
    return {
      blueprint: { ...piece.blueprint, name: 'Piece', parts: [{ ...rest, attachedTo: null, place: { x: 0, y: 0, rot: at.rot, flip: at.flip } }] },
      xM: piece.xM + at.x,
      yM: piece.yM + at.y,
    };
  });
}

/** A tank's name with its size, so the fuel flow list tells tanks apart. */
function describePart(part: { readonly def: { readonly name: string; readonly tank?: unknown }; readonly diameterM: number; readonly heightM: number }): string {
  return part.def.tank ? `${part.def.name} ${part.diameterM.toFixed(2)} × ${part.heightM.toFixed(1)} m` : part.def.name;
}
