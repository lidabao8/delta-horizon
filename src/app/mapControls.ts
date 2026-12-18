import type { MapFocus, MapFrame, MapView, NodePart } from '../render/mapView/mapView';
import type { FlightScene } from './flightScene';

type MapGesture =
  | { kind: 'pan'; x: number; y: number; moved: boolean }
  | { kind: 'node'; onPlan: boolean }
  | { kind: 'handle'; part: Exclude<NodePart, 'node'>; startX: number; startY: number; x: number; y: number; onPlan: boolean };

/**
 * A flight plan made on the map (2026-12-17, the user: "make the burn planner be planner sort of like the transfer nodes, so you
 * click on the map and the preview is shown and you click on the preview to add a burn there").
 */
export interface MapPlanHooks {
  /** Whether a plan is being made: its path is drawn and clicks on it add burns. */
  readonly active: () => boolean;
  /** A click on the plan's drawn path at world time `timeS`. */
  readonly onPathClick: (timeS: number, screenX: number, screenY: number) => void;
  /** The chosen burn's handles pulled (m/s along prograde and radial out). */
  readonly adjust: (progradeMS: number, radialMS: number) => void;
  /** The chosen burn's Δv size now (m/s), which sets how fast its handles change it. */
  readonly deltaV?: () => number;
  /** The chosen burn's ring dragged to where the path passes at `timeS`. */
  readonly move: (timeS: number) => void;
  /** A click on another of the plan's burns: its handles show instead. */
  readonly select: (step: number) => void;
}

/**
 * How fast a pulled handle changes the burn (m/s per second) for a pull of `pulledPx` along its direction. 2026-12-16 (the
 * user: "make them move when dragged a little"): a linear part so a small pull already does something (10 px: about 7 m/s
 * a second, was 2), with the squared part kept for big pulls. A dead zone of 2 px ignores a hand's tremble.
 */
export function handlePullRateMS(pulledPx: number): number {
  const px = Math.sign(pulledPx) * Math.max(0, Math.abs(pulledPx) - 2);
  return 0.6 * px + 0.02 * px * Math.abs(px);
}

/**
 * How much faster a handle changes a burn that is already big (2026-12-18, the user: "not increase dv linearly, but in a way so that
 * i can make small changes for low dv and still not have to type in values for too high dv"): the change grows in step with the burn,
 * so a held pull multiplies it (about tenfold every 2.3 s at a full pull) while a burn of a few m/s still moves in small steps.
 */
export function handleRateScale(deltaVMS: number): number {
  return 1 + Math.abs(deltaVMS) / 100;
}

/**
 * Mouse control of the map: drag to pan, click a body or vessel to center on
 * it, click the orbit for a menu (place a node there, or warp there), drag
 * the node along the orbit, and pull its handles to set the burn. Right-click a body or vessel to have the view follow
 * it (2026-12-17); right-click empty space to stop following.
 */
