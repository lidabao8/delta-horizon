import { airAt } from '../sim/bodies/atmosphere';
import { getBody } from '../sim/bodies/system';
import { allowed } from '../sim/career/tech';
import { ispAt } from '../sim/vessel/engine';
import { vesselAssembly } from '../sim/vessel/merged';
import { FUEL_NAMES, fuelOf, isTrap, massParts } from '../sim/vessel/assemble';
import { portFacing } from '../sim/vessel/ports';
import { engineLit, engineStatus, engineSwitchedOff, thrusting } from '../sim/world/advanceVessel';
import type { Command } from '../sim/world/commands';
import type { SimContext } from '../sim/world/context';
import { vesselKinematics } from '../sim/world/kinematics';
import type { VesselState, WorldState } from '../sim/world/state';
import { el } from './dom';
import { GameWindow } from './window';
import { ValueBar, actionRow, statRow } from './controls';
import { formatDistance, formatMass, formatPower } from './format';
import { DAY_S, blastRadiusM, formatAntimatter } from '../sim/math/antimatter';
import { isMachine, machineOn, machineRates } from '../sim/world/antimatterUpkeep';
import { powerReadout } from '../sim/world/charge';

/**
 * The part menu in flight (Milestone 7b step B6b): a right click on a part
 * of the flown vessel shows what it is doing and what can be done with it.
 * A tank: its propellant, and pumping from or into it. An engine: whether it
 * burns, its specific impulse here, its thrust limit (adjustable), its gimbal
 * (none yet), and a switch to turn it off. A docking port: what it is docked
 * to, and undocking. A capsule: controlling the vessel from it.
 */

export interface PartMenuAction {
  readonly label: string;
  readonly title: string;
  /** The command it sends, if any. */
  readonly command?: Command;
  /** Centers the flight view on this part (`partId`), or back on the vessel (null): a camera choice, no command. */
  readonly view?: { readonly partId: string | null };
  /** Opens the pump with this tank chosen as the source or the destination. */
  readonly pump?: { readonly from?: string; readonly to?: string };
  /** Asks for a new name for the vessel (Milestone UX). */
  readonly rename?: true;
  /** Opens the burn program window (2026-12-05). */
  readonly program?: true;
  /** Why it cannot be used now, or absent when it can. */
  readonly refused?: string;
}

export interface PartMenuModel {
  readonly title: string;
  readonly lines: readonly { readonly label: string; readonly value: string; readonly fraction?: number }[];
  readonly actions: readonly PartMenuAction[];
}

const percent = (fraction: number) => `${Math.round(fraction * 100)}%`;

/** Milestone A (A10): how long something lasts or takes, in the largest unit that reads well: "40 s", "12 min", "5.2 h", "3.1 days". */
export function formatSpan(seconds: number): string {
  if (seconds < 120) return `${Math.round(seconds)} s`;
  if (seconds < 7200) return `${Math.round(seconds / 60)} min`;
  if (seconds < 2 * DAY_S) return `${(seconds / 3600).toFixed(1)} h`;
  const days = seconds / DAY_S;
  return `${days >= 100 ? Math.round(days).toLocaleString('en-US') : days.toFixed(1)} days`;
}

