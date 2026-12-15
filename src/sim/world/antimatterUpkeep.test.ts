import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { vesselAssembly } from '../vessel/merged';
import { advanceMachines, machineOn } from './antimatterUpkeep';
import { applyCommand } from './commands';
import { spawnInFlight } from './spawn';
import { stepPhysics } from './step';
import { emptyWorld, type VesselState, type WorldState } from './state';

/** Milestone A, step A4: power plants, accelerator rings and the antimatter reactor. */
const sim = testSim();
const cradle = getBody(sim.bodies, 'cradle');
const orbitR = cradle.radiusM + 2e5;
const orbitV = Math.sqrt(cradle.mu / orbitR);
const DAY = 86_400;

/** A station: probe core, battery pack, a trap II, a deuterium tank, the given machines and `radiators` radiators. */
function station(machines: readonly { id: string; partId: string }[], radiators: number, trap = 'penning-trap-2'): { world: WorldState; id: string } {
  const parts = [
    { id: 'core', partId: 'probe-core' },
    { id: 'pack', partId: 'battery-pack' },
    { id: 'trap', partId: trap },
    { id: 'fuel', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 } },
    ...machines,
    ...Array.from({ length: radiators }, (_, index) => ({ id: `rad${index}`, partId: 'radiator' })),
  ];
  const spawned = spawnInFlight(emptyWorld(), blueprintFromStack('Station', parts), 'cradle', { r: { x: 0, y: orbitR }, v: { x: -orbitV, y: 0 } }, 0, sim);
  const panels = Object.fromEntries(Array.from({ length: radiators }, (_, index) => [`rad${index}`, { out: true, atS: 0 }]));
  const vessels = spawned.world.vessels.map((vessel) => ({ ...vessel, panels, sasMode: 'off' as const }));
  return { world: { ...spawned.world, vessels }, id: spawned.vesselId };
}

const vesselOf = (world: WorldState, id: string): VesselState => world.vessels.find((vessel) => vessel.id === id)!;
const withState = (vessel: VesselState, propellant: Record<string, number>, on: readonly string[]): VesselState => ({
  ...vessel,
  propellant: { ...vessel.propellant, ...propellant },
  machines: Object.fromEntries(on.map((id) => [id, true as const])),
});
const run = (vessel: VesselState, dtS: number) => advanceMachines(vessel, vesselAssembly(vessel, sim.catalog), dtS, dtS, sim);

const plantKgS = 2.5e8 * 2.8935e-12;

