/**
 * The colour of a hot object by its temperature (2026-12-12, the user: "make the heat colors more realistic to hot objects").
 * Nothing shows below about 750 K; around the Draper point (~800 K) a dull, dark red appears, then brighter red near 1,000 K,
 * orange near 1,500 K, yellow-orange near 2,000 K, and white only near 6,500 K. The hue is the usual fit to the blackbody colour
 * (sRGB, white at 6,600 K); the brightness rises from dim to full between 800 and 1,600 K, since a hot object's visible light
 * climbs very steeply with temperature.
 */

/** Below this nothing glows (K). */
export const GLOW_START_K = 750;
/** By this temperature the glow covers the surface's own colour completely (K). */
export const GLOW_FULL_K = 1050;

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** The blackbody hue at `temperatureK`, as full-brightness red, green and blue (0 to 255). */
export function blackbodyHue(temperatureK: number): [number, number, number] {
  const t = Math.min(40000, Math.max(500, temperatureK)) / 100;
  const clamp = (v: number): number => Math.min(255, Math.max(0, v));
  const red = t <= 66 ? 255 : clamp(329.698727446 * (t - 60) ** -0.1332047592);
  const green = t <= 66 ? clamp(99.4708025861 * Math.log(t) - 161.1195681661) : clamp(288.1221695283 * (t - 60) ** -0.0755148492);
  const blue = t >= 66 ? 255 : t <= 19 ? 0 : clamp(138.5177312231 * Math.log(t - 10) - 305.0447927307);
  return [red, green, blue];
}

/** How bright the glow is at `temperatureK`, 0.42 (a faint, dull red) to 1. */
export function glowBrightness(temperatureK: number): number {
  return 0.42 + 0.58 * smoothstep(800, 1600, temperatureK);
}

/** The light a hot surface gives off at `temperatureK`: its hue at its brightness, as a colour. */
export function emittedColor(temperatureK: number): number {
  const [r, g, b] = blackbodyHue(temperatureK);
  const k = glowBrightness(temperatureK);
  return (Math.round(r * k) << 16) | (Math.round(g * k) << 8) | Math.round(b * k);
}

/** How far the glow covers a surface's own colour at `temperatureK`, 0 (cold) to 1, with no step anywhere. */
export function glowWeight(temperatureK: number): number {
  return smoothstep(GLOW_START_K, GLOW_FULL_K, temperatureK);
}