/** What the menu shows for a part of the flown vessel (by its merged id), or null when there is no such part. */
export function partMenuModel(world: WorldState, vessel: VesselState, partId: string, sim: SimContext): PartMenuModel | null {
  const assembly = vesselAssembly(vessel, sim.catalog);
  const part = assembly.allParts.find((candidate) => candidate.instanceId === partId);
  if (!part) return null;
  const def = part.def;
  const lines: { label: string; value: string; fraction?: number }[] = [];
  const actions: PartMenuAction[] = [];

  const trap = def.tank?.trap;
  if (trap && part.propellantCapacityKg > 0) {
    // Milestone A (A10): a Penning trap shows its antimatter in its own units, what holding it costs, and how long that lasts.
    const heldKg = vessel.propellant[partId] ?? 0;
    lines.push({ label: 'Antimatter', value: `${formatAntimatter(heldKg)} / ${formatAntimatter(part.propellantCapacityKg)}`, fraction: heldKg / part.propellantCapacityKg });
    lines.push({ label: 'Holding draws', value: heldKg > 0 ? formatPower(trap.powerW) : 'Nothing while empty' });
    lines.push({ label: 'Load limit', value: `${trap.maxLoadG} g` });
    const tuning = sim.catalog.tuning.antimatter;
    if (heldKg > 0 && tuning) lines.push({ label: 'Blast if it fails', value: formatDistance(blastRadiusM(heldKg, tuning)) });
    if (heldKg > 0) {
      const power = powerReadout(vessel, world.timeS, sim);
      lines.push({ label: 'Power lasts', value: power?.emptyInS != null ? formatSpan(power.emptyInS) : 'Not running down' });
    }
    actions.push({ label: 'Pump from here', title: 'Open the pump with this trap as the source', pump: { from: partId } });
    actions.push({ label: 'Pump into here', title: 'Open the pump with this trap as the destination', pump: { to: partId } });
  } else if (part.propellantCapacityKg > 0) {
    lines.push({
      label: FUEL_NAMES[fuelOf(part)],
      value: `${formatMass(vessel.propellant[partId] ?? 0)} / ${formatMass(part.propellantCapacityKg)}`,
      fraction: (vessel.propellant[partId] ?? 0) / part.propellantCapacityKg,
    });
    // A solid motor's fuel cannot be pumped (`pumpBlocker`), so it offers no pump.
    if (fuelOf(part) !== 'solid') {
      actions.push({ label: 'Pump from here', title: 'Open the pump with this tank as the source', pump: { from: partId } });
      actions.push({ label: 'Pump into here', title: 'Open the pump with this tank as the destination', pump: { to: partId } });
    }
  }

  // Milestone F: a fusion engine, or an empty fusion tank, switches between deuterium and helium-3.
  // Milestone A: a power plant switches too; an engine with only one fuel (the beam-core drive) does not.
  const oneFuel = def.engine?.fusion !== undefined && def.engine.fusion.helium3 === undefined;
  if (part.fuel !== undefined && !oneFuel && (def.engine || def.powerPlant || (vessel.propellant[partId] ?? 0) <= 0)) {
    const other = part.fuel === 'deuterium' ? 'helium3' : 'deuterium';
    actions.push({ label: `Switch to ${FUEL_NAMES[other]}`, title: def.engine || def.powerPlant ? 'Burn the other fusion fuel' : 'Hold the other fusion fuel (the tank is empty)', command: { type: 'toggleFusionFuel', partId } });
  }

  // Milestone A: accelerator rings, power plants and antimatter reactors switch on and off.
  if (isMachine(part)) {
    const on = machineOn(vessel, partId);
    lines.push({ label: 'Status', value: on ? 'Switched on' : 'Switched off' });
    const rates = on ? machineRates(vessel, assembly, sim) : null;
    if (def.accelerator) {
      lines.push({ label: 'Makes', value: `${formatAntimatter(def.accelerator.kgPerDay)} a day` });
      lines.push({ label: 'Needs', value: `${formatPower(def.accelerator.drawW)} from reactors or power plants` });
      // Milestone A (A10): what the vessel's rings make now, and when its traps are full at that rate.
      if (rates) {
        const traps = assembly.allParts.filter(isTrap);
        const roomKg = traps.reduce((sum, candidate) => sum + Math.max(0, candidate.propellantCapacityKg - (vessel.propellant[candidate.instanceId] ?? 0)), 0);
        lines.push({ label: 'All rings now', value: rates.madeKgS > 0 ? `${formatAntimatter(rates.madeKgS * DAY_S)} a day` : traps.length === 0 ? 'Nothing: no trap to fill' : roomKg <= 0 ? 'Nothing: traps full' : 'Nothing: not enough power' });
        if (rates.madeKgS > 0) lines.push({ label: 'Traps full in', value: formatSpan(roomKg / rates.madeKgS) });
      }
    }
    if (def.powerPlant) {
      lines.push({ label: 'Output', value: `${formatPower(def.powerPlant.watts)} with radiators for ${formatPower(def.powerPlant.wasteW)}` });
      if (part.fuel) lines.push({ label: 'Burns', value: FUEL_NAMES[part.fuel] });
      // Milestone A (A10): the plant's fuel left on the vessel, and how long it lasts at what the plants burn now.
      const fuel = part.fuel ?? 'deuterium';
      const leftKg = assembly.allParts.filter((tank) => tank.def.tank && tank.fuel === fuel).reduce((sum, tank) => sum + (vessel.propellant[tank.instanceId] ?? 0), 0);
      const burnKgS = rates ? (fuel === 'helium3' ? rates.helium3KgS : rates.deuteriumKgS) : 0;
      lines.push({ label: 'Fuel left', value: burnKgS > 0 ? `${formatMass(leftKg)}, lasts ${formatSpan(leftKg / burnKgS)}` : formatMass(leftKg) });
    }
    if (def.antimatterReactor) lines.push({ label: 'Output', value: `${formatPower(def.antimatterReactor.watts)} with radiators for ${formatPower(def.antimatterReactor.wasteW)}` });
    actions.push({
      label: on ? 'Switch off' : 'Switch on',
      title: def.antimatterReactor && !on ? 'Start it on 1 MJ from the batteries' : on ? 'Stop this machine' : 'Start this machine',
      command: { type: 'toggleMachine', partId },
    });
  }

  if (def.engine) {
    const body = getBody(sim.bodies, vessel.bodyId);
    const { r } = vesselKinematics(vessel, world.timeS, sim);
    const pressurePa = vessel.motion.kind === 'landed' ? airAt(body, 0).pressurePa : airAt(body, Math.hypot(r.x, r.y) - body.radiusM).pressurePa;
    const off = engineSwitchedOff(vessel, part);
    const burning = engineStatus(vessel, assembly).burningEngines.some(({ engine }) => engine.part.instanceId === partId);
    const status = off ? 'Switched off' : burning ? 'Burning' : engineLit(vessel, part) ? 'Lit, throttle closed' : 'Not lit yet';
    lines.push({ label: 'Status', value: status });
    lines.push({ label: 'Isp here', value: `${Math.round(ispAt(def.engine, pressurePa))} s` });
    lines.push({ label: 'Thrust limit', value: percent(part.thrustLimit), fraction: part.thrustLimit });
    lines.push({ label: 'Gimbal', value: def.engine.gimbalDeg ? `${def.engine.gimbalDeg}° either way` : 'Fixed' });
    const floor = Math.max(0.01, allowed(world.career, sim.catalog).minThrustLimit);
    if (engineLit(vessel, part) && !def.engine.solid) actions.push({ label: 'Burn program…', title: 'Let the ship fly a burn to a target: a node, an apoapsis, a periapsis, a circle or a Δv', program: true });
    if (engineLit(vessel, part) || off) {
      actions.push({
        label: off ? 'Activate engine' : 'Shut down engine',
        title: off ? 'Let this engine burn again' : 'Stop this engine burning (to push one way with some engines only)',
        command: { type: 'setEngineEnabled', partId, enabled: off },
      });
    }
    actions.push({
      label: '−10%',
      title: 'Lower the thrust limit',
      command: { type: 'setThrustLimit', partId, limit: part.thrustLimit - 0.1 },
      ...(part.thrustLimit <= floor + 1e-9 ? { refused: `The lowest limit is ${percent(floor)}` } : {}),
    });
    actions.push({
      label: '+10%',
      title: 'Raise the thrust limit',
      command: { type: 'setThrustLimit', partId, limit: part.thrustLimit + 0.1 },
      ...(part.thrustLimit >= 1 - 1e-9 ? { refused: 'Already at full thrust' } : {}),
    });
  }

  if (def.dockingPort) {
    const dock = (assembly.docks ?? []).find((candidate) => candidate.hostPortId === partId || candidate.portId === partId);
    const facing = portFacing({ ...assembly, docks: [] }, part);
    const otherId = dock ? (dock.hostPortId === partId ? dock.portId : dock.hostPortId) : null;
    lines.push({ label: 'Faces', value: facing === 'up' ? 'toward the nose' : facing === 'down' ? 'toward the tail' : facing ? `to the ${facing}` : 'nowhere (closed)' });
    lines.push({ label: 'Docked', value: otherId ? `to ${ownerName(vessel, otherId)}` : 'no' });
    if (dock) {
      actions.push({
        label: 'Undock',
        title: 'Part the two vessels here, pushing them gently apart',
        command: { type: 'undock', portId: partId },
        ...(thrusting(vessel, sim) ? { refused: 'Not while an engine burns or RCS fires' } : {}),
      });
    }
  }

  // Firing one part now, out of the staging order (2026-12-05): what pressing its stage would do, for this part alone.
  const own = vessel.blueprint.parts.find((candidate) => candidate.id === partId);
  if (own?.stage !== undefined && own.stage >= vessel.nextStage) {
    const fire = (label: string, title: string, refused?: string): void => {
      actions.push({ label, title, command: { type: 'firePart', partId }, ...(refused ? { refused } : {}) });
    };
    if (def.decoupler || (def.radialDecoupler && !def.radialDecoupler.fixed)) fire('Decouple', 'Separate here now, whatever its stage');
    else if (def.engine) fire('Activate engine', 'Light this engine now, whatever its stage');
    else if (def.parachute) fire(vessel.parachute.status === 'stowed' ? 'Deploy parachute' : 'Parachute armed', 'Arm it now: it opens by itself once low and slow enough', vessel.parachute.status === 'stowed' ? undefined : 'Already armed');
    else if (def.fairing) fire('Jettison fairing', 'Drop the fairing now');
    else if (def.tank?.inflatable && own.params?.inflated !== true) fire('Inflate', 'Inflate it now (only in vacuum, at low dynamic pressure)');
    else if (def.heatShield?.inflatedDiameterM && own.params?.inflated !== true) fire('Inflate heat shield', 'Inflate the shield now');
    else if (def.launchClamp) fire('Release clamp', 'Let go of the pad now');
  }

  if (def.radialDecoupler && !def.radialDecoupler.fixed && own) {
    const on = part.crossfeed;
    lines.push({ label: 'Crossfeed', value: on ? 'On' : 'Off' });
    actions.push({ label: on ? 'Crossfeed off' : 'Crossfeed on', title: on ? 'Stop this side feeding the core' : 'Let this side feed the core', command: { type: 'setCrossfeed', partId, on: !on } });
  }

  if (def.leg) {
    lines.push({ label: 'Legs', value: vessel.legs.deployed ? 'Extended' : 'Retracted' });
    actions.push({
      label: vessel.legs.deployed ? 'Retract legs' : 'Extend legs',
      title: 'Move every landing leg out or in (G)',
      command: { type: 'toggleLegs' },
      ...(vessel.motion.kind === 'landed' ? { refused: 'Not while standing on them' } : {}),
    });
  }

  // A solar array or radiator is folded until the player extends it (2026-11-30); it works only when out.
  if ((def.solar?.deploys || def.radiator || def.antenna?.deploys) && !partId.includes('/')) {
    const out = vessel.panels?.[partId]?.out === true;
    lines.push({ label: def.radiator ? 'Radiator' : def.antenna ? 'Dish' : 'Solar array', value: out ? 'Extended' : 'Folded' });
    actions.push({
      label: out ? 'Retract' : 'Extend',
      title: out ? 'Fold it back in' : 'Unfold it so it works',
      command: { type: 'toggleExtend', partId },
    });
  }

  // A magnetic scoop collects only when deployed, and only as much as its open face meets the orbit (2026-12-05).
  if (def.magneticScoop && !partId.includes('/')) {
    const out = vessel.panels?.[partId]?.out === true;
    lines.push({ label: 'Scoop', value: out ? 'Deployed: point it prograde to collect' : 'Folded' });
    actions.push({
      label: out ? 'Fold scoop' : 'Deploy scoop',
      title: out ? 'Fold the collector ring back against the hull' : 'Spread the collector ring; it gathers fuel near a gas giant when facing the way you orbit',
      command: { type: 'toggleExtend', partId },
    });
  }

  if (def.command) {
    const controlling = (vessel.controlPartId ?? null) === (partId.includes('/') ? partId : null);
    lines.push({ label: 'Control', value: controlling ? 'The vessel is controlled from here' : 'Not controlling' });
    if (!controlling) actions.push({ label: 'Control from here', title: 'Point SAS and the attitude dial with this capsule', command: { type: 'setControlPart', partId } });
    // Milestone UX: the vessel's name, its lights, and a flag where it stands.
    actions.push({ label: 'Rename vessel', title: 'Give this vessel a new name', rename: true });
    if (massParts(assembly).some((candidate) => candidate.def.light)) {
      actions.push({ label: vessel.lightsOn ? 'Lights off' : 'Lights on', title: 'Switch the vessel’s lights', command: { type: 'toggleLights' } });
    }
    const awayAndDown = vessel.motion.kind === 'landed' && vessel.bodyId !== sim.bodies.homeId;
    actions.push({
      label: 'Plant flag',
      title: 'Plant a flag here, named after the vessel; it stays on the ground and shows on the map',
      command: { type: 'plantFlag' },
      ...(awayAndDown ? {} : { refused: vessel.motion.kind === 'landed' ? 'Flags go on other worlds, not at home' : 'Land first' }),
    });
  }

  // The camera (a drawing choice, no sim command): look at this part, or come back to the vessel.
  actions.push({ label: 'Center view here', title: 'Move the flight camera to this part', view: { partId } });
  actions.push({ label: 'Center on vessel', title: 'Put the camera back on the vessel', view: { partId: null } });

  return { title: def.name, lines, actions };
}

