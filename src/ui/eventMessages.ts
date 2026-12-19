import type { BurnProgramEnd, BurnProgramKind } from '../sim/world/burnProgram';
import type { WarpRefusedReason, WarpStoppedReason } from '../sim/world/events';
import type { WarpTargetKind } from '../sim/world/state';
import type { SimEvent } from '../sim/world/events';
import { MILESTONE_LABELS } from '../sim/career/tech';
import { formatClock, formatDistance, formatFunds, formatScience, formatSpeed } from './format';
import { formatAntimatter } from '../sim/math/antimatter';
import type { MessageTone } from './messages';

/** Milestone names as the player sees them. */
export const MILESTONE_NAMES: Readonly<Record<string, string>> = MILESTONE_LABELS;

const BAND_NAMES: Readonly<Record<string, string>> = {
  landed: 'landed on',
  lowAir: 'flying low over',
  highAir: 'flying high over',
  lowSpace: 'in space low over',
  highSpace: 'in space high over',
};

/** A science situation in words: "high in the air over Cradle". */
export function situationName(situation: string, bodyName: (bodyId: string) => string): string {
  const [bodyId = '', band = ''] = situation.split(':');
  return `${BAND_NAMES[band] ?? band} ${bodyName(bodyId)}`;
}

export interface EventMessage {
  readonly text: string;
  readonly tone: MessageTone;
}

export type DestroyedEvent = Extract<SimEvent, { type: 'destroyed' }>;
export type LandedEvent = Extract<SimEvent, { type: 'landed' }>;

/** Why a vessel was lost, in words. */
export function describeLoss(event: DestroyedEvent, bodyName: string): string {
  switch (event.cause) {
    case 'vertical speed':
      return `${event.vesselName} hit ${bodyName} at ${formatSpeed(event.descentSpeedMS)}.`;
    case 'horizontal speed':
      return `${event.vesselName} touched down on ${bodyName} sliding sideways at ${formatSpeed(event.horizontalSpeedMS)}.`;
    case 'tilt':
      return `${event.vesselName} touched down on ${bodyName} tilted ${Math.round((event.tiltRad * 180) / Math.PI)}° from upright.`;
    case 'collision':
      return `${event.vesselName} broke up in a collision at ${formatSpeed(event.collision?.closingSpeedMS ?? 0)}.`;
    case 'structure':
      return `${event.vesselName} broke apart in the air of ${bodyName}: a joint or a part was loaded past its limit.`;
    case 'heat':
      return `${event.vesselName} burned up in the air of ${bodyName}.`;
    case 'pressure':
      return `${event.vesselName} was crushed by the air of ${bodyName}.`;
    case 'star':
      return `${event.vesselName} fell into ${bodyName} and burned up.`;
    case 'antimatter':
      return `${event.vesselName} was destroyed by an antimatter blast.`;
    case 'dust':
      return `${event.vesselName} was worn away by dust between the stars.`;
    case 'horizon': {
      const at = event.clocks ? ` Its clock read ${formatClock(event.clocks.shipTimeS)}; home time was ${formatClock(event.clocks.homeTimeS)}.` : '';
      return `${event.vesselName} was lost beyond ${bodyName}'s event horizon.${at}`;
    }
  }
}

/**
 * The on-screen message for a sim event, or null when it does not need one.
 * `concernsActive` is whether the event is about the vessel being flown;
 * debris gets fewer and quieter messages.
 */
/**
 * Whether a part named in an event is a booster's (a radial decoupler, or
 * attached through one). `vesselIds` are the vessels it may be on: the
 * event's vessel and, for a separation, the pieces it dropped.
 */
export type OnBooster = (vesselIds: readonly string[], partId: string) => boolean;

const count = (n: number, one: string, many: string): string => (n === 1 ? one : `${n} ${many}`);
const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** What one press dropped, in words: "Boosters separated", "Stage separated", "Stage and 2 boosters separated". */
export function separationText(decouplerIds: readonly string[], isBooster: (partId: string) => boolean): string {
  const boosters = decouplerIds.filter(isBooster).length;
  const stages = decouplerIds.length - boosters;
  if (boosters === 0) return `${capitalise(count(stages, 'stage', 'stages'))} separated`;
  const boosterWords = boosters === 2 ? 'boosters' : count(boosters, 'booster', 'boosters');
  if (stages === 0) return `${capitalise(boosterWords)} separated`;
  return `${capitalise(count(stages, 'stage', 'stages'))} and ${boosterWords} separated`;
}

