import { Container, Graphics, Text } from 'pixi.js';
import type { Body } from '../../sim/bodies/system';
import type { BodyAppearance } from '../../sim/data/bodySchema';
import type { Blueprint } from '../../sim/data/blueprintSchema';
import type { Catalog } from '../../sim/data/catalog';
import type { Vec2 } from '../../sim/math/vec2';
import { assemble } from '../../sim/vessel/assemble';
import { viewRadiusM, worldToScreen, type Camera } from '../camera';
import { hexToNumber } from '../palette';
import type { ArcView } from './arc';
import { GroundLayer } from './ground';
import { ExplosionLayer } from './explosions';
import { drawParachute } from './parachute';
import { drawPlume } from './plume';
import { SkyLayer } from './sky';
import { StarLayer } from './stars';
import { drawVessel, nozzleWidthM } from './vesselGraphic';

/** One vessel as it should appear this frame. */
export interface FrameVessel {
  readonly id: string;
  readonly blueprint: Blueprint;
  /** Centre of mass, relative to the body's centre. */
  readonly r: Vec2;
  readonly angleRad: number;
  /** Height of the centre of mass above the base of the core column. */
  readonly comM: number;
  /** Offset of the centre of mass across the axis (positive to the vessel's left). */
  readonly comAcrossM: number;
  /** A name to show beside it, for vessels other than the one being flown. */
  readonly label: string | null;
  /** Engine output (throttle × thrust limit) while burning, otherwise 0. */
  readonly engineOutput: number;
  /** Air pressure around the vessel as a fraction of the body's sea-level pressure. */
  readonly pressureFraction: number;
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
  readonly body: Body;
  /** The body's rotation angle at the moment being drawn. */
  readonly bodyRotationRad: number;
  readonly timeS: number;
  readonly vessels: readonly FrameVessel[];
}

/** Distance from the nozzle to the ground along the direction the plume points. */
function nozzleClearanceM(vessel: FrameVessel, bodyRadiusM: number): number {
  // The core's base: down the axis by comM, and across by −comAcrossM (across is a quarter turn counter-clockwise).
  const nozzleX = vessel.r.x - Math.cos(vessel.angleRad) * vessel.comM + Math.sin(vessel.angleRad) * vessel.comAcrossM;
  const nozzleY = vessel.r.y - Math.sin(vessel.angleRad) * vessel.comM - Math.cos(vessel.angleRad) * vessel.comAcrossM;
  const altitudeM = Math.hypot(nozzleX, nozzleY) - bodyRadiusM;
  // How directly the plume points at the ground: 1 straight down, 0 sideways.
  const downward =
    (Math.cos(vessel.angleRad) * nozzleX + Math.sin(vessel.angleRad) * nozzleY) / Math.hypot(nozzleX, nozzleY);
  return downward > 0.1 ? Math.max(0, altitudeM) / downward : Infinity;
}

/** A vessel shorter than this on screen is shown as a marker instead. */
const MARKER_BELOW_PX = 14;

/** A chevron pointing along the nose, drawn in pixels. */
function drawMarker(g: Graphics): void {
  g.poly([0, 10, 7, -8, 0, -3, -7, -8]).fill(0xf4f6fa).stroke({ width: 1.5, color: 0x0b0f17 });
}

interface VesselSprite {
  readonly container: Container;
  readonly hull: Graphics;
  readonly plume: Graphics;
  readonly parachute: Graphics;
  /** Stands in for the hull when the vessel is too small to see. Always the same size on screen. */
  readonly marker: Graphics;
  blueprint: Blueprint | null;
  nozzleWidthM: number;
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
  private readonly vesselLayer = new Container();
  private readonly explosions = new ExplosionLayer();
  private readonly sprites = new Map<string, VesselSprite>();
  private readonly labelLayer = new Container();
  private flicker = true;
  private readonly labels = new Map<string, Text>();

  constructor(private readonly catalog: Catalog) {
    this.world.addChild(this.sky.mesh, this.ground.container, this.vesselLayer, this.explosions.container);
    this.container.addChild(this.stars.container, this.world, this.labelLayer);
  }

