import { describe, expect, it } from 'vitest';
import { craftOffsetShare, mouseShare, panAfterZoom, panForZoomAbout } from './zoomAbout';

/** The world point at a screen offset from the centre, as the map's toScreen inverts it. */
const worldAt = (centre: { x: number; y: number }, zoom: number, ox: number, oy: number) => ({ x: centre.x + ox / zoom, y: centre.y - oy / zoom });

describe('panForZoomAbout', () => {
  it('keeps the point under the mouse in place, zooming in and out', () => {
    const centre = { x: 1e6, y: -2e6 };
    for (const [before, after] of [
      [1e-5, 2.5e-5],
      [3e-4, 1e-4],
    ] as const) {
      const target = worldAt(centre, before, 230, -140);
      const shift = panForZoomAbout(230, -140, before, after);
      const moved = worldAt({ x: centre.x + shift.x, y: centre.y + shift.y }, after, 230, -140);
      expect(moved.x).toBeCloseTo(target.x, 3);
      expect(moved.y).toBeCloseTo(target.y, 3);
    }
  });

  it('does not move near the centre, or when the zoom did not change', () => {
    expect(panForZoomAbout(10, 20, 1e-5, 2e-5, 40)).toEqual({ x: 0, y: 0 });
    expect(panForZoomAbout(300, 20, 1e-5, 1e-5, 40)).toEqual({ x: 0, y: 0 });
  });
});

describe('panAfterZoom (2026-12-13)', () => {
  const craftZoom = 3.5e-4;
  const mouse = { x: 420, y: -260 };
  /** Glides the zoom from one level to another in small steps, as the frames do; returns each frame's view offset in px. */
  const glide = (pan: { x: number; y: number }, from: number, to: number, craft: number | null) => {
    const frames: { pan: { x: number; y: number }; zoom: number }[] = [];
    let zoom = from;
    const steps = 1000;
    for (let i = 1; i <= steps; i += 1) {
      const next = from * Math.pow(to / from, i / steps);
      pan = panAfterZoom(pan, zoom, next, mouse, craft);
      zoom = next;
      frames.push({ pan, zoom });
    }
    return frames;
  };

  it('blends smoothly from the vessel to the mouse: no step moves the view more than a few pixels', () => {
    const frames = glide({ x: 0, y: 0 }, craftZoom, craftZoom / 1000, craftZoom);
    let last = { x: 0, y: 0 };
    for (const { pan, zoom } of frames) {
      const px = { x: -pan.x * zoom, y: pan.y * zoom };
      // The vessel's screen offset from the centre changes a little each frame, never in a jump.
      expect(Math.hypot(px.x - last.x, px.y - last.y)).toBeLessThan(6);
      last = px;
    }
    // Near the flight view's scale the vessel stayed in the middle; far out, the mouse led.
    expect(Math.hypot(frames[100]!.pan.x, frames[100]!.pan.y) * frames[100]!.zoom).toBeLessThan(1e-6);
    expect(mouseShare(frames.at(-1)!.zoom, craftZoom)).toBe(1);
  });

  it('brings an off-centre vessel exactly to the middle at the meeting zoom', () => {
    const start = { x: -150 / 1e-5, y: 90 / 1e-5 };
    const frames = glide(start, 1e-5, craftZoom, craftZoom);
    expect(Math.hypot(frames.at(-1)!.pan.x, frames.at(-1)!.pan.y)).toBe(0);
    let last = { x: 150, y: 90 };
    for (const { pan, zoom } of frames) {
      const px = { x: -pan.x * zoom, y: pan.y * zoom };
      expect(Math.hypot(px.x - last.x, px.y - last.y)).toBeLessThan(6);
      last = px;
    }
  });

  it('zooms about the mouse alone when not following a vessel', () => {
    const pan = { x: 1234, y: -567 };
    const after = panAfterZoom(pan, 1e-5, 2e-5, mouse, null);
    const shift = panForZoomAbout(mouse.x, mouse.y, 1e-5, 2e-5);
    expect(after).toEqual({ x: pan.x + shift.x, y: pan.y + shift.y });
  });

  it('shares run smoothly from all-vessel to all-mouse', () => {
    expect(mouseShare(craftZoom, craftZoom)).toBe(0);
    expect(mouseShare(craftZoom / 4, craftZoom)).toBe(0);
    expect(mouseShare(craftZoom / 32, craftZoom)).toBe(1);
    expect(craftOffsetShare(craftZoom / 4, craftZoom)).toBe(1);
    expect(craftOffsetShare(craftZoom, craftZoom)).toBe(0);
  });
});
