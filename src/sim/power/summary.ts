import { fuelOf, massParts, type Assembly, type StackPart } from '../vessel/assemble';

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
  /** Output that needs no sun (W) (Milestone 12t): RTGs, and reactors at the share of their waste heat the radiators can reject. */
  readonly generatorW: number;
  /** What the radiators can reject (W), for reactors and nuclear engines (Milestone 12t). */
  readonly radiatorRejectW: number;
  /** The waste heat of its fission reactors at full output (W): Milestone A's machines get the radiators that are left. */
  readonly reactorWasteW: number;
  /** The vessel carries an engine that runs on charge (Milestone 12t). */
  readonly electric: boolean;
}

const cache = new WeakMap<Assembly, PowerSummary>();

/**
 * What a vessel's parts do about power. `extended`, when given, is the set of solar arrays and radiators that are out (a vessel's
 * own state): a folded one makes and rejects nothing. Left out, every array and radiator counts (the builder's view, and anything
 * that does not depend on them).
 */
export function powerSummary(assembly: Assembly, extended?: ReadonlySet<string>): PowerSummary {
  const known = extended ? undefined : cache.get(assembly);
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
  let rtgW = 0;
  let reactorW = 0;
  let reactorWasteW = 0;
  let radiatorRejectW = 0;
  let electric = false;
  for (const part of massParts(assembly)) {
    const def = part.def;
    if (def.battery) capacityJ += def.battery.capacityJ;
    if (def.solar) {
      if (def.solar.deploys) {
        if (!extended || extended.has(part.instanceId)) solarArrayW += def.solar.wattsAtHome;
      }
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
    // A deployable dish reaches only while it is extended (like a solar array); with no vessel state given every dish counts.
    if (def.antenna && (!def.antenna.deploys || !extended || extended.has(part.instanceId))) {
      if (def.antenna.rangeM > antennaRangeM) antennaRangeM = def.antenna.rangeM;
      if (def.antenna.relay) relay = true;
    }
    if (def.generator) rtgW += def.generator.watts;
    if (def.reactor) {
      reactorW += def.reactor.watts;
      reactorWasteW += def.reactor.wasteW;
    }
    if (def.radiator && (!extended || extended.has(part.instanceId))) radiatorRejectW += def.radiator.rejectW;
    // A reaction wheel draws while SAS or steering is on, like a probe core's wheels.
    if (def.reactionWheel) sasDrawW += def.reactionWheel.drawW;
    if (def.engine?.drawW) electric = true;
  }
  const generatorW = rtgW + (reactorWasteW > 0 ? reactorW * Math.min(1, radiatorRejectW / reactorWasteW) : 0);
  const summary: PowerSummary = { capacityJ, solarFixedW, solarArrayW, fuelW, fuelKgPerS, baseDrawW, sasDrawW, probeOnly: commands > 0 && probes === commands, antennaRangeM, relay, generatorW, radiatorRejectW, reactorWasteW, electric };
  if (!extended) cache.set(assembly, summary);
  return summary;
}

/** The ids of the solar arrays and radiators a vessel has out (from its `panels` state). */
export const extendedSet = (panels: Readonly<Record<string, { readonly out: boolean }>> | undefined): ReadonlySet<string> =>
  new Set(Object.entries(panels ?? {}).filter(([, state]) => state.out).map(([id]) => id));

/** The tanks a fuel cell can burn from, in the vessel's part order. */
/** The liquid propellant tanks a fuel cell draws on (never a solid motor's fuel or a fusion tank). */
export const tankParts = (assembly: Assembly): readonly StackPart[] => assembly.allParts.filter((part) => part.propellantCapacityKg > 0 && fuelOf(part) === 'propellant');
