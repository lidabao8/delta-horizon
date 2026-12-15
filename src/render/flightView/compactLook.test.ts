import { describe, expect, it } from 'vitest';
import type { ArcView } from './arc';
import { clipToSquare, ringInView, wedgeInView } from './compactLook';

const view = (focusX: number, focusY: number, viewRadiusM: number): ArcView => ({
  centreX: -focusX,
  centreY: -focusY,
  focusAngleRad: Math.atan2(focusY, focusX),
  focusDistanceM: Math.hypot(focusX, focusY),
  viewRadiusM,
  zoom: 1000 / viewRadiusM,
});

/** Area of a polygon (x, y pairs). */
const area = (p: readonly number[]): number => {
  let sum = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    sum += p[i]! * p[j + 1]! - p[j]! * p[i + 1]!;
  }
  return Math.abs(sum) / 2;
};

describe('the flight view pieces of the Maw and Lantern (Milestone T)', () => {
  it('clips to the square round the view', () => {
    expect(area(clipToSquare([-10, -10, 10, -10, 10, 10, -10, 10], 1))).toBeCloseTo(4, 9);
    expect(clipToSquare([5, 5, 6, 5, 6, 6], 1)).toEqual([]);
  });

  it('fills the whole view when the view is inside the ring, and nothing when it is outside', () => {
    const inside = ringInView(view(5e10, 0, 1e3), 4e10, 6e10);
    expect(area(inside)).toBeCloseTo(4e6, -2);
    expect(ringInView(view(5e10, 0, 1e3), 1e10, 2e10)).toEqual([]);
    expect(ringInView(view(1e9, 0, 1e3), 4e10, 6e10)).toEqual([]);
  });

  it('cuts a ring edge straight through the middle of the view where the edge crosses it', () => {
    // The inner edge at 4e10 passes through the focus: about half the view is in the ring.
    const piece = ringInView(view(4e10, 0, 1e3), 4e10, 6e10);
    expect(area(piece) / 4e6).toBeCloseTo(0.5, 3);
  });

  it('draws a whole ring when zoomed far out, with its hole left empty', () => {
    const piece = ringInView(view(0, 0, 1e11), 4e10, 6e10);
    expect(area(piece)).toBeCloseTo(Math.PI * (6e10 ** 2 - 4e10 ** 2), -19);
  });

  it('puts a beam wedge over the view only when the beam points at it', () => {
    expect(wedgeInView(view(1e6, 0, 1e3), 0, 0.087, 1e11).length).toBeGreaterThan(0);
    expect(wedgeInView(view(1e6, 0, 1e3), Math.PI / 2, 0.087, 1e11)).toEqual([]);
  });
});
