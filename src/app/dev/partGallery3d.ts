import {
  ACESFilmicToneMapping,
  Box3,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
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
import { buildAssemblyModel } from '../../render3d/partModels';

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

const floor = new Mesh(new PlaneGeometry(1, 1), new MeshStandardMaterial({ color: 0x1b2130, roughness: 0.95, metalness: 0 }));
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
      const group = new Group();
      group.add(model);
      const box = new Box3().setFromObject(model);
      const size = box.getSize(new Vector3());
      if (x > 0 && x + size.x > ROW_WIDTH_M) {
        x = 0;
        z += rowDepth + GAP_M * 2.2;
        rowDepth = 0;
      }
      // Stand it on the floor, its left edge at x.
      group.position.set(x - box.min.x, -box.min.y, z - (box.min.z + box.max.z) / 2);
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

let sunAngleDeg = 35;
function aimSun(): void {
  const centre = bounds.getCenter(new Vector3());
  const a = (sunAngleDeg * Math.PI) / 180;
  sun.target.position.copy(centre);
  sun.position.set(centre.x - Math.cos(a) * 60, 70, centre.z + Math.sin(a) * 60);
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
  <label>Sun direction <input id="sun" type="range" min="0" max="360" value="${sunAngleDeg}"></label>
  <label>Roundness <select id="seg"><option>8</option><option>16</option><option>32</option><option selected>48</option><option>96</option></select></label>
  <label><input id="shadows" type="checkbox" checked> Shadows</label>
  <label><input id="spin" type="checkbox"> Turn the parts slowly</label>
  <button id="all">Show everything</button>`;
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
  controls.update();
  renderer.render(scene, camera);
  labels.render(scene, camera);
});