/** The name of the vessel a part of the merged vessel came from: the vessel's own, or a partner's. */
function ownerName(vessel: VesselState, mergedId: string): string {
  const at = mergedId.indexOf('/');
  if (at < 0) return vessel.name;
  return vessel.docked.find((dock) => dock.dockId === mergedId.slice(0, at))?.partner.name ?? 'another vessel';
}

/**
 * The part windows (Milestone LF, A2.9): KSP-style windows with a crimson
 * title, a pin and a close button, a "Part" section of figures and green bars,
 * and blue action rows. A right click opens one; unpinned windows close when
 * another part is clicked, pinned ones stay.
 */
export class PartMenu {
  readonly element = el('div', 'part-menus');
  private readonly windows = new Map<string, WindowEntry>();

  constructor(private readonly onAction: (action: PartMenuAction) => void) {}

  get open(): boolean {
    return this.windows.size > 0;
  }

  /** The part of the most recently opened window, or null with none open. */
  get partId(): string | null {
    let last: string | null = null;
    for (const id of this.windows.keys()) last = id;
    return last;
  }

  get partIds(): readonly string[] {
    return [...this.windows.keys()];
  }

  show(partId: string, screenX: number, screenY: number): void {
    for (const [id, entry] of this.windows) if (!entry.win.pinned && id !== partId) this.close(id);
    const existing = this.windows.get(partId);
    if (existing) {
      existing.win.moveTo(screenX + 12, screenY + 12);
      return;
    }
    const win = new GameWindow({ id: `part-${partId}`, title: '', pinnable: true, onClose: () => this.close(partId), className: 'part-menu' });
    win.moveTo(screenX + 12, screenY + 12);
    this.windows.set(partId, { win, lastKey: '', shapeKey: '', lines: [], actions: [] });
    this.element.append(win.element);
  }

