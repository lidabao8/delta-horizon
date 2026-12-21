import {
  ACESFilmicToneMapping,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PointLight,
  Points,
  PointsMaterial,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Assembly } from '../sim/vessel/assemble';
import { viewRadiusM } from '../render/camera';
import type { FlightFrame, FrameVessel } from '../render/flightView/flightView';
import type { MapFrame } from '../render/mapView/mapView';
import { BACKDROP_COLOR, FLOOR_COLOR, GRID_COLOR, GRID_MAJOR_COLOR, type BuilderFrame } from '../render/builderView/builderView';
import { skyOpacity, skyRgb } from '../render/skyColour';
import { aberratedAngle, dopplerFactor, skyBrightness } from '../render/flightView/aberration';
import { cameraPose, FOV_DEG } from './camera3d';
import { makeCanopy, makeHeatShell, makePlasmaTrail, makePlume, makeStars, makeVaporCone, plumeColorsFor, setEffectStrength, setHeatFlow, tickEffects, type PlumeAir } from './effects';
import { stripCentreLon, stripIndices, stripSpec, stripVertices } from './groundStrip';
import { buildAssemblyModel, type EngineInfo } from './partModels';
import { cloudAltitudeM, makeAirShell, makeCloudShell, type AirShell } from './worldLook';

/**
 * The 3D look's flight view (3D look plan, L1, 2026-12-21). It draws, in its own WebGL canvas under the PixiJS canvas, what the 2D
 * flight view hides when the 3D look is on: the sky's color and the stars, the ground as a patch of the world's sphere, and every
 * vessel as lit 3D models with 3D plumes. The 2D view still draws its effects, flags, labels and markers over it. Drawing only:
 * it reads the same frame the 2D view gets and changes nothing in the sim.
 */

const hex = (value: string | undefined, fallback: number): number => (value ? Number.parseInt(value.replace('#', ''), 16) : fallback);

interface Ship {
  assembly: Assembly;
  readonly group: Group;
  /** Engine part groups by instance id, with their nozzle info. */
  readonly engines: Map<string, { readonly group: Group; readonly info: EngineInfo }>;
  /** Each engine's plume while it burns, and the air it was made for. */
  readonly plumes: Map<string, { readonly plume: Group; readonly air: PlumeAir }>;
  /** L3: the heat glow over its round parts, made the first time it heats up. */
  heatShells: Mesh[] | null;
  /** L3: effects that point along the airflow or the canopy's trail, each in a holder turned to that direction. */
  trail: { readonly holder: Group; readonly mesh: Mesh } | null;
  vapor: { readonly holder: Group; readonly mesh: Mesh } | null;
  canopy: { readonly holder: Group; readonly radiusM: number } | null;
}

export interface Look3dOptions {
  /** Camera tilt from straight-on (deg). */
  readonly tiltDeg: number;
  readonly shadows: boolean;
}

