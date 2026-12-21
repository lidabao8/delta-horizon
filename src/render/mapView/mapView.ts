import { Container, Graphics, Text } from 'pixi.js';
import { CloudRingView } from '../cloudField';
import type { BiomeArc } from '../biomeSurface';
import { drawAtmosphereBands, drawNight, drawPlanet, facetCount, pushRing, type PlanetFrame } from '../planetShape';
import type { Vec2 } from '../../sim/math/vec2';
import { atmosphereRings } from '../skyColour';
import { StarLayer } from '../flightView/stars';
import { einsteinRadiusM, screenLens, SkyLens, type ScreenLens } from '../lensing';
import { asymptoteTrueAnomaly } from '../../sim/orbit/anomaly';
import { positionAtTrueAnomaly, type ConicShape } from '../../sim/orbit/elements';
import { drawPlanetRings, type MapRings } from './gasGiantMap';
import { defaultFloorDepthM, drawGasGiant, gasGiantPiece } from '../gasGiant';
import { boxClipFills } from './boxClip';
import { fanFills } from './fanFill';
import type { ArcView } from '../flightView/arc';
import { faceSpinRad } from '../planetSpin';
import { TINY_WORLD_PX, TinyWorlds } from './tinyWorlds';
export { TITANUS_RINGS, type MapRingBand, type MapRings } from './gasGiantMap';
import { sampleConic } from './conicPath';
import { createLitPathLayer, createThrustPathLayer } from './thrustPathLayer';
import { dottedRingSegments } from './dottedRing';
import { dashPolyline } from './dashLine';

/** The planned orbit's dashes and gaps on screen (2026-12-16: exact, evenly spaced). */
const DASH_PX = 9;
const DASH_GAP_PX = 7;
import { mouseShare, panAfterZoom } from './zoomAbout';
import { easeZoom as easeZoomStep } from '../camera';
import { stepFollowGlide, type FollowGlide } from './followGlide';
import type { ThrustPathPoint } from '../../sim/world/thrustPath';
import { MIN_MAP_ZOOM, NEIGHBORHOOD_ZOOM, mapScaleAt, scaleLabel, type MapScale } from './mapScale';
import { StellarLayer, type MapStar, type MapStraightPath } from './stellarLayer';
import { blackbodyHue } from '../blackbody';
import { starDotColor } from './starfield';
export type { MapStraightPath } from './stellarLayer';

const TWO_PI_MAP = 2 * Math.PI;

/** Milestone N: out to the galactic disk (was 2e-9, the whole of Halcyon's system). */
const MIN_ZOOM = MIN_MAP_ZOOM;
/** 2026-12-13: about 12 times closer than before (4e-3): the screen spans some 30 km of ground, not 400 km. */
const MAX_ZOOM = 5e-2;
/** The zoom the local scope starts at: a low orbit round a body fills the screen. */
const LOCAL_ZOOM = 6e-5;
/** 2026-12-13: zooming in this close (px, or a fifth of the screen's short side if more) to the flown vessel follows it. */
const CRAFT_NEAR_PX = 80;
/** Drawn things bigger than this many screens across are skipped: a line that long looks straight and only costs precision. */
const HUGE_SCREENS = 20;
const BODY_ORBIT_COLOR = 0x3a4a66;
const LABEL_STYLE = { fontFamily: 'system-ui, -apple-system, sans-serif', fontSize: 12, fill: 0xd7dde8 } as const;

export interface MapBody {
  readonly id: string;
  readonly name: string;
  /** Centre, relative to the root body (Halcyon). */
  readonly position: Vec2;
  readonly radiusM: number;
  readonly color: number;
  /** Top of the atmosphere above the surface, or 0. */
  readonly atmosphereM: number;
  readonly skyColor: number;
  /** The sky's colour in thin air, and the air's scale height: with `skyColor` they give the same fade as the flight view. */
  readonly skyHighColor: number;
  readonly scaleHeightM: number;
  /** Sphere of influence, or Infinity for the root body. */
  readonly soiRadiusM: number;
  /** The body's own orbit, drawn around `orbitCentre`. */
  readonly orbit: ConicShape | null;
  readonly orbitCentre: Vec2;
  /** The flown vessel's target: drawn with a target ring. */
  readonly target?: boolean;
  /** The player's home world: where the map looks when nothing else is in focus. */
  readonly home?: boolean;
  /** Milestone LF: how the world looks from space (drawing only). */
  readonly surface?: 'grass' | 'rock' | 'sand' | 'regolith' | 'scorched';
  readonly seaColor?: number;
  /** The world's biomes (`biomeSurface.ts`). */
  readonly biomes?: readonly BiomeArc[];
  readonly cloudColor?: number;
  readonly rotationRad?: number;
  /** The soil under the surface, the sim's terrain and the launch site: the same faceted world as the flight view. */
  readonly soilColor?: number;
  readonly heightAt?: (longitudeRad: number) => number;
  readonly padLongitudeRad?: number | null;
  /** How far the clouds have turned (the world's turn plus their drift), for the same clouds as the flight view. */
  readonly cloudTurnRad?: number;
  /** Gas giants are drawn with latitude cloud bands instead of a solid surface. */
  readonly gasGiant?: boolean;
  /** A gas giant's crush floor below its cloud tops (m): sets the depth of its cloud layers, as in the flight view. */
  readonly floorDepthM?: number;
  /** Concentric planetary rings (Titanus), in multiples of `radiusM`. */
  readonly rings?: MapRings;
  /** Milestone N: a star, drawn in its blackbody colour; past the star systems, as a dot with its name and distance. */
  readonly isStar?: boolean;
  readonly temperatureK?: number;
  /** Milestone N: where this world's own star is (relative to the root), for its night side; null for none (a star). */
  readonly starPosition?: Vec2 | null;
  /**
   * Milestone T: a compact body. A neutron star's two pulsar beams (their direction now and how far they reach),
   * or a black hole's Schwarzschild radius (for its glowing disk). Drawing only.
   */
  readonly compact?:
    | { readonly kind: 'neutronStar'; readonly beamAxisRad: number | null; readonly beamHalfWidthRad: number; readonly beamReachM: number }
    | { readonly kind: 'blackHole'; readonly schwarzschildM: number };
}

export interface MapVessel {
  readonly id: string;
  readonly name: string;
  readonly position: Vec2;
  readonly angleRad: number;
  readonly active: boolean;
  readonly debris: boolean;
  /** The flown vessel's target: drawn with a target ring. */
  readonly target?: boolean;
}

/** A conic drawn around a body, with optional apoapsis and periapsis markers. */
export interface MapOrbit {
  readonly shape: ConicShape;
  readonly centre: Vec2;
  /** Draw no farther from the centre than this (the body's sphere of influence). */
  readonly maxRadiusM: number;
  /** The stretch of the conic to draw, as true anomalies in the direction of travel. Null draws all of it. */
  readonly range: { readonly fromNu: number; readonly toNu: number } | null;
  /** The patch being flown, later patches of the same path, or the path planned after a maneuver node. */
  readonly style: 'current' | 'later' | 'planned';
  readonly apoapsis: { readonly label: string } | null;
  readonly periapsis: { readonly label: string } | null;
  /** Points of interest along it, positioned relative to `centre`. */
  readonly markers: readonly MapMarker[];
}

/** A marked point on a trajectory. Each kind has its own shape. */
export interface MapMarker {
  readonly kind: 'soi' | 'atmosphere' | 'impact' | 'closest' | 'transfer';
  readonly local: Vec2;
  readonly label: string;
}

/** The maneuver node, with the directions its handles point in. */
export interface MapNode {
  /** Relative to the root body. */
  readonly position: Vec2;
  /** Unit vectors in the world: along the velocity at the node, and across it away from the body. */
  readonly prograde: Vec2;
  readonly radial: Vec2;
  readonly label: string;
}

export type NodePart = 'node' | 'prograde' | 'retrograde' | 'radialOut' | 'radialIn';

export interface MapFrame {
  readonly screenWidth: number;
  readonly screenHeight: number;
  readonly bodies: readonly MapBody[];
  readonly vessels: readonly MapVessel[];
  readonly orbits: readonly MapOrbit[];
  /** The selected maneuver node, drawn with its handles. */
  readonly node: MapNode | null;
  /** The flight plan's chosen node burn, drawn with handles like a node (2026-12-17); null or left out for none. */
  readonly planNode?: MapNode | null;
  /** The plan's other node burns (drawn among `otherNodes`), by step, so a click on one chooses it. */
  readonly planBurns?: readonly { readonly position: Vec2; readonly step: number }[];
  /** The other nodes of the chain: plain marks, relative to the root body. */
  readonly otherNodes?: readonly { readonly position: Vec2; readonly label: string }[];
  /** The closest approach to the target vessel: where each will be then, relative to the root body (Milestone 7). */
  /** The target vessel's own orbit, drawn thin in the target's color. */
  readonly targetOrbit?: { readonly shape: ConicShape; readonly centre: Vec2; readonly maxRadiusM: number } | null;
  readonly approach?: { readonly vessel: Vec2; readonly target: Vec2; readonly label: string } | null;
  /** The comm links in use (Milestone 9), as pairs of positions relative to the root body. */
  readonly commLinks?: readonly { readonly a: Vec2; readonly b: Vec2 }[];
  /** Flags planted on other worlds (Milestone UX), relative to the root body. */
  readonly flags?: readonly { readonly position: Vec2; readonly label: string }[];
  /** Milestone F: where burn warp takes the flown vessel, each point relative to its body (drawn dashed orange). */
  readonly thrustPath?: readonly ThrustPathPoint[];
  /** The coast after a burn program's path (2026-12-05), drawn fainter. */
  readonly thrustPathAfter?: readonly ThrustPathPoint[];
  /**
   * Where the worlds and craft will be at a moment on the planned path (2026-12-18), drawn faint, in the frame of that part of the
   * path, relative to the root; the target's ghost carries a label.
   */
  readonly ghosts?: readonly { readonly id: string; readonly kind: 'body' | 'vessel'; readonly position: Vec2; readonly radiusM: number; readonly color: number; readonly target?: boolean; readonly label?: string }[];
  /** The flown vessel's place at the ghosts' moment, while the pointer picks it, with how long until then. */
  readonly ghostMark?: { readonly position: Vec2; readonly label: string } | null;
  /** Milestone N: the path's straight stretches between the stars, relative to the root. */
  readonly straightPaths?: readonly MapStraightPath[];
  /**
   * Milestone R: above 1% of c, the flown vessel's distance to the star its trip is about, in home measure and as seen from the
   * ship (user, 2026-12-14: the map shows both); null or left out otherwise.
   */
  readonly seenStar?: { readonly starId: string; readonly homeM: number; readonly seenM: number } | null;
}

