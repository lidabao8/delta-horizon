import { drawCompactLook } from './compactLook';
import { cachedTerrainHeight } from '../terrainCache';
import { BlurFilter, Container, Graphics, Text } from 'pixi.js';
import type { Body } from '../../sim/bodies/system';
import type { BodyAppearance } from '../../sim/data/bodySchema';
import type { Blueprint } from '../../sim/data/blueprintSchema';
import type { Catalog } from '../../sim/data/catalog';
import type { Vec2 } from '../../sim/math/vec2';
import { acrossSpanM, alongSpanM, type Assembly, type StackPart } from '../../sim/vessel/assemble';
import { viewRadiusM, worldToScreen, type Camera } from '../camera';
import { hexToNumber } from '../palette';
import type { ArcView } from './arc';
import { GroundLayer, mixColor } from './ground';
import { nightShade } from '../planetShape';
import { fillRadialRamp, makeRamp, sampledStops } from '../smoothShade';
import type { FillGradient } from 'pixi.js';
import { biomeArcsOf } from '../biomeSurface';
import { CloudLayer } from './clouds';
import { ExplosionLayer } from './explosions';
import { Emitters, drawingToBody, type EmitterVessel, type RcsIntent } from '../effects/emitters';
import { particleCap, type Quality } from '../effects/exhaust';
import { ParticleLayer } from '../effects/particles';
import { drawParachute } from './parachute';
import { drawnExtentM, vesselShown } from './markerFade';
import { drawPlume } from './plume';
import { plumeVisible, stepPlumeEase, type PlumeEase } from './plumeEase';
import { SkyLayer } from './sky';
import { placeOutline, silhouetteQuads, vesselOutline } from './reentry';
import { aeroTargets, reentryTarget } from './aero';
import { aeroSizes, drawAeroFx, drawReentryFx, flowGeometry, flowRotation, flowShape, flowShapeOf, reentrySizes, type FlowGeometry, type FlowShape } from './flowFx';
import { flowRows, makeFlowRows, type FlowRows } from './flowRows';
import { FlowFxQuad, flowShaderAvailable } from './flowShader';
import { curveRange, faceCurve, makeFlowCurve, silhouetteRadius, softCones, type FlowCurve } from './flowProfile';
import { OutlineEase } from './outlineEase';
import { FlowFadeTracker } from './flowFade';
import { terrainHeightM } from '../../sim/bodies/terrain';
import { AMBIENT, PartLightingFilter, lightInDrawing, litShapes } from '../partLighting';
import { StarLayer } from './stars';
import type { FarStar } from './farStars';
import type { SkyMotion } from './aberration';
import { drawBell, engineKind } from '../parts/engines';
import { smoothPen, tierFor, withTier, type Tier } from '../parts/kit';
import { InflationTracker } from './inflation';
import { drawVessel, drawnX, plumeSources, swingingEngines, type BurningEngine, type PlumeSource } from './vesselGraphic';
import { GroundGlowLayer, type GroundUnder } from './groundGlow';
import { emissionPen, withEmissionPass } from '../parts/emissive';
import { radiatorGlowColor, radiatorGlows, radiatorTubeColor } from '../parts/power';
import { glowWeight } from '../blackbody';
import { ambientColors, drawingToWorld, explosionLight, exhaustLight, flameFlicker, lightsForVessel, moveLight, plasmaLight, sunColor, type DrawingPlace, type PointLight } from '../sceneLights';

/**
 * The tint of a vessel's hull (Milestone 10): white when cold, darkened by up to a third as its heat shield wears away, and
 * pushed toward glowing orange-red as its hottest part nears its limit.
 */

/** The dusk glow's colors up through its shell (orange at the ground, then coral, then pink) and its fade, as one smooth gradient. */
export function duskGlowStop(t: number): { color: number; alpha: number } {
  const color = mixColor(mixColor(0xff8a3c, 0xff7a5a, smoothstep(0.15, 0.35, t)), 0xc8648c, smoothstep(0.5, 0.75, t));
  return { color, alpha: (1 - t) ** 1.6 };
}

/** A vessel light's halo, from the middle (0) to its edge (1); peak alpha scaled down so the night boost never takes it past 1. */
export const HALO_PEAK_SCALE = 1.4;
export function haloStop(t: number): { color: number; alpha: number } {
  return { color: 0xfff1c4, alpha: 0.21 * HALO_PEAK_SCALE * (1 - t) ** 1.2 };
}

let duskRampMade: FillGradient | null | undefined;
let haloRampMade: FillGradient | null | undefined;
function duskRamp(): FillGradient | null {
  if (duskRampMade === undefined) duskRampMade = makeRamp(sampledStops(24, duskGlowStop));
  return duskRampMade;
}
function haloRamp(): FillGradient | null {
  if (haloRampMade === undefined) haloRampMade = makeRamp(sampledStops(24, haloStop));
  return haloRampMade;
}

export function heatTint(glow: number, scorch: number): number {
  const dark = 1 - 0.35 * Math.min(1, Math.max(0, scorch));
  const g = Math.min(1, Math.max(0, glow * 1.5));
  const red = Math.round(255 * dark);
  const green = Math.round(255 * dark * (1 - 0.55 * g));
  const blue = Math.round(255 * dark * (1 - 0.85 * g));
  return (red << 16) | (green << 8) | blue;
}

/** One vessel as it should appear this frame. */
export interface FrameVessel {
  readonly id: string;
  readonly blueprint: Blueprint;
  /** Its lights are on (Milestone UX): how far they shine (m), or absent. */
  readonly lightRangeM?: number;
  /** Its parts as they are placed: the merged vessel's, when something is docked (Milestone 7b). */
  readonly assembly: Assembly;
  /** Centre of mass, relative to the body's centre. */
  readonly r: Vec2;
  readonly angleRad: number;
  /** Height of the centre of mass above the base of the core column. */
  readonly comM: number;
  /** Offset of the centre of mass across the axis (positive to the vessel's left). */
  readonly comAcrossM: number;
  /** A name to show beside it, for vessels other than the one being flown. */
  readonly label: string | null;
  /** The engines burning now, each with its output (throttle × thrust limit). */
  readonly engines: readonly BurningEngine[];
  /** How far out the landing legs are, 0 (folded) to 1 (out), for drawing them. */
  readonly legsOut: number;
  /** How far each leg's shock strut is pushed in by the ground (m), by part id (2026-12-12). Absent: none. */
  readonly legCompression?: Readonly<Record<string, number>>;
  /** How far unfolded each solar array and radiator is, by part id (0 to 1); absent parts are folded. */
  readonly panels?: Readonly<Record<string, number>>;
  /** Its radiator panels' temperature (K, 2026-12-12), changing gradually with their load: they glow dull red to orange. Absent: cool. */
  readonly radiatorTempK?: number;
  /** The hottest part against its limit, 0–1: the re-entry glow (Milestone 10). Absent: cold. */
  readonly heatGlow?: number;
  /** How far a heat shield's ablator has worn, 0–1: the scorched look. Absent: none. */
  readonly scorch?: number;
  /** Each part's heat against its limit, 0–1, by part id (2026-12-01): the heat bars. Absent: none shown. */
  readonly partHeat?: Readonly<Record<string, number>>;
  /** True for a dropped stage or other debris: when it disappears from the frame, a burst marks where it was. */
  readonly debris?: boolean;
  /** How hard the vessel is being turned by its controls, −1 (clockwise) to 1 (counter-clockwise): the gimbal nozzles swing against it. */
  readonly gimbalCommand?: number;
  /** The RCS keys held, when the vessel has RCS blocks with propellant to fire: for the jets. Absent: none. */
  readonly rcs?: RcsIntent;
  /** Air pressure around the vessel as a fraction of the body's sea-level pressure. */
  readonly pressureFraction: number;
  /** Milestone LF re-entry: the direction the vessel moves through the air (rad) and how fast (m/s). */
  readonly airflowRad?: number;
  readonly airSpeedMS?: number;
  /** Mach number through the air, and dynamic pressure (Pa), for the aero effects (2026-12-01). Absent: no air. */
  readonly mach?: number;
  readonly dynamicPressurePa?: number;
  /** Milestone LF lighting: the direction from the vessel to the star (body frame, rad), and whether it is in sunlight. */
  readonly sunRad?: number;
  readonly sunlit?: boolean;
  /** The open parachute, or null when there is none to draw. */
  readonly parachute: {
    /** How far open it is, 0–1. */
    readonly open: number;
    /** Drag area when fully open (m²), which sets its size. */
    readonly dragAreaM2: number;
    /** The direction the canopy trails: away from the oncoming air. */
    readonly trailRad: number;
  } | null;
}

/** Everything the flight view needs to draw one frame. */
export interface FlightFrame {
  readonly camera: Camera;
  /** Milestone LF: how far the map has faded in over this view as it zooms out toward the hand-over (0–1). */
  readonly mapFade?: number;
  readonly body: Body;
  /** The body's rotation angle at the moment being drawn. */
  readonly bodyRotationRad: number;
  readonly timeS: number;
  readonly vessels: readonly FrameVessel[];
  /** Parts of the flown vessel to outline (2026-12-05: hovered or dragged in the staging list), by instance id. */
  readonly highlightPartIds?: readonly string[];
  /** The vessel those parts belong to. */
  readonly highlightVesselId?: string;
  /** Milestone UX: flags planted on this body (by longitude), and how dark it is here (0 day, 1 night). */
  readonly flags?: readonly { readonly longitudeRad: number; readonly name: string }[];
  readonly night?: number;
  /** Milestone LF: direction from the body's centre to its star (rad, body frame), for the night side seen from space. */
  readonly sunFromBodyRad?: number;
  /** Milestone N: the other stars in the sky, and the vessel's own star's light (tint of lit faces, color of its glow); none: Halcyon's. */
  readonly farStars?: readonly FarStar[];
  readonly starLightTint?: readonly [number, number, number];
  readonly starGlowColor?: number;
  /** Milestone R: the flown vessel's motion above the relativity threshold (stars aberrated and Doppler shifted); none: as before. */
  readonly skyMotion?: SkyMotion;
}

