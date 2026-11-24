import { describe, expect, it } from 'vitest';
import { G0_MS2 } from '../../constants';
import { testSim } from '../../testing/sim';

/**
 * Milestone 18 audit: "every engine wins somewhere, none everywhere" (docs/roadmap.md part 6), by Δv budget. For each job (a
 * payload, a Δv and where the stage works), every engine in clusters of one to four is sized with the rocket equation from the
 * catalog's numbers (tank dry mass and price per kg of propellant, engine mass and price), and the lightest and the cheapest stage
 * that meets the job's thrust floor wins. Solid motors come in whole motors (their propellant is fixed), so extra Δv is wasted.
 */
const sim = testSim();
const catalog = sim.catalog;
const tank = catalog.parts['tank']!.tank!;
const tankFundsPerKg = catalog.career.tankCostPerM3 / tank.propellantDensityKgM3 + catalog.career.propellantCostPerKg;
const lumenG = sim.bodies.bodies['lumen']!.mu / sim.bodies.bodies['lumen']!.radiusM ** 2;

interface Where {
  readonly name: string;
  /** Isp used for the burn, from the engine's vacuum and sea-level figures. */
  readonly isp: (vac: number, sl: number) => number;
  /** Thrust available at the start, from the vacuum thrust. */
  readonly thrust: (vacN: number, vac: number, sl: number) => number;
  /** Least thrust over starting weight, and the gravity it is measured in. */
  readonly minTwr: number;
  readonly g: number;
}
const places: Where[] = [
  { name: 'lift-off from Cradle', isp: (vac, sl) => (vac + sl) / 2, thrust: (n, vac, sl) => (n * sl) / vac, minTwr: 1.3, g: G0_MS2 },
  { name: 'upper stage in space', isp: (vac) => vac, thrust: (n) => n, minTwr: 0.5, g: G0_MS2 },
  { name: 'landing on Lumen', isp: (vac) => vac, thrust: (n) => n, minTwr: 2, g: lumenG },
  // Milestone 12t: a slow transfer stage, where weak thrust is acceptable (ion, nuclear). Power parts for an ion engine are not counted.
  { name: 'transfer stage (low thrust)', isp: (vac) => vac, thrust: (n) => n, minTwr: 0.05, g: G0_MS2 },
];
const PAYLOADS_KG = [300, 1_000, 3_000, 10_000, 30_000];
const DELTA_VS = [500, 1_500, 3_000];
const ENGINES = ['engine-a', 'engine-g', 'engine-v', 'engine-l', 'solid-motor', 'engine-h', 'engine-n', 'engine-ion', 'engine-rj'];

interface Stage { readonly engine: string; readonly count: number; readonly massKg: number; readonly funds: number }

function sizeStage(engineId: string, count: number, payloadKg: number, deltaVMS: number, where: Where): Stage | null {
  const def = catalog.parts[engineId]!;
  const engine = def.engine!;
  const isp = where.isp(engine.ispVacS, engine.ispSlS);
  const ratio = Math.exp(deltaVMS / (isp * G0_MS2));
  if (engine.solid && def.tank) {
    const propKg = Math.PI * (def.diameterM / 2) ** 2 * def.heightM * def.tank.propellantDensityKgM3;
    const dryKg = def.dryMassKg + propKg * def.tank.dryMassFraction;
    const m0 = payloadKg + count * (dryKg + propKg);
    if (m0 / (payloadKg + count * dryKg) < ratio) return null;
    if ((count * where.thrust(engine.thrustVacN, engine.ispVacS, engine.ispSlS)) / (m0 * where.g) < where.minTwr) return null;
    const funds = count * (def.costFunds + propKg * tankFundsPerKg);
    return { engine: engineId, count, massKg: m0 - payloadKg, funds };
  }
  const fixedKg = payloadKg + count * def.dryMassKg;
  const denominator = 1 + tank.dryMassFraction - tank.dryMassFraction * ratio;
  if (denominator <= 0) return null;
  const propKg = ((ratio - 1) * fixedKg) / denominator;
  const m0 = fixedKg + (1 + tank.dryMassFraction) * propKg;
  if ((count * where.thrust(engine.thrustVacN, engine.ispVacS, engine.ispSlS)) / (m0 * where.g) < where.minTwr) return null;
  return { engine: engineId, count, massKg: m0 - payloadKg, funds: count * def.costFunds + propKg * tankFundsPerKg };
}

function best(payloadKg: number, deltaVMS: number, where: Where, engineId: string): Stage | null {
  let found: Stage | null = null;
  for (let count = 1; count <= 4; count += 1) {
    const stage = sizeStage(engineId, count, payloadKg, deltaVMS, where);
    if (stage && (!found || stage.massKg < found.massKg)) found = stage;
  }
  return found;
}

describe('Milestone 18 audit: which engine wins', () => {
  const wins: Record<string, { lightest: number; cheapest: number }> = Object.fromEntries(ENGINES.map((id) => [id, { lightest: 0, cheapest: 0 }]));
  const lines = ['| Job | Lightest | Cheapest |', '|---|---|---|'];
  let jobs = 0;
  for (const where of places) {
    for (const payloadKg of PAYLOADS_KG) {
      for (const deltaVMS of DELTA_VS) {
        const stages = ENGINES.map((id) => best(payloadKg, deltaVMS, where, id)).filter((stage): stage is Stage => stage !== null);
        if (stages.length === 0) continue;
        jobs += 1;
        const lightest = stages.reduce((a, b) => (b.massKg < a.massKg ? b : a));
        const cheapest = stages.reduce((a, b) => (b.funds < a.funds ? b : a));
        wins[lightest.engine]!.lightest += 1;
        wins[cheapest.engine]!.cheapest += 1;
        const label = (stage: Stage) => `${stage.count}× ${catalog.parts[stage.engine]!.name} (${(stage.massKg / 1000).toFixed(2)} t, ₣${(stage.funds / 1000).toFixed(1)}k)`;
        lines.push(`| ${where.name}, ${payloadKg / 1000} t, ${deltaVMS} m/s | ${label(lightest)} | ${label(cheapest)} |`);
      }
    }
  }

  it('prints the winners of each job', () => {
    console.log(lines.join('\n'));
    console.log(Object.entries(wins).map(([id, w]) => `${catalog.parts[id]!.name}: lightest in ${w.lightest}, cheapest in ${w.cheapest} of ${jobs}`).join('\n'));
    expect(jobs).toBeGreaterThan(20);
  });

  it('every engine but the Gimbal wins somewhere (Milestone 12t’s four included); none wins everything', () => {
    for (const id of ['engine-a', 'engine-v', 'engine-l', 'solid-motor', 'engine-h', 'engine-n', 'engine-ion', 'engine-rj']) expect(wins[id]!.lightest + wins[id]!.cheapest, id).toBeGreaterThan(0);
    for (const w of Object.values(wins)) expect(Math.max(w.lightest, w.cheapest)).toBeLessThan(jobs);
  });

  it('finding: the Gimbal Engine wins nothing on mass or cost (it is Engine A plus 150 kg and ₣1,500; its worth is steering only)', () => {
    expect(wins['engine-g']).toEqual({ lightest: 0, cheapest: 0 });
  });
});
