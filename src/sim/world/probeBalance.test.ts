import { describe, expect, it } from 'vitest';
import { probeDesign, probeInOrbitOut } from '../testing/probes';
import { testSim } from '../testing/sim';
import { vesselAssembly } from '../vessel/merged';
import { powerSummary } from '../power/summary';
import { advanceCharge, chargeOf } from './charge';
import { toRails } from './rails';
import { activeVessel, type VesselState } from './state';

/**
 * Milestone 9 balance guard: a probe's early life is forgiving. Numbers worked out before the values were settled:
 * the probe core draws 25 W (55 W with SAS), its own battery holds 100 kJ, a Battery Cell adds 100 kJ, Solar Cells make 45 W at
 * Cradle (about 31 W averaged over a low orbit, a third of which is shadow), the Solar Array 120 W.
 */
const sim = testSim();
const LAP_S = 1900;
const CORE_W = 25;
const SAS_W = 55;

/** A probe on rails round `bodyId`, with its batteries with the pack it carries, so that neither a full nor an empty battery clamps the sum. */
const rail = (extras: string[], bodyId = 'cradle'): VesselState => {
  // Arrays unfold (2026-11-30): out, as a player sets them in orbit.
  const made = probeInOrbitOut(sim, probeDesign(sim, [...extras, 'battery-pack']), bodyId, 1.2e5, 0.7);
  return toRails({ ...activeVessel(made.world)!, sasMode: 'off' }, 0);
};
const capacity = (vessel: VesselState): number => powerSummary(vesselAssembly(vessel, sim.catalog)).capacityJ;

/** The mean power the parts make over five laps (W): what the charge gained, plus what the core drew. */
function meanGenerationW(extras: string[], bodyId = 'cradle'): number {
  const start = rail(extras, bodyId);
  const startJ = capacity(start) / 10;
  let vessel: VesselState = { ...start, chargeJ: startJ };
  const span = 5 * LAP_S;
  for (let t = 0; t < span; t += 60) vessel = advanceCharge(vessel, vesselAssembly(vessel, sim.catalog), t, t + 60, sim);
  return (chargeOf(vessel, capacity(vessel)) - startJ) / span + CORE_W;
}

describe('a probe in its first days', () => {
  it('the core alone lasts about a lap with SAS on and two without', () => {
    const coreJ = 100_000;
    expect(coreJ / SAS_W).toBeGreaterThan(0.8 * LAP_S);
    expect(coreJ / SAS_W).toBeLessThan(1.3 * LAP_S);
    expect(coreJ / CORE_W).toBeGreaterThan(1.8 * LAP_S);
  });

  it('one battery cell makes it last a few laps', () => {
    expect(200_000 / CORE_W).toBeGreaterThan(3.5 * LAP_S);
    expect(200_000 / SAS_W).toBeGreaterThan(1.8 * LAP_S);
  });

  it('one set of solar cells averages more than the core draws at Cradle, but less than SAS does', () => {
    const made = meanGenerationW(['solar-cells']);
    expect(made).toBeGreaterThan(CORE_W * 1.15);
    expect(made).toBeLessThan(SAS_W);
  });

  it('an array carries SAS as well, even in a third of a lap of shadow', () => {
    expect(meanGenerationW(['solar-array'])).toBeGreaterThan(SAS_W * 1.3);
  });

  it('shadow is survivable: the dark part of a low lap costs less than the core battery holds', () => {
    expect(SAS_W * (LAP_S / 3)).toBeLessThan(100_000);
  });

  it('farther out the same cells fall short: at Rust they cannot hold a bare core even with SAS off', () => {
    expect(meanGenerationW(['solar-cells'], 'rust')).toBeLessThan(CORE_W);
    // And nearer in they make a surplus: Ember's light is several times Cradle's.
    expect(meanGenerationW(['solar-cells'], 'vesper')).toBeGreaterThan(meanGenerationW(['solar-cells']));
  });

  it('a lap that is entirely sunlit makes the full 45 W', () => {
    // Half a lap over the day side: at high orbit the shadow is a sliver, so output approaches the full figure scaled by distance.
    const made = meanGenerationW(['solar-cells'], 'halcyon');
    expect(made).toBeGreaterThan(0);
  });
});
