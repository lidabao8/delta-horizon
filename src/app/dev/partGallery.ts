import { Application, Container, Graphics, Text } from 'pixi.js';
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
import { placeStrut } from '../../sim/vessel/freeBuilder';
import { withStoredPlaces } from '../../sim/vessel/placement';
import { drawParachute } from '../../render/flightView/parachute';
import { drawVessel } from '../../render/flightView/vesselGraphic';
import { BUILDER_LIGHT, PartLightingFilter, lightInDrawing, litShapes } from '../../render/partLighting';
import { TIER_1_PX_PER_M, TIER_2_PX_PER_M, tierFor } from '../../render/parts/kit';
import { TANK_SKIN_ORDER } from '../../render/tankSkins';

/**
 * The part gallery (Milestone PA, dev only, `/gallery.html`): every visible part and every state it can be drawn in, side by side,
 * each at builder scale under the builder's light and a flight sun, and at the two smaller scales where details drop out (tier 1
 * and tier 0). Used to review the part art by eye and by screenshot.
 */

const catalog = loadCatalog({ parts: partsJson, bodies: bodiesJson, tuning: tuningJson, career: careerJson, tech: techJson });

interface Item {
  readonly label: string;
  readonly assembly: Assembly;
  readonly legsOut?: number;
  readonly panels?: Readonly<Record<string, number>>;
  readonly inFlight?: boolean;
  readonly canopy?: { readonly dragAreaM2: number; readonly open: number };
  /** Shown at the largest scale, never shrunk to fit. */
  readonly fixed?: boolean;
}

const single = (partId: string, params?: StackEntry['params']): Assembly => {
  const p = params ?? defaultParams(catalog, partId);
  return assemble(blueprintFromStack(partId, [{ id: 'part', partId, ...(p ? { params: p } : {}) }]), catalog);
};
const stack = (entries: readonly StackEntry[]): Assembly => assemble(blueprintFromStack('stack', entries), catalog);
const design = (parts: Blueprint['parts']): Assembly => assemble({ formatVersion: 5, name: 'gallery', parts }, catalog);

/** A core with a booster on a radial decoupler, and a strut placed end to end from the core to the booster. */
function struttedBooster(): Assembly {
  const placed = withStoredPlaces(
    {
      formatVersion: 5,
      name: 'gallery',
      parts: [
        { id: 't', partId: 'tank', params: { diameterM: 1, lengthM: 3 }, attachedTo: null },
        { id: 'rd', partId: 'radial-decoupler', attachedTo: { instanceId: 't', node: 'left', alongM: 1.5 } },
        { id: 'b', partId: 'tank', params: { diameterM: 1, lengthM: 2 }, attachedTo: { instanceId: 'rd', node: 'left' } },
      ],
    },
    catalog,
  );
  const result = placeStrut(placed, catalog, { x: 0, y: -0.75 }, { x: -1.25, y: 0.25 });
  return assemble(result.ok ? result.rocket : placed, catalog);
}

const sections: { title: string; items: Item[] }[] = [];

const visible = catalog.partList.filter((part) => !part.retired);
sections.push({ title: 'Every part', items: visible.map((part) => ({ label: part.name, assembly: single(part.id) })) });

const engines = visible.filter((part) => part.engine);
// At one scale, so their sizes compare (`fixed`).
sections.push({ title: 'Engines at one scale', items: engines.map((e) => ({ label: e.name, assembly: single(e.id), fixed: true })) });

sections.push({
  title: 'Tanks: sizes and skins',
  items: [
    { label: '0.5 × 0.375', assembly: single('tank', { diameterM: 0.5, lengthM: 0.375 }) },
    { label: '1 × 1.5', assembly: single('tank', { diameterM: 1, lengthM: 1.5 }) },
    { label: '2 × 6', assembly: single('tank', { diameterM: 2, lengthM: 6 }) },
    { label: '4 × 9.5', assembly: single('tank', { diameterM: 4, lengthM: 9.5 }) },
    ...TANK_SKIN_ORDER.map((skin) => ({ label: skin, assembly: single('tank', { diameterM: 1, lengthM: 2, ...(skin === 'white' ? {} : { skin }) }) })),
  ],
});