/** Engines that ran dry together, in words: "Engine out of propellant", "Boosters out of propellant". */
export function burnoutText(engineIds: readonly string[], isBooster: (partId: string) => boolean): string {
  const boosters = engineIds.filter(isBooster).length;
  if (boosters === engineIds.length) return boosters === 1 ? 'Booster out of propellant' : 'Boosters out of propellant';
  return `${capitalise(count(engineIds.length, 'engine', 'engines'))} out of propellant`;
}

export function eventMessage(
  event: SimEvent,
  concernsActive: boolean,
  bodyName: (bodyId: string) => string,
  isChildOf: (bodyId: string, parentId: string) => boolean = () => true,
  onBooster: OnBooster = () => false,
  /** Milestone N: whether a body is the space between the stars (so a change of sphere there is entering or leaving a system). */
  isSpace: (bodyId: string) => boolean = () => false,
): EventMessage | null {
  switch (event.type) {
    case 'engineIgnited':
      return null;
    case 'liftoff':
      return concernsActive ? { text: 'Lift-off', tone: 'info' } : null;
    case 'engineBurnout':
      return concernsActive ? { text: burnoutText(event.engineIds, (id) => onBooster([event.vesselId], id)), tone: 'info' } : null;
    case 'stageSeparated':
      return concernsActive
        ? { text: separationText(event.decouplerIds, (id) => onBooster([event.vesselId, ...event.debrisIds], id)), tone: 'info' }
        : null;
    case 'parachuteArmed':
      return concernsActive ? { text: 'Parachute armed', tone: 'info' } : null;
    case 'docked':
      return concernsActive ? { text: `Docked with ${event.partnerName}`, tone: 'good' } : null;
    case 'undocked':
      return concernsActive ? { text: `Undocked from ${event.partnerName}`, tone: 'info' } : null;
    case 'engineFailed':
      return concernsActive
        ? { text: event.cause === 'ignition' ? 'An engine failed to light. Right-click it and switch it on to try again.' : 'An engine shut down by itself. Right-click it and switch it on to restart it.', tone: 'bad' }
        : null;
    case 'legsMoving':
      return concernsActive ? { text: event.deploying ? 'Legs deploying' : 'Legs stowing', tone: 'info' } : null;
    case 'legsRefused':
      return concernsActive ? { text: 'Legs cannot move while landed', tone: 'info' } : null;
    case 'fusionIgnited':
      return concernsActive ? { text: 'Fusion engine lit: spooling up', tone: 'good' } : null;
    case 'fusionIgnitionRefused':
      return concernsActive ? { text: event.reason === 'fuel' ? 'Fusion engine cannot light: not enough fusion fuel' : 'Fusion engine cannot light: not enough charge (it needs a full ignition charge)', tone: 'info' } : null;
    case 'fusionShutDown':
      return concernsActive ? { text: event.reason === 'fuel' ? 'Fusion engine out of fuel: shut down' : event.reason === 'throttle' ? 'Fusion engine off (throttle at zero)' : 'Fusion engine shut down', tone: 'info' } : null;
    case 'tankInflated':
      return concernsActive ? { text: 'Tank inflated', tone: 'good' } : null;
    case 'inflateRefused':
      return concernsActive
        ? { text: event.reason === 'atmosphere' ? 'Cannot inflate inside an atmosphere' : 'Cannot inflate: too much air pressure', tone: 'info' }
        : null;
    case 'parachuteDeployed':
      return concernsActive ? { text: 'Parachute deployed', tone: 'good' } : null;
    case 'parachuteDestroyed':
      return concernsActive
        ? {
            text: `Parachute torn off at ${formatSpeed(event.airspeedMS)} (safe below ${formatSpeed(event.safeSpeedMS)})`,
            tone: 'bad',
          }
        : null;
    case 'landed':
      return concernsActive
        ? { text: `Landed on ${bodyName(event.bodyId)} at ${formatSpeed(event.descentSpeedMS)}`, tone: 'good' }
        : null;
    case 'touchdown':
      // Feet on the ground, still settling (2026-12-12): the "landed" message comes when it stops.
      return null;
    case 'partLost':
      return concernsActive ? { text: `${event.partName} ${event.cause === 'heat' ? 'burned away' : event.cause === 'pressure' ? 'was crushed by the air' : event.cause === 'impact' ? 'was destroyed on impact' : event.cause === 'dust' ? 'was worn away by dust' : 'broke off under load'}`, tone: 'bad' } : null;
    case 'productionStopped': {
      if (!concernsActive) return null;
      const text =
        event.reason === 'trapsFull'
          ? `${event.partName} switched off: the traps are full`
          : event.reason === 'noPower'
            ? `${event.partName} switched off: the reactors and power plants cannot carry it`
            : event.reason === 'noFuel'
              ? `${event.partName} switched off: its fuel ran out`
              : `${event.partName} needs 1 MJ in the batteries to start`;
      return { text, tone: event.reason === 'trapsFull' ? 'info' : 'bad' };
    }
    case 'dustShieldWorn':
      return concernsActive ? { text: `${event.partName} is worn through: dust now reaches the part behind it`, tone: 'bad' } : null;
    case 'trapFailed': {
      // Milestone A: always shown, flown vessel or not: a blast can reach other vessels.
      const why = event.cause === 'power' ? 'lost power' : event.cause === 'load' ? 'was loaded past its limit' : 'was destroyed';
      return { text: `${event.partName} on ${event.vesselName} ${why}: ${formatAntimatter(event.kg)} of antimatter went off, reaching ${formatDistance(event.radiusM)}`, tone: 'bad' };
    }
    case 'destroyed':
      return { text: describeLoss(event, bodyName(event.bodyId)), tone: concernsActive ? 'bad' : 'info' };
    case 'debrisRemoved':
      return null;
    case 'lostUnattended':
      return {
        text:
          event.cause === 'atmosphere'
            ? `${event.vesselName} was lost: it entered the atmosphere of ${bodyName(event.bodyId)} unattended`
            : event.cause === 'horizon'
              ? `${event.vesselName} was lost beyond ${bodyName(event.bodyId)}'s event horizon`
              : `${event.vesselName} was lost: it hit ${bodyName(event.bodyId)} unattended`,
        tone: 'bad',
      };
    case 'soiChanged':
      if (!concernsActive) return null;
      // Milestone N: from or into the space between the stars, a star system is entered or left.
      if (isSpace(event.fromBodyId)) return { text: `Entered ${bodyName(event.toBodyId)}'s system`, tone: 'info' };
      if (isSpace(event.toBodyId)) return { text: `Left ${bodyName(event.fromBodyId)}'s system`, tone: 'info' };
      // Going down to a child body is an arrival; going up to the parent is a departure.
      return {
        text:
          isChildOf(event.toBodyId, event.fromBodyId)
            ? `Entered the sphere of influence of ${bodyName(event.toBodyId)}`
            : `Left the sphere of influence of ${bodyName(event.fromBodyId)}`,
        tone: 'info',
      };
    case 'vesselSwitched':
      return null;
    case 'vesselRecovered':
      return { text: `${event.vesselName} recovered`, tone: 'good' };
    case 'flightEnded':
      return { text: `${event.vesselName}: flight ended`, tone: 'info' };
    case 'nodeCompleted':
      return concernsActive ? { text: 'Maneuver complete', tone: 'good' } : null;
    case 'nodeRefused':
      return concernsActive ? { text: 'Maneuver nodes cannot be placed between the stars yet: there is no orbit to put them on', tone: 'bad' } : null;
    case 'targetRefused':
      return concernsActive ? { text: `Choosing ${bodyName(event.bodyId)} as the target needs the Stellar cartography research`, tone: 'bad' } : null;
    case 'burnProgramEnded':
      return concernsActive ? burnProgramEndedMessage(event.kind, event.reason) : null;
    case 'burnPlanStep':
      return concernsActive && event.index > 0 ? { text: `Flight plan: step ${event.index + 1} of ${event.count}`, tone: 'info' } : null;
    case 'experimentDone': {
      // Milestone KS: a run stores the result; the panel offers Send, and recovery pays the rest.
      const place = subjectPlace(event.key, bodyName);
      const worth = event.worth > 0 ? `worth ${formatScience(event.worth)} brought home` : 'nothing left to learn there';
      return concernsActive ? { text: `${place.name}: ${place.where} stored (${worth})`, tone: event.worth > 0 ? 'good' : 'info' } : null;
    }
    case 'resultSent': {
      const place = subjectPlace(event.key, bodyName);
      return concernsActive ? { text: `${place.name}: ${place.where} sent${event.science > 0 ? ` (+${formatScience(event.science)})` : ''}`, tone: 'good' } : null;
    }
    case 'experimentRefused': {
      const reasons: Readonly<Record<typeof event.reason, string>> = {
        notInstrument: 'That is not an experiment',
        wrongPlace: 'That experiment does not work here',
        alreadyHeld: 'You already hold that result: send it, or bring it home',
        railsWarp: 'Not while time-warping fast',
        noLink: 'No link: keep the result and send it later, or bring it home',
        noPower: 'Not enough charge to send it',
        notHeld: 'There is no such result on board',
      };
      return concernsActive ? { text: reasons[event.reason], tone: 'bad' } : null;
    }
    case 'milestoneReached':
      {
        // Science games pay nothing for milestones (Milestone KS): no brackets then.
        const rewards = [event.funds > 0 ? `+${formatFunds(event.funds)}` : '', event.science > 0 ? `+${formatScience(event.science)}` : ''].filter(Boolean);
        return { text: `Milestone: ${MILESTONE_NAMES[event.milestone] ?? event.milestone}${rewards.length > 0 ? ` (${rewards.join(', ')})` : ''}`, tone: 'good' };
      }
    case 'recoveryPaid': {
      // 2026-12-01: where the funds came from, in brackets, when there is more than one source.
      const b = event.breakdown;
      const parts = b
        ? [
            [b.partsFunds + b.propellantFunds, 'parts'],
            [b.nearPadFunds, 'near the pad'],
            [b.sponsorshipFunds, 'sponsorship'],
          ].filter(([funds]) => (funds as number) >= 1).map(([funds, what]) => `${formatFunds(funds as number)} ${what}`)
        : [];
      const fundsText = event.funds > 0 ? `+${formatFunds(event.funds)}${parts.length > 1 ? ` (${parts.join(', ')})` : ''}` : '';
      const scienceText = event.science > 0 ? `+${formatScience(event.science)} returned` : '';
      return { text: `${event.vesselName} recovered${fundsText || scienceText ? ': ' : ''}${[fundsText, scienceText].filter(Boolean).join(', ')}`, tone: 'good' };
    }
    case 'firstLanding':
      return { text: `First landing on ${bodyName(event.bodyId)}!`, tone: 'good' };
    case 'warpRefused':
      return { text: warpRefusedText(event.reason), tone: 'info' };
    case 'warpStopped':
      if (event.reason === 'starSystem') return { text: `Entered ${event.bodyId ? bodyName(event.bodyId) : 'a star'}'s system: timewarp slowed to ${(event.toFactor ?? 0).toLocaleString('en-US')}×`, tone: 'info' };
      return { text: warpStoppedText(event.reason, event.target, event.toFactor), tone: 'info' };
  }
}

