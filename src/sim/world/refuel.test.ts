import { describe, expect, it } from 'vitest';
import { newCareer } from '../career/state';
import { approach } from '../testing/approach';
import { dockedByHand, tanker, tug } from '../testing/docking';
import { simWithRootBody } from '../testing/sim';
import { fireableEngines } from '../vessel/feed';
import { vesselAssembly } from '../vessel/merged';
import { pumpBlocker } from '../vessel/pump';
import { applyCommand, type Command } from './commands';
import type { SimEvent } from './events';
import { activeVessel, findVessel, type WorldState } from './state';
import { tickWorld } from './warp';

/** Milestone 7b step B7: refuelling across a dock, the Docking node and the First docking milestone. */

const sim = simWithRootBody({ mu: 0, atmosphere: null, rotationRateRadS: 0 });
const apply = (world: WorldState, ...commands: Command[]) => commands.reduce((current, command) => applyCommand(current, command, sim).world, world);

describe('refuelling across a dock', () => {
  it('a tanker docked to a lander refuels it by pumping, and the lander leaves with the propellant', () => {
    const docked = dockedByHand(sim, tug({ name: 'Lander' }), tanker());
    const lander = activeVessel(docked)!;
    // The lander's tank half empty.
    const halfEmpty = { ...docked, vessels: [{ ...lander, propellant: { ...lander.propellant, tank: lander.propellant['tank']! / 2 } }] };
    const vessel = activeVessel(halfEmpty)!;
    const assembly = vesselAssembly(vessel, sim.catalog);
    // Engines never draw across the dock: the lander's engine reaches only its own tank.
    expect(fireableEngines(assembly).find(({ part }) => part.instanceId === 'engine')!.reach.map((tank) => tank.instanceId)).toEqual(['tank']);
    // The pump goes across.
    expect(pumpBlocker(assembly, 'd1/tank', 'tank')).toBeNull();
    const before = { lander: vessel.propellant['tank']!, tanker: vessel.propellant['d1/tank']! };
    const filled = apply(halfEmpty, { type: 'pumpPropellant', fromId: 'd1/tank', toId: 'tank', amountKg: null });
    const after = activeVessel(filled)!.propellant;
    expect(after['tank']).toBeGreaterThan(before.lander);
    expect(after['tank']! + after['d1/tank']!).toBeCloseTo(before.lander + before.tanker, 9);
    // Undocked, each keeps what it now has.
    const parted = apply(filled, { type: 'undock', portId: 'port' });
    expect(findVessel(parted, lander.id)!.propellant['tank']).toBe(after['tank']);
    const tankerVessel = parted.vessels.find((other) => other.id !== lander.id)!;
    expect(tankerVessel.propellant['tank']).toBe(after['d1/tank']);
  });

  it('a free port still stops the pump', () => {
    const tanker2 = vesselAssembly({ blueprint: tanker(), docked: [] }, sim.catalog);
    expect(pumpBlocker(tanker2, 'tank', 'tank')).toBe('sameTank');
  });
});

describe('the career', () => {
  it('the Docking node: ports, RCS and the target modes, after Orbital navigation and a first orbit; nothing else needs it', () => {
    const node = sim.catalog.tech.find((candidate) => candidate.id === 'docking')!;
    expect(node.costScience).toBe(160); // 60 before Milestone X's bigger tree
    expect(node.requires).toEqual(['navigation']);
    expect(node.requiresMilestones).toEqual(['orbit']);
    expect(node.unlocks.parts).toEqual(['docking-port', 'side-docking-port', 'rcs-block']);
    expect(node.unlocks.sasModes).toEqual(['target', 'antiTarget']);
    expect(sim.catalog.tech.filter((other) => other.requires.includes('docking'))).toEqual([]);
  });

  it('docking in flight reaches First docking once, paying its reward', () => {
    const start = approach(sim, { host: tug(), partner: tug({ name: 'Visitor' }), hostPort: 'port', partnerPort: 'port' });
    let world: WorldState = { ...start, career: newCareer(sim.catalog) };
    const events: SimEvent[] = [];
    for (let i = 0; i < 120; i += 1) {
      const result = tickWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    const reached = events.filter((event) => event.type === 'milestoneReached' && event.milestone === 'firstDocking');
    expect(reached).toHaveLength(1);
    const reward = sim.catalog.career.milestones.firstDocking;
    expect(reward).toEqual({ funds: 20000, science: 15 });
    expect(world.career!.milestones).toContain('firstDocking');
  });
});

describe('recovering a docked vessel in a career (Milestone 7b review)', () => {
  it("pays for every owner's parts and propellant at its own share, and counts the partner's science", async () => {
    const { payRecovery } = await import('../career/update');
    const { recoveryFunds, sponsorshipFunds } = await import('../career/costs');
    const docked = dockedByHand(sim, tug({ name: 'Lander' }), tanker());
    const host = activeVessel(docked)!;
    const vessel = {
      ...host,
      fundedShare: 0.5,
      records: ['cradle:lowSpace'],
      docked: host.docked.map((dock) => ({ ...dock, partner: { ...dock.partner, fundedShare: 1, records: ['cradle:highSpace'] } })),
    };
    const world: WorldState = { ...docked, vessels: [vessel], career: newCareer(sim.catalog) };
    const { events } = payRecovery(world, vessel, sim);
    const paid = events.find((event) => event.type === 'recoveryPaid')!;
    const own = Object.fromEntries(Object.entries(vessel.propellant).filter(([id]) => !id.includes('/')));
    const theirs = { tank: vessel.propellant['d1/tank']! };
    const expected =
      recoveryFunds(vessel.blueprint, own, sim.catalog) * 0.5 +
      recoveryFunds(vessel.docked[0]!.partner.blueprint, theirs, sim.catalog) * 1 +
      sponsorshipFunds(['cradle:lowSpace', 'cradle:highSpace'], sim.catalog);
    expect(paid.type === 'recoveryPaid' && paid.funds).toBeCloseTo(expected, 6);
    expect(events.some((event) => event.type === 'milestoneReached' && event.milestone === 'returnFromSpace')).toBe(true);
  });
});
