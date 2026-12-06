import { describe, expect, it } from 'vitest';
import { deserializeSave, serializeSave } from '../save/game';
import { dockedByHand, tug } from '../testing/docking';
import { simWithRootBody } from '../testing/sim';
import { vesselAssembly } from '../vessel/merged';
import { partMenuModel } from '../../ui/partMenu';
import { engineStatus } from './advanceVessel';
import { applyCommand, type Command } from './commands';
import { activeVessel, type VesselState, type WorldState } from './state';
import { stepWorld } from './step';

/** Milestone 7b step B6b: switching engines off, and the thrust limit, in flight; the part menu's figures. */

const sim = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
const apply = (world: WorldState, ...commands: Command[]) => commands.reduce((current, command) => applyCommand(current, command, sim).world, world);
const physics = (vessel: VesselState) => vessel.motion as Extract<VesselState['motion'], { kind: 'physics' }>;
/** The docked tugs, nose to nose, both engines lit, throttle open. */
const opposed = (): WorldState => {
  const world = dockedByHand(sim, tug(), tug({ name: 'Visitor' }));
  return apply(
    { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, sasMode: 'off' as const, nextStage: 1, docked: vessel.docked.map((dock) => ({ ...dock, partner: { ...dock.partner, nextStage: 1 } })) })) },
    { type: 'setThrottle', value: 1 },
  );
};
const burning = (world: WorldState) => {
  const vessel = activeVessel(world)!;
  return engineStatus(vessel, vesselAssembly(vessel, sim.catalog)).burningEngines.map(({ engine }) => engine.part.instanceId);
};

describe('switching engines off in flight', () => {
  it("opposed docked engines cancel; switching the partner's off lets the host's push", () => {
    const world = opposed();
    expect(burning(world)).toEqual(['engine', 'd1/engine']);
    const off = apply(world, { type: 'setEngineEnabled', partId: 'd1/engine', enabled: false });
    expect(off.vessels[0]!.docked[0]!.partner.disabledEngines).toEqual(['engine']);
    expect(burning(off)).toEqual(['engine']);
    let moving = off;
    for (let i = 0; i < 60; i += 1) moving = stepWorld(moving, [], sim).world;
    const vessel = activeVessel(moving)!;
    const v = physics(vessel).v;
    expect(v.x * Math.cos(vessel.angleRad) + v.y * Math.sin(vessel.angleRad)).toBeGreaterThan(0);
    // And back on.
    expect(burning(apply(off, { type: 'setEngineEnabled', partId: 'd1/engine', enabled: true }))).toEqual(['engine', 'd1/engine']);
  });

  it('sets a thrust limit in steps, within what the game allows, on the owner of the engine', () => {
    const world = opposed();
    const lower = apply(world, { type: 'setThrustLimit', partId: 'd1/engine', limit: 0.37 });
    expect(lower.vessels[0]!.docked[0]!.partner.blueprint.parts.find((part) => part.id === 'engine')!.params?.thrustLimit).toBe(0.37);
    expect(vesselAssembly(lower.vessels[0]!, sim.catalog).allParts.find((part) => part.instanceId === 'd1/engine')!.thrustLimit).toBe(0.37);
    expect(apply(world, { type: 'setThrustLimit', partId: 'engine', limit: -3 }).vessels[0]!.blueprint.parts.find((part) => part.id === 'engine')!.params?.thrustLimit).toBe(0.01);
    // Not an engine: refused.
    expect(apply(world, { type: 'setThrustLimit', partId: 'tank', limit: 0.5 })).toEqual(world);
  });

  it('a switched-off engine is kept in a save', () => {
    const off = apply(opposed(), { type: 'setEngineEnabled', partId: 'engine', enabled: false });
    const loaded = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world: off, revertToLaunch: null, revertToBuilder: null }, sim.catalog))), sim.catalog, 'test').world;
    expect(loaded.vessels[0]!.disabledEngines).toEqual(['engine']);
  });
});

