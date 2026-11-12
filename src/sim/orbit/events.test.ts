import { describe, expect, it } from 'vitest';
import { testSim } from '../testing/sim';
import { nextOrbitEvent, timeToRadius } from './events';
import { elementsFromState } from './elements';
import { propagateKepler, type StateVector } from './kepler';

const sim = testSim();
const cradle = sim.bodies.bodies['cradle']!;
const lumen = sim.bodies.bodies['lumen']!;
const MU = cradle.mu;

describe('timeToRadius', () => {
  // Periapsis 720 km, apoapsis well above: an ellipse started at its periapsis, clockwise.
  const start: StateVector = { r: { x: 0, y: 720_000 }, v: { x: 2800, y: 0 } };
  const el = elementsFromState(start, MU);

  it('finds the outward and inward crossings, and they are where it says', () => {
    const radius = 1_000_000;
    const out = timeToRadius(start, MU, radius, 'outward')!;
    expect(out).toBeGreaterThan(0);
    const atOut = propagateKepler(start, MU, out);
    expect(Math.hypot(atOut.r.x, atOut.r.y)).toBeCloseTo(radius, 2);
    // From just outside, the way back in is the rest of the orbit less the same again.
    const outside = propagateKepler(start, MU, out + 1);
    const back = timeToRadius(outside, MU, radius, 'inward')!;
    expect(out + 1 + back + out).toBeCloseTo(el.periodS, 3);
    const atBack = propagateKepler(outside, MU, back);
    expect(Math.hypot(atBack.r.x, atBack.r.y)).toBeCloseTo(radius, 2);
    // Outward bound at the first, inward bound at the second.
    expect(atOut.r.x * atOut.v.x + atOut.r.y * atOut.v.y).toBeGreaterThan(0);
    expect(atBack.r.x * atBack.v.x + atBack.r.y * atBack.v.y).toBeLessThan(0);
  });

  it('returns null for a radius the orbit never reaches', () => {
    expect(timeToRadius(start, MU, el.apoapsisRadiusM + 1000, 'outward')).toBeNull();
    expect(timeToRadius(start, MU, 700_000, 'inward')).toBeNull();
    const circular: StateVector = { r: { x: 720_000, y: 0 }, v: { x: 0, y: Math.sqrt(MU / 720_000) } };
    expect(timeToRadius(circular, MU, 700_000, 'inward')).toBeNull();
  });

  it('returns zero when already past the radius', () => {
    expect(timeToRadius(start, MU, 800_000, 'inward')).toBe(0);
    expect(timeToRadius(start, MU, 700_000, 'outward')).toBe(0);
  });

  it('waits for the next orbit when the crossing has just been passed', () => {
    const radius = 1_000_000;
    const out = timeToRadius(start, MU, radius, 'outward')!;
    const later = propagateKepler(start, MU, out + 10);
    // Just outside now: the next outward crossing of a smaller radius is an orbit away.
    expect(timeToRadius(later, MU, 900_000, 'outward')).toBe(0);
    const inward = timeToRadius(later, MU, radius, 'inward')!;
    expect(inward).toBeGreaterThan(0);
    expect(inward).toBeLessThan(el.periodS);
  });

  it('on a hyperbola: an inward crossing only while inbound', () => {
    const periapsis: StateVector = { r: { x: 720_000, y: 0 }, v: { x: 0, y: 4000 } };
    const inbound = propagateKepler(periapsis, MU, -3000);
    const outbound = propagateKepler(periapsis, MU, 3000);
    const wait = timeToRadius(inbound, MU, 1_000_000, 'inward')!;
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThan(3000);
    expect(timeToRadius(outbound, MU, 1_000_000, 'inward')).toBeNull();
    expect(timeToRadius(outbound, MU, 50_000_000, 'outward')).toBeGreaterThan(0);
  });
});

describe('nextOrbitEvent', () => {
  it('is atmosphere entry around a body with air, at the top of the atmosphere', () => {
    // Apoapsis 300 km, periapsis inside the atmosphere.
    const start: StateVector = { r: { x: 0, y: 940_000 }, v: { x: 1700, y: 0 } };
    const event = nextOrbitEvent(start, cradle)!;
    expect(event.kind).toBe('atmosphereEntry');
    const at = propagateKepler(start, MU, event.inS);
    expect(Math.hypot(at.r.x, at.r.y) - cradle.radiusM).toBeCloseTo(70_000, 1);
  });

  it('is nothing for an orbit that stays above the atmosphere', () => {
    const speed = Math.sqrt(MU / 720_000);
    expect(nextOrbitEvent({ r: { x: 0, y: 720_000 }, v: { x: speed, y: 0 } }, cradle)).toBeNull();
  });

  it('is impact around an airless body, allowing for the height of the vessel', () => {
    const start: StateVector = { r: { x: 0, y: 230_000 }, v: { x: 300, y: 0 } };
    const event = nextOrbitEvent(start, lumen, 4)!;
    expect(event.kind).toBe('impact');
    const at = propagateKepler(start, lumen.mu, event.inS);
    expect(Math.hypot(at.r.x, at.r.y) - lumen.radiusM).toBeCloseTo(4, 2);
  });

  it('is immediate when already inside the atmosphere', () => {
    expect(nextOrbitEvent({ r: { x: 0, y: 660_000 }, v: { x: 2000, y: 0 } }, cradle)).toEqual({
      kind: 'atmosphereEntry',
      inS: 0,
    });
  });
});
