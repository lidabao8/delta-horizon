import { describe, expect, it } from 'vitest';
import { bodyStateAt, getBody } from '../bodies/system';
import { newCareer } from '../career/state';
import { subjectPayout, transmitShare } from '../career/experiments';
import { payRecovery } from '../career/update';
import { starterRocket } from '../testing/catalog';
import { probeDesign, probeInOrbit, probeInOrbitOut } from '../testing/probes';
import { testSim } from '../testing/sim';
import { vesselAssembly } from '../vessel/merged';
import { withStoredPlaces } from '../vessel/placement';
import { chargeOf } from './charge';
import { applyCommand } from './commands';
import { commNetwork, STATION_ID, transmitStatus } from './comms';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import type { Blueprint } from '../data/blueprintSchema';

/** Milestone 9: the comm network (range, line of sight, relays) and sending science. */
const sim = testSim();
const link = (world: WorldState, id: string) => commNetwork(world, sim).byVessel[id]!;

describe('the comm network', () => {
  it('a capsule in orbit round Cradle is linked straight to the station', () => {
    const world = spawnInFlight(emptyWorld(), starterRocket(), 'cradle', { r: { x: 0, y: 8.4e5 }, v: { x: -2300, y: 0 } }, 0, sim).world;
    const found = link(world, activeVessel(world)!.id);
    expect(found.state).toBe('linked');
    expect(found.hops).toBe(1);
    expect(found.path).toEqual([activeVessel(world)!.id, STATION_ID]);
  });

  it('a probe core reaches Cradle space but not Rust with its built-in radio; a dish reaches Rust', () => {
    const near = probeInOrbit(sim, probeDesign(sim), 'cradle', 2e5);
    expect(link(near.world, near.vesselId).state).toBe('linked');
    const farCore = probeInOrbit(sim, probeDesign(sim), 'rust', 1e5);
    expect(link(farCore.world, farCore.vesselId).state).toBe('range');
    // The dish unfolds (2026-11-30); out, it reaches Rust.
    const farDish = probeInOrbitOut(sim, probeDesign(sim, ['dish-antenna']), 'rust', 1e5);
    expect(link(farDish.world, farDish.vesselId).state).toBe('linked');
  });

  it('a body in the way blocks a link: a vessel behind Lumen is out of touch, one in front is linked', () => {
    const lumen = getBody(sim.bodies, 'lumen');
    const away = bodyStateAt(lumen, 0).r;
    const unit = { x: away.x / Math.hypot(away.x, away.y), y: away.y / Math.hypot(away.x, away.y) };
    const distance = lumen.radiusM + 1e5;
    const place = (sign: number): WorldState => {
      const made = spawnInFlight(emptyWorld(), probeDesign(sim), 'lumen', { r: { x: sign * unit.x * distance, y: sign * unit.y * distance }, v: { x: 0, y: 0 } }, 0, sim);
      return made.world;
    };
    expect(link(place(1), 'vessel-1').state).toBe('blocked');
    expect(link(place(-1), 'vessel-1').state).toBe('linked');
  });

  it('a relay passes a link on: a whip probe at Rust is out of touch alone and linked through a relay satellite beside it', () => {
    const lone = probeInOrbit(sim, probeDesign(sim, ['whip-antenna']), 'rust', 1e5);
    expect(link(lone.world, lone.vesselId).state).toBe('range');
    const relay = probeInOrbit(sim, probeDesign(sim, ['relay-dish']), 'rust', 2e5, 0.4, lone.world);
    const network = commNetwork(relay.world, sim);
    expect(network.byVessel[lone.vesselId]!.state).toBe('linked');
    expect(network.byVessel[lone.vesselId]!.hops).toBe(2);
    expect(network.byVessel[lone.vesselId]!.path).toEqual([lone.vesselId, relay.vesselId, STATION_ID]);
    expect(network.byVessel[relay.vesselId]!.hops).toBe(1);
    expect(network.links).toHaveLength(2);
  });

  it('a probe with no charge is no node and cannot relay', () => {
    const lone = probeInOrbit(sim, probeDesign(sim, ['whip-antenna']), 'rust', 1e5);
    const relay = probeInOrbit(sim, probeDesign(sim, ['relay-dish']), 'rust', 2e5, 0.4, lone.world);
    const dead: WorldState = { ...relay.world, vessels: relay.world.vessels.map((vessel) => (vessel.id === relay.vesselId ? { ...vessel, chargeJ: 0 } : vessel)) };
    expect(link(dead, relay.vesselId).state).toBe('noPower');
    expect(link(dead, lone.vesselId).state).toBe('range');
  });
});