/** Why warp, or a "warp to", was refused. Every reason has its own words. */
export function warpRefusedText(reason: WarpRefusedReason): string {
  switch (reason) {
    case 'thrusting':
      return 'Faster timewarp is not possible while the engine is running or RCS is firing';
    case 'atmosphere':
      return 'Faster timewarp is not possible inside an atmosphere';
    case 'noNode':
      return 'There is no maneuver node to warp to';
    case 'nodeBeyondSphere':
      return 'The next node lies beyond a change of sphere: warp to the change of sphere first';
    case 'noApoapsis':
      return 'No apoapsis ahead: this path leaves the sphere of influence first';
    case 'noPeriapsis':
      return 'No periapsis ahead on this path';
    case 'noSoiChange':
      return 'No change of sphere of influence ahead: this path meets nothing, or reaches the air or the ground first';
    case 'notAhead':
      return 'The vessel will not reach that point';
    case 'burnNow':
      return 'It is already time to burn: no warp to the node';
    case 'landed':
      return 'Not while standing on the ground';
    case 'lostFirst':
      return 'That vessel reaches the air or the ground before then';
    case 'flying':
      return "Another vessel's events can be warped to from the tracking station";
    case 'ground':
      return 'Faster physics warp is not possible this close to the ground';
    case 'parachute':
      return 'Faster physics warp is not possible under an open parachute';
  }
}

