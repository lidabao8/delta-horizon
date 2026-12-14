/**
 * How hot a vessel's radiator panels are (K), for their glow (drawing only, 2026-12-12, the user: "radiators dont instantly cool
 * or heat up"). The sim does not read this: it never changes how a rocket flies or what a save holds.
 *
 * A panel radiates in proportion to T⁴, so the temperature it settles at for a load `f` (share of its capacity, 0 to 1) is
 * `T⁴ = Tbg⁴ + f·(Tfull⁴ − Tbg⁴)`. Its temperature moves toward that through its heat capacity:
 * `dT/dt = (Tfull/τ)·(target⁴ − T⁴)/Tfull⁴`. It heats quickly when a big load arrives, and cools fast while still very hot and
 * ever more slowly as it cools, as a real radiator does. The clock is the game's own time, so pausing holds the glow and time
 * warp speeds it along.
 */

/** Temperature of a panel rejecting its full capacity (K): bright orange. */
export const RADIATOR_FULL_K = 1500;
/** Temperature of an idle panel in space (K): the heat model's equilibrium. */
export const RADIATOR_IDLE_K = 250;
/** Time scale of heating and cooling (s): about 6 s to heat up fully, about 9 s from full heat until the glow fades. */
export const RADIATOR_TIME_S = 5;

/** The temperature a panel settles at while carrying `load` (0 to 1) of its capacity (K). */
export function radiatorSettledK(load: number): number {
  const f = Math.min(1, Math.max(0, load));
  const idle = RADIATOR_IDLE_K ** 4;
  return (idle + f * (RADIATOR_FULL_K ** 4 - idle)) ** 0.25;
}

/** A panel at `temperatureK` after `dtS` seconds carrying `load`. Stable for any step: long steps are cut into short ones. */
export function stepRadiatorK(temperatureK: number, load: number, dtS: number): number {
  if (!(dtS > 0)) return temperatureK;
  const target = radiatorSettledK(load);
  // Long gaps (high warp, a load) simply settle.
  if (dtS > RADIATOR_TIME_S * 20) return target;
  const steps = Math.max(1, Math.ceil(dtS / (RADIATOR_TIME_S / 20)));
  const h = dtS / steps;
  const full4 = RADIATOR_FULL_K ** 4;
  const target4 = target ** 4;
  let t = temperatureK;
  for (let k = 0; k < steps; k += 1) {
    const next = t + ((h * RADIATOR_FULL_K) / RADIATOR_TIME_S) * ((target4 - t ** 4) / full4);
    // Never overshoots the temperature it is heading for.
    t = (t - target) * (next - target) < 0 ? target : next;
  }
  return t;
}

/** Each vessel's radiator temperature, kept between frames. A vessel seen for the first time starts settled at its load. */
export class RadiatorTemperatures {
  private readonly temps = new Map<string, { temperatureK: number; timeS: number; seen: number }>();
  private frame = 0;

  /** Starts a new frame; vessels not sampled in the last frame are forgotten. */
  beginFrame(): void {
    for (const [id, entry] of this.temps) if (entry.seen < this.frame) this.temps.delete(id);
    this.frame += 1;
  }

  /** The radiator temperature of vessel `id` (K) at game time `timeS`, carrying `load`. */
  sample(id: string, load: number, timeS: number): number {
    const entry = this.temps.get(id);
    // New, or the clock went back (a revert or a load): start settled.
    if (!entry || timeS < entry.timeS) {
      const temperatureK = radiatorSettledK(load);
      this.temps.set(id, { temperatureK, timeS, seen: this.frame });
      return temperatureK;
    }
    entry.temperatureK = stepRadiatorK(entry.temperatureK, load, timeS - entry.timeS);
    entry.timeS = timeS;
    entry.seen = this.frame;
    return entry.temperatureK;
  }
}
