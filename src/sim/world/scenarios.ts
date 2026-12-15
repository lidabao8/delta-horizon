import { longitudeAt, surfaceStateAt } from '../bodies/rotation';
import { bodyRootStateAt, bodyStateAt, getBody } from '../bodies/system';
import { aimedTransferFromOrbit } from './aimedTransfer';
import type { Blueprint } from '../data/blueprintSchema';
import { assemble } from '../vessel/assemble';
import { splitAtDecoupler, stageList } from '../vessel/staging';
import type { SimContext } from './context';
import { spawnInFlight, spawnLanded, spawnOnPad } from './spawn';
import { emptyWorld, type WorldState } from './state';
import { joinRecords } from './dock';
import { newCareer } from '../career/state';
import { blueprintFromStack } from '../vessel/blueprint';
import { withStoredPlaces } from '../vessel/placement';
import { probeDesign } from '../vessel/probeDesign';
import { staged } from '../vessel/deltaV';
import { G0_MS2 } from '../constants';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { schwarzschildRadiusM } from '../math/gravDilation';
import { applyCommand } from './commands';

/** Milestone A: whether a tech node is in the antimatter branch (it needs Antimatter physics, or is it). */
function isAntimatterNode(id: string, tech: readonly { readonly id: string; readonly requires: readonly string[] }[]): boolean {
  if (id === 'antimatter-physics') return true;
  const node = tech.find((candidate) => candidate.id === id);
  return node !== undefined && node.requires.some((required) => isAntimatterNode(required, tech));
}
import { REL_ARRIVAL_SHARE, REL_PROFILE_SHARE } from './relPlanner';
import { beamCoreShip } from './antimatterShips';
import { driveScenarios } from './driveScenarios';
import { vesselAssembly } from '../vessel/merged';
import { powerReadout } from './charge';

/**
 * A ready-made world for tests and for the dev-only scenario menu. Each one
 * is built from the given rocket rather than stored, so it always matches
 * the current part values and world format.
 */
export interface Scenario {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  build(sim: SimContext, rocket: Blueprint): WorldState;
}

/** The rocket with its first stage already dropped, if it has one. */
function withoutFirstStage(rocket: Blueprint, sim: SimContext): Blueprint {
  const first = stageList(assemble(rocket, sim.catalog)).find((action) => action.kind === 'decouple');
  return first?.kind === 'decouple' ? splitAtDecoupler(rocket, first.decouplerId).upper : rocket;
}

const rootBody = (sim: SimContext) => getBody(sim.bodies, sim.bodies.homeId);

/** How high a low circular orbit round a body goes: above its air, and clear of the ground by a fifth of its radius at least. */
export const lowOrbitAltitudeM = (radiusM: number, airTopM: number): number => Math.max(airTopM > 0 ? airTopM + 20_000 : 0, 0.2 * radiusM);

/** Two scenarios for each world beyond Cradle's moon Lumen (Milestone 11b): a low orbit round it, and the rocket standing on its ground. */
/** Milestone F: a fusion ship in a high orbit round Tempest, with scoops and a cryo-cooler, for burn warp and harvesting. */
function fusionScenarios(): Scenario[] {
  return [
    {
      id: 'fusion-tempest',
      name: 'Fusion ship at Tempest',
      description: 'A Fusion Drive ship with an atmospheric scoop, a deuterium sphere (half full) and a helium-3 tank, in orbit 600 km above Tempest.',
      build: (sim) => {
        const body = getBody(sim.bodies, 'tempest');
        const radiusM = body.radiusM + 600_000;
        const speedMS = Math.sqrt(body.mu / radiusM);
        const stack = blueprintFromStack('Torch Skimmer', [
          { id: 'scoop', partId: 'atmo-scoop' },
          { id: 'capsule', partId: 'capsule' },
          { id: 'sphere', partId: 'sphere-tank', params: { diameterM: 4 } },
          { id: 'he3', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 3, fuel: 'helium3' } },
          { id: 'engine', partId: 'fusion-drive' },
        ]);
        // Two radiators on the helium-3 tank carry the drive's 6 MW of waste heat (Milestone F step F3); they start extended.
        const blueprint = {
          ...stack,
          parts: [
            ...stack.parts,
            { id: 'radiator-l', partId: 'radiator', attachedTo: { instanceId: 'he3', node: 'left' as const, alongM: 1.5 } },
            { id: 'radiator-r', partId: 'radiator', attachedTo: { instanceId: 'he3', node: 'right' as const, alongM: 1.5 } },
          ],
        };
        const world = spawnInFlight(emptyWorld(), blueprint, 'tempest', { r: { x: 0, y: radiusM }, v: { x: speedMS, y: 0 } }, 0, sim, true).world;
        const vessel = world.vessels[0]!;
        const panels = { 'radiator-l': { out: true, atS: -1000 }, 'radiator-r': { out: true, atS: -1000 } };
        return { ...world, vessels: [{ ...vessel, panels, propellant: { ...vessel.propellant, sphere: (vessel.propellant['sphere'] ?? 0) / 2 } }] };
      },
    },
    // Playtest scenarios (2026-12-05): the other two giants, a torch ship for flip-and-burn, and an Inflatable Sphere to inflate.
    ...(['titanus', 'aster'] as const).map(
      (id): Scenario => ({
        id: `fusion-${id}`,
        name: `Fusion ship at ${id[0]!.toUpperCase()}${id.slice(1)}`,
        description: `A Fusion Drive ship with an atmospheric scoop and a magnetic scoop, in orbit 600 km above ${id[0]!.toUpperCase()}${id.slice(1)}: dip into the air to scoop ${id === 'aster' ? 'helium-3' : 'deuterium'}, or orbit and collect slowly.`,
        build: (sim) => fusionShipAt(sim, id, 600_000),
      }),
    ),
    {
      id: 'fusion-torch-cradle',
      name: 'Fusion Torch ship (flip and burn)',
      description: 'A Fusion Torch ship with full deuterium and helium-3 tanks and radiators out, in a 400 km Cradle orbit: burn toward another world, flip halfway, burn to slow down. Burn warp works at every warp level in vacuum.',
      build: (sim) => {
        const body = getBody(sim.bodies, 'cradle');
        const radiusM = body.radiusM + 400_000;
        const stack = blueprintFromStack('Torch Runner', [
          { id: 'capsule', partId: 'capsule' },
          { id: 'sphere', partId: 'sphere-tank', params: { diameterM: 6 } },
          { id: 'he3', partId: 'cryo-tank', params: { diameterM: 3.5, lengthM: 6, fuel: 'helium3' } },
          { id: 'engine', partId: 'fusion-torch' },
        ]);
        const blueprint = { ...stack, parts: [...stack.parts, ...radiatorPair('he3', 3)] };
        const world = spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: 0, y: radiusM }, v: { x: -Math.sqrt(body.mu / radiusM), y: 0 } }, Math.PI, sim, true).world;
        return withRadiatorsOut(world);
      },
    },
    {
      id: 'inflatable-orbit',
      name: 'Inflatable Sphere, packed, in orbit',
      description: 'A small fusion ship with a packed Inflatable Sphere on its nose, in a 200 km Cradle orbit above the air. Press the stage key (Space) to inflate it and watch it unfold.',
      build: (sim) => {
        const body = getBody(sim.bodies, 'cradle');
        const radiusM = body.radiusM + 200_000;
        // Stored places, as the builder writes them: the inflated sphere then swells away from the capsule (a design without
        // places would have it grow twice over, leaving a gap).
        const stack = blueprintFromStack('Balloon Tanker', [
          { id: 'balloon', partId: 'inflatable-tank' },
          { id: 'capsule', partId: 'capsule' },
          { id: 'cryo', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 3 } },
          { id: 'engine', partId: 'fusion-drive' },
        ]);
        const blueprint = withStoredPlaces(stack, sim.catalog);
        return spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: 0, y: radiusM }, v: { x: -Math.sqrt(body.mu / radiusM), y: 0 } }, Math.PI, sim, true).world;
      },
    },
  ];
}

