import { describe, expect, it } from 'vitest';
import { withTier, type Pen } from './kit';
import {
  drawAtmoScoop,
  drawCryoCooler,
  drawCryoTank,
  drawInflatableTank,
  drawMagneticScoop,
  drawSphereTank,
  magScoopLayout,
} from './fusion';

interface Call {
  readonly op: string;
  readonly args: readonly unknown[];
}

function makeRecorder() {
  const calls: Call[] = [];
  const rec = (op: string) => (...args: unknown[]) => {
    calls.push({ op, args });
    return pen;
  };
  const pen = {
    rect: rec('rect'),
    ellipse: rec('ellipse'),
    roundRect: rec('roundRect'),
    circle: rec('circle'),
    poly: rec('poly'),
    moveTo: rec('moveTo'),
    lineTo: rec('lineTo'),
    fill: rec('fill'),
    stroke: rec('stroke'),
  };
  return { pen: pen as unknown as Pen, calls };
}

describe('fusion part art', () => {
  it('draws Sphere Tank as a circle matching its diameter', () => {
    const { pen, calls } = makeRecorder();
    withTier(2, () => drawSphereTank(pen, 0, 0, 3, 3));
    const circles = calls.filter((c) => c.op === 'circle');
    expect(circles.some((c) => c.args[2] === 1.5)).toBe(true);
  });

  it('draws Inflatable Sphere as a folded bundle when packed and a circle when inflated', () => {
    const packed = makeRecorder();
    withTier(2, () => drawInflatableTank(packed.pen, 0, 0, 1, 1.25, false));
    expect(packed.calls.filter((c) => c.op === 'roundRect').length).toBeGreaterThanOrEqual(3);
    expect(packed.calls.some((c) => c.op === 'circle' && (c.args[2] as number) >= 0.5)).toBe(false);

    const inflated = makeRecorder();
    withTier(2, () => drawInflatableTank(inflated.pen, 0, 0, 8, 8, true));
    expect(inflated.calls.some((c) => c.op === 'circle' && c.args[2] === 4)).toBe(true);
  });

  it('adds frost glaze and rime polygons to Cryo Tank', () => {
    const { pen, calls } = makeRecorder();
    withTier(2, () => drawCryoTank(pen, 0, 0, 3, 2));
    expect(calls.filter((c) => c.op === 'poly').length).toBeGreaterThanOrEqual(2);
  });

  it('draws Atmospheric Scoop as an intake with an opening and central diffuser cone', () => {
    const { pen, calls } = makeRecorder();
    withTier(2, () => drawAtmoScoop(pen, 0, 0, 1.5, 2));
    expect(calls.some((c) => c.op === 'ellipse')).toBe(true);
    expect(calls.filter((c) => c.op === 'poly').length).toBeGreaterThanOrEqual(3);
  });

  it('draws Magnetic Scoop as a stroked ring on either side of a hull', () => {
    for (const outward of [-1, 1]) {
      const { pen, calls } = makeRecorder();
      withTier(2, () => drawMagneticScoop(pen, 0, 0, 1.5, 0.5, outward, 0));
      expect(calls.filter((c) => c.op === 'ellipse').length).toBeGreaterThanOrEqual(4);
      expect(calls.filter((c) => c.op === 'stroke').length).toBeGreaterThanOrEqual(3);
    }
  });

  it('computes a monotonic Magnetic Scoop unfold layout that expands well past the part bounds', () => {
    for (const outward of [-1, 1]) {
      const stowed = magScoopLayout(0, 1.5, 0.5, outward, -0.2);
      const mid = magScoopLayout(0, 1.5, 0.5, outward, 0.5);
      const deployed = magScoopLayout(0, 1.5, 0.5, outward, 1.4);
      expect(stowed.unfold).toBe(0);
      expect(deployed.unfold).toBe(1);
      expect(mid.ringRx).toBeGreaterThan(stowed.ringRx);
      expect(deployed.ringRx).toBeGreaterThan(mid.ringRx);
      expect(mid.ringRy).toBeGreaterThan(stowed.ringRy);
      expect(deployed.ringRy).toBeGreaterThan(mid.ringRy);
      expect(deployed.ringRx * 2).toBeGreaterThan(0.5 * 10);
      expect(deployed.ringRy * 2).toBeGreaterThan(1.5 * 5);
      expect(stowed.netRings).toHaveLength(0);
      expect(deployed.netRings.length).toBeGreaterThanOrEqual(3);
      expect(deployed.spokes).toBeGreaterThanOrEqual(8);
      // Inner rim stays outward of the hull face (-outward * d / 2).
      const hullX = -outward * 0.25;
      expect((deployed.ringCx - outward * deployed.ringRx - hullX) * outward).toBeGreaterThan(0);
    }
  });

  it('draws concentric field coils and spokes when Magnetic Scoop is unfolded', () => {
    const stowed = makeRecorder();
    const deployed = makeRecorder();
    withTier(2, () => drawMagneticScoop(stowed.pen, 0, 0, 1.5, 0.5, 1, 0));
    withTier(2, () => drawMagneticScoop(deployed.pen, 0, 0, 1.5, 0.5, 1, 1));
    expect(deployed.calls.filter((c) => c.op === 'ellipse').length).toBeGreaterThan(stowed.calls.filter((c) => c.op === 'ellipse').length);
    expect(deployed.calls.filter((c) => c.op === 'stroke').length).toBeGreaterThan(stowed.calls.filter((c) => c.op === 'stroke').length);
  });

  it('draws Cryo-Cooler as a finned box across all detail tiers', () => {
    for (const tier of [0, 1, 2] as const) {
      for (const outward of [-1, 1]) {
        const { pen, calls } = makeRecorder();
        withTier(tier, () => drawCryoCooler(pen, 0, 0, 1, 0.5, outward));
        expect(calls.filter((c) => c.op === 'rect').length).toBeGreaterThanOrEqual(12);
      }
    }
  });
});