  update(frame: FlightFrame): void {
    const { camera, body } = frame;
    this.stars.update(camera.screenWidth, camera.screenHeight, camera.rotationRad);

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
    this.sky.update(
      view,
      body.radiusM,
      body.atmosphere,
      hexToNumber(appearance.skyLowColor ?? appearance.groundColor),
      hexToNumber(appearance.skyHighColor ?? appearance.skyLowColor ?? appearance.groundColor),
    );
    this.ground.update(
      view,
      body.radiusM,
      frame.bodyRotationRad,
      { groundColor, soilColor: hexToNumber(appearance.soilColor) },
      body.launchSite ? { longitudeRad: body.launchSite.longitudeRad } : null,
    );

    this.updateVessels(frame);

    this.explosions.update(frame.timeS, (longitudeRad) => {
      const upRad = frame.bodyRotationRad + longitudeRad;
      return {
        position: {
          x: view.centreX + body.radiusM * Math.cos(upRad),
          y: view.centreY + body.radiusM * Math.sin(upRad),
        },
        upRad,
      };
    });
  }

  /** Applies the graphics settings: how many stars, and whether flames flicker and explosions flash. */
  setOptions(quality: 'low' | 'medium' | 'high', reducedFlashing: boolean): void {
    this.stars.setDensity(quality);
    this.flicker = !reducedFlashing && quality !== 'low';
    this.explosions.reducedFlashing = reducedFlashing;
  }

  /** Starts an explosion on the ground at a body-fixed longitude. */
  explode(longitudeRad: number, timeS: number, sizeM: number): void {
    this.explosions.add(longitudeRad, timeS, sizeM);
  }

  /** Removes effects left over from a world that has been replaced. */
  clearEffects(): void {
    this.explosions.clear();
  }

  private updateVessels(frame: FlightFrame): void {
    const seen = new Set<string>();
    for (const vessel of frame.vessels) {
      seen.add(vessel.id);
      let sprite = this.sprites.get(vessel.id);
      if (!sprite) {
        const container = new Container();
        const hull = new Graphics();
        const plume = new Graphics();
        const marker = new Graphics();
        const parachute = new Graphics();
        drawMarker(marker);
        container.addChild(parachute, plume, hull, marker);
        this.vesselLayer.addChild(container);
        sprite = { container, hull, plume, parachute, marker, blueprint: null, nozzleWidthM: 0, heightM: 0 };
        this.sprites.set(vessel.id, sprite);
      }
      if (sprite.blueprint !== vessel.blueprint) {
        const assembly = assemble(vessel.blueprint, this.catalog);
        drawVessel(sprite.hull, assembly);
        sprite.nozzleWidthM = nozzleWidthM(assembly);
        sprite.heightM = assembly.heightM;
        sprite.blueprint = vessel.blueprint;
      }

      const tiny = sprite.heightM * frame.camera.zoom < MARKER_BELOW_PX;
      sprite.hull.visible = !tiny;
      sprite.plume.visible = !tiny;
      sprite.marker.visible = tiny;
      sprite.marker.scale.set(1 / frame.camera.zoom);

      sprite.container.position.set(vessel.r.x - frame.camera.focus.x, vessel.r.y - frame.camera.focus.y);
      // The drawing's +y is the nose; the nose points along angleRad.
      sprite.container.rotation = vessel.angleRad - Math.PI / 2;
      // The drawing's origin is the base of the core; the vessel's position is its centre of mass,
      // drawn at (−comAcrossM, comM) since the sim's left is the drawing's −x.
      sprite.hull.position.set(vessel.comAcrossM, -vessel.comM);
      sprite.plume.position.set(vessel.comAcrossM, -vessel.comM);
      // The parachute hangs from the nose and trails away from the oncoming air.
      sprite.parachute.visible = !tiny && vessel.parachute !== null;
      if (vessel.parachute) {
        sprite.parachute.position.set(vessel.comAcrossM, sprite.heightM - vessel.comM);
        sprite.parachute.rotation = vessel.parachute.trailRad - vessel.angleRad;
        drawParachute(sprite.parachute, vessel.parachute.dragAreaM2, vessel.parachute.open);
      }

      drawPlume(sprite.plume, {
        output: vessel.engineOutput,
        vacuum: 1 - Math.min(1, vessel.pressureFraction),
        nozzleWidthM: sprite.nozzleWidthM,
        timeS: frame.timeS,
        clearanceM: nozzleClearanceM(vessel, frame.body.radiusM),
        flicker: this.flicker,
      });
    }

    for (const [id, sprite] of this.sprites) {
      if (seen.has(id)) continue;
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
