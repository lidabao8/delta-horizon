import { describe, expect, it } from 'vitest';
import { testSim } from '../../testing/sim';

/**
 * Milestone 18 audit: does each power and radio part have a job? Static figures from the catalog and the bodies (circular orbits at
 * each planet's semi-major axis, every relative angle equally likely), printed for docs/balance-audit.md.
 */
const sim = testSim();
const catalog = sim.catalog;
const orbitM = (id: string): number => catalog.bodies[id]!.orbit!.semiMajorAxisM;
const HOME_M = orbitM('cradle');
const PLANETS = ['ember', 'vesper', 'rust'];
const ANTENNAS = ['probe-core', 'whip-antenna', 'long-antenna', 'small-relay', 'dish-antenna', 'relay-dish'];

/** The share of the time a link of `rangeM` reaches a planet from Cradle, over every relative angle. */
function linkedShare(rangeM: number, planetM: number): number {
  const steps = 3600;
  let linked = 0;
  for (let i = 0; i < steps; i += 1) {
    const angle = (2 * Math.PI * i) / steps;
    if (Math.sqrt(HOME_M ** 2 + planetM ** 2 - 2 * HOME_M * planetM * Math.cos(angle)) <= rangeM) linked += 1;
  }
  return linked / steps;
}

describe('Milestone 18 audit: the jobs of power and radio parts', () => {
  it('prints how often each antenna reaches each planet from Cradle', () => {
    const lines = ['| Antenna | Range | Ember | Vesper | Rust |', '|---|---:|---:|---:|---:|'];
    for (const id of ANTENNAS) {
      const rangeM = catalog.parts[id]!.antenna!.rangeM;
      lines.push(`| ${catalog.parts[id]!.name} | ${(rangeM / 1e9).toFixed(2)} Gm | ${PLANETS.map((p) => `${Math.round(100 * linkedShare(rangeM, orbitM(p)))}%`).join(' | ')} |`);
    }
    console.log(lines.join('\n'));
    // The whip reaches no planet; the Relay Dish reaches all of them all the time.
    for (const p of PLANETS) expect(linkedShare(catalog.parts['whip-antenna']!.antenna!.rangeM, orbitM(p))).toBe(0);
    for (const p of PLANETS) expect(linkedShare(catalog.parts['relay-dish']!.antenna!.rangeM, orbitM(p))).toBe(1);
  });

  it('prints each power part per kilogram and per ₣1,000, and solar output at each world', () => {
    const lines = ['| Part | Per kg | Per ₣1,000 |', '|---|---:|---:|'];
    for (const id of ['battery-cell', 'battery-pack']) {
      const def = catalog.parts[id]!;
      lines.push(`| ${def.name} | ${(def.battery!.capacityJ / def.dryMassKg / 1000).toFixed(1)} kJ | ${((def.battery!.capacityJ / def.costFunds) * 1000 / 1e6).toFixed(2)} MJ |`);
    }
    for (const id of ['solar-cells', 'solar-array', 'fuel-cell']) {
      const def = catalog.parts[id]!;
      const watts = def.solar?.wattsAtHome ?? def.fuelCell!.watts;
      lines.push(`| ${def.name} | ${(watts / def.dryMassKg).toFixed(1)} W | ${((watts / def.costFunds) * 1000).toFixed(0)} W |`);
    }
    const reference = catalog.tuning.power!.solarReferenceDistanceM;
    const draw = catalog.parts['probe-core']!.command!;
    lines.push('', `| World | Solar Cells | Solar Array | Probe core draws |`, '|---|---:|---:|---:|');
    for (const world of ['ember', 'vesper', 'cradle', 'rust']) {
      const flux = (reference / orbitM(world)) ** 2;
      lines.push(`| ${world} | ${(45 * flux).toFixed(0)} W | ${(120 * flux).toFixed(0)} W | ${draw.drawW} W (+${draw.sasDrawW} SAS) |`);
    }
    console.log(lines.join('\n'));
    // The Battery Pack stores twice as much per kilogram and nearly four times as much per ₣ as the Cell: the Cell is only for overlay room.
    const cell = catalog.parts['battery-cell']!;
    const pack = catalog.parts['battery-pack']!;
    expect(pack.battery!.capacityJ / pack.dryMassKg).toBeGreaterThan((cell.battery!.capacityJ / cell.dryMassKg) * 1.9);
  });
});
