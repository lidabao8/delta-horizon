import { describe, expect, it } from 'vitest';
import type { MilestoneId } from '../../data/careerSchema';
import { costWithPrerequisites, instrumentRows, milestoneScience, nodesOpenAfter, situationScience } from '../../testing/audit';
import { testSim } from '../../testing/sim';
import { subjectValues } from '../experiments';

/**
 * Milestone 18 audit: the pace of the tree, by budget (no flying). What science a career can earn by each gate against what the
 * nodes open at that gate cost. Numbers are printed for docs/balance-audit.md; the assertions pin what the audit found.
 */
const sim = testSim();
const catalog = sim.catalog;
const home = sim.bodies.homeId;
const tree = catalog.tech.reduce((sum, node) => sum + node.costScience, 0);
const rows = instrumentRows(catalog, home);
/** Instrument science at `bodies`. A flyby of home means escaping it (more Δv than the Lumen transfer), so it never counts at a gate. */
const instrumentScience = (bodies: readonly string[], parts?: readonly string[], homeFlyby = false): number =>
  rows
    .filter((row) => bodies.includes(row.bodyId) && (!parts || parts.includes(row.partId)) && (homeFlyby || !(row.bodyId === home && row.band === 'flyby')))
    .reduce((sum, row) => sum + row.worth, 0);
// Milestone KS: a situation's science is now its crew report's cap (no automatic situation science).
const situations = (ids: readonly string[]): number => ids.reduce((sum, id) => sum + subjectValues(`crewReport@${id}`, catalog).cap, 0);
const r1 = (n: number): number => Math.round(n * 10) / 10;

const HOME_MILESTONES: MilestoneId[] = ['reach10km', 'reachSpace', 'orbit', 'returnFromSpace'];
const CRADLE_BANDS = ['cradle:lowAir', 'cradle:highAir', 'cradle:lowSpace', 'cradle:highSpace'];

interface Gate {
  readonly name: string;
  readonly milestones: MilestoneId[];
  readonly situations: string[];
  readonly bodies: string[];
}
const gates: Gate[] = [
  { name: 'first orbit', milestones: HOME_MILESTONES, situations: CRADLE_BANDS, bodies: ['cradle'] },
  { name: 'Lumen flyby', milestones: [...HOME_MILESTONES, 'lumenFlyby'], situations: [...CRADLE_BANDS, 'lumen:lowSpace', 'lumen:highSpace'], bodies: ['cradle'] },
  { name: 'Lumen landing', milestones: [...HOME_MILESTONES, 'lumenFlyby', 'lumenOrbit', 'lumenLanding'], situations: [...CRADLE_BANDS, 'lumen:lowSpace', 'lumen:highSpace', 'lumen:landed'], bodies: ['cradle', 'lumen'] },
  { name: 'Lumen return', milestones: [...HOME_MILESTONES, 'lumenFlyby', 'lumenOrbit', 'lumenLanding', 'returnFromLumen'], situations: [...CRADLE_BANDS, 'lumen:lowSpace', 'lumen:highSpace', 'lumen:landed'], bodies: ['cradle', 'lumen'] },
];

