import { withStoredPlaces } from '../sim/vessel/placement';
import { isSpanPart, isSurfaceMounted } from '../sim/vessel/surfaceMount';
import { twinOnTable } from './builderTwins';
import { beyond, growthOf, flipped, lift, moveParts, pairTwins, newPiece, placedParts, placeStrut, removeParts, renamed, reorient, resizePlaced, respan, SPAN_TURN_RAD, rootOf, turned, twinOf, rectsOf, type Retreed } from '../sim/vessel/freeBuilder';
import type { BuilderHandle, BuilderMarkers, BuilderView, SpanGrip } from '../render/builderView/builderView';
import type { BeamLook } from '../render/parts/structure';
import { boundsOf, boxesOverlap, crossesAxis, FINE_GRID_M, GRID_M, gridMove, movedBox, type Box } from './builderGrid';
import { regroup, tablePartsOf, type TablePart } from './builderRegroup';
import { isTuck } from '../sim/vessel/tuck';
import { explodeLoose } from './builderRegroup';
export { explodeLoose };
import { drawnX } from '../render/flightView/vesselGraphic';
import type { Blueprint } from '../sim/data/blueprintSchema';
import { staysUpright, type PartDef } from '../sim/data/partSchema';
import type { Vec2 } from '../sim/math/vec2';
import { blankWorkbench, emptyWorkbench, type LoosePiece, type Workbench } from '../sim/save/workbench';
import { structureNote, structurePreview } from '../sim/vessel/structurePreview';
import { getBody, surfaceGravityMS2 } from '../sim/bodies/system';
import { acrossSpanM, alongSpanM, assemble, massParts, type Assembly, type StackPart } from '../sim/vessel/assemble';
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
  setBeamLayer,
  setStage,
  setThrustLimit,
} from '../sim/vessel/builder';
import { nextSkin, TANK_SKIN_ORDER, tankSkin } from '../render/tankSkins';
import { staged, vesselStats, type VesselStats } from '../sim/vessel/deltaV';
import { drainOrder } from '../sim/vessel/feed';
import { crossfeedOf } from '../sim/vessel/sizing';
import { amend, canRedo, canUndo, record, redo, startHistory, undo, type History } from '../sim/vessel/history';
import type { SimContext } from '../sim/world/context';
import type { Catalog } from '../sim/data/catalog';
import { moveDesignPartToStage, type StageMove } from '../sim/vessel/stageMoves';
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

/**
 * What is being carried (2026-12-11, no root): a new part from the palette, or a part picked up off the table (with any instruments
 * inside it, and in mirror mode its twin). The table without what is carried is `base`, drawn while carrying; nothing is recorded
 * until the piece is set down.
 */
interface Carry {
  readonly origin: 'new' | 'placed';
  /** The piece as a placed blueprint of its own (its base part's place at 0, 0): turned and flipped while carried. */
  piece: Blueprint;
  /** Its assembly (for drawing and sizing). */
  assembly: Assembly;
  rootDef: PartDef;
  /** The base part's centre in the piece's own drawing coordinates. */
  rootCentre: Vec2;
  /** The table without the carried parts. */
  readonly base: Workbench;
  /** Where the base part's centre is, from the pointer, in table metres. */
  readonly grab: Vec2;
  /** The mirror twin picked up with it (mirror mode), and where its base part's centre was, to put it back if it cannot go down. */
  twin?: { readonly piece: Blueprint; readonly from: Vec2 };
  /** The rocket's parts in their order before the lift: parts set back keep their places in it (fuel feed and staging read it). */
  readonly order: readonly string[];
  /** The part the rocket was based on before the lift. */
  readonly oldRootId: string | null;
  moved: boolean;
  /** Picked up by a click: it follows the pointer until the next click. */
  sticky: boolean;
}

type Gesture =
  | { readonly kind: 'pan'; lastX: number; lastY: number }
  | { readonly kind: 'marquee'; readonly x0: number; readonly y0: number; x: number; y: number }
  | { readonly kind: 'resize'; readonly handle: BuilderHandle; readonly partId: string; readonly loose?: boolean }
  | { readonly kind: 'pressPart'; readonly partId: string; readonly startX: number; readonly startY: number; readonly copy: boolean; readonly single: boolean }
  | { readonly kind: 'moveRocket'; lastX: number; lastY: number }
  | {
      readonly kind: 'moveMulti';
      readonly start: Vec2;
      readonly base: Workbench;
      readonly parts: readonly string[];
      readonly loose: readonly number[];
      /** The selection's bounding box on the table when the drag began: the box, not the drag, snaps to the grid (2026-12-12). */
      readonly box: Box | null;
      moved: boolean;
    }
  | { readonly kind: 'pressLoose'; readonly index: number; readonly startX: number; readonly startY: number }
  | { readonly kind: 'carry' }
  | { readonly kind: 'strut'; readonly startX: number; readonly startY: number; dragging: boolean }
  /** A grip of a selected beam, panel or strut dragged (2026-12-19): an end moves that end, a side grip changes a beam's width. */
  | { readonly kind: 'span'; readonly partId: string; readonly grip: SpanGrip; moved: boolean };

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
 * rocket there; let go anywhere else, it stays where it is, loose (2026-12-11: drawn fully shaded, and the rocket is worked out
 * from what touches, with no root; see `builderRegroup.ts`).
 * All changes to the workbench go through `edit` and `commit`.
 */
/** The workbench with a place on every part (an old or new design written by the stacking rules gets theirs). */
function placedWorkbench(sim: SimContext, workbench: Workbench): Workbench {
  const design = withStoredPlaces(workbench.design, sim.catalog);
  const loose = workbench.loose.map((piece) => ({ ...piece, blueprint: withStoredPlaces(piece.blueprint, sim.catalog) }));
  return { ...workbench, design, loose };
}

/** A solid part's rectangle on the table, with what the overlap rules need to know of it. */
interface Solid {
  readonly box: Box;
  readonly def: PartDef;
  readonly upright: boolean;
}

/** Whether two solid parts overlap: a decoupler tucked up under an engine (2026-12-11) does not. */
const clashes = (a: Solid, b: Solid): boolean => boxesOverlap(a.box, b.box) && !isTuck({ def: a.def, upright: a.upright, rect: a.box }, { def: b.def, upright: b.upright, rect: b.box });

/** What a bare table shows for its rocket. */
const NO_ASSEMBLY: Assembly = { core: [], allParts: [], columns: [], sideParts: [], heightM: 0, maxDiameterM: 0, lowestM: 0 };
const NO_STATS: VesselStats = { stages: [], totalMassKg: 0, totalVacuumDeltaVMS: 0, totalSeaLevelDeltaVMS: 0 };

