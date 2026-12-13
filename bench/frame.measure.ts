import { it } from 'vitest';
import { installFakeCanvas } from './fakeCanvas';
import { fastTriangles, monotoneTriangles, registerMonotoneFill } from '../src/render/monotoneFill';
installFakeCanvas();
if (!process.env.DH_OLD_FILL) registerMonotoneFill();
import { Container, Graphics } from 'pixi.js';
import { buildContextBatches } from '../node_modules/pixi.js/lib/scene/graphics/shared/utils/buildContextBatches.mjs';
import { GpuGraphicsContext } from '../node_modules/pixi.js/lib/scene/graphics/shared/GraphicsContextSystem.mjs';
import { FlightScene } from '../src/app/flightScene';
import { FlightView } from '../src/render/flightView/flightView';
import { MapView } from '../src/render/mapView/mapView';
import { starterRocket } from '../src/sim/testing/catalog';
import { testSim } from '../src/sim/testing/sim';
import { findScenario, SCENARIOS } from '../src/sim/world/scenarios';
import { profile } from './profile';
import earcut from 'earcut';
import type { Command } from '../src/sim/world/commands';

/**
 * 2026-12-13 speed pass: what one drawn frame costs on the CPU, with no browser.
 * Each frame runs the scene's step and frame (or the map's update), then builds
 * the triangles of every changed Graphics the way Pixi does before it draws
 * (buildContextBatches). GPU time is not measured. Run: npm run bench:frame
 * Options: DH_BENCH=<part of a scene name> runs only those scenes; DH_PROFILE=1 prints where the time goes;
 * DH_WHO=1 the Graphics that cost most to cut into triangles; DH_SHAPES=1 the outlines that cost most (MONO: the
 * fast monotone cut, EARCUT: Pixi's own); DH_SWEEP (below) a row of map zooms; DH_OLD_FILL=1 Pixi's own cutting only.
 */

const W = 1600;
const H = 1000;
const sim = testSim();

function fastUsed(pts: number[]): boolean {
  const a = fastTriangles(pts);
  const b = earcut(pts);
  return a.length !== b.length || a.some((v, i) => v !== b[i]);
}
void monotoneTriangles;
const who = new Map<string, number>();
const shapes = new Map<string, number>();
const whoVerts = new Map<string, number>();
const gpu = new WeakMap<object, GpuGraphicsContext>();
interface Tally { triMs: number; vertices: number; rebuilt: number; graphics: number }
function triangulate(root: Container, tally: Tally): void {
  if (!root.visible || root.alpha <= 0) return;
  if (root instanceof Graphics) {
    tally.graphics += 1;
    const ctx = root.context;
    if (ctx.dirty && process.env.DH_SHAPES) {
      for (const ins of ctx.instructions) {
        if (ins.action !== 'fill') continue;
        const style = (ins.data as { style: { color: number; fill?: unknown } }).style;
        for (const prim of (ins.data as { path: { shapePath: { shapePrimitives: { shape: { type: string; points?: number[] }; holes?: unknown[] }[] } } }).path.shapePath.shapePrimitives) {
          if (prim.shape.type !== 'polygon' || !prim.shape.points) continue;
          const t = performance.now();
          earcut(prim.shape.points);
          const dt = performance.now() - t;
          const pts = prim.shape.points;
          const fast = fastTriangles(pts) !== null && pts.length >= 48 && fastUsed(pts);
          const key = `${fast ? 'MONO' : 'EARCUT'} color ${style.color.toString(16).padStart(6, '0')} fill ${style.fill ? 'gradient' : 'flat'} pts~${2 ** Math.round(Math.log2(prim.shape.points.length / 2))}`;
          shapes.set(key, (shapes.get(key) ?? 0) + dt);
        }
      }
    }
    if (ctx.dirty) {
      let g = gpu.get(ctx);
      if (!g) gpu.set(ctx, (g = new GpuGraphicsContext()));
      g.reset();
      const t = performance.now();
      buildContextBatches(ctx, g);
      const dt = performance.now() - t;
      tally.triMs += dt;
      if (process.env.DH_WHO) {
        let path = '';
        for (let c: Container | null = root; c; c = c.parent) path = `${c.label || c.constructor.name}[${c.parent ? c.parent.children.indexOf(c) : 0}]/` + path;
        who.set(path, (who.get(path) ?? 0) + dt);
        whoVerts.set(path, g.geometryData.vertices.length / 2);
      }
      tally.vertices += g.geometryData.vertices.length / 2;
      tally.rebuilt += 1;
      ctx.dirty = false;
    }
  }
  for (const child of root.children) triangulate(child, tally);
}

interface Result { name: string; median: number; p95: number; tri: number; draw: number; verts: number; rebuilt: number; graphics: number }
const results: Result[] = [];

function percentile(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
}

