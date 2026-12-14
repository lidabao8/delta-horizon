import { describe, expect, it } from 'vitest';
import { bodyRootStateAt, bodyStateAt, buildBodySystem, getBody, starOf, type BodySystem } from '../bodies/system';
import type { BodyDef } from '../data/bodySchema';
import { vlen, type Vec2 } from '../math/vec2';
import { testSim } from '../testing/sim';
import type { SimContext } from '../world/context';
import { boilOffRates, starDistance } from '../world/fuelUpkeep';
import { assemble } from '../vessel/assemble';
import { blueprintFromStack } from '../vessel/blueprint';
import { segmentHitsSphere, sunlightAt } from './sunlight';

/**
 * Milestone N step N5: light and boil-off come from the vessel's own star. Halcyon's system keeps every number it had; a dim
 * red star lights its planet by its luminosity; between the stars there is no light and boil-off sits at its floor.
 */
const base = testSim();
const REF = base.catalog.tuning.power!.solarReferenceDistanceM;

/** `sunlightAt` as it was before Milestone N, when the star was the root at the origin. */
function oldSunlight(system: BodySystem, bodyId: string, r: Vec2, timeS: number, referenceDistanceM: number) {
  const host = getBody(system, bodyId);
  const hostRoot = bodyRootStateAt(system, bodyId, timeS).r;
  const distanceM = vlen({ x: hostRoot.x + r.x, y: hostRoot.y + r.y });
  const flux = distanceM > 0 ? (referenceDistanceM / distanceM) ** 2 : 0;
  if (host.isStar) return { flux, lit: true };
  const sun: Vec2 = { x: -hostRoot.x, y: -hostRoot.y };
  const blockedBy = (centre: Vec2, radiusM: number): boolean => segmentHitsSphere(r, sun, centre, radiusM);
  if (blockedBy({ x: 0, y: 0 }, host.radiusM)) return { flux, lit: false };
  for (const childId of host.childIds) {
    const child = getBody(system, childId);
    if (blockedBy(bodyStateAt(child, timeS).r, child.radiusM)) return { flux, lit: false };
  }
  if (host.parentId !== null) {
    const parent = getBody(system, host.parentId);
    if (!parent.isStar) {
      const away = bodyStateAt(host, timeS).r;
      if (blockedBy({ x: -away.x, y: -away.y }, parent.radiusM)) return { flux, lit: false };
    }
  }
  return { flux, lit: true };
}

// A dim red star of Cinder's brightness with a planet where its light equals Cradle's (6.2×10⁸ m), for the tests before Cinder
// and Gloam are in the data.
const emberDef = base.catalog.bodies['ember']!;
const dimDef: BodyDef = { ...base.catalog.bodies['halcyon']!, id: 'dim', name: 'Dim', position: { xM: 4e15, yM: 0 }, soiRadiusM: 5e11, gravParamM3S2: 1.6e17, radiusM: 1.05e7, luminosity: 0.0017, temperatureK: 3000 };
const worldDef: BodyDef = { ...emberDef, id: 'dimworld', name: 'Dimworld', parent: 'dim', orbit: { semiMajorAxisM: Math.sqrt(0.0017) * REF, eccentricity: 0, argPeriapsisRad: 0, meanAnomalyAtEpochRad: 0, direction: 'ccw' } };
delete (worldDef as { surfaceHeat?: unknown }).surfaceHeat;
const sim: SimContext = { catalog: base.catalog, bodies: buildBodySystem([...base.catalog.bodyList, dimDef, worldDef]) };

describe('sunlight from the vessel’s own star', () => {
  it('is bit for bit what it was everywhere in Halcyon’s system', () => {
    for (const body of base.bodies.list) {
      if (starOf(base.bodies, body.id)?.id !== 'halcyon') continue;
      for (const timeS of [0, 4321.5, 8.7e6, 2.2e9]) {
        for (const r of [{ x: body.radiusM * 1.3, y: 0 }, { x: -body.radiusM * 2, y: body.radiusM * 0.7 }, { x: 0, y: -body.radiusM - 120_000 }]) {
          expect(sunlightAt(base.bodies, body.id, r, timeS, REF)).toEqual(oldSunlight(base.bodies, body.id, r, timeS, REF));
        }
      }
    }
  });

  it('a dim star lights its planet by its luminosity: at √0.0017 of the reference distance, Cradle’s light', () => {
    const over = sunlightAt(sim.bodies, 'dimworld', { x: -(emberDef.radiusM + 100_000), y: 0 }, 0, REF);
    expect(over.lit).toBe(true);
    expect(over.flux).toBeCloseTo(1, 2);
  });

  it('there is no light between the stars', () => {
    expect(sunlightAt(sim.bodies, 'neighborhood', { x: 3e12, y: 0 }, 0, REF)).toEqual({ flux: 0, lit: false });
  });
});

describe('boil-off from the vessel’s own star', () => {
  const tanks = assemble(
    blueprintFromStack('Tanks', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'd', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 3, fuel: 'deuterium' } },
      { id: 'he3', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 3, fuel: 'helium3' } },
    ]),
    sim.catalog,
  );
  const fusion = sim.catalog.tuning.fusion!;

  it('is bit for bit what it was in Halcyon’s system', () => {
    for (const bodyId of ['cradle', 'rust', 'aster', 'halcyon', 'lumen']) {
      const r = { x: 3e6, y: -2e6 };
      const star = starDistance(base.bodies, bodyId, r, 9e6);
      const at = bodyRootStateAt(base.bodies, bodyId, 9e6).r;
      expect(star).toEqual({ distanceM: Math.hypot(at.x + r.x, at.y + r.y), luminosity: 1 });
      expect(boilOffRates(tanks, star.distanceM, sim, star.luminosity)).toEqual(boilOffRates(tanks, star.distanceM, sim));
    }
  });

  it('between the stars sits at the interstellar floor (Milestone R, user 2026-12-14: 0.02, not the 0.25 floor inside a system)', () => {
    const star = starDistance(sim.bodies, 'neighborhood', { x: 2e15, y: 0 }, 0);
    expect(star.distanceM).toBe(Infinity);
    const rates = boilOffRates(tanks, star.distanceM, sim, star.luminosity);
    expect(rates.get('d')).toBeCloseTo((fusion.fuels.deuterium.boilOffPerDay * fusion.boilOffInterstellarFloor!) / 86_400, 15);
    expect(rates.get('he3')).toBeCloseTo((fusion.fuels.helium3.boilOffPerDay * fusion.boilOffInterstellarFloor!) / 86_400, 15);
    expect(fusion.boilOffInterstellarFloor).toBe(0.02);
    // Inside a system the floor is today's.
    expect(fusion.boilOffSunFloor).toBe(0.25);
    const far = boilOffRates(tanks, 1e30, sim).get('d')!;
    expect(far).toBeCloseTo((fusion.fuels.deuterium.boilOffPerDay * fusion.boilOffSunFloor) / 86_400, 15);
  });

  it('at a dim star’s planet as at Cradle: the same light, so the same rate', () => {
    const star = starDistance(sim.bodies, 'dimworld', { x: 1e6, y: 0 }, 0);
    expect(star.luminosity).toBe(0.0017);
    const rate = boilOffRates(tanks, star.distanceM, sim, star.luminosity).get('d')!;
    expect(rate * 86_400).toBeCloseTo(fusion.fuels.deuterium.boilOffPerDay, 4);
  });
});