const shrouded: StackEntry[] = [
  { id: 't', partId: 'tank', params: { diameterM: 1, lengthM: 1.5 } },
  { id: 'e', partId: 'engine-a' },
  { id: 'd', partId: 'decoupler' },
  { id: 'b', partId: 'tank', params: { diameterM: 1, lengthM: 1.5 } },
];
sections.push({
  title: 'Structure states',
  items: [
    { label: 'solid motor 2 × 6', assembly: single('solid-motor', { diameterM: 2, lengthM: 6 }) },
    { label: 'solid motor 0.5 × 1', assembly: single('solid-motor', { diameterM: 0.5, lengthM: 1 }) },
    { label: 'struts end to end', assembly: struttedBooster() },
    { label: 'decoupler 50% taper', assembly: single('decoupler', { diameterM: 1.25, lengthM: 0.5, topFraction: 0.5 }) },
    { label: 'shroud (builder)', assembly: stack(shrouded) },
    { label: 'shroud (flight)', assembly: stack(shrouded), inFlight: true },
    { label: 'port facing up', assembly: stack([{ id: 'p', partId: 'docking-port' }, { id: 't', partId: 'tank' }]) },
    { label: 'port facing down', assembly: stack([{ id: 't', partId: 'tank' }, { id: 'p', partId: 'docking-port' }]) },
    { label: 'side port', assembly: design([{ id: 't', partId: 'tank', attachedTo: null }, { id: 'p', partId: 'side-docking-port', attachedTo: { instanceId: 't', node: 'right', alongM: 0.75 } }]) },
    { label: 'booster on radial', assembly: design([
      { id: 't', partId: 'tank', params: { diameterM: 1, lengthM: 3 }, attachedTo: null },
      { id: 'rd', partId: 'radial-decoupler', attachedTo: { instanceId: 't', node: 'left', alongM: 1.5 } },
      { id: 'b', partId: 'solid-motor', attachedTo: { instanceId: 'rd', node: 'left' } },
      { id: 's', partId: 'strut', attachedTo: { instanceId: 't', node: 'right', alongM: 1.5 } },
      { id: 'r', partId: 'rcs-block', attachedTo: { instanceId: 't', node: 'right', alongM: 2.6 } },
    ]) },
  ],
});

const lander = design([
  { id: 'capsule', partId: 'capsule', attachedTo: null },
  { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
  { id: 'engine', partId: 'engine-l', attachedTo: { instanceId: 'tank', node: 'bottom' } },
  { id: 'leg-l', partId: 'landing-leg', mirror: 'leg-r', attachedTo: { instanceId: 'tank', node: 'left', alongM: 2 } },
  { id: 'leg-r', partId: 'landing-leg', mirror: 'leg-l', attachedTo: { instanceId: 'tank', node: 'right', alongM: 2 } },
]);
const sat = design([
  { id: 'probe', partId: 'probe-core', attachedTo: null },
  { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 2.5 }, attachedTo: { instanceId: 'probe', node: 'bottom' } },
  { id: 'sa', partId: 'solar-array', attachedTo: { instanceId: 'tank', node: 'left', alongM: 1.2 } },
  { id: 'rad', partId: 'radiator', attachedTo: { instanceId: 'tank', node: 'right', alongM: 1.2 } },
  { id: 'dish', partId: 'dish-antenna', attachedTo: { instanceId: 'probe', node: 'right', alongM: 0.25 } },
]);
const big = design([
  { id: 'reactor', partId: 'reactor', attachedTo: null },
  { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 3 }, attachedTo: { instanceId: 'reactor', node: 'bottom' } },
  { id: 'sal', partId: 'solar-array-large', attachedTo: { instanceId: 'tank', node: 'left', alongM: 1.5 } },
]);
sections.push({
  title: 'Moving states',
  items: [
    { label: 'legs folded', assembly: lander, legsOut: 0 },
    { label: 'legs half', assembly: lander, legsOut: 0.5 },
    { label: 'legs out', assembly: lander, legsOut: 1 },
    { label: 'arrays folded', assembly: sat },
    { label: 'arrays half', assembly: sat, panels: { sa: 0.5, rad: 0.5, dish: 0.5 } },
    { label: 'arrays out', assembly: sat, panels: { sa: 1, rad: 1, dish: 1 } },
    { label: 'large array out', assembly: big, panels: { sal: 1 } },
    { label: 'inflatable inflated', assembly: stack([{ id: 'c', partId: 'capsule' }, { id: 's', partId: 'inflatable-shield', params: { inflated: true } }]) },
    { label: 'main canopy', assembly: single('parachute'), canopy: { dragAreaM2: 1600, open: 1 } },
    { label: 'drogue canopy', assembly: single('drogue-chute'), canopy: { dragAreaM2: 20, open: 1 } },
    { label: 'starter rocket', assembly: assemble(starterRocketJson as unknown as Blueprint, catalog) },
  ],
});

/** The scales each item is shown at: builder-lit and sun-lit at tier 2, then tier 1 and tier 0 at their own small scales. */
const VIEWS: { pxPerM: number; light: 'builder' | 'sun' }[] = [
  { pxPerM: 80, light: 'builder' },
  { pxPerM: 80, light: 'sun' },
  { pxPerM: TIER_1_PX_PER_M * 1.6, light: 'sun' },
  { pxPerM: TIER_1_PX_PER_M * 0.6, light: 'sun' },
];
// `?only=<text>` keeps the items whose label contains it; `?px=<n>` sets the largest scale (pixels per metre).
const query = new URLSearchParams(window.location.search);
const only = query.get('only')?.toLowerCase().split(',');
const MAX_BOX_PX = Number(query.get('box') ?? 360);
if (query.get('px')) for (const view of VIEWS.slice(0, 2)) view.pxPerM = Number(query.get('px'));
const PAD = 14;