/**
 * Distance from a nozzle to the ground along the direction the plume points.
 * The nozzle is at (`drawX`, `drawY`) in the vessel's drawing (origin at the
 * core's base, x across with the sim's left as −x).
 */
function nozzleClearanceM(vessel: FrameVessel, bodyRadiusM: number, drawX: number, drawY: number): number {
  // From the centre of mass: along the axis, and across (a quarter turn counter-clockwise).
  const alongM = drawY - vessel.comM;
  const acrossM = -drawX - vessel.comAcrossM;
  const nozzleX = vessel.r.x + Math.cos(vessel.angleRad) * alongM - Math.sin(vessel.angleRad) * acrossM;
  const nozzleY = vessel.r.y + Math.sin(vessel.angleRad) * alongM + Math.cos(vessel.angleRad) * acrossM;
  const altitudeM = Math.hypot(nozzleX, nozzleY) - bodyRadiusM;
  // How directly the plume points at the ground: 1 straight down, 0 sideways.
  const downward =
    (Math.cos(vessel.angleRad) * nozzleX + Math.sin(vessel.angleRad) * nozzleY) / Math.hypot(nozzleX, nozzleY);
  return downward > 0.1 ? Math.max(0, altitudeM) / downward : Infinity;
}

/** A chevron pointing along the nose, drawn in pixels. */
function drawMarker(g: Graphics): void {
  g.poly([0, 10, 7, -8, 0, -3, -7, -8]).fill(0xf4f6fa).stroke({ width: 1.5, color: 0x0b0f17 });
}

interface VesselSprite {
  readonly container: Container;
  /** The hull and the swinging nozzles, lit together by the part-lighting filter (Milestone LF). */
  readonly lit: Container;
  /** What of the hull glows by itself (hot radiator panels), drawn unlit over it (2026-12-12). */
  readonly emission: Graphics;
  /** This frame's burning engines, for the light they throw (2026-12-12). */
  sources: readonly PlumeSource[];
  readonly lighting: PartLightingFilter;
  /** The sunlight factor drawn, eased toward lit or shadow so entering a planet's shadow is not a jump. */
  sun: number;
  readonly hull: Graphics;
  /** The plumes, behind the hull: one per burning engine, by engine id. */
  readonly plumeLayer: Container;
  readonly plumes: Map<string, Graphics>;
  /** 2026-12-13: each flame's eased size, and the engine it was last drawn for (so a cut flame can fade off its nozzle). */
  readonly plumeEase: Map<string, { ease: PlumeEase; source: PlumeSource }>;
  /** When the plumes were last eased (ms, performance.now). */
  plumeClockMs: number | null;
  readonly parachute: Graphics;
  /** The nozzles of gimbal engines, drawn apart from the hull so they can swing, by engine id. */
  readonly bellLayer: Container;
  readonly bells: Map<string, { readonly g: Graphics; readonly part: StackPart; swingRad: number }>;
  /** The smoothed steering the nozzles follow, −1 to 1. */
  gimbal: number;
  /** Where it was last drawn (body-relative), and whether it is debris: for the burst when it is removed. */
  lastR: Vec2 | null;
  debris: boolean;
  /** Stands in for the hull when the vessel is too small to see. Always the same size on screen. */
  readonly marker: Graphics;
  blueprint: Blueprint | null;
  assembly: Assembly | null;
  /** How far out the legs were drawn. */
  legsOut: number;
  /** How far the legs' struts were drawn pushed in, as a key (2026-12-12). */
  legsKey: string;
  /** The unfolding the hull was last drawn with (as text). */
  panelsKey: string;
  /** Draw-only inflation animation of Inflatable Spheres: when each was first seen inflated. */
  inflation: InflationTracker;
  inflating: boolean;
  /** The detail tier the hull was last drawn at (Milestone PA): it is redrawn when the zoom crosses a tier. */
  tier: Tier;
  heightM: number;
}

/**
 * The flight view. Layers, back to front: stars, sky, ground and pad,
 * vessels. Everything in `world` is positioned in metres relative to the
 * camera focus; the container itself applies zoom, rotation and the y flip.
 */
export class FlightView {
  readonly container = new Container();
  private readonly stars = new StarLayer();
  private readonly world = new Container();
  private readonly sky = new SkyLayer();
  private readonly ground = new GroundLayer();
  private readonly clouds = new CloudLayer();
  private readonly vesselLayer = new Container();
  private readonly explosions = new ExplosionLayer();
  private readonly sprites = new Map<string, VesselSprite>();
  private readonly labelLayer = new Container();
  private flicker = true;
  private quality: Quality = 'high';
  private readonly particles = new ParticleLayer();
  private readonly emitters = new Emitters();
  private lastTimeS = Number.NaN;
  private particleDtS = 0;
  /** Where each drawn vessel is this frame, for the jets that ride with a vessel. */
  private readonly poses = new Map<string, EmitterVessel>();
  private readonly labels = new Map<string, Text>();

  /** Milestone UX: flags on the ground, the night's darkness over the land and sky, and the vessels' lights. */
  private readonly flagLayer = new Graphics();
  private readonly nightLayer = new Graphics();
  /** Milestone T: the Maw's disk and shadow, or Lantern's beams (`compactLook.ts`). */
  private readonly compactLayer = new Graphics();
  private readonly lightLayer = new Graphics();
  /** Milestone LF (B2.3): the re-entry bow shock and streaks, blurred and added. */
  /** 2026-12-01: vapor cone, shock lines and speed streaks (aero.ts), softly blurred. */
  private readonly aeroLayer = new Container();
  /** The flow shader's Mach effects: the shader draws its own soft edges, so a heavy blur would wash out the shock line. */
  private readonly aeroSharp = new Container();
  private readonly plasmaLayer = new Container();
  /** The bright skin of hot air on the leading face, lightly blurred, over the broad glow (Milestone LF; soft since 2026-12-01). */
  private readonly plasmaCore = new Container();
  /** Each vessel's effect shapes (2026-12-01, SFS style), drawn in its flow frame: glow, core and aero. */
  private readonly fx = new Map<string, { glow: Graphics; core: Graphics; aero: Graphics; shader: { glow: FlowFxQuad; rim: FlowFxQuad; aero: FlowFxQuad } | null }>();
  /** The silhouette's rows across the flow for the vessel being drawn (`flowRows.ts`), reused each time. */
  private readonly rowsScratch: FlowRows = makeFlowRows();
  private readonly curveScratch = { face: makeFlowCurve(), shock: makeFlowCurve(), sheath: makeFlowCurve() };
  /** Light from engines and explosions on the ground and in the air (2026-12-12). */
  private readonly groundGlow = new GroundGlowLayer();
  /** Each vessel's re-entry glow this frame, for the light it throws on the hull: strength and the way it moves through the air. */
  private readonly plasmaGlow = new Map<string, { strength: number; flowX: number; flowY: number }>();
  /** The sky's and the ground's colour on the body flown over, for the ambient's tints. */
  private skyHue = 0xffffff;
  private groundHue = 0xffffff;
  /** 3D look plan, L1 (2026-12-21): the 3D view draws the sky, stars, ground and hulls; this view keeps the rest over it. */
  private look3d = false;
  /** The frame last drawn, for the 3D view to draw the same moment. */
  lastFrame: FlightFrame | null = null;