describe('power plants and rings (Milestone A)', () => {
  it('a ring I on a power plant makes 1 ng a day into the traps, and the plant burns its deuterium at full rate', () => {
    const { world, id } = station([{ id: 'plant', partId: 'fusion-power-plant' }, { id: 'ring', partId: 'accelerator-ring-1' }], 9);
    const vessel = withState(vesselOf(world, id), { fuel: 10_000, trap: 0 }, ['plant', 'ring']);
    const result = run(vessel, DAY);
    expect(result.madeKg).toBeCloseTo(1e-12, 24);
    expect(result.vessel.propellant.trap).toBeCloseTo(1e-12, 24);
    expect(result.vessel.propellant.fuel).toBeCloseTo(10_000 - plantKgS * DAY, 6);
    expect(result.busW).toBeCloseTo(2.5e8 - 1e4, 3);
    expect(result.events).toEqual([]);
    expect(machineOn(result.vessel, 'ring') && machineOn(result.vessel, 'plant')).toBe(true);
  });

  it('with too little radiator room a plant puts out its share, and a ring it cannot carry makes nothing and switches off', () => {
    const { world, id } = station([{ id: 'plant', partId: 'fusion-power-plant' }, { id: 'ring', partId: 'accelerator-ring-6' }], 3);
    const vessel = withState(vesselOf(world, id), { fuel: 10_000, trap: 0 }, ['plant', 'ring']);
    const result = run(vessel, 60);
    // 9 MW of 25 MW waste carried: 36% of 250 MW, far short of the ring's 1 GW.
    expect(result.busW).toBeCloseTo(2.5e8 * (9 / 25), 3);
    expect(result.madeKg).toBe(0);
    expect(result.vessel.propellant.trap).toBe(0);
    expect(result.events).toMatchObject([{ type: 'productionStopped', partId: 'ring', reason: 'noPower' }]);
    expect(machineOn(result.vessel, 'ring')).toBe(false);
  });

  it('rings stop when the traps are full', () => {
    const { world, id } = station([{ id: 'plant', partId: 'fusion-power-plant' }, { id: 'ring', partId: 'accelerator-ring-1' }], 9, 'penning-trap-1');
    const capacity = vesselAssembly(vesselOf(world, id), sim.catalog).allParts.find((part) => part.instanceId === 'trap')!.propellantCapacityKg;
    const full = run(withState(vesselOf(world, id), { fuel: 10_000, trap: capacity }, ['plant', 'ring']), 60);
    expect(full.madeKg).toBe(0);
    expect(full.events).toMatchObject([{ type: 'productionStopped', partId: 'ring', reason: 'trapsFull' }]);
    // Room for half a day's making: the trap fills to the brim and the ring switches off.
    const nearly = run(withState(vesselOf(world, id), { fuel: 10_000, trap: capacity - 0.5e-12 }, ['plant', 'ring']), DAY);
    // (0.01 kg less 0.5 ng loses a few digits in double precision.)
    expect(nearly.madeKg / 0.5e-12).toBeCloseTo(1, 4);
    expect(nearly.vessel.propellant.trap).toBe(capacity);
    expect(machineOn(nearly.vessel, 'ring')).toBe(false);
  });

  it('a plant runs out of fuel on time and switches off', () => {
    const { world, id } = station([{ id: 'plant', partId: 'fusion-power-plant' }], 9);
    const fuelKg = 10;
    let vessel = withState(vesselOf(world, id), { fuel: fuelKg }, ['plant']);
    let timeS = 0;
    while (machineOn(vessel, 'plant') && timeS < 100 * DAY) {
      vessel = run(vessel, 60).vessel;
      timeS += 60;
    }
    expect(Math.abs(timeS - fuelKg / plantKgS)).toBeLessThanOrEqual(60);
    expect(vessel.propellant.fuel).toBe(0);
  });

  it('an antimatter reactor powers the bus but cannot run a ring, and burns 0.48 g a day', () => {
    const { world, id } = station([{ id: 'amr', partId: 'antimatter-reactor' }, { id: 'ring', partId: 'accelerator-ring-1' }], 1);
    const vessel = withState(vesselOf(world, id), { trap: 1e-3 }, ['amr', 'ring']);
    const result = run(vessel, DAY);
    expect(result.busW).toBeCloseTo(5e6, 3);
    expect(result.madeKg).toBe(0);
    expect(result.events).toMatchObject([{ type: 'productionStopped', partId: 'ring', reason: 'noPower' }]);
    expect(1e-3 - result.vessel.propellant.trap!).toBeCloseTo(0.48e-3, 5);
  });

  it('an antimatter reactor needs 1 MJ from the batteries to start', () => {
    const { world, id } = station([{ id: 'amr', partId: 'antimatter-reactor' }], 1);
    const low = { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, chargeJ: 0.5e6 })) };
    const refused = applyCommand(low, { type: 'toggleMachine', partId: 'amr' }, sim);
    expect(machineOn(vesselOf(refused.world, id), 'amr')).toBe(false);
    expect(refused.events).toMatchObject([{ type: 'productionStopped', reason: 'noStartCharge' }]);
    // A full battery pack and probe core (1.6 MJ): it starts, spending 1 MJ.
    const started = applyCommand(world, { type: 'toggleMachine', partId: 'amr' }, sim);
    expect(machineOn(vesselOf(started.world, id), 'amr')).toBe(true);
    expect(vesselOf(started.world, id).chargeJ).toBeCloseTo(0.6e6, 3);
    // And switches off again with the same command.
    const stopped = applyCommand(started.world, { type: 'toggleMachine', partId: 'amr' }, sim);
    expect(vesselOf(stopped.world, id).machines).toBeUndefined();
  });

  it('in flight the station fills its trap and its plant keeps the batteries full', () => {
    const { world, id } = station([{ id: 'plant', partId: 'fusion-power-plant' }, { id: 'ring', partId: 'accelerator-ring-4' }], 9);
    let current: WorldState = { ...world, vessels: world.vessels.map((vessel) => ({ ...withState(vessel, { fuel: 10_000, trap: 0 }, ['plant', 'ring']), chargeJ: 1e5 })) };
    for (let index = 0; index < 120; index += 1) current = stepPhysics(current, sim).world;
    const vessel = vesselOf(current, id);
    // Ring IV: 1 g a day, so two seconds make about 23 µg.
    expect(vessel.propellant.trap).toBeCloseTo((1e-3 * 2) / DAY, 12);
    expect(vessel.chargeJ).toBeUndefined();
  });
});

