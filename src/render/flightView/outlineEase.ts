import type { Vec2 } from '../../sim/math/vec2';

/** Time constant for the effects' outline following the vessel's turn in the flow frame (seconds, 2026-12-17). */
export const OUTLINE_TAU_S = 0.1;

interface Eased {
  points: Vec2[];
  lastTimeS: number;
}

/**
 * Eases each vessel's outline in the flow frame (x downstream, y across) over about 0.1 s, point by point, so the simple-drawing
 * effects (`flowFx.ts`) follow a turn smoothly instead of jumping with each frame's angle. Drawing only. The outline must keep
 * its point count; a new count (another vessel shape) starts over.
 */
export class OutlineEase {
  private readonly vessels = new Map<string, Eased>();

  sample(vesselId: string, target: readonly Vec2[], nowS: number): Vec2[] {
    const prev = this.vessels.get(vesselId);
    if (!prev || prev.points.length !== target.length) {
      const fresh = { points: target.map((p) => ({ x: p.x, y: p.y })), lastTimeS: nowS };
      this.vessels.set(vesselId, fresh);
      return fresh.points;
    }
    const dtS = Math.max(0, nowS - prev.lastTimeS);
    prev.lastTimeS = nowS;
    // A long gap (a pause, a tab switch, a jump to another vessel) catches up at once.
    const k = dtS > 0.5 ? 1 : 1 - Math.exp(-dtS / OUTLINE_TAU_S);
    for (let i = 0; i < target.length; i += 1) {
      const p = prev.points[i]!;
      const t = target[i]!;
      prev.points[i] = { x: p.x + (t.x - p.x) * k, y: p.y + (t.y - p.y) * k };
    }
    return prev.points;
  }

  prune(activeVesselIds: ReadonlySet<string>): void {
    for (const id of this.vessels.keys()) if (!activeVesselIds.has(id)) this.vessels.delete(id);
  }

  clear(): void {
    this.vessels.clear();
  }
}
