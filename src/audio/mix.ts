/**
 * How loud and how bright each continuous sound should be, worked out from
 * the flight readouts. Pure, so the curves can be tested without a browser.
 */

/** The three volume settings, 0 to 1. */
export interface Volumes {
  readonly master: number;
  readonly effects: number;
  readonly music: number;
}

/** Gains for the master, effects and music buses. */
export interface BusGains {
  readonly master: number;
  readonly effects: number;
  readonly music: number;
}

/**
 * Sliders feel even when the gain follows the square of the slider position,
 * because loudness is heard roughly logarithmically. Zero is silent.
 */
const taper = (slider: number): number => {
  const x = Math.min(1, Math.max(0, slider));
  return x * x;
};

export const busGains = (volumes: Volumes): BusGains => ({
  master: taper(volumes.master),
  effects: taper(volumes.effects),
  music: taper(volumes.music),
});

/** The parts of the flight readouts the continuous sounds follow. */
export interface FlightSoundInput {
  readonly thrusting: boolean;
  /** Thrust being produced, after throttle and thrust limit. */
  readonly thrustN: number;
  readonly airDensityKgM3: number;
  readonly dynamicPressurePa: number;
}

/** Targets for the engine rumble and the wind. */
export interface ContinuousLevels {
  readonly engineGain: number;
  /** Low-pass cutoff for the engine: bright in air, muffled in vacuum. */
  readonly engineCutoffHz: number;
  readonly windGain: number;
  /** Centre of the wind's band-pass: higher as the airflow gets harder. */
  readonly windCutoffHz: number;
}

export const SILENT: ContinuousLevels = { engineGain: 0, engineCutoffHz: 300, windGain: 0, windCutoffHz: 300 };

const SEA_LEVEL_DENSITY_KG_M3 = 1.225;
/** One full-thrust engine. A weaker engine is quieter, but never inaudible. */
const REFERENCE_THRUST_N = 400_000;
const ENGINE_MAX_GAIN = 0.6;
/** The quietest a running engine gets, as a fraction of its full loudness. */
const ENGINE_MIN_FRACTION = 0.25;
const ENGINE_VACUUM_CUTOFF_HZ = 320;
const ENGINE_AIR_CUTOFF_HZ = 2600;
/** In vacuum the engine is only heard through the structure: quieter as well as duller. */
const ENGINE_VACUUM_LOUDNESS = 0.55;
/** Dynamic pressure at which the wind is at half its full loudness. */
const WIND_HALF_PA = 8_000;
const WIND_MAX_GAIN = 0.5;
const WIND_LOW_HZ = 250;
const WIND_HIGH_HZ = 2_400;

/**
 * How much air there is around the vessel, 0 (vacuum) to 1 (sea level), on a
 * square-root scale. Density falls tenfold every 13 km, so a straight scale
 * would sound like vacuum by 15 km; the square root spreads the change over
 * the whole climb to the top of the atmosphere.
 */
export const airFraction = (densityKgM3: number): number =>
  Math.sqrt(Math.min(1, Math.max(0, densityKgM3 / SEA_LEVEL_DENSITY_KG_M3)));

/** Wind loudness, 0 to 1: rises quickly at first, then levels off on re-entry. */
export const windFraction = (dynamicPressurePa: number): number => {
  const q = Math.max(0, dynamicPressurePa);
  return q / (q + WIND_HALF_PA);
};

export function continuousLevels(input: FlightSoundInput | null): ContinuousLevels {
  if (!input) return SILENT;
  const air = airFraction(input.airDensityKgM3);
  const wind = windFraction(input.dynamicPressurePa);
  const power = Math.sqrt(Math.min(1, Math.max(0, input.thrustN / REFERENCE_THRUST_N)));
  const running = input.thrusting && input.thrustN > 0;
  const loudness = ENGINE_MIN_FRACTION + (1 - ENGINE_MIN_FRACTION) * power;
  const medium = ENGINE_VACUUM_LOUDNESS + (1 - ENGINE_VACUUM_LOUDNESS) * air;
  return {
    engineGain: running ? ENGINE_MAX_GAIN * loudness * medium : 0,
    engineCutoffHz: ENGINE_VACUUM_CUTOFF_HZ + (ENGINE_AIR_CUTOFF_HZ - ENGINE_VACUUM_CUTOFF_HZ) * air,
    windGain: WIND_MAX_GAIN * wind,
    windCutoffHz: WIND_LOW_HZ + (WIND_HIGH_HZ - WIND_LOW_HZ) * wind,
  };
}
