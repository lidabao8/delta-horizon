# Milestone R: Relativity

> **Built, and merged into `main` by 2026-12-16.** The status, branch and test figures below are from when it was written.

**Status:** detailed plan, written 2026-12-14 from the umbrella plan `docs/plan-interstellar.md` (milestone R). **Approved (user, 2026-12-14)** with the answers in section 5: every vessel keeps its own clock (not only the flown one), a lower boil-off floor between the stars, and the other recommendations. **Built 2026-12-14** on branch `claude/milestone-r` (R0 to R10, not merged); what was built and its known limits are in `docs/handoff.md` under "R, Relativity". The build prompt is `docs/archive/milestone-r-prompt.md`.

**What it adds:**
- relativistic motion above 1% of the speed of light: thrust changes momentum (p = γmv), so a ship gets ever closer to c but never reaches it
- a ship clock for every vessel (proper time), saved, shown beside the home clock
- warp that follows the crew: the chosen warp rate is a rate of the flown ship's own time
- ship systems (batteries, boil-off, scoops, fusion spool-up) running on ship time
- burn warp in the space between the stars, at the deep warp levels
- a relativistic flip-and-burn planner and program for trips to another star
- the look at high speed: stars crowd toward the front, blue ahead and red behind

**What it does not add:** antimatter, the beam-core drive, Penning traps (Milestone A); ramjets, sails and dust (Milestone I); gravitational time dilation, the Twins, Lantern and the Maw (Milestone T); tech nodes (Milestone X). With today's engines no ship can actually reach 1% of c (a fusion drive on He-3 would need a mass ratio of about 450), so in this milestone the relativistic trips are flown with the Sandbox rule **infinite propellant** and through dev scenarios. The planner still shows the true propellant a real ship would need, so it is ready for Milestone A's drives.

**Already decided:**
- the speed of light is real and star distances are 1/10 of real (user, 2026-12-13)
- warp follows the flown ship's crew (from the older ruling "relativity follows the crew"), but **every vessel keeps its own clock all the time**, flown or not (user, 2026-12-14; this replaces the older ruling's "time only runs slower while the player is focused on that ship")
- the hard rule: every flight that exists today stays **bit-for-bit the same**

---

## 1. How it works

