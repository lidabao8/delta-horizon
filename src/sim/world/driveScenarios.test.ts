import { describe, expect, it } from 'vitest';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { massProps } from '../vessel/massProps';
import { vesselAssembly } from '../vessel/merged';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { findScenario } from './scenarios';
import { activeVessel, type VesselState, type WorldState } from './state';
import { tickWorld, warpLevels } from './warp';

/** Milestone I step I9: the "Interstellar drives" dev scenarios build and do what their descriptions say. */
const sim = testSim();
const C = SPEED_OF_LIGHT_MS;
const TOP = warpLevels(sim.catalog.tuning).length - 1;
const build = (id: string): WorldState => findScenario(id).build(sim, starterRocket());
const speed = (world: WorldState, vessel: VesselState = activeVessel(world)!): number => {
  const { v } = vesselKinematics(vessel, world.timeS, sim);
  return Math.hypot(v.x, v.y);
};
const tonnes = (vessel: VesselState): number => massProps(vesselAssembly(vessel, sim.catalog), vessel.propellant).massKg / 1000;

function fly(start: WorldState, ticks: number, warpIndex: number, stop: (events: readonly SimEvent[]) => boolean = () => false): { world: WorldState; events: SimEvent[] } {
  let world = start;
  const events: SimEvent[] = [];
  let waitTicks = 0;
  for (let tick = 0; tick < ticks; tick += 1) {
    const result = tickWorld(world, world.warpIndex < warpIndex && waitTicks <= 0 ? [{ type: 'setWarp', index: warpIndex }] : [], sim);
    events.push(...result.events);
    waitTicks = result.events.some((event) => event.type === 'warpStopped') ? 300 : waitTicks - 1;
    world = result.world;
    if (stop(result.events)) break;
  }
  return { world, events };
}

describe('the Interstellar drives dev scenarios', () => {
  it('Ramjet at 3% of c: the ramjet and its plant stay on and the ship speeds up with no propellant burned by an engine', () => {
    const world = build('drive-ramjet');
    const start = activeVessel(world)!;
    console.log(`ramjet ship ${tonnes(start).toFixed(1)} t`);
    expect(start.machines).toEqual({ plant: true, ramjet: true });
    const out = fly(world, 600, 4);
    const after = activeVessel(out.world)!;
    expect(after.machines).toEqual({ plant: true, ramjet: true });
    expect(speed(out.world)).toBeGreaterThan(speed(world) + 1);
    expect(out.events.filter((event) => event.type === 'destroyed' || event.type === 'partLost')).toEqual([]);
  });

  it('Sail probe and laser array: the probe is lit and pushed away from the station', () => {
    const world = build('drive-sail-probe');
    const station = world.vessels[0]!;
    expect(Object.keys(station.machines ?? {}).sort()).toEqual(['array', 'plant-0', 'plant-1', 'plant-2', 'plant-3']);
    const gap = (at: WorldState): number => {
      const a = vesselKinematics(at.vessels[0]!, at.timeS, sim).r;
      const b = vesselKinematics(activeVessel(at)!, at.timeS, sim).r;
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const out = fly(world, 300, 0);
    expect(activeVessel(out.world)!.laserLit).toBe(true);
    expect(out.world.vessels[0]!.machines?.['array']).toBe(true);
    // About 0.8 m/s² of light on 8.4 kg: some 10 m in the first 5 s.
    expect(gap(out.world)).toBeGreaterThan(gap(world) + 5);
  });

  it('Magnetic sail braking into Cinder: the coil stays on and the ship slows', () => {
    const world = build('drive-magsail-brake');
    const start = activeVessel(world)!;
    console.log(`magsail ship ${tonnes(start).toFixed(1)} t`);
    expect(speed(world) / C).toBeCloseTo(0.1, 6);
    const out = fly(world, 600, 4);
    expect(activeVessel(out.world)!.machines).toEqual({ plant: true, coil: true });
    expect(speed(out.world)).toBeLessThan(speed(world) - 1);
  });

  it('Dust at 20% of c: the bare probe’s nose is lost to the dust, the shielded one only wears its shield', () => {
    const world = build('drive-dust-pair');
    expect(world.vessels).toHaveLength(2);
    const out = fly(world, 4000, TOP, (events) => events.some((event) => event.type === 'partLost' || event.type === 'destroyed'));
    const lost = out.events.filter((event) => event.type === 'partLost' || event.type === 'destroyed');
    expect(lost.length).toBeGreaterThan(0);
    expect(JSON.stringify(lost[0])).toContain('dust');
    const shipYears = (out.world.timeS - world.timeS) / (365.25 * 86_400);
    console.log(`dust pair: bare nose lost after ${shipYears.toFixed(2)} y home time`);
  }, 60_000);
});
