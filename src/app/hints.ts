import type { SimEvent } from '../sim/world/events';
import type { FlightReadouts } from '../sim/world/readouts';
import type { Action } from './bindings';

/**
 * One-time hints: the moments they belong to, and their text. Which hints are
 * due is a pure function of what the sim reports, so it can be tested
 * without a browser. The player's settings remember which have been shown.
 */

export const HINT_IDS = ['aboveAtmosphere', 'stableOrbit', 'mapOpened', 'firstNode', 'encounter', 'approach', 'offCentreThrust', 'target', 'rcs', 'pump', 'docked', 'looseParts', 'leftCradle', 'emberHeat', 'vesperAir', 'rustAir', 'probePower', 'noLink', 'heating', 'partMenu', 'gasGiant', 'fusionBoilOff'] as const;
export type HintId = (typeof HINT_IDS)[number];

/** Below this height over another body's surface, the landing hint is due. */
export const APPROACH_ALTITUDE_M = 15_000;

/** Above this share of a part's heat limit the heat hint is due: where the hull starts to glow. */
export const HEAT_HINT_FRACTION = 0.4;

/** What the game knows right now, for deciding which hints are due. */
export interface HintContext {
  /** The flown vessel's readouts, or null when nothing is being flown. */
  readonly readouts: FlightReadouts | null;
  /** The body flights start from. */
  readonly homeBodyId: string;
  /** Top of the atmosphere of the body being flown around, or null if it has none. */
  readonly atmosphereTopM: number | null;
  readonly mapOpen: boolean;
  /** The body the predicted path meets, as shown on the map, or null. */
  readonly encounterBodyId: string | null;
  /** Sim events since the last check. */
  readonly events: readonly SimEvent[];
  readonly activeVesselId: string | null;
  /** Whether maneuver nodes can be placed (in a career, once researched). Defaults to true. */
  readonly maneuverNodes?: boolean;
  /** Whether SAS can follow the velocity (prograde and retrograde; in a career, once researched). Defaults to true. */
  readonly sasFollowsVelocity?: boolean;
  /** In the builder: the design has a stage whose thrust misses the centre of mass (the engineer's panel warns of it). */
  readonly offCentreThrust?: boolean;
  /** In the builder: sections are loose on the table (Milestone 5). */
  readonly looseParts?: boolean;
  /** The flown vessel has a target (Milestone 7). */
  readonly hasTarget?: boolean;
  /** The flown vessel has RCS blocks (Milestone 7). */
  readonly hasRcs?: boolean;
  /** The flown vessel has two tanks propellant can be pumped between (Milestone 7). */
  readonly canPump?: boolean;
  /** The flown vessel is docked to another (Milestone 7b). */
  readonly docked?: boolean;
  /** The flown vessel is a probe: it flies on charge (Milestone 9). */
  readonly probe?: boolean;
  /** The flown vessel carries an instrument that could not be sent: it has no link or no charge (Milestone 9). */
  readonly unsentScience?: boolean;
  /** The body being flown around is a gas giant (Fusion milestone). */
  readonly gasGiant?: boolean;
  /** The fusion fuel harvested from this gas giant, if known (Fusion milestone). */
  readonly gasGiantFuel?: 'deuterium' | 'helium3';
  /** The flown vessel is currently losing fusion fuel to boil-off (Fusion milestone). */
  readonly fusionBoilOff?: boolean;
}