describe('Milestone 18 audit: the tree’s pace', () => {
  it('prints science earnable at each gate against the nodes open then', () => {
    const lines = ['| Gate | Capsule science (situations + milestones) | Instruments there | Nodes open | Their cost | Share of the tree affordable |', '|---|---:|---:|---:|---:|---:|'];
    for (const gate of gates) {
      const capsule = situations(gate.situations) + milestoneScience(catalog, gate.milestones);
      const extra = instrumentScience(gate.bodies);
      const open = nodesOpenAfter(catalog, gate.milestones);
      const openCost = open.reduce((sum, id) => sum + catalog.tech.find((node) => node.id === id)!.costScience, 0);
      lines.push(`| ${gate.name} | ${r1(capsule)} | ${r1(extra)} | ${open.length} of ${catalog.tech.length} | ${openCost} | ${Math.round((100 * (capsule + extra)) / tree)}% |`);
    }
    const everything = Object.keys(catalog.career.science.bodies).reduce((sum, id) => sum + situationScience(catalog, id, home), 0);
    const allMilestones = Object.values(catalog.career.milestones).reduce((sum, reward) => sum + reward.science, 0);
    lines.push(`| whole game | ${r1(everything + allMilestones)} | ${r1(instrumentScience(Object.keys(catalog.career.science.bodies), undefined, true))} | ${catalog.tech.length} | ${tree} | — |`);
    console.log(lines.join('\n'));
    expect(lines.length).toBe(gates.length + 3);
  });

  it('the tree outgrows Cradle and Lumen: by the Lumen return about half of it is affordable, and the inner system pays for the rest (F1, after Milestone 12t)', () => {
    const lumenReturn = gates.at(-1)!;
    const capsule = situations(lumenReturn.situations) + milestoneScience(catalog, lumenReturn.milestones);
    const withInstruments = capsule + instrumentScience(lumenReturn.bodies);
    const wholeGame = Object.keys(catalog.career.science.bodies).reduce((sum, id) => sum + situationScience(catalog, id, home), 0) + milestoneScience(catalog, Object.keys(catalog.career.milestones) as MilestoneId[]);
    console.log(`tree ${tree}; by the Lumen return: capsule ${r1(capsule)}, with instruments ${r1(withInstruments)}; capsule science in the whole game ${r1(wholeGame)}`);
    // Before Milestone 12t the tree (925) was bought out by the first Lumen landing (finding F1). Now Cradle and Lumen buy under half.
    expect(withInstruments).toBeLessThan(tree * 0.5);
    expect(wholeGame).toBeGreaterThan(tree);
  });

  it('the 9 t gate: what Cradle can give before Lumen, against the vacuum engine and what it needs', () => {
    const vacuumGate = costWithPrerequisites(catalog, 'vacuumEngine');
    const base = situations(CRADLE_BANDS) + milestoneScience(catalog, HOME_MILESTONES);
    const basicInstruments = instrumentScience(['cradle'], ['thermometer', 'barometer']) - costWithPrerequisites(catalog, 'instruments');
    const magnetometer = instrumentScience(['cradle'], ['magnetometer']) - catalog.tech.find((node) => node.id === 'fields')!.costScience;
    const satellite = milestoneScience(catalog, ['firstSatellite']) - catalog.tech.find((node) => node.id === 'probes')!.costScience;
    const best = base + Math.max(0, basicInstruments) + Math.max(0, magnetometer) + Math.max(0, satellite);
    console.log(
      `9 t gate: vacuum engine with prerequisites ${vacuumGate}; Cradle gives ${r1(base)} (situations and home milestones), ` +
        `basic instruments net ${r1(basicInstruments)}, magnetometer net ${r1(magnetometer)}, first satellite net ${r1(satellite)}; best ${r1(best)}`,
    );
    // Finding F2: the gate holds under Standard rules, but by a quarter of a science. progression.test.ts counts only situations and home
    // milestones (105); the basic instruments over Cradle's four regions add 4.75 net (a flyby of Cradle is not reachable before the gate).
    expect(best).toBeLessThan(vacuumGate);
    expect(vacuumGate - best).toBeLessThan(1);
    // Under Relaxed rules (science ×1.5) the same Cradle science pays for it early.
    expect(base * catalog.career.rulePresets.relaxed.scienceRewardMult).toBeGreaterThan(vacuumGate);
  });

  it('instruments alone cannot buy the tree, at any world (the exploit list)', () => {
    const all = instrumentScience(Object.keys(catalog.career.science.bodies), undefined, true);
    console.log(`instruments everywhere: ${r1(all)} against the tree's ${tree}`);
    expect(instrumentScience(['cradle', 'lumen'])).toBeLessThan(tree);
  });
});