export class MapControls {
  /** The frame last drawn, which is what the mouse is pointing at. */
  frame: MapFrame | null = null;
  /** Whether the node is selected, which opens its panel. Clicking the node or placing it selects it. */
  nodeSelected = false;
  private gesture: MapGesture | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly mapView: MapView,
    private readonly scene: FlightScene,
    /** Whether the map is on screen, and whether maneuver nodes may be edited. */
    private readonly state: () => { open: boolean; canEditNode: boolean },
    /** A click on the orbit being flown (not a drag): the app offers what can be done there. */
    private readonly onOrbitClick: (nu: number, screenX: number, screenY: number, orbit: number) => void = (nu) => this.scene.placeNodeAt(nu),
    /** A click on a body or vessel: the app centers on it, or offers to target it. */
    private readonly onPick: (picked: MapFocus, screenX: number, screenY: number) => void = (picked) => this.mapView.setFocus(picked),
    private readonly plan: MapPlanHooks | null = null,
  ) {
    canvas.addEventListener('pointerdown', (event) => this.onDown(event));
    canvas.addEventListener('contextmenu', (event) => this.onRightClick(event));
    window.addEventListener('pointermove', (event) => this.onMove(event));
    window.addEventListener('pointerup', (event) => this.onUp(event));
  }

  /** While a handle is held, the burn grows faster the farther the handle is pulled. Call once per frame. */
  pullHandle(frameS: number): void {
    const gesture = this.gesture;
    if (gesture?.kind !== 'handle') return;
    const node = gesture.onPlan ? this.frame?.planNode : this.frame?.node;
    if (!node) return;
    const direction = this.mapView.handleDirection(node, gesture.part);
    const pulledPx = (gesture.x - gesture.startX) * direction.x + (gesture.y - gesture.startY) * direction.y;
    this.mapView.setHandlePull(gesture.part, pulledPx, gesture.onPlan);
    const sizeMS = gesture.onPlan ? (this.plan?.deltaV?.() ?? 0) : this.scene.editedNodeDeltaV();
    const changeMS = handlePullRateMS(pulledPx) * handleRateScale(sizeMS) * frameS;
    if (changeMS === 0) return;
    const adjust = gesture.onPlan ? (p: number, r: number) => this.plan?.adjust(p, r) : (p: number, r: number) => this.scene.adjustNode(p, r);
    if (gesture.part === 'prograde') adjust(changeMS, 0);
    if (gesture.part === 'retrograde') adjust(-changeMS, 0);
    if (gesture.part === 'radialOut') adjust(0, changeMS);
    if (gesture.part === 'radialIn') adjust(0, -changeMS);
  }

  /** The plan burn's part under the pointer, while a plan is made on the map. */
  private pickPlanNode(x: number, y: number): NodePart | null {
    const planNode = this.frame?.planNode;
    return planNode && this.plan?.active() ? this.mapView.pickNode(planNode, x, y, true) : null;
  }

  private onDown(event: PointerEvent): void {
    const { open, canEditNode } = this.state();
    if (!open || event.button !== 0) return;
    const planPart = this.pickPlanNode(event.clientX, event.clientY);
    const part =
      planPart ?? (canEditNode && this.frame?.node ? this.mapView.pickNode(this.frame.node, event.clientX, event.clientY) : null);
    const onPlan = planPart !== null;
    if (part && !onPlan) this.nodeSelected = true;
    if (part === 'node') this.gesture = { kind: 'node', onPlan };
    else if (part) {
      this.gesture = { kind: 'handle', part, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, onPlan };
    } else this.gesture = { kind: 'pan', x: event.clientX, y: event.clientY, moved: false };
  }

  private onMove(event: PointerEvent): void {
    const gesture = this.gesture;
    this.mapView.setPointer(event.clientX, event.clientY);
    if (!gesture) {
      // Hovering: the handle under the pointer is highlighted and named.
      const { open, canEditNode } = this.state();
      const node = this.frame?.node;
      const planPart = open ? this.pickPlanNode(event.clientX, event.clientY) : null;
      if (planPart) this.mapView.setHovered(planPart, true);
      else this.mapView.setHovered(open && canEditNode && node ? this.mapView.pickNode(node, event.clientX, event.clientY) : null);
      this.hoverGhosts(open, event.clientX, event.clientY);
      return;
    }
    if (gesture.kind === 'pan') {
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
      this.mapView.panBy(dx, dy);
      this.gesture = { kind: 'pan', x: event.clientX, y: event.clientY, moved: true };
    } else if (gesture.kind === 'handle') {
      gesture.x = event.clientX;
      gesture.y = event.clientY;
    } else if (gesture.onPlan) {
      // The plan's burn slides along its drawn path (the time where the path passes the pointer).
      if (!this.frame) return;
      const timeS = this.mapView.pickProgramPath(this.frame, event.clientX, event.clientY);
      if (timeS !== null) this.plan?.move(timeS);
    } else {
      const picked = this.mapView.pickOrbit(event.clientX, event.clientY, true);
      if (picked !== null) this.scene.placeNodeAt(picked.nu);
    }
  }

  /**
   * Ghosts follow the pointer (2026-12-18): resting on the plan's path or a node's orbit, the map shows where every world and craft
   * will be when the ship gets there.
   */
  private hoverGhosts(open: boolean, x: number, y: number): void {
    if (!open || !this.frame || !this.scene.ghostsWanted()) {
      this.scene.setGhostHover(null);
      return;
    }
    const onPath = this.plan?.active() ? this.mapView.pickProgramPath(this.frame, x, y) : null;
    if (onPath !== null) {
      this.scene.setGhostHover({ timeS: onPath, orbit: null });
      return;
    }
    const picked = this.mapView.pickOrbit(x, y);
    const timeS = picked ? this.scene.timeOnMapOrbit(picked.orbit, picked.nu) : null;
    this.scene.setGhostHover(picked && timeS !== null ? { timeS, orbit: picked.orbit } : null);
  }

  /** 2026-12-17 (the user): right-click a ship or a world to have the camera follow it; on empty space, stop following. */
  private onRightClick(event: MouseEvent): void {
    if (!this.state().open || !this.frame || this.gesture) return;
    event.preventDefault();
    const picked = this.mapView.pick(this.frame, event.clientX, event.clientY);
    if (picked) this.mapView.follow(this.frame, picked);
    else this.mapView.stopFollowing(this.frame);
  }

  private onUp(event: PointerEvent): void {
    const gesture = this.gesture;
    this.gesture = null;
    if (gesture?.kind === 'handle') this.mapView.setHandlePull(null);
    if (gesture?.kind !== 'pan' || gesture.moved || !this.frame) return;
    // Milestone LF: a click on an event icon (Ap, Pe, SOI, impact...) pins or unpins its label.
    if (this.mapView.togglePinAt(event.clientX, event.clientY)) return;
    // Milestone N: "You are here" on the galactic disk zooms back to the Neighborhood.
    if (this.mapView.clickBackdrop(event.clientX, event.clientY)) return;
    const picked = this.mapView.pick(this.frame, event.clientX, event.clientY);
    if (picked) {
      this.onPick(picked, event.clientX, event.clientY);
      return;
    }
    // While a plan is made, a click on its drawn path adds a burn there (before the orbit, which the path often runs along).
    if (this.plan?.active()) {
      const burn = this.mapView.pickPlanBurn(this.frame, event.clientX, event.clientY);
      if (burn !== null) {
        this.plan.select(burn);
        return;
      }
      const timeS = this.mapView.pickProgramPath(this.frame, event.clientX, event.clientY);
      if (timeS !== null) {
        this.plan.onPathClick(timeS, event.clientX, event.clientY);
        return;
      }
    }
    const point = this.mapView.pickOrbit(event.clientX, event.clientY);
    if (point !== null) this.onOrbitClick(point.nu, event.clientX, event.clientY, point.orbit);
  }
}
