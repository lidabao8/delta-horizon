import { describe, expect, it } from 'vitest';
import { maxTerrainM } from '../bodies/terrain';
import { testSim } from '../testing/sim';
import { findNextEvent, timeToRadius } from './events';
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

describe('findNextEvent', () => {
  const options = { clearanceM: 0, searchOrbits: 3 };
  const find = (state: StateVector, body = cradle, clearanceM = 0) =>
    findNextEvent(state, body, 0, sim.bodies, { ...options, clearanceM });

  it('is atmosphere entry around a body with air, at the top of the atmosphere', () => {
    // Apoapsis 300 km, periapsis inside the atmosphere.
    const start: StateVector = { r: { x: 0, y: 940_000 }, v: { x: 1700, y: 0 } };
    const { event } = find(start);
    expect(event!.kind).toBe('atmosphereEntry');
    const at = propagateKepler(start, MU, event!.inS);
    expect(Math.hypot(at.r.x, at.r.y) - cradle.radiusM).toBeCloseTo(70_000, 1);
  });

  it('is nothing for a low orbit: it never reaches the air or Lumen, so no search is made', () => {
    const speed = Math.sqrt(MU / 720_000);
    expect(find({ r: { x: 0, y: 720_000 }, v: { x: speed, y: 0 } })).toEqual({ event: null, closest: null });
  });

  it('is impact around an airless body, allowing for the height of the vessel', () => {
    const start: StateVector = { r: { x: 0, y: 230_000 }, v: { x: 300, y: 0 } };
    const { event } = find(start, lumen, 4);
    expect(event!.kind).toBe('impact');
    const at = propagateKepler(start, lumen.mu, event!.inS);
    // Milestone LF: measured from the top of the highest hills, where the vessel could first touch.
    expect(Math.hypot(at.r.x, at.r.y) - lumen.radiusM - maxTerrainM(lumen)).toBeCloseTo(4, 2);
  });

  it('is immediate when already inside the atmosphere', () => {
    expect(find({ r: { x: 0, y: 660_000 }, v: { x: 2000, y: 0 } }).event).toEqual({ kind: 'atmosphereEntry', inS: 0 });
  });

  it('is leaving the sphere of influence on an escape path from Lumen', () => {
    const start: StateVector = { r: { x: 0, y: 250_000 }, v: { x: 900, y: 0 } };
    const { event } = find(start, lumen);
    expect(event!.kind).toBe('soiExit');
    const at = propagateKepler(start, lumen.mu, event!.inS);
    expect(Math.hypot(at.r.x, at.r.y)).toBeCloseTo(lumen.soiRadiusM, 0);
  });

  it('does not leave again at once when it has just arrived at the boundary moving inward', () => {
    // On the boundary, heading in on a path that swings round and leaves later.
    const start: StateVector = { r: { x: lumen.soiRadiusM, y: 0 }, v: { x: -700, y: 250 } };
    const { event } = find(start, lumen);
    expect(event!.kind).toBe('soiExit');
    expect(event!.inS).toBeGreaterThan(1000);
  });

  /** A transfer ellipse from low orbit whose apoapsis reaches Lumen's distance, timed to arrive with Lumen. */
  const transfer = (leadRad: number): StateVector => {
    const r1 = 720_000;
    const r2 = 11_500_000;
    const a = (r1 + r2) / 2;
    const speed = Math.sqrt(MU * (2 / r1 - 1 / a));
    const half = Math.PI * Math.sqrt(a ** 3 / MU);
    // Lumen starts on +x and moves clockwise; aim for where it will be after the half orbit.
    const lumenAngle = -(2 * Math.PI * half) / lumen.orbit!.periodS + leadRad;
    const departure = lumenAngle + Math.PI;
    return {
      r: { x: r1 * Math.cos(departure), y: r1 * Math.sin(departure) },
      // Clockwise: velocity a quarter turn behind the radius.
      v: { x: speed * Math.sin(departure), y: -speed * Math.cos(departure) },
    };
  };

  it('finds an encounter with Lumen on a well-timed transfer, at the edge of its sphere of influence', () => {
    const start = transfer(0);
    const { event, closest } = find(start);
    expect(event).toMatchObject({ kind: 'soiEntry', childId: 'lumen' });
    expect(closest).toBeNull();
    const vessel = propagateKepler(start, MU, event!.inS).r;
    const moon = propagateKepler(lumen.orbit!.epochState, MU, event!.inS).r;
    expect(Math.hypot(vessel.x - moon.x, vessel.y - moon.y)).toBeCloseTo(lumen.soiRadiusM, 0);
  });

  it('with bad timing finds no encounter, reports the closest approach, and ends at the search horizon', () => {
    const start = transfer(Math.PI);
    const { event, closest } = find(start);
    const period = elementsFromState(start, MU).periodS;
    expect(event!.kind).toBe('searchHorizon');
    expect(event!.inS).toBeCloseTo(3 * period, 3);
    expect(closest!.childId).toBe('lumen');
    expect(closest!.distanceM).toBeGreaterThan(lumen.soiRadiusM);
    // It really is the closest: nearby times are no nearer.
    const separation = (t: number): number => {
      const vessel = propagateKepler(start, MU, t).r;
      const moon = propagateKepler(lumen.orbit!.epochState, MU, t).r;
      return Math.hypot(vessel.x - moon.x, vessel.y - moon.y);
    };
    expect(separation(closest!.inS)).toBeCloseTo(closest!.distanceM, 0);
    for (let t = 0; t <= 3 * period; t += period / 400) {
      expect(separation(t)).toBeGreaterThan(closest!.distanceM - 2000);
    }
  });
});
