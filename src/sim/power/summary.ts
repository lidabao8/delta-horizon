import { massParts, type Assembly, type StackPart } from '../vessel/assemble';

/**
 * What a vessel's parts do about electricity (Milestone 9), added up once per assembly. Every number is zero for a vessel with no
 * batteries, panels, cells or probe core, which is how the power model stays out of the way of every vessel that has none.
 */
export interface PowerSummary {
  /** The most charge the batteries hold (J). */
  readonly capacityJ: number;
  /** Solar output at the home world's distance in full sun (W): panels that are always out, and arrays that open in vacuum. */
  readonly solarFixedW: number;
  readonly solarArrayW: number;
  /** Fuel cells: the most they put out (W) and what they burn at that output (kg/s). */
  readonly fuelW: number;
  readonly fuelKgPerS: number;
  /** A probe core's draw all the time (W) and its extra draw while SAS or steering is on (W). */
  readonly baseDrawW: number;
  readonly sasDrawW: number;
  /** The vessel has command parts and every one is a probe core: with no charge, it cannot steer. */
  readonly probeOnly: boolean;
  /** The best radio it carries: its range (m) and whether it passes a link on. Zero range: no radio. */
  readonly antennaRangeM: number;
  readonly relay: boolean;
}

const cache = new WeakMap<Assembly, PowerSummary>();

export function powerSummary(assembly: Assembly): PowerSummary {
  const known = cache.get(assembly);
  if (known) return known;
  let capacityJ = 0;
  let solarFixedW = 0;
  let solarArrayW = 0;
  let fuelW = 0;
  let fuelKgPerS = 0;
  let baseDrawW = 0;
  let sasDrawW = 0;
  let commands = 0;
  let probes = 0;
  let antennaRangeM = 0;
  let relay = false;
  for (const part of massParts(assembly)) {
    const def = part.def;
    if (def.battery) capacityJ += def.battery.capacityJ;
    if (def.solar) {
      if (def.solar.deploys) solarArrayW += def.solar.wattsAtHome;
      else solarFixedW += def.solar.wattsAtHome;
    }
    if (def.fuelCell) {
      fuelW += def.fuelCell.watts;
      fuelKgPerS += def.fuelCell.propellantKgPerS;
    }
    if (def.command) {
      commands += 1;
      if (def.command.uncrewed) {
        probes += 1;
        baseDrawW += def.command.drawW ?? 0;
        sasDrawW += def.command.sasDrawW ?? 0;
      }
    }
    if (def.antenna) {
      if (def.antenna.rangeM > antennaRangeM) antennaRangeM = def.antenna.rangeM;
      if (def.antenna.relay) relay = true;
    }
  }
  const summary: PowerSummary = { capacityJ, solarFixedW, solarArrayW, fuelW, fuelKgPerS, baseDrawW, sasDrawW, probeOnly: commands > 0 && probes === commands, antennaRangeM, relay };
  cache.set(assembly, summary);
  return summary;
}

/** The tanks a fuel cell can burn from, in the vessel's part order. */
export const tankParts = (assembly: Assembly): readonly StackPart[] => assembly.allParts.filter((part) => part.propellantCapacityKg > 0);