  constructor(private readonly catalog: Catalog) {
    this.world.addChild(this.sky.mesh, this.compactLayer, this.nightLayer, this.ground.container, this.groundGlow.container, this.clouds.container, this.flagLayer, this.particles.container, this.vesselLayer, this.aeroLayer, this.aeroSharp, this.plasmaLayer, this.plasmaCore, this.lightLayer, this.explosions.container);
    this.plasmaCore.blendMode = 'add';
    this.plasmaLayer.blendMode = 'add';
    this.plasmaLayer.filters = [new BlurFilter({ strength: 5, quality: 3, resolution: 'inherit' })];
    this.aeroLayer.filters = [new BlurFilter({ strength: 8, quality: 4, resolution: 'inherit' })];
    this.aeroSharp.filters = [new BlurFilter({ strength: 1.5, quality: 2, resolution: 'inherit' })];
    // 2026-12-01: the hot skin is softened too, so nothing of the plasma has a hard edge.
    this.plasmaCore.filters = [new BlurFilter({ strength: 1, quality: 2, resolution: 'inherit' })];
    this.container.addChild(this.stars.container, this.world, this.labelLayer);
    // The dev build lets a check read how many particles are alive against the cap.
    if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __dhParticles?: ParticleLayer }).__dhParticles = this.particles;
  }

  update(frame: FlightFrame): void {
    const { camera, body } = frame;
    // The stars' slide with the camera fades out toward the map's hand-over, so they meet the map's stars where they are.
    const still = 1 - (frame.mapFade ?? 0);
    this.stars.update(camera.screenWidth, camera.screenHeight, camera.rotationRad, camera.focus.x * still, camera.focus.y * still);

    this.world.position.set(camera.screenWidth / 2, camera.screenHeight / 2);
    this.world.scale.set(camera.zoom, -camera.zoom);
    this.world.rotation = camera.rotationRad;

    const view: ArcView = {
      centreX: -camera.focus.x,
      centreY: -camera.focus.y,
      focusAngleRad: Math.atan2(camera.focus.y, camera.focus.x),
      focusDistanceM: Math.hypot(camera.focus.x, camera.focus.y),
      viewRadiusM: viewRadiusM(camera) * 1.05,
      zoom: camera.zoom,
    };
    const appearance: BodyAppearance = this.catalog.bodies[body.id]!.appearance;
    const groundColor = hexToNumber(appearance.groundColor);
    this.groundHue = groundColor;
    this.skyHue = hexToNumber(appearance.skyLowColor ?? appearance.groundColor);
    this.sky.update(
      view,
      body.radiusM,
      body.atmosphere,
      hexToNumber(appearance.skyLowColor ?? appearance.groundColor),
      hexToNumber(appearance.skyHighColor ?? appearance.skyLowColor ?? appearance.groundColor),
      // A gas giant's air goes on down to its crush floor (Milestone F).
      body.gasGiant?.floorDepthM ?? 0,
    );
    this.ground.update(
      view,
      body.radiusM,
      frame.bodyRotationRad,
      {
        groundColor,
        soilColor: hexToNumber(appearance.soilColor),
        ...(appearance.surface ? { surface: appearance.surface } : {}),
        planetId: body.id,
        ...(body.gasGiant ? { gasGiant: true, floorDepthM: body.gasGiant.floorDepthM } : {}),
        ...(appearance.seaColor ? { seaColor: hexToNumber(appearance.seaColor) } : {}),
        biomes: biomeArcsOf(this.catalog.career.science.bodies[body.id]?.regions),
        ...(body.atmosphere && appearance.skyLowColor ? { hazeColor: hexToNumber(appearance.skyLowColor) } : {}),
        ...(appearance.clouds ? { cloudColor: hexToNumber(appearance.clouds) } : {}),
        ...(frame.sunFromBodyRad !== undefined ? { sunRad: frame.sunFromBodyRad } : {}),
        ...(body.terrain ? { heightAt: cachedTerrainHeight(body), terrainMaxM: body.terrain.amplitudeM } : {}),
      },
      body.launchSite ? { longitudeRad: body.launchSite.longitudeRad } : null,
    );

    // Milestone T: the beams turn once a second, so they are drawn only while a frame moves time on by less than a tenth of a second.
    const frameStepS = Number.isNaN(this.lastTimeS) ? 0 : Math.abs(frame.timeS - this.lastTimeS);
    drawCompactLook(this.compactLayer, body, view, frame.timeS, frameStepS < 0.1 && !this.explosions.reducedFlashing);
    this.drawFlagsNightAndLights(frame, view);
    this.clouds.update(view, body.radiusM, frame.bodyRotationRad, frame.timeS, appearance.clouds ? hexToNumber(appearance.clouds) : null, body.atmosphere ? body.atmosphere.topAltitudeM : 0, frame.sunFromBodyRad, body.id);
    // The star's glow (Milestone LF): from the flown vessel's sun direction, hidden in shadow and washed out by thick air.
    const flown = frame.vessels.find((v) => v.label === null && !v.debris) ?? frame.vessels[0];
    const airHere = flown ? flown.pressureFraction : 0;
    // The sun's glow fades out as the map fades in (the map shows the star itself instead).
    this.stars.setMotion(frame.skyMotion ?? null);
    this.stars.setFarStars(frame.farStars ?? [], camera.screenWidth, camera.screenHeight, frame.starGlowColor ?? 0xffffff);
    this.stars.setSun(flown?.sunRad ?? null, flown?.sunlit === false ? 0 : Math.max(0, 1 - airHere * 4), camera.screenWidth, camera.screenHeight, 1 - (frame.mapFade ?? 0));

    // Game time since the last frame: particles live in game time (one frame's step is capped at a quarter second), so they hold still when paused and are cleared when warping fast.
    const dtS = Number.isNaN(this.lastTimeS) ? 0 : frame.timeS - this.lastTimeS;
    this.lastTimeS = frame.timeS;
    this.particleDtS = dtS > 0 && dtS <= 0.5 ? Math.min(dtS, 0.25) : 0;
    if (dtS > 0.5 || dtS < 0) {
      this.particles.clear();
      this.emitters.reset();
      // A jump in time (a load, a revert): no glow carries over from before it.
      this.flowFade.clear();
      this.outlineEase.clear();
      this.lastMach.clear();
      this.aeroEase.clear();
    }

    this.poses.clear();
    for (const vessel of frame.vessels) this.poses.set(vessel.id, vessel);
    this.updateVessels(frame);
    this.drawPlasma(frame);
    this.drawHeatBars(frame);
    this.drawHighlights(frame);

    const rotation = frame.bodyRotationRad;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    if (this.particleDtS > 0) {
      this.emitCrushes(frame.bodyRotationRad);
      this.particles.update(this.particleDtS, (x, y) => ({ x: x * cos - y * sin - camera.focus.x, y: x * sin + y * cos - camera.focus.y }), viewRadiusM(camera) * 1.2, (id, x, y) => {
        const pose = this.poses.get(id);
        if (!pose) return null;
        const at = drawingToBody(pose, x, y);
        return { x: at.x - camera.focus.x, y: at.y - camera.focus.y };
      });
    }

    this.explosions.update(frame.timeS, (longitudeRad) => {
      const upRad = frame.bodyRotationRad + longitudeRad;
      const groundR = body.radiusM + terrainHeightM(body, longitudeRad);
      return {
        position: {
          x: view.centreX + groundR * Math.cos(upRad),
          y: view.centreY + groundR * Math.sin(upRad),
        },
        upRad,
      };
    }, { x: view.centreX, y: view.centreY });
    this.applySceneLights(frame, view);
    this.lastFrame = frame;
    this.applyLook3d();
  }

  /** Where a vessel's drawing is in the world this frame (relative to the camera's focus) and how far it is turned. */
  private placeOf(vessel: FrameVessel, frame: FlightFrame): DrawingPlace {
    const rotationRad = vessel.angleRad - Math.PI / 2;
    const c = Math.cos(rotationRad);
    const s = Math.sin(rotationRad);
    const lx = vessel.comAcrossM;
    const ly = -vessel.comM;
    return { originX: vessel.r.x - frame.camera.focus.x + lx * c - ly * s, originY: vessel.r.y - frame.camera.focus.y + lx * s + ly * c, rotationRad };
  }

  /**
   * Light from burning engines, explosions and re-entry plasma (2026-12-12): gathered in the world, then given to each vessel's part
   * lighting in its own frame (so a stage's flame lights the stage it just dropped too), and laid on the ground and the air.
   */
  private applySceneLights(frame: FlightFrame, view: ArcView): void {
    const world: PointLight[] = [];
    for (const vessel of frame.vessels) {
      const sprite = this.sprites.get(vessel.id);
      if (!sprite || !sprite.container.visible || !sprite.lit.visible) continue;
      const place = this.placeOf(vessel, frame);
      const vacuum = 1 - Math.min(1, vessel.pressureFraction);
      sprite.sources.forEach((source, index) => {
        const turn = (source.turnRad ?? (source.up ? Math.PI : 0)) + (sprite.bells.get(source.id)?.swingRad || 0);
        const light = exhaustLight(
          { x: source.x, y: source.y, dirX: Math.sin(turn), dirY: -Math.cos(turn), nozzleWidthM: source.nozzleWidthM, output: source.output, kind: source.beamCore ? 'beamCore' : source.fusion ? 'fusion' : source.electric ? 'electric' : 'chemical', ...(source.spool !== undefined ? { spool: source.spool } : {}) },
          vacuum,
          flameFlicker(frame.timeS + index * 0.37, this.flicker),
        );
        if (light) world.push(moveLight(light, place));
      });
      const plasma = this.plasmaGlow.get(vessel.id);
      if (plasma) {
        const reach = Math.max(1, sprite.heightM * 0.55);
        const light = plasmaLight(vessel.r.x - frame.camera.focus.x + plasma.flowX * reach, vessel.r.y - frame.camera.focus.y + plasma.flowY * reach, plasma.strength, sprite.heightM);
        if (light) world.push(light);
      }
    }
    for (const blast of this.explosions.lit) {
      const light = explosionLight(blast.x, blast.y, blast.ageS, blast.sizeM, this.explosions.durationS, this.flicker);
      // Reduced flashing: no blinding flash, only the fire's glow.
      if (light) world.push(this.explosions.reducedFlashing ? { ...light, intensity: Math.min(light.intensity, 0.8) } : light);
    }
    for (const vessel of frame.vessels) {
      const sprite = this.sprites.get(vessel.id);
      if (!sprite || !sprite.container.visible || !sprite.lit.visible) continue;
      const place = this.placeOf(vessel, frame);
      const centre = drawingToWorld(place, -vessel.comAcrossM, sprite.heightM / 2);
      sprite.lighting.setPointLights(world.length > 0 ? lightsForVessel(world, place, centre, sprite.heightM / 2 + 2) : []);
    }
    // On the ground and in the air: how dark it is where the camera is, and the air there.
    const sunRad = frame.sunFromBodyRad;
    const dark = sunRad === undefined ? 0 : nightShade(Math.cos(view.focusAngleRad - sunRad));
    const flown = frame.vessels.find((v) => v.label === null && !v.debris) ?? frame.vessels[0];
    const body = frame.body;
    const under = (light: PointLight): GroundUnder | null => {
      if (body.gasGiant) return null;
      const bx = light.x - view.centreX;
      const by = light.y - view.centreY;
      const upRad = Math.atan2(by, bx);
      const groundR = body.radiusM + terrainHeightM(body, upRad - frame.bodyRotationRad);
      const heightM = Math.hypot(bx, by) - groundR;
      if (heightM > light.reachM * 8 || heightM < -light.reachM) return null;
      return { x: view.centreX + groundR * Math.cos(upRad), y: view.centreY + groundR * Math.sin(upRad), upRad, heightM };
    };
    this.groundGlow.update(world, under, dark, flown?.pressureFraction ?? 0);
  }

  /** 3D look plan, L1: with the 3D look on, the layers the 3D view draws are skipped here (still updated, so turning it off is instant). */
  setLook3d(on: boolean): void {
    if (on === this.look3d) return;
    this.look3d = on;
    this.applyLook3d();
  }

  private applyLook3d(): void {
    const show = !this.look3d;
    this.stars.container.renderable = show;
    this.sky.mesh.renderable = show;
    this.ground.container.renderable = show;
    this.groundGlow.container.renderable = show;
    this.clouds.container.renderable = show;
    this.nightLayer.renderable = show;
    // L3: the 3D view draws the air's effects (heat glow, hot trail, vapor cone) and the canopies itself.
    this.aeroLayer.renderable = show;
    this.aeroSharp.renderable = show;
    this.plasmaLayer.renderable = show;
    this.plasmaCore.renderable = show;
    for (const sprite of this.sprites.values()) {
      sprite.lit.renderable = show;
      sprite.emission.renderable = show;
      sprite.plumeLayer.renderable = show;
      sprite.parachute.renderable = show;
    }
  }

  /** The look of the body flown around, for the 3D view. */
  appearanceOf(bodyId: string): BodyAppearance {
    return this.catalog.bodies[bodyId]!.appearance;
  }

  /**
   * Flags as a pole and a banner on the ground (Milestone UX), a dark veil over land and sky at night (vessels stay lit), and a
   * soft glow around a vessel whose lights are on, brighter in the dark. In world metres around the focus, y up.
   */
  private drawFlagsNightAndLights(frame: FlightFrame, view: ArcView): void {
    const { body } = frame;
    const flags = this.flagLayer.clear();
    for (const flag of frame.flags ?? []) {
      const upRad = frame.bodyRotationRad + flag.longitudeRad;
      const ux = Math.cos(upRad);
      const uy = Math.sin(upRad);
      const groundR = body.radiusM + terrainHeightM(body, flag.longitudeRad);
      const baseX = view.centreX + groundR * ux;
      const baseY = view.centreY + groundR * uy;
      if (Math.hypot(baseX, baseY) > view.viewRadiusM * 1.5) continue;
      // Across the ground, toward the east (counter-clockwise): the banner flies that way.
      const ax = -uy;
      const ay = ux;
      const pole = 3;
      flags.moveTo(baseX, baseY).lineTo(baseX + ux * pole, baseY + uy * pole).stroke({ width: 0.12, color: 0xd7dde8 });
      const topX = baseX + ux * pole;
      const topY = baseY + uy * pole;
      flags.poly([topX, topY, topX + ax * 1.6, topY + ay * 1.6, topX + ax * 1.6 - ux * 0.9, topY + ay * 1.6 - uy * 0.9, topX - ux * 0.9, topY - uy * 0.9]).fill(0xd9743a);
    }
    const night = frame.night ?? 0;
    this.drawDusk(frame, view);
    const lights = this.lightLayer.clear();
    for (const vessel of frame.vessels) {
      if (!vessel.lightRangeM) continue;
      const x = vessel.r.x + view.centreX;
      const y = vessel.r.y + view.centreY;
      // A soft halo a fixed size on screen (about 60 pixels), not the light's reach in metres, so it never fills the view. It fades
      // smoothly from the middle out; without a canvas for the gradient, three nested circles as before.
      const halo = haloRamp();
      if (halo) fillRadialRamp(lights, halo, x, y, 0, 60 / view.zoom, 48, (0.4 + night) / HALO_PEAK_SCALE);
      else for (const [px, alpha] of [[60, 0.05], [35, 0.07], [18, 0.09]] as const) lights.circle(x, y, px / view.zoom).fill({ color: 0xfff1c4, alpha: alpha * (0.4 + night) });
    }
  }

  /**
   * Dusk and night (Milestone LF): the ground darkens with the planet's own night gradient (`drawNight` in the ground layer),
   * the sky deepens to a dark blue that lets the stars through, clouds turn pink then grey-blue, and at dusk a warm glow lies
   * along the horizon, strongest toward the star. All from where the star stands over the camera's spot, so it changes smoothly.
   */
  private drawDusk(frame: FlightFrame, view: ArcView): void {
    const glow = this.nightLayer.clear();
    const sunRad = frame.sunFromBodyRad;
    const atmosphere = frame.body.atmosphere;
    if (sunRad === undefined) {
      this.sky.mesh.tint = 0xffffff;
      this.sky.mesh.alpha = 1;
      return;
    }
    const dark = nightShade(Math.cos(view.focusAngleRad - sunRad));
    const dusk = Math.sin(Math.PI * Math.min(1, dark * 1.15));
    this.sky.mesh.tint = mixColor(mixColor(0xffffff, 0xffc4b0, 0.7 * dusk), 0x2c447e, dark);
    this.sky.mesh.alpha = 1 - 0.82 * dark;
    if (!atmosphere || dusk < 0.02) return;
    const radiusM = frame.body.radiusM;
    const heightM = Math.min(14_000, atmosphere.topAltitudeM * 0.18);
    // The glow is a shell round the body, `heightM` thick. Its slices must span the whole view at every height of the shell (the old
    // span was the visible stretch of the bare ground, a few metres wide near the surface, which left the glow as a narrow tall
    // band with hard edges); the same span the sky uses.
    if (view.focusDistanceM - view.viewRadiusM > radiusM + heightM) return;
    const span = view.focusDistanceM > view.viewRadiusM ? Math.min(Math.PI, Math.asin(view.viewRadiusM / view.focusDistanceM) * 1.1 + 1e-6) : Math.PI;
    // Which way along the ground the star lies from here: the glow is strongest on that side.
    const toward = Math.sign(Math.sin(sunRad - view.focusAngleRad)) || 1;
    const sideAt = (across: number): number => 0.3 + 0.7 * Math.min(1, Math.max(0, 0.5 + 0.5 * across * toward));
    const ramp = duskRamp();
    if (ramp) {
      // One gradient from the ground up through the shell, in thin wedges across the view, each a little stronger toward the star.
      fillRadialRamp(glow, ramp, view.centreX, view.centreY, radiusM, radiusM + heightM, 96, 0.3 * dusk, view.focusAngleRad - span, view.focusAngleRad + span, (u) => sideAt(2 * u - 1));
      return;
    }
    const bands = 8;
    const segments = 24;
    for (let k = 0; k < bands; k += 1) {
      const r0 = radiusM + (heightM * k) / bands;
      const r1 = radiusM + (heightM * (k + 1)) / bands;
      const fade = (1 - (k + 0.5) / bands) ** 1.6;
      for (let i = 0; i < segments; i += 1) {
        const a0 = view.focusAngleRad - span + (2 * span * i) / segments;
        const a1 = a0 + (2 * span) / segments;
        const across = ((a0 + a1) / 2 - view.focusAngleRad) / span; // −1 to 1 across the view
        const side = sideAt(across);
        const alpha = 0.3 * dusk * fade * side;
        if (alpha < 0.005) continue;
        glow
          .poly([
            view.centreX + r0 * Math.cos(a0), view.centreY + r0 * Math.sin(a0),
            view.centreX + r0 * Math.cos(a1), view.centreY + r0 * Math.sin(a1),
            view.centreX + r1 * Math.cos(a1), view.centreY + r1 * Math.sin(a1),
            view.centreX + r1 * Math.cos(a0), view.centreY + r1 * Math.sin(a0),
          ])
          .fill({ color: k < 2 ? 0xff8a3c : k < 5 ? 0xff7a5a : 0xc8648c, alpha });
      }
    }
  }

  /**
   * Re-entry (Milestone LF, B2.3): a glowing bow shock on the leading side of a vessel that is heating up as it rams the air,
   * and streaks trailing behind it. Driven by the heat model's glow and the motion through the air; drawing only.
   */
  private drawPlasma(frame: FlightFrame): void {
    const seen = new Set<string>();
    for (const vessel of frame.vessels) {
      if (vessel.airflowRad === undefined) continue;
      const sprite = this.sprites.get(vessel.id);
      if (!sprite || !sprite.lit.visible || !sprite.container.visible || !sprite.assembly) continue;
      let fx = this.fx.get(vessel.id);
      // The renderer's own check can turn the shader off after the quads exist (2026-12-17): then drop them for the shapes.
      if (fx?.shader && !flowShaderAvailable()) {
        fx.shader.glow.destroy();
        fx.shader.rim.destroy();
        fx.shader.aero.destroy();
        fx.shader = null;
        reportFlowPath(false);
      }
      if (!fx) {
        // 2026-12-17: with the flow shader, a quad per layer draws the envelope, rim, halo, vapor and shock from the real
        // silhouette, under the shapes (rays and sparks); without it the shapes draw everything.
        const shader = flowShaderAvailable() ? { glow: new FlowFxQuad('glow'), rim: new FlowFxQuad('rim'), aero: new FlowFxQuad('aero') } : null;
        reportFlowPath(shader !== null);
        if (shader) {
          this.plasmaLayer.addChild(shader.glow.container);
          this.plasmaCore.addChild(shader.rim.container);
          this.aeroSharp.addChild(shader.aero.container);
        }
        fx = { glow: new Graphics(), core: new Graphics(), aero: new Graphics(), shader };
        this.plasmaLayer.addChild(fx.glow);
        this.plasmaCore.addChild(fx.core);
        this.aeroLayer.addChild(fx.aero);
        this.fx.set(vessel.id, fx);
      }
      seen.add(vessel.id);
      fx.glow.clear();
      fx.core.clear();
      fx.aero.clear();
      // Strengths eased by the fade tracker (Gemini wave 3, job 3-1): out of the air they fade over about a second, keeping the
      // last flow direction and Mach so the shape holds still while it goes.
      const inAir = vessel.mach !== undefined && vessel.dynamicPressurePa !== undefined && !vessel.debris && (vessel.dynamicPressurePa > 0 || vessel.pressureFraction > 0);
      const heldReentry = this.lastReentry.get(vessel.id) ?? 0;
      const wanted = inAir ? aeroTargets(vessel.mach!, vessel.dynamicPressurePa!, vessel.pressureFraction, heldReentry) : { vapor: 0, shock: 0, streaks: 0 };
      // How fierce: the heat model's glow, or the ram heating of thick air at high speed (density × speed³), whichever is more.
      // No hard cut-offs: speed fades the effect in between 600 and 1,100 m/s, and the hull's heat lights only the air there is.
      const plasmaTarget = reentryTarget(vessel.heatGlow ?? 0, vessel.pressureFraction, vessel.airSpeedMS ?? 0, vessel.dynamicPressurePa ?? 0);
      const airFlow = { x: Math.cos(vessel.airflowRad), y: Math.sin(vessel.airflowRad) };
      const nowS = performance.now() / 1000;
      const fade = this.flowFade.sample(vessel.id, { reentry: plasmaTarget, ...wanted }, nowS, inAir || plasmaTarget > 0 ? airFlow : null);
      this.lastReentry.set(vessel.id, fade.reentry);
      if (inAir) this.lastMach.set(vessel.id, vessel.mach!);
      const flow = fade.flow ?? airFlow;
      const centre = { x: vessel.r.x - frame.camera.focus.x, y: vessel.r.y - frame.camera.focus.y };
      const rotation = flowRotation(flow);
      for (const g of [fx.glow, fx.core, fx.aero]) {
        g.position.set(centre.x, centre.y);
        g.rotation = rotation;
      }
      if (fx.shader) {
        for (const q of [fx.shader.glow, fx.shader.rim, fx.shader.aero]) {
          q.container.position.set(centre.x, centre.y);
          q.container.rotation = rotation;
          q.visible = false;
        }
      }
      // The real silhouette's rows across the flow, turned exactly as the vessel lies (no easing, so the shader's rim stays on
      // the hull): drawing frame to flow frame is a turn by angle − flow angle + 90°.
      // 2026-12-17 (sixth round): with them, the smooth face curve (flowProfile.ts), found exactly from every edge of the outline,
      // so it moves continuously as the craft turns; the shock and the plasma sheath are built from it.
      let rows: FlowRows | null | undefined;
      const silhouetteRows = (): FlowRows | null => {
        if (rows === undefined) {
          rows = null;
          if (fx.shader) {
            const quads = silhouetteQuads(sprite.assembly!);
            const turn = vessel.angleRad - Math.atan2(flow.y, flow.x) + Math.PI / 2;
            rows = flowRows(quads, turn, vessel.comAcrossM, -vessel.comM, this.rowsScratch);
            const radius = silhouetteRadius(quads, vessel.comAcrossM, -vessel.comM);
            if (rows && !faceCurve(quads, turn, vessel.comAcrossM, -vessel.comM, radius, this.curveScratch.face)) rows = null;
          }
        }
        return rows;
      };
      // 2026-12-17: the outline in the flow frame is eased over about 0.1 s (`outlineEase.ts`), and every piece hangs from one
      // geometry worked out from it, so a turn moves the effects smoothly and together.
      const sizeM = Math.max(2, sprite.heightM * 0.5);
      const shape = (): { shape: FlowShape; geometry: FlowGeometry | null } => {
        const target = flowShape(placeOutline(vesselOutline(sprite.assembly!), centre, vessel.angleRad, vessel.comAcrossM, vessel.comM), centre, flow, sizeM);
        const eased = flowShapeOf(this.outlineEase.sample(vessel.id, target.points, nowS), sizeM);
        return { shape: eased, geometry: flowGeometry(eased) };
      };
      let placed: { shape: FlowShape; geometry: FlowGeometry | null } | null = null;
      // Mach and aero effects; weaker while re-entry takes over.
      const { vapor, shock, streaks } = fade;
      if (!vessel.debris && vapor + shock + streaks > 0.005) {
        placed ??= shape();
        // 2026-12-17 (third round): the effects move on wall-clock time, so they change smoothly at any time warp and frame rate.
        const aeroFx = { mach: this.lastMach.get(vessel.id) ?? vessel.mach ?? 1, vapor, shock, streaks, timeS: nowS, flicker: this.flicker, seed: vessel.id.length * 2.11 };
        const silhouette = silhouetteRows();
        // With the shader, the air streaks are a smooth texture in it; the separate streak lines started from the outline's hull
        // and floated in the gaps beside boosters.
        if (fx.shader && silhouette && placed.geometry) drawAeroShader(fx.shader.aero, silhouette, this.curveScratch, placed.shape, placed.geometry, aeroFx);
        else drawAeroFx(fx.aero, placed.shape, aeroFx, placed.geometry);
      }
      const strength = fade.reentry;
      if (strength > 0.02) this.plasmaGlow.set(vessel.id, { strength, flowX: flow.x, flowY: flow.y });
      else this.plasmaGlow.delete(vessel.id);
      if (strength < 0.004) continue;
      placed ??= shape();
      const reentryFx = { strength, timeS: nowS, flicker: this.flicker, seed: vessel.id.length * 1.37 };
      const silhouette = silhouetteRows();
      // With the shader, the plasma streaming back is a smooth texture in it, in place of the rays and sparks, which started from
      // the outline's hull (so they floated beside boosters) and came and went one by one.
      if (fx.shader && silhouette && placed.geometry) drawReentryShader(fx.shader.glow, fx.shader.rim, silhouette, this.curveScratch, placed.shape, reentryFx);
      else drawReentryFx(fx.glow, fx.core, placed.shape, reentryFx, placed.geometry);
    }
    this.flowFade.prune(seen);
    this.outlineEase.prune(seen);
    for (const id of this.lastMach.keys()) if (!seen.has(id)) this.lastMach.delete(id);
    for (const id of this.lastReentry.keys()) if (!seen.has(id)) this.lastReentry.delete(id);
    for (const id of this.plasmaGlow.keys()) if (!seen.has(id)) this.plasmaGlow.delete(id);
    for (const [id, fx] of this.fx) {
      if (seen.has(id)) continue;
      fx.glow.destroy();
      fx.core.destroy();
      fx.aero.destroy();
      fx.shader?.glow.destroy();
      fx.shader?.rim.destroy();
      fx.shader?.aero.destroy();
      this.fx.delete(id);
    }
  }


  /** Eased aero strengths by key (2026-12-01): rising with time constant `upS`, falling with `downS`, in real time. */
  private readonly aeroEase = new Map<string, { value: number; atMs: number }>();
  private eased(key: string, target: number, upS: number, downS: number): number {
    const now = performance.now();
    const last = this.aeroEase.get(key);
    const dt = last ? Math.min(0.25, Math.max(0, (now - last.atMs) / 1000)) : 0;
    const from = last?.value ?? 0;
    const value = from + (target - from) * (1 - Math.exp(-dt / (target > from ? upS : downS)));
    this.aeroEase.set(key, { value, atMs: now });
    return value;
  }

  /** Heat bars (2026-12-01), in screen space beside each hot part of the flown vessel, as in KSP. */
  private readonly heatBars = new Graphics();

  /**
   * A bar beside every part of the flown vessel that is past half its heat limit: amber, then orange, then red near the limit.
   * Each fades in over a fraction of a second and out over about one as the part cools, so bars never flicker on and off.
   */
  private drawHeatBars(frame: FlightFrame): void {
    const g = this.heatBars.clear();
    if (!this.heatBars.parent) this.labelLayer.addChild(this.heatBars);
    const WIDTH = 36;
    const HEIGHT = 6;
    for (const vessel of frame.vessels) {
      const heat = vessel.partHeat;
      if (!heat) continue;
      for (const part of vessel.assembly.allParts) {
        const fraction = heat[part.instanceId] ?? 0;
        const key = `h:${vessel.id}:${part.instanceId}`;
        const shown = this.eased(key, smoothstep(0.45, 0.55, fraction), 0.15, 0.8);
        if (shown < 0.02) continue;
        // The part's two side edges on screen: the bar goes past the one further right.
        const x = -part.acrossM;
        const [left, right] = placeOutline([{ x: x - part.diameterM / 2, y: part.centreM }, { x: x + part.diameterM / 2, y: part.centreM }], vessel.r, vessel.angleRad, vessel.comAcrossM, vessel.comM).map((point) => worldToScreen(frame.camera, point));
        const edge = left!.x > right!.x ? left! : right!;
        const bx = Math.round(edge.x + 10);
        const by = Math.round(edge.y - HEIGHT / 2);
        const level = Math.min(1, fraction);
        const color = level > 0.85 ? 0xff3b2f : level > 0.7 ? 0xff8a1f : 0xffc23a;
        g.roundRect(bx - 1, by - 1, WIDTH + 2, HEIGHT + 2, 2).fill({ color: 0x0b0e14, alpha: 0.75 * shown });
        g.rect(bx, by, WIDTH * level, HEIGHT).fill({ color, alpha: shown });
        // A tick at the limit's three quarters, and a pulse when almost gone.
        g.rect(bx + WIDTH * 0.75, by, 1, HEIGHT).fill({ color: 0xffffff, alpha: 0.35 * shown });
        if (level > 0.9 && this.flicker) g.roundRect(bx - 1, by - 1, WIDTH + 2, HEIGHT + 2, 2).stroke({ color: 0xff3b2f, width: 1, alpha: shown * (0.5 + 0.5 * Math.sin(performance.now() / 120)) });
      }
    }
  }

  private readonly highlights = new Graphics();

  /** An outline round each part the staging list points at, so the player sees which part an icon is. */
  private drawHighlights(frame: FlightFrame): void {
    const g = this.highlights.clear();
    if (!this.highlights.parent) this.labelLayer.addChild(this.highlights);
    const ids = frame.highlightPartIds;
    if (!ids || ids.length === 0) return;
    for (const vessel of frame.vessels) {
      if (vessel.id !== frame.highlightVesselId) continue;
      for (const part of vessel.assembly.allParts) {
        if (!ids.includes(part.instanceId)) continue;
        const x = -part.acrossM;
        const halfAcross = acrossSpanM(part) / 2;
        const top = part.bottomM + alongSpanM(part);
        const corners = placeOutline(
          [{ x: x - halfAcross, y: part.bottomM }, { x: x + halfAcross, y: part.bottomM }, { x: x + halfAcross, y: top }, { x: x - halfAcross, y: top }],
          vessel.r, vessel.angleRad, vessel.comAcrossM, vessel.comM,
        ).map((point) => worldToScreen(frame.camera, point));
        g.poly(corners.flatMap((p) => [p.x, p.y])).fill({ color: 0x7ff0ff, alpha: 0.18 }).stroke({ color: 0x7ff0ff, width: 2, alpha: 0.95 });
      }
    }
  }

  /** Re-entry and aero strengths per vessel, eased and faded out after the air (Gemini wave 3, job 3-1). */
  private readonly flowFade = new FlowFadeTracker();
  private readonly outlineEase = new OutlineEase();
  /** Each vessel's re-entry strength as last drawn (aero effects weaken under it) and its last Mach in the air. */
  private readonly lastReentry = new Map<string, number>();
  private readonly lastMach = new Map<string, number>();

  /** Applies the graphics settings: how many stars, and whether flames flicker and explosions flash. */
  setOptions(quality: 'low' | 'medium' | 'high', reducedFlashing: boolean): void {
    this.stars.setDensity(quality);
    this.flicker = !reducedFlashing && quality !== 'low';
    this.explosions.reducedFlashing = reducedFlashing;
    this.quality = quality;
    this.particles.setCap(particleCap(quality, reducedFlashing));
  }

  /**
   * 2026-12-13 (the user: "there should be an effect when they get crushed"): a part crushed by a gas giant's air, at `at`
   * (body-centred, non-rotating, m), `sizeM` across. Drawn on the next frame: the part's grey hull caving in on itself,
   * a ring of dust and vapour drawn inward, then fragments and a puff of spilled propellant thrown out.
   */
  crush(at: Vec2, sizeM: number): void {
    this.pendingCrushes.push({ at, sizeM });
  }

  private readonly pendingCrushes: { readonly at: Vec2; readonly sizeM: number }[] = [];

  private emitCrushes(bodyRotationRad: number): void {
    const cos = Math.cos(-bodyRotationRad);
    const sin = Math.sin(-bodyRotationRad);
    for (const { at, sizeM } of this.pendingCrushes.splice(0)) {
      if (this.particles.capacity === 0) continue;
      const x = at.x * cos - at.y * sin;
      const y = at.x * sin + at.y * cos;
      const s = Math.max(1, sizeM);
      // The hull caving in: a large grey blob that shrinks fast.
      this.particles.emit({ x, y, vx: 0, vy: 0, lifeS: 0.35, startSizeM: s * 1.1, endSizeM: s * 0.15, startColor: 0xb8bcc4, endColor: 0x3a3c42, alpha: 0.9 });
      for (let i = 0; i < 10; i += 1) {
        const a = (i / 10) * Math.PI * 2 + 0.3;
        // Dust drawn inward from all round the part...
        this.particles.emit({ x: x + Math.cos(a) * s, y: y + Math.sin(a) * s, vx: -Math.cos(a) * s * 3, vy: -Math.sin(a) * s * 3, lifeS: 0.3, startSizeM: s * 0.35, endSizeM: s * 0.1, startColor: 0xd8d4cc, endColor: 0x8a8a90, alpha: 0.6 });
        // ...then fragments of hull thrown out.
        const speed = s * (1.5 + ((i * 37) % 7) / 4);
        this.particles.emit({ x, y, vx: Math.cos(a + 0.2) * speed, vy: Math.sin(a + 0.2) * speed, lifeS: 1.1, startSizeM: s * 0.12, endSizeM: s * 0.06, startColor: 0x9a9ea6, endColor: 0x2a2c30, alpha: 0.95 });
      }
      // Spilled propellant flashing to vapour.
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2;
        this.particles.emit({ x, y, vx: Math.cos(a) * s * 0.8, vy: Math.sin(a) * s * 0.8, lifeS: 1.6, startSizeM: s * 0.4, endSizeM: s * 2.2, startColor: 0xf2efe8, endColor: 0x9a9890, alpha: 0.5 });
      }
    }
  }

  /** Starts an explosion on the ground at a body-fixed longitude. */
  explode(longitudeRad: number, timeS: number, sizeM: number, at?: Vec2): void {
    this.explosions.add(longitudeRad, timeS, sizeM, at);
  }

  /** Milestone A (A10): a trap's blast at `at` (relative to the body's center), out to `radiusM`. */
  blast(at: Vec2, timeS: number, radiusM: number): void {
    this.explosions.blast(at, timeS, radiusM);
  }

  /** Removes effects left over from a world that has been replaced. */
  clearEffects(): void {
    this.explosions.clear();
    this.groundGlow.clear();
    this.plasmaGlow.clear();
    this.particles.clear();
    this.emitters.reset();
  }

  /**
   * The colours of a vessel's light (2026-12-12, realistic lighting): the sun warmer the lower it stands in the air over the vessel;
   * the ambient tinted by the sky above and by the sunlit world below; and a red-hot hull glowing by itself, so it shows in shadow too.
   */
  private lightColours(sprite: VesselSprite, vessel: FrameVessel, frame: FlightFrame): void {
    const dist = Math.hypot(vessel.r.x, vessel.r.y) || 1;
    const upX = vessel.r.x / dist;
    const upY = vessel.r.y / dist;
    const sinElevation = vessel.sunRad === undefined ? 1 : upX * Math.cos(vessel.sunRad) + upY * Math.sin(vessel.sunRad);
    const sun = sunColor(sinElevation, vessel.pressureFraction);
    // Milestone N: a cooler star's light is warmer (Halcyon's tint is exactly white, so nothing changes there).
    const tint = frame.starLightTint;
    sprite.lighting.setSunColor(tint ? [sun[0] * tint[0], sun[1] * tint[1], sun[2] * tint[2]] : sun);
    const altitudeM = dist - frame.body.radiusM;
    const near = 1 - Math.min(1, Math.max(0, altitudeM / (frame.body.radiusM * 0.6)));
    const daylight = sprite.sun * smoothstep(-0.08, 0.25, sinElevation);
    const { up, down } = ambientColors(AMBIENT, this.skyHue, this.groundHue, daylight, vessel.pressureFraction, near);
    // "Up" (away from the world) in the drawing's frame: the world's up turned back by the drawing's turn.
    const rot = -(vessel.angleRad - Math.PI / 2);
    sprite.lighting.setAmbient(up, down, [upX * Math.cos(rot) - upY * Math.sin(rot), upX * Math.sin(rot) + upY * Math.cos(rot)]);
    const glow = Math.min(1, Math.max(0, (vessel.heatGlow ?? 0) * 1.5));
    sprite.lighting.setGlow(0.65 * smoothstep(0.25, 1, glow));
  }

  /** One plume per burning engine, each at its own nozzle; plumes of engines that stopped are removed. */
  private updatePlumes(sprite: VesselSprite, vessel: FrameVessel, frame: FlightFrame): void {
    const sources = sprite.assembly && vessel.engines.length > 0 ? plumeSources(sprite.assembly, vessel.engines) : [];
    // 2026-12-13: each flame eases toward its engine's output; a cut one lets go of its nozzle and fades (`plumeEase.ts`).
    const nowMs = performance.now();
    const dtS = sprite.plumeClockMs === null ? 0 : (nowMs - sprite.plumeClockMs) / 1000;
    sprite.plumeClockMs = nowMs;
    const burningNow = new Map(sources.map((source) => [source.id, source]));
    const stillHere = new Set((sprite.assembly?.allParts ?? []).map((part) => part.instanceId));
    const drawn: { source: PlumeSource; ease: PlumeEase }[] = [];
    for (const id of new Set([...sprite.plumeEase.keys(), ...burningNow.keys()])) {
      const current = burningNow.get(id);
      const before = sprite.plumeEase.get(id);
      // An engine that left the vessel (staged away) takes its flame with it.
      if (!current && !stillHere.has(id)) {
        sprite.plumeEase.delete(id);
        continue;
      }
      const source = current ?? before!.source;
      const ease = stepPlumeEase(before?.ease, current?.output ?? 0, dtS);
      if (!current && !plumeVisible(ease)) {
        sprite.plumeEase.delete(id);
        continue;
      }
      sprite.plumeEase.set(id, { ease, source });
      if (ease.shown > 1e-3) drawn.push({ source, ease });
    }
    // The light follows the flame as drawn.
    sprite.sources = drawn.map(({ source, ease }) => ({ ...source, output: ease.shown * (1 - ease.detach) }));
    const lit = new Set<string>();
    drawn.forEach(({ source, ease }, index) => {
      lit.add(source.id);
      let plume = sprite.plumes.get(source.id);
      if (!plume) {
        plume = new Graphics();
        sprite.plumes.set(source.id, plume);
        sprite.plumeLayer.addChild(plume);
        // Milestone LF: a blurred, additive copy behind each flame makes it glow.
        if (this.quality !== 'low') {
          const glow = new Graphics();
          glow.blendMode = 'add';
          glow.filters = [new BlurFilter({ strength: 6, quality: 2, resolution: 'inherit' })];
          glow.alpha = 0.65;
          glow.label = 'glow';
          plume.addChild(glow);
        }
      }
      plume.position.set(source.x, source.y);
      // A turned engine's flame points toward the nose (the drawing's flames point toward its tail).
      plume.rotation = (source.turnRad ?? (source.up ? Math.PI : 0)) + (sprite.bells.get(source.id)?.swingRad ?? 0);
      drawPlume(plume, {
        output: ease.shown,
        detach: ease.detach,
        vacuum: 1 - Math.min(1, vessel.pressureFraction),
        nozzleWidthM: source.nozzleWidthM,
        // Each engine's flame flickers out of step with the others.
        timeS: frame.timeS + index * 0.37,
        clearanceM: source.up ? Infinity : nozzleClearanceM(vessel, frame.body.radiusM, source.x, source.y),
        flicker: this.flicker,
        diamonds: this.quality === 'high',
        fusion: source.fusion,
        spool: source.spool,
        electric: source.electric,
        beamCore: source.beamCore,
      });
      // An engine fired against the ground leaves a scorch mark there (Milestone LF).
      if (!source.up && source.output > 0.3 && nozzleClearanceM(vessel, frame.body.radiusM, source.x, source.y) < source.nozzleWidthM * 3) {
        this.explosions.scorch(Math.atan2(vessel.r.y, vessel.r.x) - frame.bodyRotationRad, source.nozzleWidthM * 4, frame.body.radiusM);
      }
      const glow = plume.children[0] as Graphics | undefined;
      if (glow) {
        drawPlume(glow, {
          output: ease.shown,
          detach: ease.detach,
          vacuum: 1 - Math.min(1, vessel.pressureFraction),
          nozzleWidthM: source.nozzleWidthM * 1.6,
          timeS: frame.timeS + index * 0.37,
          clearanceM: source.up ? Infinity : nozzleClearanceM(vessel, frame.body.radiusM, source.x, source.y),
          flicker: this.flicker,
          fusion: source.fusion,
          spool: source.spool,
          electric: source.electric,
          beamCore: source.beamCore,
        });
      }
    });
    this.emit(sprite, vessel, sources, frame);
    for (const [id, plume] of sprite.plumes) {
      if (lit.has(id)) continue;
      plume.destroy({ children: true });
      sprite.plumes.delete(id);
    }
  }

  /**
   * Debris the sim has removed (out of range in air) leaves a burst of smoke and sparks where it last was, sized by the stage,
   * so it does not just vanish. Goes through the one particle layer, so the cap and reduced flashing apply (cap 0: nothing).
   */
  private removalBurst(at: Vec2, heightM: number, frame: FlightFrame): void {
    if (this.particles.capacity === 0) return;
    const cos = Math.cos(-frame.bodyRotationRad);
    const sin = Math.sin(-frame.bodyRotationRad);
    const x = at.x * cos - at.y * sin;
    const y = at.x * sin + at.y * cos;
    const size = Math.max(heightM * 1.5, 12);
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2;
      const speed = size * (0.6 + 0.4 * ((i * 37) % 5) / 5);
      this.particles.emit({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, lifeS: 1.6, startSizeM: size * 0.5, endSizeM: size * 1.8, startColor: 0xffc070, endColor: 0x8a8a90, alpha: 0.7 });
    }
  }

  /** Makes one graphic for each gimbal nozzle the hull leaves out, drawn at rest. */
  private rebuildBells(sprite: VesselSprite, assembly: Assembly): void {
    for (const { g } of sprite.bells.values()) g.destroy();
    sprite.bells.clear();
    for (const part of swingingEngines(assembly)) {
      const g = new Graphics();
      sprite.bellLayer.addChild(g);
      sprite.bells.set(part.instanceId, { g, part, swingRad: Number.NaN });
    }
  }

  /** Turns each gimbal nozzle against the steering, smoothly: the nozzle swings the way the exhaust must go to turn the vessel. */
  private swingBells(sprite: VesselSprite, vessel: FrameVessel): void {
    const target = Math.max(-1, Math.min(1, vessel.gimbalCommand ?? 0));
    const dtS = this.particleDtS > 0 ? this.particleDtS : 0;
    sprite.gimbal += (target - sprite.gimbal) * (1 - Math.exp(-14 * dtS));
    for (const bell of sprite.bells.values()) {
      const part = bell.part;
      const limitRad = ((part.def.engine?.gimbalDeg ?? 0) * Math.PI) / 180;
      // The burning engine swings against the turn: exhaust to the left turns the vessel counter-clockwise.
      const burning = vessel.engines.some((engine) => engine.id === part.instanceId && engine.output > 0);
      const swingRad = burning ? -sprite.gimbal * limitRad : 0;
      if (Math.abs(swingRad - bell.swingRad) < 0.002) continue;
      bell.swingRad = swingRad;
      bell.g.clear();
      withTier(sprite.tier, () => drawBell(smoothPen(bell.g), engineKind(part.def), drawnX(part), part.bottomM, part.heightM, part.diameterM, swingRad));
    }
  }

  /** Smoke and RCS jets for a vessel, skipped when it is far off screen or time is not running. */
  private emit(sprite: VesselSprite, vessel: FrameVessel, sources: readonly PlumeSource[], frame: FlightFrame): void {
    const dtS = this.particleDtS;
    if (dtS <= 0 || this.particles.capacity === 0 || !sprite.assembly) return;
    const offX = vessel.r.x - frame.camera.focus.x;
    const offY = vessel.r.y - frame.camera.focus.y;
    if (Math.hypot(offX, offY) > viewRadiusM(frame.camera) * 1.2 + sprite.heightM) return;
    const body = frame.body;
    if (sources.length > 0) {
      this.emitters.smoke(this.particles, vessel, sources, vessel.pressureFraction, this.quality, (source) => nozzleClearanceM(vessel, body.radiusM, source.x, source.y), frame.bodyRotationRad, dtS);
    }
    if (vessel.rcs && (vessel.rcs.along !== 0 || vessel.rcs.across !== 0 || vessel.rcs.steer !== 0)) {
      this.emitters.rcs(this.particles, vessel, sprite.assembly, vessel.rcs, dtS);
    }
  }

  private updateVessels(frame: FlightFrame): void {
    const seen = new Set<string>();
    for (const vessel of frame.vessels) {
      seen.add(vessel.id);
      let sprite = this.sprites.get(vessel.id);
      if (!sprite) {
        const container = new Container();
        const hull = new Graphics();
        const plumeLayer = new Container();
        const marker = new Graphics();
        const parachute = new Graphics();
        drawMarker(marker);
        const bellLayer = new Container();
        const lit = new Container();
        lit.addChild(hull, bellLayer);
        const lighting = new PartLightingFilter();
        if (import.meta.env.DEV) {
          // The dev build keeps the latest few, for `__dhLights[i].debug = 1`.
          const list = ((window as unknown as { __dhLights?: PartLightingFilter[] }).__dhLights ??= []);
          list.push(lighting);
          if (list.length > 16) list.shift();
        }
        lit.filters = [lighting];
        const emission = new Graphics();
        container.addChild(parachute, plumeLayer, lit, emission, marker);
        this.vesselLayer.addChild(container);
        sprite = { container, lit, emission, sources: [], lighting, sun: 1, hull, plumeLayer, plumes: new Map(), plumeEase: new Map(), plumeClockMs: null, parachute, bellLayer, bells: new Map(), gimbal: 0, lastR: null, debris: false, marker, blueprint: null, assembly: null, legsOut: -1, legsKey: '', panelsKey: '', inflation: new InflationTracker(), inflating: false, tier: 2, heightM: 0 };
        // A sphere already inflated when first seen (a load, a vessel coming into view) is drawn settled; only a change seen later animates.
        sprite.inflation.seedSettled(vessel.assembly, performance.now() / 1000);
        this.sprites.set(vessel.id, sprite);
      }
      // Redrawn when the parts change (a stage drops, a partner docks or undocks) or the legs move.
      // The glow changes smoothly (2026-12-12); the hull is redrawn only when a glowing colour moves by at least one shade.
      const radiatorTempK = vessel.radiatorTempK ?? 0;
      const glows = radiatorGlows(radiatorTempK);
      const glowKey = glows ? `${radiatorGlowColor(radiatorTempK)}|${radiatorTubeColor(radiatorTempK)}|${Math.round(glowWeight(radiatorTempK * 1.06) * 255)}` : 'cool';
      const panelsKey = vessel.panels ? `${JSON.stringify(vessel.panels)}|${glowKey}` : '';
      const tier = tierFor(frame.camera.zoom);
      const inflationStep = sprite.inflation.sample(vessel.assembly, performance.now() / 1000);
      // Struts pushed in by the ground (2026-12-12), kept to centimetres so the hull is redrawn only as they visibly move.
      const legsKey = vessel.legCompression ? Object.entries(vessel.legCompression).map(([id, m]) => `${id}:${Math.round(m * 100)}`).join(',') : '';
      if (sprite.assembly !== vessel.assembly || sprite.legsOut !== vessel.legsOut || sprite.legsKey !== legsKey || sprite.panelsKey !== panelsKey || sprite.tier !== tier || inflationStep.animating || sprite.inflating) {
        sprite.inflating = inflationStep.animating;
        sprite.assembly = vessel.assembly;
        sprite.tier = tier;
        drawVessel(sprite.hull, vessel.assembly, vessel.legsOut, true, vessel.panels ?? {}, tier, inflationStep.inflations, radiatorTempK, vessel.legCompression ?? {});
        // Hot radiator panels glow by themselves: the same drawing, keeping only what glows, in the light they give off, over the
        // lit hull (2026-12-12).
        const glowing = glows && vessel.assembly.allParts.some((part) => part.def.radiator && (vessel.panels?.[part.instanceId] ?? 0) > 0);
        if (glowing) {
          sprite.emission.clear();
          withEmissionPass(() => drawVessel(emissionPen(sprite!.emission), vessel.assembly, vessel.legsOut, true, vessel.panels ?? {}, tier, inflationStep.inflations, radiatorTempK, vessel.legCompression ?? {}));
        } else sprite.emission.clear();
        // Self-lit, it shows its glow even in shadow; it fades in with the glow (led by the hotter tubes), with no step.
        sprite.emission.alpha = 0.9 * glowWeight(radiatorTempK * 1.06);
        sprite.panelsKey = panelsKey;
        sprite.lighting.setShapes(litShapes(vessel.assembly, true));
        this.rebuildBells(sprite, vessel.assembly);
        sprite.heightM = vessel.assembly.heightM;
        sprite.blueprint = vessel.blueprint;
        sprite.legsOut = vessel.legsOut;
        sprite.legsKey = legsKey;
      }

      sprite.lastR = vessel.r;
      sprite.debris = vessel.debris === true;
      // Milestone LF: a vessel wholly off screen is not drawn at all, so it pays for no lighting or glow pass.
      const offScreen = Math.hypot(vessel.r.x - frame.camera.focus.x, vessel.r.y - frame.camera.focus.y) - sprite.heightM * 3 > viewRadiusM(frame.camera) * 1.1;
      sprite.container.visible = !offScreen;
      if (offScreen) continue;
      // 2026-12-16: the vessel gives way to its marker by its drawn size (an open parachute counts), cross-fading.
      const shown = vesselShown(drawnExtentM(sprite.heightM, vessel.parachute) * frame.camera.zoom);
      const tiny = shown <= 0;
      sprite.hull.tint = heatTint(vessel.heatGlow ?? 0, vessel.scorch ?? 0);
      sprite.bellLayer.tint = sprite.hull.tint;
      this.swingBells(sprite, vessel);
      sprite.hull.visible = !tiny;
      sprite.bellLayer.visible = !tiny;
      sprite.plumeLayer.visible = !tiny;
      sprite.marker.visible = shown < 1;
      sprite.marker.alpha = 1 - shown;
      sprite.marker.scale.set(1 / frame.camera.zoom);
      sprite.lit.alpha = shown;
      sprite.plumeLayer.alpha = shown;
      sprite.parachute.alpha = shown;

      sprite.container.position.set(vessel.r.x - frame.camera.focus.x, vessel.r.y - frame.camera.focus.y);
      // The drawing's +y is the nose; the nose points along angleRad.
      sprite.container.rotation = vessel.angleRad - Math.PI / 2;
      // The drawing's origin is the base of the core; the vessel's position is its centre of mass,
      // drawn at (−comAcrossM, comM) since the sim's left is the drawing's −x.
      sprite.lit.position.set(vessel.comAcrossM, -vessel.comM);
      sprite.emission.position.set(vessel.comAcrossM, -vessel.comM);
      sprite.emission.visible = !tiny;
      sprite.plumeLayer.position.set(vessel.comAcrossM, -vessel.comM);
      // Lighting (Milestone LF): the sun's direction in the drawing's own frame, and sunlight eased toward lit or shadow.
      const sunTarget = vessel.sunlit === false ? 0 : 1;
      sprite.sun = this.particleDtS === 0 ? sunTarget : sprite.sun + (sunTarget - sprite.sun) * Math.min(1, this.particleDtS * 2.5);
      sprite.lit.visible = !tiny;
      if (!tiny) {
        // The dev build can turn the sun by `window.__dhSunOffset` radians, to check the lighting follows it.
        const offset = import.meta.env.DEV ? ((window as unknown as { __dhSunOffset?: number }).__dhSunOffset ?? 0) : 0;
        sprite.lighting.setLight(sprite.lit, lightInDrawing((vessel.sunRad ?? Math.PI / 2 + vessel.angleRad + 0.6) + offset, vessel.angleRad), sprite.sun);
        this.lightColours(sprite, vessel, frame);
      }
      // The parachute hangs from the nose and trails away from the oncoming air.
      sprite.parachute.visible = !tiny && vessel.parachute !== null;
      if (vessel.parachute) {
        sprite.parachute.position.set(vessel.comAcrossM, sprite.heightM - vessel.comM);
        // Milestone LF: a slow sway under the canopy.
        const sway = this.flicker ? Math.sin(frame.timeS * 1.1 + sprite.heightM) * 0.06 * vessel.parachute.open : 0;
        sprite.parachute.rotation = vessel.parachute.trailRad - vessel.angleRad + sway;
        drawParachute(sprite.parachute, vessel.parachute.dragAreaM2, vessel.parachute.open, frame.timeS);
      }

      this.updatePlumes(sprite, vessel, frame);
    }

    for (const [id, sprite] of this.sprites) {
      if (seen.has(id)) continue;
      if (sprite.debris && sprite.lastR) this.removalBurst(sprite.lastR, sprite.heightM, frame);
      sprite.lighting.destroy();
      sprite.container.destroy({ children: true });
      this.sprites.delete(id);
    }

    // Names of the other vessels, drawn in screen space so they stay level and the same size.
    for (const vessel of frame.vessels) {
      let label = this.labels.get(vessel.id);
      if (!vessel.label) {
        if (label) label.visible = false;
        continue;
      }
      if (!label) {
        label = new Text({ text: '', style: { fontFamily: 'system-ui, -apple-system, sans-serif', fontSize: 12, fill: 0xd7dde8 } });
        label.anchor.set(0.5, 1);
        this.labels.set(vessel.id, label);
        this.labelLayer.addChild(label);
      }
      if (label.text !== vessel.label) label.text = vessel.label;
      const at = worldToScreen(frame.camera, vessel.r);
      label.position.set(Math.round(at.x), Math.round(at.y - 18));
      label.visible = true;
    }
    for (const [id, label] of this.labels) {
      if (seen.has(id)) continue;
      label.destroy();
      this.labels.delete(id);
    }
  }
}