export class BuilderScene {
  private history: History<Workbench>;
  private selectedId: string | null = null;
  /** A part lying loose on the table that is selected (2026-12-16): it can be resized and has a menu, like a part of the rocket. */
  private selectedLooseId: string | null = null;
  /**
   * Mirror pairs remembered across pieces (2026-12-16, the user: "symmetry still making duplicates"): a design's mirror link must
   * name a part of the same design, so a pair split between the rocket and a loose part (or two loose parts) loses its link when
   * the table regroups. Picking one up in mirror mode then made a new twin and left the old one. Both ways, by part id; an entry
   * counts only while both parts are on the table. Not saved: a pair that still mirrors exactly is found by `twinOnTable`.
   */
  private readonly pairs = new Map<string, string>();
  private gesture: Gesture | null = null;
  private carry: Carry | null = null;
  private cursor = { x: 0, y: 0 };
  /** Edits with the same tag (one drag, one slider movement) share a single undo step. */
  private continuousTag: string | null = null;
  private engineerPanelOpen = false;
  /** Placing a strut end to end (2026-11-30): null when not; otherwise its first end once set, in place coordinates. */
  private strutMode: { a: Vec2 | null; readonly partId: string } | null = null;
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
    this.history = startHistory(this.lineUp(this.history.present));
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
    this.history = startHistory(this.lineUp(placedWorkbench(this.sim, emptyWorkbench(design))));
    this.selectedId = null;
    this.selectedLooseId = null;
    this.pairs.clear();
    this.continuousTag = null;
    this.carry = null;
    this.fitted = false;
    this.onChange(this.history.present);
  }

  /** A bare table: just the grid, ready for the first part. */
  startNew(): void {
    this.history = startHistory(blankWorkbench(withStoredPlaces(newDesign('Untitled rocket', this.sim.catalog), this.sim.catalog)));
    this.selectedId = null;
    this.selectedLooseId = null;
    this.pairs.clear();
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

  /** A part dragged in the staging list (2026-12-05): into a stage, or a new stage between two. */
  moveToStage(partId: string, move: StageMove): void {
    this.edit(moveDesignPartToStage(this.design, this.sim.catalog, partId, move));
  }

  /** The part (with its twin) the staging list points at, outlined on the rocket; null clears it. */
  private highlighted: readonly string[] = [];
  highlightPart(partId: string | null): void {
    const part = partId ? this.design.parts.find((candidate) => candidate.id === partId) : undefined;
    this.highlighted = part ? [part.id, ...(part.mirror ? [part.mirror] : [])] : [];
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
    if (!this.selectedId && this.selectedLooseId && !this.carry) {
      this.deleteLoose(this.selectedLooseId);
      return;
    }
    if (!this.selectedId || this.carry) return;
    // A twin goes with it (the menu says so). The root is deleted like any part: the biggest group left becomes the rocket.
    const twinId = this.design.parts.find((part) => part.id === this.selectedId)?.mirror;
    this.removeFromRocket(new Set([this.selectedId, ...(twinId !== undefined ? [twinId] : [])]));
  }

  /** Deletes parts of the rocket (the root too): what they held is left loose, and nothing left on the table moves. */
  private removeFromRocket(ids: ReadonlySet<string>, keep: readonly LoosePiece[] = this.history.present.loose): void {
    const result = removeParts(this.design, this.sim.catalog, ids);
    this.selectedId = null;
    if (!result) {
      const leftover = this.design.parts.filter((part) => !ids.has(part.id) && !(part.attachedTo && ids.has(part.attachedTo.instanceId)));
      this.clearRocket(keep, leftover.length > 0 ? { ...this.design, parts: leftover } : null);
      return;
    }
    this.commitRocket(result, keep);
  }

  /** A double click on a palette part: it is picked up and stays with the pointer, no button held, until the next click. */
  carryPaletteSticky(partId: string): void {
    if (!this.active || this.carry) return;
    if (this.rules.parts && !this.rules.parts.has(partId)) return;
    if (this.startStrutMode(partId)) return;
    const catalog = this.sim.catalog;
    this.startCarry('new', newPiece(catalog, partId, defaultParams(catalog, partId)), this.history.present, { x: 0, y: 0 });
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
    this.startCarry('new', newPiece(catalog, partId, defaultParams(catalog, partId)), this.history.present, { x: 0, y: 0 });
  }

  /**
   * A strut from the parts list is placed by its two ends (2026-11-30): a click sets the first end, then a click or the end of a drag
   * sets the second. The ends snap to the grid and need not touch anything. Returns false for any other part. Picking it again, the
   * pause key or a right click cancels.
   */
  private startStrutMode(partId: string): boolean {
    const def = this.sim.catalog.parts[partId];
    if (!isSpanPart(def)) return false;
    // Beams and panels (2026-12-19) are placed the same way; picking another one switches to it.
    this.strutMode = this.strutMode?.partId === partId ? null : { a: null, partId };
    if (this.strutMode) this.say(`${def!.name}: click its first end, then click (or drag to) its second end. Esc cancels.`);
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
    const partId = this.strutMode!.partId;
    let result = placeStrut(this.design, this.sim.catalog, a, b, partId);
    if (!result.ok) {
      this.say(`Not placed: ${result.reason}.`);
      this.strutMode = { a: null, partId };
      return;
    }
    // In mirror mode a strut off the centre line gets its twin on the other side.
    if (this.symmetric && Math.abs(a.x + b.x) > 0.1) {
      const twin = placeStrut(result.rocket, this.sim.catalog, { x: -a.x, y: a.y }, { x: -b.x, y: b.y }, partId);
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
        else {
          this.selectedId = null;
          this.selectedLooseId = null;
        }
        return true;
      case 'cycleCamera':
        // In the builder C picks up a new part of the kind under the pointer, or of the selected part (2026-12-16).
        this.carryKindUnderPointer();
        return true;
      default:
        return false;
    }
  }

  // ---- Where things are on the table ---------------------------------------------------------

  /** The table as drawn: the workbench, or during a carry the table without what is carried. */
  private get shown(): Workbench {
    const carry = this.carry;
    if (carry && this.preview?.carry === carry && this.preview.piece === carry.piece && this.previewShown) return this.preview.next;
    return carry?.base ?? this.history.present;
  }

  /** Whether the frame being drawn shows the preview table (set by `frame` each frame). */
  private previewShown = false;

  /** The rocket as drawn. */
  private get shownDesign(): Blueprint {
    return this.shown.design;
  }

  private assemblyOf(blueprint: Blueprint): Assembly {
    if ((this.blank && blueprint === this.history.present.design) || (this.shown.blank && blueprint === this.shown.design)) return NO_ASSEMBLY;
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

  /** A rocket's base part's centre in its own drawing coordinates: what its table position is measured from. */
  private anchorOf(blueprint: Blueprint): Vec2 {
    return this.pieceOf(blueprint).rootCentre;
  }

  /** Where the rocket shown is drawn from its default place (the table during a carry is the table without the carried parts). */
  private rocketOffset(_blueprint?: Blueprint): Vec2 {
    const rocket = this.shown.rocket;
    return { x: rocket.xM, y: rocket.yM };
  }

  /** A piece's assembly, and the centre of its base part in its own drawing coordinates. */
  private pieceOf(blueprint: Blueprint): { assembly: Assembly; rootCentre: Vec2 } {
    const assembly = this.assemblyOf(blueprint);
    const root = blueprint.parts.find((part) => part.attachedTo === null)!;
    const part = assembly.allParts.find((candidate) => candidate.instanceId === root.id);
    return { assembly, rootCentre: part ? { x: drawnX(part), y: part.centreM } : { x: 0, y: 0 } };
  }

  /** Each loose part with where it is drawn (its drawing origin, in table metres). */
  private looseDrawn(): { piece: LoosePiece; index: number; assembly: Assembly; offset: Vec2; rootCentre: Vec2 }[] {
    return this.shown.loose.map((piece, index) => {
      const { assembly, rootCentre } = this.pieceOf(piece.blueprint);
      const offset = { x: piece.xM - rootCentre.x, y: piece.yM - rootCentre.y };
      return { piece, index, assembly, offset, rootCentre };
    });
  }

  // ---- The table without a root (2026-12-11) --------------------------------------------------

  /** Where a workbench's rocket's base part's centre is on the table. */
  private rootTableOf(workbench: Workbench): Vec2 {
    const anchor = this.anchorOf(workbench.design);
    return { x: workbench.rocket.xM + anchor.x, y: workbench.rocket.yM + anchor.y };
  }

  /** The table position of the shown rocket's base part's centre. */
  private rootTable(_blueprint?: Blueprint): Vec2 {
    return this.rootTableOf(this.shown);
  }

  /** Every part on a workbench's table, rocket and loose alike, placed in table metres. */
  private tableParts(workbench: Workbench): TablePart[] {
    return tablePartsOf([
      ...(workbench.blank ? [] : [{ blueprint: workbench.design, at: this.rootTableOf(workbench) }]),
      ...workbench.loose.map((piece) => ({ blueprint: piece.blueprint, at: { x: piece.xM, y: piece.yM } })),
    ]);
  }

  /**
   * The workbench made from parts lying on the table: whatever touches the rocket's group is the rocket, the rest lies loose
   * (`regroup`). `before` is the workbench the parts came from (for the design's name and staging).
   */
  private settled(parts: readonly TablePart[], before: Workbench, oldRootId: string | null, order: readonly string[] = []): Workbench {
    const result = regroup(parts, this.sim.catalog, before.design.name, oldRootId, order);
    if (!result.rocket) return { ...blankWorkbench(before.design), loose: result.loose };
    const design = before.blank ? result.rocket : restage(before.design, result.rocket, this.sim.catalog);
    const anchor = this.anchorOf(design);
    return { design, loose: result.loose, rocket: { xM: result.rootAt.x - anchor.x, yM: result.rootAt.y - anchor.y } };
  }

  /** The part a workbench's rocket is based on (none on a bare table). */
  private static rootIdOf(workbench: Workbench): string | null {
    return workbench.blank ? null : (workbench.design.parts.find((part) => part.attachedTo === null)?.id ?? null);
  }

  /**
   * A workbench lined up with the fixed grid and mirror axis: the rocket's base part centred on the axis and its bottom on a grid line,
   * the loose parts moved with it; then settled, so ids are unique and touching parts are joined.
   */
  private lineUp(workbench: Workbench): Workbench {
    if (workbench.blank) return this.snapLoose(workbench);
    const root = this.rootTableOf(workbench);
    const rootPart = rootOf(workbench.design);
    const rect = rectsOf(workbench.design, this.sim.catalog).get(rootPart.id);
    const bottom = root.y + (rect ? rect.y0 : 0);
    const dx = -root.x;
    const dy = Math.round(bottom / GRID_M) * GRID_M - bottom;
    const shifted = this.snapLoose({
      ...workbench,
      rocket: { xM: workbench.rocket.xM + dx, yM: workbench.rocket.yM + dy },
      loose: workbench.loose.map((piece) => ({ ...piece, xM: piece.xM + dx, yM: piece.yM + dy })),
    });
    return this.settled(this.tableParts(shifted), shifted, rootPart.id, shifted.design.parts.map((part) => part.id));
  }

  /** A loose piece's bounding box on the table. */
  private looseBox(piece: LoosePiece): Box {
    return this.boxOf(piece.blueprint, { x: piece.xM, y: piece.yM });
  }

  /**
   * Each loose part put on the grid by the carried part's rule (2026-12-12, the user: "make parts always snap to the grid even if
   * they are not connected to anything yet"), so parts left off the grid by an older version line up. A part that would then overlap
   * another stays where it was.
   */
  private snapLoose(workbench: Workbench): Workbench {
    if (workbench.loose.length === 0) return workbench;
    const solidsOf = (piece: LoosePiece): Solid[] => this.solidBoxes(tablePartsOf([{ blueprint: piece.blueprint, at: { x: piece.xM, y: piece.yM } }]));
    const rocket = workbench.blank ? [] : this.solidBoxes(tablePartsOf([{ blueprint: workbench.design, at: this.rootTableOf(workbench) }]));
    const loose = [...workbench.loose];
    let changed = false;
    loose.forEach((piece, index) => {
      const move = gridMove(this.looseBox(piece), GRID_M);
      if (Math.abs(move.x) < 1e-9 && Math.abs(move.y) < 1e-9) return;
      const moved = { ...piece, xM: piece.xM + move.x, yM: piece.yM + move.y };
      const others = [...rocket, ...loose.filter((_, other) => other !== index).flatMap(solidsOf)];
      if (solidsOf(moved).some((mine) => others.some((other) => clashes(mine, other)))) return;
      loose[index] = moved;
      changed = true;
    });
    return changed ? { ...workbench, loose } : workbench;
  }

  /** The bounding box on the table of a box selection's solid parts (all its parts if it holds only instruments); null if empty. */
  private selectionBox(workbench: Workbench, parts: readonly string[], looseIndices: readonly number[]): Box | null {
    const picked = new Set(parts);
    const members: TablePart[] = [
      ...(workbench.blank ? [] : tablePartsOf([{ blueprint: workbench.design, at: this.rootTableOf(workbench) }]).filter((part) => picked.has(part.id))),
      ...looseIndices.flatMap((index) => {
        const piece = workbench.loose[index];
        return piece ? tablePartsOf([{ blueprint: piece.blueprint, at: { x: piece.xM, y: piece.yM } }]) : [];
      }),
    ];
    if (members.length === 0) return null;
    const solid = this.solidBoxes(members).map((entry) => entry.box);
    if (solid.length > 0) return boundsOf(solid);
    const rects = rectsOf({ formatVersion: 5, name: 'Selection', parts: members.map((part, index) => ({ ...part, id: `${part.id}#${index}` })) }, this.sim.catalog);
    return boundsOf([...rects.values()]);
  }

  // ---- Carrying -------------------------------------------------------------------------------

  private startCarry(origin: Carry['origin'], piece: Blueprint, base: Workbench, grab: Vec2): void {
    const { assembly, rootCentre } = this.pieceOf(piece);
    const rootDef = this.sim.catalog.parts[piece.parts.find((part) => part.attachedTo === null)!.partId]!;
    const present = this.history.present;
    this.carry = {
      origin,
      piece,
      assembly,
      rootDef,
      rootCentre,
      base,
      grab,
      order: present.blank ? [] : present.design.parts.map((part) => part.id),
      oldRootId: BuilderScene.rootIdOf(present),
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

  /** Where the carried base part's centre is now, in table metres, before snapping. */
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
    if (!this.selectedId && this.selectedLooseId) {
      this.reorientLoose(this.selectedLooseId, how);
      return;
    }
    if (!this.selectedId) return;
    let result = reorient(this.design, this.sim.catalog, this.selectedId, how);
    // A mirrored part's twin turns the mirror way (2026-12-05).
    const twinId = this.design.parts.find((part) => part.id === this.selectedId)?.mirror;
    if (result.ok && twinId !== undefined && result.rocket.parts.some((part) => part.id === twinId)) {
      const mirrored = how === 'turn' ? 'turnBack' : how === 'turnBack' ? 'turn' : 'flip';
      const twin = reorient(result.rocket, this.sim.catalog, twinId, mirrored);
      result = twin.ok ? { ...twin, ids: result.ids } : twin;
    }
    if (!result.ok) {
      this.say(`Cannot ${how === 'flip' ? 'flip' : 'turn'} it there: ${result.reason}.`);
      return;
    }
    this.selectedId = result.ids[0] ?? null;
    this.commitRocket(result);
  }

  /** A piece's bounding box on the table with its base part's centre at `at`. */
  private boxOf(piece: Blueprint, at: Vec2): Box {
    return movedBox(boundsOf([...rectsOf(piece, this.sim.catalog).values()]), at.x, at.y);
  }

  /**
   * Where the carried piece goes (2026-12-11): its base part's centre on the table, snapped to the fixed grid by the mixed rule
   * (`builderGrid.ts`) and to nothing else: 0.25 m, or 0.125 m with Shift.
   */
  private spotFor(carry: Carry, centre: Vec2): { readonly at: Vec2; readonly box: Box } {
    const move = gridMove(this.boxOf(carry.piece, centre), this.gridStepM());
    const at = { x: centre.x + move.x, y: centre.y + move.y };
    return { at, box: this.boxOf(carry.piece, at) };
  }

  /** The solid parts' rectangles on a table (instruments have no body to overlap). */
  private solidBoxes(parts: readonly TablePart[]): Solid[] {
    const solid = parts.filter((part) => !isSurfaceMounted(this.sim.catalog.parts[part.partId], part));
    if (solid.length === 0) return [];
    const rects = rectsOf({ formatVersion: 5, name: 'Table', parts: solid }, this.sim.catalog);
    return solid.map((part) => ({ box: rects.get(part.id)!, def: this.sim.catalog.parts[part.partId]!, upright: part.place.rot === 0 }));
  }


  /** The carried piece's parts placed on the table at `at` (an instrument inside the part it is set in, if any). */
  private placedPiece(piece: Blueprint, at: Vec2, others: readonly TablePart[], taken: ReadonlySet<string>): TablePart[] {
    const unique = renamed(piece, taken);
    const parts = tablePartsOf([{ blueprint: unique, at }]);
    if (parts.length !== 1 || !isSurfaceMounted(this.sim.catalog.parts[parts[0]!.partId], parts[0]!)) return parts;
    // An instrument (or strut) sits inside the part under its centre; a strut over nothing hangs from the nearest part.
    const part = parts[0]!;
    const solid = others.filter((other) => !isSurfaceMounted(this.sim.catalog.parts[other.partId], other));
    const rects = solid.length > 0 ? rectsOf({ formatVersion: 5, name: 'Table', parts: solid }, this.sim.catalog) : new Map<string, Box>();
    const distance = (id: string): number => {
      const r = rects.get(id)!;
      return Math.hypot(Math.max(r.x0 - at.x, 0, at.x - r.x1), Math.max(r.y0 - at.y, 0, at.y - r.y1));
    };
    const inside = solid.find((other) => distance(other.id) === 0);
    const host = inside ?? (this.sim.catalog.parts[part.partId]?.strut ? [...solid].sort((a, b) => distance(a.id) - distance(b.id))[0] : undefined);
    return [{ ...part, attachedTo: host ? { instanceId: host.id, node: 'overlay' } : null }];
  }

  /** Lets go of the carried piece where it is. */
  private drop(event: PointerEvent): void {
    const carry = this.carry!;
    const element = document.elementFromPoint(event.clientX, event.clientY);
    const where = element === this.canvas ? 'rocketArea' : element?.closest('.bp-parts') ? 'palette' : 'elsewhere';
    const spot = this.spotFor(carry, this.carriedCentre());
    this.carry = null;
    this.gesture = null;
    if (!carry.moved) return;
    const base = carry.base;
    if (where === 'palette') {
      // Dropped on the parts list: a new part is just dropped; a part picked up (and its twin with it) is deleted.
      if (carry.origin === 'placed') this.commit(base);
      return;
    }
    if (where !== 'rocketArea') {
      // Let go anywhere off the table (over a panel): everything goes back where it was.
      return;
    }
    const layout = this.dropLayout(carry, spot);
    if (layout.pair) this.pair(layout.pair[0], layout.pair[1]);
    if (layout.unpair !== null) this.unpair(layout.unpair);
    if (layout.overlaps) this.say('It overlaps another part: move it before launching.');
    const next = layout.next;
    // A part moved stays selected when it is in the rocket; one set down from the parts list is not (no window pops up over the build).
    this.selectedId = carry.origin === 'placed' && next.design.parts.some((part) => part.id === layout.mineId) && !next.blank ? layout.mineId : null;
    this.commit(next);
  }

  /**
   * What setting the carried piece down at `spot` makes: the table after it, and the pairing to record. Used by the drop and, while
   * carrying (2026-12-19, the user: "the placement preview that is faded when you are dragging the part should be identical to what
   * it looks like when placed"), to draw the table as it would be, so the preview is the placed parts themselves.
   */
  private dropLayout(carry: Carry, spot: { readonly at: Vec2; readonly box: Box }): { next: Workbench; mineId: string; overlaps: boolean; pair: [string, string] | null; unpair: string | null } {
    const base = carry.base;
    const others = this.tableParts(base);
    const taken = new Set(others.map((part) => part.id));
    const mine = this.placedPiece(carry.piece, spot.at, others, taken);
    for (const part of mine) taken.add(part.id);
    const solid = this.solidBoxes(others);
    const myBoxes = this.solidBoxes(mine);
    const overlaps = myBoxes.some((box) => solid.some((other) => clashes(box, other)));
    let pair: [string, string] | null = null;
    let unpair: string | null = null;
    // The mirror twin (2026-12-11): on the other side of the axis, unless the piece crosses the axis (its twin would overlap it), the
    // piece overlaps something (it goes down, its twin does not), or the twin itself would overlap something.
    let twin: TablePart[] = [];
    const twinSource = carry.twin?.piece ?? (this.symmetric ? twinOf(carry.piece) : null);
    if (this.symmetric && twinSource && !crossesAxis(spot.box) && !overlaps) {
      const placed = this.placedPiece(twinSource, { x: -spot.at.x, y: spot.at.y }, [...others, ...mine], taken);
      const twinBoxes = this.solidBoxes(placed);
      const clear = twinBoxes.every((box) => ![...solid, ...myBoxes].some((other) => clashes(box, other)));
      if (clear) twin = placed;
    }
    if (twin.length > 0) {
      // The two base parts mirror each other.
      const a = mine[0]!.id;
      const b = twin[0]!.id;
      mine[0] = { ...mine[0]!, mirror: b };
      twin[0] = { ...twin[0]!, mirror: a };
      for (const part of twin) taken.add(part.id);
      pair = [a, b];
    } else if (carry.twin && !crossesAxis(spot.box)) {
      // The twin picked up with it cannot go down there (something is in its way): it goes back where it was, never lost.
      // Set down on the axis, the part has no other side, and its twin goes (below). The two stay a pair
      // (2026-12-16, the user: "symmetry still making duplicates"): unlinked, the next drag off the axis made a new twin and left
      // this one behind.
      const back = this.placedPiece(carry.twin.piece, carry.twin.from, [...others, ...mine], taken);
      twin = back.map((part, index) => (index === 0 ? { ...part, mirror: mine[0]!.id } : part)) as TablePart[];
      mine[0] = { ...mine[0]!, mirror: twin[0]!.id };
      pair = [mine[0]!.id, twin[0]!.id];
    } else {
      // Set down without a twin (mirror mode off, or across the axis): it no longer pairs with anything. A twin picked up with it
      // is not put back (2026-12-19, the user: "picking up one of the pairs and placing it centered, the other mirrored twin stays
      // rather than disappearing"): a part on the axis is its own mirror image.
      if (carry.origin === 'placed') unpair = carry.piece.parts[0]!.id;
      if (mine[0]!.mirror !== undefined) mine[0] = (({ mirror: _m, ...rest }) => rest)(mine[0]!) as TablePart;
    }
    const next = this.settled([...others, ...mine, ...twin], base, carry.oldRootId, carry.order);
    return { next, mineId: mine[0]!.id, overlaps, pair, unpair };
  }

  /** The table as it would be if the carried piece were set down where it is now, worked out once per grid place. */
  private preview: { readonly carry: Carry; readonly piece: Blueprint; readonly key: string; readonly next: Workbench } | null = null;

  private previewFor(carry: Carry | null): Workbench | null {
    if (!carry || !carry.moved || !this.overCanvas()) return null;
    const spot = this.spotFor(carry, this.carriedCentre());
    const key = `${spot.at.x}|${spot.at.y}|${this.symmetric}`;
    if (this.preview && this.preview.carry === carry && this.preview.piece === carry.piece && this.preview.key === key) return this.preview.next;
    let next: Workbench | null = null;
    try {
      next = this.dropLayout(carry, spot).next;
    } catch {
      next = null;
    }
    this.preview = next ? { carry, piece: carry.piece, key, next } : null;
    return next;
  }

  /** The mirror image of each carried piece, made once so its drawing is too. */
  private readonly twinPieces = new WeakMap<Blueprint, Blueprint>();

  /**
   * In mirror mode the other half of a part being carried (2026-12-11): shown faded all the time on the other side of the axis, and
   * not shown where the part crosses the axis (its twin would overlap it).
   */
  private twinGhost(carry: Carry | null, spot: { readonly at: Vec2; readonly box: Box } | null): { assembly: Assembly; offset: Vec2; snapped: boolean } | null {
    if (!carry || !carry.moved || !this.symmetric || !spot || crossesAxis(spot.box)) return null;
    let mirrored = carry.twin?.piece ?? this.twinPieces.get(carry.piece);
    if (!mirrored) {
      mirrored = twinOf(carry.piece);
      this.twinPieces.set(carry.piece, mirrored);
    }
    const twin = this.pieceOf(mirrored);
    const at = { x: -spot.at.x, y: spot.at.y };
    return { assembly: twin.assembly, offset: { x: at.x - twin.rootCentre.x, y: at.y - twin.rootCentre.y }, snapped: true };
  }

  /** The boxes (table metres) of parts that overlap another part: drawn with a red outline, and the launch check refuses them. */
  private overlapBoxes(): Box[] {
    const present = this.history.present;
    if (this.carry) return [];
    if (this.overlapCache?.workbench === present) return this.overlapCache.boxes;
    const boxes = this.solidBoxes(this.tableParts(present));
    const out = boxes.filter((box, i) => boxes.some((other, j) => i !== j && clashes(box, other))).map((entry) => entry.box);
    this.overlapCache = { workbench: present, boxes: out };
    return out;
  }
  private overlapCache: { readonly workbench: Workbench; readonly boxes: Box[] } | null = null;

  /** Records a changed rocket, with what came apart from it left on the table where it was, and keeps staging in step. `origin` is where the rocket's root centre was. */
  private commitRocket(result: Pick<Retreed, 'loose'> & { readonly rocket: Blueprint; readonly shift?: Vec2 }, keep: readonly LoosePiece[] = this.history.present.loose, origin: Vec2 = this.rootTable(this.design)): void {
    const next = restage(this.design, result.rocket, this.sim.catalog);
    const coming = result.loose.map((entry) => ({ blueprint: entry.blueprint, xM: origin.x + entry.at.x, yM: origin.y + entry.at.y }));
    // The rocket's root lands where it was (or, when the root changed or moved, where the new one was): nothing left on it moves.
    const anchor = this.anchorOf(next);
    const at = { x: origin.x + (result.shift?.x ?? 0), y: origin.y + (result.shift?.y ?? 0) };
    this.commit({ ...this.history.present, design: next, loose: [...keep, ...coming], rocket: { xM: at.x - anchor.x, yM: at.y - anchor.y } });
  }

  /** Clears the rocket off the table (nothing with a body is left), keeping `keep` and any instruments left over as loose parts. */
  private clearRocket(keep: readonly LoosePiece[], leftover: Blueprint | null): void {
    const origin = this.rootTable(this.design);
    const extra: LoosePiece[] = leftover
      ? placedParts(leftover).map((part) => ({ blueprint: { ...leftover, name: 'Piece', parts: [{ ...part, attachedTo: null, place: { ...part.place, x: 0, y: 0 } }] }, xM: origin.x + part.place.x, yM: origin.y + part.place.y }))
      : [];
    this.selectedId = null;
    this.commit({ ...blankWorkbench(this.design), loose: [...keep, ...extra] });
  }

  frame(screenWidth: number, screenHeight: number): void {
    // While carrying over the table, the table is drawn as it would be with the piece set down (2026-12-19), not with a separate ghost.
    this.previewShown = false;
    const previewed = this.previewFor(this.carry);
    this.previewShown = previewed !== null;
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
    const spot = carry && carry.moved && this.overCanvas() ? this.spotFor(carry, this.carriedCentre()) : null;
    const loose = this.looseDrawn();
    const rocketOffset = this.rocketOffset();
    // The carried piece is drawn on its grid place, fully shaded (2026-12-11), wherever the pointer is over the table.
    const ghostAt = carry && carry.moved ? (spot?.at ?? this.carriedCentre()) : null;
    const ghostOrigin = carry && ghostAt ? { x: ghostAt.x - carry.rootCentre.x, y: ghostAt.y - carry.rootCentre.y } : null;

    this.view.update({
      assembly: shown,
      selectedId: carry ? null : this.selectedId,
      selectedIsTank: !carry && Boolean(selected?.def.tank || selected?.def.resize),
      looseSelected: (() => {
        const target = this.looseSelected();
        return target ? { part: target.part, offset: target.entry.offset, handles: resizable(target.part.def) } : null;
      })(),
      ghost: carry && ghostOrigin && !previewed ? { assembly: carry.assembly, offset: ghostOrigin, snapped: true } : null,
      multiBoxes: this.multiBoxes(rocketOffset),
      highlightIds: this.highlighted,
      strutPreview: this.strutPreview(),
      ghostTwin: previewed ? null : this.twinGhost(carry, spot),
      loose: loose.map((entry) => ({ assembly: entry.assembly, offset: entry.offset })),
      highlightLoose: performance.now() < this.looseFlashUntilMs,
      overlapBoxes: this.overlapBoxes(),
      mirrorAxis: this.symmetric,
      markers: carry ? null : this.markers(stats),
      flow: carry ? [] : this.flowArrows(shown, selected?.instanceId ?? null),
      portMarks: [
        ...portMarks(shown),
        ...(carry && ghostOrigin && !previewed ? portMarks(carry.assembly).map((mark) => ({ ...mark, at: { x: mark.at.x + ghostOrigin.x - rocketOffset.x, y: mark.at.y + ghostOrigin.y - rocketOffset.y } })) : []),
      ],
      rocketOffset,
      gridOrigin: null,
      screenWidth,
      screenHeight,
      freeSpan: this.panel.freeSpan(screenWidth),
    });

    if (this.notice && this.notice.untilMs < performance.now()) this.notice = null;
    this.offCentre = stats.stages.some((stage) => stage.offCentre?.warning === true);
    this.panel.update({
      budget: { legs: this.budgetLegs ??= deltaVBudget(this.sim.bodies), haveMS: stats.totalVacuumDeltaVMS },
      name: this.design.name,
      selected,
      selectedInfo: selected ? this.selectionInfo(selected.instanceId) : null,
      canDeleteSelected: selected !== null,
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
      engineerBodies: this.sim.bodies.list.filter((body) => !body.isStar && !body.isSpace).map((body) => ({ id: body.id, name: body.name })),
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
        gravityMS2: surfaceGravityMS2(body),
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
    // No root (2026-12-11): whatever now touches the rocket joins it, whatever no longer does lies loose, each part on its own.
    const pinned = this.pinned(present, wanted);
    const next = this.settled(this.tableParts(pinned), pinned, BuilderScene.rootIdOf(pinned) ?? BuilderScene.rootIdOf(present), pinned.blank ? [] : pinned.design.parts.map((part) => part.id));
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
    // Undo and redo go back to tables whose pairs are in their links or mirror exactly; remembered pairs could be stale.
    this.pairs.clear();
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
      this.liftPart(part.instanceId, event.clientX, event.clientY, false);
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
    this.cursor = { x: event.clientX, y: event.clientY };
    this.shiftDown = event.shiftKey;
    const assembly = this.assemblyOf(this.design);
    const point = this.view.toMetres(event.clientX, event.clientY);
    const offset = this.rocketOffset(this.design);
    const local = { x: point.x - offset.x, y: point.y - offset.y };
    // A press on a part of a box selection drags the whole selection (2026-12-05).
    if (this.multi && this.pressInMulti(point, local)) {
      const present = this.history.present;
      const box = this.selectionBox(present, this.multi.parts, this.multi.loose);
      this.gesture = { kind: 'moveMulti', start: point, base: present, parts: this.multi.parts, loose: this.multi.loose, box, moved: false };
      return;
    }
    this.multi = null;

    const looseSelected = this.looseSelected();
    if (looseSelected && resizable(looseSelected.part.def)) {
      const offset = looseSelected.entry.offset;
      const looseHandle = this.view.handleAt(looseSelected.part, { x: point.x - offset.x, y: point.y - offset.y });
      if (looseHandle) {
        this.gesture = { kind: 'resize', handle: looseHandle, partId: looseSelected.part.instanceId, loose: true };
        this.continuousTag = null;
        return;
      }
    }
    const selected = massParts(assembly).find((part) => part.instanceId === this.selectedId);
    // A selected beam, panel or strut placed end to end (2026-12-19) has a grip at each end, and a beam one on each side.
    const grip = selected?.strutSpan && isSpanPart(selected.def) ? this.view.spanGripAt(selected, local) : null;
    if (selected && grip) {
      this.gesture = { kind: 'span', partId: selected.instanceId, grip, moved: false };
      this.continuousTag = null;
      return;
    }
    const handle = selected?.def.tank || selected?.def.resize ? this.view.handleAt(selected, local) : null;
    if (selected && handle) {
      this.gesture = { kind: 'resize', handle, partId: selected.instanceId };
      this.continuousTag = null;
      return;
    }

    const part = this.view.partAt(assembly, local);
    this.selectedLooseId = null;
    if (part) {
      this.selectedId = part.instanceId;
      this.gesture = { kind: 'pressPart', partId: part.instanceId, startX: event.clientX, startY: event.clientY, copy: event.altKey, single: !(event.ctrlKey || event.metaKey) };
      return;
    }
    for (const entry of [...this.looseDrawn()].reverse()) {
      const loosePart = this.view.partAt(entry.assembly, { x: point.x - entry.offset.x, y: point.y - entry.offset.y });
      if (loosePart) {
        this.selectedId = null;
        this.selectedLooseId = loosePart.instanceId;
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
    } else if (gesture.kind === 'resize' && gesture.loose) {
      const target = this.looseSelected(gesture.partId);
      if (!target) return;
      const raw = this.view.toMetres(event.clientX, event.clientY);
      this.dragHandle(target.part, gesture.handle, { x: raw.x - target.entry.offset.x, y: raw.y - target.entry.offset.y }, `resize-${gesture.partId}`, true);
    } else if (gesture.kind === 'resize') {
      const assembly = this.assemblyOf(this.design);
      const part = massParts(assembly).find((candidate) => candidate.instanceId === gesture.partId);
      if (!part) return;
      const offset = this.rocketOffset(this.design);
      const raw = this.view.toMetres(event.clientX, event.clientY);
      this.dragHandle(part, gesture.handle, { x: raw.x - offset.x, y: raw.y - offset.y }, `resize-${gesture.partId}`);
    } else if (gesture.kind === 'moveMulti') {
      const point = this.view.toMetres(event.clientX, event.clientY);
      const step = this.gridStepM();
      const raw = { x: point.x - gesture.start.x, y: point.y - gesture.start.y };
      // The selection lands on the grid by the same rule as a carried part (2026-12-12), even if it started off the grid.
      const move = gesture.box ? gridMove(movedBox(gesture.box, raw.x, raw.y), step) : null;
      const dx = move ? raw.x + move.x : snap(raw.x, step);
      const dy = move ? raw.y + move.y : snap(raw.y, step);
      if (!gesture.moved && Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return;
      this.moveSelection(gesture, dx, dy);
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
    } else if (gesture.kind === 'span') {
      gesture.moved = true;
      this.dragSpanGrip(gesture.partId, gesture.grip, event.clientX, event.clientY);
    } else if (gesture.kind === 'carry') {
      if (this.carry && !this.carry.moved) this.carry.moved = true;
    } else if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > DRAG_THRESHOLD_PX) {
      if (gesture.kind === 'pressPart') this.liftPart(gesture.partId, gesture.startX, gesture.startY, gesture.copy);
      else this.liftLoose(gesture.index, gesture.startX, gesture.startY);
    }
  }

  /**
   * A resize handle dragged to `point` (rocket drawing metres), 2026-12-05: the side dragged follows the pointer, snapped to the
   * grid, and the opposite side stays where it is. Length handles (the ends) change the length; side handles change the width,
   * evenly about the axis. When the part grows at its other end (the end it hangs from is the one dragged), a part hung beside
   * its parent slides along it, and otherwise the rest of the rocket moves; a mirror twin takes the same size.
   */
  private dragHandle(part: StackPart, handle: BuilderHandle, point: Vec2, tag: string, loose = false): void {
    const sideways = part.turns === 1 || part.turns === 3;
    const vertical = handle === 'top' || handle === 'bottom';
    const lengthHandle = vertical !== sideways;
    const step = this.snapTankSizes() ? this.gridStepM() : FREE_SIZE_STEP_M;
    const cx = drawnX(part);
    const halfAcross = acrossSpanM(part) / 2;
    const top = part.bottomM + alongSpanM(part);
    const range = part.def.resize ?? part.def.tank;
    let size: { lengthM?: number; diameterM?: number };
    if (lengthHandle) {
      const fixed = handle === 'top' ? part.bottomM : handle === 'bottom' ? top : handle === 'left' ? cx + halfAcross : cx - halfAcross;
      const span = Math.abs((vertical ? point.y : point.x) - fixed);
      size = { lengthM: Math.min(snap(span, step), part.def.resize ? part.def.resize.maxLengthM : this.rules.tankMaxLengthM) };
    } else {
      const span = 2 * Math.abs(vertical ? point.y - (part.bottomM + top) / 2 : point.x - cx);
      size = { diameterM: Math.min(snap(span, step), part.def.resize ? Math.max(this.rules.tankMaxDiameterM, part.def.diameterM) : this.rules.tankMaxDiameterM) };
    }
    if (range && size.lengthM !== undefined) size.lengthM = Math.max(range.minLengthM, size.lengthM);
    if (range && size.diameterM !== undefined) size.diameterM = Math.max(range.minDiameterM, size.diameterM);
    const dir = { x: handle === 'left' ? -1 : handle === 'right' ? 1 : 0, y: handle === 'top' ? 1 : handle === 'bottom' ? -1 : 0 };
    if (loose) {
      this.resizeLoose(part.instanceId, size, dir, tag);
      return;
    }
    const first = resizeToward(this.design, this.sim.catalog, part.instanceId, size, dir);
    if (!first.ok) {
      this.say(`It does not fit: ${first.reason}.`);
      return;
    }
    let rocket = first.rocket;
    const twinId = this.design.parts.find((candidate) => candidate.id === part.instanceId)?.mirror;
    if (twinId !== undefined && rocket.parts.some((candidate) => candidate.id === twinId)) {
      const twin = resizeToward(rocket, this.sim.catalog, twinId, size, { x: -dir.x, y: dir.y }, false);
      if (!twin.ok) {
        this.say(`It does not fit: ${twin.reason}.`);
        return;
      }
      rocket = twin.rocket;
    }
    const next = restage(this.design, rocket, this.sim.catalog);
    if (next === this.design) return;
    const pinned = this.pinned(this.history.present, { ...this.history.present, design: next });
    const workbench = first.shift.x === 0 && first.shift.y === 0 ? pinned : { ...pinned, rocket: { xM: pinned.rocket.xM + first.shift.x, yM: pinned.rocket.yM + first.shift.y } };
    this.history = tag === this.continuousTag ? amend(this.history, workbench) : record(this.history, workbench);
    this.continuousTag = tag;
    this.onChange(workbench);
  }

  /** Resizes a tank on the rocket; what hangs past it moves, and a size that would overlap is refused with a note. */
  private resize(partId: string, size: { lengthM?: number; diameterM?: number }, tag: string | null = null): void {
    if (!this.design.parts.some((part) => part.id === partId) && this.looseIndexOf(partId) >= 0) {
      this.resizeLoose(partId, size, null, tag);
      return;
    }
    let result = resizePlaced(this.design, this.sim.catalog, partId, size);
    // A mirrored part's twin takes the same size (2026-12-05).
    const twinId = this.design.parts.find((part) => part.id === partId)?.mirror;
    if (result.ok && twinId !== undefined && result.rocket.parts.some((part) => part.id === twinId)) {
      const twin = resizePlaced(result.rocket, this.sim.catalog, twinId, size);
      result = twin.ok ? { ...twin, ids: result.ids } : twin;
    }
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
    let part = this.view.partAt(assembly, { x: raw.x - offset.x, y: raw.y - offset.y });
    let instance: Blueprint['parts'][number] | undefined;
    let loose = false;
    if (part) {
      this.selectedId = part.instanceId;
      this.selectedLooseId = null;
      instance = staged(this.design, this.sim.catalog).parts.find((candidate) => candidate.id === part!.instanceId);
    } else {
      // A part lying loose has a menu too (2026-12-16).
      for (const entry of [...this.looseDrawn()].reverse()) {
        part = this.view.partAt(entry.assembly, { x: raw.x - entry.offset.x, y: raw.y - entry.offset.y });
        if (!part) continue;
        instance = entry.piece.blueprint.parts.find((candidate) => candidate.id === part!.instanceId);
        loose = true;
        break;
      }
      if (!part) return;
      this.selectedId = null;
      this.selectedLooseId = part.instanceId;
    }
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
        ...(part.def.beam ? { layer: { front: part.inFront === true } } : {}),
        ...(part.def.decoupler && part.def.resize ? { taper: nextTaper(part.topFraction ?? 1) } : {}),
        ...(part.def.tank?.inflatable
          ? { inflatedSize: { diameterM: part.inflatedDiameterM ?? part.def.tank.inflatable.defaultDiameterM, minM: part.def.tank.inflatable.minDiameterM, maxM: part.def.tank.inflatable.maxDiameterM } }
          : {}),
        stageNumber: !loose && instance?.stage !== undefined ? instance.stage + 1 : null,
        stageCount: loose ? 0 : this.stagingRows().length,
        canDelete: true,
        canTurn: !staysUpright(part.def),
        ...(part.def.beam && part.strutSpan ? { turnStepDeg: Math.round((SPAN_TURN_RAD * 180) / Math.PI) } : {}),
        mirrored: instance?.mirror !== undefined,
        minThrustLimit: this.rules.minThrustLimit,
        // Parts an action group can do something with (Milestone UX).
        ...(part.def.engine || part.def.leg || part.def.parachute || part.def.light || part.def.heatShield?.inflatedDiameterM || part.def.tank?.inflatable ? { group: instance?.group ?? null } : {}),
      }),
      x,
      y,
    );
  }

  // ---- Loose parts (2026-12-16, the user: "make it so you can resize non connected parts") ------------------------------

  /** Remembers two parts as mirror twins (see `pairs`), forgetting any earlier partner of either. */
  private pair(a: string, b: string): void {
    this.unpair(a);
    this.unpair(b);
    this.pairs.set(a, b);
    this.pairs.set(b, a);
  }

  /** Forgets part `id`'s remembered twin, both ways. */
  private unpair(id: string): void {
    const other = this.pairs.get(id);
    this.pairs.delete(id);
    if (other !== undefined && this.pairs.get(other) === id) this.pairs.delete(other);
  }

  /** The selected loose part (or the loose part `id`), its section as drawn, and the part; null with none or while carrying. */
  private looseSelected(id: string | null = this.selectedLooseId): { entry: ReturnType<BuilderScene['looseDrawn']>[number]; part: StackPart } | null {
    if (id === null || this.carry) return null;
    for (const entry of this.looseDrawn()) {
      const part = massParts(entry.assembly).find((candidate) => candidate.instanceId === id);
      if (part) return { entry, part };
    }
    return null;
  }

  /** Which loose section holds part `id` (-1: none). */
  private looseIndexOf(id: string, workbench: Workbench = this.history.present): number {
    return workbench.loose.findIndex((piece) => piece.blueprint.parts.some((part) => part.id === id));
  }

  /** The mirror twin of loose part `id`, when its twin lies loose too: its id. */
  private looseTwinOf(id: string): string | null {
    const parts = this.tableParts(this.history.present);
    const part = parts.find((candidate) => candidate.id === id);
    const remembered = this.pairs.get(id);
    const twin = part && this.symmetric ? (twinOnTable(parts, part) ?? parts.find((candidate) => candidate.id === remembered && candidate.id !== id)) : undefined;
    return twin && this.looseIndexOf(twin.id) >= 0 ? twin.id : null;
  }

  /** Records a workbench, folding a run of edits with the same tag (a drag) into one undo step. */
  private commitTagged(workbench: Workbench, tag: string | null): void {
    this.history = tag !== null && tag === this.continuousTag ? amend(this.history, workbench) : record(this.history, workbench);
    this.continuousTag = tag;
    this.onChange(workbench);
  }

  /**
   * Changes loose sections: `change` gets each section holding one of `ids` (the part and, in mirror mode, its twin) and returns it
   * changed, or a reason it cannot be. Nothing changes if any is refused.
   */
  private editLoose(ids: readonly string[], change: (piece: LoosePiece, id: string, isTwin: boolean) => LoosePiece | string, tag: string | null = null): boolean {
    const loose = [...this.history.present.loose];
    for (const [order, id] of ids.entries()) {
      const index = this.looseIndexOf(id);
      if (index < 0) continue;
      const result = change(loose[index]!, id, order > 0);
      if (typeof result === 'string') {
        this.say(result);
        return false;
      }
      loose[index] = result;
    }
    this.commitTagged({ ...this.history.present, loose }, tag);
    return true;
  }

  /** The selected loose part and its loose twin. */
  private looseTargets(id: string): string[] {
    const twin = this.looseTwinOf(id);
    return twin !== null ? [id, twin] : [id];
  }

  /** Resizes a loose part (and its loose twin): toward `dir` like a handle, or about its centre from the menu (`dir` null). */
  private resizeLoose(id: string, size: { lengthM?: number; diameterM?: number }, dir: Vec2 | null, tag: string | null): void {
    const catalog = this.sim.catalog;
    // A loose section is placed by its base part's centre, which stays put when the part changes size: a length handle moves
    // the centre half the change its way, so the opposite end stays still (a width handle widens evenly, as on the rocket).
    const placed = (piece: LoosePiece, blueprint: Blueprint, partId: string, toward: Vec2 | null): LoosePiece => {
      if (!toward || size.lengthM === undefined) return { ...piece, blueprint };
      const was = rectsOf(piece.blueprint, catalog).get(partId);
      const now = rectsOf(blueprint, catalog).get(partId);
      if (!was || !now) return { ...piece, blueprint };
      const dx = now.x1 - now.x0 - (was.x1 - was.x0);
      const dy = now.y1 - now.y0 - (was.y1 - was.y0);
      return { ...piece, blueprint, xM: piece.xM + (toward.x * dx) / 2, yM: piece.yM + (toward.y * dy) / 2 };
    };
    this.editLoose(
      this.looseTargets(id),
      (piece, partId, isTwin) => {
        const toward = dir ? (isTwin ? { x: -dir.x, y: dir.y } : dir) : null;
        const result = resizePlaced(piece.blueprint, catalog, partId, size);
        return result.ok ? placed(piece, result.rocket, partId, toward) : `It does not fit: ${result.reason}.`;
      },
      tag,
    );
  }

  /** Turns or flips a loose part; its loose twin turns the mirror way. */
  private reorientLoose(id: string, how: 'turn' | 'turnBack' | 'flip'): void {
    const mirrored = how === 'turn' ? 'turnBack' : how === 'turnBack' ? 'turn' : 'flip';
    this.editLoose(this.looseTargets(id), (piece, partId, isTwin) => {
      const result = reorient(piece.blueprint, this.sim.catalog, partId, isTwin ? mirrored : how);
      return result.ok ? { ...piece, blueprint: result.rocket } : `Cannot ${how === 'flip' ? 'flip' : 'turn'} it there: ${result.reason}.`;
    });
  }

  /** Deletes a loose part with the instruments inside it, and its loose twin (as on the rocket). */
  private deleteLoose(id: string): void {
    const gone = new Set(this.looseTargets(id).map((partId) => this.looseIndexOf(partId)));
    this.selectedLooseId = null;
    this.commit({ ...this.history.present, loose: this.history.present.loose.filter((_, index) => !gone.has(index)) });
  }

  /** A part menu item for a loose part: the same changes as on the rocket, made to its loose section. */
  private applyLooseMenuAction(action: BuilderMenuAction): void {
    const id = this.selectedLooseId!;
    const target = this.looseSelected(id);
    if (!target) return;
    const part = target.part;
    const catalog = this.sim.catalog;
    const each = (change: (blueprint: Blueprint, partId: string) => Blueprint): void => {
      this.editLoose(this.looseTargets(id), (piece, partId) => ({ ...piece, blueprint: change(piece.blueprint, partId) }));
    };
    switch (action.kind) {
      case 'thrust':
        each((blueprint, partId) => setThrustLimit(blueprint, catalog, partId, Math.max(action.fraction, this.rules.minThrustLimit)));
        break;
      case 'crossfeed':
        each((blueprint, partId) => setCrossfeed(blueprint, catalog, partId, action.on));
        break;
      case 'resize':
        this.resizeLoose(
          id,
          {
            ...(action.lengthDeltaM !== undefined ? { lengthM: Math.min(part.heightM + action.lengthDeltaM, this.rules.tankMaxLengthM) } : {}),
            ...(action.diameterDeltaM !== undefined ? { diameterM: Math.min(part.diameterM + action.diameterDeltaM, this.rules.tankMaxDiameterM) } : {}),
          },
          null,
          null,
        );
        break;
      case 'turn':
      case 'turnBack':
      case 'flip':
        this.reorientLoose(id, action.kind);
        break;
      case 'delete':
        this.deleteLoose(id);
        break;
      case 'unmirror': {
        const twin = this.looseTwinOf(id);
        this.unpair(id);
        this.editLoose(twin !== null ? [id, twin] : [id], (piece, partId) => ({ ...piece, blueprint: withoutSymmetry(piece.blueprint, partId) }));
        this.say('Symmetry removed: each part now changes on its own.');
        break;
      }
      case 'legLaunch':
        each((blueprint, partId) => setLegDeployedAtLaunch(blueprint, catalog, partId, action.deployed));
        break;
      case 'layer':
        each((blueprint, partId) => setBeamLayer(blueprint, catalog, partId, action.front ? 'front' : 'behind'));
        break;
      case 'taper':
        each((blueprint, partId) => setTaper(blueprint, catalog, partId, action.topFraction));
        break;
      case 'inflatedSize':
        each((blueprint, partId) => setInflatedDiameter(blueprint, catalog, partId, action.diameterM));
        break;
      case 'skin':
        each((blueprint, partId) => setSkin(blueprint, catalog, partId, action.skin));
        break;
      case 'group':
        each((blueprint, partId) => ({
          ...blueprint,
          parts: blueprint.parts.map((candidate) => {
            if (candidate.id !== partId) return candidate;
            const { group: _old, ...rest } = candidate;
            return action.group === null ? rest : { ...rest, group: action.group };
          }),
        }));
        break;
      case 'stage':
      case 'subassembly':
        // A loose part is not in the rocket: it has no stage, and is not saved as a section.
        break;
    }
  }

  /**
   * C in the builder (2026-12-16, the user: "pressing c while hovering or selecting a part makes it so you start building that
   * part like if you had clicked on the menu", and "pressing c should copy the size and other settings of the part too"): a copy
   * of the part under the pointer, else of the selected part, with its size, settings and the instruments inside it, follows the
   * pointer until the next click, as a part from the parts list does. The part itself stays where it is.
   */
  private carryKindUnderPointer(): void {
    if (this.carry || this.strutMode || !this.overCanvas()) return;
    const point = this.view.toMetres(this.cursor.x, this.cursor.y);
    const offset = this.rocketOffset(this.design);
    let part = this.view.partAt(this.assemblyOf(this.design), { x: point.x - offset.x, y: point.y - offset.y });
    for (const entry of [...this.looseDrawn()].reverse()) {
      if (part) break;
      part = this.view.partAt(entry.assembly, { x: point.x - entry.offset.x, y: point.y - entry.offset.y });
    }
    const hovered = part !== null;
    part ??= massParts(this.assemblyOf(this.design)).find((candidate) => candidate.instanceId === this.selectedId) ?? this.looseSelected()?.part ?? null;
    if (!part) return;
    if (this.rules.parts && !this.rules.parts.has(part.def.id)) return;
    this.liftPart(part.instanceId, this.cursor.x, this.cursor.y, true);
    const carried = this.carry as Carry | null;
    if (!carried) return;
    carried.sticky = true;
    carried.moved = true;
    // Copied from the selection, not from under the pointer: the copy comes to the pointer, centred on it.
    if (!hovered) (carried as { grab: Vec2 }).grab = { x: 0, y: 0 };
    this.gesture = { kind: 'carry' };
  }

  /** An item of the part menu was chosen, for the selected part. */
  applyMenuAction(action: BuilderMenuAction): void {
    if (!this.selectedId && this.selectedLooseId && !this.carry) {
      this.applyLooseMenuAction(action);
      return;
    }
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
      case 'unmirror':
        this.unpair(id);
        this.edit(withoutSymmetry(this.design, id));
        this.say('Symmetry removed: each part now changes on its own.');
        break;
      case 'legLaunch':
        this.edit(setLegDeployedAtLaunch(this.design, this.sim.catalog, id, action.deployed));
        break;
      case 'layer':
        this.edit(setBeamLayer(this.design, this.sim.catalog, id, action.front ? 'front' : 'behind'));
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
    this.startCarry('new', piece, this.history.present, { x: 0, y: 0 });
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

  /**
   * Picks a part up off the table (2026-12-11, no root): only that part, with the instruments inside it, wherever it is (on the
   * rocket or loose), and in mirror mode its twin too. Alt carries a copy and leaves the table as it is. What it held stays where it
   * is; the table is worked out again without it.
   */
  private liftPart(partId: string, startX: number, startY: number, copy: boolean): void {
    this.gesture = null;
    const present = this.history.present;
    const parts = this.tableParts(present);
    const part = parts.find((candidate) => candidate.id === partId);
    if (!part) return;
    const catalog = this.sim.catalog;
    const withInstruments = (id: string): TablePart[] => parts.filter((candidate) => candidate.id === id || (isSurfaceMounted(catalog.parts[candidate.partId], candidate) && candidate.attachedTo?.instanceId === id));
    /** Parts as a piece of their own, the first one its base, at 0, 0. */
    const pieceFrom = (members: readonly TablePart[]): Blueprint => {
      const base = members[0]!.place;
      return {
        formatVersion: 5,
        name: 'Piece',
        parts: members.map((member, index) => ({
          ...member,
          ...(index === 0 ? { attachedTo: null } : {}),
          place: { ...member.place, x: member.place.x - base.x, y: member.place.y - base.y },
        })),
      };
    };
    const pressed = this.view.toMetres(startX, startY);
    const grab = { x: part.place.x - pressed.x, y: part.place.y - pressed.y };
    const mine = withInstruments(partId);
    if (copy) {
      const piece = pieceFrom(mine);
      this.startCarry('new', { ...piece, parts: piece.parts.map((member, index) => (index === 0 ? (({ mirror: _m, stage: _s, ...rest }) => rest)(member) : member)) as Blueprint['parts'] }, present, grab);
    } else {
      const remembered = this.pairs.get(part.id);
      const twinPart = this.symmetric ? (twinOnTable(parts, part) ?? parts.find((candidate) => candidate.id === remembered && candidate.id !== part.id)) : undefined;
      const theirs = twinPart ? withInstruments(twinPart.id) : [];
      const lifted = new Set([...mine, ...theirs].map((member) => member.id));
      const base = this.settled(parts.filter((candidate) => !lifted.has(candidate.id)), present, BuilderScene.rootIdOf(present), present.blank ? [] : present.design.parts.map((member) => member.id));
      this.startCarry('placed', pieceFrom(mine), base, grab);
      if (twinPart) this.carry!.twin = { piece: pieceFrom(theirs), from: { x: twinPart.place.x, y: twinPart.place.y } };
    }
    this.carry!.moved = true;
    this.selectedId = null;
    this.selectedLooseId = null;
  }

  /** The id of a loose part (its base part). */
  private looseId(index: number): string | null {
    const piece = this.history.present.loose[index];
    return piece ? rootOf(piece.blueprint).id : null;
  }

  /** A press on a loose part turned into a drag: it is picked up like any part. */
  private liftLoose(index: number, startX: number, startY: number): void {
    const id = this.looseId(index);
    this.gesture = null;
    if (id !== null) this.liftPart(id, startX, startY, false);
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
    if (gesture.kind === 'span') {
      // What now touches or no longer touches a structural beam joins the rocket or comes loose, folded into the same undo step.
      this.gesture = null;
      if (gesture.moved) this.settleSpanEdit();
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
    if (gesture.kind === 'moveMulti') {
      this.gesture = null;
      // A click without a move on a picked part picks just that part.
      if (!gesture.moved) {
        const point = this.view.toMetres(event.clientX, event.clientY);
        const offset = this.rocketOffset(this.design);
        const part = this.view.partAt(this.assemblyOf(this.design), { x: point.x - offset.x, y: point.y - offset.y });
        this.multi = null;
        this.selectedId = part?.instanceId ?? null;
      } else if (this.multi) {
        // Parts that came loose leave the selection (the loose ones moved keep their places in the list).
        this.multi = { parts: this.multi.parts.filter((id) => this.design.parts.some((part) => part.id === id)), loose: this.multi.loose };
      }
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
  private strutPreview(): { a: Vec2; b: Vec2; look?: BeamLook; widthM: number } | null {
    if (!this.strutMode) return null;
    const anchor = this.anchorOf(this.design);
    const b = this.strutPoint(this.cursor.x, this.cursor.y);
    const a = this.strutMode.a ?? b;
    const def = this.sim.catalog.parts[this.strutMode.partId];
    const look = def?.beam ? { look: def.beam.look } : {};
    return { a: { x: a.x + anchor.x, y: a.y + anchor.y }, b: { x: b.x + anchor.x, y: b.y + anchor.y }, widthM: def?.beam ? def.diameterM : 0.125, ...look };
  }

  /**
   * A grip of a placed beam, panel or strut dragged to the pointer (2026-12-19). An end grip moves that end to the pointer, snapped
   * to the grid (Shift: the finer grid), and the other end stays: so the part takes any length and any angle. A side grip sets a
   * beam's width, evenly about its centre line, in grid steps. A mirror twin follows the mirror way.
   */
  private dragSpanGrip(partId: string, grip: SpanGrip, clientX: number, clientY: number): void {
    const instance = this.design.parts.find((part) => part.id === partId);
    const def = instance ? this.sim.catalog.parts[instance.partId] : undefined;
    if (!instance?.place || !def || instance.params?.strutDx === undefined) return;
    const half = { x: instance.params.strutDx / 2, y: (instance.params.strutDy ?? 0) / 2 };
    const a = { x: instance.place.x - half.x, y: instance.place.y - half.y };
    const b = { x: instance.place.x + half.x, y: instance.place.y + half.y };
    const pointer = this.strutPoint(clientX, clientY);
    let ends = { a, b };
    let widthM: number | undefined;
    if (grip === 'a') ends = { a: pointer, b };
    else if (grip === 'b') ends = { a, b: pointer };
    else if (def.beam) {
      // The pointer's distance from the centre line, taken unsnapped, then the width snapped to the grid.
      const anchor = this.anchorOf(this.design);
      const offset = this.rocketOffset(this.design);
      const raw = this.view.toMetres(clientX, clientY);
      const p = { x: raw.x - offset.x - anchor.x, y: raw.y - offset.y - anchor.y };
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const across = Math.abs(((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / length);
      const step = this.snapTankSizes() ? this.gridStepM() / 2 : FREE_SIZE_STEP_M;
      widthM = Math.min(def.beam.maxWidthM, Math.max(def.beam.minWidthM, snap(2 * across, step)));
    } else return;
    if (Math.hypot(ends.b.x - ends.a.x, ends.b.y - ends.a.y) < 0.1) return;
    let result = respan(this.design, this.sim.catalog, partId, ends.a, ends.b, widthM);
    const twinId = instance.mirror;
    if (result.ok && twinId !== undefined && result.rocket.parts.some((part) => part.id === twinId)) {
      const twin = respan(result.rocket, this.sim.catalog, twinId, { x: -ends.a.x, y: ends.a.y }, { x: -ends.b.x, y: ends.b.y }, widthM);
      if (twin.ok) result = { ...twin, ids: result.ids };
    }
    if (!result.ok) {
      this.say(`It does not fit: ${result.reason}.`);
      return;
    }
    this.edit(restage(this.design, result.rocket, this.sim.catalog), `span-${partId}`);
  }

  /** After a grip drag: works out the rocket and the loose parts again, in the same undo step as the drag. */
  private settleSpanEdit(): void {
    const present = this.history.present;
    const next = this.settled(this.tableParts(present), present, BuilderScene.rootIdOf(present), present.blank ? [] : present.design.parts.map((part) => part.id));
    if (next.design === present.design && next.loose === present.loose && next.rocket === present.rocket) return;
    this.history = amend(this.history, next);
    this.onChange(next);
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

  /** Whether a press (table metres, and rocket-local) lands on a part of the box selection. */
  private pressInMulti(point: Vec2, local: Vec2): boolean {
    const multi = this.multi!;
    const part = this.view.partAt(this.assemblyOf(this.design), local);
    if (part) return multi.parts.includes(part.instanceId);
    return this.looseDrawn().some((entry) => multi.loose.includes(entry.index) && this.view.partAt(entry.assembly, { x: point.x - entry.offset.x, y: point.y - entry.offset.y }) !== null);
  }

  /** The box selection moved by (dx, dy) from where the drag began, as one undo step; refused moves leave it where it last fitted. */
  private moveSelection(gesture: Extract<Gesture, { kind: 'moveMulti' }>, dx: number, dy: number): void {
    const base = gesture.base;
    const movedLoose = base.loose.map((piece, index) => (gesture.loose.includes(index) ? { ...piece, xM: piece.xM + dx, yM: piece.yM + dy } : piece));
    let next: Workbench = { ...base, loose: movedLoose };
    if (gesture.parts.length > 0) {
      const result = moveParts(base.design, this.sim.catalog, new Set(gesture.parts), dx, dy);
      if (!result.ok) {
        this.say(`It does not fit there: ${result.reason}.`);
        return;
      }
      const design = restage(base.design, result.rocket, this.sim.catalog);
      const origin = { x: base.rocket.xM + this.anchorOf(base.design).x, y: base.rocket.yM + this.anchorOf(base.design).y };
      const at = { x: origin.x + result.shift.x, y: origin.y + result.shift.y };
      const anchor = this.anchorOf(design);
      const coming = result.loose.flatMap((entry) => explodeLoose({ blueprint: entry.blueprint, xM: origin.x + entry.at.x, yM: origin.y + entry.at.y }));
      next = { ...next, design, loose: [...movedLoose, ...coming], rocket: { xM: at.x - anchor.x, yM: at.y - anchor.y } };
    }
    this.history = gesture.moved ? amend(this.history, next) : record(this.history, next);
    gesture.moved = true;
    this.continuousTag = null;
    this.onChange(next);
  }

  /** Deletes everything the drag rectangle picked: its placed parts (the root too) and its loose parts. */
  private deleteMulti(): void {
    const multi = this.multi;
    if (!multi) return;
    this.multi = null;
    // The "N selected" notice goes with the selection.
    if (this.notice?.text.endsWith('Delete removes them.')) this.notice = null;
    // Every picked part goes, the root among them (2026-12-05); what they held stays loose where it was.
    const kept = this.history.present.loose.filter((_, index) => !multi.loose.includes(index));
    if (multi.parts.length === 0) {
      this.selectedId = null;
      this.commit({ ...this.history.present, loose: kept });
      return;
    }
    this.removeFromRocket(new Set(multi.parts), kept);
  }
}

/**
 * Resizes a part as a handle on side `dir` (table direction) asks (2026-12-05). `resizePlaced` grows a part away from the part it
 * hangs from; when the dragged side is the other one, a part hung beside its parent slides along it so the dragged side moves,
 * and otherwise the whole rocket must move by `shift` (only when `mayShift`; a twin never moves the rocket).
 */
export function resizeToward(design: Blueprint, catalog: Catalog, id: string, size: { lengthM?: number; diameterM?: number }, dir: Vec2, mayShift = true): { ok: true; rocket: Blueprint; shift: Vec2 } | { ok: false; reason: string } {
  const before = design.parts.find((part) => part.id === id);
  const oldLength = before ? (rectsOf(design, catalog).get(id) ?? null) : null;
  const result = resizePlaced(design, catalog, id, size);
  if (!result.ok) return result;
  const none = { x: 0, y: 0 };
  if (size.lengthM === undefined || !oldLength) return { ok: true, rocket: result.rocket, shift: none };
  const after = rectsOf(result.rocket, catalog).get(id)!;
  const lying = (before?.place?.rot ?? 0) % 2 === 1;
  const span = (rect: { x0: number; x1: number; y0: number; y1: number }): number => (lying ? rect.x1 - rect.x0 : rect.y1 - rect.y0);
  const dL = span(after) - span(oldLength);
  if (Math.abs(dL) < 1e-9) return { ok: true, rocket: result.rocket, shift: none };
  const grow = growthOf(design, id);
  if (grow.x * dir.x + grow.y * dir.y > 0.5) return { ok: true, rocket: result.rocket, shift: none };
  const move = { x: dir.x * dL, y: dir.y * dL };
  const node = before?.attachedTo?.node;
  if (node === 'left' || node === 'right') {
    const slid = moveParts(result.rocket, catalog, beyond(result.rocket, id), move.x, move.y);
    if (slid.ok && slid.loose.length === 0) return { ok: true, rocket: slid.rocket, shift: none };
  }
  return { ok: true, rocket: result.rocket, shift: mayShift ? move : none };
}

/** The part and its twin no longer mirror each other (2026-12-05). */
export function withoutSymmetry(design: Blueprint, id: string): Blueprint {
  const twin = design.parts.find((part) => part.id === id)?.mirror;
  if (twin === undefined) return design;
  const ids = new Set([id, twin]);
  return { ...design, parts: design.parts.map((part) => (ids.has(part.id) && part.mirror !== undefined ? (({ mirror: _m, ...rest }) => rest)(part) : part)) };
}

/**
 * Whether a piece just set down gets a mirror twin (2026-12-05): only when all of it lies clear of the rocket's centre line. A
 * part on the axis, or touching it, has no other side, so it gets none (a twin there doubled it side by side).
 */
export function wantsTwin(rocket: Blueprint, ids: readonly string[], catalog: Catalog): boolean {
  const rects = rectsOf(rocket, catalog);
  const mine = ids.map((id) => rects.get(id)).filter((rect): rect is NonNullable<typeof rect> => rect !== undefined);
  if (mine.length === 0) return false;
  const x0 = Math.min(...mine.map((rect) => rect.x0));
  const x1 = Math.max(...mine.map((rect) => rect.x1));
  return x0 > 0.01 || x1 < -0.01;
}

/** A tank's name with its size, so the fuel flow list tells tanks apart. */
function describePart(part: { readonly def: { readonly name: string; readonly tank?: unknown }; readonly diameterM: number; readonly heightM: number }): string {
  return part.def.tank ? `${part.def.name} ${part.diameterM.toFixed(2)} × ${part.heightM.toFixed(1)} m` : part.def.name;
}

/** A part with resize handles: a tank, or a part with a size range. */
function resizable(def: PartDef): boolean {
  return Boolean(def.tank || def.resize);
}
