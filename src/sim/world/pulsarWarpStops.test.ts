import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { warpIndexOf } from '../testing/golden';
import { capsuleOnly, testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { staged } from '../vessel/deltaV';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { physicsPulsarFailureInS } from './pulsarBeam';
import { toRails } from './rails';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type WorldState } from './state';
import { tickWorld } from './warp';

// 2026-12-19 (interstellar plan check): round Lantern every warp level stops a little before the beam burns a part away. Rails warp
// did already (T6); physics warp and burn warp now do too, and burn warp heats the other vessels on rails as a rails tick does.
const sim = testSim();
const tuning = sim.catalog.tuning;
const lantern = getBody(sim.bodies, 'lantern');
const cradle = getBody(sim.bodies, 'cradle');
const circular = (body: typeof lantern, radiusM: number) => ({ r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(body.mu / radiusM) } });

function run(world: WorldState, count: number, script: (tick: number, world: WorldState) => Command[], until?: (events: SimEvent[]) => boolean) {
  const events: SimEvent[] = [];
  let current = world;
  for (let tick = 0; tick < count && !(until?.(events) ?? false); tick += 1) {
    const result = tickWorld(current, script(tick, current), sim);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}

/** A fusion ship, lit and spooled up, with radiators for its waste heat, in a circle round `body` (as in burnWarp.test.ts). */
function fusionShip(body: typeof lantern, radiusM: number, engine = 'fusion-drive'): WorldState {
  const blueprint = staged(
    blueprintFromStack('Torch', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } },
      { id: 'engine', partId: engine },
    ]),
    sim.catalog,
  );
  const wasteW = sim.catalog.parts[engine]?.engine?.fusion?.wasteW ?? 0;
  const count = Math.ceil(wasteW / sim.catalog.parts['radiator']!.radiator!.rejectW);
  const radiators = Array.from({ length: count }, (_, index) => ({ id: `radiator-${index}`, node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: 0.4 + Math.floor(index / 2) * 0.8 }));
  const withRadiators = { ...blueprint, parts: [...blueprint.parts, ...radiators.map(({ id, node, alongM }) => ({ id, partId: 'radiator', attachedTo: { instanceId: 'tank', node, alongM } }))] };
  const world = spawnInFlight(emptyWorld(), withRadiators, body.id, circular(body, radiusM), Math.PI / 2, sim).world;
  const vessel = world.vessels[0]!;
  const panels = Object.fromEntries(radiators.map(({ id }) => [id, { out: true, atS: -1000 }]));
  return { ...world, vessels: [{ ...vessel, panels, fusion: { engine: { status: 'hot' as const, litAtS: -1000, share: 1 } } }] };
}
const lit = (railsIndex: number) => (tick: number, world: WorldState): Command[] =>
  tick === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: 0.05 }, { type: 'setSasMode', mode: 'prograde' } as Command] : world.warpIndex === 0 && tick === 1 ? [{ type: 'setWarp', index: railsIndex }] : [];

describe('warp stops for Lantern’s beam at every level', () => {
  it('physics warp (16×) in a 1,000 km orbit drops to 1× before the capsule is lost', () => {
    const world = spawnInFlight(emptyWorld(), capsuleOnly(), 'lantern', circular(lantern, 1e6), 0, sim).world;
    expect(physicsPulsarFailureInS(activeVessel(world)!, 0, sim, 1)).toBeLessThan(1000);
    const top = tuning.physicsWarpLevels.length - 1;
    const { world: end, events } = run(world, 20_000, (_tick, current) => (current.warpIndex === top ? [] : current.warpIndex === 0 && !current.vessels[0]?.heat ? [{ type: 'setWarp', index: top }] : []), (seen) => seen.some((event) => event.type === 'warpStopped'));
    const stop = events.find((event) => event.type === 'warpStopped');
    expect(stop).toMatchObject({ reason: 'heat' });
    expect(events.some((event) => event.type === 'destroyed' || event.type === 'partLost')).toBe(false);
    expect(end.warpIndex).toBe(0);
    // A little before the part would go: about the usual margin left, at the average beam.
    const left = physicsPulsarFailureInS(activeVessel(end)!, end.timeS, sim, 1);
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(tuning.warpStopBeforeEventS);
  });

  it('burn warp round Lantern stops for the heat before a part is lost', () => {
    const world = fusionShip(lantern, 3e6);
    expect(physicsPulsarFailureInS(activeVessel(world)!, 0, sim, 1)).toBeLessThan(20_000);
    const { events } = run(world, 3000, lit(warpIndexOf(tuning, 'rails', 1000)), (seen) => seen.some((event) => event.type === 'warpStopped'));
    expect(events.find((event) => event.type === 'warpStopped')).toMatchObject({ reason: 'heat' });
    expect(events.some((event) => event.type === 'destroyed' || event.type === 'partLost')).toBe(false);
  });

  it('burn warp elsewhere heats a vessel left on rails round Lantern, as a rails tick would', () => {
    const torch = fusionShip(cradle, cradle.radiusM + 1_000_000);
    const parked = spawnInFlight(emptyWorld(), capsuleOnly(), 'lantern', circular(lantern, 1e6), 0, sim).world.vessels[0]!;
    const world: WorldState = { ...torch, vessels: [...torch.vessels, { ...toRails(parked, 0), id: 'parked', name: 'Parked' }] };
    const { events } = run(world, 400, lit(warpIndexOf(tuning, 'rails', 1000)));
    expect(events.find((event) => event.type === 'destroyed' && event.vesselId === 'parked')).toMatchObject({ cause: 'heat' });
  });
});