/** 0 below `a`, 1 above `b`, and a smooth S between. */
function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

let reportedFlowPath: boolean | null = null;
/**
 * Says once in the browser console which way the flow effects are drawn (2026-12-17), so a test on the live site can tell:
 * "Flow effects: shader" or "Flow effects: shapes". A later fallback prints its own warning from flowShader.ts.
 */
function reportFlowPath(shader: boolean): void {
  if (reportedFlowPath === shader) return;
  reportedFlowPath = shader;
  console.info(shader ? 'Flow effects: shader (drawn from the real outline)' : 'Flow effects: shapes (the flow shader is off or could not run)');
}

type FlowCurves = { face: FlowCurve; shock: FlowCurve; sheath: FlowCurve };

/** Widens [lo, hi] so it fills the middle three quarters of the result: the shader fades the outer eighth on each side. */
function roomy(lo: number, hi: number): [number, number] {
  const grow = (hi - lo) / 6;
  return [lo - grow, hi + grow];
}

/**
 * The re-entry envelope, halo and rim through the flow shader (2026-12-17), at the same sizes as the shapes would have. Each quad
 * covers well past everything it draws and fades out before its edges (sixth round), so no straight cut-off can show.
 */
function drawReentryShader(glow: FlowFxQuad, rim: FlowFxQuad, rows: FlowRows, curves: FlowCurves, shape: FlowShape, fx: { strength: number; timeS: number; flicker: boolean; seed: number }): void {
  const look = reentrySizes(shape, fx);
  if (look.s <= 0.003) return;
  const halfW = Math.max(0.2, (rows.yMax - rows.yMin) / 2);
  const midY = (rows.yMax + rows.yMin) / 2;
  const pad = 0.05 * shape.sizeM + 0.2;
  const radius = curves.face.half / 1.08;
  // The sheath: the envelope's edge, opening from the face at the envelope's flare and standing the lead (plus half a rim) ahead.
  const L = Math.max(look.length, 0.1);
  const flare = Math.max(0.05, 0.1 + ((look.spread - 1) * halfW) / (0.35 * L));
  const r0 = look.lead + 0.5 * look.thick;
  curves.sheath.half = curves.face.half + look.spread * halfW + r0;
  softCones(curves.face.v, curves.face.half, curves.sheath, 1 / flare, 0.2 * radius, 0.03 * radius, r0);
  for (const q of [glow, rim]) {
    q.setRows(rows);
    q.setCurves(curves.face, null, curves.sheath);
    q.setReentry(look.fade * look.bright, look.length, look.spread, look.lead, look.thick, look.colorShift, look.shimmer);
    q.setAnim(fx.timeS, fx.flicker ? 1 : 0, fx.seed);
    q.visible = true;
  }
  const faceMin = curveRange(curves.face).min;
  const reach = 3 * look.thick + pad;
  const across = halfW * look.spread + pad;
  const [gx0, gx1] = roomy(Math.min(faceMin, curveRange(curves.sheath).min) - reach, Math.max(rows.frontMin + look.length, rows.backMax + reach));
  const [gy0, gy1] = roomy(Math.min(midY - across, rows.yMin - reach), Math.max(midY + across, rows.yMax + reach));
  glow.setDomain(gx0, gy0, gx1, gy1);
  const rimReach = 1.5 * look.thick + pad;
  const [rx0, rx1] = roomy(faceMin - rimReach, rows.backMax + rimReach);
  const [ry0, ry1] = roomy(rows.yMin - rimReach, rows.yMax + rimReach);
  rim.setDomain(rx0, ry0, rx1, ry1);
}

