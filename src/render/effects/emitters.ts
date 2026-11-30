import type { Vec2 } from '../../sim/math/vec2';
import type { Assembly } from '../../sim/vessel/assemble';
import { firingNozzles, smokeRatePerS, type Quality } from './exhaust';
import type { ParticleLayer } from './particles';
import { isSideways } from '../../sim/vessel/assemble';
import { drawnX, type PlumeSource } from '../flightView/vesselGraphic';

/** What a vessel is doing with its RCS: the keys held (drawn from sim state, never stored). */
export interface RcsIntent {
  readonly along: number;
  readonly across: number;
  readonly steer: number;
}

/** The parts of a vessel the emitters need. */
export interface EmitterVessel {
  readonly id: string;
  /** Centre of mass relative to the body's centre (body-fixed axes are applied by `rotationRad`). */
  readonly r: Vec2;
  readonly angleRad: number;
  readonly comM: number;
  readonly comAcrossM: number;
}

/** A point of the vessel's drawing (x across with the sim's left as −x, y along the axis) as a body-relative position. */
export function drawingToBody(v: EmitterVessel, drawX: number, drawY: number): Vec2 {
  const alongM = drawY - v.comM;
  const acrossM = -drawX - v.comAcrossM;
  const cos = Math.cos(v.angleRad);
  const sin = Math.sin(v.angleRad);
  return { x: v.r.x + cos * alongM - sin * acrossM, y: v.r.y + sin * alongM + cos * acrossM };
}

/** A direction in the drawing (x right, y toward the nose) as a body-relative direction. */
export function drawingDirection(v: EmitterVessel, dx: number, dy: number): Vec2 {
  const along = dy;
  const across = -dx;
  const cos = Math.cos(v.angleRad);
  const sin = Math.sin(v.angleRad);
  return { x: cos * along - sin * across, y: sin * along + cos * across };
}

const toBodyFixed = (p: Vec2, rotationRad: number): Vec2 => {
  const cos = Math.cos(-rotationRad);
  const sin = Math.sin(-rotationRad);
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
};

/** Makes exhaust smoke and RCS jets in the one particle layer. Holds only the fractional puffs owed to each source. */
export class Emitters {
  private readonly owed = new Map<string, number>();
  /** Where each source's nozzle was last frame (body-fixed), so this frame's puffs are spread along the path between. */
  private readonly lastAt = new Map<string, Vec2>();
  private seed = 0x1badf00d;

  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private due(key: string, perS: number, dtS: number): number {
    const total = (this.owed.get(key) ?? 0) + perS * dtS;
    const count = Math.floor(total);
    this.owed.set(key, total - count);
    return count;
  }

  reset(): void {
    this.owed.clear();
    this.lastAt.clear();
  }