describe('the part menu', () => {
  it('for an engine: status, Isp here, thrust limit, gimbal, and the switch', () => {
    const world = opposed();
    const model = partMenuModel(world, activeVessel(world)!, 'd1/engine', sim)!;
    expect(model.title).toBe('Lander Engine');
    expect(Object.fromEntries(model.lines.map((line) => [line.label, line.value]))).toMatchObject({ Status: 'Burning', 'Isp here': `${sim.catalog.parts['engine-l']!.engine!.ispVacS} s`, 'Thrust limit': '100%' });
    expect(model.lines.some((line) => line.label === 'Gimbal')).toBe(true);
    // A lit engine first offers its burn program window (2026-12-05), then the switch.
    expect(model.actions[0]).toMatchObject({ label: 'Burn program…', program: true });
    expect(model.actions[1]).toMatchObject({ label: 'Shut down engine', command: { type: 'setEngineEnabled', partId: 'd1/engine', enabled: false } });
    expect(model.actions.find((action) => action.label === '+10%')!.refused).toBeDefined();
  });

  it('for a tank: its propellant and the pump; for a port: undocking; for a capsule: control from here', () => {
    const world = opposed();
    const vessel = activeVessel(world)!;
    const tank = partMenuModel(world, vessel, 'tank', sim)!;
    expect(tank.lines[0]!.label).toBe('Propellant');
    expect(tank.actions.filter((action) => action.pump).map((action) => action.pump)).toEqual([{ from: 'tank' }, { to: 'tank' }]);
    // Every part also offers the camera: center on it, and back on the vessel.
    expect(tank.actions.filter((action) => action.view).map((action) => action.view)).toEqual([{ partId: 'tank' }, { partId: null }]);
    const port = partMenuModel(world, vessel, 'port', sim)!;
    expect(port.lines.find((line) => line.label === 'Docked')!.value).toBe('to Visitor');
    // Engines burn, so undocking is refused for now.
    expect(port.actions[0]).toMatchObject({ label: 'Undock', refused: expect.any(String) });
    const capsule = partMenuModel(world, vessel, 'd1/capsule', sim)!;
    expect(capsule.actions[0]).toMatchObject({ label: 'Control from here', command: { type: 'setControlPart', partId: 'd1/capsule' } });
    // The capsule already in control offers no "Control from here"; since Milestone UX it offers renaming and a flag (refused in orbit).
    expect(partMenuModel(world, vessel, 'capsule', sim)!.actions.filter((action) => !action.view).map((action) => [action.label, action.refused ?? null])).toEqual([
      ['Rename vessel', null],
      ['Plant flag', 'Land first'],
    ]);
  });
});

describe('switching an engine on during rails warp (Milestone 7b review)', () => {
  it('ends rails warp first when the throttle is open, so nothing burns on rails', async () => {
    const { testSim } = await import('../testing/sim');
    const { findScenario } = await import('./scenarios');
    const { starterRocket } = await import('../testing/catalog');
    const { tickWorld } = await import('./warp');
    const real = testSim();
    let world = findScenario('docked-pair').build(real, starterRocket());
    const step = (commands: Command[]) => (world = tickWorld(world, commands, real).world);
    // Both engines lit and switched off, throttle open: nothing burns, so rails warp is allowed.
    world = { ...world, vessels: world.vessels.map((v) => ({ ...v, nextStage: 1, disabledEngines: ['engine'], docked: v.docked.map((d) => ({ ...d, partner: { ...d.partner, nextStage: 1, disabledEngines: ['engine'] } })) })) };
    step([{ type: 'setThrottle', value: 1 }]);
    step([{ type: 'setWarp', index: real.catalog.tuning.physicsWarpLevels.length }]);
    expect(world.vessels[0]!.motion.kind).toBe('rails');
    step([{ type: 'setEngineEnabled', partId: 'engine', enabled: true }]);
    expect(world.warpIndex).toBe(0);
    expect(world.vessels[0]!.motion.kind).toBe('physics');
  });
});
