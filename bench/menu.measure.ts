import { it } from 'vitest';
import { installFakeCanvas } from './fakeCanvas';
import { registerMonotoneFill } from '../src/render/monotoneFill';
installFakeCanvas();
registerMonotoneFill();
import { Container, Graphics } from 'pixi.js';
import { buildContextBatches } from '../node_modules/pixi.js/lib/scene/graphics/shared/utils/buildContextBatches.mjs';
import { GpuGraphicsContext } from '../node_modules/pixi.js/lib/scene/graphics/shared/GraphicsContextSystem.mjs';
import { SceneBackdrop } from '../src/render/sceneBackdrop';
import { SCENE_FADE_S, SCENE_HOLD_S } from '../src/render/menuScenes/cycle';
import { starterRocket } from '../src/sim/testing/catalog';
import { testSim } from '../src/sim/testing/sim';

/**
 * 2026-12-18: what the main menu's cycling backdrop costs on the CPU, with no browser: the still drawing of each scene (made
 * once per screen size) and a frame while each scene holds and fades, each including cutting changed Graphics into triangles
 * as Pixi does before it draws. GPU time is not measured. Run: npx vitest run --config bench/vitest.config.ts bench/menu.measure.ts
 */

const W = 1600;
const H = 1000;

function triangulate(root: Container, tally: { ms: number; verts: number }): void {
  if (!root.visible || root.alpha <= 0) return;
  if (root instanceof Graphics && root.context.dirty) {
    const g = new GpuGraphicsContext();
    const t = performance.now();
    buildContextBatches(root.context, g);
    tally.ms += performance.now() - t;
    tally.verts += g.geometryData.vertices.length / 2;
    root.context.dirty = false;
  }
  for (const child of root.children) triangulate(child, tally);
}

it('menu backdrop frame cost', () => {
  const backdrop = new SceneBackdrop(testSim(), starterRocket());
  const names: string[] = [];
  backdrop.onScene = (caption) => names.push(caption.title);
  backdrop.show('menu');
  const slot = SCENE_HOLD_S + SCENE_FADE_S;
  const rows: string[] = [];
  for (let scene = 0; scene < 9; scene += 1) {
    // The frame that first shows the scene's half-way point (its still drawing made half a slot ahead), then 120 frames of hold.
    const t0 = 1000 + scene * slot;
    const first = performance.now();
    backdrop.update(W, H, t0 + slot * 0.5 - SCENE_FADE_S + 0.01 + (scene === 0 ? 0 : 0));
    const firstTally = { ms: 0, verts: 0 };
    triangulate(backdrop.container, firstTally);
    const firstMs = performance.now() - first;
    const times: number[] = [];
    let verts = 0;
    for (let i = 0; i < 120; i += 1) {
      const t = performance.now();
      backdrop.update(W, H, t0 + 1 + i / 60);
      const tally = { ms: 0, verts: 0 };
      triangulate(backdrop.container, tally);
      times.push(performance.now() - t);
      verts = tally.verts;
    }
    // A frame in the middle of the fade into the next scene.
    const fade: number[] = [];
    for (let i = 0; i < 60; i += 1) {
      const t = performance.now();
      backdrop.update(W, H, t0 + SCENE_HOLD_S + 0.5 + i / 60);
      triangulate(backdrop.container, { ms: 0, verts: 0 });
      fade.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    fade.sort((a, b) => a - b);
    rows.push(`${String(scene + 1).padStart(2)}  first ${firstMs.toFixed(1).padStart(7)} ms  hold median ${times[60]!.toFixed(2).padStart(6)} ms  p95 ${times[114]!.toFixed(2).padStart(6)} ms  fade median ${fade[30]!.toFixed(2).padStart(6)} ms  rebuilt verts/frame ${verts}`);
  }
  console.log(rows.join('\n'));
  console.log('captions:', names.join(' | '));
});
