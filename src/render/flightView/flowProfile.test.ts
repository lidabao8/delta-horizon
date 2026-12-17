import { describe, expect, it } from 'vitest';
import { curveY, faceCurve, makeFlowCurve, PROFILE_N, silhouetteRadius, softCones } from './flowProfile';

/** A core with two side boosters whose bases sit further down, like the user's rocket (drawing frame: y up the rocket). */
function rocket(): Float64Array {
  const rect = (x0: number, x1: number, y0: number, y1: number): number[] => [x0, y0, x1, y0, x1, y1, x0, y1];
  return Float64Array.from([...rect(-1.8, 1.8, 0, 9), ...rect(-4.7, -1.9, -4, 4.5), ...rect(1.9, 4.7, -4, 4.5), ...rect(-0.8, 0.8, -1.2, 0)]);
}

describe('smooth flow curves', () => {
  const quads = rocket();
  const radius = silhouetteRadius(quads, 0, 0);

  it('never lies downstream of the hull and stays close in front of it', () => {
    const face = makeFlowCurve();
    // Flying nose first.
    expect(faceCurve(quads, Math.PI / 2, 0, 0, radius, face)).toBe(true);
    for (let i = 0; i < PROFILE_N; i += 1) {
      const y = curveY(face, i);
      // Turned a quarter, the drawing's y becomes −x: the boosters' tops (y 4.5) face the air at x = −4.5 (the notch beside the core is filled).
      if (Math.abs(y) > 4.1 && Math.abs(y) < 4.6) {
        expect(face.v[i]!).toBeLessThanOrEqual(-4.5 + 1e-6);
        expect(face.v[i]!).toBeGreaterThan(-4.5 - 0.03 * radius);
      }
    }
  });

  it('moves continuously as the craft turns: no step from one tenth of a degree to the next', () => {
    const a = makeFlowCurve();
    const b = makeFlowCurve();
    let worst = 0;
    for (let deg = 0; deg < 360; deg += 0.5) {
      faceCurve(quads, (deg * Math.PI) / 180, 0.3, -1, radius, a);
      faceCurve(quads, ((deg + 0.1) * Math.PI) / 180, 0.3, -1, radius, b);
      for (let i = 0; i < PROFILE_N; i += 1) worst = Math.max(worst, Math.abs(a.v[i]! - b.v[i]!));
    }
    // A tenth of a degree turns the far edge about radius × 0.0017 m; the face may rise four times as fast as it runs across.
    expect(worst).toBeLessThan(5 * radius * 0.00175);
  });

  it('has no sharp corner along its length', () => {
    const face = makeFlowCurve();
    faceCurve(quads, 2.0, 0, 0, radius, face);
    const h = (2 * face.half) / (PROFILE_N - 1);
    for (let i = 1; i + 1 < PROFILE_N; i += 1) {
      const turn = Math.abs((face.v[i + 1]! - face.v[i]!) / h - (face.v[i]! - face.v[i - 1]!) / h);
      expect(turn).toBeLessThan(2.5);
    }
  });

  it('builds a shock that stands ahead of the face everywhere', () => {
    const face = makeFlowCurve();
    faceCurve(quads, 0.4, 0, 0, radius, face);
    const shock = makeFlowCurve();
    shock.half = face.half * 1.8;
    softCones(face.v, face.half, shock, 2.5, 0.35 * radius, 0.05 * radius, 0.06 * radius);
    for (let i = 0; i < PROFILE_N; i += 1) {
      const y = curveY(face, i);
      const j = Math.round(((y + shock.half) / (2 * shock.half)) * (PROFILE_N - 1));
      if (Math.abs(curveY(shock, j) - y) < 1e-3) expect(shock.v[j]!).toBeLessThan(face.v[i]!);
    }
  });
});
