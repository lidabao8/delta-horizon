import { describe, expect, it } from 'vitest';
import { bodyStateAt, getBody } from '../bodies/system';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { testSim } from '../testing/sim';
import { staged } from '../vessel/deltaV';
import { blueprintFromStack } from '../vessel/blueprint';
import { vesselAssembly } from '../vessel/merged';
import { massProps } from '../vessel/massProps';
import type { Command } from './commands';
import { engineStatus, netThrustN } from './advanceVessel';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld, type VesselState, type WorldState } from './state';
import { burnStepAtS, burnStepS, burnWarpMaxFactor } from './burnWarp';
import { shipTimeS } from './shipClock';
import { tickWorld, warpLevels } from './warp';

/** Milestone R step R6: burn warp between the stars. */
const sim = testSim();
const tuning = sim.catalog.tuning;
const C = SPEED_OF_LIGHT_MS;
const TOP = warpLevels(tuning).length - 1;
const DAY_S = 86_400;

/**
 * A fusion torch ship with its engine hot and its radiators out, at `r` with velocity `v` in `bodyId`. Its fusion tank holds
 * 1 kg (infinite propellant feeds the engine, so almost nothing is left to boil off) and a full water tank brings it near 1 g.
 */
function torchShip(bodyId: string, r: { x: number; y: number }, v: { x: number; y: number }): WorldState {
  const blueprint = staged(
    blueprintFromStack('Torch', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'ballast', partId: 'tank', params: { diameterM: 4, lengthM: 9.5 } },
      { id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } },
      { id: 'engine', partId: 'fusion-torch' },
    ]),
    sim.catalog,
  );
  const wasteW = sim.catalog.parts['fusion-torch']?.engine?.fusion?.wasteW ?? 0;
  const count = Math.ceil(wasteW / sim.catalog.parts['radiator']!.radiator!.rejectW);
  const radiators = Array.from({ length: count }, (_, index) => ({ id: `radiator-${index}`, node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: 0.4 + Math.floor(index / 2) * 0.8 }));
  const withRadiators = { ...blueprint, parts: [...blueprint.parts, ...radiators.map(({ id, node, alongM }) => ({ id, partId: 'radiator', attachedTo: { instanceId: 'tank', node, alongM } }))] };
  const world = spawnInFlight(emptyWorld(), withRadiators, bodyId, { r, v }, Math.atan2(v.y, v.x), sim).world;
  const vessel = world.vessels[0]!;
  const panels = Object.fromEntries(radiators.map(({ id }) => [id, { out: true, atS: -1000 }]));
  return { ...world, rules: { ...world.rules, infinitePropellant: true as const }, vessels: [{ ...vessel, propellant: { ...vessel.propellant, tank: 1 }, panels, fusion: { engine: { status: 'hot' as const, litAtS: -1000, share: 1 } } }] };
}

const start: Command[] = [{ type: 'stage' }, { type: 'setThrottle', value: 1 }, { type: 'setSasMode', mode: 'prograde' } as Command];

/** Lights the engine (one tick), then burn-warps at `warpIndex` until home time reaches `untilS`, then back to 1× to finish exactly. */
function burnUntil(world: WorldState, warpIndex: number, untilS: number): WorldState {
  let current = tickWorld(world, start, sim).world;
  current = tickWorld(current, [{ type: 'setWarp', index: warpIndex }], sim).world;
  while (current.timeS < untilS) {
    const next = tickWorld(current, [], sim).world;
    const vessel = activeVessel(next);
    if (next.warpIndex !== warpIndex || vessel?.motion.kind !== 'physics') throw new Error(`burn warp ended at ${current.timeS} s`);
    current = next;
  }
  return current;
}

