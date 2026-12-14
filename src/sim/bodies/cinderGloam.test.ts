import { describe, expect, it } from 'vitest';
import { regionAt } from '../career/experiments';
import { elementsFromState } from '../orbit/elements';
import { sunlightAt } from '../power/sunlight';
import { capsuleOnly, testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { vesselKinematics } from '../world/kinematics';
import { toRails } from '../world/rails';
import { spawnInFlight, spawnLanded } from '../world/spawn';
import { activeVessel, emptyWorld } from '../world/state';
import { stepPhysics } from '../world/step';
import { landedHeatFailureInS } from '../world/surfaceHeat';
import { tickWorld, warpToIndex } from '../world/warp';
import { longitudeAt } from './rotation';
import { bodyRootStateAt, bodyStateAt, getBody, starOf } from './system';

/** Milestone N step N6: the red dwarf Cinder and its tidally locked planet Gloam. */
const sim = testSim();
const cinder = getBody(sim.bodies, 'cinder');
const gloam = getBody(sim.bodies, 'gloam');

describe('Cinder', () => {
  it('sits 4×10¹⁵ m (0.42 light-years) from Halcyon, fixed, with its own sphere and dim red light', () => {
    expect(cinder.parentId).toBe('neighborhood');
    expect(cinder.isStar).toBe(true);
    const at = bodyRootStateAt(sim.bodies, 'cinder', 1e9).r;
    expect(Math.hypot(at.x, at.y)).toBeCloseTo(4e15, -3);
    expect(Math.hypot(at.x, at.y) / 9.4607e15).toBeCloseTo(0.42, 2);
    expect(cinder.soiRadiusM).toBe(5e11);
    expect(cinder.luminosity).toBe(0.0017);
    expect(cinder.temperatureK).toBe(3000);
  });
});

describe('Gloam', () => {
  it('has about 11 m/s² at the surface and a 2.7-day year', () => {
    expect(gloam.mu / gloam.radiusM ** 2).toBeCloseTo(11, 0);
    expect(gloam.orbit!.periodS / 86_400).toBeCloseTo(2.7, 1);
    expect(starOf(sim.bodies, 'gloam')?.id).toBe('cinder');
  });

  it('its orbit and sphere fit well inside Cinder’s sphere', () => {
    expect(600_000_000 * 1.01 + gloam.soiRadiusM).toBeLessThan(cinder.soiRadiusM / 100);
    expect(gloam.soiRadiusM).toBeGreaterThan(10 * gloam.radiusM);
  });

  it('is tidally locked: the point under Cinder stays in the Sunward Basin, the far side in the Nightside Ice', () => {
    for (const timeS of [0, 33_333, 1e5, 2.5e6, 7.7e8]) {
      const toStar = bodyStateAt(gloam, timeS).r;
      const d = Math.hypot(toStar.x, toStar.y);
      const under = { x: (-toStar.x / d) * gloam.radiusM, y: (-toStar.y / d) * gloam.radiusM };
      const lon = longitudeAt(gloam, under, timeS);
      expect(regionAt(gloam, lon, sim.catalog)?.name).toBe('Sunward Basin');
      // A nearly circular orbit swings the face by about 2e = 0.02 rad at most.
      expect(Math.abs(Math.atan2(Math.sin(lon), Math.cos(lon)))).toBeLessThan(0.03);
      expect(regionAt(gloam, lon + Math.PI, sim.catalog)?.name).toBe('Nightside Ice');
      expect(regionAt(gloam, lon + Math.PI / 2, sim.catalog)?.name).toBe('Twilight Ring');
      expect(regionAt(gloam, lon - Math.PI / 2, sim.catalog)?.name).toBe('Twilight Ring');
    }
  });

  it('gets about the light Cradle gets, from a dim red star', () => {
    const toStar = bodyStateAt(gloam, 0).r;
    const d = Math.hypot(toStar.x, toStar.y);
    const day = { x: (-toStar.x / d) * (gloam.radiusM + 100_000), y: (-toStar.y / d) * (gloam.radiusM + 100_000) };
    const light = sunlightAt(sim.bodies, 'gloam', day, 0, sim.catalog.tuning.power!.solarReferenceDistanceM);
    expect(light.lit).toBe(true);
    expect(light.flux).toBeGreaterThan(0.9);
    expect(light.flux).toBeLessThan(1.1);
    const night = sunlightAt(sim.bodies, 'gloam', { x: -day.x, y: -day.y }, 0, sim.catalog.tuning.power!.solarReferenceDistanceM);
    expect(night.lit).toBe(false);
  });

  it('a low orbit stays put on rails through hours of top warp', () => {
    const radius = gloam.radiusM + gloam.atmosphere!.topAltitudeM + 20_000;
    const speed = Math.sqrt(gloam.mu / radius);
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'gloam', { r: { x: radius, y: 0 }, v: { x: 0, y: speed } }, 0, sim).world;
    world = { ...world, vessels: world.vessels.map((vessel) => toRails(vessel, 0)) };
    const events: string[] = [];
    for (let tick = 0; tick < 400; tick += 1) {
      const result = tickWorld(world, tick === 0 ? [{ type: 'setWarp', index: warpToIndex(sim.catalog.tuning) }] : [], sim);
      world = result.world;
      events.push(...result.events.map((event) => event.type));
    }
    expect(events.filter((type) => type !== 'warpRefused')).toEqual([]);
    const vessel = activeVessel(world)!;
    expect(vessel.bodyId).toBe('gloam');
    const el = elementsFromState(vesselKinematics(vessel, world.timeS, sim), gloam.mu);
    expect(el.semiMajorAxisM).toBeCloseTo(radius, -1);
    expect(world.timeS).toBeGreaterThan(5e5);
  });

  it('a capsule standing in the Sunward Basin does not cook: the day side is mild, unlike Ember’s', () => {
    const world = spawnLanded(emptyWorld(), capsuleOnly(), 'gloam', 0, sim).world;
    const vessel = activeVessel(world)!;
    const failsInS = landedHeatFailureInS(vessel, 0, 0, sim, 1);
    expect(failsInS).toBe(Infinity);
  });
});