function isDue(id: HintId, context: HintContext): boolean {
  // The one builder hint: it needs no flight.
  if (id === 'offCentreThrust') return context.offCentreThrust === true;
  if (id === 'looseParts') return context.looseParts === true;
  const flight = context.readouts;
  if (!flight) return false;
  const flying = !flight.landed;
  const awayFromHome = flight.bodyId !== context.homeBodyId;
  switch (id) {
    case 'aboveAtmosphere':
      return flying && !awayFromHome && context.atmosphereTopM !== null && flight.seaLevelAltitudeM > context.atmosphereTopM;
    case 'stableOrbit':
      return (
        flying &&
        flight.apoapsisAltitudeM !== null &&
        flight.periapsisAltitudeM !== null &&
        flight.periapsisAltitudeM > (context.atmosphereTopM ?? 0)
      );
    case 'mapOpened':
      return context.mapOpen;
    case 'firstNode':
      return flight.node !== null;
    case 'encounter':
      return (
        (context.encounterBodyId !== null && context.encounterBodyId !== flight.bodyId) ||
        context.events.some(
          (event) =>
            event.type === 'soiChanged' && event.vesselId === context.activeVesselId && event.toBodyId !== context.homeBodyId,
        )
      );
    case 'approach':
      return flying && awayFromHome && context.gasGiant !== true && flight.altitudeM < APPROACH_ALTITUDE_M && flight.verticalSpeedMS < 0;
    case 'target':
      return context.hasTarget === true;
    case 'rcs':
      return flying && context.hasRcs === true;
    case 'pump':
      return flying && context.canPump === true;
    case 'docked':
      return context.docked === true;
    // The inner system (Milestone 11d).
    case 'leftCradle':
      return flight.bodyId === 'halcyon';
    case 'emberHeat':
      return flight.bodyId === 'ember';
    case 'vesperAir':
      return flight.bodyId === 'vesper';
    case 'rustAir':
      return flight.bodyId === 'rust';
    // Uncrewed craft (Milestone 9).
    case 'probePower':
      return context.probe === true;
    case 'noLink':
      return context.unsentScience === true;
    // Heat and the part menu (Milestone 18: hints brought up to date with Milestones 6b and 10).
    case 'heating':
      return flying && (flight.heatFraction ?? 0) > HEAT_HINT_FRACTION;
    case 'partMenu':
      return flying && context.events.some((event) => event.type === 'stageSeparated' && event.vesselId === context.activeVesselId);
    // Gas giants and fusion boil-off (Fusion milestone).
    case 'gasGiant':
      return context.gasGiant === true;
    case 'fusionBoilOff':
      return context.fusionBoilOff === true;
  }
}

/** The hints due now that have not been shown before, in the order they are listed. None when hints are off. */
export function dueHints(context: HintContext, seen: readonly string[], enabled: boolean): HintId[] {
  if (!enabled) return [];
  const shown = new Set(seen);
  return HINT_IDS.filter((id) => !shown.has(id) && isDue(id, context));
}

export interface HintText {
  readonly title: string;
  readonly body: string;
}

