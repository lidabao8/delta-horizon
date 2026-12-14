import { starOf, type BodySystem } from '../bodies/system';

/**
 * The Δv budget (Milestone 5 step A8): what each destination asks of a
 * rocket that starts on the pad at Cradle, from the same body data the sim
 * uses and the textbook formulas (circular speed, a Hohmann transfer,
 * hyperbolic capture). It is an estimate with stated assumptions, not a
 * promise: real flights add steering, timing and plane losses.
 */

/** Assumed parking orbit altitudes (m). */
export const CRADLE_ORBIT_ALTITUDE_M = 100_000;
export const LUMEN_ORBIT_ALTITUDE_M = 20_000;
/** Gravity, drag and steering losses on the way up from the pad, over the circular speed (m/s): about 1,000, from the tutorial's "about 3,400 m/s to orbit". */
export const ASCENT_LOSSES_MS = 1_050;

/** The planets of the inner system a mission can go to from Cradle (Milestone 11d). */
export const PLANET_IDS = ['ember', 'vesper', 'rust'] as const;
export type PlanetId = (typeof PLANET_IDS)[number];
/** Assumed parking orbit altitude at each planet (m): above its air. */
export const PLANET_ORBIT_ALTITUDE_M: Readonly<Record<PlanetId, number>> = { ember: 50_000, vesper: 200_000, rust: 80_000 };

export interface BudgetLeg {
  readonly id: 'cradleOrbit' | 'lumenFlyby' | 'lumenOrbit' | 'lumenLanding' | 'return' | `${PlanetId}Transfer` | `${PlanetId}Orbit` | `${PlanetId}Landing`;
  readonly name: string;
  /** This leg alone, from the end of the one before (the return counts from the Lumen surface). */
  readonly legMS: number;
  /** All the legs up to and including this one (for the return: landing is not included, the rocket starts on Lumen). */
  readonly cumulativeMS: number;
  readonly assumes: string;
}

const circular = (mu: number, radiusM: number): number => Math.sqrt(mu / radiusM);
const hyperbolicBurn = (mu: number, radiusM: number, vInfMS: number): number => Math.sqrt(vInfMS ** 2 + (2 * mu) / radiusM) - circular(mu, radiusM);

/** The legs of a Cradle–Lumen mission, in order. */
export function deltaVBudget(system: BodySystem): BudgetLeg[] {
  const cradle = system.bodies['cradle']!;
  const lumen = system.bodies['lumen']!;
  const mu = cradle.mu;
  const r1 = cradle.radiusM + CRADLE_ORBIT_ALTITUDE_M;
  const lumenState = lumen.orbit!.epochState;
  const r2 = Math.hypot(lumenState.r.x, lumenState.r.y);
  const a = (r1 + r2) / 2;
  const vCircular1 = circular(mu, r1);
  const transferBurn = Math.sqrt(mu * (2 / r1 - 1 / a)) - vCircular1;
  // Arriving at Lumen's distance on the transfer, slower than Lumen itself: the difference is the speed relative to Lumen.
  const vInf = circular(mu, r2) - Math.sqrt(mu * (2 / r2 - 1 / a));
  const rL = lumen.radiusM + LUMEN_ORBIT_ALTITUDE_M;
  const capture = hyperbolicBurn(lumen.mu, rL, vInf);
  const landing = circular(lumen.mu, lumen.radiusM);

  const cradleOrbit = vCircular1 + ASCENT_LOSSES_MS;
  const legs: { id: BudgetLeg['id']; name: string; legMS: number; assumes: string }[] = [
    { id: 'cradleOrbit', name: 'Cradle orbit', legMS: cradleOrbit, assumes: `a circular orbit ${CRADLE_ORBIT_ALTITUDE_M / 1000} km up, plus ${ASCENT_LOSSES_MS} m/s for gravity, drag and steering on the way up` },
    { id: 'lumenFlyby', name: 'Lumen flyby', legMS: transferBurn, assumes: "a Hohmann transfer from that orbit to Lumen's orbit radius, burning prograde at the right moment" },
    { id: 'lumenOrbit', name: 'Lumen orbit', legMS: capture, assumes: `capture into a circular orbit ${LUMEN_ORBIT_ALTITUDE_M / 1000} km up at the arrival speed of that transfer` },
    { id: 'lumenLanding', name: 'Lumen landing', legMS: landing, assumes: 'braking from orbital speed to a stop on the ground (no air on Lumen), without hovering' },
  ];
  const out: BudgetLeg[] = [];
  let total = 0;
  for (const leg of legs) {
    total += leg.legMS;
    out.push({ ...leg, cumulativeMS: total });
  }
  // Coming home from the Lumen surface: up to orbit, then out to Cradle's low point; Cradle's air and the parachute do the rest.
  const ascent = circular(lumen.mu, rL);
  const eject = hyperbolicBurn(lumen.mu, rL, vInf);
  const homeLeg = ascent + eject;
  out.push({ id: 'return', name: 'Return from Lumen (from its surface)', legMS: homeLeg, cumulativeMS: homeLeg, assumes: "up to the same orbit and out on the reverse transfer; Cradle's air and the parachute stop the capsule, costing no Δv" });
  out.push(...planetLegs(system, cradleOrbit, r1));
  return out;
}