const TARGET_NAMES: Readonly<Record<WarpTargetKind, string>> = {
  node: 'the burn',
  point: 'the chosen point',
  apoapsis: 'apoapsis',
  periapsis: 'periapsis',
  soi: 'the new sphere of influence',
  event: 'the event',
};

/** Why warp stopped by itself. Every reason has its own words. */
export function warpStoppedText(reason: WarpStoppedReason, target?: WarpTargetKind, toFactor = 4): string {
  switch (reason) {
    case 'atmosphere':
      return 'Timewarp stopped: entering the atmosphere';
    case 'heat':
      return 'Timewarp stopped: a part is close to burning up';
    case 'impact':
      return 'Timewarp stopped: the ground is close';
    case 'maneuver':
      return 'Timewarp stopped: time to burn';
    case 'target':
      return target === 'node' ? 'Timewarp stopped: time to burn' : `Timewarp stopped: at ${TARGET_NAMES[target ?? 'point']}`;
    case 'soiChanged':
      return `Timewarp stopped: a new sphere of influence before ${TARGET_NAMES[target ?? 'point']}`;
    case 'engines':
      return `Timewarp slowed to ${toFactor}×: engines run only up to ${toFactor}×`;
    case 'ground':
      return `Timewarp slowed to ${toFactor}×: the ground is close`;
    case 'parachute':
      return `Timewarp slowed to ${toFactor}×: the parachute is open`;
    case 'program':
      return 'Timewarp stopped: the burn program is done';
    case 'flip':
      return 'Timewarp stopped: the flip and burn fires its engines again (to leave orbit, correct the course or brake)';
    case 'starSystem':
      return `Timewarp slowed to ${toFactor.toLocaleString('en-US')}×: entered a star's system`;
    case 'trapPower':
      return 'Timewarp stopped: the antimatter traps are about to lose power';
    case 'dust':
      return 'Timewarp stopped: dust between the stars broke a part or wore through a shield';
    case 'partLost':
      return 'Timewarp stopped: a part is breaking off';
  }
}