### 1.1 Motion above 1% of c
- **The switch.** Each physics step looks at the vessel's speed at the start of the step, relative to its parent body (the frame the sim already integrates in). Below `relativity.thresholdFractionOfC` (0.01, a new tuning value: 2,997,925 m/s) the step calls today's `integrateSegment` with exactly the same arguments. At or above it, the step calls a new relativistic segment.
- **Why the switch cannot change today's results.** The only new work below the threshold is one `Math.hypot` and one comparison, whose results are not fed into any number. `flightDerivative`, `rk4Step` and `integrateSegment` are not edited. A test runs random states below the threshold through both the old call and the new dispatcher and checks every output with `Object.is`.
- **The relativistic segment** (`flight/relativisticStep.ts`, new). It still steps in home time `dt` (the world's clock and every other vessel stay on home time). Inside the segment the velocity is turned into proper velocity **u = γv**, which RK4 integrates, and turned back with v = u / √(1 + u²/c²), which is always below c however long the burn. Per unit rest mass, with the engines' rest-frame push a′ = T/m along the nose:
  - du/dt = a′∥ + a′⊥/γ + g (the push along the motion counts fully, across the motion it is divided by γ; gravity stays Newtonian, applied as a force on momentum, dp/dt = m·g)
  - dr/dt = u/γ
  - the propellant drains on the ship's clock: d(pool)/dt = −flow/γ
  - the nose turns on the ship's clock: dθ/dt = ω/γ, dω/dt = α/γ (SAS and RCS run on board)
  - the clock: d(lag)/dt = 1 − 1/γ (section 1.2)
- With thrust along the motion and no gravity, this is exactly hyperbolic motion (u grows linearly, rapidity grows as a′τ/c), so a constant burn can be checked against the formulas in section 1 of the umbrella plan. With today's exhaust speeds (under 0.2% of c) the rocket equation becomes the relativistic one, Δ(rapidity) = (v_e/c)·ln(m₀/m₁), without any extra term.
- **The moment a pool runs dry** inside a relativistic segment is found the same way as today (the segment stops there and the feed is planned again), but because the drain rate depends on γ, the moment is first estimated from γ at the start and then corrected by a secant step on the pool. The pool is set to exactly 0 there, as today.
- **Crossing the threshold, both ways.** The state carried between steps is always position and velocity (never u), so it is continuous by construction. Only the right-hand side changes, and at 1% of c the two sides differ by about γ − 1 ≈ 5×10⁻⁵ of the acceleration. Tests fly a 1 g burn up through 1% of c and a braking burn down through it, and check that position, velocity, mass and the clock have no jump bigger than one step's normal change.
- **Changes of sphere at relativistic speed.** Today a hand-off adds the body's velocity (Galilean). Above the threshold, `world/soi.ts` uses relativistic velocity addition instead, so a ship at 0.9999c that passes a moving planet can never come out faster than c. Below the threshold the hand-off code path is unchanged. Hand-offs between a star and the Neighborhood are exact either way (stars do not move).
- **Rails coasts.** A coasting relativistic ship on rails keeps today's propagation: a straight line between the stars (exact for relativity too) and Newtonian Kepler inside a system. At 0.5c a star bends the path by a tiny angle either way, so Kepler is kept and the small mismatch with the physics step (du/dt = g against dv/dt = g) is noted, not fixed. Gravity at high speed is Milestone T's job.

### 1.2 The ship clock (proper time)
- Every vessel keeps **`clockLagS`**: how far its own clock is behind home time (s). Ship time = home time − lag. It is optional in the state and in the save, and absent means 0. Storing the lag, not the ship time, keeps full precision: home time is about 10⁹ s, and adding dτ to it step by step would lose the small differences.
- The lag grows by (1 − 1/γ)·dt, computed as β²/(1 + √(1 − β²)) so that it is accurate at low speed.
- It grows on **every vessel above the threshold, flown or not** (user, 2026-12-14): in the relativistic segment, and on rails or deep-warp coasts (a straight coast between the stars is exact; on a Kepler arc inside a system the rate is averaged over the tick from the speeds at its start and end). Below 1% of c, γ − 1 is under 5×10⁻⁵ and is not counted, the same switch as the motion, so no existing vessel's clock or systems change.
- **Gravitational slowing** (near Lantern and the Maw) is left to Milestone T. The clock code has one place where it would be added.
- **Joining and splitting:** a stage dropped or a piece split off keeps the lag of the vessel it came from; two vessels that dock keep the lag of the one controlled (the host), and the readout of the other is lost. Recorded as a decision.
- **Mission time** (the HUD's elapsed time since launch, and the flight report) counts ship time, because it is the crew's time.

### 1.3 Warp follows the crew
- While the flown vessel is above the threshold, a warp level is a rate of **ship** time: one real second at 1,000× moves the ship's clock 1,000 s and home time γ × 1,000 s.
  - **Rails and deep levels** (coasting): the tick's home span is level × 1/60 s × γ, with γ at the start of the tick. On a straight coast γ does not change, so this is exact.
  - **Burn warp:** the same, with γ at the start of the tick. The ship clock itself is integrated exactly; only the *rate* the player sees can be off by the change of γ within one tick (at most a few percent at 10⁸× during a 1 g burn).
  - **Physics levels (1× to 16×):** a tick takes level × γ fixed steps of 1/60 s home time, with the fraction carried to the next tick in a small counter that is not saved (a reload loses under one step).
- Below the threshold nothing changes: the factor γ is not applied at all (not multiplied by 1; the code path is skipped).
- **Catch-up** for everything else stays as it is: background vessels, rails bodies, charge and fuel of other vessels all advance by the tick's home span, which they already handle by closed forms (checked at 10⁸× in Milestone N).
- The warp indicator shows both rates when they differ, for example "1,000× ship · 1,218× home".

### 1.4 Ship systems on ship time
On every vessel above the threshold (flown or not), each of these gets the vessel's ship-time span (its clock's advance over the span) instead of the home span:
- **batteries:** charge and draw (`world/charge.ts`)
- **boil-off and scoops** (`world/fuelUpkeep.ts`; scoops never run between the stars anyway)
- **fusion ignition and spool-up timers** (`world/fusionIgnition.ts`)
- **crew aging**: shown only as the ship clock (the game has no crew ages)
- Each function gets an optional `clockRate` (dτ/dt). Absent or 1 means today's code path; the rate is only applied when it is below 1. Penning traps (Milestone A) will use the same rate.
- **Warp catch-up:** each of these already has a per-tick closed form over a span; the span passed in is now the vessel's own ship span for any relativistic vessel, so every catch-up stays exact. A background vessel's ship span comes from its rails clock (section 1.2).
- Sunlight and solar panels still look up the star's position at home times (light arrives in home time).

### 1.5 Burn warp between the stars
- Today burn warp is capped at 100,000× and steps are capped at 3,600 s, and a hard burn's step adds at most max(5 m/s, 0.2% of the speed). In the Neighborhood there is no gravity, so the step only has to follow the mass change and the attitude.
- New tuning values (new names, nothing existing changes), used only while the flown vessel's body is the Neighborhood:
  - `relativity.freeSpaceBurnMaxFactor`: 100,000,000 (burn warp may run at the deep levels)
  - `relativity.freeSpaceMaxStepS`: 86,400 (one day)
  - `relativity.freeSpaceMaxMassShare`: 0.01 (a step burns at most 1% of the vessel's mass)
  - `relativity.freeSpaceMaxRapidityStep`: 0.01 (a step changes the rapidity by at most 0.01)
- The step still shortens toward a star's sphere, as today. Inside a star's sphere every rule is today's.
- Budget: at 10⁸× a tick covers 19 days, about 20 steps of one day. Timed with `npm run bench:warp` (a new free-space burn case), aiming under 5 ms a tick.

### 1.6 The relativistic flip-and-burn planner
- **The planner** (`world/relPlanner.ts`, pure numbers): for a target in another star system (for example Gloam from Cradle), a chosen proper acceleration (in g, at most what the engines give at the current mass) and a chosen cruise speed (a fraction of c, or "no coast"), it gives:
  - the top speed, the peak γ
  - ship time and home time, split into departure, cruise and arrival
  - the propellant needed, from the relativistic rocket equation with the engines' real exhaust speed (shown as "not possible with these engines" when the mass ratio cannot be met; "none needed" with infinite propellant)
  - the trip's closed forms: d = (c²/a)(cosh φ − 1) for each half, τ = (c/a)·φ, t = (c/a)·sinh φ
- **The program** (`world/relFlipBurn.ts`, extending `world/flipBurn.ts`). The same velocity-tracking idea, in rapidity instead of speed: the wanted rapidity toward the target star is min(cruise rapidity, acosh(1 + 0.8·a·d/c²)), where d is the distance left to the arrival point at the edge of the target star's sphere. It accelerates, coasts on rails at the deep levels (warp stops for the flip at `brakeAtS`, now from the relativistic stopping distance), flips and brakes, and on entering the target system hands over to today's in-system flip and burn to the planet, which then circularizes as today.
  - Leaving home it reuses today's departure (escape burn from the planet, waiting for the right side of the orbit).
  - `flipRefusal` stops returning `interstellar` for trips the planner can fly; it still refuses a line through a star, and engines that are not burn-warp engines.
  - A trip inside one star system goes through today's code unchanged.
- **The panel:** the existing flip-and-burn choice gains, for a target in another system, the thrust and cruise fields and the planner's numbers before you commit.
- Text and layout of the panel are simple; it can be polished later (by Gemini, as before).

### 1.7 HUD and map readouts
- When the flown vessel is above the threshold, or its clock is behind home time at all, the HUD shows:
  - the ship clock and the home clock side by side
  - γ (for example "γ 1.218") and the speed as a fraction of c (Milestone N already shows the fraction between the stars; it now shows inside a system too, above the threshold)
  - "home days per ship day" (equal to γ, written as a rate)
  - the distance to the target star **as seen from the ship**: the part along the motion divided by γ, labeled "seen from the ship"
- **The map shows both** (user, 2026-12-14): its distance readouts give the home distance and, for the flown vessel above the threshold, the distance as seen from the ship beside it. Map drawing and times stay in home measures. The trip planner shows both times.
- All of this comes from `world/interstellarReadouts.ts` (extended) and a new `world/shipClock.ts`, so the HUD shows what the sim does.

### 1.8 The look
- Above the threshold the flight view's sky changes with the ship's velocity:
  - **aberration:** a star at angle θ from the direction of motion appears at θ′ with cos θ′ = (cos θ + β)/(1 + β cos θ), so the stars crowd toward the front
  - **Doppler:** the factor D = 1/(γ(1 − β cos θ′)) shifts each star's color temperature (T × D, through the existing `blackbodyHue`) and its brightness (by D⁴, folded into the existing dot size and alpha); ahead turns blue and bright, behind red and faint
- It is done **per star point** in a new `render/flightView/aberration.ts` (pure math, tested) used by `stars.ts` for the background stars and by `farStars.ts`, rather than as a full-screen Pixi filter. The sky is made of points, so the exact per-point transform is cheaper and sharper than a filter (open question C5).
- Below the threshold the sky is drawn exactly as today.

### 1.9 Saves
- **Save format 28.** Vessels may carry `clockLagS`. The migration from 27 adds nothing (absent means 0), following "bump, not widen".
- Add a fixture `save-v27-*.json` (a current save with a vessel coasting between the stars) and round-trip tests: format 27 loads with every clock at home time; a format 28 save with a vessel coasting at 0.5c, its lag and its warp level round-trips exactly.

---

## 2. Flight impact (expected)

| Area | Change | Expected |
|---|---|---|
| `flight/` | new relativistic segment and a dispatcher; `flightDerivative`, `rk4Step`, `integrateSegment` not edited | no change: below 1% of c the old call runs with the same arguments |
| `world/advanceVessel.ts` | calls the dispatcher | no change |
| `world/soi.ts` | relativistic velocity addition above the threshold | no change |
| `world/warp.ts`, `burnWarp.ts`, `deepWarp.ts` | ship-time spans for a relativistic flown vessel; free-space burn warp | no change for any ship below 1% of c; burn warp inside a system unchanged |
| `world/charge.ts`, `fuelUpkeep.ts`, `fusionIgnition.ts` | optional clock rate | no change (rate absent) |
| `world/flipBurn.ts` | interstellar trips delegate to the new program | no change for trips inside a system |
| `data/tuning.json` | new `relativity` block, and the boil-off answer (section 5) | no change to existing values |
| `src/sim/save/` | format 28, empty migration | old saves load as before |

**Expected `npm run flight-check` result after every step: no change.** No golden record, scripted mission or scenario reaches 1% of c (the fastest are Milestone N's Interstellar scenarios at 2,000 km/s, 0.67% of c, kept under 1% for this reason).

**What does change, on purpose:** a Sandbox ship with infinite propellant that burns past 1% of c. Today it can go faster than light; after R it cannot. No check flies that path.

## 3. Steps

Each step ends with its tests passing (`VITEST_MAX_WORKERS=3 npx vitest run <files>`), `npm run typecheck`, a commit whose message gives the flight-check result, and a push of the branch `claude/milestone-r`. Steps that touch flight code also run `npm run flight-check`; any change is reported to the user before going on.

**R0. Start**
- Branch `claude/milestone-r` from `main` (Milestone N merged, save format 27).
- `npm install`, then `npm run flight-check`; write down the result (and that some career checks already fail).
- *Done when* the branch exists and the starting result is written down.

**R1. The numbers**
- `sim/math/relativity.ts`: γ from speed, the stable 1 − 1/γ, u ↔ v, rapidity, relativistic velocity addition, the relativistic rocket equation, and the flip-and-burn closed forms (distance, ship time, home time for a given a and φ).
- `data/tuning.json` and its schema: the new `relativity` block (threshold and the free-space burn values).
- **Tests:** γ and 1 − 1/γ at 0, 10⁻⁶c, 0.01c, 0.5c, 0.999999c; u ↔ v round trip; addition never reaches c; the 1 g and 0.3 g Cinder rows of the umbrella plan's table (top speed, ship time, home time) to three figures.
- *Not flight-sensitive* (new code, not yet called; the tuning block only adds names). Run flight-check anyway since `tuning.json` changes.

**R2. The relativistic step**
- `flight/relativisticStep.ts` (the segment of section 1.1) and `integrateFlightSegment` (the dispatcher) in a small new file; `world/advanceVessel.ts` calls the dispatcher.
- **Tests:**
  - below the threshold the dispatcher's result is identical to `integrateSegment`'s (`Object.is` on every field, many random states)
  - a constant 1 g burn along the motion with no gravity: u = a·t and γ = √(1 + (at/c)²) to 10⁻⁹
  - a 10 g burn for ten years (infinite propellant): speed stays below c, γ matches
  - continuity up and down through 1% of c
  - a pool running dry mid-step: stops at the right moment, the pool is exactly 0
  - the relativistic rocket equation: Δ rapidity = (v_e/c)·ln(m₀/m₁)
- *Flight-sensitive.* Run flight-check. Expected: no change.

**R3. The ship clock and save format 28**
- `clockLagS` on `VesselState`, accumulated in the relativistic segment and on rails coasts of the flown vessel above the threshold; `world/shipClock.ts` (ship time, the rate, joining and splitting rules); relativistic velocity addition in `world/soi.ts` above the threshold.
- Save format 28, the empty migration, the `save-v27-*.json` fixture and the round-trip tests of section 1.9.
- **Tests:** proper time over a constant burn matches τ = (c/a)·asinh(at/c); the lag never grows below the threshold; a split keeps the lag; a hand-off at 0.9999c past a moving planet stays below c; a background vessel coasting at 0.5c on rails gains lag (1 − 1/γ)·t exactly.
- *Flight-sensitive (save, soi).* Run flight-check.

**R4. Warp follows the crew**
- Rails, deep, burn and physics levels as in section 1.3; the warp indicator's two rates.
- **Tests:** coasting at 0.6c at 10⁸× for 100 ticks: ship time advances exactly 100 × 10⁸/60 s and home time γ times that; at 1× and γ = 2 a tick takes two fixed steps; below the threshold the number of steps and spans are unchanged.
- *Flight-sensitive.* Run flight-check.

**R5. Ship systems on ship time**
- The clock rate in charge, boil-off and scoops, and the fusion timers; the boil-off answer from section 5.
- **Tests:** a battery draining on a ship at γ = 2 lasts twice as long in home time; boil-off over a coast matches the closed form in ship time; below the threshold the numbers are bit-for-bit today's.
- *Flight-sensitive (power, fuel upkeep).* Run flight-check.

**R6. Burn warp between the stars**
- The free-space step rule and the deep-level cap of section 1.5; a free-space case in `bench/warpTick.measure.ts`.
- **Tests:** a 1 g burn for 30 days at 10⁸× matches the closed form (speed, distance, ship time) to 10⁻⁶; the step is never larger inside a star's sphere than today.
- *Flight-sensitive.* Run flight-check; report the time per tick.

**R7. The planner and the program**
- `world/relPlanner.ts`, `world/relFlipBurn.ts`, the hand-over to today's flip and burn on arrival, the new `brakeAtS`, the refusals, and the panel fields.
- **Tests:** planner numbers against the closed forms; a flown 1 g trip from Cradle orbit to Gloam (infinite propellant, deep warp) arrives in Cinder's system with ship and home times within 1% of the planner's (the departure and arrival inside the systems add a little); a trip inside Halcyon's system flies exactly as before.
- *Flight-sensitive.* Run flight-check.

**R8. HUD and map readouts**
- The readouts of section 1.7 (the distance "seen from the ship" on the HUD, and both distances on the map), mission time in ship time, the warp indicator. Look once in the browser if one is available.
- *Readouts only.*

**R9. The look**
- `render/flightView/aberration.ts`, used by `stars.ts` and `farStars.ts`.
- **Tests:** at β = 0 nothing moves; at β = 0.5 a star 90° off appears at 60°; the Doppler factor straight ahead is √((1 + β)/(1 − β)).
- Rendering only. Look once in the browser at 0.5c if one is available.

**R10. Scenarios and finish**
- Dev group "Relativity" in `world/scenarios.ts` (all with infinite propellant where they burn):
  - "1 g to Gloam": in low Cradle orbit, the relativistic flip and burn to Gloam set up and ready to start
  - "Crossing 1% of c": burning at 1 g just below the threshold, between the stars
  - "Coasting at half c": toward Cinder, to see the clocks and the sky
  - "Braking into Cinder": at 0.3c, flipped, braking toward Cinder's sphere
- Full `npm test` (compared with `docs/archive/milestone-n-test-failures.txt`), `npm run build`, `npm run flight-check`.
- Update `docs/handoff.md`, `docs/decisions.md`, `CLAUDE.md` ("Current state") and `docs/plan-interstellar.md` (R built).
- Report the ship and home times of the flown 1 g trip to Cinder against the umbrella plan's 1.26 y and 1.35 y, and end with the Flight impact line.

## 4. Optional Gemini jobs (after R10, if the user wants them)
- the planner panel's look and wording
- the HUD clocks' layout
- a subtle speed-streak or glow ahead at very high γ

## 5. Questions for the user (asked before building)

**Answers (user, 2026-12-14):** Q8 yes (the 0.02 floor between the stars); C1 yes; C2 changed (every vessel keeps its own clock); C3 and C6 yes (they were in the same answer as the clocks); C4 the HUD shows the contracted distance and the map shows both; C5 yes; C7 yes.

**Q8 from the umbrella plan: boil-off between the stars.** Today's floor (`boilOffSunFloor` 0.25) loses about 0.125% of deuterium a day. On the 1 g trip to Cinder that is about 44% of unprotected deuterium (counting ship time); on a slow multi-year coast nearly all of it.
- *Recommended:* add a separate, lower floor between the stars, `boilOffInterstellarFloor` = 0.02, used only while the vessel is in the Neighborhood (no star's light at all). The 1 g trip then loses about 4.5%. Inside every star system the floor stays 0.25, so nothing round Halcyon changes. Milestone X's "Zero boil-off cryo" node can later take it to 0.
- Other choices: keep 0.25 everywhere, or leave it as is until the cryo node.

**Choices the outline leaves open (each with a recommendation):**
- **C1. The threshold:** exactly 1% of c, judged on the speed relative to the parent body at the start of each step. *Recommended as written.*
- **C2. Background ships' clocks:** **answered (user, 2026-12-14): every ship runs on its own clock all the time**, flown or not. (The recommendation had been home time for background vessels.)
- **C3. Physics levels in ship time** (1× to 16× take γ times more fixed steps). *Recommended*, so that 1× is the crew's real time. The other choice is to apply ship time only at the rails and deep levels.
- **C4. Contracted distance:** **answered (user, 2026-12-14): the HUD shows the contracted distance; the map shows both** the home distance and the contracted one.
- **C5. The look per star point instead of a full-screen filter** (a departure from the outline's "a Pixi filter"). *Recommended*: exact, cheap, and the sky is only points.
- **C6. Mission time counts ship time.** *Recommended.*
- **C7. Relativistic trips flown with infinite propellant in R** (no drive can do it before Milestone A), and the planner shows the real propellant need. *Recommended.*

## 6. Risks and open points
- **The switch must be the only new work below 1% of c.** The `Object.is` test and flight-check are the safety net; any shared helper touched (for example in `math/`) is checked the same way.
- **Places that assume one clock.** Mission time, the flight report, maneuver-node times, "warp to" targets and event times are home times; only the displays named above change. A grep for `launchedAtS` and `timeS -` in `src/ui/` finds the displays.
- **Burn warp at the deep levels** is new ground: the step rule must keep the trip accurate while a tick stays under its time budget.
- **The departure inside Halcyon's system** crosses 1% of c after about 3.5 days at 1 g, 4.6×10¹¹ m out, still inside Halcyon's sphere: the first relativistic steps happen under the star's gravity. Covered by the R7 trip test.
- **Known Milestone N issue:** an exactly radial escape stops warp as "impact". A relativistic departure is not exactly radial, but the R7 trip test watches for it.
- **Readouts must match the sim:** the planner's numbers and the HUD clocks come from the same formulas the step uses (`math/relativity.ts`).