  /** Smoke from each lit engine: puffs that hang in the air, sprayed along the ground when the nozzle is close to it. */
  smoke(layer: ParticleLayer, vessel: EmitterVessel, sources: readonly PlumeSource[], pressureFraction: number, quality: Quality, clearanceM: (source: PlumeSource) => number, rotationRad: number, dtS: number): void {
    for (const source of sources) {
      if (source.turnRad !== undefined) continue;
      // Milestone LF: a launch cloud. With the flame pressed against the ground, smoke pours out along it much faster.
      const near = !source.up && clearanceM(source) < source.nozzleWidthM * 6;
      const key = `${vessel.id}/${source.id}`;
      const at = toBodyFixed(drawingToBody(vessel, source.x, source.y), rotationRad);
      const before = this.lastAt.get(key);
      this.lastAt.set(key, at);
      // A jump (a new vessel, warp) is not a path; anything a rocket can fly is.
      const pathM = before && dtS > 0 ? Math.hypot(at.x - before.x, at.y - before.y) : 0;
      const from = before && dtS > 0 && pathM < 20_000 * dtS + 50 ? before : at;
      const speedMS = from === at || dtS <= 0 ? 0 : pathM / dtS;
      const baseRate = smokeRatePerS(source.output, pressureFraction, quality) * (near ? 1.8 : 1);
      // Fast, the puffs come often enough to touch along the path (no gaps), capped, each shorter-lived and fainter so the
      // trail costs and weighs about the same.
      const startSizeM = source.nozzleWidthM * 1.8;
      const ratePerS = baseRate > 0 ? Math.min(Math.max(baseRate, speedMS / (startSizeM * 0.5)), Math.max(baseRate, 260)) : 0;
      const thin = baseRate > 0 ? Math.max(0.3, Math.sqrt(baseRate / ratePerS)) : 1;
      const lifeS = Math.max(0.7, Math.min(near ? 4.5 : 3.5, (baseRate * 3.5) / Math.max(1e-6, ratePerS) + 0.4));
      const owedBefore = this.owed.get(key) ?? 0;
      const count = this.due(key, ratePerS, dtS);
      if (count === 0) continue;
      // Spread this frame's puffs along the nozzle's path since the last frame, each aged by when in the frame it was
      // made, with a little jitter so the spacing is not regular.
      const dir = drawingDirection(vessel, 0, source.up ? 1 : -1);
      const down = toBodyFixed(dir, rotationRad);
      for (let i = 0; i < count; i += 1) {
        // When in the frame this puff was due: 0 at its start, 1 now.
        const f = ratePerS * dtS > 0 ? Math.min(1, Math.max(0, (i + 1 - owedBefore - this.random() * 0.85) / (ratePerS * dtS))) : 1;
        const px = from.x + (at.x - from.x) * f;
        const py = from.y + (at.y - from.y) * f;
        // Along the ground, outward from the nozzle, when the flame is pressed against it; otherwise a slow drift behind.
        const side = this.random() < 0.5 ? -1 : 1;
        const speed = near ? 12 + 14 * this.random() : 2 + 4 * this.random();
        const vx = near ? -down.y * side * speed : down.x * speed;
        const vy = near ? down.x * side * speed : down.y * speed;
        layer.emit({
          x: px + (this.random() - 0.5) * source.nozzleWidthM * 0.4,
          y: py,
          ageS: Math.max(0, (1 - f) * dtS),
          vx,
          vy,
          lifeS,
          startSizeM,
          endSizeM: source.nozzleWidthM * (near ? 11 : 7.5),
          startColor: 0xffd9a0,
          endColor: 0xeeeef2,
          alpha: 0.78 * thin * Math.min(1, source.output + 0.2) * Math.min(1, Math.sqrt(pressureFraction) * 1.3),
        });
      }
    }
  }

  /** A small short jet from each RCS nozzle that fires for the keys held, in the direction its exhaust goes. */
  rcs(layer: ParticleLayer, vessel: EmitterVessel, assembly: Assembly, intent: RcsIntent, dtS: number): void {
    for (const part of assembly.allParts) {
      if (!part.def.rcs || part.reversed || isSideways(part)) continue;
      const half = part.diameterM / 2;
      const nozzle = Math.min(part.diameterM, part.heightM) * 0.35;
      const cx = drawnX(part);
      // The drawing puts a block's outward nozzle on +x unless the block is on the sim's left (drawing −x).
      const outwardRight = !(part.acrossM > 0);
      const nozzles = firingNozzles(intent.along, intent.across, intent.steer, outwardRight, part.centreM > vessel.comM);
      for (const n of nozzles) {
        const drawX = n.end === 'outward' ? cx + n.dx * half : cx;
        const drawY = n.end === 'top' ? part.bottomM + part.heightM : n.end === 'bottom' ? part.bottomM : part.bottomM + part.heightM / 2;
        const count = this.due(`${vessel.id}/${part.instanceId}/${n.end}`, 22, dtS);
        if (count === 0) continue;
        for (let i = 0; i < count; i += 1) {
          const speed = 7 + 3 * this.random();
          layer.emit({
            // In the vessel's own drawing frame: the jet rides with it, however fast it moves.
            x: drawX,
            y: drawY,
            vx: n.dx * speed,
            vy: n.dy * speed,
            vesselId: vessel.id,
            lifeS: 0.45,
            startSizeM: Math.max(0.16, nozzle * 0.8),
            endSizeM: Math.max(0.5, nozzle * 2.4),
            startColor: 0xffffff,
            endColor: 0xd8e4f2,
            alpha: 0.75,
          });
        }
      }
    }
  }
}