async function main(): Promise<void> {
  const app = new Application();
  await app.init({ background: 0x2b3440, width: 1600, height: 400, antialias: true, preference: 'webgl', autoStart: false, resolution: 1 });
  document.body.style.margin = '0';
  document.body.style.background = '#2b3440';
  document.body.appendChild(app.canvas);
  const stage = app.stage;
  const lit: { graphic: Graphics; light: PartLightingFilter; sun: boolean }[] = [];
  let y = PAD;
  const width = 1600;
  for (const section of sections) {
    if (only) section.items = section.items.filter((item) => only.some((word) => item.label.toLowerCase().includes(word) || section.title.toLowerCase().includes(word)));
    if (section.items.length === 0) continue;
    const title = new Text({ text: section.title, style: { fill: 0xffffff, fontSize: 22, fontFamily: 'sans-serif', fontWeight: 'bold' } });
    title.position.set(PAD, y);
    stage.addChild(title);
    y += 34;
    let x = PAD;
    let rowH = 0;
    for (const item of section.items) {
      const a = item.assembly;
      // Its size in metres, measured from a drawing of it (with its canopy, if any).
      const probe = new Container();
      const probeHull = new Graphics();
      drawVessel(probeHull, a, item.legsOut ?? 0, item.inFlight ?? false, item.panels ?? {});
      probe.addChild(probeHull);
      if (item.canopy) {
        const canopy = new Graphics();
        drawParachute(canopy, item.canopy.dragAreaM2, item.canopy.open);
        canopy.position.set(0, a.heightM);
        probe.addChild(canopy);
      }
      const measured = probe.getLocalBounds();
      const spanW = Math.max(0.5, measured.width);
      const spanH = Math.max(0.5, measured.height);
      probe.destroy({ children: true });
      // The builder scale, shrunk if the item would not fit its box.
      const big = item.fixed ? VIEWS[0]!.pxPerM * 0.6 : Math.min(VIEWS[0]!.pxPerM, MAX_BOX_PX / spanH, (MAX_BOX_PX * 1.4) / spanW);
      const cellViews = VIEWS.map((view, index) => (index < 2 ? { ...view, pxPerM: big } : view));
      const cellW = cellViews.reduce((sum, view) => sum + Math.max(28, spanW * view.pxPerM) + 10, 0);
      const cellH = Math.max(...cellViews.map((view) => spanH * view.pxPerM)) + 24;
      if (x + cellW > width - PAD && x > PAD) {
        x = PAD;
        y += rowH + 16;
        rowH = 0;
      }
      const label = new Text({ text: item.label, style: { fill: 0xcfd6e2, fontSize: 13, fontFamily: 'sans-serif' } });
      label.position.set(x, y);
      stage.addChild(label);
      let vx = x;
      for (const view of cellViews) {
        const graphic = new Graphics();
        drawVessel(graphic, a, item.legsOut ?? 0, item.inFlight ?? false, item.panels ?? {}, view.pxPerM === big ? tierFor(Math.max(big, TIER_2_PX_PER_M)) : tierFor(view.pxPerM));
        const holder = new Container();
        holder.addChild(graphic);
        if (item.canopy) {
          const canopy = new Graphics();
          drawParachute(canopy, item.canopy.dragAreaM2, item.canopy.open);
          canopy.position.set(0, a.heightM);
          holder.addChild(canopy);
        }
        const bounds = holder.getLocalBounds();
        holder.scale.set(view.pxPerM, -view.pxPerM);
        const w = Math.max(28, bounds.width * view.pxPerM);
        holder.position.set(vx - bounds.x * view.pxPerM + (w - bounds.width * view.pxPerM) / 2, y + 20 + (bounds.y + bounds.height) * view.pxPerM);
        stage.addChild(holder);
        const light = new PartLightingFilter();
        light.setShapes(litShapes(a, item.inFlight ?? false));
        graphic.filters = [light];
        lit.push({ graphic, light, sun: view.light === 'sun' });
        vx += w + 10;
      }
      rowH = Math.max(rowH, cellH);
      x += cellW + 18;
    }
    y += rowH + 30;
  }
  app.renderer.resize(width, y);
  for (const { graphic, light, sun } of lit) light.setLight(graphic, sun ? lightInDrawing(Math.PI / 2 + 0.6, Math.PI / 2) : BUILDER_LIGHT, 1);
  app.render();
  (window as unknown as { __galleryReady?: boolean }).__galleryReady = true;
}

void main();
