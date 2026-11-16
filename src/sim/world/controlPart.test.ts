import { describe, expect, it } from 'vitest';
import { parseBlueprint } from '../data/blueprintSchema';
import { angleDelta } from '../math/angles';
import { deserializeSave, serializeSave } from '../save/game';
import { approach, type Approach } from '../testing/approach';
import { tug } from '../testing/docking';
import { simWithRootBody } from '../testing/sim';
import { designIssues } from '../vessel/blueprint';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import { applyCommand, type Command } from './commands';
import { flightReadouts } from './readouts';
import { activeVessel, findVessel, type VesselState, type WorldState } from './state';
import { stepWorld } from './step';

/** Milestone 7b step B6: several capsules, and "control from here". */

const sim = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
const BASE_Y = 7.4e6;
const noseToNose = (extra: Partial<Approach> = {}): Approach => ({ host: tug(), partner: tug({ name: 'Visitor' }), hostPort: 'port', partnerPort: 'port', ...extra });

function run(world: WorldState, steps: number, commands: (step: number) => Command[] = () => []) {
  let current = world;
  for (let i = 0; i < steps; i += 1) current = stepWorld(current, commands(i), sim).world;
  return current;
}
function dock(start: WorldState): WorldState {
  let current = start;
  for (let i = 0; i < 600 && current.vessels.length > 1; i += 1) current = stepWorld(current, [], sim).world;
  expect(current.vessels).toHaveLength(1);
  return current;
}
const apply = (world: WorldState, command: Command) => applyCommand(world, command, sim).world;
const physics = (vessel: VesselState) => vessel.motion as Extract<VesselState['motion'], { kind: 'physics' }>;
/** A docked pair drifting sideways (so prograde has a direction), at rest otherwise. */
const drifting = (world: WorldState): WorldState => ({
  ...world,
  vessels: world.vessels.map((vessel) => ({ ...vessel, motion: { ...physics(vessel), v: { x: 0, y: 3 } }, angularRateRadS: 0 })),
});

describe('control from here', () => {
  it('is set to a capsule of the vessel; its own capsule is stored as null; a tank is refused', () => {
    const docked = dock(approach(sim, noseToNose()));
    expect(activeVessel(apply(docked, { type: 'setControlPart', partId: 'd1/capsule' }))!.controlPartId).toBe('d1/capsule');
    expect(activeVessel(apply(docked, { type: 'setControlPart', partId: 'capsule' }))!.controlPartId).toBeNull();
    expect(apply(docked, { type: 'setControlPart', partId: 'd1/tank' })).toBe(docked);
  });

  it("prograde settles with the controlling capsule's nose along the velocity, from either capsule; the dial agrees", () => {
    for (const control of [null, 'd1/capsule']) {
      const start = apply(apply(drifting(dock(approach(sim, noseToNose()))), { type: 'setControlPart', partId: control }), { type: 'setSasMode', mode: 'prograde' });
      const world = run(start, 60 * 60);
      const vessel = activeVessel(world)!;
      const nose = vessel.angleRad + (control ? Math.PI : 0);
      expect(Math.abs(angleDelta(nose, Math.atan2(physics(vessel).v.y, physics(vessel).v.x))), String(control)).toBeLessThan(0.02);
      const readouts = flightReadouts(vessel, world.timeS, sim);
      expect(Math.abs(angleDelta(readouts.noseFromVerticalRad, readouts.progradeFromVerticalRad!)), String(control)).toBeLessThan(0.02);
    }
  });

  it('choosing a turned capsule while holding turns nothing', () => {
    const docked = run(apply(dock(approach(sim, noseToNose())), { type: 'setSasMode', mode: 'hold' }), 60);
    const before = activeVessel(docked)!.angleRad;
    const world = run(apply(docked, { type: 'setControlPart', partId: 'd1/capsule' }), 600);
    expect(Math.abs(angleDelta(activeVessel(world)!.angleRad, before))).toBeLessThan(1e-3);
  });

  it("↑ moves toward the controlling capsule's nose", () => {
    for (const [control, sign] of [[null, 1], ['d1/capsule', -1]] as const) {
      const start = apply(dock(approach(sim, noseToNose())), { type: 'setControlPart', partId: control });
      const vessel = activeVessel(start)!;
      const world = run(start, 60, (step) => (step === 0 ? [{ type: 'setTranslate', along: 1, across: 0 }] : []));
      const moved = activeVessel(world)!;
      const along = (physics(moved).v.x - physics(vessel).v.x) * Math.cos(vessel.angleRad) + (physics(moved).v.y - physics(vessel).v.y) * Math.sin(vessel.angleRad);
      expect(Math.sign(along), String(control)).toBe(sign);
    }
  });

  it("undocking while controlled from the partner's capsule: the player goes with it, momentum kept, the host's half left holding", () => {
    const docked = dock(approach(sim, noseToNose({ hostRateRadS: 0.003, partnerRateRadS: -0.002 })));
    const [host, visitor] = [activeVessel(docked)!, activeVessel(docked)!.docked[0]!.partner];
    const controlled = apply(apply(docked, { type: 'setControlPart', partId: 'd1/capsule' }), { type: 'setSasMode', mode: 'prograde' });
    const { world } = applyCommand(controlled, { type: 'undock', portId: 'port' }, sim);
    expect(world.activeVesselId).toBe(visitor.id);
    const left = findVessel(world, host.id)!;
    expect(left.sasMode).toBe('prograde');
    expect(left.throttle).toBe(0);
    expect(activeVessel(world)!.controlPartId).toBeNull();
    const momentum = (w: WorldState) =>
      w.vessels.reduce(
        (sum, vessel) => {
          const props = massProps(vesselAssembly(vessel, sim.catalog), vessel.propellant);
          const { r, v } = physics(vessel);
          return { x: sum.x + props.massKg * v.x, l: sum.l + props.massKg * (r.x * v.y - (r.y - BASE_Y) * v.x) + props.inertiaKgM2 * vessel.angularRateRadS };
        },
        { x: 0, l: 0 },
      );
    expect(momentum(world).x).toBeCloseTo(momentum(controlled).x, 6);
    // Positions sit 7,400 km from the body's center, so their last bit times the momentum is about 1e-6.
    expect(momentum(world).l).toBeCloseTo(momentum(controlled).l, 5);
  });

  it('a save with a control part loads; one naming a part that is not a capsule is refused; designs still need exactly one capsule', () => {
    const controlled = apply(dock(approach(sim, noseToNose())), { type: 'setControlPart', partId: 'd1/capsule' });
    const save = (world: WorldState) => JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null }, sim.catalog)));
    expect(deserializeSave(save(controlled), sim.catalog, 'test').world).toEqual(controlled);
    const bad = { ...controlled, vessels: controlled.vessels.map((vessel) => ({ ...vessel, controlPartId: 'd1/tank' })) };
    expect(() => deserializeSave(save(bad), sim.catalog, 'test')).toThrow(/is not a capsule/);
    const twoCapsules = parseBlueprint({ ...tug(), parts: [...tug().parts, { id: 'second', partId: 'capsule', attachedTo: { instanceId: 'port', node: 'top' } }] }, 'two capsules');
    expect(designIssues(twoCapsules, sim.catalog).join(' ')).toMatch(/capsule/i);
  });
});
