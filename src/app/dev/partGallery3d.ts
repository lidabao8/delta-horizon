import {
  ACESFilmicToneMapping,
  Box3,
  CanvasTexture,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  SphereGeometry,
  MeshBasicMaterial,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  Group,
  type Object3D,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import bodiesJson from '../../../data/bodies.json';
import careerJson from '../../../data/career.json';
import partsJson from '../../../data/parts.json';
import starterRocketJson from '../../../data/starter-rocket.json';
import techJson from '../../../data/tech.json';
import tuningJson from '../../../data/tuning.json';
import type { Blueprint } from '../../sim/data/blueprintSchema';
import { loadCatalog } from '../../sim/data/catalog';
import { assemble, type Assembly } from '../../sim/vessel/assemble';
import { blueprintFromStack, type StackEntry } from '../../sim/vessel/blueprint';
import { defaultParams } from '../../sim/vessel/builder';
import { buildAssemblyModel, type EngineInfo } from '../../render3d/partModels';
import { makeHeatShell, makePlasmaTrail, makePlume, makeStars, plumeShape, makeVaporCone, plumeColorsFor, resetEffects, tickEffects } from '../../render3d/effects';
import { GALLERY_SCENARIOS, scenarioById, type GalleryScenario } from './galleryScenarios';

/**
 * The 3D part gallery (3D look plan, milestone L0, 2026-12-20; `gallery3d.html`, published with the game): every visible part
 * as a lit 3D model, plus a few whole rockets, so the 3D look can be judged before the 3D flight view is built. Drawing only.
 */

const catalog = loadCatalog({ parts: partsJson, bodies: bodiesJson, tuning: tuningJson, career: careerJson, tech: techJson });

const single = (partId: string): Assembly => {
  const p = defaultParams(catalog, partId);
  return assemble(blueprintFromStack(partId, [{ id: 'part', partId, ...(p ? { params: p } : {}) } as StackEntry]), catalog);
};

interface Item {
  readonly label: string;
  readonly assembly: Assembly;
}

const visible = catalog.partList.filter((part) => !part.retired);
const rockets: Item[] = [
  { label: 'Starter rocket', assembly: assemble(starterRocketJson as unknown as Blueprint, catalog) },
  {
    label: 'Core with two boosters',
    assembly: assemble(
      {
        formatVersion: 5,
        name: 'gallery',
        parts: [
          { id: 'c', partId: 'capsule', attachedTo: null },
          { id: 't', partId: 'tank', params: { diameterM: 1, lengthM: 3 }, attachedTo: { instanceId: 'c', node: 'bottom' } },
          { id: 'e', partId: 'engine-a', attachedTo: { instanceId: 't', node: 'bottom' } },
          { id: 'rl', partId: 'radial-decoupler', attachedTo: { instanceId: 't', node: 'left', alongM: 1.2 } },
          { id: 'bl', partId: 'solid-motor', attachedTo: { instanceId: 'rl', node: 'left' } },
          { id: 'rr', partId: 'radial-decoupler', attachedTo: { instanceId: 't', node: 'right', alongM: 1.2 } },
          { id: 'br', partId: 'solid-motor', attachedTo: { instanceId: 'rr', node: 'right' } },
        ],
      } as unknown as Blueprint,
      catalog,
    ),
  },
];
const parts: Item[] = visible.map((part) => ({ label: part.name, assembly: single(part.id) }));

// --- Scene -----------------------------------------------------------------------------------------------------------------

const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;
document.body.append(renderer.domElement);

const labels = new CSS2DRenderer();
labels.setSize(window.innerWidth, window.innerHeight);
labels.domElement.className = 'labels';
document.body.append(labels.domElement);

const scene = new Scene();
scene.background = new Color(0x0b0f1a);
const stars = makeStars(900);
scene.add(stars);

let scenario: GalleryScenario = scenarioById(new URLSearchParams(window.location.search).get('scene'));

function skyTexture(top: string, horizon: string): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, top);
  g.addColorStop(1, horizon);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2, 256);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const camera = new PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.05, 2000);
const controls = new OrbitControls(camera, labels.domElement);
controls.enableDamping = true;