/** Two radiators on a tank, `alongM` up its side. */
const radiatorPair = (tankId: string, alongM: number) => [
  { id: 'radiator-l', partId: 'radiator', attachedTo: { instanceId: tankId, node: 'left' as const, alongM } },
  { id: 'radiator-r', partId: 'radiator', attachedTo: { instanceId: tankId, node: 'right' as const, alongM } },
];

/** The world's only vessel with its two radiators already extended. */
function withRadiatorsOut(world: WorldState): WorldState {
  const vessel = world.vessels[0]!;
  return { ...world, vessels: [{ ...vessel, panels: { 'radiator-l': { out: true, atS: -1000 }, 'radiator-r': { out: true, atS: -1000 } } }] };
}

/** A Fusion Drive ship with both scoops, in a circular orbit `altitudeM` above a giant. */
function fusionShipAt(sim: SimContext, bodyId: string, altitudeM: number): WorldState {
  const body = getBody(sim.bodies, bodyId);
  const radiusM = body.radiusM + altitudeM;
  const stack = blueprintFromStack('Giant Skimmer', [
    { id: 'scoop', partId: 'atmo-scoop' },
    { id: 'capsule', partId: 'capsule' },
    { id: 'sphere', partId: 'sphere-tank', params: { diameterM: 4 } },
    { id: 'he3', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 3, fuel: 'helium3' } },
    { id: 'engine', partId: 'fusion-drive' },
  ]);
  const blueprint = { ...stack, parts: [...stack.parts, ...radiatorPair('he3', 1.5), { id: 'mag', partId: 'mag-scoop', attachedTo: { instanceId: 'sphere', node: 'left' as const, alongM: 2 } }] };
  return withRadiatorsOut(spawnInFlight(emptyWorld(), blueprint, bodyId, { r: { x: 0, y: radiusM }, v: { x: Math.sqrt(body.mu / radiusM), y: 0 } }, 0, sim, true).world);
}

function otherWorldScenarios(): Scenario[] {
  return ['ember', 'vesper', 'rust', 'pip', 'flint', 'ash', 'squall', 'gale', 'rime', 'veil', 'glint'].flatMap((id): Scenario[] => [
    {
      id: `orbit-${id}`,
      name: `Low orbit at ${id[0]!.toUpperCase()}${id.slice(1)}`,
      description: 'First stage gone, in a circular orbit just above the air (or the ground), flying with the body’s spin.',
      build: (sim, rocket) => {
        const body = getBody(sim.bodies, id);
        const radiusM = body.radiusM + lowOrbitAltitudeM(body.radiusM, body.atmosphere?.topAltitudeM ?? 0);
        const direction = Math.sign(body.rotationRateRadS) || 1;
        const speedMS = Math.sqrt(body.mu / radiusM);
        return spawnInFlight(emptyWorld(), withoutFirstStage(rocket, sim), id, { r: { x: 0, y: radiusM }, v: { x: -direction * speedMS, y: 0 } }, direction > 0 ? Math.PI : 0, sim, true).world;
      },
    },
    {
      id: `landed-${id}`,
      name: `Landed on ${id[0]!.toUpperCase()}${id.slice(1)}`,
      description:
        id === 'vesper'
          ? "A capsule with a parachute standing on Vesper's ground."
          : id === 'ember'
            ? "The whole rocket standing on Ember's night side (longitude 180° from the point facing Halcyon): safe from the day side's heat."
            : 'The whole rocket standing on the ground, fueled.',
      build: (sim, rocket) => {
        const body = getBody(sim.bodies, id);
        if (id === 'vesper') return spawnLanded(emptyWorld(), blueprintFromStack('Capsule with parachute', [{ id: 'chute', partId: 'parachute' }, { id: 'capsule', partId: 'capsule' }]), id, 0, sim).world;
        if (id === 'ember') {
          const toStar = bodyStateAt(body, 0).r;
          const noonRad = longitudeAt(body, { x: -toStar.x, y: -toStar.y }, 0);
          return spawnLanded(emptyWorld(), rocket, id, noonRad + Math.PI, sim).world;
        }
        return spawnLanded(emptyWorld(), rocket, id, Math.PI / 2, sim).world;
      },
    },
  ]);
}

/**
 * Milestone N: the "Interstellar" dev group. The trip toward Cinder and Gloam, all under 1% of light's speed (2,000 km/s,
 * about 0.0067c), so Milestone R's relativity will not change them.
 */
function interstellarScenarios(): Scenario[] {
  const CRUISE_MS = 2e6;
  /** From Halcyon toward Cinder (unit vector), and Cinder's place, read from the data. */
  const route = (sim: SimContext) => {
    const cinder = bodyRootStateAt(sim.bodies, 'cinder', 0).r;
    const d = Math.hypot(cinder.x, cinder.y);
    return { cinder, dir: { x: cinder.x / d, y: cinder.y / d } };
  };
  const heading = (dir: { x: number; y: number }) => Math.atan2(dir.y, dir.x);
  return [
    {
      id: 'interstellar-leaving',
      name: "Leaving Halcyon's system",
      description: "First stage gone, just inside the edge of Halcyon's system (2×10¹² m), outbound toward Cinder at 2,000 km/s: the sphere change comes in about 15 minutes.",
      build: (sim, rocket) => {
        const { dir } = route(sim);
        const edgeM = getBody(sim.bodies, 'halcyon').soiRadiusM - CRUISE_MS * 900;
        // A little to the side of the line from Halcyon (as a real departure is), not straight out from its centre.
        const r = { x: dir.x * edgeM - dir.y * 2e10, y: dir.y * edgeM + dir.x * 2e10 };
        return spawnInFlight(emptyWorld(), withoutFirstStage(rocket, sim), 'halcyon', { r, v: { x: dir.x * CRUISE_MS, y: dir.y * CRUISE_MS } }, heading(dir), sim).world;
      },
    },
    {
      id: 'interstellar-between',
      name: 'Between the stars',
      description: 'First stage gone, halfway to Cinder and coasting toward it at 2,000 km/s (0.0067c). Warp up to 100,000,000×; Cinder\'s system is about 100 game years ahead (31 Earth years).',
      build: (sim, rocket) => {
        const { cinder, dir } = route(sim);
        // Aimed 2×10¹⁰ m to the side of Cinder, as on arrival: the path enters its system and swings past the star.
        const r = { x: cinder.x / 2 - dir.y * 2e10, y: cinder.y / 2 + dir.x * 2e10 };
        return spawnInFlight(emptyWorld(), withoutFirstStage(rocket, sim), 'neighborhood', { r, v: { x: dir.x * CRUISE_MS, y: dir.y * CRUISE_MS } }, heading(dir), sim).world;
      },
    },
    {
      id: 'interstellar-arriving',
      name: 'Arriving at Cinder',
      description: "First stage gone, just outside Cinder's system and coming in at 2,000 km/s, aimed a little to one side of the star: it enters the system in about 10 minutes.",
      build: (sim, rocket) => {
        const { cinder, dir } = route(sim);
        const outM = getBody(sim.bodies, 'cinder').soiRadiusM + CRUISE_MS * 600;
        // Aimed 2×10¹⁰ m to the side, so the path swings past Cinder rather than into it.
        const side = { x: -dir.y * 2e10, y: dir.x * 2e10 };
        const r = { x: cinder.x - dir.x * outM + side.x, y: cinder.y - dir.y * outM + side.y };
        return spawnInFlight(emptyWorld(), withoutFirstStage(rocket, sim), 'neighborhood', { r, v: { x: dir.x * CRUISE_MS, y: dir.y * CRUISE_MS } }, heading(dir), sim).world;
      },
    },
    {
      id: 'orbit-gloam',
      name: 'Low orbit at Gloam',
      description: 'First stage gone, in a circular orbit just above Gloam\'s air, flying with its spin.',
      build: (sim, rocket) => {
        const body = getBody(sim.bodies, 'gloam');
        const radiusM = body.radiusM + lowOrbitAltitudeM(body.radiusM, body.atmosphere?.topAltitudeM ?? 0);
        const direction = Math.sign(body.rotationRateRadS) || 1;
        const speedMS = Math.sqrt(body.mu / radiusM);
        return spawnInFlight(emptyWorld(), withoutFirstStage(rocket, sim), 'gloam', { r: { x: 0, y: radiusM }, v: { x: -direction * speedMS, y: 0 } }, direction > 0 ? Math.PI : 0, sim, true).world;
      },
    },
    {
      id: 'landed-gloam',
      name: 'Landed on Gloam',
      description: 'The whole rocket standing in the Sunward Basin, under Cinder at noon (Gloam always shows Cinder the same face).',
      build: (sim, rocket) => {
        const body = getBody(sim.bodies, 'gloam');
        const toStar = bodyStateAt(body, 0).r;
        const noonRad = longitudeAt(body, { x: -toStar.x, y: -toStar.y }, 0);
        return spawnLanded(emptyWorld(), rocket, 'gloam', noonRad, sim).world;
      },
    },
  ];
}

