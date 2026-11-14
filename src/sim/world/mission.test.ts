import { describe, expect, it } from 'vitest';
import { starterRocket } from '../testing/catalog';
import { Pilot } from '../testing/flights';
import { testSim } from '../testing/sim';
import { findScenario } from './scenarios';
import type { Blueprint } from '../data/blueprintSchema';
import { designCost } from '../career/costs';
import { comparisonBoosted, comparisonStack } from '../testing/designs';
import { LEGS_STOWED, legLander, overLumen } from '../testing/landers';
import { staged, vesselStats } from '../vessel/deltaV';
import type { SimEvent } from './events';
import { spawnOnPad } from './spawn';
import { emptyWorld } from './state';

/**
 * The starter rocket flown with only the controls a player has (throttle,
 * steering, the stage key, SAS and warp), by the scripted pilot in
 * `src/sim/testing/flights.ts`.
 */

const sim = testSim();

const onPad = (): Pilot => new Pilot(findScenario('pad').build(sim, starterRocket()), sim);
const destroyed = (pilot: Pilot): boolean => pilot.events.some((event) => event.type === 'destroyed' && !event.isDebris);

describe('the starter rocket', () => {
  it('reaches a stable orbit above the atmosphere, with the lander stage untouched', () => {
    const pilot = onPad();
    pilot.flyToOrbit(100);
    const readouts = pilot.read();
    const vessel = pilot.vessel();
    const summary = pilot.log.join('\n');

    expect(destroyed(pilot), summary).toBe(false);
    expect(readouts.periapsisAltitudeM!, summary).toBeGreaterThan(70_000);
    expect(readouts.apoapsisAltitudeM!, summary).toBeLessThan(400_000);
    // Stage 1 is gone and the lander has not been needed yet.
    expect(vessel.blueprint.parts.map((part) => part.id), summary).toContain('stage-2-engine');
    expect(vessel.propellant['lander-tank'], summary).toBeCloseTo(Math.PI * 0.625 ** 2 * 2 * 1000, 3);
    // With a reasonable turn there is propellant left in stage 2 towards the transfer burn.
    expect(vessel.propellant['stage-2-tank']!, summary).toBeGreaterThan(500);
  }, 60_000);

  it.each([60, 120])('still reaches orbit with a push of %i steps: the ascent is forgiving', (kickSteps) => {
    const pilot = onPad();
    pilot.flyToOrbit(kickSteps);
    const readouts = pilot.read();
    expect(destroyed(pilot), pilot.log.join('\n')).toBe(false);
    expect(readouts.periapsisAltitudeM!, pilot.log.join('\n')).toBeGreaterThan(70_000);
    expect(readouts.apoapsisAltitudeM!, pilot.log.join('\n')).toBeLessThan(400_000);
  }, 60_000);
});

describe('landing on Lumen', () => {
  it('from the transfer, warps to Lumen and sets down under engine power', () => {
    const pilot = new Pilot(findScenario('transfer').build(sim, starterRocket()), sim);
    pilot.arriveAtLumen(40_000);
    pilot.descendTo(150_000);
    const trace: string[] = [];
    pilot.landUnderPower(trace);
    const events = pilot.events;
    const summary = `${pilot.log.join('\n')}\n${trace.slice(-6).join(' | ')}`;
    expect(events, summary).toContainEqual(expect.objectContaining({ type: 'soiChanged', toBodyId: 'lumen' }));
    expect(events.some((event) => event.type === 'warpStopped'), summary).toBe(false);
    expect(destroyed(pilot), summary).toBe(false);
    expect(events, summary).toContainEqual(expect.objectContaining({ type: 'landed', bodyId: 'lumen' }));
    expect(events, summary).toContainEqual(expect.objectContaining({ type: 'firstLanding', bodyId: 'lumen' }));
    expect(pilot.vessel().motion.kind).toBe('landed');
    expect(pilot.world.landedOn).toEqual(['lumen']);
  }, 120_000);
});

