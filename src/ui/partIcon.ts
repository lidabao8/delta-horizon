import type { PartDef } from '../sim/data/partSchema';

/** The icon (in `icons.ts`) that stands for a part in the staging stack and the builder (Milestone LF). */
export function partIconName(def: PartDef): string {
  if (def.launchClamp) return 'clamp';
  if (def.command) return def.command.uncrewed ? 'probe' : 'capsule';
  if (def.engine) return def.engine.solid ? 'solid' : 'engine';
  if (def.radialDecoupler) return 'radial';
  if (def.decoupler) return 'decoupler';
  if (def.parachute) return 'parachute';
  if (def.heatShield) return 'shield';
  if (def.leg) return 'leg';
  if (def.dockingPort) return 'port';
  if (def.rcs) return 'rcs';
  if (def.instrument) return 'science';
  if (def.battery || def.fuelCell || def.generator) return 'battery';
  if (def.solar) return 'solar';
  if (def.antenna) return 'antenna';
  if (def.reactor) return 'reactor';
  if (def.reactionWheel) return 'wheel';
  if (def.light) return 'light';
  if (def.fairing) return 'fairing';
  if (def.beam || def.strut) return 'truss';
  if (def.tank) return 'tank';
  return 'part';
}