/**
 * Milestone R: the "Relativity" dev group, all with infinite propellant. The ship is a Fusion Torch of about 150 t (just over 1 g at
 * full thrust) with enough radiators for its waste heat, out, and its engine hot.
 */
function relativityScenarios(): Scenario[] {
  const C = SPEED_OF_LIGHT_MS;
  const torch = (sim: SimContext, options: { readonly whipple?: boolean } = {}): Blueprint => {
    const blueprint = staged(
      blueprintFromStack('Light Chaser', [
        ...(options.whipple ? [{ id: 'whipple', partId: 'whipple-shield' }] : []),
        { id: 'capsule', partId: 'capsule' },
        { id: 'ballast', partId: 'tank', params: { diameterM: 4, lengthM: 8.5 } },
        { id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } },
        { id: 'engine', partId: 'fusion-torch' },
      ]),
      sim.catalog,
    );
    const wasteW = sim.catalog.parts['fusion-torch']?.engine?.fusion?.wasteW ?? 0;
    const count = Math.ceil(wasteW / (sim.catalog.parts['radiator']?.radiator?.rejectW ?? Infinity));
    const radiators = Array.from({ length: count }, (_, index) => ({
      id: `radiator-${index}`,
      partId: 'radiator',
      attachedTo: { instanceId: 'tank', node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: 0.4 + Math.floor(index / 2) * 0.8 },
    }));
    return { ...blueprint, parts: [...blueprint.parts, ...radiators] };
  };
  /** The torch ship flying at `r`, `v` round `bodyId`, pointing at `headingRad`: radiators out, engine hot, infinite propellant. */
  const torchAt = (sim: SimContext, bodyId: string, state: { r: { x: number; y: number }; v: { x: number; y: number } }, headingRad: number, options: { readonly whipple?: boolean } = {}): WorldState => {
    const blueprint = torch(sim, options);
    const world = spawnInFlight(emptyWorld(), blueprint, bodyId, state, headingRad, sim).world;
    const vessel = world.vessels[0]!;
    const panels = Object.fromEntries(blueprint.parts.filter((part) => part.partId === 'radiator').map((part) => [part.id, { out: true, atS: -1000 }]));
    return {
      ...world,
      rules: { ...world.rules, infinitePropellant: true as const },
      vessels: [{ ...vessel, panels, fusion: { engine: { status: 'hot' as const, litAtS: -1000, share: 1 } } }],
    };
  };
  /** The engine lit (its stage fired) and the 1 g flip and burn to Gloam set, as the player would from the burn program panel. */
  const flyingToGloam = (world: WorldState, sim: SimContext): WorldState => {
    const lit = applyCommand(world, { type: 'stage' }, sim).world;
    return applyCommand(lit, { type: 'setBurnProgram', program: { kind: 'flipBurn', bodyId: 'gloam', accelMS2: G0_MS2 } }, sim).world;
  };
  /** From Halcyon toward Cinder (unit vector), Cinder's place, and a point `fromCinderM` short of Cinder on that line. */
  const route = (sim: SimContext, fromCinderM: number) => {
    const cinder = bodyRootStateAt(sim.bodies, 'cinder', 0).r;
    const d = Math.hypot(cinder.x, cinder.y);
    const dir = { x: cinder.x / d, y: cinder.y / d };
    return { dir, at: { x: cinder.x - dir.x * fromCinderM, y: cinder.y - dir.y * fromCinderM }, heading: Math.atan2(dir.y, dir.x) };
  };
  const along = (dir: { x: number; y: number }, speedMS: number) => ({ x: dir.x * speedMS, y: dir.y * speedMS });
  return [
    {
      id: 'relativity-gloam',
      name: '1 g to Gloam',
      description:
        "A Fusion Torch ship (infinite propellant) in a 400 km Cradle orbit with the 1 g flip and burn to Gloam set: about 1.3 years of ship time and 1.4 of home time. Warp up and watch the ship and home clocks part above 1% of c.",
      build: (sim) => {
        const body = getBody(sim.bodies, 'cradle');
        const radiusM = body.radiusM + 400_000;
        const world = torchAt(sim, 'cradle', { r: { x: 0, y: radiusM }, v: { x: -Math.sqrt(body.mu / radiusM), y: 0 } }, Math.PI);
        return flyingToGloam(world, sim);
      },
    },
    {
      id: 'relativity-crossing',
      name: 'Crossing 1% of c',
      description: 'The torch ship between the stars, a quarter of the way to Cinder, at 0.99% of c and burning at 1 g toward Gloam: it passes 1% of c in under an hour, when the clocks start to part.',
      build: (sim) => {
        const { dir, at, heading } = route(sim, 3e15);
        return flyingToGloam(torchAt(sim, 'neighborhood', { r: at, v: along(dir, 0.0099 * C) }, heading), sim);
      },
    },
    {
      id: 'relativity-coasting',
      name: 'Coasting at half c',
      description: "The torch ship, with a Whipple Shield on its nose, coasting at half the speed of light toward Cinder, halfway there, engine off: γ is 1.155, so the ship's clock runs 13% slow, the HUD shows the distance seen from the ship, and the stars crowd ahead, blue, and fade behind, red.",
      build: (sim) => {
        const { dir, at, heading } = route(sim, 2e15);
        // Aimed 2×10¹⁰ m to the side of Cinder, so the path swings past the star rather than into it.
        const r = { x: at.x - dir.y * 2e10, y: at.y + dir.x * 2e10 };
        // Milestone I: a Whipple Shield on the nose, so the dust between the stars wears the shield, not the capsule.
        return torchAt(sim, 'neighborhood', { r, v: along(dir, 0.5 * C) }, heading, { whipple: true });
      },
    },
    {
      id: 'relativity-braking',
      name: 'Braking into Cinder',
      description: "The torch ship, with a Whipple Shield on its nose, at 0.3c, turned round and braking toward Cinder's system on the 1 g flip and burn to Gloam: it slows to the arrival point just inside Cinder's sphere in about four and a half months of ship time, then flies on to an orbit of Gloam.",
      build: (sim) => {
        // Where the braking burn (at the planner's share of the push) is at 0.3c: c²/a·(cosh φ − 1) short of the arrival point.
        const brakeMS2 = REL_PROFILE_SHARE * G0_MS2;
        const shortM = ((C * C) / brakeMS2) * (Math.cosh(Math.atanh(0.3)) - 1);
        const { dir, at, heading } = route(sim, shortM + REL_ARRIVAL_SHARE * getBody(sim.bodies, 'cinder').soiRadiusM);
        // Milestone I: a Whipple Shield on the nose, for any coast with the nose ahead (braking, the running drive leads).
        return flyingToGloam(torchAt(sim, 'neighborhood', { r: at, v: along(dir, 0.3 * C) }, heading + Math.PI, { whipple: true }), sim);
      },
    },
  ];
}

