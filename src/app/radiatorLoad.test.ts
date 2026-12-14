import { describe, expect, it } from 'vitest';
import { getBody } from '../sim/bodies/system';
import { testSim } from '../sim/testing/sim';
import { blueprintFromStack } from '../sim/vessel/blueprint';
import { staged } from '../sim/vessel/deltaV';
import { vesselAssembly } from '../sim/vessel/merged';
import { engineStatus } from '../sim/world/advanceVessel';
import { spawnInFlight } from '../sim/world/spawn';
import { emptyWorld, type VesselState } from '../sim/world/state';
import { radiatorLoad } from './radiatorLoad';

const sim = testSim();
const cradle = getBody(sim.bodies, 'cradle');

/** A Fusion Drive ship with two radiators, out or folded. */
function ship(out: boolean): VesselState {
  const stack = staged(
    blueprintFromStack('Drive', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } },
      { id: 'engine', partId: 'fusion-drive' },
    ]),
    sim.catalog,
  );
  const ids = ['radiator-0', 'radiator-1'];
  const blueprint = { ...stack, parts: [...stack.parts, ...ids.map((id, index) => ({ id, partId: 'radiator', attachedTo: { instanceId: 'tank', node: index === 0 ? ('left' as const) : ('right' as const), alongM: 1 } }))] };
  const radiusM = cradle.radiusM + 1_000_000;
  const vessel = spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: Math.sqrt(cradle.mu / radiusM) } }, Math.PI / 2, sim).world.vessels[0]!;
  return { ...vessel, panels: Object.fromEntries(ids.map((id) => [id, { out, atS: -1000 }])) };
}

describe('radiator glow load (drawing only)', () => {
  it('is 0 with no engine burning, and with the radiators folded', () => {
    const vessel = ship(true);
    const assembly = vesselAssembly(vessel, sim.catalog);
    expect(radiatorLoad(vessel, assembly, [], 0)).toBe(0);
    expect(radiatorLoad(ship(false), assembly, [], 0)).toBe(0);
  });

  it('grows with a fusion engine output and tops out at 1', () => {
    const vessel = ship(true);
    const assembly = vesselAssembly(vessel, sim.catalog);
    const engine = assembly.allParts.find((part) => part.instanceId === 'engine')!;
    const planned = { part: engine } as unknown as Parameters<typeof radiatorLoad>[2][number]['engine'];
    const at = (output: number): number => radiatorLoad(vessel, assembly, [{ engine: planned, output }], 0);
    expect(at(0.1)).toBeGreaterThan(0);
    expect(at(0.5)).toBeGreaterThan(at(0.1));
    expect(at(1)).toBeLessThanOrEqual(1);
    expect(at(1)).toBeGreaterThan(at(0.5) - 1e-12);
    expect(engineStatus(vessel, assembly).burningEngines).toHaveLength(0);
  });
});