export class Flight3D {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV_DEG, 1, 0.1, 1e7);
  private readonly sun = new DirectionalLight(0xffffff, 3);
  private readonly ambient = new HemisphereLight(0xb8d4ff, 0x404040, 0.6);
  private readonly engineLight = new PointLight(0xff9a3c, 0, 0, 2);
  /** The flown vessel's own lights, when switched on. */
  private readonly shipLight = new PointLight(0xfff1d0, 0, 0, 2);
  private readonly stars = makeStars(1, 2500);
  /** The stars as made (unit directions and colors), for the relativistic sky (L6). */
  private readonly starBase: { readonly positions: Float32Array; readonly colors: Float32Array };
  private skyMoving = false;
  /** L6: the other stars of the Neighborhood, as bright points. */
  private readonly farStarPoints = new Points(new BufferGeometry(), new PointsMaterial({ size: 3.5, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
  private readonly groundMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: DoubleSide });
  private readonly ground = new Mesh(new BufferGeometry(), this.groundMaterial);
  private readonly pad = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: 0x6c7074, roughness: 0.9 }));
  private readonly ships = new Map<string, Ship>();
  private readonly air = makeAirShell();
  private readonly clouds = makeCloudShell();
  private groundKey = '';
  private groundAnchor = { x: 0, y: 0 };
  /** Extra turn and tilt from a middle-button drag, on top of the setting (rad). */
  private dragTurnRad = 0;
  private dragTiltRad = 0;
  private dragFrom: { x: number; y: number } | null = null;
  private options: Look3dOptions = { tiltDeg: 15, shadows: true };
  /** L4: the map's worlds, in a scene of their own. */
  private readonly mapScene = new Scene();
  private readonly mapCamera = new PerspectiveCamera(FOV_DEG, 1, 1, 1e13);
  private readonly mapStars = makeStars(1, 3000);
  private readonly mapAmbient = new HemisphereLight(0x223355, 0x000000, 0.12);
  private readonly mapWorlds = new Map<string, { readonly sphere: Mesh; readonly air: AirShell | null }>();
  private readonly mapLights: PointLight[] = [];
  /** L5: the builder's table, in a scene of its own. */
  private readonly benchScene = new Scene();
  private readonly benchCamera = new PerspectiveCamera(FOV_DEG, 1, 0.1, 1e5);
  private readonly benchSun = new DirectionalLight(0xffffff, 2.6);
  private readonly benchModels = new Map<Assembly, Group>();
  private readonly benchGrid = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ vertexColors: true }));

  constructor() {
    this.renderer = new WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'look3d-canvas';
    Object.assign(this.canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', display: 'none' });
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target, this.ambient, this.engineLight, this.shipLight, this.stars, this.ground, this.pad, this.air.mesh, this.clouds.mesh);
    this.ground.receiveShadow = true;
    this.pad.receiveShadow = true;
    (this.stars.material as PointsMaterial).transparent = true;
    this.mapScene.background = new Color(0x02030a);
    this.mapScene.add(this.mapStars, this.mapAmbient);
    this.benchScene.background = new Color(BACKDROP_COLOR);
    this.benchSun.castShadow = true;
    this.benchSun.shadow.mapSize.set(2048, 2048);
    this.benchSun.shadow.bias = -0.0005;
    this.benchSun.shadow.normalBias = 0.03;
    this.benchScene.add(this.benchSun, this.benchSun.target, new HemisphereLight(0xcfe0ff, 0x2a3446, 0.7), this.benchGrid);
    this.benchGrid.frustumCulled = false;
    this.ground.frustumCulled = false;
    this.starBase = {
      positions: (this.stars.geometry.getAttribute('position').array as Float32Array).slice(),
      colors: (this.stars.geometry.getAttribute('color').array as Float32Array).slice(),
    };
    this.scene.add(this.farStarPoints);
    this.farStarPoints.frustumCulled = false;
    // A middle-button drag turns the 3D camera around the focus (it does not move the 2D camera).
    window.addEventListener('pointerdown', (e) => {
      if (e.button === 1 && this.canvas.style.display !== 'none') {
        this.dragFrom = { x: e.clientX, y: e.clientY };
        e.preventDefault();
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.dragFrom) return;
      this.dragTurnRad = clamp(this.dragTurnRad + ((e.clientX - this.dragFrom.x) / window.innerWidth) * 2, -1.05, 1.05);
      this.dragTiltRad = clamp(this.dragTiltRad + ((e.clientY - this.dragFrom.y) / window.innerHeight) * 1.5, -0.6, 0.6);
      this.dragFrom = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 1) this.dragFrom = null;
    });
  }

  setOptions(options: Look3dOptions): void {
    this.options = options;
    this.renderer.shadowMap.enabled = options.shadows;
  }

  /** Shows or hides the 3D canvas. */
  setVisible(on: boolean): void {
    this.canvas.style.display = on ? '' : 'none';
    if (!on) this.dragFrom = null;
  }

  render(frame: FlightFrame, catalogAppearance: { readonly groundColor: string; readonly soilColor?: string; readonly skyLowColor?: string; readonly skyHighColor?: string; readonly clouds?: string }): void {
    const { camera, body } = frame;
    const width = camera.screenWidth;
    const height = camera.screenHeight;
    const size = this.renderer.getSize(new Vector2());
    if (size.x !== width || size.y !== height) this.renderer.setSize(width, height, false);

    // Camera: the 2D camera's picture at the focus, seen from a small tilt.
    const tilt = clamp((this.options.tiltDeg * Math.PI) / 180 + this.dragTiltRad, -0.2, 1.2);
    const pose = cameraPose(camera, tilt, this.dragTurnRad);
    this.camera.aspect = width / height;
    this.camera.near = Math.max(0.05, pose.distanceM * 0.02);
    this.camera.far = Math.max(pose.distanceM * 50, body.radiusM * 6);
    this.camera.position.set(...pose.position);
    this.camera.up.set(...pose.up);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();

    // Sky: the air's color at the focus's height, darker at night; stars show through as the air thins.
    const focusAltM = Math.hypot(camera.focus.x, camera.focus.y) - body.radiusM;
    const atmosphere = body.atmosphere;
    const density = atmosphere ? Math.exp(-Math.max(0, focusAltM) / atmosphere.scaleHeightM) : 0;
    const opacity = atmosphere ? skyOpacity(density) : 0;
    const low = hex(catalogAppearance.skyLowColor ?? catalogAppearance.groundColor, 0x000000);
    const high = hex(catalogAppearance.skyHighColor ?? catalogAppearance.skyLowColor ?? catalogAppearance.groundColor, 0x000000);
    const rgb = skyRgb(density, low, high);
    const dark = 1 - 0.85 * (frame.night ?? 0);
    const sky = new Color(((rgb[0] * opacity * dark) | 0) / 255, ((rgb[1] * opacity * dark) | 0) / 255, ((rgb[2] * opacity * dark) | 0) / 255);
    this.scene.background = sky;
    this.stars.position.copy(this.camera.position);
    this.stars.scale.setScalar(this.camera.far * 0.8);
    (this.stars.material as PointsMaterial).opacity = 1 - opacity * dark;
    this.updateRelativisticSky(frame);
    this.updateFarStars(frame);

    // Sun: from the star's direction in the plane, lifted a little toward the viewer (as the 2D part lighting's surfaces bulge
    // toward it), so a world's night side stays dark and a ship's lit side shows.
    const sunRad = frame.sunFromBodyRad ?? Math.PI / 2;
    const flown = frame.vessels.find((v) => !v.label) ?? frame.vessels[0];
    const sunlit = flown?.sunlit !== false;
    this.sun.position.set(Math.cos(sunRad) * 100, Math.sin(sunRad) * 100, 15);
    this.sun.target.position.set(0, 0, 0);
    this.sun.intensity = sunlit ? 3 : 0;
    this.ambient.color.set(hex(catalogAppearance.skyLowColor, 0x8899bb));
    this.ambient.groundColor.set(hex(catalogAppearance.groundColor, 0x404040));
    this.ambient.intensity = 0.25 + 0.45 * opacity * dark;
    // The sky light comes from the local up (away from the world's centre), not from the scene's +y.
    const upLen = Math.hypot(camera.focus.x, camera.focus.y) || 1;
    this.ambient.position.set(camera.focus.x / upLen, camera.focus.y / upLen, 0);

    // The world's air seen from outside, and its clouds.
    const center = new Vector3(-camera.focus.x, -camera.focus.y, 0);
    const sunDir = new Vector3(Math.cos(sunRad), Math.sin(sunRad), 0);
    this.air.mesh.visible = atmosphere !== null && !body.isSpace;
    if (atmosphere) this.air.update(center, sunDir, body.radiusM, atmosphere.topAltitudeM, atmosphere.scaleHeightM, low, high);
    const cloudColor = catalogAppearance.clouds;
    this.clouds.mesh.visible = Boolean(cloudColor && atmosphere);
    if (cloudColor && atmosphere) this.clouds.update(center, sunDir, body.radiusM + cloudAltitudeM(atmosphere.topAltitudeM), frame.bodyRotationRad, hex(cloudColor, 0xffffff));
    const reach = Math.min(viewRadiusM(camera) * 1.2, 400);
    const shadowCam = this.sun.shadow.camera;
    shadowCam.left = -reach;
    shadowCam.right = reach;
    shadowCam.top = reach;
    shadowCam.bottom = -reach;
    shadowCam.near = 1;
    shadowCam.far = 400;
    shadowCam.updateProjectionMatrix();
    this.sun.castShadow = this.options.shadows && viewRadiusM(camera) < 600;

    this.updateGround(frame, catalogAppearance);
    this.updateShips(frame);
    tickEffects(frame.timeS);
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * L6 (2026-12-21): above the relativity threshold the stars crowd toward the direction of motion and turn bluer ahead and
   * redder behind, as the 2D sky does (`aberration.ts`). Below it the stars are as made.
   */
  private updateRelativisticSky(frame: FlightFrame): void {
    const motion = frame.skyMotion;
    const moving = motion !== undefined && motion.beta > 0.001;
    if (!moving && !this.skyMoving) return;
    this.skyMoving = moving;
    const position = this.stars.geometry.getAttribute('position') as BufferAttribute;
    const color = this.stars.geometry.getAttribute('color') as BufferAttribute;
    const base = this.starBase;
    if (!moving || !motion) {
      (position.array as Float32Array).set(base.positions);
      (color.array as Float32Array).set(base.colors);
    } else {
      const mx = Math.cos(motion.directionRad);
      const my = Math.sin(motion.directionRad);
      const n = base.positions.length / 3;
      for (let i = 0; i < n; i += 1) {
        const ux = base.positions[i * 3]!;
        const uy = base.positions[i * 3 + 1]!;
        const uz = base.positions[i * 3 + 2]!;
        const along = Math.max(-1, Math.min(1, ux * mx + uy * my));
        const seen = aberratedAngle(Math.acos(along), motion.beta);
        // The part of the direction across the motion, kept, with the seen angle from the motion.
        let px = ux - along * mx;
        let py = uy - along * my;
        let pz = uz;
        const pl = Math.hypot(px, py, pz) || 1;
        px /= pl;
        py /= pl;
        pz /= pl;
        const c = Math.cos(seen);
        const sn = Math.sin(seen);
        position.setXYZ(i, c * mx + sn * px, c * my + sn * py, sn * pz);
        const doppler = dopplerFactor(seen, motion.beta);
        const shift = Math.max(-1, Math.min(1, Math.log2(doppler) * 0.5));
        const bright = skyBrightness(doppler);
        const r = base.colors[i * 3]! * (1 - 0.5 * Math.max(shift, 0) + 0.3 * Math.max(-shift, 0));
        const g = base.colors[i * 3 + 1]! * (1 - 0.15 * Math.abs(shift));
        const b = base.colors[i * 3 + 2]! * (1 + 0.5 * Math.max(shift, 0) - 0.5 * Math.max(-shift, 0));
        color.setXYZ(i, Math.min(1, r * bright), Math.min(1, g * bright), Math.min(1, b * bright));
      }
    }
    position.needsUpdate = true;
    color.needsUpdate = true;
  }

  /** L6: the stars of the Neighborhood other than the vessel's own, where the 2D sky shows them. */
  private updateFarStars(frame: FlightFrame): void {
    const stars = frame.farStars ?? [];
    this.farStarPoints.visible = stars.length > 0;
    if (stars.length === 0) return;
    const positions = new Float32Array(stars.length * 3);
    const colors = new Float32Array(stars.length * 3);
    const c = new Color();
    stars.forEach((star, i) => {
      positions.set([Math.cos(star.directionRad), Math.sin(star.directionRad), 0], i * 3);
      c.set(star.color).multiplyScalar(Math.min(1, star.alpha * 1.2));
      colors.set([c.r, c.g, c.b], i * 3);
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    this.farStarPoints.geometry.dispose();
    this.farStarPoints.geometry = geometry;
    this.farStarPoints.position.copy(this.camera.position);
    this.farStarPoints.scale.setScalar(this.camera.far * 0.75);
  }

  /**
   * L4 (2026-12-21): the map's worlds as lit spheres with their air's glow, seen straight on, so the 2D map's orbits, nodes,
   * handles and labels drawn over them stay exactly where they are. Stars, the Maw and Lantern stay drawn by the 2D map.
   */
  renderMap(frame: MapFrame, view: { readonly centre: { x: number; y: number }; readonly zoom: number; readonly width: number; readonly height: number; readonly hiddenBodyId: string | null }): void {
    const size = this.renderer.getSize(new Vector2());
    if (size.x !== view.width || size.y !== view.height) this.renderer.setSize(view.width, view.height, false);
    const pose = cameraPose({ focus: view.centre, zoom: view.zoom, rotationRad: 0, screenWidth: view.width, screenHeight: view.height }, 0, 0);
    this.mapCamera.aspect = view.width / view.height;
    this.mapCamera.near = pose.distanceM * 0.01;
    this.mapCamera.far = pose.distanceM * 100;
    this.mapCamera.position.set(...pose.position);
    this.mapCamera.up.set(...pose.up);
    this.mapCamera.lookAt(0, 0, 0);
    this.mapCamera.updateProjectionMatrix();
    this.mapStars.position.copy(this.mapCamera.position);
    this.mapStars.scale.setScalar(this.mapCamera.far * 0.8);

    // A light at each star.
    const stars = frame.bodies.filter((b) => b.isStar);
    while (this.mapLights.length < stars.length) {
      const light = new PointLight(0xfff4e0, 2.8, 0, 0);
      this.mapLights.push(light);
      this.mapScene.add(light);
    }
    this.mapLights.forEach((light, i) => {
      const star = stars[i];
      light.visible = Boolean(star);
      if (star) light.position.set(star.position.x - view.centre.x, star.position.y - view.centre.y, 0);
    });

    const seen = new Set<string>();
    const minRadiusM = 3 / view.zoom;
    for (const body of frame.bodies) {
      const isWorld = body.gasGiant || (!body.isStar && (body.surface || body.orbit));
      if (!isWorld || body.compact || body.id === view.hiddenBodyId) continue;
      seen.add(body.id);
      let world = this.mapWorlds.get(body.id);
      if (!world) {
        const sphere = new Mesh(new SphereGeometry(1, 64, 32), new MeshStandardMaterial({ color: body.color, roughness: 1, metalness: 0 }));
        const air = body.atmosphereM > 0 ? makeAirShell() : null;
        this.mapScene.add(sphere);
        if (air) this.mapScene.add(air.mesh);
        world = { sphere, air };
        this.mapWorlds.set(body.id, world);
      }
      const at = new Vector3(body.position.x - view.centre.x, body.position.y - view.centre.y, 0);
      world.sphere.visible = true;
      world.sphere.position.copy(at);
      world.sphere.scale.setScalar(Math.max(body.radiusM, minRadiusM));
      if (world.air) {
        world.air.mesh.visible = body.radiusM > minRadiusM;
        const sun = body.starPosition ?? { x: 0, y: 0 };
        const sunDir = new Vector3(sun.x - body.position.x, sun.y - body.position.y, 0);
        if (sunDir.lengthSq() === 0) sunDir.set(1, 0, 0);
        world.air.update(at, sunDir, body.radiusM, body.atmosphereM, body.scaleHeightM, body.skyColor, body.skyHighColor);
      }
    }
    for (const [id, world] of this.mapWorlds) {
      if (seen.has(id)) continue;
      world.sphere.visible = false;
      if (world.air) world.air.mesh.visible = false;
    }
    this.renderer.render(this.mapScene, this.mapCamera);
  }

  /**
   * L5 (2026-12-21): the builder's rocket and loose sections as lit 3D models with shadows between parts, the backdrop and its
   * grid, seen straight on so every outline, handle, ghost and click of the 2D builder over them stays where it is.
   */
  renderBuilder(frame: BuilderFrame, view: { readonly origin: { x: number; y: number }; readonly zoom: number; readonly gridStepM: number }): void {
    const width = frame.screenWidth;
    const height = frame.screenHeight;
    const size = this.renderer.getSize(new Vector2());
    if (size.x !== width || size.y !== height) this.renderer.setSize(width, height, false);
    // The table point at the middle of the screen.
    const focus = { x: (width / 2 - view.origin.x) / view.zoom, y: (view.origin.y - height / 2) / view.zoom };
    const pose = cameraPose({ focus, zoom: view.zoom, rotationRad: 0, screenWidth: width, screenHeight: height }, 0, 0);
    this.benchCamera.aspect = width / height;
    this.benchCamera.near = Math.max(0.05, pose.distanceM * 0.05);
    this.benchCamera.far = pose.distanceM * 4;
    this.benchCamera.position.set(...pose.position);
    this.benchCamera.up.set(...pose.up);
    this.benchCamera.lookAt(0, 0, 0);
    this.benchCamera.updateProjectionMatrix();

    // Models: the rocket at its offset and each loose section at its own, built once per assembly.
    const pieces = [{ assembly: frame.assembly, offset: frame.rocketOffset }, ...frame.loose];
    const wanted = new Set(pieces.map((p) => p.assembly));
    for (const [assembly, group] of this.benchModels) {
      if (wanted.has(assembly)) continue;
      this.benchScene.remove(group);
      this.benchModels.delete(assembly);
    }
    for (const piece of pieces) {
      let group = this.benchModels.get(piece.assembly);
      if (!group) {
        group = buildAssemblyModel(piece.assembly, { segments: 48 });
        this.benchScene.add(group);
        this.benchModels.set(piece.assembly, group);
      }
      group.position.set(piece.offset.x - focus.x, piece.offset.y - focus.y, 0);
    }
    // The builder's light: from above and in front, a little to the left, as the 2D builder's fixed light.
    const reach = Math.max(10, frame.assembly.heightM * 1.5);
    this.benchSun.position.set(-reach * 0.4, reach * 0.9, reach * 1.6);
    this.benchSun.target.position.set(0, 0, 0);
    const cam = this.benchSun.shadow.camera;
    cam.left = -reach * 2;
    cam.right = reach * 2;
    cam.top = reach * 2;
    cam.bottom = -reach * 2;
    cam.near = 0.5;
    cam.far = reach * 6;
    cam.updateProjectionMatrix();
    this.benchSun.castShadow = this.options.shadows;

    // The grid in the table's plane: the rocket's round fronts stand in front of it, as on a real backdrop.
    const halfW = width / 2 / view.zoom + view.gridStepM;
    const halfH = height / 2 / view.zoom + view.gridStepM;
    const through = frame.gridOrigin ?? { x: 0, y: 0 };
    const step = view.gridStepM;
    const verts: number[] = [];
    const cols: number[] = [];
    const minor = new Color(GRID_COLOR);
    const major = new Color(GRID_MAJOR_COLOR);
    const floor = new Color(FLOOR_COLOR);
    const line = (x0: number, y0: number, x1: number, y1: number, c: Color): void => {
      verts.push(x0, y0, -0.001, x1, y1, -0.001);
      cols.push(c.r, c.g, c.b, c.r, c.g, c.b);
    };
    const i0 = Math.floor((focus.x - halfW - through.x) / step);
    const i1 = Math.ceil((focus.x + halfW - through.x) / step);
    for (let i = i0; i <= i1; i += 1) {
      const x = through.x + i * step - focus.x;
      line(x, -halfH, x, halfH, i % 5 === 0 ? major : minor);
    }
    const j0 = Math.floor((focus.y - halfH - through.y) / step);
    const j1 = Math.ceil((focus.y + halfH - through.y) / step);
    for (let j = j0; j <= j1; j += 1) {
      const y = through.y + j * step - focus.y;
      line(-halfW, y, halfW, y, j % 5 === 0 ? major : minor);
    }
    line(-halfW, -focus.y, halfW, -focus.y, floor);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(verts), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(cols), 3));
    this.benchGrid.geometry.dispose();
    this.benchGrid.geometry = geometry;
    this.renderer.render(this.benchScene, this.benchCamera);
  }

  private updateGround(frame: FlightFrame, appearance: { readonly groundColor: string; readonly soilColor?: string }): void {
    const { camera, body } = frame;
    // The space between the stars has no ground.
    this.ground.visible = !body.isSpace;
    if (body.isSpace) {
      this.pad.visible = false;
      return;
    }
    const spec = stripSpec(viewRadiusM(camera), body.radiusM);
    // The patch turns with the world and is rebuilt only when its span or its snapped centre changes (L6 speed pass).
    const focusLon = Math.atan2(camera.focus.y, camera.focus.x) - frame.bodyRotationRad;
    const centreLon = stripCentreLon(spec, focusLon);
    const key = `${body.id}:${spec.along}x${spec.across}:${spec.halfAlongRad}:${centreLon}:${appearance.groundColor}`;
    if (key !== this.groundKey) {
      const { positions, heights, anchor } = stripVertices(body, centreLon, spec);
      this.groundAnchor = anchor;
      let geometry = this.ground.geometry;
      if (!this.groundKey.startsWith(`${body.id}:${spec.along}x${spec.across}:`) || geometry.getAttribute('position') === undefined) {
        geometry.dispose();
        geometry = new BufferGeometry();
        geometry.setIndex(new BufferAttribute(stripIndices(spec), 1));
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('color', new BufferAttribute(new Float32Array(positions.length), 3));
        this.ground.geometry = geometry;
      } else {
        (geometry.getAttribute('position') as BufferAttribute).copyArray(positions);
        geometry.getAttribute('position').needsUpdate = true;
      }
      this.groundKey = key;
      // Grass low, soil on the high ground, as the 2D ground does with its two colors.
      const grass = new Color(hex(appearance.groundColor, 0x777777));
      const soil = new Color(hex(appearance.soilColor ?? appearance.groundColor, 0x555555));
      const amplitude = Math.max(1, body.terrain?.amplitudeM ?? 1);
      const colors = geometry.getAttribute('color') as BufferAttribute;
      const c = new Color();
      const banded = body.gasGiant !== null;
      for (let i = 0; i < heights.length; i += 1) {
        if (banded) {
          // A gas giant: soft bands of its two colors by latitude, waving a little along the longitude.
          const z = positions[i * 3 + 2]!;
          const lat = Math.asin(Math.max(-1, Math.min(1, z / body.radiusM)));
          const lon = Math.atan2(positions[i * 3 + 1]! + anchor.y, positions[i * 3]! + anchor.x);
          const band = 0.5 + 0.5 * Math.sin(lat * 22 + Math.sin(lon * 3) * 0.5);
          c.copy(grass).lerp(soil, band * band);
        } else {
          const t = Math.min(1, Math.max(0, heights[i]! / amplitude));
          c.copy(grass).lerp(soil, t * t);
        }
        colors.setXYZ(i, c.r, c.g, c.b);
      }
      colors.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
    }
    // Placed each frame: turned with the world about its centre, relative to the focus.
    const rot = frame.bodyRotationRad;
    const ax = this.groundAnchor.x * Math.cos(rot) - this.groundAnchor.y * Math.sin(rot);
    const ay = this.groundAnchor.x * Math.sin(rot) + this.groundAnchor.y * Math.cos(rot);
    this.ground.position.set(ax - camera.focus.x, ay - camera.focus.y, 0);
    this.ground.rotation.set(0, 0, rot);
    this.groundMaterial.emissive.set(body.isStar ? hex(appearance.groundColor, 0xffcc66) : 0x000000);

    // The launch pad: a concrete slab on the flat ground at the launch site.
    const site = body.launchSite;
    if (site && !body.isStar) {
      const a = site.longitudeRad + frame.bodyRotationRad;
      const r = body.radiusM;
      const x = r * Math.cos(a) - camera.focus.x;
      const y = r * Math.sin(a) - camera.focus.y;
      const near = Math.hypot(x, y) < viewRadiusM(camera) * 3 + 200;
      this.pad.visible = near;
      if (near) {
        this.pad.scale.set(1.2, 40, 30);
        // Its top 2 cm above the ground, so the two never flicker against each other.
        this.pad.position.set(x - Math.cos(a) * 0.58, y - Math.sin(a) * 0.58, 0);
        this.pad.rotation.set(0, 0, a);
      }
    } else this.pad.visible = false;
  }

  private updateShips(frame: FlightFrame): void {
    const seen = new Set<string>();
    let lit = false;
    for (const vessel of frame.vessels) {
      seen.add(vessel.id);
      const ship = this.shipFor(vessel);
      this.place(ship.group, vessel, frame);
      this.updateAirEffects(ship, vessel, frame);
      const burning = new Map(vessel.engines.map((e) => [e.id, e.output]));
      const air: PlumeAir = vessel.pressureFraction > 0.2 ? 'sea' : 'vacuum';
      for (const [id, engine] of ship.engines) {
        const output = burning.get(id) ?? 0;
        let entry = ship.plumes.get(id);
        if (output <= 0) {
          if (entry) entry.plume.visible = false;
          continue;
        }
        if (!entry || entry.air !== air) {
          if (entry) engine.group.remove(entry.plume);
          entry = { plume: makePlume(engine.info.kind, engine.info.exitRadiusM, air), air };
          engine.group.add(entry.plume);
          ship.plumes.set(id, entry);
        }
        entry.plume.visible = true;
        entry.plume.scale.set(1, 0.35 + 0.65 * Math.min(1, output), 1);
        if (!lit && !vessel.label) {
          // One engine light, on the flown vessel: the parts near its flame catch its color.
          lit = true;
          const at = engine.group.localToWorld(new Vector3(0, -engine.info.exitRadiusM * 1.5, 0));
          this.engineLight.position.copy(at);
          this.engineLight.color.set(plumeColorsFor(engine.info.kind).outer);
          this.engineLight.intensity = 40 * engine.info.diameterM * Math.min(1, output);
          this.engineLight.distance = 12 * engine.info.diameterM;
        }
      }
    }
    if (!lit) this.engineLight.intensity = 0;
    for (const [id, ship] of this.ships) {
      if (seen.has(id)) continue;
      this.removeShip(ship);
      this.ships.delete(id);
    }
  }

  private shipFor(vessel: FrameVessel): Ship {
    const old = this.ships.get(vessel.id);
    if (old && old.assembly === vessel.assembly) return old;
    if (old) this.removeShip(old);
    const group = new Group();
    const model = buildAssemblyModel(vessel.assembly, { segments: 32 });
    group.add(model);
    const engines = new Map<string, { group: Group; info: EngineInfo }>();
    for (const child of model.children) {
      const info = child.userData.engine as EngineInfo | undefined;
      if (info && child instanceof Group) engines.set(child.userData.instanceId as string, { group: child, info });
    }
    this.scene.add(group);
    const ship: Ship = { assembly: vessel.assembly, group, engines, plumes: new Map(), heatShells: null, trail: null, vapor: null, canopy: null };
    this.ships.set(vessel.id, ship);
    return ship;
  }

  private removeShip(ship: Ship): void {
    this.scene.remove(ship.group);
    for (const extra of [ship.trail?.holder, ship.vapor?.holder, ship.canopy?.holder]) if (extra) this.scene.remove(extra);
  }

  /**
   * L3 (2026-12-21): the effects of the air in 3D, in place of the 2D view's plasma and Mach shapes: the heat glow on the faces
   * turned into the air with a hot trail behind, the vapor cone near Mach 1, and the parachute canopy. Each fades smoothly.
   */
  private updateAirEffects(ship: Ship, vessel: FrameVessel, frame: FlightFrame): void {
    const at = new Vector3(vessel.r.x - frame.camera.focus.x, vessel.r.y - frame.camera.focus.y, 0);
    const heightM = ship.assembly.heightM;
    const radiusM = Math.max(0.3, ship.assembly.core.reduce((r, p) => Math.max(r, p.diameterM / 2), 0));
    const moving = vessel.airflowRad;
    // Heat: the hottest part against its limit.
    const heat = Math.min(1, (vessel.heatGlow ?? 0) * 1.2);
    if (moving !== undefined && heat > 0.02) {
      const flow = new Vector3(-Math.cos(moving), -Math.sin(moving), 0);
      if (!ship.heatShells) {
        const rounds: Mesh[] = [];
        ship.group.traverse((o) => {
          if (o instanceof Mesh && o.userData.round) rounds.push(o);
        });
        ship.heatShells = rounds.map((mesh) => {
          const shell = makeHeatShell(mesh, flow, heat);
          mesh.add(shell);
          return shell;
        });
      }
      for (const shell of ship.heatShells) {
        shell.visible = true;
        setHeatFlow(shell, flow);
        setEffectStrength(shell, heat);
      }
      if (!ship.trail) {
        const holder = new Group();
        const mesh = makePlasmaTrail(heightM * 0.3, radiusM, heightM);
        holder.add(mesh);
        this.scene.add(holder);
        ship.trail = { holder, mesh };
      }
      ship.trail.holder.visible = true;
      ship.trail.holder.position.copy(at);
      // The trail streams away with the air: its +y along the flow.
      ship.trail.holder.rotation.set(0, 0, Math.atan2(flow.y, flow.x) - Math.PI / 2);
      setEffectStrength(ship.trail.mesh, 0.65 * heat);
    } else {
      for (const shell of ship.heatShells ?? []) shell.visible = false;
      if (ship.trail) ship.trail.holder.visible = false;
    }
    // Vapor cone: near Mach 1 in thick enough air, strongest just below it.
    const mach = vessel.mach ?? 0;
    const q = vessel.dynamicPressurePa ?? 0;
    const near = Math.max(0, 1 - Math.abs(mach - 1.02) / 0.22);
    const vapor = near * near * Math.min(1, q / 20000) * Math.min(1, vessel.pressureFraction * 3);
    if (moving !== undefined && vapor > 0.01) {
      if (!ship.vapor) {
        const holder = new Group();
        const mesh = makeVaporCone(heightM * 0.45, radiusM);
        holder.add(mesh);
        this.scene.add(holder);
        ship.vapor = { holder, mesh };
      }
      ship.vapor.holder.visible = true;
      ship.vapor.holder.position.copy(at);
      ship.vapor.holder.rotation.set(0, 0, moving - Math.PI / 2);
      setEffectStrength(ship.vapor.mesh, 0.55 * vapor);
    } else if (ship.vapor) ship.vapor.holder.visible = false;
    // Parachute: a canopy from the nose, trailing away from the oncoming air, opening out.
    const chute = vessel.parachute;
    if (chute && chute.open > 0.01) {
      const radius = Math.sqrt(chute.dragAreaM2 / Math.PI);
      if (!ship.canopy || Math.abs(ship.canopy.radiusM - radius) > 1e-6) {
        if (ship.canopy) this.scene.remove(ship.canopy.holder);
        const holder = makeCanopy(radius);
        this.scene.add(holder);
        ship.canopy = { holder, radiusM: radius };
      }
      const nose = ship.group.localToWorld(new Vector3(0, heightM, 0));
      ship.canopy.holder.visible = true;
      ship.canopy.holder.position.copy(nose);
      ship.canopy.holder.rotation.set(0, 0, chute.trailRad - Math.PI / 2);
      const open = Math.max(0.05, chute.open);
      ship.canopy.holder.scale.set(open, Math.max(0.3, open), open);
    } else if (ship.canopy) ship.canopy.holder.visible = false;
    // The flown vessel's own lights.
    if (!vessel.label) {
      const range = vessel.lightRangeM ?? 0;
      this.shipLight.intensity = range > 0 ? 30 : 0;
      this.shipLight.distance = range;
      this.shipLight.position.copy(ship.group.localToWorld(new Vector3(0, heightM * 0.6, radiusM * 3)));
    }
  }

  /**
   * Puts a vessel's model where the 2D view draws it: the drawing frame's +y along the nose, its origin (the core's base) at
   * (−comAcrossM, comM) from the centre of mass.
   */
  private place(group: Group, vessel: FrameVessel, frame: FlightFrame): void {
    const angle = vessel.angleRad - Math.PI / 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    // The model origin in the drawing frame sits at (comAcrossM, −comM) from the centre of mass (the 2D view's offset).
    const ox = vessel.comAcrossM;
    const oy = -vessel.comM;
    group.position.set(vessel.r.x - frame.camera.focus.x + c * ox - s * oy, vessel.r.y - frame.camera.focus.y + s * ox + c * oy, 0);
    group.rotation.set(0, 0, angle);
  }
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
