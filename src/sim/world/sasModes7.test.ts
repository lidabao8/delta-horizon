import { describe, expect, it } from 'vitest';
import { allowed, sasModeUnlocks } from '../career/tech';
import { newCareer } from '../career/state';
import { angleDelta } from '../math/angles';
import { deserializeSave, serializeSave } from '../save/game';
import { TARGET_ID, pairInOrbit } from '../testing/pairs';
import { testSim } from '../testing/sim';
import { applyCommand, type Command } from './commands';
import { switchVessel } from './fleet';
import { vesselKinematics } from './kinematics';
import { activeVessel, findVessel, type WorldState } from './state';
import { targetReadouts } from './target';
import { stepWorld } from './step';
import { LEGS_OUT, legLander, overLumen } from '../testing/landers';

/** The SAS modes Milestone 7 step A5 adds: target, anti-target, radial out and radial in. */

const sim = testSim();
const apply = (world: WorldState, ...commands: Command[]): WorldState => commands.reduce((current, command) => applyCommand(current, command, sim).world, world);
const steps = (world: WorldState, count: number): WorldState => {
  let current = world;
  for (let i = 0; i < count; i += 1) current = stepWorld(current, [], sim).world;
  return current;
};

/** Seconds of physics for SAS to settle. */
const SETTLE_STEPS = 60 * 40;

describe('SAS target and radial modes', () => {
  it('target mode turns the nose to the target vessel and holds it there', () => {
    const world = steps(apply(pairInOrbit(sim), { type: 'setTarget', kind: 'vessel', id: TARGET_ID }, { type: 'setSasMode', mode: 'target' }), SETTLE_STEPS);
    const vessel = activeVessel(world)!;
    expect(Math.abs(angleDelta(vessel.angleRad, targetReadouts(world, sim)!.bearingRad))).toBeLessThan(0.01);
  });

  it('anti-target mode turns the nose away from the target', () => {
    const world = steps(apply(pairInOrbit(sim), { type: 'setTarget', kind: 'vessel', id: TARGET_ID }, { type: 'setSasMode', mode: 'antiTarget' }), SETTLE_STEPS);
    const vessel = activeVessel(world)!;
    expect(Math.abs(angleDelta(vessel.angleRad, targetReadouts(world, sim)!.bearingRad + Math.PI))).toBeLessThan(0.01);
  });

  it('target mode works for a body as target: it points at Lumen', () => {
    const world = steps(apply(pairInOrbit(sim), { type: 'setTarget', kind: 'body', id: 'lumen' }, { type: 'setSasMode', mode: 'target' }), SETTLE_STEPS);
    expect(Math.abs(angleDelta(activeVessel(world)!.angleRad, targetReadouts(world, sim)!.bearingRad))).toBeLessThan(0.01);
  });

  it('radial out points away from the body and radial in toward it', () => {
    for (const mode of ['radialOut', 'radialIn'] as const) {
      const world = steps(apply(pairInOrbit(sim), { type: 'setSasMode', mode }), SETTLE_STEPS);
      const vessel = activeVessel(world)!;
      const { r } = vesselKinematics(vessel, world.timeS, sim);
      const out = Math.atan2(r.y, r.x);
      expect(Math.abs(angleDelta(vessel.angleRad, mode === 'radialOut' ? out : out + Math.PI))).toBeLessThan(0.01);
    }
  });

  it('with no target, target mode keeps the attitude', () => {
    const start = apply(pairInOrbit(sim), { type: 'setSasMode', mode: 'target' });
    const vessel = activeVessel(start)!;
    const world = steps({ ...start, vessels: start.vessels.map((v) => (v.id === vessel.id ? { ...v, angularRateRadS: 0 } : v)) }, 600);
    expect(Math.abs(angleDelta(activeVessel(world)!.angleRad, vessel.angleRad))).toBeLessThan(1e-3);
  });

  it('a vessel that is left in a target mode is set to Hold', () => {
    const aimed = apply(pairInOrbit(sim), { type: 'setTarget', kind: 'vessel', id: TARGET_ID }, { type: 'setSasMode', mode: 'antiTarget' });
    const flown = aimed.activeVesselId!;
    const switched = switchVessel(aimed, TARGET_ID, sim).world;
    expect(findVessel(switched, flown)!.sasMode).toBe('hold');
    // A radial mode needs no target, so it stays.
    const radial = switchVessel(apply(pairInOrbit(sim), { type: 'setSasMode', mode: 'radialOut' }), TARGET_ID, sim).world;
    expect(findVessel(radial, flown)!.sasMode).toBe('radialOut');
  });

  it('a vessel touching down in any of the new modes switches to Hold, upright, so it lifts off upright', () => {
    for (const mode of ['radialIn', 'radialOut', 'target', 'antiTarget'] as const) {
      let world = overLumen(legLander(), LEGS_OUT);
      world = { ...world, vessels: world.vessels.map((v) => ({ ...v, sasMode: mode })) };
      world = apply(world, { type: 'setTarget', kind: 'body', id: 'cradle' });
      // On sprung legs it lands once it has settled, which takes a few seconds (2026-12-12; it was 120 steps).
      for (let i = 0; i < 600 && activeVessel(world)!.motion.kind !== 'landed'; i += 1) world = stepWorld(world, [], sim).world;
      const vessel = activeVessel(world)!;
      expect(vessel.motion.kind, mode).toBe('landed');
      expect(vessel.sasMode, mode).toBe('hold');
      expect(vessel.sasHoldAngleRad, mode).toBe(vessel.angleRad);
    }
  });

  it('the new modes survive a save and load', () => {
    const world = apply(pairInOrbit(sim), { type: 'setTarget', kind: 'vessel', id: TARGET_ID }, { type: 'setSasMode', mode: 'target' });
    const loaded = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, sim.catalog))), sim.catalog, 'test').world;
    expect(activeVessel(loaded)!.sasMode).toBe('target');
  });

  it('in a career, the radial modes come with the Stability system; the target modes with the Docking node', () => {
    const career = newCareer(sim.catalog);
    expect(allowed(career, sim.catalog).sasModes).not.toContain('radialOut');
    const stable = { ...career, researched: [...career.researched, 'sas'] };
    expect(allowed(stable, sim.catalog).sasModes).toEqual(expect.arrayContaining(['radialOut', 'radialIn']));
    expect(sasModeUnlocks(sim.catalog).radialIn).toBe('Stability system');
    expect(allowed(null, sim.catalog).sasModes).toEqual(expect.arrayContaining(['target', 'antiTarget', 'radialOut', 'radialIn']));
    // The Docking node (Milestone 7b step B7) unlocks the target modes; nothing else does.
    const everything = { ...career, researched: sim.catalog.tech.map((node) => node.id) };
    expect(allowed(everything, sim.catalog).sasModes).toEqual(expect.arrayContaining(['target', 'antiTarget']));
    const noDocking = { ...career, researched: sim.catalog.tech.map((node) => node.id).filter((id) => id !== 'docking') };
    expect(allowed(noDocking, sim.catalog).sasModes).not.toContain('target');
    expect(sasModeUnlocks(sim.catalog).target).toBe('Docking');
  });
});