/** A hint's words. `key` names the key bound to an action, so the text follows rebinding. */
export function hintText(id: HintId, key: (action: Action) => string, bodyName: (bodyId: string) => string, context: HintContext): HintText {
  switch (id) {
    case 'aboveAtmosphere':
      return {
        title: 'Above the atmosphere',
        body:
          `There is no air up here: no drag, and the engine runs at its best efficiency. ` +
          `To stay up you need to go sideways fast, not just high. Coast up to the apoapsis (Ap), ` +
          (context.sasFollowsVelocity === false
            ? `point along your motion (steer with ${key('rotateLeft')} and ${key('rotateRight')}; the Stability system research lets SAS do it) `
            : `point prograde (click Prograde in the SAS menu beside the dial, or cycle SAS with ${key('cycleSas')}) `) +
          'and burn until the periapsis (Pe) is above the atmosphere. ' +
          `${key('warpUp')} speeds up time: in the air up to 16×, but only up to 4× while an engine runs or close to the ground, and above the air much faster. ` +
          `${key('warpToApoapsis')} warps straight to the apoapsis.`,
      };
    case 'stableOrbit':
      return {
        title: 'In orbit',
        body:
          'Your lowest point is above the atmosphere, so you will keep going round without using any propellant. ' +
          `Open the map with ${key('toggleMap')} to see your orbit and plan where to go next. ` +
          `To skip ahead, warp to your next apoapsis or periapsis: the Ap and Pe buttons under the clock, or ${key('warpToApoapsis')} and ${key('warpToPeriapsis')}.`,
      };
    case 'mapOpened':
      return {
        title: 'The map',
        body:
          'The solid line is your path; Ap and Pe mark its highest and lowest points. ' +
          (context.maneuverNodes === false
            ? 'Click on your path to warp to that point. Planning burns on the map comes with the Orbital navigation research. '
            : 'Click on your path to place a maneuver node there (or to warp there). Click the node to open its panel: its buttons, or the mouse wheel over a handle, set the burn exactly; dragging a handle works too. Prograde and retrograde change the far side of the orbit, radial tilts it. Around Cradle, the Lumen transfer panel places the node for Lumen with one click. ') +
          `Scroll to zoom and drag to look around; ${key('toggleMapScope')} switches between this view and the whole system. ${key('toggleMap')} goes back to the flight view.`,
      };
    case 'firstNode':
      return {
        title: 'Planning a burn',
        body:
          'The dashed line is your path after the planned burn. The flight view shows its size and the time until it. ' +
          `"Warp to node" in its panel warps there; timewarp always stops just before it. Set SAS to Maneuver (the diamond in the SAS menu, or ${key('cycleSas')}), wait for the vessel to turn, ` +
          'then burn until the remaining Δv reaches zero. Start a long burn a little early, so half of it falls before the node.',
      };
    case 'encounter': {
      const name = bodyName(context.encounterBodyId ?? context.readouts?.bodyId ?? '');
      return {
        title: `Encounter with ${name}`,
        body:
          `Your path now reaches ${name}'s sphere of influence, where its gravity takes over. ` +
          `Without a burn you will swing past it and fly on. To stay, plan a retrograde burn at your lowest point over ${name}: ` +
          'that is the capture burn. Lower that point first if it is high, with a small burn well before you arrive. ' +
          `${key('warpToSoi')} (or SOI under the clock) warps to the moment you enter ${name}'s sphere.`,
      };
    }
    case 'approach': {
      const name = context.readouts?.bodyName ?? 'the surface';
      return {
        title: `Landing on ${name}`,
        body:
          `${name} has no air, so a parachute cannot help: slow down with the engine. Set SAS to retrograde (in the SAS menu, or ${key('cycleSas')}) and burn to kill your speed, ` +
          'then let yourself fall and burn again near the ground: the Brake in line says the latest moment to start that burn at full thrust. Touch down upright, falling slower than your parts can take ' +
          '(about 8 m/s for an engine), with almost no sideways speed. Watch the vertical and horizontal speed readouts.',
      };
    }
    case 'target':
      return {
        title: 'A target',
        body:
          'The strip above the instruments gives the distance to your target, how fast you move relative to it, and whether you are closing. ' +
          'The hexagon on the dial points at it. On the map its orbit is drawn in its color; for another vessel, two hexagons mark where you will pass closest and when. ' +
          `Plan burns with nodes until that closest approach is small, then match its speed there. ${key('cycleTarget')} picks the next vessel nearby, or none.`,
      };
    case 'rcs':
      return {
        title: 'RCS blocks',
        body:
          `The arrow keys fire the RCS blocks: ${key('rcsForward')} and ${key('rcsBack')} along the nose, ${key('rcsLeft')} and ${key('rcsRight')} sideways, without turning. ` +
          'Use them for the last meters of an approach. Steering by hand, they also help a heavy vessel turn; SAS never uses them. ' +
          'They burn the same propellant as the engines, much less efficiently, and like an engine they stop faster timewarp while they fire.',
      };
    case 'pump':
      return {
        title: 'Pumping propellant',
        body:
          `${key('togglePumpPanel')} opens the pump: click a tank to pump from, then one to pump into, then choose how much. ` +
          'Moving propellant moves the center of mass. A decoupler or a free docking port is in the way (a docked one lets propellant across to the other vessel); the engines and RCS must be off.',
      };
    case 'docked':
      return {
        title: 'Docked',
        body:
          'The two vessels are now one: every engine, RCS block and parachute of both works, and Space fires your own stages first, then the other\'s. ' +
          'Right click a part for what it is doing: a tank\'s propellant and the pump (propellant crosses the dock only by pumping), an engine\'s thrust limit and a switch to turn it off ' +
          '(an engine docked nose to nose pushes the other way), a capsule\'s "Control from here", and a docking port\'s Undock.',
      };
    case 'leftCradle':
      return {
        title: 'Round Halcyon',
        body:
          `You have left Cradle's sphere and now circle the star Halcyon, at about 9 km/s. Open the map with ${key('toggleMap')} and press ${key('toggleMapScope')} to see the whole system. ` +
          'A transfer to another planet is months long: warp up to 1,000,000× (the warp keys) and the clock stops for you before any encounter. ' +
          'Burn prograde (away from Halcyon) to reach Rust, retrograde to fall in toward Vesper and Ember, and time it so the planet is where you arrive.',
      };
    case 'emberHeat':
      return {
        title: 'Ember: the day side',
        body:
          'Ember turns one face to Halcyon, and that face is hot: low over it, or standing on it, every part heats up (the Heat row), and the thin metal goes first. ' +
          'Land on the night side or near the edge where the heat is weak, do your science, and leave. A heat shield does not help here. The night side cools you down.',
      };
    case 'vesperAir':
      return {
        title: 'Vesper: crushing air',
        body:
          "Vesper's air is twenty times thicker than Cradle's and gets heavier as you sink. It brakes a capsule very well (a parachute or even just drag), " +
          'but it crushes hollow parts: tanks first, from about 19 km up, then engines. Drop them before you go deep, and land the capsule on its parachute.',
      };
    case 'rustAir':
      return {
        title: 'Rust: thin air',
        body:
          "Rust's air is a hundredth of Cradle's: a parachute slows you a little, but it will not land you. Plan to brake with the engine (retro-propulsion) for the last stretch, as on Lumen, and check the Δv in the engineer's panel.",
      };
    case 'probePower':
      return {
        title: 'A probe runs on charge',
        body:
          'A probe has no crew, only a battery. The Power panel shows the charge, what the panels make and what the probe spends (SAS and steering cost extra). ' +
          'Panels make power only in sunlight, less the farther you are from Halcyon, and none at all in the shadow of a world, so a low orbit has a dark part of every lap. ' +
          'With no charge a probe cannot turn, cannot send science and switches its SAS off, but its engine and its stages still work and it never breaks: with panels in sunlight it recovers by itself, and you turn SAS on again. ' +
          'Put side parts on a probe rocket in mirrored pairs: one dish on one side pulls the rocket off its line, and the probe core cannot hold it upright.',
      };
    case 'noLink':
      return {
        title: 'No link to send science',
        body:
          'A result is sent home only over a radio link: the Link row says whether you have one. A radio reaches as far as its range allows, with a world not in the way; ' +
          'a relay dish passes a link on, so a satellite beside a far world can carry its probes. Until then the result stays on board: bring it home for its full value, ' +
          'or press Send in the Experiments panel once there is a link (sending pays only part of it, except a crew report). You can always fly the vessel: a lost link never stops that.',
      };
    case 'heating':
      return {
        title: 'Heating up',
        body:
          'Fast through the air, the part that leads heats up: the Heat row names the hottest part and how close it is to its limit, and the hull glows. ' +
          'A return from low orbit is safe in any attitude, but a return from Lumen or farther is fast enough to burn a bare capsule: put a Heat Shield in front of it and keep it leading (SAS on Retrograde). ' +
          'While the air is hottest a plasma blackout cuts the radio. A steep, fast climb through thick air can also overload a joint, and the rocket breaks there.',
      };
    case 'partMenu':
      return {
        title: 'The part menu',
        body:
          'Right click any part in flight for what it does now: a tank\'s propellant and the pump, an engine\'s thrust limit and an off switch, a docking port\'s Undock. ' +
          '"Center view here" moves the camera to that part (useful on a long rocket or a docked pair); "Center on vessel" brings it back.',
      };
    case 'looseParts':
      return {
        title: 'A loose section',
        body:
          'A part let go away from the rocket stays where it is, grayed out. It is not part of the rocket: it is not saved with the design and it does not launch. ' +
          'Drag it back onto the rocket to join it: parts snap to a grid (hold Shift for one twice as fine) and join where their faces touch. While you carry a part, or with one selected, press ' +
          `${key('rotatePart')} or ${key('rotatePartBack')} to turn it a quarter turn either way and ${key('flipPart')} to flip it (a tank can lie on its side, an engine can point sideways). ` +
          'Drop it on the parts list to delete it, hold Option (Alt) while dragging a part of the rocket to carry a copy, or hold Ctrl (Cmd on a Mac) to take just that part and leave what hangs from it.',
      };
    case 'offCentreThrust':
      return {
        title: 'Thrust off center',
        body:
          "One of this rocket's stages pushes along a line that misses its center of mass (the yellow circles; the triangle marks the thrust), " +
          'so it will turn the rocket when it fires, and SAS may not be able to hold it straight. The warning under the parts list names the stage. ' +
          `Put the same parts on both sides (turn mirror symmetry on with ${key('toggleSymmetry')}) and their pushes cancel.`,
      };
    case 'gasGiant': {
      const name = context.readouts?.bodyName ?? 'This world';
      const fuel =
        context.gasGiantFuel === 'helium3'
          ? 'helium-3'
          : context.gasGiantFuel === 'deuterium'
            ? 'deuterium'
            : 'fusion fuel';
      return {
        title: `${name}: gas giant`,
        body:
          `${name} has no solid surface: its air thickens below the cloud tops and crushes a vessel that sinks too deep, so do not try to land. ` +
          `Instead, harvest ${fuel} here into fusion tanks. Dip into the upper air with an Atmospheric Scoop for fast collection, ` +
          'or stay in orbit with a Magnetic Scoop to gather it slowly from space, even during timewarp.',
      };
    }
    case 'fusionBoilOff':
      return {
        title: 'Fusion fuel boiling off',
        body:
          'Deuterium and helium-3 are stored cold and slowly boil away from fusion tanks, including during timewarp. ' +
          'A Cryo-Cooler stops boil-off while it runs. Without one, keep long coasts short, or plan to top up at a gas giant with a scoop.',
      };
  }
}
