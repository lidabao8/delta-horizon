import { Container, Graphics } from 'pixi.js';

/**
 * 2026-12-20 speed pass: worlds that are only a few pixels across on the map (every world at the whole-system zoom, where
 * each is drawn at the 3 px floor) are drawn once into a Graphics of their own, centred on (0, 0), and only moved each frame.
 * A world is drawn again when its face, its turn or its sun has moved far enough to shift a drawn point by `REDRAW_PX`, or its
 * size has changed by `RESIZE_PX`; in between the drawing is scaled to the exact size. Drawing all of them again every frame,
 * with their full faces, was most of what made the whole-system map slow (about 30 ms of CPU a frame).
 *
 * At high time warp every world turns a lot each frame, so at most `REDRAW_BUDGET` stale worlds (the stalest first) are drawn
 * again per frame; a world with no drawing yet is always drawn.
 */

/** Worlds drawn this small or smaller (radius on screen, px) use the cache. Clouds start at 12 px, so none have any. */
export const TINY_WORLD_PX = 12;
/** A point of the drawing may lag this far (px) behind the world's turn or sun before it is drawn again. */
export const REDRAW_PX = 0.2;
/** A size change larger than this (px of radius) draws the world again; smaller ones only scale the drawing. */
export const RESIZE_PX = 0.25;
/** Most stale worlds drawn again in one frame. */
export const REDRAW_BUDGET = 4;

/** What the drawing of a tiny world depends on that changes over time. */
export interface TinyWorldKey {
  readonly radiusPx: number;
  /** Radius of everything drawn (rings included), px: how far a turn of the sun moves a point. */
  readonly outerPx: number;
  readonly rotationRad: number;
  readonly faceSpinRad: number;
  /** Direction of the world's sun (rad), or null when unlit. */
  readonly sunRad: number | null;
}

interface Entry {
  readonly graphics: Graphics;
  key: TinyWorldKey | null;
  /** Frame number of the last drawing. */
  drawnAt: number;
  used: boolean;
}

function angleGap(a: number, b: number): number {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return Math.min(d, 2 * Math.PI - d);
}

/** How far (px) the drawing for `drawn` is from what `now` needs: 0 when the same. */
export function staleness(drawn: TinyWorldKey, now: TinyWorldKey): number {
  const sun =
    drawn.sunRad === null || now.sunRad === null ? (drawn.sunRad === now.sunRad ? 0 : Infinity) : angleGap(drawn.sunRad, now.sunRad) * now.outerPx;
  return Math.max(
    angleGap(drawn.rotationRad, now.rotationRad) * now.radiusPx,
    angleGap(drawn.faceSpinRad, now.faceSpinRad) * now.radiusPx,
    sun,
    Math.abs(drawn.radiusPx - now.radiusPx) * (REDRAW_PX / RESIZE_PX),
  );
}

export class TinyWorlds {
  readonly container = new Container();
  private readonly entries = new Map<string, Entry>();
  private frame = 0;
  private pending: { entry: Entry; key: TinyWorldKey; x: number; y: number; draw: (g: Graphics) => void; stale: number }[] = [];

  /** Starts a frame: every world is hidden until shown again. */
  begin(): void {
    this.frame += 1;
    this.pending = [];
    for (const entry of this.entries.values()) {
      entry.used = false;
      entry.graphics.visible = false;
    }
  }

  /** Shows world `id` centred at (x, y); `draw` draws it centred on (0, 0) and is called only when the drawing is stale. */
  show(id: string, x: number, y: number, key: TinyWorldKey, draw: (g: Graphics) => void): void {
    let entry = this.entries.get(id);
    if (!entry) {
      entry = { graphics: new Graphics(), key: null, drawnAt: 0, used: false };
      this.entries.set(id, entry);
    }
    // Kept in the order the worlds are shown, as they were drawn into one Graphics before.
    this.container.addChild(entry.graphics);
    entry.used = true;
    entry.graphics.visible = true;
    entry.graphics.position.set(x, y);
    const stale = entry.key ? staleness(entry.key, key) : Infinity;
    if (stale > REDRAW_PX) this.pending.push({ entry, key, x, y, draw, stale });
    else entry.graphics.scale.set(key.radiusPx / entry.key!.radiusPx);
  }

  /** Ends a frame: draws the worlds that need it (new ones always, stale ones up to the budget, stalest first). */
  end(): void {
    const fresh = this.pending.filter((p) => p.entry.key === null);
    const stale = this.pending
      .filter((p) => p.entry.key !== null)
      .sort((a, b) => a.entry.drawnAt - b.entry.drawnAt || b.stale - a.stale);
    const redraw = [...fresh, ...stale.slice(0, REDRAW_BUDGET)];
    for (const p of redraw) {
      const g = p.entry.graphics;
      g.clear();
      g.scale.set(1);
      p.draw(g);
      p.entry.key = p.key;
      p.entry.drawnAt = this.frame;
    }
    for (const p of stale.slice(REDRAW_BUDGET)) p.entry.graphics.scale.set(p.key.radiusPx / p.entry.key!.radiusPx);
    this.pending = [];
    for (const [id, entry] of this.entries) {
      if (entry.used) continue;
      // Gone this frame (hidden, off screen, grown past the cache's size): drop its drawing.
      entry.graphics.destroy();
      this.entries.delete(id);
    }
  }
}