describe('sending science', () => {
  const withThermometer = (design: Blueprint): Blueprint => {
    const placed = withStoredPlaces(design, sim.catalog);
    const host = placed.parts[0]!;
    return { ...placed, parts: [...placed.parts, { id: 'thermometer-1', partId: 'thermometer', attachedTo: { instanceId: host.id, node: 'overlay' as const }, place: { ...host.place! } }] };
  };
  const career = () => ({ ...emptyWorld(), career: newCareer(sim.catalog) });

  // Milestone KS: running stores the result; Send pays the experiment's transmit share and costs charge; recovery pays the rest.
  const runAndKey = (world: WorldState) => {
    const run = applyCommand(world, { type: 'runExperiment', partId: 'thermometer-1' }, sim);
    const done = run.events.find((event) => event.type === 'experimentDone');
    if (done?.type !== 'experimentDone') throw new Error(`not run: ${JSON.stringify(run.events)}`);
    return { world: run.world, key: done.key };
  };

  it('a linked probe sends a stored result: the transmit share paid, the cost taken from its batteries, the result gone', () => {
    const made = probeInOrbit(sim, withThermometer(probeDesign(sim)), 'cradle', 2e5, 0, career());
    expect(transmitStatus(made.world, activeVessel(made.world)!, sim)).toBe('ok');
    const { world, key } = runAndKey(made.world);
    expect(world.career!.science).toBe(0);
    const sent = applyCommand(world, { type: 'transmitResult', partId: 'thermometer-1', key }, sim);
    const event = sent.events.find((candidate) => candidate.type === 'resultSent');
    expect(event?.type === 'resultSent' && event.science).toBeCloseTo(subjectPayout(key, 0, sim.catalog, transmitShare(key, sim.catalog)), 9);
    expect(sent.world.career!.scienceCollected[key]).toBeCloseTo(subjectPayout(key, 0, sim.catalog, transmitShare(key, sim.catalog)), 9);
    const vessel = activeVessel(sent.world)!;
    expect(vessel.science).toHaveLength(0);
    expect(chargeOf(vessel, 100000)).toBeCloseTo(100000 - sim.catalog.tuning.power!.transmitJ, 6);
  });

  it('with no link it cannot be sent; recovery pays it in full', () => {
    const made = probeInOrbit(sim, withThermometer(probeDesign(sim)), 'rust', 1e5, 0, career());
    const { world, key } = runAndKey(made.world);
    const refused = applyCommand(world, { type: 'transmitResult', partId: 'thermometer-1', key }, sim);
    expect(refused.events[0]).toMatchObject({ type: 'experimentRefused', reason: 'noLink' });
    // Running it again while holding it is refused too.
    expect(applyCommand(world, { type: 'runExperiment', partId: 'thermometer-1' }, sim).events[0]).toMatchObject({ type: 'experimentRefused', reason: 'alreadyHeld' });
    const home = payRecovery(world, activeVessel(world)!, sim);
    expect(home.world.career!.science).toBeCloseTo(subjectPayout(key, 0, sim.catalog) * world.rules.scienceRewardMult, 9);
  });

  it('a stored result can be sent later, once a relay brings a link', () => {
    const made = probeInOrbit(sim, withThermometer(probeDesign(sim)), 'rust', 1e5, 0, career());
    const { world, key } = runAndKey(made.world);
    const relay = probeInOrbit(sim, probeDesign(sim, ['relay-dish']), 'rust', 2e5, 0.4, world);
    const flownAgain = { ...relay.world, activeVesselId: made.vesselId };
    const sent = applyCommand(flownAgain, { type: 'transmitResult', partId: 'thermometer-1', key }, sim);
    expect(sent.events[0]?.type).toBe('resultSent');
    expect(sent.world.career!.science).toBeGreaterThan(0);
    expect(sent.world.vessels.find((vessel) => vessel.id === made.vesselId)!.science).toHaveLength(0);
  });

  it('a capsule at Cradle sends and loses only a sliver of its built-in battery', () => {
    const rocket = withStoredPlaces(starterRocket(), sim.catalog);
    const capsule = rocket.parts.find((part) => sim.catalog.parts[part.partId]?.command)!;
    const fitted: Blueprint = { ...rocket, parts: [...rocket.parts, { id: 'thermometer-1', partId: 'thermometer', attachedTo: { instanceId: capsule.id, node: 'overlay' as const }, place: { ...capsule.place! } }] };
    const world = spawnInFlight(career(), fitted, 'cradle', { r: { x: 0, y: getBody(sim.bodies, 'cradle').radiusM + 5003 }, v: { x: 0, y: 0 } }, 0, sim).world;
    const { world: ran, key } = runAndKey(world);
    const sent = applyCommand(ran, { type: 'transmitResult', partId: 'thermometer-1', key }, sim);
    expect(sent.events[0]?.type).toBe('resultSent');
    expect(activeVessel(sent.world)!.chargeJ).toBe(2000000 - sim.catalog.tuning.power!.transmitJ);
    expect(vesselAssembly(activeVessel(sent.world)!, sim.catalog)).toBeTruthy();
  });
});