/** What a burn program was called, for messages (2026-12-05). */
export const BURN_PROGRAM_NAMES: Readonly<Record<BurnProgramKind, string>> = {
  node: 'Burn the node',
  apoapsis: 'Raise apoapsis',
  periapsis: 'Lower periapsis',
  circularize: 'Circularize',
  deltaV: 'Burn for Δv',
  flipBurn: 'Flip and burn',
  plan: 'Flight plan',
};

/** The message when a burn program ends. */
export function burnProgramEndedMessage(kind: BurnProgramKind, reason: BurnProgramEnd): EventMessage {
  const name = BURN_PROGRAM_NAMES[kind];
  switch (reason) {
    case 'done':
      return { text: `${name}: done, engines shut down`, tone: 'good' };
    case 'noEngine':
      return { text: `${name} stopped: no lit engine with propellant (stage an engine first)`, tone: 'bad' };
    case 'takenOver':
      return { text: `${name} stopped: you took the controls`, tone: 'info' };
    case 'unreachable':
      return { text: `${name} stopped: a solid motor cannot be throttled`, tone: 'bad' };
    case 'noOrbit':
      return { text: `${name} needs an orbit. Between the stars only Burn for Δv works for now`, tone: 'bad' };
    case 'root':
      return { text: `${name}: choose a planet or moon, not the star`, tone: 'bad' };
    case 'interstellar':
      return { text: `${name}: interstellar flip and burn comes later. Choose a planet or moon of this star`, tone: 'bad' };
    case 'noNavigation':
      return { text: `${name}: a trip to another star needs the Relativistic navigation research`, tone: 'bad' };
    case 'sameBody':
      return { text: `${name}: the ship is already at that body (use Circularize)`, tone: 'bad' };
    case 'starInWay':
      return { text: `${name} stopped: the straight line to the target passes too close to Halcyon. Wait for the planets to move round`, tone: 'bad' };
    case 'planetInWay':
      return { text: `${name} stopped: the straight line to the target passes through the planet. Wait until the ship is on the target's side`, tone: 'bad' };
    case 'weakEngines':
      return { text: `${name} stopped: the engines are too weak against the sun's pull for a straight-line trip`, tone: 'bad' };
    case 'notBurnWarp':
      return { text: `${name} needs engines that burn in burn warp (fusion or ion); these would take months of real time`, tone: 'bad' };
  }
}

/** An experiment's name from its id ("crewReport" → "Crew report"). */
export const experimentWords = (id: string): string => capitalise(id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/-/g, ' ').toLowerCase());

/** A subject key in words: the experiment's name and "landed on Lumen, craters". */
function subjectPlace(key: string, bodyName: (bodyId: string) => string): { name: string; where: string } {
  const [experiment = '', rest = ''] = key.split('@');
  const [situation = '', region] = rest.split('#');
  return { name: experimentWords(experiment), where: `${situationName(situation, bodyName)}${region ? `, ${region}` : ''}` };
}
