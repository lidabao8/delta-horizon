import type { MilestoneId } from '../sim/data/careerSchema';

/**
 * How to reach each milestone, in one line (2026-12-01), for Mission control and the space center's "next goal".
 * American spelling; body names as the data has them.
 */
export const MILESTONE_HOW: Readonly<Record<MilestoneId, string>> = {
  reach10km: 'Fly higher than 10 km above Cradle.',
  reachSpace: 'Rise above the top of Cradle’s air, 70 km up.',
  orbit: 'Get both the highest and lowest points of your path above Cradle’s air, so the vessel coasts around the world.',
  returnFromSpace: 'Bring a capsule that has been to space home, and recover it on Cradle.',
  lumenFlyby: 'Enter Lumen’s sphere of influence: fly from a Cradle orbit toward the moon.',
  lumenOrbit: 'Brake near Lumen so the vessel stays in orbit around it.',
  lumenLanding: 'Touch down on Lumen in one piece.',
  returnFromLumen: 'Land on Lumen, come back, and recover the capsule on Cradle.',
  firstDocking: 'Join two vessels with docking ports while in flight.',
  halcyonOrbit: 'Leave Cradle’s sphere of influence and coast around Halcyon, the star.',
  pipVisit: 'Reach Pip’s sphere of influence.',
  emberLanding: 'Land on Ember, the hot world nearest Halcyon.',
  vesperLanding: 'Land on Vesper, under its crushing air.',
  rustLanding: 'Land on Rust, the red world.',
  rustMoonLanding: 'Land on Flint or Ash, the moons of Rust.',
  firstSatellite: 'Put a probe (no capsule) with charge into orbit.',
  firstRelay: 'Put a vessel with a relay antenna into orbit with a link home.',
};

/**
 * The order goals are suggested in: roughly the order a player meets them, so the space center's "next goal" is the
 * first one not yet reached.
 */
export const GOAL_ORDER: readonly MilestoneId[] = [
  'reach10km',
  'reachSpace',
  'returnFromSpace',
  'orbit',
  'firstSatellite',
  'lumenFlyby',
  'lumenOrbit',
  'lumenLanding',
  'returnFromLumen',
  'firstDocking',
  'firstRelay',
  'pipVisit',
  'halcyonOrbit',
  'vesperLanding',
  'rustLanding',
  'emberLanding',
  'rustMoonLanding',
];

/** The first milestone in `GOAL_ORDER` not yet reached, or null when every one is. */
export function nextGoal(reached: readonly string[]): MilestoneId | null {
  return GOAL_ORDER.find((id) => !reached.includes(id)) ?? null;
}
