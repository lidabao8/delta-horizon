import { describe, expect, it } from 'vitest';
import { elementsFromState } from '../orbit/elements';
import { sunlightAt } from '../power/sunlight';
import { companionStars } from '../power/starLights';
import { capsuleOnly, testSim } from '../testing/sim';
import { starDistance } from '../world/fuelUpkeep';
import { vesselKinematics } from '../world/kinematics';
import { toRails } from '../world/rails';
import { spawnInFlight } from '../world/spawn';
import { activeVessel, emptyWorld, type WorldState } from '../world/state';
import { stepPhysics } from '../world/step';
import { tickWorld } from '../world/warp';
import { bodyStateAt, getBody } from './system';

/** Milestone T step T2: the binary. Spark orbits Kindle; each star's system sees both lights. */
const sim = testSim();
const tuning = sim.catalog.tuning;
const referenceM = tuning.power!.solarReferenceDistanceM;
const topRails = tuning.physicsWarpLevels.length + tuning.railsWarpLevels.length - 1;
const spark = getBody(sim.bodies, 'spark');
const soot = getBody(sim.bodies, 'soot');

function warpUntil(world: WorldState, ticks: number, done: (world: WorldState) => boolean): { world: WorldState; events: string[] } {
  const events: string[] = [];
  let current = world;
  for (let tick = 0; tick < ticks && !done(current); tick += 1) {
    const result = tickWorld(current, current.warpIndex === topRails ? [] : [{ type: 'setWarp', index: topRails }], sim);
    current = result.world;
    events.push(...result.events.map((event) => event.type));
  }
  return { world: current, events };
}

describe('the Twins: two lights', () => {
  it('single stars have no companion; Kindle and Spark are each other’s', () => {
    for (const id of ['halcyon', 'cinder', 'lantern', 'maw']) expect(companionStars(sim.bodies, getBody(sim.bodies, id))).toEqual([]);
    expect(companionStars(sim.bodies, getBody(sim.bodies, 'kindle')).map((b) => b.id)).toEqual(['spark']);
    expect(companionStars(sim.bodies, spark).map((b) => b.id)).toEqual(['kindle']);
  });

  it('above Soot, Kindle adds about 1.4% to Spark’s light, in the panels and the boil-off alike', () => {
    const sootAt = bodyStateAt(soot, 0).r;
    const d = Math.hypot(sootAt.x, sootAt.y);
    const up = { x: (-sootAt.x / d) * (soot.radiusM + 100_000), y: (-sootAt.y / d) * (soot.radiusM + 100_000) };
    const light = sunlightAt(sim.bodies, 'soot', up, 0, referenceM);
    const toSpark = Math.hypot(sootAt.x + up.x, sootAt.y + up.y);
    const sparkOnly = spark.luminosity * (referenceM / toSpark) ** 2;
    expect(light.lit).toBe(true);
    expect(light.flux / sparkOnly - 1).toBeGreaterThan(0.005);
    expect(light.flux / sparkOnly - 1).toBeLessThan(0.03);
    const boil = starDistance(sim.bodies, 'soot', up, 0);
    expect(boil.luminosity * (referenceM / boil.distanceM) ** 2).toBeCloseTo(light.flux, 12);
  });

  it('Halcyon’s light at Cradle is exactly what it was (no companion term)', () => {
    const r = { x: 7e6, y: 0 };
    const light = sunlightAt(sim.bodies, 'cradle', r, 1234, referenceM);
    const boil = starDistance(sim.bodies, 'cradle', r, 1234);
    expect(boil.luminosity).toBe(1);
    expect(light.flux).toBe((referenceM / boil.distanceM) ** 2);
  });
});

describe('the Twins: orbits and spheres', () => {
  it('a low orbit of Soot (a planet of the star Spark) holds through top warp on rails', () => {
    const radius = soot.radiusM + 30_000;
    const speed = Math.sqrt(soot.mu / radius);
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'soot', { r: { x: radius, y: 0 }, v: { x: 0, y: speed } }, 0, sim).world;
    world = { ...world, vessels: world.vessels.map((vessel) => toRails(vessel, 0)) };
    const run = warpUntil(world, 300, () => false);
    expect(run.events.filter((type) => type !== 'warpRefused' && type !== 'warpChanged')).toEqual([]);
    const vessel = activeVessel(run.world)!;
    expect(vessel.bodyId).toBe('soot');
    expect(elementsFromState(vesselKinematics(vessel, run.world.timeS, sim), soot.mu).semiMajorAxisM).toBeCloseTo(radius, -1);
  });

  it('the same orbit flown in physics for a minute stays round', () => {
    const radius = soot.radiusM + 30_000;
    const speed = Math.sqrt(soot.mu / radius);
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'soot', { r: { x: radius, y: 0 }, v: { x: 0, y: speed } }, 0, sim).world;
    for (let i = 0; i < 3600; i += 1) world = stepPhysics(world, sim).world;
    const k = vesselKinematics(activeVessel(world)!, world.timeS, sim);
    expect(Math.hypot(k.r.x, k.r.y)).toBeCloseTo(radius, -1);
  });

  it('a coast in Kindle’s system enters Spark’s sphere, and a coast out of it leaves to Kindle', () => {
    const t0 = 0;
    const sparkState = bodyStateAt(spark, t0);
    const out = 1.3 * spark.soiRadiusM;
    // Start beside Spark (in Kindle's frame), a little to one side, moving toward it at 30 km/s relative to it.
    const r = { x: sparkState.r.x + out, y: sparkState.r.y + 0.3 * spark.soiRadiusM };
    const v = { x: sparkState.v.x - 30_000, y: sparkState.v.y };
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'kindle', { r, v }, 0, sim).world;
    world = { ...world, vessels: world.vessels.map((vessel) => toRails(vessel, 0)) };
    const into = warpUntil(world, 1000, (w) => activeVessel(w)?.bodyId === 'spark');
    expect(activeVessel(into.world)!.bodyId).toBe('spark');
    expect(into.events).toContain('soiChanged');
    // It crosses Spark's system on a hyperbola and comes out the other side into Kindle's.
    const back = warpUntil(into.world, 3000, (w) => activeVessel(w)?.bodyId === 'kindle');
    expect(activeVessel(back.world)!.bodyId).toBe('kindle');
  });
});