const HANDLE_DISTANCE_PX = 40;
/** A flight plan's node burn's ring: the color of the plan's drawn path. */
const PLAN_NODE_COLOR = 0xff8c32;
/** How far a held handle can be drawn out past its rest place (2026-12-16). */
const HANDLE_PULL_MAX_PX = 90;
/** How close the pointer must be to a handle's centre to grab it (the handles are drawn 7 px across). */
const HANDLE_HIT_PX = 16;
const HANDLE_NAMES = { node: 'Node', prograde: 'Prograde', retrograde: 'Retrograde', radialOut: 'Radial out', radialIn: 'Radial in' } as const;
/** The part of the segment a–b inside a box (Liang–Barsky), or null when none of it is: a link across the system is far longer than the screen. */
function clipToBox(a: Vec2, b: Vec2, x0: number, y0: number, x1: number, y1: number): [Vec2, Vec2] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] as const) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
    }
  }
  return t0 > t1 ? null : [{ x: a.x + t0 * dx, y: a.y + t0 * dy }, { x: a.x + t1 * dx, y: a.y + t1 * dy }];
}

const NODE_COLOR = 0xf2c14e;
/** The comm overlay's links. */
const COMM_COLOR = 0x5fe0c0;
/** The target's ring, here and on the HUD's dial. */
const TARGET_COLOR = 0xe58cff;
/** Milestone LF: KSP's map colours: the orbit flown in cyan, later patches in orange, the planned orbit in dashed yellow. */
const STYLE_COLORS = { current: 0x4fd2f6, later: 0xff9a2e, planned: 0xffd24a } as const;

/** Which kinds of things the map shows (Milestone LF, A3.5: the filter buttons). */
export interface MapFilters {
  debris: boolean;
  flags: boolean;
  soi: boolean;
  comms: boolean;
  vessels: boolean;
}

/** Marker colours: the usual set, and one that stays distinct with the common forms of colour blindness. */
const MARKER_COLORS = {
  normal: { apoapsis: 0x9be36a, periapsis: 0xffb347, prograde: 0x9be36a, retrograde: 0xff9a6b },
  safe: { apoapsis: 0xf0e442, periapsis: 0xcc79a7, prograde: 0xf0e442, retrograde: 0xd55e00 },
} as const;

export type MapFocus = { readonly kind: 'body' | 'vessel'; readonly id: string };

/**
 * The map: bodies, their orbits, vessels and the active vessel's orbit. All
 * positions arrive as float64 metres relative to the root body; they are
 * turned into screen pixels relative to the camera before anything reaches
 * PixiJS, and everything is drawn in pixels, so lines and icons keep the
 * same size on screen at any zoom.
 */
export class MapView {
  readonly container = new Container();
  private readonly lines = new Graphics();
  private readonly icons = new Graphics();
  private readonly labelLayer = new Container();
  private readonly labels: Text[] = [];
  private usedLabels = 0;
  /** Screen boxes of the labels placed so far this frame, so later ones can step out of their way. */
  private placedLabels: { x0: number; y0: number; x1: number; y1: number; key?: string }[] = [];
  /** Labels the player clicked away (Milestone LF): a small handle stays, which brings them back. */
  private readonly hiddenLabels = new Set<string>();
  private zoom = LOCAL_ZOOM;
  /** 2026-12-12: where the wheel has sent the zoom; `zoom` glides there frame by frame (`easeZoom`). */
  private zoomTarget = LOCAL_ZOOM;
  /** The screen offset from the centre (px, y down) the glide zooms toward, so the spot under the mouse stays put; null: the centre. */
  private zoomAnchor: Vec2 | null = null;
  /**
   * 2026-12-13: whether the zoom follows the flown vessel (the focus): near the flight view's scale it zooms about the vessel
   * and eases it to the centre, farther out about the mouse, blended smoothly (`panAfterZoom`). Off once the view is dragged.
   */
  private followingCraft = false;
  /** The zoom where the map meets the flight view, while a vessel is being flown (set by the game); null: none. */
  private craftZoom: number | null = null;
  /** The flown vessel in the frame last drawn: its id and where it was on screen. */
  private flown: { id: string; position: Vec2 } | null = null;
  /** Whether the map shows the whole system (Halcyon in the middle) rather than the vessel's neighborhood. */
  private systemScope = false;
  private focus: MapFocus | null = null;
  /** 2026-12-17: the view's slide onto something newly followed (right-click); null when the view sits on its focus + pan. */
  private glide: FollowGlide | null = null;
  /** Whether `centre` holds where the view was last drawn (so following something new can start from there). */
  private drawn = false;
  /** 2026-12-17: under the scale's name, what the view follows. */
  private readonly followText = new Text({ text: '', style: { ...LABEL_STYLE, fontSize: 12, fill: 0x7d8799 } });
  private hovered: NodePart | null = null;
  private nodeSelected = false;
  /** Offset of the view centre from the focus, in metres. */
  private pan: Vec2 = { x: 0, y: 0 };
  private centre: Vec2 = { x: 0, y: 0 };
  private size = { width: 1, height: 1 };
  private colors: (typeof MARKER_COLORS)['normal' | 'safe'] = MARKER_COLORS.normal;
  /** Screen points along the orbit being flown, with their true anomalies, for clicking on it. */
  /** Points of the clickable stretches of the path: the patch being flown and later patches past a change of sphere (`orbit`: index in the frame's orbits). */
  private pickable: { x: number; y: number; nu: number; orbit: number; first: boolean }[] = [];

  /** Milestone LF: the stars behind the map, and its filters, hover point and pinned labels. */
  private readonly stars = new StarLayer();
  /** 2026-12-20: the Maw's lens over the stars (`lensing.ts`), and the lens found while drawing this frame. */
  private readonly skyLens = new SkyLens(this.stars.container);
  private frameLens: ScreenLens | null = null;
  readonly filters: MapFilters = { debris: true, flags: true, soi: true, comms: true, vessels: true };
  private pointer: Vec2 | null = null;
  private readonly pinned = new Set<string>();
  /** Event icons drawn this frame, for hover and pinning: key, screen point. */
  private eventIcons: { key: string; at: Vec2 }[] = [];

  /** Milestone LF: each world as the same faceted cross-section as the flight view (`planetShape`), between the orbit lines and the icons. */
  private readonly planets = new Graphics();
  /** Each world's ring of clouds (`cloudField`), over its night side, tinted slice by slice. */
  private readonly cloudLayer = new Container();
  /** 2026-12-20: worlds a few pixels across, each drawn once and moved (`tinyWorlds.ts`), over the bigger worlds. */
  private readonly tinyWorlds = new TinyWorlds();
  private readonly cloudRings = new Map<string, CloudRingView>();

  /** Milestone F: the thrust path, over the orbit lines. */
  private readonly thrustPathLayer = createThrustPathLayer();
  private readonly thrustAfterLayer = createThrustPathLayer({ alpha: 0.45, dashPx: 4, gapPx: 6, widthPx: 1.5 });
  /** Where a burn program's engine runs, drawn solid over the dashed path (2026-12-17). */
  private readonly thrustLitLayer = createLitPathLayer();

  /** Milestone N: the stars and the galactic disk past the star systems, and the scale's name in the corner. */
  private readonly stellar = new StellarLayer();
  private readonly scaleText = new Text({ text: '', style: { ...LABEL_STYLE, fontSize: 13, fill: 0x9aa6bb } });
  private scale: MapScale = 'system';

  constructor() {
    this.container.addChild(this.skyLens.container, this.stellar.backdrop, this.lines, this.thrustAfterLayer.graphics, this.thrustPathLayer.graphics, this.thrustLitLayer.graphics, this.planets, this.tinyWorlds.container, this.cloudLayer, this.stellar.overlay, this.icons, this.labelLayer, this.scaleText, this.followText);
  }

  /** Milestone N: which of the three scales the map is at (the star systems, the Neighborhood, the galactic disk). */
  get mapScale(): MapScale {
    return this.scale;
  }

  /**
   * Milestone N: a click on the galactic disk's "You are here" brings the view back to the Neighborhood around it.
   * Returns whether the click was used.
   */
  clickBackdrop(x: number, y: number): boolean {
    if (this.scale !== 'galactic' || !this.stellar.hitsHere(x, y)) return false;
    this.pan = { x: 0, y: 0 };
    this.glide = null;
    this.zoomTarget = NEIGHBORHOOD_ZOOM;
    this.zoomAnchor = null;
    return true;
  }

  /** The star whose system holds a point (its sphere), or else the nearest star; null when there are none. */
  private starAround(frame: MapFrame, point: Vec2): MapBody | null {
    let best: MapBody | null = null;
    let bestD = Infinity;
    for (const body of frame.bodies) {
      if (!body.isStar) continue;
      const d = Math.hypot(body.position.x - point.x, body.position.y - point.y);
      const score = d <= body.soiRadiusM ? d - 1e30 : d;
      if (score < bestD) {
        best = body;
        bestD = score;
      }
    }
    return best;
  }

  /** Where the pointer is (for showing an event's label on hover, KSP-style). */
  setPointer(x: number, y: number): void {
    this.pointer = { x, y };
  }

  /** A click on an event icon pins (or unpins) its label. Returns whether a click hit one. */
  togglePinAt(x: number, y: number): boolean {
    // A click on a label: an event's label (Ap, Pe…) is unpinned; a planet's or ship's name is hidden or brought back.
    const box = this.placedLabels.find((b) => b.key && x >= b.x0 - 3 && x <= b.x1 + 3 && y >= b.y0 - 2 && y <= b.y1 + 2);
    if (box?.key) {
      if (box.key.startsWith('event:')) this.pinned.delete(box.key.slice('event:'.length));
      else if (this.hiddenLabels.has(box.key)) this.hiddenLabels.delete(box.key);
      else this.hiddenLabels.add(box.key);
      return true;
    }
    const hit = this.eventIcons.find((icon) => Math.hypot(icon.at.x - x, icon.at.y - y) <= 9);
    if (!hit) return false;
    if (this.pinned.has(hit.key)) this.pinned.delete(hit.key);
    else this.pinned.add(hit.key);
    return true;
  }

  /** Whether an event's label shows: pinned, or the pointer is on its icon. */
  private labelShown(key: string, at: Vec2): boolean {
    this.eventIcons.push({ key, at });
    return this.pinned.has(key) || (this.pointer !== null && Math.hypot(this.pointer.x - at.x, this.pointer.y - at.y) <= 12);
  }

  /** Switches between the usual marker colours and the colour-vision-safe ones. */
  setColorSafe(safe: boolean): void {
    this.colors = safe ? MARKER_COLORS.safe : MARKER_COLORS.normal;
  }

  setFocus(focus: MapFocus): void {
    this.focus = focus;
    this.pan = { x: 0, y: 0 };
    this.glide = null;
    this.zoomAnchor = null;
    this.followingCraft = true;
  }