function measure(name: string, frames: number, frame: () => Container): void {
  const totals: number[] = [];
  const tris: number[] = [];
  const draws: number[] = [];
  let last: Tally = { triMs: 0, vertices: 0, rebuilt: 0, graphics: 0 };
  for (let i = 0; i < frames + 10; i += 1) {
    const t0 = performance.now();
    const root = frame();
    const t1 = performance.now();
    const tally: Tally = { triMs: 0, vertices: 0, rebuilt: 0, graphics: 0 };
    triangulate(root, tally);
    const t2 = performance.now();
    if (i >= 10) {
      totals.push(t2 - t0);
      tris.push(tally.triMs);
      draws.push(t1 - t0);
      last = tally;
    }
  }
  if (process.env.DH_SHAPES) {
    console.log(`-- ${name}: earcut time by polygon (ms over all frames)`);
    for (const [k, v] of [...shapes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`${v.toFixed(0).padStart(6)}  ${k}`);
    shapes.clear();
  }
  if (process.env.DH_WHO) {
    console.log(`-- ${name}: Graphics by triangulation time (ms over all frames)`);
    for (const [k, v] of [...who.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`${v.toFixed(0).padStart(6)}  ${whoVerts.get(k)} verts  ${k}`);
    who.clear();
  }
  results.push({
    name,
    median: percentile(totals, 0.5),
    p95: percentile(totals, 0.95),
    tri: percentile(tris, 0.5),
    draw: percentile(draws, 0.5),
    verts: last.vertices,
    rebuilt: last.rebuilt,
    graphics: last.graphics,
  });
}

function flightScene(scenarioId: string, setup: Command[] = [], warmSteps = 60): { scene: FlightScene; view: FlightView } {
  const view = new FlightView(sim.catalog);
  const scene = new FlightScene(sim, findScenario(scenarioId).build(sim, starterRocket()), view, () => {});
  for (const c of setup) scene.queue(c);
  for (let i = 0; i < warmSteps; i += 1) scene.step(new Set(), []);
  return { scene, view };
}

function flight(name: string, scenarioId: string, setup: Command[] = [], frames = 120, zoom?: number): void {
  const { scene, view } = flightScene(scenarioId, setup);
  if (zoom !== undefined) (scene as unknown as { zoom: number; zoomTarget: number }).zoom = (scene as unknown as { zoomTarget: number }).zoomTarget = zoom;
  measure(name, frames, () => {
    scene.step(new Set(), []);
    scene.frame(1, W, H);
    return view.container;
  });
}

function map(name: string, scenarioId: string, focus: { kind: 'body' | 'vessel'; id: string } | null, zoom: number, frames = 120): void {
  const { scene } = flightScene(scenarioId, [], 5);
  const view = new MapView();
  if (focus) view.setFocus(focus);
  view.setZoom(zoom);
  measure(name, frames, () => {
    scene.step(new Set(), []);
    view.update(scene.mapFrame(W, H));
    return view.container;
  });
}

const only = process.env.DH_BENCH;
const want = (name: string) => !only || name.includes(only);

it('frame costs', async () => {
  const burn: Command[] = [{ type: 'setThrottle', value: 1 }, { type: 'stage' }];
  const scenes: [string, () => void][] = [
    ['flight pad (starter, idle)', () => flight('flight pad (starter, idle)', 'pad')],
    ['flight pad launch (starter, burning)', () => flight('flight pad launch (starter, burning)', 'pad', burn)],
    ['flight low orbit Cradle', () => flight('flight low orbit Cradle', 'low-orbit')],
    ['flight low orbit zoomed out', () => flight('flight low orbit zoomed out', 'low-orbit', [], 120, 0.002)],
    ['flight reentry', () => flight('flight reentry', 'reentry')],
    ['flight crowd', () => flight('flight crowd', 'crowd')],
    ['flight fusion Tempest (burning)', () => flight('flight fusion Tempest (burning)', 'fusion-tempest', [{ type: 'setThrottle', value: 1 }, { type: 'stage' }])],
    ['flight side parts burning', () => flight('flight side parts burning', 'side-parts', burn)],
    ['map low orbit (default)', () => map('map low orbit (default)', 'low-orbit', null, 4e-5)],
    ['map system wide', () => map('map system wide', 'low-orbit', { kind: 'body', id: 'halcyon' }, 1e-9)],
    ['map deep zoom on vessel', () => map('map deep zoom on vessel', 'low-orbit', null, 5e-2)],
    ['map deep zoom on Tempest', () => map('map deep zoom on Tempest', 'fusion-tempest', { kind: 'body', id: 'tempest' }, 5e-2)],
    ['map deep zoom on vessel at Tempest', () => map('map deep zoom on vessel at Tempest', 'fusion-tempest', null, 5e-2)],
    ['map near zoom on vessel at Tempest', () => map('map near zoom on vessel at Tempest', 'fusion-tempest', null, 2e-3)],
    ['map mid zoom on Tempest', () => map('map mid zoom on Tempest', 'fusion-tempest', { kind: 'body', id: 'tempest' }, 1e-4)],
    ['map deep zoom on Titanus', () => map('map deep zoom on Titanus', 'fusion-tempest', { kind: 'body', id: 'titanus' }, 5e-2)],
    ['map mid zoom on Titanus', () => map('map mid zoom on Titanus', 'fusion-tempest', { kind: 'body', id: 'titanus' }, 1e-5)],
    ['map deep zoom on Cradle', () => map('map deep zoom on Cradle', 'low-orbit', { kind: 'body', id: 'cradle' }, 5e-2)],
  ];
  // DH_SWEEP=scenario:body|vessel:zoom,zoom,... measures the map at each zoom (to find the slow ones).
  if (process.env.DH_SWEEP) {
    const [scenario, target, zooms] = process.env.DH_SWEEP.split(':');
    for (const z of zooms!.split(',')) {
      const focus = target === 'vessel' ? null : { kind: 'body' as const, id: target! };
      scenes.push([`sweep ${target} ${z}`, () => map(`sweep ${scenario} ${target} ${z}`, scenario!, focus, Number(z), 40)]);
    }
  }
  for (const [n, run] of scenes) if (want(n)) {
    if (process.env.DH_PROFILE) await profile(n, run);
    else run();
  }
  const f = (x: number) => x.toFixed(2).padStart(7);
  console.log('\nscene                                    total  p95    draw   tris   verts   rebuilt/graphics');
  for (const r of results) console.log(`${r.name.padEnd(38)}${f(r.median)}${f(r.p95)}${f(r.draw)}${f(r.tri)}${String(Math.round(r.verts)).padStart(8)}  ${r.rebuilt}/${r.graphics}`);
  void SCENARIOS;
});
