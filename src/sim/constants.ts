/** Standard gravity, used to convert specific impulse to exhaust velocity (m/s²). */
export const G0_MS2 = 9.80665;

/** The fixed physics timestep (s). The sim always advances in steps of this size. */
export const FIXED_DT_S = 1 / 60;

/** The pressure at which an engine's sea-level Isp applies (Pa). */
export const STANDARD_PRESSURE_PA = 101_325;