const hemi = new HemisphereLight(0x9cc4ff, 0x3a2f28, 0.55);
scene.add(hemi);
const sun = new DirectionalLight(0xfff4e0, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

const floorMaterial = new MeshStandardMaterial({ color: 0x1b2130, roughness: 0.95, metalness: 0 });
const floor = new Mesh(new PlaneGeometry(1, 1), floorMaterial);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// --- Layout: rows of models on the floor, each standing upright ------------------------------------------------------------

const GAP_M = 1.2;
const ROW_WIDTH_M = 34;
let segments = 48;
let models: { group: Group; item: Item }[] = [];
let headings: Group[] = [];
const bounds = new Box3();

function label(text: string, big = false): CSS2DObject {
  const el = document.createElement('div');
  el.className = big ? 'label label-big' : 'label';
  el.textContent = text;
  return new CSS2DObject(el);
}

function build(): void {
  for (const { group } of models) {
    group.traverse((o) => {
      if (o instanceof CSS2DObject) o.element.remove();
    });
    scene.remove(group);
  }
  for (const heading of headings) {
    heading.traverse((o) => {
      if (o instanceof CSS2DObject) o.element.remove();
    });
    scene.remove(heading);
  }
  models = [];
  headings = [];
  resetEffects();
  lightBudget = MAX_POINT_LIGHTS;
  bounds.makeEmpty();
  let z = 0;
  const place = (items: readonly Item[], title: string): void => {
    let x = 0;
    let rowDepth = 0;
    const heading = new Group();
    const headingLabel = label(title, true);
    headingLabel.position.set(-1, 0.05, z);
    heading.add(headingLabel);
    scene.add(heading);
    headings.push(heading);
    for (const item of items) {
      const model = buildAssemblyModel(item.assembly, { segments });
      // Measured before the effects, so a plume does not push the next model along the row.
      const box = new Box3().setFromObject(model);
      const plumeBelowM = decorate(model, box);
      const group = new Group();
      group.add(model);
      const size = box.getSize(new Vector3());
      if (x > 0 && x + size.x > ROW_WIDTH_M) {
        x = 0;
        z += rowDepth + GAP_M * 2.2;
        rowDepth = 0;
      }
      // Stand it on the floor, its left edge at x.
      // With a ground and burning engines, it hovers just above the pad so its plume shows (as at liftoff).
      const lift = scenario.ground && plumeBelowM > 0 ? plumeBelowM * 0.6 : 0;
      group.position.set(x - box.min.x, -box.min.y + lift, z - (box.min.z + box.max.z) / 2);
      const tag = label(item.label);
      tag.position.set((box.min.x + box.max.x) / 2, box.min.y - 0.05, box.max.z + 0.35);
      group.add(tag);
      group.userData.item = item;
      scene.add(group);
      models.push({ group, item });
      bounds.expandByObject(group);
      x += size.x + GAP_M;
      rowDepth = Math.max(rowDepth, size.z);
    }
    z += rowDepth + GAP_M * 4;
  };
  place(rockets, 'Rockets');
  place(parts, 'Every part');
  const size = bounds.getSize(new Vector3());
  const centre = bounds.getCenter(new Vector3());
  floor.scale.set(size.x + 20, size.z + 20, 1);
  floor.position.set(centre.x, 0, centre.z);
  const reach = Math.max(size.x, size.z) / 2 + 4;
  const cam = sun.shadow.camera;
  cam.left = -reach;
  cam.right = reach;
  cam.top = reach;
  cam.bottom = -reach;
  cam.near = 0.5;
  cam.far = 400;
  cam.updateProjectionMatrix();
  aimSun();
}

// --- Scenarios: light, sky, ground and effects ----------------------------------------------------------------------------

/** Point lights cost every lit pixel; the gallery keeps only a few (engine flames first, then lamps). */
const MAX_POINT_LIGHTS = 8;
let lightBudget = MAX_POINT_LIGHTS;

/** Adds the scenario's effects to one model, measured by its box before any effect. */
function decorate(model: Group, box: Box3): number {
  const s = scenario;
  let plumeBelowM = 0;
  if (s.heat > 0) {
    const flow = new Vector3(0, 1, 0);
    const rounds: Mesh[] = [];
    model.traverse((o) => {
      if (o instanceof Mesh && o.userData.round) rounds.push(o);
    });
    for (const mesh of rounds) mesh.add(makeHeatShell(mesh, flow, s.heat));
    const radius = Math.max(box.max.z, 0.3);
    model.add(makePlasmaTrail(box.max.y, radius, box.max.y - box.min.y));
  }
  if (s.vapor && box.max.y - box.min.y > 1.2) model.add(makeVaporCone(box.max.y, Math.max(box.max.z, 0.3)));
  const engines: Group[] = [];
  const lamps: Group[] = [];
  model.traverse((o) => {
    if (o instanceof Group && o.userData.engine) engines.push(o);
    if (o instanceof Group && o.userData.light) lamps.push(o);
  });
  if (s.plume) {
    for (const group of engines) {
      const engine = group.userData.engine as EngineInfo;
      group.add(makePlume(engine.kind, engine.exitRadiusM, s.plume));
      const reach = group.position.y - plumeShape(engine.exitRadiusM, s.plume, engine.kind).lengthM;
      plumeBelowM = Math.max(plumeBelowM, box.min.y - reach);
      if (s.engineLight && lightBudget > 0) {
        lightBudget -= 1;
        const light = new PointLight(plumeColorsFor(engine.kind).outer, 6 * engine.diameterM, 8 * engine.diameterM, 2);
        light.position.y = -engine.exitRadiusM * 1.5;
        group.add(light);
      }
    }
  }
  if (s.lightsOn) {
    for (const group of lamps) {
      const bulb = new Mesh(new SphereGeometry(0.06, 12, 8), new MeshBasicMaterial({ color: 0xfff6dd }));
      bulb.position.set(0, 0.06, 0.12);
      group.add(bulb);
      if (lightBudget > 0) {
        lightBudget -= 1;
        const light = new PointLight(0xfff1d0, 3, 10, 2);
        light.position.set(0, 0.1, 0.4);
        group.add(light);
      }
    }
  }
  return plumeBelowM;
}

/** Sky, ground, sun and ambient light for the scenario. Effects come with the next build. */
function applyScenario(): void {
  const s = scenario;
  scene.background = s.sky ? skyTexture(s.sky[0], s.sky[1]) : new Color(0x000003);
  stars.visible = s.sky === null;
  floor.visible = s.ground !== null;
  if (s.ground) floorMaterial.color.set(s.ground);
  hemi.color.set(s.ambient.sky);
  hemi.groundColor.set(s.ambient.ground);
  hemi.intensity = s.ambient.intensity;
  sun.color.set(s.sun.color);
  sun.intensity = s.sun.intensity;
  sun.visible = s.sun.intensity > 0;
  renderer.toneMappingExposure = s.exposure;
  aimSun();
}

let sunAngleDeg = 35;
function aimSun(): void {
  const centre = bounds.getCenter(new Vector3());
  const a = (sunAngleDeg * Math.PI) / 180;
  const up = (scenario.sun.elevationDeg * Math.PI) / 180;
  const across = 90 * Math.cos(up);
  sun.target.position.copy(centre);
  sun.position.set(centre.x - Math.cos(a) * across, 90 * Math.sin(up), centre.z + Math.sin(a) * across);
}

function frameAll(): void {
  const centre = bounds.getCenter(new Vector3());
  controls.target.set(centre.x, 1.5, centre.z);
  camera.position.set(centre.x - 6, 14, bounds.max.z + 22);
  controls.update();
}

function focus(object: Object3D): void {
  const box = new Box3().setFromObject(object);
  const centre = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3()).length();
  const dir = camera.position.clone().sub(controls.target).normalize();
  controls.target.copy(centre);
  camera.position.copy(centre).addScaledVector(dir, Math.max(size * 1.6, 3));
  controls.update();
}