  /** Where a body or vessel is in a frame (m, relative to the root body); null when it is not in it. */
  private positionOf(frame: MapFrame, focus: MapFocus): Vec2 | null {
    return (
      (focus.kind === 'vessel'
        ? frame.vessels.find((vessel) => vessel.id === focus.id)?.position
        : frame.bodies.find((body) => body.id === focus.id)?.position) ?? null
    );
  }

  /**
   * 2026-12-17 (the user: "In map view, can right click to have camera follow a ship or a planet"): the view follows a
   * body or vessel from now on, sliding onto it from where it is (no jump) and keeping it in the centre as it moves.
   * The zoom stays as it is. Dragging the view, or a right-click on empty space, stops following it.
   */
  follow(frame: MapFrame, focus: MapFocus): void {
    const at = this.positionOf(frame, focus);
    if (!at || !this.drawn) {
      this.setFocus(focus);
      return;
    }
    this.focus = focus;
    this.pan = { x: this.centre.x - at.x, y: this.centre.y - at.y };
    this.glide = { offsetPx: { x: this.pan.x * this.zoom, y: this.pan.y * this.zoom }, velocityPx: { x: 0, y: 0 } };
    this.followingCraft = true;
  }

  /**
   * 2026-12-17: stops following: the view holds still over the world whose sphere of influence it is in (the smallest
   * that holds the view's centre), so it moves on only with that world, as a camera set down there would.
   */
  stopFollowing(frame: MapFrame): void {
    let holder: MapBody | null = null;
    for (const body of frame.bodies) {
      const d = Math.hypot(body.position.x - this.centre.x, body.position.y - this.centre.y);
      if (d <= body.soiRadiusM && (!holder || body.soiRadiusM < holder.soiRadiusM)) holder = body;
    }
    holder ??= this.starAround(frame, this.centre);
    if (!holder) return;
    this.focus = { kind: 'body', id: holder.id };
    this.pan = { x: this.centre.x - holder.position.x, y: this.centre.y - holder.position.y };
    this.glide = null;
    this.followingCraft = false;
  }

  /** One frame of the slide onto something newly followed (in screen pixels, so a zoom meanwhile keeps it smooth). */
  private easeFollow(dtS: number): void {
    if (!this.glide) return;
    const offsetPx = { x: this.pan.x * this.zoom, y: this.pan.y * this.zoom };
    this.glide = stepFollowGlide({ offsetPx, velocityPx: this.glide.velocityPx }, dtS);
    this.pan = this.glide ? { x: this.glide.offsetPx.x / this.zoom, y: this.glide.offsetPx.y / this.zoom } : { x: 0, y: 0 };
  }

  /** 2026-12-13: the zoom where the map meets the flight view while a vessel is flown (null: none, so no zooming onto it). */
  setCraftZoom(zoom: number | null): void {
    this.craftZoom = zoom;
  }

  /** Whether the zoom follows the flown vessel now: zooming in on it carries on into the flight view. */
  get followsCraft(): boolean {
    return this.craftRule();
  }

  private craftRule(): boolean {
    return this.followingCraft && this.craftZoom !== null && !this.systemScope && this.flown !== null && this.focus?.kind === 'vessel' && this.focus.id === this.flown.id;
  }

  /** How far (px) a vessel's marker was from a screen point in the frame last drawn; Infinity if it is not in it. */
  screenDistanceToVessel(frame: MapFrame, vesselId: string, screenX: number, screenY: number): number {
    const vessel = frame.vessels.find((candidate) => candidate.id === vesselId);
    if (!vessel) return Infinity;
    const at = this.toScreen(vessel.position);
    return Math.hypot(at.x - screenX, at.y - screenY);
  }

  /** The body the map is centered on, or null when it follows a vessel (Milestone UX: the body panel). */
  get focusedBodyId(): string | null {
    return this.focus?.kind === 'body' ? this.focus.id : null;
  }

  /** Whether the map is showing the whole system. */
  get inSystemScope(): boolean {
    return this.systemScope;
  }

  /**
   * Switches between the local scope (the flown vessel, at a zoom where a low orbit fills the screen) and the
   * system scope (the root star in the middle, every planet's orbit in view).
   */
  toggleScope(frame: MapFrame): void {
    this.systemScope = !this.systemScope;
    if (this.systemScope) {
      // Milestone N: the star of the system the flown vessel (or the view) is in, framed round its own planets.
      const flown = frame.vessels.find((vessel) => vessel.active);
      const star = this.starAround(frame, flown?.position ?? this.centre) ?? frame.bodies.find((body) => !body.orbit) ?? frame.bodies[0];
      if (!star) return;
      this.setFocus({ kind: 'body', id: star.id });
      const inSystem = frame.bodies.filter((body) => body.orbit && Math.hypot(body.position.x - star.position.x, body.position.y - star.position.y) < star.soiRadiusM);
      const reachM = Math.max(
        ...inSystem.map((body) => Math.hypot(body.orbitCentre.x - star.position.x, body.orbitCentre.y - star.position.y) + body.orbit!.semiLatusRectumM / Math.max(1e-6, 1 - body.orbit!.eccentricity)),
        1,
      );
      this.frameRadius(reachM * 1.05, frame.screenWidth, frame.screenHeight);
    } else {
      const flown = frame.vessels.find((vessel) => vessel.active);
      const home = frame.bodies.find((body) => body.home) ?? frame.bodies[0];
      if (flown) this.setFocus({ kind: 'vessel', id: flown.id });
      else if (home) this.setFocus({ kind: 'body', id: home.id });
      this.zoom = this.zoomTarget = LOCAL_ZOOM;
    }
  }

  /** A world's clouds: the ring made once in its own frame, placed and scaled to the screen (y down), each slice tinted. */
  private showClouds(body: MapBody, at: Vec2, k: number, sunRad: number, arc: { readonly fromRad: number; readonly toRad: number } | null): void {
    let ring = this.cloudRings.get(body.id);
    if (!ring) {
      ring = new CloudRingView(`${body.id}:${body.radiusM}:${body.atmosphereM}`, body.radiusM, body.atmosphereM);
      this.cloudRings.set(body.id, ring);
      this.cloudLayer.addChild(ring.container);
    }
    const turn = body.cloudTurnRad ?? body.rotationRad ?? 0;
    ring.container.visible = true;
    ring.container.position.set(at.x, at.y);
    // The world's y is up and the screen's down: flip, and turn the other way.
    ring.container.scale.set(k, -k);
    ring.container.rotation = -turn;
    // Dusk and night change smoothly across the clouds (2026-12-13), not slice by slice.
    ring.tint(body.cloudColor!, turn, sunRad);
    ring.cull(arc, turn);
  }

  /**
   * 2026-12-13: when a world is bigger than the screen, the wedge of it the screen can show (as `ground.ts` does in flight):
   * from the world's centre, wide enough that its sides touch a circle round the whole screen. Null: the world's centre is
   * on screen, so it is drawn whole; 'none': none of it, nor its air, can be on screen.
   */
  private planetPiece(body: MapBody): { view: ArcView; piece: { fromRad: number; toRad: number; deepRadiusM: number; box: { x0: number; y0: number; x1: number; y1: number } } } | null | 'none' {
    const cxM = this.centre.x - body.position.x;
    const cyM = this.centre.y - body.position.y;
    const d = Math.hypot(cxM, cyM);
    const screenRadiusPx = Math.hypot(this.size.width, this.size.height) / 2;
    const viewRadiusM = screenRadiusPx / this.zoom;
    if (d <= viewRadiusM * 1.02) return null;
    // Room for mountains and the air, and for a ringed world's rings (drawn whole).
    const outerM = Math.max(body.radiusM * 1.15 + body.atmosphereM, body.rings ? body.radiusM * body.rings.outerRatio : 0);
    if (d - outerM > viewRadiusM * 1.1) return 'none';
    const fill = Math.asin(Math.min(1, (viewRadiusM * 1.02) / d));
    const angle = Math.atan2(cyM, cxM);
    const half = screenRadiusPx * 1.1;
    const box = { x0: this.size.width / 2 - half, y0: this.size.height / 2 - half, x1: this.size.width / 2 + half, y1: this.size.height / 2 + half };
    return {
      view: { centreX: -cxM, centreY: -cyM, focusAngleRad: angle, focusDistanceM: d, viewRadiusM, zoom: this.zoom },
      // Closed at the centre, so each layer is star-shaped from it and filled as a fan (`fanFills`).
      piece: { fromRad: angle - fill, toRad: angle + fill, deepRadiusM: 0, box },
    };
  }

  /** The screen with a margin (as `planetPiece`'s box), for cutting a huge world's fills. */
  private screenBox(): { x0: number; y0: number; x1: number; y1: number } {
    const half = (Math.hypot(this.size.width, this.size.height) / 2) * 1.1;
    return { x0: this.size.width / 2 - half, y0: this.size.height / 2 - half, x1: this.size.width / 2 + half, y1: this.size.height / 2 + half };
  }

  /** A gas giant's piece for the screen (`gasGiantPiece`, whose box is in metres from the view's centre, here in pixels). */
  private giantPiece(view: ArcView, body: MapBody): ReturnType<typeof gasGiantPiece> {
    const piece = gasGiantPiece(view, body.radiusM, body.floorDepthM ?? defaultFloorDepthM(body.id, body.radiusM));
    if (!piece?.box) return piece;
    const { x0, y0, x1, y1 } = piece.box;
    const cx = this.size.width / 2;
    const cy = this.size.height / 2;
    return { ...piece, box: { x0: cx + x0 * this.zoom, y0: cy - y1 * this.zoom, x1: cx + x1 * this.zoom, y1: cy - y0 * this.zoom } };
  }

  /** Whether something centered at a screen point with this radius is so far from the screen that it is not worth drawing. */
  private farOff(at: Vec2, radiusPx: number): boolean {
    const reach = HUGE_SCREENS * Math.max(this.size.width, this.size.height);
    return Math.hypot(at.x - this.size.width / 2, at.y - this.size.height / 2) - radiusPx > reach;
  }

  /**
   * Milestone LF: drawn faded over the flight view as it zooms out toward the hand-over: without stars, and without the
   * world being flown around (the flight view draws that), so only orbits, markers, labels and other worlds show. Null: the map itself.
   */
  private overlayHides: string | null = null;

  setOverlay(hiddenBodyId: string | null): void {
    this.overlayHides = hiddenBodyId;
  }

  /** The map's zoom as drawn now (pixels per metre), for the smooth hand-over from and to the flight view (Milestone LF). */
  get zoomLevel(): number {
    return this.zoom;
  }

  /** Where the wheel has sent the map's zoom (pixels per metre). */
  get zoomTargetLevel(): number {
    return this.zoomTarget;
  }