/**
 * Milestone A (A11): when the "Beam-core to Cinder" scenario starts (home time, s). Gloam goes round Cinder in 2.67 days, so
 * whether the flip and burn ends at Gloam or stops short (as Milestone R's open point describes) depends on where Gloam is when the
 * ship reaches its arrival point. From a start at 0 the flown trip arrives after 1.4148 years of home time with Gloam 17° from the
 * near side, so 0 serves; `antimatterScenarios.test.ts` flies it and checks. Milestone I: the far side no longer matters (the
 * program waits at its staging point for Gloam), and the test flies on into Gloam's orbit.
 */
export const BEAM_CORE_START_S = 0;

/**
 * Milestone A (A11): the "Antimatter" dev group, all on real propellant (none has infinite propellant).
 */
function antimatterScenarios(): Scenario[] {
  const inCradleOrbit = (sim: SimContext, blueprint: Blueprint, timeS = 0): WorldState => {
    const cradle = getBody(sim.bodies, 'cradle');
    const radiusM = cradle.radiusM + 400_000;
    return spawnInFlight({ ...emptyWorld(), timeS }, blueprint, 'cradle', { r: { x: 0, y: radiusM }, v: { x: -Math.sqrt(cradle.mu / radiusM), y: 0 } }, Math.PI, sim).world;
  };
  /** Every tank and trap as given (full when `fill` is true, else as spawned), radiators out, a fusion drive hot when there is one. */
  const ready = (world: WorldState, blueprint: Blueprint, sim: SimContext, options: { fill?: boolean; hot?: boolean; propellant?: Record<string, number> } = {}): WorldState => {
    const vessel = world.vessels[0]!;
    const assembly = vesselAssembly(vessel, sim.catalog);
    const full = options.fill ? Object.fromEntries(assembly.allParts.filter((part) => part.propellantCapacityKg > 0).map((part) => [part.instanceId, part.propellantCapacityKg])) : {};
    const panels = Object.fromEntries(blueprint.parts.filter((part) => part.partId === 'radiator').map((part) => [part.id, { out: true, atS: world.timeS - 1000 }]));
    return {
      ...world,
      vessels: [
        {
          ...vessel,
          propellant: { ...vessel.propellant, ...full, ...options.propellant },
          panels,
          ...(options.hot ? { fusion: { engine: { status: 'hot' as const, litAtS: world.timeS - 1000, share: 1 } } } : {}),
        },
      ],
    };
  };
  /** Radiators in mirrored pairs up the sides of the named parts, `perPart` pairs to each, so the ship stays balanced. */
  const radiatorPairs = (count: number, on: readonly string[], perPart: number, firstM: number, stepM: number) =>
    Array.from({ length: 2 * Math.ceil(count / 2) }, (_, index) => {
      const pair = Math.floor(index / 2);
      return {
        id: `radiator-${index}`,
        partId: 'radiator',
        attachedTo: { instanceId: on[Math.min(on.length - 1, Math.floor(pair / perPart))]!, node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: firstM + (pair % perPart) * stepM },
      };
    });
  const lit = (world: WorldState, sim: SimContext, bodyId: string, accelMS2: number): WorldState => {
    const staged1 = applyCommand(world, { type: 'stage' }, sim).world;
    return applyCommand(staged1, { type: 'setBurnProgram', program: { kind: 'flipBurn', bodyId, accelMS2 } }, sim).world;
  };
  return [
    {
      id: 'antimatter-station',
      name: 'Production station',
      description:
        'A station in a 400 km Cradle orbit with a Ring IV (1 g a day), two Fusion Power Plants on deuterium, two empty Penning Trap IIs and 18 radiators out. Everything is switched off: open a plant and the ring from the part menu (right click) and switch them on, then warp and watch the traps fill.',
      build: (sim) => {
        const blueprint = staged(
          blueprintFromStack('Antimatter Works', [
            { id: 'core', partId: 'probe-core' },
            { id: 'pack', partId: 'battery-pack' },
            { id: 'trap-0', partId: 'penning-trap-2' },
            { id: 'trap-1', partId: 'penning-trap-2' },
            { id: 'ring', partId: 'accelerator-ring-4' },
            { id: 'plant-0', partId: 'fusion-power-plant' },
            { id: 'plant-1', partId: 'fusion-power-plant' },
            { id: 'fuel-0', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 } },
            { id: 'fuel-1', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 } },
          ]),
          sim.catalog,
        );
        const withRadiators = { ...blueprint, parts: [...blueprint.parts, ...radiatorPairs(18, ['fuel-0', 'fuel-1'], 5, 0.8, 1.7)] };
        const world = inCradleOrbit(sim, withRadiators);
        return ready(world, withRadiators, sim, { propellant: { 'trap-0': 0, 'trap-1': 0 } });
      },
    },
    {
      id: 'antimatter-beam-core',
      name: 'Beam-core to Cinder',
      description:
        "The reference beam-core ship (96 t dry, 784 t full: 344 t of antimatter in two Trap IIIs and as much deuterium, and a Whipple Shield on the nose against the dust) in a 400 km Cradle orbit, on real propellant, with the 1 g flip and burn to Gloam set. Warp up: about 1.33 years of ship time and 1.41 of home time to Cinder's system, at up to 0.55c. In Cinder's system it stops near Gloam's orbit, waits for Gloam to come round to its side, and then flies in to orbit it.",
      build: (sim) => {
        const blueprint = beamCoreShip(sim, { whipple: true });
        const world = ready(inCradleOrbit(sim, blueprint, BEAM_CORE_START_S), blueprint, sim, { fill: true, hot: true });
        return lit(world, sim, 'gloam', G0_MS2);
      },
    },
    {
      id: 'antimatter-catalyzed-rust',
      name: 'Catalyzed fusion to Rust',
      description:
        'A Catalyzed Fusion Drive ship in a 400 km Cradle orbit on real propellant: deuterium in two cryo tanks, a Penning Trap I of catalyst, a fission reactor to keep the trap powered and 8 radiators out. The flip and burn to Rust at 0.1 g is set: about three days to Rust, with propellant to spare.',
      build: (sim) => {
        const blueprint = staged(
          blueprintFromStack('Catalyst', [
            { id: 'capsule', partId: 'capsule' },
            { id: 'pack', partId: 'battery-pack' },
            { id: 'reactor', partId: 'reactor' },
            { id: 'trap', partId: 'penning-trap-1' },
            { id: 'fuel-0', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 } },
            { id: 'fuel-1', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 } },
            { id: 'engine', partId: 'catalyzed-fusion-drive' },
          ]),
          sim.catalog,
        );
        const withRadiators = { ...blueprint, parts: [...blueprint.parts, ...radiatorPairs(8, ['fuel-0'], 4, 1.5, 2)] };
        const world = ready(inCradleOrbit(sim, withRadiators), withRadiators, sim, { fill: true, hot: true });
        return lit(world, sim, 'rust', 0.1 * G0_MS2);
      },
    },
    {
      id: 'antimatter-trap-power',
      name: 'Trap losing power',
      description:
        'A probe in a 400 km Cradle orbit holding 1 g of antimatter in a Penning Trap II, with no way to make power and about four minutes of charge left. Watch the warning, then the blast (1 km across): it is a dev scenario for the blast, its sound and its message.',
      build: (sim) => {
        const blueprint = blueprintFromStack('Last Minutes', [
          { id: 'core', partId: 'probe-core' },
          { id: 'pack', partId: 'battery-pack' },
          { id: 'trap', partId: 'penning-trap-2' },
        ]);
        const world = ready(inCradleOrbit(sim, blueprint), blueprint, sim, { propellant: { trap: 1e-3 } });
        const vessel = { ...world.vessels[0]!, sasMode: 'off' as const };
        const drawW = powerReadout(vessel, world.timeS, sim)?.drawW ?? 0;
        return { ...world, vessels: [{ ...vessel, chargeJ: drawW * 240 }] };
      },
    },
  ];
}

