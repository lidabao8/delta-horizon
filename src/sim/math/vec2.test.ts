import { describe, expect, it } from 'vitest';
import {
  VEC_ZERO,
  vadd,
  vaddScaled,
  vangle,
  vcross,
  vdist,
  vdot,
  vec,
  vlen,
  vlenSq,
  vlerp,
  vneg,
  vnorm,
  vperp,
  vpolar,
  vrot,
  vscale,
  vsub,
} from './vec2';

describe('vec2', () => {
  it('adds, subtracts, scales and negates', () => {
    expect(vadd(vec(1, 2), vec(3, -5))).toEqual({ x: 4, y: -3 });
    expect(vsub(vec(1, 2), vec(3, -5))).toEqual({ x: -2, y: 7 });
    expect(vscale(vec(1, -2), 3)).toEqual({ x: 3, y: -6 });
    expect(vaddScaled(vec(1, 2), vec(10, 20), 0.5)).toEqual({ x: 6, y: 12 });
    expect(vneg(vec(1, -2))).toEqual({ x: -1, y: 2 });
  });

  it('computes dot, cross, lengths and distance', () => {
    expect(vdot(vec(1, 2), vec(3, 4))).toBe(11);
    expect(vlenSq(vec(3, 4))).toBe(25);
    expect(vlen(vec(3, 4))).toBe(5);
    expect(vdist(vec(1, 1), vec(4, 5))).toBe(5);
  });

  it('cross is positive when the second vector is counter-clockwise from the first', () => {
    expect(vcross(vec(1, 0), vec(0, 1))).toBe(1);
    expect(vcross(vec(0, 1), vec(1, 0))).toBe(-1);
  });

  it('normalizes, and leaves the zero vector alone', () => {
    const n = vnorm(vec(3, 4));
    expect(n.x).toBeCloseTo(0.6, 15);
    expect(n.y).toBeCloseTo(0.8, 15);
    expect(vnorm(VEC_ZERO)).toEqual({ x: 0, y: 0 });
  });

  it('rotates counter-clockwise for positive angles (y up)', () => {
    const r = vrot(vec(1, 0), Math.PI / 2);
    expect(r.x).toBeCloseTo(0, 15);
    expect(r.y).toBeCloseTo(1, 15);
    expect(vperp(vec(1, 0))).toEqual({ x: -0, y: 1 });
    expect(vperp(vec(0, 1))).toEqual({ x: -1, y: 0 });
  });

  it('converts to and from polar form', () => {
    const p = vpolar(2, Math.PI / 6);
    expect(p.x).toBeCloseTo(Math.sqrt(3), 14);
    expect(p.y).toBeCloseTo(1, 14);
    expect(vangle(p)).toBeCloseTo(Math.PI / 6, 14);
    expect(vangle(vec(-1, 0))).toBe(Math.PI);
  });

  it('interpolates', () => {
    expect(vlerp(vec(0, 10), vec(10, 20), 0.25)).toEqual({ x: 2.5, y: 12.5 });
  });
});