/** The vapor shell, the shock and the air streaks through the flow shader (2026-12-17). */
function drawAeroShader(aero: FlowFxQuad, rows: FlowRows, curves: FlowCurves, shape: FlowShape, geometry: FlowGeometry, fx: { mach: number; vapor: number; shock: number; streaks: number; timeS: number; flicker: boolean; seed: number }): void {
  if (fx.vapor + fx.shock + fx.streaks < 0.005) return;
  const sizes = aeroSizes(shape, fx);
  const halfW = Math.max(0.2, (rows.yMax - rows.yMin) / 2);
  const midY = (rows.yMax + rows.yMin) / 2;
  const pad = 0.05 * shape.sizeM + 0.2;
  const radius = curves.face.half / 1.08;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  // The shock: one smooth bow wave round the whole craft at the Mach angle, standing a little off the face (sixth round). Near
  // Mach 1 the angle is held to a slope of 1.2 so the cone stays on screen.
  const slope = Math.min(1.2, Math.max(0.1, sizes.tanMach));
  if (fx.shock > 0.005) {
    curves.shock.half = curves.face.half + sizes.shockLength * slope + 0.2 * radius;
    softCones(curves.face.v, curves.face.half, curves.shock, 1 / slope, 0.35 * radius, 0.05 * radius * Math.min(1 / slope, 3), 0.06 * radius);
    // Its line and glow reach about five line widths either side.
    const glowReach = 5 * 0.035 * (sizes.shockLength / 2.2) + pad;
    x0 = Math.min(x0, curveRange(curves.shock).min - glowReach);
    x1 = Math.max(x1, rows.frontMin + sizes.shockLength);
    y0 = Math.min(y0, -curves.shock.half - glowReach);
    y1 = Math.max(y1, curves.shock.half + glowReach);
  }
  if (fx.streaks > 0.005) {
    const reach = 0.25 * sizes.shockLength + 0.1 * shape.sizeM;
    x0 = Math.min(x0, curveRange(curves.face).min - pad);
    x1 = Math.max(x1, rows.frontMin + sizes.shockLength);
    y0 = Math.min(y0, rows.yMin - reach - pad);
    y1 = Math.max(y1, rows.yMax + reach + pad);
  }
  if (fx.vapor > 0.005) {
    const across = halfW * sizes.vaporFlare * 1.05 + pad;
    x0 = Math.min(x0, geometry.widestX - pad);
    x1 = Math.max(x1, geometry.widestX + sizes.vaporLength * 1.05);
    y0 = Math.min(y0, midY - across);
    y1 = Math.max(y1, midY + across);
  }
  aero.setRows(rows);
  aero.setCurves(curves.face, fx.shock > 0.005 ? curves.shock : null, null);
  aero.setAero(fx.vapor, fx.shock, slope, geometry.widestX, sizes.vaporLength, sizes.vaporFlare, sizes.shockLength, fx.streaks);
  aero.setAnim(fx.timeS, fx.flicker ? 1 : 0, fx.seed);
  const [ax0, ax1] = roomy(x0, x1);
  const [ay0, ay1] = roomy(y0, y1);
  aero.setDomain(ax0, ay0, ax1, ay1);
  aero.visible = true;
}