  /** Sets the zoom at once. With a target, the zoom then glides on to it about the centre (a hand-over mid-glide). */
  setZoom(zoom: number, target = zoom): void {
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    this.zoomTarget = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, target));
    this.zoomAnchor = null;
  }

  /**
   * 2026-12-12: one frame of the zoom's glide toward where the wheel sent it, keeping the spot under the mouse in place
   * as it goes, and sliding the view onto its focus while gliding onto a vessel.
   */
  easeZoom(dtS: number): void {
    const before = this.zoom;
    this.zoom = easeZoomStep(this.zoom, this.zoomTarget, dtS);
    // 2026-12-13: one rule at every zoom, so the view never jumps between the mouse and the vessel (`panAfterZoom`).
    if (this.zoom !== before) this.pan = panAfterZoom(this.pan, before, this.zoom, this.zoomAnchor, this.craftRule() ? this.craftZoom : null);
    this.easeFollow(dtS);
  }

  /** Whether the map follows this vessel and is centred on it: zooming in there hands back to the flight view. */
  followsVessel(id: string): boolean {
    return this.craftRule() && this.focus?.kind === 'vessel' && this.focus.id === id && Math.hypot(this.pan.x, this.pan.y) * this.zoom < 1;
  }

  /**
   * Zooms by a wheel step. With a screen point (2026-12-12), toward that point: the spot under the mouse stays under it.
   * Near the screen's centre it zooms about the centre, so zooming in on a followed vessel still hands back to the flight view.
   */
  zoomBy(wheelDeltaY: number, screenX?: number, screenY?: number): void {
    // 2026-12-12: the step sets where the zoom glides to; `easeZoom` moves it there over the next frames.
    this.zoomTarget = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoomTarget * Math.exp(-wheelDeltaY * 0.0015)));
    this.zoomAnchor = screenX === undefined || screenY === undefined ? null : { x: screenX - this.size.width / 2, y: screenY - this.size.height / 2 };
    // 2026-12-13: zooming in near the flown vessel follows it (made the focus where it stands, so nothing moves yet);
    // zooming in elsewhere stops following it. Zooming out changes nothing.
    if (wheelDeltaY < 0 && this.flown && !this.systemScope && this.craftZoom !== null) {
      const at = this.toScreen(this.flown.position);
      const pointer = screenX === undefined || screenY === undefined ? { x: this.size.width / 2, y: this.size.height / 2 } : { x: screenX, y: screenY };
      const near = Math.max(CRAFT_NEAR_PX, 0.2 * Math.min(this.size.width, this.size.height));
      if (Math.hypot(at.x - pointer.x, at.y - pointer.y) <= near) {
        if (this.focus?.kind !== 'vessel' || this.focus.id !== this.flown.id) {
          this.focus = { kind: 'vessel', id: this.flown.id };
          this.pan = { x: this.centre.x - this.flown.position.x, y: this.centre.y - this.flown.position.y };
          this.glide = null;
        }
        this.followingCraft = true;
      } else if (!this.craftRule() || mouseShare(this.zoom, this.craftZoom) >= 1) {
        // Already following and within the stretch where the zoom eases onto it, it carries on doing so.
        this.followingCraft = false;
      }
    }
  }

  /** Chooses a zoom at which a circle of this radius fills most of the screen. */
  frameRadius(radiusM: number, screenWidth: number, screenHeight: number): void {
    const fit = (0.42 * Math.min(screenWidth, screenHeight)) / radiusM;
    this.setZoom(fit);
  }

  panBy(dxPx: number, dyPx: number): void {
    this.followingCraft = false;
    this.glide = null;
    this.pan = { x: this.pan.x - dxPx / this.zoom, y: this.pan.y + dyPx / this.zoom };
  }

  /** The body or vessel under a screen point, for click-to-focus. Vessels win over bodies. */
  pick(frame: MapFrame, screenX: number, screenY: number): MapFocus | null {
    for (const vessel of frame.vessels) {
      const at = this.toScreen(vessel.position);
      if (Math.hypot(at.x - screenX, at.y - screenY) <= 14) return { kind: 'vessel', id: vessel.id };
    }
    for (const body of frame.bodies) {
      // Milestone N: past the star systems only the stars can be clicked (their planets sit on them).
      if (this.scale !== 'system' && !body.isStar) continue;
      const at = this.toScreen(body.position);
      if (Math.hypot(at.x - screenX, at.y - screenY) <= Math.max(12, body.radiusM * this.zoom)) {
        return { kind: 'body', id: body.id };
      }
    }
    return null;
  }

  /** 3D look plan, L4 (2026-12-21): with the 3D look on, the 3D view draws the worlds and the stars under this view. */
  private look3d = false;
  /** The frame last drawn, for the 3D view. */
  lastFrame: MapFrame | null = null;

  setLook3d(on: boolean): void {
    this.look3d = on;
    this.skyLens.container.renderable = !on;
  }

  /** What the 3D view needs to draw the same picture: the map's centre (relative to the root body), its scale and size. */
  get view3d(): { readonly centre: Vec2; readonly zoom: number; readonly width: number; readonly height: number; readonly hiddenBodyId: string | null } {
    return { centre: this.centre, zoom: this.zoom, width: this.size.width, height: this.size.height, hiddenBodyId: this.overlayHides };
  }

  update(frame: MapFrame): void {
    this.lastFrame = frame;
    this.size = { width: frame.screenWidth, height: frame.screenHeight };
    // 2026-12-17: what the view followed is gone (crashed, recovered, switched away): it slides from where it was onto the
    // flown vessel, or the home world, instead of jumping there.
    if (this.focus && this.drawn && this.overlayHides === null && !this.positionOf(frame, this.focus)) {
      const flownNow = frame.vessels.find((vessel) => vessel.active);
      const home = frame.bodies.find((body) => body.home) ?? frame.bodies[0];
      const next: MapFocus | null = flownNow ? { kind: 'vessel', id: flownNow.id } : home ? { kind: 'body', id: home.id } : null;
      if (next) this.follow(frame, next);
    }
    const focusPosition =
      (this.focus ? this.positionOf(frame, this.focus) : null) ??
      frame.vessels.find((vessel) => vessel.active)?.position ??
      (frame.bodies.find((body) => body.home) ?? frame.bodies[0])?.position ?? { x: 0, y: 0 };
    this.centre = { x: focusPosition.x + this.pan.x, y: focusPosition.y + this.pan.y };
    this.drawn = true;
    const active = frame.vessels.find((vessel) => vessel.active);
    this.flown = active ? { id: active.id, position: active.position } : null;

    this.lines.clear();
    this.icons.clear();
    this.usedLabels = 0;
    this.placedLabels = [];
    this.eventIcons = [];
    this.stars.container.visible = this.overlayHides === null;
    this.stars.update(frame.screenWidth, frame.screenHeight, 0);
    this.frameLens = null;

    // Milestone N: past the star systems the planets, their orbits and the path's markers sit on their star: only the
    // stars, the straight paths and the flown vessel are drawn there.
    this.scale = mapScaleAt(this.zoom);
    const inSystems = this.scale === 'system';
    const viewStar = this.starAround(frame, this.centre);
    const mapStars: MapStar[] = frame.bodies.filter((body) => body.isStar).map((body) => ({
      id: body.id,
      name: body.name,
      position: body.position,
      temperatureK: body.temperatureK ?? 5_800,
      soiRadiusM: body.soiRadiusM,
      ...(body.target ? { target: true } : {}),
    }));
    const fromStar = viewStar ? (mapStars.find((star) => star.id === viewStar.id) ?? null) : null;
    this.stellar.update({
      scale: this.scale,
      zoom: this.zoom,
      size: this.size,
      toScreen: (point) => this.toScreen(point),
      stars: mapStars,
      fromStar,
      seenStar: frame.seenStar ?? null,
      here: this.flown?.position ?? focusPosition,
      label: (text, x, y, anchorX, key) => this.label(text, x, y, anchorX, false, key),
    });
    const inStarSphere = viewStar !== null && Math.hypot(viewStar.position.x - this.centre.x, viewStar.position.y - this.centre.y) <= viewStar.soiRadiusM;
    this.scaleText.text = scaleLabel(this.scale, inStarSphere ? viewStar.name : null);
    this.scaleText.visible = this.overlayHides === null;
    this.scaleText.anchor.set(0.5, 0);
    this.scaleText.position.set(this.size.width / 2, 14);
    this.showFollowing(frame);

    const screenPx = Math.max(this.size.width, this.size.height);
    for (const body of inSystems ? frame.bodies : []) {
      if (body.orbit) {
        // An orbit many screens wide is a straight line to the eye (Cradle's round Halcyon, seen from low Cradle orbit): skip it.
        const orbitPx = (body.orbit.semiLatusRectumM / Math.max(1e-6, 1 - body.orbit.eccentricity)) * this.zoom;
        // Nor one whose center is far off screen and is not big enough to reach it (Flint's orbit round Rust, seen from Cradle).
        if (orbitPx < HUGE_SCREENS * screenPx && !this.farOff(this.toScreen(body.orbitCentre), orbitPx)) this.drawConic(body.orbit, body.orbitCentre, Infinity, BODY_ORBIT_COLOR, 1);
      }
      if (Number.isFinite(body.soiRadiusM)) {
        // The sphere of influence ring only while it is a few pixels to a few screens across.
        const ringPx = body.soiRadiusM * this.zoom;
        const at = this.toScreen(body.position);
        if (this.filters.soi && ringPx > 5 && ringPx < 4 * screenPx && !this.farOff(at, ringPx)) {
          // Dotted (2026-12-12), so it reads as a boundary and not as another orbit.
          const dots = dottedRingSegments(at.x, at.y, ringPx, this.size);
          for (const dot of dots) this.lines.moveTo(dot.x0, dot.y0).lineTo(dot.x1, dot.y1);
          if (dots.length > 0) this.lines.stroke({ width: 1.5, color: BODY_ORBIT_COLOR, alpha: 0.75, cap: 'round' });
        }
      }
    }
    if (frame.targetOrbit) this.drawConic(frame.targetOrbit.shape, frame.targetOrbit.centre, frame.targetOrbit.maxRadiusM, TARGET_COLOR, 1);
    this.pickable = [];
    const flown = frame.vessels.find((vessel) => vessel.active);
    for (const [index, orbit] of frame.orbits.entries()) {
      const fadeFrom = orbit.style === 'current' && flown ? this.toScreen(flown.position) : null;
      // 2026-12-01: later patches (past a change of sphere) can be clicked too, to warp there.
      // 2026-12-16: the planned path too, to add the next node of the chain on it.
      const pick = orbit.style === 'current' || orbit.style === 'later' || orbit.style === 'planned' ? index : null;
      this.drawConic(orbit.shape, orbit.centre, orbit.maxRadiusM, STYLE_COLORS[orbit.style], 2, orbit.range, pick, orbit.style === 'planned', fadeFrom);
    }
    const margin = 100;
    this.stellar.drawPaths(frame.straightPaths ?? [], { toScreen: (point) => this.toScreen(point), size: this.size }, (a, b) =>
      clipToBox(a, b, -margin, -margin, this.size.width + margin, this.size.height + margin),
    );

    // 2026-12-20: the Maw bends the stars behind it (`lensing.ts`), also while its centre is off screen.
    for (const body of inSystems ? frame.bodies : []) {
      if (body.compact?.kind !== 'blackHole' || this.overlayHides !== null) continue;
      const at = this.toScreen(body.position);
      const rsPx = body.compact.schwarzschildM * this.zoom;
      const halfDiagonalM = Math.hypot(this.size.width, this.size.height) / 2 / this.zoom;
      this.frameLens = screenLens(at.x, at.y, rsPx, einsteinRadiusM(body.compact.schwarzschildM, halfDiagonalM) * this.zoom);
    }
    const lensOn = this.skyLens.update(this.frameLens, this.size.width, this.size.height);

    this.planets.clear();
    this.tinyWorlds.begin();
    for (const ring of this.cloudRings.values()) ring.container.visible = false;
    for (const body of inSystems ? frame.bodies : []) {
      const at = this.toScreen(body.position);
      const radiusPx = Math.max(3, body.radiusM * this.zoom);
      const outerPx = body.rings ? radiusPx * body.rings.outerRatio : radiusPx;
      if (this.farOff(at, outerPx)) continue;
      if (body.id === this.overlayHides) {
        if (body.target) this.targetRing(at.x, at.y, radiusPx + 8);
        this.label(body.name, at.x, at.y + outerPx + 6, 0.5, false, `body:${body.id}`);
        continue;
      }
      const k = radiusPx / body.radiusM;
      // 2026-12-13: a world bigger than the screen is drawn only as the wedge the screen can show (as the flight view does),
      // not whole: tessellating whole worlds every frame was what made the map slow when zoomed in.
      // (The star is drawn whole as before: it has no layers to cut.)
      const near = body.gasGiant || body.surface || body.orbit ? this.planetPiece(body) : null;
      if (near === 'none') {
        if (body.target) this.targetRing(at.x, at.y, radiusPx + 8);
        this.label(body.name, at.x, at.y + outerPx + 6, 0.5, false, `body:${body.id}`);
        continue;
      }
      const piece = near?.piece ?? null;
      const isWorld = body.gasGiant || (!body.isStar && (body.surface || body.orbit));
      if (this.look3d && isWorld && !body.compact) {
        // L4: the 3D view draws this world as a lit sphere; only its marks and name stay here.
        if (body.target) this.targetRing(at.x, at.y, radiusPx + 8);
        this.label(body.name, at.x, at.y + outerPx + 6, 0.5, false, `body:${body.id}`);
        continue;
      }
      // The face's slight extra turn, shared with the flight view (called every frame: it keeps the turn going).
      const spinRad = faceSpinRad(body.id, body.rotationRad ?? 0, radiusPx);
      // Milestone N: the night side faces away from the world's own star (Halcyon at the origin, or Cinder).
      const sun = body.starPosition ?? { x: 0, y: 0 };
      const lit = body.starPosition !== null && (body.position.x !== sun.x || body.position.y !== sun.y);
      const sunRad = Math.atan2(sun.y - body.position.y, sun.x - body.position.x);
      if (isWorld && near === null && radiusPx < TINY_WORLD_PX) {
        // 2026-12-20 speed pass: a world a few pixels across is drawn once and moved (`tinyWorlds.ts`).
        const key = { radiusPx, outerPx, rotationRad: body.rotationRad ?? 0, faceSpinRad: spinRad, sunRad: lit ? sunRad : null };
        this.tinyWorlds.show(body.id, at.x, at.y, key, (g) => {
          this.drawWorld(fanFills(g, 0, 0), body, { x: 0, y: 0 }, radiusPx, k, null, spinRad, lit, sunRad);
        });
        if (body.target) this.targetRing(at.x, at.y, radiusPx + 8);
        this.label(body.name, at.x, at.y + outerPx + 6, 0.5, false, `body:${body.id}`);
        continue;
      }
      // 2026-12-13: the world's star-shaped layers filled as fans from its centre (`fanFills`): the same pixels, far less work.
      const fans = fanFills(this.planets, at.x, at.y);
      // 2026-12-13 speed pass: a world drawn whole while far bigger than the screen (zoomed in on its centre) has its plain
      // fills cut to the screen first (`boxClipFills`): the same pixels from far smaller shapes.
      const screenDiagPx = Math.hypot(this.size.width, this.size.height);
      const pg = near === null && radiusPx > screenDiagPx ? boxClipFills(fans, this.screenBox()) : fans;
      if (isWorld) {
        this.drawWorld(pg, body, at, radiusPx, k, near, spinRad, lit, sunRad);
      } else if (body.compact?.kind === 'blackHole') {
        // Milestone T: the Maw. A glowing disk of hot gas from 3 to 12 Schwarzschild radii, a thin bright ring and a black centre.
        this.drawBlackHole(pg, at, k, body.compact.schwarzschildM, lensOn ? null : this.frameLens);
      } else {
        if (body.compact?.kind === 'neutronStar' && body.compact.beamAxisRad !== null) this.drawPulsarBeams(pg, at, k, radiusPx, body.compact);
        const shape = this.worldShape(body, at, radiusPx, k, piece, spinRad);
        // The star: a bright polygon with a soft corona that fades out smoothly (the two old rings, blended into one gradient).
        drawAtmosphereBands(pg, shape, [
          { altitudeM: body.radiusM * 0.6, color: 0xffe9b0, alpha: 0.08 },
          { altitudeM: body.radiusM * 0.3, color: 0xffe9b0, alpha: 0.14 },
        ]);
        const disc: number[] = [];
        pushRing(disc, shape, body.radiusM);
        // Milestone N: in the star's own colour (Halcyon keeps its old warm white).
        pg.poly(disc).fill(body.temperatureK !== undefined && body.id !== 'halcyon' ? starDotColor(blackbodyHue(body.temperatureK)) : 0xfff4d6);
      }
      if (body.target) this.targetRing(at.x, at.y, radiusPx + 8);
      this.label(body.name, at.x, at.y + outerPx + 6, 0.5, false, `body:${body.id}`);
    }
    this.tinyWorlds.end();

    if (frame.thrustPath && frame.thrustPath.length > 1) {
      const bodyAt = new Map(frame.bodies.map((body) => [body.id, body.position]));
      const project = (bodyId: string, x: number, y: number): { x: number; y: number } => {
        const centre = bodyAt.get(bodyId) ?? { x: 0, y: 0 };
        return this.toScreen({ x: centre.x + x, y: centre.y + y });
      };
      const view = { width: frame.screenWidth, height: frame.screenHeight };
      this.thrustPathLayer.update(frame.thrustPath, project, view);
      this.thrustLitLayer.update(frame.thrustPath, project, view);
    } else {
      this.thrustPathLayer.clear();
      this.thrustLitLayer.clear();
    }
    if (frame.thrustPathAfter && frame.thrustPathAfter.length > 1) {
      const bodyAt = new Map(frame.bodies.map((body) => [body.id, body.position]));
      this.thrustAfterLayer.update(
        frame.thrustPathAfter,
        (bodyId, x, y) => {
          const centre = bodyAt.get(bodyId) ?? { x: 0, y: 0 };
          return this.toScreen({ x: centre.x + x, y: centre.y + y });
        },
        { width: frame.screenWidth, height: frame.screenHeight },
      );
    } else {
      this.thrustAfterLayer.clear();
    }

    frame.straightPaths?.forEach((path, index) => {
      if (path.endLabel) this.marker({ x: 0, y: 0 }, { kind: 'soi', local: path.to, label: path.endLabel }, `line:${index}`);
    });
    if (inSystems) frame.orbits.forEach((orbit, index) => {
      if (orbit.periapsis) this.apsis(orbit, 0, orbit.periapsis.label, false, `pe:${index}`);
      if (orbit.apoapsis) this.apsis(orbit, Math.PI, orbit.apoapsis.label, true, `ap:${index}`);
      orbit.markers.forEach((marker, m) => this.marker(orbit.centre, marker, `${marker.kind}:${index}:${m}`));
    });

    // The comm overlay: a thin teal line along each link in use, under the vessels.
    for (const link of this.filters.comms ? (frame.commLinks ?? []) : []) {
      const a = this.toScreen(link.a);
      const b = this.toScreen(link.b);
      const clipped = clipToBox(a, b, -100, -100, this.size.width + 100, this.size.height + 100);
      if (clipped) this.lines.moveTo(clipped[0].x, clipped[0].y).lineTo(clipped[1].x, clipped[1].y).stroke({ width: 1.5, color: COMM_COLOR, alpha: 0.85 });
    }

    for (const vessel of frame.vessels) {
      if (vessel.debris ? !this.filters.debris : !vessel.active && !this.filters.vessels) continue;
      // Milestone N: past the star systems only the flown vessel and the target.
      if (!inSystems && !vessel.active && !vessel.target) continue;
      const at = this.toScreen(vessel.position);
      if (vessel.target) this.targetRing(at.x, at.y, 15);
      if (vessel.debris) {
        // Debris: a small grey diamond.
        this.icons.poly([at.x, at.y - 4, at.x + 4, at.y, at.x, at.y + 4, at.x - 4, at.y]).fill(0x8a94a6);
        continue;
      }
      // A vessel: a chevron pointing along its nose (the screen's y runs down).
      const c = Math.cos(vessel.angleRad);
      const s = -Math.sin(vessel.angleRad);
      const point = (along: number, across: number): [number, number] => [
        at.x + c * along - s * across,
        at.y + s * along + c * across,
      ];
      this.icons
        .poly([...point(10, 0), ...point(-7, 6), ...point(-3, 0), ...point(-7, -6)])
        .fill(vessel.active ? 0xf4f6fa : 0xaab2bf)
        .stroke({ width: 1.5, color: 0x0b0f17 });
      this.label(vessel.name, at.x + 12, at.y - 16, 0, false, `vessel:${vessel.id}`);
    }

    for (const other of frame.otherNodes ?? []) {
      // A node of the chain that is not selected: a small hollow square in the node's color.
      const at = this.toScreen(other.position);
      this.icons.rect(at.x - 4.5, at.y - 4.5, 9, 9).stroke({ width: 2, color: NODE_COLOR });
      this.label(other.label, at.x + 10, at.y + 6, 0);
    }
    for (const flag of this.filters.flags ? (frame.flags ?? []) : []) {
      // A planted flag (Milestone UX): a small pennant on a pole.
      const at = this.toScreen(flag.position);
      this.icons.moveTo(at.x, at.y).lineTo(at.x, at.y - 10).stroke({ width: 1.5, color: 0xd7dde8 });
      this.icons.poly([at.x, at.y - 10, at.x + 7, at.y - 7.5, at.x, at.y - 5]).fill(0xd9743a);
      this.label(flag.label, at.x + 9, at.y - 8, 0);
    }
    if (inSystems) this.drawGhosts(frame);
    if (frame.approach && inSystems) this.drawApproach(frame.approach);
    if (frame.node && inSystems) this.drawNode(frame.node, this.hoveredOnPlan ? null : this.hovered, this.nodeSelected, false);
    if (frame.planNode && inSystems) this.drawNode(frame.planNode, this.hoveredOnPlan ? this.hovered : null, true, true);
    for (let i = this.usedLabels; i < this.labels.length; i += 1) this.labels[i]!.visible = false;
  }

  /**
   * The point of a clickable stretch of the path nearest a screen position, if one is close enough to click: its true anomaly and
   * the index of its orbit in the frame. `onlyFlown` limits it to the patch being flown (orbit 0), as dragging a node does.
   */
  pickOrbit(screenX: number, screenY: number, onlyFlown = false): { nu: number; orbit: number } | null {
    let best: { nu: number; orbit: number; distance: number } | null = null;
    for (let i = 1; i < this.pickable.length; i += 1) {
      const a = this.pickable[i - 1]!;
      const b = this.pickable[i]!;
      // Two orbits' points are not joined.
      if (b.first || a.orbit !== b.orbit || (onlyFlown && a.orbit !== 0)) continue;
      const lengthSq = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((screenX - a.x) * (b.x - a.x) + (screenY - a.y) * (b.y - a.y)) / lengthSq));
      const distance = Math.hypot(a.x + t * (b.x - a.x) - screenX, a.y + t * (b.y - a.y) - screenY);
      if (!best || distance < best.distance) best = { nu: a.nu + t * (b.nu - a.nu), orbit: a.orbit, distance };
    }
    return best && best.distance <= 12 ? { nu: best.nu, orbit: best.orbit } : null;
  }

  /** Which part of the maneuver node is under a screen position. */
  pickNode(node: MapNode, screenX: number, screenY: number, onPlan = false): NodePart | null {
    const centre = this.toScreen(node.position);
    for (const [part, at] of Object.entries(this.handlePositions(node, centre, onPlan)) as [NodePart, Vec2][]) {
      if (Math.hypot(at.x - screenX, at.y - screenY) <= HANDLE_HIT_PX) return part;
    }
    return Math.hypot(centre.x - screenX, centre.y - screenY) <= HANDLE_HIT_PX ? 'node' : null;
  }

  /** The node part under the pointer, drawn highlighted and named; null for none. `onPlan`: the part is the flight plan's burn's. */
  setHovered(part: NodePart | null, onPlan = false): void {
    this.hovered = part;
    this.hoveredOnPlan = onPlan;
  }

  private hoveredOnPlan = false;

  /** The plan burn (its step) drawn within a click of a screen position, or null. */
  pickPlanBurn(frame: MapFrame, screenX: number, screenY: number): number | null {
    for (const burn of frame.planBurns ?? []) {
      const at = this.toScreen(burn.position);
      if (Math.hypot(at.x - screenX, at.y - screenY) <= 10) return burn.step;
    }
    return null;
  }

  /**
   * The world time where a burn program's drawn path passes nearest a screen position, if it is close enough to click (2026-12-17:
   * a click on a flight plan's path adds a burn there). Only points that know their time count.
   */
  pickProgramPath(frame: MapFrame, screenX: number, screenY: number): number | null {
    const bodyAt = new Map(frame.bodies.map((body) => [body.id, body.position]));
    let best: { timeS: number; distance: number } | null = null;
    for (const points of [frame.thrustPath ?? [], frame.thrustPathAfter ?? []]) {
      let previous: { x: number; y: number; timeS: number; bodyId: string } | null = null;
      for (const point of points) {
        if (point.timeS === undefined) {
          previous = null;
          continue;
        }
        const centre = bodyAt.get(point.bodyId) ?? { x: 0, y: 0 };
        const at = this.toScreen({ x: centre.x + point.x, y: centre.y + point.y });
        const here = { x: at.x, y: at.y, timeS: point.timeS, bodyId: point.bodyId };
        if (previous && previous.bodyId === here.bodyId) {
          const lengthSq = (here.x - previous.x) ** 2 + (here.y - previous.y) ** 2;
          const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((screenX - previous.x) * (here.x - previous.x) + (screenY - previous.y) * (here.y - previous.y)) / lengthSq));
          const distance = Math.hypot(previous.x + t * (here.x - previous.x) - screenX, previous.y + t * (here.y - previous.y) - screenY);
          if (!best || distance < best.distance) best = { timeS: previous.timeS + t * (here.timeS - previous.timeS), distance };
        }
        previous = here;
      }
    }
    return best && best.distance <= 12 ? best.timeS : null;
  }

  /** Whether the node is selected (its panel open), drawn with a heavier ring. */
  setNodeSelected(selected: boolean): void {
    this.nodeSelected = selected;
  }

  /** The screen direction (unit vector, y down) a handle pulls in, for measuring a drag along it. */
  handleDirection(node: MapNode, part: NodePart): Vec2 {
    const sign = part === 'retrograde' || part === 'radialIn' ? -1 : 1;
    const axis = part === 'prograde' || part === 'retrograde' ? node.prograde : node.radial;
    return { x: sign * axis.x, y: -sign * axis.y };
  }

  /** The handle being pulled and how far along its direction (px), drawn where the pointer holds it (2026-12-16). */
  private pull: { part: NodePart; px: number; onPlan: boolean } | null = null;

  /** Draws a held handle moved out (or in) along its direction by `px`, so it visibly follows the drag; null when let go. */
  setHandlePull(part: NodePart | null, px = 0, onPlan = false): void {
    this.pull = part ? { part, px: Math.max(12 - HANDLE_DISTANCE_PX, Math.min(HANDLE_PULL_MAX_PX, px)), onPlan } : null;
  }

  private handlePositions(node: MapNode, centre: Vec2, onPlan = false): Record<Exclude<NodePart, 'node'>, Vec2> {
    const at = (part: Exclude<NodePart, 'node'>): Vec2 => {
      const direction = this.handleDirection(node, part);
      const distance = HANDLE_DISTANCE_PX + (this.pull?.part === part && this.pull.onPlan === onPlan ? this.pull.px : 0);
      return { x: centre.x + direction.x * distance, y: centre.y + direction.y * distance };
    };
    return { prograde: at('prograde'), retrograde: at('retrograde'), radialOut: at('radialOut'), radialIn: at('radialIn') };
  }

  /** The node: a ring on the orbit, with a handle each for prograde, retrograde, radial out and radial in. */
  private drawNode(node: MapNode, hovered: NodePart | null, selected: boolean, onPlan: boolean): void {
    const centre = this.toScreen(node.position);
    const handles = this.handlePositions(node, centre, onPlan);
    // A flight plan's burn has the path's orange ring, so it reads apart from a maneuver node.
    const ringColor = onPlan ? PLAN_NODE_COLOR : NODE_COLOR;
    const g = this.icons;
    for (const at of Object.values(handles)) g.moveTo(centre.x, centre.y).lineTo(at.x, at.y);
    g.stroke({ width: 1, color: NODE_COLOR, alpha: 0.6 });
    // The hovered part gets a soft ring behind it; a selected node a second ring.
    const hoveredAt = hovered === null ? null : hovered === 'node' ? centre : handles[hovered];
    if (hoveredAt) g.circle(hoveredAt.x, hoveredAt.y, 13).fill({ color: 0xffffff, alpha: 0.14 }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.7 });
    if (selected) g.circle(centre.x, centre.y, 11).stroke({ width: 1.5, color: ringColor });
    g.circle(centre.x, centre.y, 7).fill(0x0b0f17).stroke({ width: 2.5, color: ringColor });

    // Prograde: a ring with a dot. Retrograde: a ring with a cross. Radial: squares, filled for outward.
    const p = handles.prograde;
    g.circle(p.x, p.y, 7).fill(0x0b0f17).stroke({ width: 2, color: this.colors.prograde });
    g.circle(p.x, p.y, 2).fill(this.colors.prograde);
    const r = handles.retrograde;
    g.circle(r.x, r.y, 7).fill(0x0b0f17).stroke({ width: 2, color: this.colors.retrograde });
    g.moveTo(r.x - 4, r.y - 4).lineTo(r.x + 4, r.y + 4).moveTo(r.x + 4, r.y - 4).lineTo(r.x - 4, r.y + 4);
    g.stroke({ width: 2, color: this.colors.retrograde });
    const out = handles.radialOut;
    g.rect(out.x - 6, out.y - 6, 12, 12).fill(0x7fd0e8).stroke({ width: 1.5, color: 0x0b0f17 });
    const inward = handles.radialIn;
    g.rect(inward.x - 6, inward.y - 6, 12, 12).fill(0x0b0f17).stroke({ width: 2, color: 0x7fd0e8 });
    this.label(node.label, centre.x + 12, centre.y + 10, 0);
    if (hovered && hovered !== 'node' && hoveredAt) this.label(HANDLE_NAMES[hovered], hoveredAt.x + 14, hoveredAt.y - 18, 0);
  }

  /** 2026-12-17: one quiet line under the scale's name: what the view follows, or what it moves with once dragged off. */
  private showFollowing(frame: MapFrame): void {
    const name = this.focus
      ? this.focus.kind === 'vessel'
        ? frame.vessels.find((vessel) => vessel.id === this.focus?.id)?.name
        : frame.bodies.find((body) => body.id === this.focus?.id)?.name
      : frame.vessels.find((vessel) => vessel.active)?.name;
    const onIt = this.glide !== null || Math.hypot(this.pan.x, this.pan.y) * this.zoom < 2;
    this.followText.text = name ? (onIt ? `Following ${name}` : `Moving with ${name}`) : '';
    this.followText.visible = this.overlayHides === null && name !== undefined;
    this.followText.anchor.set(0.5, 0);
    this.followText.position.set(this.size.width / 2, 32);
  }

  private toScreen(point: Vec2): Vec2 {
    return {
      x: this.size.width / 2 + (point.x - this.centre.x) * this.zoom,
      y: this.size.height / 2 - (point.y - this.centre.y) * this.zoom,
    };
  }

  private drawConic(
    shape: ConicShape,
    centre: Vec2,
    maxRadiusM: number,
    color: number,
    width: number,
    range: { readonly fromNu: number; readonly toNu: number } | null = null,
    /** Index of the orbit in the frame when its points can be clicked; null when they cannot. */
    pickable: number | null = null,
    dashed = false,
    /** Milestone LF: the flown vessel's screen point: a closed orbit fades out behind it, KSP-style. */
    fadeFrom: Vec2 | null = null,
  ): void {
    // The stretch to draw: the range given, or the whole conic (an open one between its asymptotes and inside the sphere).
    let fromNu: number;
    let toNu: number;
    const open = shape.eccentricity >= 1;
    let limit = open ? asymptoteTrueAnomaly(shape.eccentricity) - 1e-3 : Math.PI;
    if (Number.isFinite(maxRadiusM)) {
      // Stop where the conic leaves the sphere of influence.
      const cos = (shape.semiLatusRectumM / maxRadiusM - 1) / shape.eccentricity;
      if (shape.eccentricity > 0 && cos > -1 && cos < 1) limit = Math.min(limit, Math.acos(cos));
    }
    if (range) {
      fromNu = range.fromNu;
      toNu = range.toNu;
      // An open conic exists only between its asymptotes: past them the formula draws the other branch (2026-12-01).
      if (open) {
        fromNu = Math.max(-limit, Math.min(limit, fromNu));
        toNu = Math.max(fromNu, Math.min(limit, toNu));
      }
    } else {
      fromNu = -limit;
      toNu = limit;
    }
    // 2026-12-01: sampled finely wherever it is on screen, so a small or zoomed-in path stays smooth.
    const at = (nu: number): Vec2 => {
      const local = positionAtTrueAnomaly(shape, nu);
      return this.toScreen({ x: centre.x + local.x, y: centre.y + local.y });
    };
    const points = sampleConic(at, fromNu, toNu, this.size, { baseSteps: baseStepsFor(shape, range, this.zoom) });
    if (pickable !== null) points.forEach((point, at) => this.pickable.push({ x: point.x, y: point.y, nu: point.nu, orbit: pickable, first: at === 0 }));

    if (fadeFrom && !range && shape.eccentricity < 1) {
      // Bright ahead of the vessel, fading to a quarter over the half-orbit behind it. Orbits run counter-clockwise (increasing nu).
      let hereNu = 0;
      let best = Infinity;
      for (const point of points) {
        const d = Math.hypot(point.x - fadeFrom.x, point.y - fadeFrom.y);
        if (d < best) {
          best = d;
          hereNu = point.nu;
        }
      }
      const level = (nu: number): number => {
        const behind = (((hereNu - nu) % TWO_PI_MAP) + TWO_PI_MAP) % TWO_PI_MAP;
        const alpha = behind > Math.PI ? 1 : 0.25 + 0.75 * (1 - behind / Math.PI);
        return Math.round(alpha * 16) / 16;
      };
      // Runs of the same (rounded) brightness are stroked together, so a finely sampled orbit stays cheap to draw.
      let runAlpha = -1;
      for (let i = 1; i < points.length; i += 1) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const alpha = level((a.nu + b.nu) / 2);
        if (alpha !== runAlpha) {
          if (runAlpha >= 0) this.lines.stroke({ width, color, alpha: runAlpha });
          runAlpha = alpha;
          this.lines.moveTo(a.x, a.y);
        }
        if (b.gap) this.lines.moveTo(b.x, b.y);
        else this.lines.lineTo(b.x, b.y);
      }
      if (runAlpha >= 0) this.lines.stroke({ width, color, alpha: runAlpha });
      return;
    }

    // A dashed line (Milestone LF: the planned orbit): dashes measured along the screen, so they stay even at any zoom.
    if (dashed) {
      // 2026-12-16: exact dashes carried across samples (they used to follow the sample spacing, so they came out uneven).
      for (const s of dashPolyline(points, DASH_PX, DASH_GAP_PX)) this.lines.moveTo(s.x0, s.y0).lineTo(s.x1, s.y1);
      this.lines.stroke({ width, color, cap: 'butt' });
      return;
    }
    this.lines.moveTo(points[0]!.x, points[0]!.y);
    for (let i = 1; i < points.length; i += 1) {
      const b = points[i]!;
      if (b.gap) {
        this.lines.moveTo(b.x, b.y);
        continue;
      }
      this.lines.lineTo(b.x, b.y);
    }
    this.lines.stroke({ width, color });
  }



  /** The half of a world away from the star in shadow, with a soft edge (two overlapping half-discs), inside its circle. */

  /** The target's mark: a ring broken into four arcs with ticks pointing inward, unlike any other marker. */
  /** Where and how finely a world is drawn (`planetShape`). */
  private worldShape(body: MapBody, at: { x: number; y: number }, radiusPx: number, k: number, piece: unknown, spinRad: number): PlanetFrame {
    return {
      cx: at.x,
      cy: at.y,
      k,
      flip: true,
      rotationRad: body.rotationRad ?? 0,
      // The face's slight extra turn, shared with the flight view.
      faceSpinRad: spinRad,
      radiusM: body.radiusM,
      // As fine as the flight view's facets when only a piece is drawn, so zooming in stays as detailed and hands over cleanly.
      n: piece ? facetCount(body.radiusM, k) : radiusPx < 8 ? 32 : facetCount(body.radiusM, k, 4096),
      heightAt: body.heightAt,
    };
  }

  /** A rocky world or a gas giant, with its air, night side, clouds and rings, centred at `at` (screen px, or (0, 0) for `tinyWorlds`). */
  private drawWorld(
    pg: Graphics,
    body: MapBody,
    at: { x: number; y: number },
    radiusPx: number,
    k: number,
    near: Exclude<ReturnType<MapView['planetPiece']>, 'none'>,
    spinRad: number,
    lit: boolean,
    sunRad: number,
  ): void {
    const piece = near?.piece ?? null;
    const shape = this.worldShape(body, at, radiusPx, k, piece, spinRad);
    if (body.atmosphereM > 0) {
      const rings = atmosphereRings(body.atmosphereM, body.scaleHeightM, body.skyColor, body.skyHighColor);
      if (piece) drawAtmospherePiece(pg, shape, rings, piece);
      else drawAtmosphereBands(pg, shape, rings);
    }
    if (body.gasGiant) {
      // The same giant as the flight view draws, at every zoom (bands, storm, cloud layers), with the map's own rings.
      const giantPiece = near ? this.giantPiece(near.view, body) : null;
      const giantShown = !near || giantPiece !== null;
      if (giantShown) drawGasGiant(pg, pg, shape, {
        groundColor: body.color,
        soilColor: body.soilColor ?? body.color,
        planetId: body.id,
        gasGiant: true,
        ...(body.cloudColor !== undefined ? { cloudColor: body.cloudColor } : {}),
        hazeColor: body.skyColor,
        ...(body.floorDepthM !== undefined ? { floorDepthM: body.floorDepthM } : {}),
      }, k, giantPiece);
      if (radiusPx >= 4 && lit && giantShown) drawNight(pg, shape, sunRad, giantPiece);
      if (body.rings) drawPlanetRings(pg, at.x, at.y, radiusPx, body.rings, lit ? sunRad : null);
      return;
    }
    drawPlanet(pg, shape, { planetId: body.id, groundColor: body.color, soilColor: body.soilColor ?? body.color, surface: body.surface, seaColor: body.seaColor, padLongitudeRad: body.padLongitudeRad ?? null, biomes: body.biomes }, k, piece);
    // The night side, away from the world's own star.
    if (radiusPx >= 4 && lit) drawNight(pg, shape, sunRad, piece);
    if (body.cloudColor !== undefined && body.atmosphereM > 0 && radiusPx >= 12) this.showClouds(body, at, k, sunRad, piece);
    if (body.rings) drawPlanetRings(pg, at.x, at.y, radiusPx, body.rings, lit ? sunRad : null);
  }

  /**
   * Milestone T: the Maw seen from far off. A disk of hot gas (3 to 12 Schwarzschild radii, its colour going from white-hot inside
   * to dull red outside), a thin bright photon ring at 1.5 radii and the black horizon. The stars behind it are bent by the lens
   * shader (`lensing.ts`, 2026-12-20); without that shader, `ringOnly` adds a faint ring at the Einstein radius.
   */
  private drawBlackHole(pg: Graphics, at: { x: number; y: number }, k: number, rsM: number, ringOnly: ScreenLens | null): void {
    const px = (m: number) => Math.max(0.5, m * k);
    // [outer edge (r_s), colour, alpha], drawn from the outside in, so each band shows as a ring round the next.
    const bands: readonly [number, number, number][] = [
      [12, 0x8a2a10, 0.25],
      [9, 0xd2581c, 0.35],
      [6, 0xffa040, 0.45],
      [4, 0xfff0c8, 0.55],
    ];
    for (const [outer, color, alpha] of bands) pg.circle(at.x, at.y, px(outer * rsM)).fill({ color, alpha });
    // The gap inside the innermost stable orbit, then the photon ring, then the horizon.
    pg.circle(at.x, at.y, px(3 * rsM)).fill({ color: 0x000000, alpha: 1 });
    pg.circle(at.x, at.y, px(1.5 * rsM)).stroke({ color: 0xfff6e0, alpha: 0.8, width: 1 });
    pg.circle(at.x, at.y, px(rsM)).fill({ color: 0x000000, alpha: 1 });
    // 2026-12-20: without the lens shader, a faint ring where the bent starlight would gather (the Einstein radius).
    if (ringOnly && ringOnly.einsteinPx > 2) pg.circle(at.x, at.y, ringOnly.einsteinPx).stroke({ color: 0xd0e0ff, alpha: 0.18, width: Math.max(1, ringOnly.einsteinPx * 0.04) });
  }

  /** Milestone T: Lantern's two pulsar beams, as faint wedges out to where they stop heating (they sweep round once a second). */
  private drawPulsarBeams(
    pg: Graphics,
    at: { x: number; y: number },
    k: number,
    radiusPx: number,
    beam: { readonly beamAxisRad: number | null; readonly beamHalfWidthRad: number; readonly beamReachM: number },
  ): void {
    if (beam.beamAxisRad === null) return;
    // On screen the y axis points down, so a world angle turns the other way.
    const reachPx = Math.min(beam.beamReachM * k, 1e5);
    if (reachPx <= radiusPx + 2) return;
    for (const side of [0, Math.PI]) {
      const a = -(beam.beamAxisRad + side);
      const w = beam.beamHalfWidthRad;
      pg.poly([
        at.x, at.y,
        at.x + reachPx * Math.cos(a - w), at.y + reachPx * Math.sin(a - w),
        at.x + reachPx * Math.cos(a + w), at.y + reachPx * Math.sin(a + w),
      ]).fill({ color: 0xbcd4ff, alpha: 0.12 });
      pg.moveTo(at.x, at.y).lineTo(at.x + reachPx * Math.cos(a), at.y + reachPx * Math.sin(a)).stroke({ color: 0xdde8ff, alpha: 0.35, width: 1 });
    }
  }

  private targetRing(x: number, y: number, radiusPx: number): void {
    const g = this.icons;
    for (let quarter = 0; quarter < 4; quarter += 1) {
      const from = (quarter * Math.PI) / 2 + 0.35;
      const to = ((quarter + 1) * Math.PI) / 2 - 0.35;
      g.moveTo(x + radiusPx * Math.cos(from), y + radiusPx * Math.sin(from)).arc(x, y, radiusPx, from, to);
      const tick = (quarter * Math.PI) / 2;
      g.moveTo(x + radiusPx * Math.cos(tick), y + radiusPx * Math.sin(tick)).lineTo(x + (radiusPx - 5) * Math.cos(tick), y + (radiusPx - 5) * Math.sin(tick));
    }
    g.stroke({ width: 2, color: TARGET_COLOR });
  }

  /**
   * Apoapsis and periapsis, KSP-style (Milestone LF): a blue marker with "Ap" or "Pe" in it; the full label only on hover
   * or once clicked (pinned). Apoapsis still points up and periapsis down, so they differ in shape as well as text.
   */
  private apsis(orbit: MapOrbit, nu: number, text: string, up: boolean, key: string): void {
    const local = positionAtTrueAnomaly(orbit.shape, nu);
    const at = this.toScreen({ x: orbit.centre.x + local.x, y: orbit.centre.y + local.y });
    const d = up ? -1 : 1;
    const color = up ? this.colors.apoapsis : this.colors.periapsis;
    this.icons
      .poly([at.x, at.y + 4 * d, at.x - 7, at.y - 6 * d, at.x - 7, at.y - 16 * d, at.x + 7, at.y - 16 * d, at.x + 7, at.y - 6 * d])
      .fill(color)
      .stroke({ width: 1, color: 0x0b0f17 });
    this.label(up ? 'Ap' : 'Pe', at.x, at.y - (up ? 16 : -6) - 1, 0.5, true);
    if (this.labelShown(key, { x: at.x, y: at.y - 6 * d })) this.label(text, at.x + 11, at.y - 7, 0, false, `event:${key}`);
  }

  /** Sphere-of-influence change: a ring. Atmosphere entry: a square. Impact: a cross. Closest approach: a diamond. */
  /**
   * The closest approach to the target: a hollow hexagon in the target's color
   * where each vessel will be, joined by a thin line, labeled at the flown vessel's.
   */
  /**
   * Ghosts (2026-12-18): each world faint and hollow, at least 4 px across, each craft a small hollow diamond, where they will be
   * at the planned moment; the target's brighter and named. The flown vessel's place then gets a small ring and the time to it.
   */
  private drawGhosts(frame: MapFrame): void {
    const g = this.icons;
    const { screenWidth: width, screenHeight: height } = frame;
    for (const ghost of frame.ghosts ?? []) {
      const at = this.toScreen(ghost.position);
      const radiusPx = Math.max(4, ghost.radiusM * this.zoom);
      if (at.x + radiusPx < -20 || at.x - radiusPx > width + 20 || at.y + radiusPx < -20 || at.y - radiusPx > height + 20) continue;
      const color = ghost.target ? TARGET_COLOR : ghost.color;
      const alpha = ghost.target ? 0.85 : 0.5;
      if (ghost.kind === 'vessel') {
        g.poly([at.x, at.y - 5, at.x + 5, at.y, at.x, at.y + 5, at.x - 5, at.y]).stroke({ width: 1.5, color, alpha });
      } else {
        g.circle(at.x, at.y, radiusPx).fill({ color: ghost.color, alpha: 0.12 }).stroke({ width: ghost.target ? 2 : 1.5, color, alpha });
      }
      if (ghost.label) this.label(ghost.label, at.x + radiusPx + 6, at.y + 4, 0);
    }
    const mark = frame.ghostMark;
    if (mark) {
      const at = this.toScreen(mark.position);
      g.circle(at.x, at.y, 5).stroke({ width: 2, color: 0xffffff, alpha: 0.8 });
      this.label(mark.label, at.x + 9, at.y - 10, 0);
    }
  }

  private drawApproach(approach: NonNullable<MapFrame['approach']>): void {
    const g = this.icons;
    const own = this.toScreen(approach.vessel);
    const theirs = this.toScreen(approach.target);
    const hexagon = (x: number, y: number, r: number): number[] =>
      Array.from({ length: 6 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 3), y + r * Math.sin((i * Math.PI) / 3)]).flat();
    g.moveTo(own.x, own.y).lineTo(theirs.x, theirs.y).stroke({ width: 1, color: TARGET_COLOR, alpha: 0.7 });
    g.poly(hexagon(own.x, own.y, 6)).stroke({ width: 2, color: TARGET_COLOR });
    g.poly(hexagon(theirs.x, theirs.y, 6)).fill({ color: TARGET_COLOR, alpha: 0.5 }).stroke({ width: 2, color: TARGET_COLOR });
    this.label(approach.label, own.x + 10, own.y + 4, 0);
  }

  private marker(centre: Vec2, marker: MapMarker, key = ''): void {
    const at = this.toScreen({ x: centre.x + marker.local.x, y: centre.y + marker.local.y });
    const g = this.icons;
    if (marker.kind === 'soi') {
      g.circle(at.x, at.y, 5).stroke({ width: 2, color: 0xd7dde8 });
    } else if (marker.kind === 'atmosphere') {
      g.rect(at.x - 4.5, at.y - 4.5, 9, 9).fill(0x8fc3ec).stroke({ width: 1, color: 0x0b0f17 });
    } else if (marker.kind === 'transfer') {
      // Where the next transfer burn to Lumen starts: an upward chevron, unlike every other marker.
      g.poly([at.x - 6, at.y + 4, at.x, at.y - 6, at.x + 6, at.y + 4, at.x, at.y]).fill(0x6fb3ff).stroke({ width: 1, color: 0x0b0f17 });
    } else if (marker.kind === 'impact') {
      g.moveTo(at.x - 6, at.y - 6).lineTo(at.x + 6, at.y + 6).moveTo(at.x + 6, at.y - 6).lineTo(at.x - 6, at.y + 6);
      g.stroke({ width: 2.5, color: 0xff7a6b });
    } else {
      g.poly([at.x, at.y - 6, at.x + 6, at.y, at.x, at.y + 6, at.x - 6, at.y]).stroke({ width: 2, color: 0xf2c14e });
    }
    if (this.labelShown(key, at)) this.label(marker.label, at.x + 10, at.y + 4, 0, false, `event:${key}`);
  }

  private label(text: string, x: number, y: number, anchorX: number, onMarker = false, key?: string): void {
    // A planet's or ship's name the player clicked away shows as a small handle that brings it back (Milestone LF).
    if (key && !key.startsWith('event:') && this.hiddenLabels.has(key)) text = '▸';
    let label = this.labels[this.usedLabels];
    if (!label) {
      label = new Text({ text: '', style: LABEL_STYLE });
      this.labels.push(label);
      this.labelLayer.addChild(label);
    }
    if (label.text !== text) label.text = text;
    // Letters printed on a marker: small, dark, centred, and never pushed aside by other labels.
    label.style.fontSize = onMarker ? 9 : 12;
    label.style.fill = onMarker ? 0x0b0f17 : 0xd7dde8;
    label.style.fontWeight = onMarker ? '700' : '400';
    if (onMarker) {
      label.anchor.set(anchorX, 0);
      label.position.set(Math.round(x), Math.round(y));
      label.visible = true;
      this.usedLabels += 1;
      return;
    }
    label.anchor.set(anchorX, 0);
    // A label that would cover one already placed (the apsides of a near-circular
    // orbit and of the planned one, say) steps down a line, a few times at most.
    const width = label.width;
    const height = label.height;
    const x0 = x - anchorX * width;
    let top = y;
    const overlaps = (box: { x0: number; y0: number; x1: number; y1: number }): boolean =>
      x0 < box.x1 && x0 + width > box.x0 && top < box.y1 && top + height > box.y0;
    for (let tries = 0; tries < 4 && this.placedLabels.some(overlaps); tries += 1) top += height + 1;
    this.placedLabels.push({ x0, y0: top, x1: x0 + width, y1: top + height, ...(key ? { key } : {}) });
    label.position.set(Math.round(x), Math.round(top));
    label.visible = true;
    this.usedLabels += 1;
  }
}