// --- Controls on the page --------------------------------------------------------------------------------------------------

const panel = document.querySelector<HTMLDivElement>('#panel')!;
panel.innerHTML = `
  <h1>3D part gallery</h1>
  <p>Drag to turn. Right drag to move. Wheel to zoom. Double-click a part to look at it.</p>
  <label>Scenario <select id="scene">${GALLERY_SCENARIOS.map((x) => `<option value="${x.id}"${x.id === scenario.id ? ' selected' : ''}>${x.name}</option>`).join('')}</select></label>
  <label>Sun direction <input id="sun" type="range" min="0" max="360" value="${sunAngleDeg}"></label>
  <label>Roundness <select id="seg"><option>8</option><option>16</option><option>32</option><option selected>48</option><option>96</option></select></label>
  <label><input id="shadows" type="checkbox" checked> Shadows</label>
  <label><input id="spin" type="checkbox"> Turn the parts slowly</label>
  <button id="all">Show everything</button>`;
panel.querySelector<HTMLSelectElement>('#scene')!.addEventListener('change', (e) => {
  scenario = scenarioById((e.target as HTMLSelectElement).value);
  const url = new URL(window.location.href);
  url.searchParams.set('scene', scenario.id);
  window.history.replaceState(null, '', url);
  applyScenario();
  build();
});
panel.querySelector<HTMLInputElement>('#sun')!.addEventListener('input', (e) => {
  sunAngleDeg = Number((e.target as HTMLInputElement).value);
  aimSun();
});
panel.querySelector<HTMLSelectElement>('#seg')!.addEventListener('change', (e) => {
  segments = Number((e.target as HTMLSelectElement).value);
  build();
});
panel.querySelector<HTMLInputElement>('#shadows')!.addEventListener('change', (e) => {
  sun.castShadow = (e.target as HTMLInputElement).checked;
});
let spin = false;
panel.querySelector<HTMLInputElement>('#spin')!.addEventListener('change', (e) => {
  spin = (e.target as HTMLInputElement).checked;
  if (!spin) for (const { group } of models) group.children[0]!.rotation.y = 0;
});
panel.querySelector<HTMLButtonElement>('#all')!.addEventListener('click', frameAll);

const raycaster = new Raycaster();
labels.domElement.addEventListener('dblclick', (event) => {
  const pointer = new Vector2((event.clientX / window.innerWidth) * 2 - 1, -(event.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(models.map((m) => m.group), true)[0];
  if (!hit) return;
  let o: Object3D | null = hit.object;
  while (o && !o.userData.item) o = o.parent;
  if (o) focus(o);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  labels.setSize(window.innerWidth, window.innerHeight);
});

applyScenario();
build();
frameAll();

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (spin) {
    // Each model turns about its own centre line, to show that it is round all the way around.
    for (const { group } of models) group.children[0]!.rotation.y += dt * 0.5;
  }
  tickEffects(now / 1000);
  stars.position.copy(camera.position);
  controls.update();
  renderer.render(scene, camera);
  labels.render(scene, camera);
});