describe('the whole mission', () => {
  it('flies the starter rocket from the pad to standing on Lumen, with propellant to spare', () => {
    const pilot = onPad();
    pilot.flyToOrbit(100);
    pilot.log.push(`in orbit: ${pilot.propellantLeft()}`);
    pilot.transferToLumen();
    expect(pilot.meetsLumen(), pilot.log.join('\n')).toBe(true);
    // The transfer meets Lumen's sphere but passes high: on arrival, lower the pass to about 40 km.
    pilot.arriveAtLumen(40_000);
    pilot.descendTo(150_000);
    const trace: string[] = [];
    pilot.landUnderPower(trace);
    const summary = [...pilot.log, `landed: ${pilot.flying ? pilot.propellantLeft() : 'destroyed'}`, ...trace.slice(-4)].join('\n');
    expect(destroyed(pilot), summary).toBe(false);
    expect(pilot.events, summary).toContainEqual(expect.objectContaining({ type: 'landed', bodyId: 'lumen' }));
    // Margin: even after this wasteful approach (a late correction, then killing all sideways speed
    // high up and falling straight down), the lander keeps about a quarter of its propellant,
    // some 900 m/s. Fail if a change to parts or bodies eats most of that.
    const landerTankKg = Math.PI * 0.625 ** 2 * 2 * 1000;
    expect(pilot.vessel().propellant['lander-tank']!, summary).toBeGreaterThan(0.15 * landerTankKg);
  }, 240_000);
});

/**
 * Milestone 3b: boosted, crossfed and legged flights, flown by the same pilot.
 * The figures are in `docs/milestone-3b.md` (step 2's table).
 */