/** A probe on a circular orbit (Milestone 9): over the sunlit side of its world, or the dark side; `phaseRad` turns it further round. */
function probeScenario(sim: SimContext, extras: readonly string[], bodyId: string, altitudeM: number, side: 'sun' | 'shadow', phaseRad = 0, world: WorldState = emptyWorld()): WorldState {
  const body = getBody(sim.bodies, bodyId);
  const toSun = bodyRootStateAt(sim.bodies, bodyId, world.timeS).r;
  const towardSun = Math.atan2(-toSun.y, -toSun.x);
  const phase = towardSun + (side === 'shadow' ? Math.PI : 0) + phaseRad;
  const radiusM = body.radiusM + altitudeM;
  const speedMS = Math.sqrt(body.mu / radiusM);
  return spawnInFlight(world, probeDesign(sim, extras), bodyId, { r: { x: radiusM * Math.cos(phase), y: radiusM * Math.sin(phase) }, v: { x: -speedMS * Math.sin(phase), y: speedMS * Math.cos(phase) } }, phase + Math.PI / 2, sim).world;
}

/**
 * Milestone T (T10): the "Other targets" dev group: the Twins, Lantern (the pulsar) and the Maw (the black hole). Each flies the
 * dev rocket with its first stage gone; the numbers in the descriptions are checked in `otherTargetScenarios.test.ts`.
 */
function otherTargetScenarios(): Scenario[] {
  const CRUISE_MS = 2e6;
  /** A circular orbit `radiusM` from the centre of `bodyId`, flying counterclockwise from the +x side. */
  const circle = (sim: SimContext, rocket: Blueprint, bodyId: string, radiusM: number): WorldState => {
    const body = getBody(sim.bodies, bodyId);
    const speedMS = Math.sqrt(body.mu / radiusM);
    return spawnInFlight(emptyWorld(), withoutFirstStage(rocket, sim), bodyId, { r: { x: radiusM, y: 0 }, v: { x: 0, y: speedMS } }, Math.PI / 2, sim).world;
  };
  const horizonM = (sim: SimContext): number => schwarzschildRadiusM(getBody(sim.bodies, 'maw').mu);
  return [
    {
      id: 'twins-arriving',
      name: 'Arriving at the Twins',
      description:
        "First stage gone, just outside the Twins' system (Kindle, the white star, with orange Spark round it) and coming in at 2,000 km/s from Halcyon's side, aimed 5×10¹⁰ m to one side of Kindle: it enters the system in about 13 minutes. Tinder circles Kindle; Soot circles Spark.",
      build: (sim, rocket) => {
        const kindle = bodyRootStateAt(sim.bodies, 'kindle', 0).r;
        const d = Math.hypot(kindle.x, kindle.y);
        const dir = { x: kindle.x / d, y: kindle.y / d };
        const outM = getBody(sim.bodies, 'kindle').soiRadiusM + CRUISE_MS * 600;
        const r = { x: kindle.x - dir.x * outM - dir.y * 5e10, y: kindle.y - dir.y * outM + dir.x * 5e10 };
        return spawnInFlight(emptyWorld(), withoutFirstStage(rocket, sim), 'neighborhood', { r, v: { x: dir.x * CRUISE_MS, y: dir.y * CRUISE_MS } }, Math.atan2(dir.y, dir.x), sim).world;
      },
    },
    {
      id: 'lantern-orbit',
      name: 'Orbit round Lantern',
      description:
        "First stage gone, in a circular orbit 20,000 km from Lantern (a 10 km neutron star): one turn every 7 minutes at about 305 km/s. This far out the beams' heat stays below every part's limit, even over years of warp. Lantern's pull and the speed slow the ship's clock against home, by about 0.13 s each day: compare ship time with home time as you warp up.",
      build: (sim, rocket) => circle(sim, rocket, 'lantern', 20_000_000),
    },
    {
      id: 'lantern-beam',
      name: "In Lantern's beam",
      description:
        "First stage gone, in a circular orbit 6,000 km from Lantern, where its beams are too strong for the rocket: each beam sweeps over the ship twice a second and heats every part, and the Decoupler is the first to give. Warp up to the on-rails speeds and the warp stops for the heat, about 9 minutes in, before a part is lost; at the slower warps nothing stops it. Raise the orbit to get away.",
      build: (sim, rocket) => circle(sim, rocket, 'lantern', 6_000_000),
    },
    {
      id: 'maw-orbit',
      name: 'Tight orbit round the Maw',
      description:
        "First stage gone, in a circular orbit at twice the Maw's horizon radius (5.9 million km from its center): about 45% of the speed of light as the HUD shows it, one turn in about 4 minutes. Here the ship's clock runs slow: 1 day aboard is about 1.58 days at home. The disk is drawn only (no heat, no drag).",
      build: (sim, rocket) => circle(sim, rocket, 'maw', 2 * horizonM(sim)),
    },
    {
      id: 'maw-falling',
      name: 'Falling into the Maw',
      description:
        "First stage gone, at rest three horizon radii from the Maw's center and falling straight in. No engine can save it: about 73 seconds of home time later (some 50 seconds on its own clock) it crosses the event horizon and is lost. The loss message shows both clocks.",
      build: (sim, rocket) =>
        spawnInFlight(emptyWorld(), withoutFirstStage(rocket, sim), 'maw', { r: { x: 3 * horizonM(sim), y: 0 }, v: { x: 0, y: 0 } }, Math.PI, sim).world,
    },
  ];
}