/**
 * The legs of a mission from Cradle to each planet (Milestone 11d), counted from the pad like the Lumen legs: the Cradle orbit, then
 * a Hohmann transfer round Halcyon (leaving Cradle on its escape hyperbola from the parking orbit), capture into a parking orbit,
 * and the landing. Sunlight, phasing and plane changes are not counted, and the departure window is as good as a Hohmann one.
 */
function planetLegs(system: BodySystem, cradleOrbitMS: number, r1: number): BudgetLeg[] {
  // Halcyon, the home world's star (Milestone N: no longer the root, which is the space between the stars).
  const star = starOf(system, system.homeId)!;
  const cradle = system.bodies['cradle']!;
  const orbitRadius = (id: string): number => {
    const state = system.bodies[id]!.orbit!.epochState;
    return Math.hypot(state.r.x, state.r.y);
  };
  const out: BudgetLeg[] = [];
  const rc = orbitRadius('cradle');
  for (const id of PLANET_IDS) {
    const planet = system.bodies[id]!;
    const rp = orbitRadius(id);
    const a = (rc + rp) / 2;
    const departVInf = Math.abs(Math.sqrt(star.mu * (2 / rc - 1 / a)) - circular(star.mu, rc));
    const arriveVInf = Math.abs(circular(star.mu, rp) - Math.sqrt(star.mu * (2 / rp - 1 / a)));
    const parking = planet.radiusM + PLANET_ORBIT_ALTITUDE_M[id];
    const name = planet.name;
    const legs: { id: BudgetLeg['id']; name: string; legMS: number; assumes: string }[] = [
      { id: `${id}Transfer`, name: `${name} transfer`, legMS: hyperbolicBurn(cradle.mu, r1, departVInf), assumes: `a Hohmann transfer round ${star.name} from the Cradle parking orbit (leaving Cradle's sphere at ${departVInf.toFixed(0)} m/s to spare), burning prograde at the right window` },
      { id: `${id}Orbit`, name: `${name} orbit`, legMS: hyperbolicBurn(planet.mu, parking, arriveVInf), assumes: `capture into a circular orbit ${PLANET_ORBIT_ALTITUDE_M[id] / 1000} km up at the arrival speed (${arriveVInf.toFixed(0)} m/s) of that transfer, all by engine` },
      {
        id: `${id}Landing`,
        name: `${name} landing`,
        legMS: id === 'vesper' ? 0 : circular(planet.mu, planet.radiusM),
        assumes:
          id === 'vesper'
            ? "none: Vesper's thick air and a parachute do the braking (its pressure crushes tanks and engines, so everything but the capsule must be dropped first)"
            : id === 'rust'
              ? "braking from orbital speed to a stop on the ground, without hovering; Rust's thin air barely helps, and a parachute alone cannot land you"
              : 'braking from orbital speed to a stop on the ground (no air on Ember), without hovering; the day side heats parts',
      },
    ];
    let total = cradleOrbitMS;
    for (const leg of legs) {
      total += leg.legMS;
      out.push({ ...leg, cumulativeMS: total });
    }
  }
  return out;
}
