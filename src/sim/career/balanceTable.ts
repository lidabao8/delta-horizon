import type { Catalog } from '../data/catalog';
import type { PartDef } from '../data/partSchema';

/**
 * Milestone 18: the whole game's numbers as one Markdown page
 * (`docs/balance-table.md`), built from the catalog so it can be regenerated
 * after any data change. Pure: no file access here.
 */

const kilo = (n: number): string => (n >= 1000 ? `${(n / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k` : String(n));
const funds = (n: number): string => `₣${n.toLocaleString('en-US')}`;
const si = (value: number, unit: string): string => {
  const steps: [number, string][] = [[1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k']];
  for (const [size, prefix] of steps) if (value >= size) return `${+(value / size).toFixed(2)} ${prefix}${unit}`;
  return `${value} ${unit}`;
};

/** What a part does, in a few words. */
function role(def: PartDef): string {
  const bits: string[] = [];
  if (def.engine) {
    bits.push(`${kilo(def.engine.thrustVacN / 1000)} kN, Isp ${def.engine.ispVacS}/${def.engine.ispSlS} s`);
    if (def.engine.gimbalDeg) bits.push(`gimbal ${def.engine.gimbalDeg}°`);
    if (def.engine.solid && def.tank) {
      const volumeM3 = Math.PI * (def.diameterM / 2) ** 2 * def.heightM;
      bits.push(`solid, ${Math.round(volumeM3 * def.tank.propellantDensityKgM3)} kg propellant`);
    }
  } else if (def.tank) bits.push(`dry ${def.tank.dryMassFraction * 100}% of propellant; ${def.tank.minDiameterM}–${def.tank.maxDiameterM} m wide`);
  if (def.command) bits.push(def.command.uncrewed ? `probe, ${def.command.drawW ?? 0} W (+${def.command.sasDrawW ?? 0} W SAS)` : 'crewed command');
  if (def.battery) bits.push(`battery ${si(def.battery.capacityJ, 'J')}`);
  if (def.solar) bits.push(`solar ${def.solar.wattsAtHome} W${def.solar.deploys ? ', deploys' : ''}`);
  if (def.fuelCell) bits.push(`fuel cell ${def.fuelCell.watts} W`);
  if (def.antenna) bits.push(`radio ${si(def.antenna.rangeM, 'm')}${def.antenna.relay ? ', relay' : ''}`);
  if (def.parachute) bits.push(`${def.parachute.drogue ? 'drogue' : 'chute'} ${def.parachute.deployedDragAreaM2} m²`);
  if (def.heatShield) bits.push(`ablator ${def.heatShield.ablatorFraction * 100}% of mass`);
  if (def.rcs) bits.push(`RCS ${def.rcs.thrustN} N, Isp ${def.rcs.ispVacS} s`);
  if (def.leg) bits.push('landing leg');
  if (def.dockingPort) bits.push('docking port');
  if (def.decoupler) bits.push('stack decoupler');
  if (def.radialDecoupler) bits.push(def.radialDecoupler.fixed ? 'radial mount (never separates)' : 'radial decoupler');
  if (def.strut) bits.push('strut');
  if (def.beam) bits.push(`${def.beam.strengthN ? `structural ${def.beam.look}, braces ${def.beam.strengthN / 1000} kN` : `cosmetic ${def.beam.look}`}; up to ${def.beam.maxLengthM} m long, ${def.beam.minWidthM}–${def.beam.maxWidthM} m wide`);
  if (def.fairing) bits.push('fairing');
  if (def.launchClamp) bits.push('launch clamp: holds the rocket until staged');
  if (def.light) bits.push(`light, ${def.light.rangeM} m`);
  if (def.generator) bits.push(`generator ${def.generator.watts} W`);
  if (def.reactor) bits.push(`reactor ${def.reactor.watts} W, needs radiators for ${def.reactor.wasteW / 1e6} MW`);
  if (def.radiator) bits.push(`radiator ${def.radiator.rejectW / 1e6} MW`);
  if (def.reactionWheel) bits.push(`reaction wheel ${def.reactionWheel.torqueNm} N·m`);
  if (def.engine?.drawW) bits.push(`draws ${def.engine.drawW} W`);
  if (def.heatShield?.inflatedDiameterM) bits.push(`inflates to ${def.heatShield.inflatedDiameterM} m`);
  if (def.shape === 'taper') bits.push('adapter');
  if (def.instrument) bits.push(`${def.instrument.name}: base ${def.instrument.base}, cap ${def.instrument.cap}, sent ${Math.round(def.instrument.transmit * 100)}% (${def.instrument.bands.join(', ')}; biomes ${def.instrument.biomeBands.join(', ') || 'none'})`);
  return bits.join('; ');
}

export function balanceTableMarkdown(catalog: Catalog): string {
  const unlockedBy = new Map<string, string>();
  for (const node of catalog.tech) for (const id of node.unlocks.parts ?? []) unlockedBy.set(id, node.name);
  const nodeName = new Map(catalog.tech.map((node) => [node.id, node.name]));
  const lines: string[] = [];
  const treeScience = catalog.tech.reduce((sum, node) => sum + node.costScience, 0);
  const milestones = Object.entries(catalog.career.milestones);

  lines.push('# Balance table');
  lines.push('');
  lines.push('> Generated from `data/*.json` by `src/sim/career/balanceTable.ts`. Do not edit by hand: run');
  lines.push('> `UPDATE_BALANCE_TABLE=1 npx vitest run src/sim/career/balanceTable.test.ts` after a data change. The test fails while this file is stale.');
  lines.push('');
  lines.push(`**${catalog.partList.length} parts, ${catalog.tech.length} tech nodes (${treeScience} science in all), ${milestones.length} milestones.**`);
  lines.push('');

  lines.push('## Parts');
  lines.push('');
  lines.push('| Part | Mass (kg) | Cost | Size (m) | What it does | Unlocked by |');
  lines.push('|---|---:|---:|---|---|---|');
  for (const def of catalog.partList) {
    const mass = def.tank && !def.engine ? '—' : String(def.dryMassKg);
    const cost = def.tank && !def.engine ? `${funds(catalog.career.tankCostPerM3)}/m³` : funds(def.costFunds);
    lines.push(`| ${def.name} | ${mass} | ${cost} | ${def.diameterM} × ${def.heightM} | ${role(def)} | ${unlockedBy.get(def.id) ?? '—'} |`);
  }
  lines.push('');
  lines.push(`Propellant costs ${funds(catalog.career.propellantCostPerKg)} per kg. Recovery refunds ${catalog.career.recoveryPartFraction * 100}% of parts and ${catalog.career.recoveryPropellantFraction * 100}% of propellant left (of the share the career paid itself).`);
  lines.push('');

  lines.push('## Tech nodes');
  lines.push('');
  lines.push('| Node | Science | Needs | Milestones | Unlocks |');
  lines.push('|---|---:|---|---|---|');
  for (const node of catalog.tech) {
    const u = node.unlocks;
    const what = [
      ...(u.parts ?? []).map((id) => catalog.parts[id]?.name ?? id),
      ...(u.tankMaxDiameterM ? [`tanks ≤ ${u.tankMaxDiameterM} m wide`] : []),
      ...(u.tankMaxLengthM ? [`tanks ≤ ${u.tankMaxLengthM} m long`] : []),
      ...(u.minThrustLimit !== undefined ? [`thrust limit down to ${u.minThrustLimit * 100}%`] : []),
      ...(u.sasModes ?? []).map((mode) => `SAS ${mode}`),
      ...(u.maneuverNodes ? ['maneuver nodes'] : []),
    ];
    const needs = node.requires.map((id) => nodeName.get(id) ?? id).join(', ') || '—';
    lines.push(`| ${node.name} | ${node.costScience} | ${needs} | ${[...(node.requiresMilestones ?? []), ...(node.requiresAnyMilestone ? [`one of ${node.requiresAnyMilestone.join(' / ')}`] : [])].join(', ') || '—'} | ${what.join(', ')} |`);
  }
  lines.push('');

  lines.push('## Milestones');
  lines.push('');
  lines.push('| Milestone | Funds | Science |');
  lines.push('|---|---:|---:|');
  for (const [id, reward] of milestones) lines.push(`| ${id} | ${funds(reward.funds)} | ${reward.science} |`);
  const totals = milestones.reduce((sum, [, reward]) => ({ funds: sum.funds + reward.funds, science: sum.science + reward.science }), { funds: 0, science: 0 });
  lines.push(`| **all** | **${funds(totals.funds)}** | **${totals.science}** |`);
  lines.push('');

  lines.push('## Launchpad, funds floor, sponsorship');
  lines.push('');
  lines.push('| Level | Mass limit | Upgrade cost |');
  lines.push('|---:|---:|---:|');
  catalog.career.launchpad.forEach((pad, level) => lines.push(`| ${level} | ${pad.massLimitKg / 1000} t | ${funds(pad.costFunds)} |`));
  lines.push('');
  const floor = catalog.career.fundsFloor;
  lines.push(`Starting funds ${funds(catalog.career.startFunds)}. Funds floor ${funds(floor.base)}, then ${Object.entries(floor.afterMilestones).map(([id, value]) => `${funds(value)} after ${id}`).join(', ')}.`);
  lines.push('');
  lines.push(`Sponsorship on recovery (× the body's science multiplier, best place reached): ${Object.entries(catalog.career.sponsorship).map(([band, value]) => `${band} ${funds(value)}`).join(', ')}.`);
  lines.push('');

  lines.push('## Science values');
  lines.push('');
  const science = catalog.career.science;
  lines.push('KSP-style (Milestone KS): a subject is experiment × body × situation (× biome where the experiment cares). Its cap is the experiment\'s cap times the multiplier below; each result handed in pays (cap − collected) × base / cap, times the transmit share when sent.');
  lines.push('');
  lines.push('| Body | Landed | Flying low | Flying high | Space low | Space high | Biomes | Sponsorship × |');
  lines.push('|---|---:|---:|---:|---:|---:|---|---:|');
  for (const [id, body] of Object.entries(science.bodies)) {
    const m = body.situations;
    const cell = (value: number | undefined): string => (value === undefined ? '—' : String(value));
    lines.push(`| ${id} | ${cell(m.landed)} | ${cell(m.lowAir)} | ${cell(m.highAir)} | ${cell(m.lowSpace)} | ${cell(m.highSpace)} | ${(body.regions ?? []).map((region) => region.name).join(', ') || '—'} | ${body.sponsorshipMultiplier} |`);
  }
  lines.push('');
  return lines.join('\n');
}