describe('Gloam re-entry heat', () => {
  const bare = blueprintFromStack('A', [{ id: 'chute', partId: 'parachute' }, { id: 'capsule', partId: 'capsule' }]);
  const shielded = blueprintFromStack('S', [{ id: 'chute', partId: 'parachute' }, { id: 'capsule', partId: 'capsule' }, { id: 'shield', partId: 'heat-shield' }]);

  /** From a low orbit 20 km above the air, entering 1 km below its top on a path whose low point is at `lowFraction` of the air. */
  function lostComingDown(design: typeof bare, lowFraction: number): boolean {
    const top = gloam.atmosphere!.topAltitudeM;
    const r0 = gloam.radiusM + top - 1000;
    const apoR = gloam.radiusM + top + 20_000;
    const periR = gloam.radiusM + top * lowFraction;
    const a = (apoR + periR) / 2;
    const e = (apoR - periR) / (apoR + periR);
    const v0 = Math.sqrt(gloam.mu * (2 / r0 - 1 / a));
    const vt = Math.sqrt(gloam.mu * a * (1 - e * e)) / r0;
    const dir = Math.sign(gloam.rotationRateRadS) || 1;
    const state = { r: { x: 0, y: r0 }, v: { x: -dir * vt, y: -Math.sqrt(v0 * v0 - vt * vt) } };
    const hold = Math.atan2(state.v.y, state.v.x) + Math.PI;
    let world = spawnInFlight(emptyWorld(), design, 'gloam', state, hold, sim).world;
    world = { ...world, vessels: world.vessels.map((v) => ({ ...v, sasMode: 'hold' as const, sasHoldAngleRad: hold, velocityReference: 'surface' as const })) };
    for (let i = 0; i < 60 * 1500; i += 1) {
      const step = stepPhysics(world, sim);
      world = step.world;
      if (step.events.some((event) => event.type === 'destroyed' && event.cause === 'heat')) return true;
      const vessel = world.vessels[0];
      if (!vessel || vessel.motion.kind !== 'physics') break;
      if (Math.hypot(vessel.motion.r.x, vessel.motion.r.y) - gloam.radiusM < 3000) break;
    }
    return false;
  }

  it('an ordinary entry from low orbit burns a bare capsule and brings a shielded one down', () => {
    expect(lostComingDown(bare, 0)).toBe(true);
    expect(lostComingDown(shielded, 0)).toBe(false);
  });
});
