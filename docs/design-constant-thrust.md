# Design: easy constant-thrust burns (fusion and ion) — draft, 2026-12-05

Built 2026-12-05 (all three parts); see `docs/decisions.md`. The save change became format 22.

## The problem today

Low-thrust engines (Ion Engine 1.5 kN, Fusion Drive 300 kN on a heavy ship, Fusion Torch 1.5 MN) burn for hours or days.
Burn warp already keeps them thrusting at high warp, but the player still has to fly every burn by hand:

- **Maneuver nodes assume a short burn.** A node is an instant Δv at one point. A burn that lasts a large share of an orbit
  (a spiral out from Cradle takes many orbits with the Ion Engine) does not reach the planned orbit, and once started the
  node's `remaining` vector is fixed in space, so SAS "Maneuver" points the wrong way as the ship goes round.
- **Nobody stops the engine.** In burn warp at 100,000× a burn can overshoot by a lot before the player reacts; the warp does
  not stop when the planned Δv is done.
- **The map can't show where a long burn ends.** The predicted path ignores thrust, so there is no way to see the result
  before committing.

## Proposal (three parts, each usable alone)

### 1. Burn programs (the core)

A vessel can run one **burn program**: a simple instruction the sim carries out step by step, in physics and in burn warp.

| Program | Points | Stops when |
|---|---|---|
| **Burn the node** | the node's direction (as now), throttle full from the "start burn" time | the node's remaining Δv is under 1 m/s |
| **Prograde to apoapsis X** | prograde | the apoapsis reaches X (or escape, if X is "escape") |
| **Retrograde to periapsis X** | retrograde | the periapsis falls to X |
| **Circularize** | along or against the velocity, whichever lowers the eccentricity | the orbit is round within 1% |
| **Burn for Δv** | prograde or retrograde, as chosen | that much Δv is spent |

Steering in a program is relative to the orbit (prograde, retrograde) at every step, so a spiral works.
The engine is cut and the warp drops to 1× when the program ends, when the propellant runs out, or when a burn-warp blocker
(air, parachute) appears. That last case is a message, not a silent stop.

- **Where the player sets it:** the node's panel gets "Burn automatically"; the engine's right-click menu (Group C) and a small
  "Burn program" window offer the other four, with one field for the target.
- **Readouts:** time to go and Δv to go, shown in days for long burns. "Next stop" in the warp bar names the program's end.
- **Warp catch-up:** none is needed beyond burn warp's own. The end test runs after every step, and `thrustStepS` already
  keeps a step's Δv small, so the overshoot is at most one step. The last step is shortened to land on the target when the
  target can be solved for in that step (Δv and node remaining exactly; apoapsis and periapsis by one bisection).
- **Sim shape:** a command `setBurnProgram` / `clearBurnProgram`, and a field `burnProgram` on the vessel (plain data:
  its kind, target and side). SAS gains no new mode: the program sets the throttle and the nose each step, through the same
  path the burn-warp attitude hold uses (`burnWarp.ts`, which already points the nose at the SAS direction).
- **Save format:** the new field means a save format bump (21 → 22), with a migration (old vessels have no program) and an
  old-version fixture. I'd consult the advisor subagent first, as the rules ask.

### 2. Finite-burn prediction on the map

When a program is set, or a node is selected with a low-thrust stage, the map draws the burn's path. It is stepped ahead
with the same burn-warp step on a copy of the vessel, capped at a few thousand steps, then continues as an ordinary
patched-conic prediction from where the burn ends. It is drawn dashed in the engine color, and the end point is marked.
This reuses the sim's own step, so the drawing agrees with what flying does. It is the expensive part, worked out at most
a few times a second and only while the map is open.

### 3. Node estimate for long burns

`nodeInfo` gets a "long burn" flag when the burn time is more than about 10% of the orbital period. Then:

- "Start burn" is shown as a window (start to end) instead of a single instant.
- The node panel warns "Long burn: the result will differ from the plan; use a burn program."
- With part 2 built, it offers "Show real path".

## What it changes in flight

Flight-sensitive: new commands and a vessel field, and code in `src/sim/world/`. Nothing changes for vessels without a program.
No part stats, constants or integration steps change. `flight-check` should show no change. I'd add scripted checks:
an Ion spiral from low Cradle orbit to 2,000 km apoapsis, a Fusion Drive circularization at Tempest, and a node burned
automatically in burn warp against the same node at 1×.

## Questions for you

1. Build all three parts, or just part 1 (burn programs) first?
2. Are the five programs right? Others could be "match target's orbit" or "escape toward planet X", which are bigger.
3. Should burn programs also work for chemical engines (an auto-execute for ordinary nodes), or only low-thrust ones?