describe('rockets with side parts', () => {
  const { catalog } = sim;
  /** Flies a design to orbit with each push in `kicks` and keeps the best: the most Δv left in orbit (vacuum), as a player would tune the turn. */
  function bestOrbit(design: Blueprint, kicks: readonly number[]): { deltaVLeftMS: number; text: string } {
    let best = { deltaVLeftMS: -1, text: 'never reached orbit' };
    for (const kick of kicks) {
      const pilot = new Pilot(spawnOnPad(emptyWorld(), design, 'cradle', sim).world, sim);
      pilot.flyToOrbit(kick);
      if (!pilot.flying || destroyed(pilot)) continue;
      const r = pilot.read();
      if ((r.periapsisAltitudeM ?? 0) < 70_000 || (r.apoapsisAltitudeM ?? Infinity) > 400_000) continue;
      const vessel = pilot.vessel();
      const deltaVLeftMS = vesselStats(staged(vessel.blueprint, catalog), catalog, { gravityMS2: 9.80665, propellant: vessel.propellant }).totalVacuumDeltaVMS;
      if (deltaVLeftMS > best.deltaVLeftMS) {
        best = { deltaVLeftMS, text: `push ${kick}: ${((r.periapsisAltitudeM ?? 0) / 1000).toFixed(0)} × ${((r.apoapsisAltitudeM ?? 0) / 1000).toFixed(0)} km, ${(r.massKg / 1000).toFixed(2)} t in orbit, ${deltaVLeftMS.toFixed(0)} m/s left` };
      }
    }
    return best;
  }
  const KICKS = [70, 100, 150, 200] as const;
  const boosted = comparisonBoosted(false);
  const launchKg = designCost(boosted, catalog).massKg;
  /** The stack's first stage sized so the two rockets weigh exactly the same at launch. */
  const sameMassStack = (): Blueprint => {
    const tank = catalog.parts['tank']!.tank!;
    const withoutFirstTank = designCost(comparisonStack(1), catalog).massKg - (1 + tank.dryMassFraction) * tank.propellantDensityKgM3 * Math.PI * 0.75 ** 2;
    return comparisonStack((launchKg - withoutFirstTank) / ((1 + tank.dryMassFraction) * tank.propellantDensityKgM3 * Math.PI * 0.75 ** 2));
  };

  it('a boosted rocket on the 30 t launchpad reaches orbit, its boosters dropped together', () => {
    expect(launchKg).toBeLessThanOrEqual(catalog.career.launchpad[3]!.massLimitKg);
    const pilot = new Pilot(spawnOnPad(emptyWorld(), boosted, 'cradle', sim).world, sim);
    pilot.flyToOrbit(200);
    const summary = pilot.log.join('\n');
    expect(destroyed(pilot), summary).toBe(false);
    expect(pilot.read().periapsisAltitudeM!, summary).toBeGreaterThan(70_000);
    // One press dropped both boosters, as two pieces.
    const drops = pilot.events.filter((event) => event.type === 'stageSeparated');
    expect(drops[0], summary).toMatchObject({ decouplerIds: ['rd-l', 'rd-r'] });
    expect(drops[0]?.type === 'stageSeparated' && drops[0].debrisIds.length).toBe(2);
  }, 120_000);

  /**
   * REPORTED FINDING, AWAITING THE USER (Milestone 3b step 2, 2026-11-14):
   * `docs/milestone-3.md` expected boosters to carry more than a stack. At the
   * same launch mass on the 30 t launchpad they carry less (their two extra
   * Engine As weigh 1.4 t), and asparagus crossfeed only about matches the
   * stack. Not tuned: part stats are the user's call. If the balance changes,
   * this test is meant to fail; replace it with the new rule.
   */
  it('REPORTED FINDING, awaiting the user: at the same launch mass, boosters carry less to orbit than a stack', () => {
    const stack = sameMassStack();
    expect(designCost(stack, catalog).massKg).toBeCloseTo(launchKg, 6);
    const stackResult = bestOrbit(stack, KICKS);
    const boostedResult = bestOrbit(boosted, KICKS);
    const asparagus = bestOrbit(comparisonBoosted(true), KICKS);
    console.log(`30 t comparison at ${(launchKg / 1000).toFixed(2)} t: stack ${stackResult.text}; boosted ${boostedResult.text}; asparagus ${asparagus.text}`);
    expect(boostedResult.deltaVLeftMS).toBeGreaterThan(0);
    expect(boostedResult.deltaVLeftMS).toBeLessThan(stackResult.deltaVLeftMS);
    // Crossfeed does not carry far more than either (docs/milestone-3b.md asks to report that if it did).
    expect(asparagus.deltaVLeftMS).toBeLessThan(1.1 * Math.max(stackResult.deltaVLeftMS, boostedResult.deltaVLeftMS));
  }, 240_000);

  it('a crossfed (asparagus) rocket reaches orbit, the core still full when the boosters drop', () => {
    const design = comparisonBoosted(true);
    // Up to the moment the pilot drops the boosters: every engine has drawn on the boosters' tanks only.
    const climb = new Pilot(spawnOnPad(emptyWorld(), design, 'cradle', sim).world, sim);
    climb.tick([{ type: 'stage' }, { type: 'setThrottle', value: 1 }]);
    for (let i = 0; i < 60 * 300 && climb.flying && !climb.stageDue(); i += 1) climb.tick();
    const coreFullKg = Math.PI * 0.625 ** 2 * 5 * catalog.parts['tank']!.tank!.propellantDensityKgM3;
    // Full but for the rest of the step in which the boosters' tanks ran dry, when the core engine turned to its own tank.
    const engineA = catalog.parts['engine-a']!.engine!;
    const oneStepKg = engineA.thrustVacN / (engineA.ispVacS * 9.80665) / 60;
    expect(coreFullKg - climb.vessel().propellant['core']!).toBeLessThan(oneStepKg);
    expect(climb.vessel().propellant['bt-l']).toBe(0);
    expect(climb.events.find((event) => event.type === 'engineBurnout')).toMatchObject({ engineIds: ['be-l', 'be-r'] });
    // The whole ascent.
    const pilot = new Pilot(spawnOnPad(emptyWorld(), design, 'cradle', sim).world, sim);
    pilot.flyToOrbit(200);
    const summary = pilot.log.join('\n');
    expect(destroyed(pilot), summary).toBe(false);
    expect(pilot.read().periapsisAltitudeM!, summary).toBeGreaterThan(70_000);
    expect(pilot.read().apoapsisAltitudeM!, summary).toBeLessThan(400_000);
  }, 120_000);

  /**
   * A legged lander flown down onto Lumen: legs deployed with the legs key on
   * the way, braking under power to 3 m/s at 30 m, then the engine cut and
   * the lander steered to 23° off vertical (SAS off). It hits at about 10 m/s, 23° over: the touchdown
   * the golden record `legless-landing` shows destroying the same lander
   * without legs. Flown without legs, the same script loses it.
   */
  function hardLanding(withLegs: boolean): Pilot {
    const pilot = new Pilot(overLumen(legLander(withLegs), LEGS_STOWED, { gapM: 2_000, descentMS: 40 }), sim);
    pilot.tick([{ type: 'toggleLegs' }, { type: 'stage' }, { type: 'setVelocityReference', reference: 'surface' }, { type: 'setSasMode', mode: 'retrograde' }]);
    const lumen = sim.bodies.bodies['lumen']!;
    const gravity = lumen.mu / lumen.radiusM ** 2;
    for (let i = 0; i < 60 * 300 && pilot.flying && pilot.read().altitudeM > 30; i += 1) {
      const r = pilot.read();
      const brakingMS2 = 0.5 * (40_000 / r.massKg - gravity);
      const allowedMS = Math.sqrt(2 * brakingMS2 * Math.max(0, r.altitudeM - 30)) + 3;
      pilot.tick([{ type: 'setThrottle', value: r.surfaceSpeedMS > allowedMS ? 1 : 0 }]);
    }
    // Engine off, SAS off, and steer the nose to 23° off vertical and keep it there.
    pilot.tick([{ type: 'setThrottle', value: 0 }, { type: 'setSasMode', mode: 'off' }]);
    const tiltRad = -0.4;
    for (let i = 0; i < 60 * 60 && pilot.flying && !pilot.read().landed; i += 1) {
      const errorRad = tiltRad - pilot.read().noseFromVerticalRad;
      pilot.tick([{ type: 'setSteer', value: Math.max(-1, Math.min(1, 4 * errorRad - 3 * pilot.vessel().angularRateRadS)) }]);
    }
    return pilot;
  }

  it('a lander on legs lands on Lumen hard and tilted, where the same lander without legs is lost', () => {
    const legged = hardLanding(true);
    const landed = legged.events.find((event) => event.type === 'landed' || event.type === 'destroyed');
    expect(landed, legged.log.join('\n')).toMatchObject({ type: 'landed', bodyId: 'lumen' });
    const touchdown = landed as Extract<typeof landed, { type: 'landed' }>;
    // Harder than an engine takes (8 m/s), and the record shows the tilt.
    expect(touchdown.descentSpeedMS).toBeGreaterThan(8);
    expect(legged.events.filter((event) => event.type === 'legsMoving')).toHaveLength(1);
    const tiltRad = Math.abs(legged.read().noseFromVerticalRad);
    expect(tiltRad).toBeLessThan(0.05); // it stands upright once landed
    const legless = hardLanding(false);
    expect(legless.events.find((event) => event.type === 'landed' || event.type === 'destroyed'), legless.log.join('\n')).toMatchObject({ type: 'destroyed' });
    const lost = legless.events.find((event) => event.type === 'destroyed') as Extract<SimEvent, { type: 'destroyed' }>;
    console.log(`legs landing: on legs ${touchdown.descentSpeedMS.toFixed(1)} m/s; without legs lost by ${lost.cause} at ${lost.descentSpeedMS.toFixed(1)} m/s, ${((lost.tiltRad * 180) / Math.PI).toFixed(0)}°`);
    expect(lost.tiltRad).toBeGreaterThan(0.35);
  }, 120_000);
});