/**
 * 2026-12-13: the air over only a wedge of a world (the map zoomed in close): the same smooth glow as the whole world's
 * (`drawAtmosphereBands`), or, without a ramp, each band a filled slice of the same faceted ring, closed below the screen at
 * the piece's deep radius.
 */
/**
 * 2026-12-20 speed pass: how many even steps a whole closed orbit starts from before `sampleConic` refines the ones on screen.
 * 256 for anything over about 80 px across (as before); a smaller orbit (a moon's, seen from far out) starts from about one
 * step per 2 px of its length, at least 16, since 256 steps on an orbit a few pixels across draw the same line far more slowly.
 */
export function baseStepsFor(shape: ConicShape, range: unknown, zoom: number): number {
  if (range || shape.eccentricity >= 1) return 256;
  const apoapsisPx = (shape.semiLatusRectumM / (1 - shape.eccentricity)) * zoom;
  const lengthPx = 2 * Math.PI * apoapsisPx;
  return Math.min(256, Math.max(16, 2 ** Math.ceil(Math.log2(Math.max(1, lengthPx / 2)))));
}

function drawAtmospherePiece(
  g: Graphics,
  frame: PlanetFrame,
  rings: readonly { altitudeM: number; color: number; alpha: number }[],
  piece: { fromRad: number; toRad: number; deepRadiusM: number },
): void {
  // The smooth glow, as the whole world's (2026-12-13, smooth gradients); the stepped bands only where no ramp can be made.
  if (drawAtmosphereBands(g, frame, rings, piece)) return;
  const step = TWO_PI_MAP / frame.n;
  const sign = frame.flip ? -1 : 1;
  for (const ring of rings) {
    const r = (frame.radiusM + ring.altitudeM) * frame.k;
    const points: number[] = [];
    const at = (a: number) => points.push(frame.cx + r * Math.cos(a), frame.cy + sign * r * Math.sin(a));
    // The ring's own facet corners (`pushRing`: at multiples of the step past the world's turn), with the wedge's ends.
    at(piece.fromRad);
    for (let i = Math.floor((piece.fromRad - frame.rotationRad) / step) + 1; i * step + frame.rotationRad < piece.toRad; i += 1) at(i * step + frame.rotationRad);
    at(piece.toRad);
    const deep = piece.deepRadiusM * frame.k;
    for (const a of [piece.toRad, piece.fromRad]) points.push(frame.cx + deep * Math.cos(a), frame.cy + sign * deep * Math.sin(a));
    g.poly(points).fill({ color: ring.color, alpha: ring.alpha });
  }
}