describe('burn warp between the stars', () => {
  it('runs at the deep levels in the Neighborhood only', () => {
    const deep = torchShip('neighborhood', { x: 1.5e15, y: 4e15 }, { x: 0.02 * C, y: 0 });
    expect(burnWarpMaxFactor(deep.vessels[0]!, sim)).toBe(tuning.relativity!.freeSpaceBurnMaxFactor);
    const cradle = getBody(sim.bodies, 'cradle');
    const radiusM = cradle.radiusM + 1_000_000;
    const orbit = torchShip('cradle', { x: radiusM, y: 0 }, { x: 0, y: Math.sqrt(cradle.mu / radiusM) });
    expect(burnWarpMaxFactor(orbit.vessels[0]!, sim)).toBe(tuning.fusion!.burnWarp.maxFactor);
    // Inside a star's sphere every step rule is today's: the free-space rules are never used there.
    const lit = tickWorld(orbit, start, sim).world;
    const vessel = activeVessel(lit)!;
    expect(burnStepS(vessel, sim, true)).toBe(burnStepS(vessel, sim, false));
    expect(burnStepS(vessel, sim)).toBeLessThanOrEqual(tuning.fusion!.burnWarp.maxStepS);
  });

  it('still shortens its step toward a star’s sphere', () => {
    const neighborhood = getBody(sim.bodies, 'neighborhood');
    const star = getBody(sim.bodies, neighborhood.childIds[0]!);
    const at = bodyStateAt(star, 0).r;
    const gapM = 1e11;
    const world = torchShip('neighborhood', { x: at.x - star.soiRadiusM - gapM, y: at.y }, { x: 0.02 * C, y: 0 });
    const vessel = activeVessel(tickWorld(world, start, sim).world)!;
    expect(burnStepAtS(vessel, 0, sim, true)).toBeLessThanOrEqual((tuning.fusion!.burnWarp.soiApproachFraction * gapM) / (0.02 * C));
    expect(burnStepAtS(vessel, 0, sim, true)).toBeLessThan(burnStepS(vessel, sim, true));
  });

  it('a burn for 30 days at 10⁸× matches the closed form for speed, distance and ship time to 10⁻⁶', () => {
    const world = torchShip('neighborhood', { x: 1.5e15, y: 4e15 }, { x: 0.02 * C, y: 0 });
    const lit = tickWorld(world, start, sim).world;
    const first = activeVessel(lit)!;
    if (first.motion.kind !== 'physics') throw new Error('not in physics');
    const end = burnUntil(world, TOP, 30 * DAY_S);
    const flown = activeVessel(end)!;
    if (flown.motion.kind !== 'physics') throw new Error('not in physics');
    // Infinite propellant: the mass barely changes (a little of the 1 kg boils off), so the proper acceleration is constant.
    const massOf = (vessel: VesselState) => massProps(vesselAssembly(vessel, sim.catalog), vessel.propellant).massKg;
    expect(Math.abs(massOf(flown) / massOf(first) - 1)).toBeLessThan(1e-7);
    const a = Math.abs(netThrustN(engineStatus(first, vesselAssembly(first, sim.catalog)).burningEngines, 0)) / massOf(first);
    expect(a / 9.80665).toBeGreaterThan(0.8);
    expect(a / 9.80665).toBeLessThan(1.2);
    const phi0 = Math.atanh(first.motion.v.x / C);
    // Home time t → rapidity: t = (c/a)(sinh φ − sinh φ0); ship time τ = (c/a)(φ − φ0); distance (c²/a)(cosh φ − cosh φ0).
    const tS = end.timeS - lit.timeS;
    expect(tS).toBeGreaterThan(30 * DAY_S);
    const phi = Math.asinh((a * tS) / C + Math.sinh(phi0));
    const tauS = (C / a) * (phi - phi0);
    const xM = ((C * C) / a) * (Math.cosh(phi) - Math.cosh(phi0));
    expect(Math.hypot(flown.motion.v.x, flown.motion.v.y) / (C * Math.tanh(phi))).toBeCloseTo(1, 6);
    expect((flown.motion.r.x - first.motion.r.x) / xM).toBeCloseTo(1, 6);
    expect((shipTimeS(flown, end.timeS) - shipTimeS(first, lit.timeS)) / tauS).toBeCloseTo(1, 6);
  });
});