export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'pad',
    name: 'On the pad',
    description: 'The rocket on the launch pad, fueled and ready.',
    build: (sim, rocket) => spawnOnPad(emptyWorld(), rocket, sim.bodies.homeId, sim).world,
  },
  {
    id: 'low-orbit',
    name: 'Low orbit',
    description: 'First stage gone, in a circular orbit 80 km up, flying east.',
    build: (sim, rocket) => {
      const body = rootBody(sim);
      const radiusM = body.radiusM + 80_000;
      const speedMS = Math.sqrt(body.mu / radiusM);
      // Over the launch site's starting position, moving the way the body spins.
      const direction = Math.sign(body.rotationRateRadS) || 1;
      return spawnInFlight(
        emptyWorld(),
        withoutFirstStage(rocket, sim),
        body.id,
        { r: { x: 0, y: radiusM }, v: { x: -direction * speedMS, y: 0 } },
        direction > 0 ? Math.PI : 0,
        sim,
        true,
      ).world;
    },
  },
  {
    id: 'instruments',
    name: 'Instruments, career, 12 km up',
    description: 'A career rocket carrying a thermometer, a barometer, a magnetometer and a seismometer, 12 km up and slow. Try each Run button here and higher up.',
    build: (sim, rocket) => {
      const body = rootBody(sim);
      const placed = withStoredPlaces(rocket, sim.catalog);
      const capsule = placed.parts.find((part) => sim.catalog.parts[part.partId]?.command)!;
      const fitted: Blueprint = {
        ...placed,
        parts: [
          ...placed.parts,
          ...['thermometer', 'barometer', 'magnetometer', 'seismometer'].map((partId) => ({
            id: `${partId}-1`,
            partId,
            attachedTo: { instanceId: capsule.id, node: 'overlay' as const },
            place: { ...capsule.place!, x: capsule.place!.x, y: capsule.place!.y },
          })),
        ],
      };
      const world = { ...emptyWorld(), career: newCareer(sim.catalog) };
      return spawnInFlight(world, fitted, body.id, { r: { x: 0, y: body.radiusM + 12_000 }, v: { x: -40, y: 0 } }, Math.PI / 2, sim).world;
    },
  },
  {
    id: 'falling',
    name: 'Falling from 3 km',
    description: 'First stage gone, 3 km above the launch site with no speed over the ground.',
    build: (sim, rocket) => {
      const body = rootBody(sim);
      const longitudeRad = body.launchSite?.longitudeRad ?? Math.PI / 2;
      const state = surfaceStateAt(body, longitudeRad, 0, 3000);
      return spawnInFlight(emptyWorld(), withoutFirstStage(rocket, sim), body.id, state, longitudeRad, sim, true)
        .world;
    },
  },
  {
    id: 'reentry',
    name: 'Re-entry',
    description: 'A capsule with a heat shield coming in at 2.3 km/s, 40 km above Cradle: for checking the re-entry flames.',
    build: (sim) => {
      const body = rootBody(sim);
      const longitudeRad = (body.launchSite?.longitudeRad ?? Math.PI / 2) - 0.3;
      const state = surfaceStateAt(body, longitudeRad, 0, 40_000);
      const r = Math.hypot(state.r.x, state.r.y);
      const up = { x: state.r.x / r, y: state.r.y / r };
      const east = { x: -up.y, y: up.x };
      const v = { x: state.v.x + east.x * 2200 - up.x * 600, y: state.v.y + east.y * 2200 - up.y * 600 };
      const capsule = blueprintFromStack('Re-entry capsule', [
        { id: 'chute', partId: 'parachute' },
        { id: 'capsule', partId: 'capsule' },
        { id: 'shield', partId: 'heat-shield' },
      ]);
      // Nose pointing back along the motion: the heat shield leads.
      return spawnInFlight(emptyWorld(), capsule, body.id, { r: state.r, v }, Math.atan2(-v.y, -v.x), sim).world;
    },
  },
  {
    id: 'transfer',
    name: 'On the way to the moon',
    description: 'First stage gone, just after the burn that sends it out to meet the first moon.',
    build: (sim, rocket) => {
      const body = rootBody(sim);
      const moon = getBody(sim.bodies, body.childIds[0] ?? body.id);
      if (!moon.orbit) return spawnOnPad(emptyWorld(), rocket, body.id, sim).world;
      // Half an ellipse from 80 km up out to the moon's distance, leaving from the
      // point opposite where the moon will be when the vessel gets there.
      const r1 = body.radiusM + 80_000;
      const r2 = Math.hypot(moon.orbit.epochState.r.x, moon.orbit.epochState.r.y);
      const a = (r1 + r2) / 2;
      const speedMS = Math.sqrt(body.mu * (2 / r1 - 1 / a));
      const halfS = Math.PI * Math.sqrt(a ** 3 / body.mu);
      const direction = Math.sign(moon.rotationRateRadS) || 1;
      const moonStart = Math.atan2(moon.orbit.epochState.r.y, moon.orbit.epochState.r.x);
      const departure = moonStart + (direction * 2 * Math.PI * halfS) / moon.orbit.periodS + Math.PI;
      const heading = departure + (direction * Math.PI) / 2;
      return spawnInFlight(
        emptyWorld(),
        withoutFirstStage(rocket, sim),
        body.id,
        {
          r: { x: r1 * Math.cos(departure), y: r1 * Math.sin(departure) },
          v: { x: speedMS * Math.cos(heading), y: speedMS * Math.sin(heading) },
        },
        heading,
        sim,
        true,
      ).world;
    },
  },
  {
    id: 'gimbal-pad',
    name: 'Gimbal rocket on the pad',
    description: 'A small rocket on a Gimbal Engine, with a Vacuum Engine and a Lander Engine stage on top, to see the engine shapes and the nozzle swing.',
    build: (sim) => {
      const rocket = blueprintFromStack('Gimbal test', [
        { id: 'capsule', partId: 'capsule' },
        { id: 'tank-c', partId: 'tank', params: { diameterM: 1.25, lengthM: 1 } },
        { id: 'engine-l', partId: 'engine-l' },
        { id: 'dec-1', partId: 'decoupler' },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
        { id: 'engine', partId: 'engine-g' },
      ]);
      return spawnOnPad(emptyWorld(), rocket, sim.bodies.homeId, sim).world;
    },
  },
  {
    id: 'career-pad',
    name: 'Career: first hop',
    description: 'A new career with the biggest rocket the first launchpad takes, on the pad.',
    build: (sim) => {
      const sounder = blueprintFromStack('Sounder', [
        { id: 'chute', partId: 'parachute' },
        { id: 'capsule', partId: 'capsule' },
        { id: 'tank', partId: 'tank', params: { diameterM: 1, lengthM: 1.25 } },
        { id: 'engine', partId: 'engine-a' },
      ]);
      return spawnOnPad({ ...emptyWorld(), career: newCareer(sim.catalog) }, sounder, sim.bodies.homeId, sim).world;
    },
  },
  {
    id: 'career-late',
    name: 'Career: after a flyby',
    description: 'A career just after its Lumen flyby: everything researched but Side boosters, Landing legs and the antimatter branch, with science to buy the first two, and the 30 t launchpad.',
    build: (sim, rocket) => {
      const fresh = newCareer(sim.catalog);
      // Milestone A: the antimatter branch comes after Fusion and is not part of this early career, so the scenario stays as it was.
      const antimatterBranch = new Set(sim.catalog.tech.filter((node) => isAntimatterNode(node.id, sim.catalog.tech)).map((node) => node.id));
      const career = {
        ...fresh,
        funds: 200_000,
        science: 200,
        researched: sim.catalog.tech.map((node) => node.id).filter((id) => id !== 'sideBoosters' && id !== 'landingLegs' && !antimatterBranch.has(id)),
        milestones: [...fresh.milestones, 'reach10km' as const, 'reachSpace' as const, 'returnFromSpace' as const, 'orbit' as const, 'lumenFlyby' as const],
        launchpadLevel: 3,
      };
      return spawnOnPad({ ...emptyWorld(), career }, rocket, sim.bodies.homeId, sim).world;
    },
  },
  {
    id: 'side-parts',
    name: 'Side parts',
    description: 'A rocket with one booster on its left only and a landing leg on its right, on the pad: checks side parts sit where the sim has them.',
    build: (sim) => {
      const lopsided: Blueprint = {
        formatVersion: 5,
        name: 'Lopsided',
        parts: [
          { id: 'capsule', partId: 'capsule', attachedTo: null },
          { id: 'core', partId: 'tank', params: { diameterM: 1.25, lengthM: 4 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
          { id: 'engine', partId: 'engine-a', attachedTo: { instanceId: 'core', node: 'bottom' } },
          { id: 'rd', partId: 'radial-decoupler', attachedTo: { instanceId: 'core', node: 'left', alongM: 2 } },
          { id: 'booster', partId: 'tank', params: { diameterM: 1, lengthM: 3 }, attachedTo: { instanceId: 'rd', node: 'left' } },
          { id: 'booster-engine', partId: 'engine-a', attachedTo: { instanceId: 'booster', node: 'bottom' } },
          { id: 'cone', partId: 'nose-cone', attachedTo: { instanceId: 'booster', node: 'top' } },
          { id: 'leg', partId: 'landing-leg', attachedTo: { instanceId: 'core', node: 'right', alongM: 3.9 } },
        ],
      };
      return spawnOnPad(emptyWorld(), lopsided, sim.bodies.homeId, sim).world;
    },
  },
  {
    id: 'lumen-legs',
    name: 'Legs over Lumen',
    description: 'A lander with landing legs, stowed, 3 km above Lumen and falling slowly: for deploying the legs (G) and landing on them.',
    build: (sim) => {
      const lander: Blueprint = {
        formatVersion: 5,
        name: 'Legged lander',
        parts: [
          { id: 'capsule', partId: 'capsule', attachedTo: null },
          { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
          { id: 'engine', partId: 'engine-a', params: { thrustLimit: 0.1 }, attachedTo: { instanceId: 'tank', node: 'bottom' } },
          { id: 'leg-l', partId: 'landing-leg', mirror: 'leg-r', attachedTo: { instanceId: 'tank', node: 'left', alongM: 2 } },
          { id: 'leg-r', partId: 'landing-leg', mirror: 'leg-l', attachedTo: { instanceId: 'tank', node: 'right', alongM: 2 } },
        ],
      };
      const lumen = getBody(sim.bodies, 'lumen');
      const longitudeRad = 0.3;
      const state = surfaceStateAt(lumen, longitudeRad, 0, 3000);
      const radiusM = Math.hypot(state.r.x, state.r.y);
      const up = { x: state.r.x / radiusM, y: state.r.y / radiusM };
      const falling = { r: state.r, v: { x: state.v.x - 20 * up.x, y: state.v.y - 20 * up.y } };
      const world = spawnInFlight(emptyWorld(), lander, 'lumen', falling, Math.atan2(state.r.y, state.r.x), sim).world;
      return { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, legs: { deployed: false, changedAtS: null } })) };
    },
  },
  {
    id: 'rendezvous',
    name: 'Two vessels in orbit',
    description: 'Flying one vessel 80 km up, with another 2 km ahead of it in the same orbit: for targets and for meeting it.',
    build: (sim, rocket) => {
      const body = rootBody(sim);
      const radiusM = body.radiusM + 80_000;
      const speedMS = Math.sqrt(body.mu / radiusM);
      const direction = Math.sign(body.rotationRateRadS) || 1;
      const upper = withoutFirstStage(rocket, sim);
      const at = (aheadM: number) => {
        const angle = Math.PI / 2 + (direction * aheadM) / radiusM;
        const heading = angle + (direction * Math.PI) / 2;
        return {
          state: { r: { x: radiusM * Math.cos(angle), y: radiusM * Math.sin(angle) }, v: { x: speedMS * Math.cos(heading), y: speedMS * Math.sin(heading) } },
          heading,
        };
      };
      const ahead = at(2000);
      const behind = at(0);
      const first = spawnInFlight(emptyWorld(), { ...upper, name: `${upper.name} (target)` }, body.id, ahead.state, ahead.heading, sim, true).world;
      return spawnInFlight(first, upper, body.id, behind.state, behind.heading, sim, true).world;
    },
  },
  {
    id: 'rcs-pair',
    name: 'RCS near a vessel',
    description: 'A small craft with RCS blocks and two tanks 80 km up, 200 m behind another vessel in the same orbit: for the arrow keys and the last meters.',
    build: (sim, rocket) => {
      const body = rootBody(sim);
      const radiusM = body.radiusM + 80_000;
      const speedMS = Math.sqrt(body.mu / radiusM);
      const direction = Math.sign(body.rotationRateRadS) || 1;
      const at = (aheadM: number) => {
        const angle = Math.PI / 2 + (direction * aheadM) / radiusM;
        const heading = angle + (direction * Math.PI) / 2;
        return {
          state: { r: { x: radiusM * Math.cos(angle), y: radiusM * Math.sin(angle) }, v: { x: speedMS * Math.cos(heading), y: speedMS * Math.sin(heading) } },
          heading,
        };
      };
      const craft: Blueprint = {
        formatVersion: 5,
        name: 'RCS craft',
        parts: [
          { id: 'capsule', partId: 'capsule', attachedTo: null },
          { id: 'upper-tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 0.6 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
          { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'upper-tank', node: 'bottom' } },
          { id: 'engine', partId: 'engine-l', attachedTo: { instanceId: 'tank', node: 'bottom' } },
          { id: 'rcs-l', partId: 'rcs-block', mirror: 'rcs-r', attachedTo: { instanceId: 'tank', node: 'left', alongM: 1 } },
          { id: 'rcs-r', partId: 'rcs-block', mirror: 'rcs-l', attachedTo: { instanceId: 'tank', node: 'right', alongM: 1 } },
        ],
      };
      const ahead = at(200);
      const behind = at(0);
      const upper = withoutFirstStage(rocket, sim);
      const first = spawnInFlight(emptyWorld(), { ...upper, name: `${upper.name} (target)` }, body.id, ahead.state, ahead.heading, sim, true).world;
      return spawnInFlight(first, craft, body.id, behind.state, behind.heading, sim, true).world;
    },
  },
  {
    id: 'docked-pair',
    name: 'Docked nose to nose',
    description: 'Two RCS craft with docking ports, docked nose to nose 80 km up and flown as one: the second is turned end for end.',
    build: (sim) => {
      const body = rootBody(sim);
      const radiusM = body.radiusM + 80_000;
      const speedMS = Math.sqrt(body.mu / radiusM);
      const direction = Math.sign(body.rotationRateRadS) || 1;
      const angle = Math.PI / 2;
      const heading = angle + (direction * Math.PI) / 2;
      const state = { r: { x: radiusM * Math.cos(angle), y: radiusM * Math.sin(angle) }, v: { x: speedMS * Math.cos(heading), y: speedMS * Math.sin(heading) } };
      const craft = (name: string): Blueprint => ({
        formatVersion: 5,
        name,
        parts: [
          { id: 'capsule', partId: 'capsule', attachedTo: null },
          { id: 'port', partId: 'docking-port', attachedTo: { instanceId: 'capsule', node: 'top' } },
          { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
          { id: 'engine', partId: 'engine-l', attachedTo: { instanceId: 'tank', node: 'bottom' } },
          { id: 'rcs-l', partId: 'rcs-block', mirror: 'rcs-r', attachedTo: { instanceId: 'tank', node: 'left', alongM: 1 } },
          { id: 'rcs-r', partId: 'rcs-block', mirror: 'rcs-l', attachedTo: { instanceId: 'tank', node: 'right', alongM: 1 } },
        ],
      });
      const first = spawnInFlight(emptyWorld(), craft('Visitor'), body.id, state, heading, sim, false).world;
      const both = spawnInFlight(first, craft('Host'), body.id, state, heading, sim, false).world;
      return { ...both, vessels: [joinRecords(both.vessels[1]!, both.vessels[0]!, 'port', 'port')] };
    },
  },
  {
    id: 'bump',
    name: 'Docking approach',
    description: 'Two RCS craft with docking ports 80 km up, nose to nose, their ports 2 m apart and closing at 0.25 m/s: they dock. Hold ↑ to come in faster than 0.5 m/s and they bump instead.',
    build: (sim) => {
      const body = rootBody(sim);
      const radiusM = body.radiusM + 80_000;
      const speedMS = Math.sqrt(body.mu / radiusM);
      const direction = Math.sign(body.rotationRateRadS) || 1;
      const craft = (name: string): Blueprint => ({
        formatVersion: 5,
        name,
        parts: [
          { id: 'capsule', partId: 'capsule', attachedTo: null },
          { id: 'port', partId: 'docking-port', attachedTo: { instanceId: 'capsule', node: 'top' } },
          { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
          { id: 'engine', partId: 'engine-l', attachedTo: { instanceId: 'tank', node: 'bottom' } },
          { id: 'rcs-l', partId: 'rcs-block', mirror: 'rcs-r', attachedTo: { instanceId: 'tank', node: 'left', alongM: 1 } },
          { id: 'rcs-r', partId: 'rcs-block', mirror: 'rcs-l', attachedTo: { instanceId: 'tank', node: 'right', alongM: 1 } },
        ],
      });
      const at = (aheadM: number, extraMS: number) => {
        const angle = Math.PI / 2 + (direction * aheadM) / radiusM;
        const heading = angle + (direction * Math.PI) / 2;
        return {
          state: { r: { x: radiusM * Math.cos(angle), y: radiusM * Math.sin(angle) }, v: { x: (speedMS + extraMS) * Math.cos(heading), y: (speedMS + extraMS) * Math.sin(heading) } },
          heading,
        };
      };
      // The ports' faces 2 m apart: each craft's center of mass is 2.2 m behind its port.
      const ahead = at(6.4, 0);
      const behind = at(0, 0.25);
      const first = spawnInFlight(emptyWorld(), craft('Visitor'), body.id, ahead.state, ahead.heading + Math.PI, sim, false).world;
      return spawnInFlight(first, craft('Host'), body.id, behind.state, behind.heading, sim, false).world;
    },
  },
  {
    id: 'crowd',
    name: 'Many flights',
    description: 'The rocket on the pad, four landers falling nearby and eight vessels in orbit, for checking performance.',
    build: (sim, rocket) => {
      const body = rootBody(sim);
      const site = body.launchSite?.longitudeRad ?? Math.PI / 2;
      const direction = Math.sign(body.rotationRateRadS) || 1;
      const lander = withoutFirstStage(withoutFirstStage(rocket, sim), sim);
      let world = emptyWorld();
      for (let i = 0; i < 8; i += 1) {
        const radiusM = body.radiusM + 80_000 + i * 15_000;
        const speedMS = Math.sqrt(body.mu / radiusM);
        const at = site + (i * Math.PI) / 4;
        const heading = at + (direction * Math.PI) / 2;
        const state = {
          r: { x: radiusM * Math.cos(at), y: radiusM * Math.sin(at) },
          v: { x: speedMS * Math.cos(heading), y: speedMS * Math.sin(heading) },
        };
        world = spawnInFlight(world, withoutFirstStage(rocket, sim), body.id, state, heading, sim, true).world;
      }
      // Within the physics range of the pad, so they are flown in physics mode alongside it.
      for (let i = 0; i < 4; i += 1) {
        const offsetRad = ((i - 1.5) * 250) / body.radiusM;
        const state = surfaceStateAt(body, site + offsetRad, 0, 1_500 + i * 400);
        world = spawnInFlight(world, lander, body.id, state, site + offsetRad, sim).world;
      }
      return spawnOnPad(world, rocket, body.id, sim).world;
    },
  },
  ...otherWorldScenarios(),
  ...fusionScenarios(),
  ...interstellarScenarios(),
  ...relativityScenarios(),
  ...antimatterScenarios(),
  ...driveScenarios(),
  ...otherTargetScenarios(),
  {
    id: 'transfer-rust',
    name: 'On the way to Rust',
    description: 'First stage gone, just after a prograde burn from a 100 km Cradle orbit aimed at Rust: the path leaves Cradle, circles Halcyon for about 80 days and meets Rust (warp up to 1,000,000×). The map\'s N key shows the system.',
    build: (sim, rocket) => {
      const { state } = aimedTransferFromOrbit(sim.bodies, 'rust', 100_000, 0, 82 * 86_400, 1.5e7);
      const heading = Math.atan2(state.v.y, state.v.x);
      return spawnInFlight(emptyWorld(), withoutFirstStage(rocket, sim), 'cradle', state, heading, sim, true).world;
    },
  },
  {
    id: 'probe-sun',
    name: 'Probe in sunlight (Cradle orbit)',
    description: 'A probe core with solar cells and a battery cell on a 120 km Cradle orbit, over the sunlit side. Watch the Power panel: the charge holds with SAS off.',
    build: (sim) => probeScenario(sim, ['solar-cells', 'battery-cell', 'thermometer'], 'cradle', 120_000, 'sun'),
  },
  {
    id: 'probe-shadow',
    name: 'Probe about to enter shadow (Cradle orbit)',
    description: 'The same probe over the night side of Cradle: no sunlight, so the charge falls until it comes round again (about 30% of each lap is dark).',
    build: (sim) => probeScenario(sim, ['solar-cells', 'battery-cell', 'thermometer'], 'cradle', 120_000, 'shadow'),
  },
  {
    id: 'probe-dark',
    name: 'Probe with a nearly flat battery',
    description: 'A probe core alone, in sunlight with SAS on and 2% charge: it runs dry in about a minute and then cannot turn or hold SAS, while its engine and stages still work.',
    build: (sim) => {
      const world = probeScenario(sim, [], 'cradle', 120_000, 'sun');
      return { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, chargeJ: 1200 })) };
    },
  },
  {
    id: 'relay-pair',
    name: 'Relay pair at Rust (career)',
    description: 'A relay satellite and a whip-antenna probe with a thermometer, both in Rust orbit, in a career. The probe (flown) is 2 hops from Cradle through the relay; its whip alone cannot reach. Run the thermometer: it is sent.',
    build: (sim) => {
      const world = { ...emptyWorld(), career: newCareer(sim.catalog) };
      const relay = probeScenario(sim, ['relay-dish', 'solar-cells', 'battery-cell'], 'rust', 150_000, 'sun', 0.4, world);
      return probeScenario(sim, ['whip-antenna', 'solar-cells', 'thermometer'], 'rust', 100_000, 'sun', 0, relay);
    },
  },
];

export function findScenario(id: string): Scenario {
  const scenario = SCENARIOS.find((candidate) => candidate.id === id);
  if (!scenario) throw new Error(`Unknown scenario "${id}".`);
  return scenario;
}
