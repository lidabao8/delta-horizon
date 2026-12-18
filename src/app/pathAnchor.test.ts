import { describe, expect, it } from 'vitest';
import { anchorPath, legAt, pathFromNow } from './pathAnchor';
import { closestOnPath, pathPointAt } from './ghosts';
import { handlePullRateMS, handleRateScale } from './mapControls';
import { buildColoredLitRuns, buildDashedSegments } from '../render/mapView/thrustPathLayer';
import { PLAN_STEP_COLORS, planStepColor } from '../render/mapView/planColors';
import { blankStep, removeDraftStep, TEMPLATES } from '../ui/flightPlanEditor';

/** 2026-12-18, burn planner round 4: the drawn path's pieces, ghosts, handles and step removal. */
describe('the drawn plan path', () => {
  it('joins a path across spheres and starts it at the vessel', () => {
    // Leaving body "a" (at 0,0 now) into "b" (at 100,0 now): the crossing pair is the same place, seen from each body.
    const points = [
      { x: 1, y: 0, bodyId: 'a', timeS: 0 },
      { x: 50, y: 0, bodyId: 'a', timeS: 1 },
      { x: -30, y: 5, bodyId: 'b', timeS: 1 },
      { x: -20, y: 5, bodyId: 'b', timeS: 2 },
    ];
    const joined = anchorPath(points, (id) => (id === 'a' ? { x: 0, y: 0 } : { x: 100, y: 0 }));
    expect(joined.points[1]).toMatchObject({ x: 50, y: 0 });
    expect(joined.points[2]).toMatchObject({ x: 50, y: 0 });
    expect(joined.points[3]).toMatchObject({ x: 60, y: 0 });
    expect(legAt(joined.legs, 1.5)).toMatchObject({ bodyId: 'b', origin: { x: 80, y: -5 } });
    expect(legAt(joined.legs, 0.5, 'a')).toMatchObject({ bodyId: 'a' });
    expect(pathFromNow(points, 1.5, { x: 9, y: 9, bodyId: 'b', timeS: 1.5 })).toEqual([{ x: 9, y: 9, bodyId: 'b', timeS: 1.5 }, points[3]]);
    expect(pathFromNow(points, 5, null)).toEqual([]);
    expect(pathPointAt(joined.points, 2.5)).toBeNull();
    expect(pathPointAt(joined.points, 1.5)).toEqual({ x: 55, y: 0 });
  });

  it('draws only what is on the screen, at once even when the path runs a billion pixels off it, each step in its color', () => {
    const toScreen = (_: string, x: number, y: number): { x: number; y: number } => ({ x, y });
    const view = { width: 800, height: 600 };
    const huge = [
      { x: -1e9, y: 300, bodyId: '', step: 0 },
      { x: 1e9, y: 300, bodyId: '', step: 1 },
    ];
    const started = performance.now();
    const segments = buildDashedSegments(huge, toScreen, { view, marginPx: 0 });
    expect(performance.now() - started).toBeLessThan(50);
    expect(segments.length).toBeGreaterThan(40);
    expect(segments.length).toBeLessThan(80);
    expect(segments.every((seg) => seg.x0 >= -1e-6 && seg.x1 <= 800 + 1e-6 && seg.color === planStepColor(1))).toBe(true);
    // The dashes keep their phase: the clipped line's dashes are where the whole line's would be.
    const short = [
      { x: -100, y: 10, bodyId: '' },
      { x: 300, y: 10, bodyId: '' },
    ];
    const whole = buildDashedSegments(short, toScreen).filter((seg) => seg.x0 >= 0);
    const clipped = buildDashedSegments(short, toScreen, { view, marginPx: 0 });
    expect(clipped.slice(1).map((seg) => seg.x0)).toEqual(whole.slice(whole.length - clipped.length + 1).map((seg) => seg.x0));
    const lit = buildColoredLitRuns(
      [
        { x: -1e9, y: 10, bodyId: '', lit: true, step: 2 },
        { x: 1e9, y: 10, bodyId: '', lit: true, step: 2 },
      ],
      toScreen,
      view,
      0,
    );
    expect(lit).toHaveLength(1);
    expect(lit[0]!.color).toBe(PLAN_STEP_COLORS[2]);
    expect(lit[0]!.points.every((point) => point.x >= -1e-6 && point.x <= 800 + 1e-6)).toBe(true);
  });

  it('finds where the path passes nearest the target', () => {
    const points = Array.from({ length: 5000 }, (_, i) => ({ x: i, y: 0, bodyId: 'a', timeS: i }));
    const closest = closestOnPath(points, () => ({ x: 3210.4, y: 7 }), () => ({ x: 0, y: 0 }));
    expect(closest!.timeS).toBe(3210);
    expect(closest!.distanceM).toBeCloseTo(Math.hypot(0.4, 7), 6);
  });
});

describe('plan handles and steps', () => {
  it('changes a small burn slowly and a big one fast', () => {
    expect(handleRateScale(0)).toBe(1);
    expect(handlePullRateMS(20) * handleRateScale(5)).toBeLessThan(25);
    // From nothing, a full pull held reaches 900 km/s within a few seconds.
    let dv = 0;
    let seconds = 0;
    while (dv < 900_000 && seconds < 30) {
      dv += handlePullRateMS(90) * handleRateScale(dv) / 60;
      seconds += 1 / 60;
    }
    expect(seconds).toBeLessThan(6);
  });

  it('removes a step, and a burn picked on the map with the coast to it', () => {
    const coast = { ...blankStep('coast'), until: 'at' as const, untilValue: '100' };
    const node = blankStep('node');
    const removed = removeDraftStep([coast, node], 1);
    expect(typeof removed !== 'string' && removed.drafts).toEqual([]);
    const kept = removeDraftStep([coast, node, blankStep('burn')], 1);
    expect(typeof kept !== 'string' && kept.drafts.map((step) => step.kind)).toEqual(['coast', 'burn']);
    expect(removeDraftStep([], 0)).toBeTypeOf('string');
  });

  it('flies "Flip at halfway" burning until the brake must start, with a margin', () => {
    expect(TEMPLATES[0]!.steps()[0]).toMatchObject({ kind: 'burn', until: 'brakePoint' });
  });
});
