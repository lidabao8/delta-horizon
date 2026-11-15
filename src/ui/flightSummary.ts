/** Figures collected over a flight, shown when it ends. */
export interface FlightStats {
  /** Seconds since lift-off, or null if it never left the ground. */
  readonly flightTimeS: number | null;
  readonly highestAltitudeM: number;
  /** Fastest speed over the ground. */
  readonly topSpeedMS: number;
}