describe('the part menu for machines and drives (Milestone A)', () => {
  it('offers Switch on for a ring and a plant, a fuel switch for the plant, and none for the beam-core drive', async () => {
    const { partMenuModel } = await import('../../ui/partMenu');
    const { world, id } = station(
      [
        { id: 'plant', partId: 'fusion-power-plant' },
        { id: 'ring', partId: 'accelerator-ring-1' },
        { id: 'drive', partId: 'beam-core-drive' },
      ],
      1,
    );
    const vessel = vesselOf(world, id);
    const labels = (partId: string) => partMenuModel(world, vessel, partId, sim)!.actions.map((action) => action.label);
    expect(labels('ring')).toContain('Switch on');
    expect(labels('plant')).toEqual(expect.arrayContaining(['Switch on', 'Switch to Helium-3']));
    expect(labels('drive').some((label) => label.startsWith('Switch to'))).toBe(false);
    // The command refuses it too.
    const refused = applyCommand(world, { type: 'toggleFusionFuel', partId: 'drive' }, sim);
    expect(refused.world).toBe(world);
    // The plant's fuel switches.
    const switched = applyCommand(world, { type: 'toggleFusionFuel', partId: 'plant' }, sim);
    expect(vesselAssembly(vesselOf(switched.world, id), sim.catalog).allParts.find((part) => part.instanceId === 'plant')!.fuel).toBe('helium3');
  });

  it('shows a trap in antimatter units with its draw, blast reach and how long its power lasts (A10)', async () => {
    const { partMenuModel } = await import('../../ui/partMenu');
    const { world, id } = station([], 0);
    const emptyVessel = withState(vesselOf(world, id), { trap: 0 }, []);
    const empty = partMenuModel({ ...world, vessels: [emptyVessel] }, emptyVessel, 'trap', sim)!;
    const lineOf = (model: typeof empty, label: string) => model.lines.find((line) => line.label === label)?.value;
    expect(lineOf(empty, 'Antimatter')).toMatch(/^0 ng \/ /);
    expect(lineOf(empty, 'Holding draws')).toBe('Nothing while empty');
    expect(lineOf(empty, 'Power lasts')).toBeUndefined();
    const held = { ...vesselOf(world, id), propellant: { ...vesselOf(world, id).propellant, trap: 1e-3 } };
    const model = partMenuModel({ ...world, vessels: [held] }, held, 'trap', sim)!;
    expect(lineOf(model, 'Antimatter')).toMatch(/^1\.00 g \/ /);
    expect(lineOf(model, 'Holding draws')).toMatch(/W$/);
    // A gram reaches 10 km × 0.1 = 1 km.
    expect(lineOf(model, 'Blast if it fails')).toMatch(/^1(\.0+)? km$/);
    expect(lineOf(model, 'Power lasts')).toMatch(/ (s|min|h|days)$|Not running down/);
    expect(model.actions.map((action) => action.label)).toEqual(expect.arrayContaining(['Pump from here', 'Pump into here']));
  });

  it('shows what the rings make now, when the traps fill and how long the plant fuel lasts (A10)', async () => {
    const { partMenuModel, formatSpan } = await import('../../ui/partMenu');
    const { world, id } = station([{ id: 'plant', partId: 'fusion-power-plant' }, { id: 'ring', partId: 'accelerator-ring-1' }], 9);
    const vessel = withState(vesselOf(world, id), { fuel: 10_000, trap: 0 }, ['plant', 'ring']);
    const lineOf = (partId: string, label: string) => partMenuModel({ ...world, vessels: [vessel] }, vessel, partId, sim)!.lines.find((line) => line.label === label)?.value;
    expect(lineOf('ring', 'All rings now')).toBe('1.00 ng a day');
    expect(lineOf('ring', 'Traps full in')).toMatch(/days$/);
    expect(lineOf('plant', 'Fuel left')).toContain(`lasts ${formatSpan(10_000 / plantKgS)}`);
    // Switched off: no rates.
    const off = withState(vesselOf(world, id), { fuel: 10_000, trap: 0 }, []);
    expect(partMenuModel({ ...world, vessels: [off] }, off, 'ring', sim)!.lines.some((line) => line.label === 'All rings now')).toBe(false);
  });

  it('formats spans from seconds to days', async () => {
    const { formatSpan } = await import('../../ui/partMenu');
    expect(formatSpan(40)).toBe('40 s');
    expect(formatSpan(600)).toBe('10 min');
    expect(formatSpan(5 * 3600)).toBe('5.0 h');
    expect(formatSpan(3.1 * DAY)).toBe('3.1 days');
    expect(formatSpan(365 * DAY)).toBe('365 days');
  });
});