  close(partId: string): void {
    const entry = this.windows.get(partId);
    if (!entry) return;
    entry.win.element.remove();
    this.windows.delete(partId);
  }

  /** Closes every window, pinned or not (leaving flight). */
  hide(): void {
    for (const id of [...this.windows.keys()]) this.close(id);
  }

  /** Redraws each open window from its model; a null model (the part is gone) closes that window. */
  update(model: PartMenuModel | null | ((partId: string) => PartMenuModel | null)): void {
    for (const [id, entry] of [...this.windows]) {
      const m = typeof model === 'function' ? model(id) : model;
      if (!m) {
        this.close(id);
        continue;
      }
      const key = JSON.stringify(m);
      if (key === entry.lastKey) continue;
      entry.lastKey = key;
      // 2026-12-13 (the user: "can't change thrust limit in flight"): a burning engine's figures change every frame. Rebuilding
      // the window then replaced its buttons between a press and its release, so the click was lost. Now the window is only
      // rebuilt when its rows change; otherwise the figures are set in place and the buttons act on the latest model.
      entry.actions = m.actions;
      const shape = partMenuShapeKey(m);
      if (shape === entry.shapeKey) {
        m.lines.forEach((line, index) => {
          const row = entry.lines[index]!;
          if (row instanceof ValueBar) row.set(line.fraction ?? 0, line.value);
          else row.set(line.value);
        });
        continue;
      }
      entry.shapeKey = shape;
      entry.win.setTitle(m.title);
      entry.win.body.replaceChildren();
      entry.lines = [];
      const section = entry.win.section('Part');
      for (const line of m.lines) {
        if (line.fraction !== undefined) {
          const bar = new ValueBar(line.label);
          bar.set(line.fraction, line.value);
          section.append(bar.element);
          entry.lines.push(bar);
        } else {
          const row = statRow(line.label);
          row.set(line.value);
          section.append(row.element);
          entry.lines.push(row);
        }
      }
      if (m.actions.length > 0) {
        const actions = entry.win.section('Actions');
        m.actions.forEach((action, index) => {
          const row = actionRow(action.label, () => {
            const latest = entry.actions[index];
            if (latest && latest.refused === undefined) this.onAction(latest);
          });
          row.element.tabIndex = -1;
          row.element.addEventListener('mousedown', (event) => event.preventDefault());
          row.element.dataset.tip = action.refused ?? action.title;
          if (action.refused !== undefined) row.element.disabled = true;
          actions.append(row.element);
        });
      }
    }
  }
}

interface WindowEntry {
  readonly win: GameWindow;
  lastKey: string;
  /** What decides the window's rows and buttons (not its figures). */
  shapeKey: string;
  lines: (ValueBar | ReturnType<typeof statRow>)[];
  /** The latest model's actions, which the buttons carry out. */
  actions: readonly PartMenuAction[];
}

/** The window's rows and buttons, without the figures that change every frame. */
export const partMenuShapeKey = (m: PartMenuModel): string =>
  JSON.stringify([m.title, m.lines.map((line) => [line.label, line.fraction !== undefined]), m.actions.map((action) => [action.label, action.title, action.refused ?? null])]);
