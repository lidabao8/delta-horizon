# Milestone 4: Flight interface, map and time warp

> **Approved by the user on 2026-11-14**, with the answers listed at the end ("Answers from the user"). Build 4a, then 4b, step by step without asking again; ask only to depart from the plan or where a step says "stop and report". Written after Milestone 3b, from `docs/roadmap.md` and from reading the code.

**Goal:** the controls a player touches every minute become clickable, visible and precise, and waiting gets shorter. The flight screen shows what the rocket can still do; the map plans and edits burns precisely; time warp goes where the player asks and, in the air, faster than 4×. Nothing that flies today flies differently.

**Proposed split.** The work runs to 17 steps, past the twelve the user set as the limit for one milestone. It is therefore split, as the user suggested:

- **Milestone 4a: the flight screen** (steps A0–A8). The SAS menu, the atmosphere bar, Δv and impact readouts, the flight report and record, the touchdown pause, the spelling. It touches no physics, no warp and no save format.
- **Milestone 4b: map, nodes and time warp** (steps B0–B8). The warp indicator, node editing, warp to a point, measuring, faster physics warp, the Lumen transfer helper. This is where the risk is: rails warp, the main loop and one save format change.

4a goes first because it is safe, it can be checked by a session in the browser, and 4b's warp indicator sits in the HUD layout that 4a settles. Each half has its own status list and its own "before calling it done" list; the user can approve both, or one.

## How to pick this up

1. Read `CLAUDE.md` (the rules), `docs/handoff.md` (state, findings, hand checks), then this file. `docs/archive/milestone-3.md` and `docs/archive/milestone-3b.md` hold the rules for the parts and systems this milestone shows; they are not repeated.
2. Look at the status lists below and at `git log`. Continue from the first unticked step.
3. Once approved, work through the steps in order without asking again. Ask the user only to depart from the plan, where a step says "stop and report", or when a decision here turns out to be wrong.
4. Finish each step completely: code and tests, `npm test` and `npm run build` passing, a look at the game in the browser for anything visible, then tick the step, log any decision in `CLAUDE.md`, and commit.
5. **Consult the advisor** before steps B3 (warp to a point: rails warp and the save format) and B5 (faster physics warp: the loop and the tick), before any other step that turns out to touch the physics core, the orbit code or the save format, and before declaring either half done.
6. Numbers marked as starting values are estimates. Tests and measurements decide the final values; record changes here in the same commit.

## Status

### Milestone 4a: the flight screen

- [x] A0. Look first: the HUD at 75% and 200% and in a small window; what each new item replaces or moves
- [x] A1. Wording: all user-facing text in American spelling ("program", "center", "color")
- [x] A2. SAS mode menu beside the attitude indicator
- [x] A3. Atmosphere bar
- [x] A4. Readouts: Δv left in the stage and the vessel, time to impact, latest braking start (sim, read-only)
- [x] A5. The new readouts on the HUD
- [x] A6. Flight report and flight record when a flight ends
- [x] A7. A short pause between touchdown and the landed screen
- [x] A8. Hints, controls reference, tutorial text, documents and review

### Milestone 4b: map, nodes and time warp

- [x] B0. Records first: a rails-warp golden, a version 6 save mid-warp, and physics warp equal to stepping in every situation
- [x] B1. Time-warp indicator in the KSP style
- [x] B2. Maneuver node editing
- [x] B3. Warp to a point (**orbit code and save format**)
- [x] B4. Measure what a warp tick costs
- [x] B5. Faster physics warp (**the tick and the loop**)
- [x] B6. Lumen transfer helper
- [x] B7. Hints, controls reference and tutorial for 4b
- [x] B8. Documents, hand checks and review

## Hard constraints

- **Nothing that flies today changes.** Every golden record (`golden.test.ts`, `goldenSideParts.test.ts`), `mission.test.ts` and `progression.test.ts` passes with its current designs and expected values. Faster warp changes how long things take in real time, never what happens.
- **Existing golden records and old-format fixtures are never re-recorded.** New ones are added beside them (step B0), recorded on their own file so nothing older is rewritten, and checked with `git diff`.
- **The Milestone 3b design records pin whole objects.** `goldenSideParts.test.ts` stores the whole output of `vesselStats`, `massProps`, `dragProfile` and `contactShape` for five designs. A field added to any of them fails those records, and they may not be re-recorded. New figures (Δv left, time to impact) therefore go in new functions or new readout fields, never as new fields of those four results.
- **The sim stays pure, deterministic and plain data.** Everything the HUD shows that is a number about the vessel comes from a pure function in `src/sim/`, so a test and the HUD agree. Samples for the flight report are gathered by the app from the readouts; the sim does not keep them.
- **One maneuver node per vessel** (unchanged; more nodes are an open question for Milestone 12).
- **Engines are off above 4× physics warp** and rails warp still refuses thrust (`CLAUDE.md`).

## Scope

In (all from the user's decisions):

- A clickable SAS mode menu beside the attitude indicator; an atmosphere bar (blue to black, with an arrow for the rocket); a time-warp indicator in the KSP style.
- Better maneuver node creating, moving, fine editing and deleting. Still one node per vessel.
- Warp to a point: to the node, to a clicked point on the orbit, to the next apoapsis, periapsis or change of sphere of influence. It goes through the shared event finder, so warp never passes an earlier event.
- Faster physics warp: more fixed steps per frame and never a larger step; the highest level set by measuring, not chosen in advance; engines off above 4×; an automatic drop near the ground and when the parachute opens; the indicator never claims a speed the game is not delivering.
- Δv left in the stage and in the vessel, shown during flight; time to impact and the latest moment to start a braking burn.
- A flight report when a flight ends (graphs of altitude, speed and propellant against time, with events marked) and a record of what the flight achieved, in every mode.
- A small Lumen transfer helper: the map marks the next window and can place the node.
- A short pause between touchdown and the landed screen.
- User-facing "programme" becomes "program".

Out (other milestones in `docs/roadmap.md`):

- Several maneuver nodes (Milestone 12, if the user agrees), the full transfer planner for every body (12), the upcoming-events list for every flight (7), target and radial SAS modes (7), a Δv budget in the builder (5).
- Dynamic pressure and temperature in the flight report (10), heat (10).
- Autopilots of any kind (deferred by decision): the readouts say when to burn; the player burns.
- Any new visual effect (Milestone 6) and any change to a part, a body, a launchpad or a tech node.

## Rules

### SAS mode menu (A2)

- One icon per SAS mode (off, hold, prograde, retrograde, maneuver), in a column beside the attitude indicator. The current one is lit. A click sends the same `setSasMode` command the T key's cycle sends.
- In a career, a mode not yet researched is drawn locked, and its tooltip names the node that unlocks it ("Stability system"). Clicking it does nothing; the sim refuses locked modes anyway.
- Maneuver is drawn locked or disabled when there is no node, as the T key skips it today (check the current behaviour in step A0 and keep it).
- Icons differ by shape as well as colour (the colour-vision-safe palette applies).

### Atmosphere bar (A3)

- A horizontal bar near the attitude indicator, blue at the surface fading to black at the top of the atmosphere, with an arrow at the vessel's altitude. The scale is altitude from 0 to the atmosphere's top (`atmosphere.topAltitudeM`), linear (to be looked at in the browser; a pressure scale is the alternative).
- Hidden around a body with no atmosphere, and above the atmosphere's top the arrow sits at the black end.
- Its colours come from the body's appearance data (`skyLowColor`, `skyHighColor`), so another body's air would draw in its own colours.

### Flight readouts (A4)

All are pure functions in `src/sim/` (a new `src/sim/world/flightPlanning.ts` or similar), read-only, tested against the sim.

- **Δv left in the stage and in the vessel**, vacuum and at the current pressure: what the engineer's panel would say for the vessel as it is now, with the propellant it has and the presses still to come (stages before `nextStage` have fired; their lit engines keep burning). Tested: on the pad it equals the builder's figures exactly; after each press of a scripted flight it equals a design built from the remaining parts with the same propellant; a burn of the reported Δv in zero gravity (the existing burn test) empties the stage.
- **Time to impact**: seconds until the vessel's lowest point reaches the ground if nothing is done. On an airless body this is exact (the shared event finder's impact time, as rails warp uses it). In air it ignores drag and says so ("about"). Null when the path does not meet the ground.
- **Latest braking start** (a "suicide burn" readout): how long the player can wait before burning at full thrust straight against the motion still stops the vessel at the ground, from current mass, current full thrust at the current pressure and surface gravity, as constant deceleration. Shown as time and altitude. It assumes a vertical fall, and says so; it ignores the mass lost during the burn, which makes it conservative. Null with no engine lit and propellant to draw, or when climbing.
- **Cost:** these run every frame for the flown vessel only. Δv left calls the engineer's computation; it is cached per blueprint and stage counter and recomputed when the propellant has changed by more than a set amount, so it never costs a frame. The tests check that the cache never gives a value different from a fresh computation by more than that amount.

### Flight report and flight record (A6)

- **Samples** are gathered by the app (`src/app/`) from the readouts every second of game time (every 10 s of game time on rails), for the flown vessel: altitude, surface speed, orbital speed, propellant on board, and the body. Events (staging, ignition, burnout, parachute, landing, SOI changes, science, milestones) are marked at their times. Samples are capped (oldest thinned) so a long flight stays small.
- **When it shows:** with the landed summary, the "flight ended" panel after a loss, after recovery, and from the pause menu ("Flight report") at any time.
- **The report:** three small graphs against time (altitude, speed, propellant), the events as ticks with their names on hover, drawn with the HUD's own DOM or a canvas, no new library.
- **The record** ("what the flight achieved"): highest altitude, top speed, bodies reached, landings, first-ever events of this flight (milestones in a career; in Sandbox the same list without rewards), science recorded (career), and the Δv used. The same in every mode.
- **Not saved** (user decision): the samples live in the app for the current session. A reload or a loaded save starts the report from that moment, and says so.

### Touchdown pause (A7)

- After the flown vessel's `landed` event, the landed summary waits a short time (starting value 1.5 s of real time, in the app's own settings, not the sim's tuning) so the vessel is seen to settle. The sim's event and its timing do not change. A crash panel is not delayed; the pause applies to landings only.
- If the player presses a key or the vessel lifts off again in that time, the summary is not shown.

### Warp indicator (B1)

- A row of arrows, one per warp level, lit up to the current level; physics levels in one colour, rails levels in another, with the factor written beside them ("4×", "1,000×"). Clicking an arrow sends `setWarp` to that level.
- When a level is refused, the indicator says why for a few seconds (thrusting, in air, about to hit). These reasons are today's `warpRefused` reasons plus B5's ("engines on above 4×", "close to the ground").
- **It shows the speed the game is delivering**, not only the level asked for (B5): when a frame cannot afford its steps, the delivered factor is shown, and the arrows above it are drawn as not reached.

### Maneuver node editing (B2)

- **Select:** clicking the node selects it; its panel opens. Clicking the orbit elsewhere still places (moves) the node, as today.
- **Panel** (beside the map): prograde and radial Δv, total Δv, time to the node, burn time, start-burn-in, and the resulting orbit's apoapsis and periapsis or encounter. Each Δv has − and + buttons; the mouse wheel over a handle changes that component. Steps of 1, 10 and 100 m/s (Shift and Alt choose), starting values.
- **Move in time:** buttons to move the node earlier or later by a step (1 s, 10 s, 1 min) and by one whole orbit (for a closed orbit). Dragging the node along the orbit stays.
- **Delete:** a button on the panel. The Delete key already removes the node on the map (`deleteSelected`); keep it.
- **Clearer handles:** larger hit areas, the hovered handle highlighted, the four directions labelled on hover.
- All editing goes through the existing `setNode` and `removeNode` commands; no new sim command is needed. Locked in a career until Orbital navigation, as today.

### Warp to a point (B3)

- **Targets:** the node (warp stops where it stops today: `warpStopBeforeBurnS` before the burn should start); a clicked point on the orbit (the time the vessel reaches it, on this orbit or the next); the next apoapsis; the next periapsis; the next change of sphere of influence.
- **How it stops:** the world holds an optional warp target (`warpTargetS`, an absolute time, and what it is for). Rails warp treats it as one more stop, compared in the same place and the same way as the vessels' events and the node's stop (`railsTick`), so warp never passes an earlier event. At the target, warp drops to 1× with a `warpStopped` event whose reason is `target`.
- **Which earlier events end a warp-to:** only the **active vessel's**. Today an unattended vessel's event (it is lost, or changes sphere of influence) lets warp carry on, and it still will. An active-vessel event that stops warp today (atmosphere, impact, the burn) stops it and drops the target, and the message says what stopped it. **New:** an active-vessel change of sphere of influence before the target also stops warp and drops the target, because the target time belongs to the old orbit. Today warp carries on through such a change; it still does when no target is set.
- **Warp to the next change of sphere of influence** stops just after the change is applied, so the player is already in the new body's sphere.
- **Refused, with a reason,** when there is no such point: no apoapsis on an escape path, no periapsis ahead, no change of sphere of influence found (the finder returned `searchHorizon` or nothing), or a clicked point the vessel will not reach.
- **Physics warp to a target** (in air, or with the engines on): the target also stops physics warp, at the first step at or after it; the same rule.
- **Cleared** when reached, when warp is stopped by the player or by an event, when the active vessel changes, and on a stage press or throttle (as rails warp ends today).
- **Save format 7:** `warpTargetS` (and its kind) are part of the world, so a save taken mid-warp loads and continues to the same stop. **The warp level is saved as its kind and factor** (physics 4×, rails 1,000×) instead of as an index into the list of levels: B5 inserts physics levels, which shifts every rails index, so a saved index would load at the wrong speed. In memory the world keeps `warpIndex` as now. Migration from 6: no target, and the old index turned into kind and factor through the version 6 list of levels (1, 2, 3, 4, then 10 to 100,000). A version 6 fixture mid-rails-warp is taken in B0 before the change. One format bump covers both.
- **Messages and sounds for the new reasons:** `eventMessages.ts` and `eventSounds.ts` choose the `warpStopped` and `warpRefused` wording and sound with conditional expressions, not exhaustive switches, so a new reason (`target`, `soiChanged`; B5's `ground`, `parachute`, `aboveFourEngines`) would silently read "time to burn" and sound the warning. B3 turns both into exhaustive switches, with a test per reason.
- **The shared event finder:** apoapsis and periapsis times come from the orbit's elements (`timeToApoapsis`, `timeToPeriapsis`, which the HUD already uses); the SOI time from `findNextEvent`. A target is a time, not a new event kind, so `findNextEvent` itself and map prediction do not change.
- **Found in the code:** the maneuver node's warp stop is computed in `railsTick`, not in `findNextEvent`, although `CLAUDE.md` lists the node among the event finder's events. B3 keeps the node and the target together in `railsTick`'s stop list and corrects `CLAUDE.md`'s wording, rather than moving the node into the finder (the map's prediction does not need it there).

### Faster physics warp (B4, B5)

The user's rules (approved 2026-11-14), with how they are met:

1. **More fixed steps per frame, never a larger step.** New physics levels run that many `stepPhysics` calls per tick, as 2–4× do today. The step stays 1/60 s.
2. **The levels: 8× and 16× are added; 16× is the top** (user decision, 2026-11-14). B4 measures that a tick at 16× fits the frame with margin on a busy scene (the "Many flights" scenario and a 30-part booster rocket with debris). A session measured 2–10 µs per step on an Apple M5, so it very likely does; **if it does not, stop and report** rather than lowering the level. What 16× changes in play is listed under "Things done once per tick" below.
3. **Engines off above 4×.** Choosing a level above 4× with the throttle open is refused (`warpRefused`, reason `thrusting`), and opening the throttle above 4× drops to 4×. The ion-engine rule ("burns take minutes at physics warp") stands. **The rails fallback is clamped too:** today, when rails warp is refused, `setWarp` falls back to the top physics level. With levels above 4×, a thrusting vessel would land above 4×, so the fallback for a thrusting vessel is 4×. In air without thrust, it is the highest level allowed there.
4. **Automatic drop, only above 4×.** At 4× and below nothing changes: the golden record `career-hop` opens its parachute and lands at 4×, so a drop there would change an existing record. Above 4×, warp drops **to 4×** (user decision) when the time to impact (A4) falls below a tuned value (starting value 10 s of game time), or the lowest point is below a tuned height (starting value 500 m) while descending, and when the parachute opens. Afterwards the player may choose any level up to 4×. Levels above 4× are refused (reasons `ground`, `parachute`) while those conditions hold. Values in `data/tuning.json`.
5. **The indicator never claims a speed the game is not delivering.** The loop measures game seconds per real second over the last second. If a level's steps do not fit (the loop's catch-up cap drops time), the delivered factor is shown and the level falls to the highest one that fits.
6. **Drops happen at the step, not the tick.** The throttle, ground and parachute conditions are checked after every step inside the tick; when one fires, the tick stops stepping at that level. The safety property is stated by step count: N steps flown at any level give the same vessels, bit for bit, as N single steps. Only the vessels are compared, not `warpIndex` or the career, which is updated once per tick.

Things done once per tick, not once per step, are listed and checked in B4: the career update (situations are sampled once per tick: at 16× a tick spans more height, so bands could be skipped on a fast climb or fall), science sampling, the HUD, the hint and tutorial checks, audio levels and autosave timing. Input is read per tick, so at 16× one tick of held throttle is 16 steps; above 4× the engines are off, so throttle does not apply, but steering (with SAS off) does: B5 tests that a held steering key turns the vessel the same in game time at every level.

## Steps

### A0. Look first

- Read the HUD (`src/ui/hud/`, `hud.css`) and measure it in the browser at 75%, 100% and 200% interface size and in an 800 × 600 window: where an SAS column, an atmosphere bar and new readouts can go without overlap.
- Check what the T key does with maneuver mode when there is no node, how `warpRefused` reasons reach the screen, and what the landed and crash panels show today.
- Write the findings here, and anything the code contradicts in `docs/handoff.md`.

**Tests:** none. **Physics core:** no. **Save format:** no.
**Done when:** the layout for A2–A5 is decided and written here.

**Found (2026-11-14):**

- **The HUD today** is a clock panel at the top left and a bottom-centre cluster of three panels: the left column (altitude, vertical, horizontal, apoapsis, periapsis, mass), the attitude dial with the velocity reference under it, and the right column (throttle, propellant, next stage, SAS, parachute, legs, warp). At 100% in a 1,024 × 768 window the cluster is 636 × 180 px. The node panel floats at a fixed 13.2 rem above the bottom, so a taller cluster would run into it.
- **Interface size is capped to fit** (`effectiveUiScale`): the chosen size is lowered until a 660 px wide, 460 px tall layout fits the window. In 1,024 × 768 the cap is about 155%, so 200% is never drawn there; in 800 × 600 it is about 120%. A wider cluster needs the 660 px figure raised.
- **T with no node** skips Maneuver (`nextSasMode` leaves it out), and in a career skips modes not researched.
- **`warpRefused`** reasons (`thrusting`, `atmosphere`) reach the screen only as a message from `eventMessages.ts`; the HUD's Warp line shows the level as text ("1×").
- **The landed panel** shows "Landed on …" (or "First landing on …"), the touchdown speed and three figures (flight time, highest altitude, top speed); the crash panel ("Flight ended") gives the cause and the same three figures. Both appear on the step the event fires.

**Layout decided:**

- **SAS menu (A2):** a column of five icons inside the dial's panel, to the left of the dial. It replaces the SAS text line in the right column, and becomes the tutorial's "sas" target.
- **Atmosphere bar (A3):** under the dial, the dial's width, above the velocity reference line.
- **Δv left (A5):** two lines under the propellant gauge in the right column: "Stage Δv" and "Total Δv".
- **Impact and braking (A5):** two lines at the bottom of the left column, shown only when the rule allows, so the columns stay about even (eight lines each at most).
- **The node panel** moves into a column with the cluster, so it always sits just above it, whatever the cluster's height.
- The layout width used by the interface-size cap goes from 660 to 720 px for the SAS column.

### A1. Wording

- "programme" becomes "program" in user-facing text: two places today (the funds-floor note in `careerScreens.ts` and the default save name in `mainMenu.ts`). Comments may change with them.
- All user-facing text becomes American (user decision): also "centre" (Space centre, centre of mass and of thrust), "colour" (settings), "metre" and any others found by a search, in UI text, hints, the tutorial, messages and data shown to the player (part and node descriptions). Identifiers, file names, data keys and save contents do not change: an old save's name "My space programme" stays as the player typed it.

**Tests:** a test that no user-facing string under `src/ui`, `src/app` and `data` contains the replaced spellings (a list of words; comments excluded).
**Physics core:** no. **Save format:** no.
**Done when:** the search finds none; the browser shows the new wording.

### A2. SAS mode menu

The rules above. A small DOM component beside the attitude indicator, fed by the HUD state (current mode, the modes allowed, whether a node exists).

**Tests:** the menu's state as a pure function (lit, locked with the unlocking node's name, disabled), and that a click produces the same command as the key.
**Physics core:** no. **Save format:** no.
**Done when:** in the browser, every mode can be chosen by clicking, a new career shows prograde locked with "Stability system", and nothing overlaps at 75% and 200%.

### A3. Atmosphere bar

The rules above.

**Tests:** the arrow's position as a pure function (0 at the surface, 1 at and above the top, hidden without air).
**Physics core:** no. **Save format:** no.
**Done when:** in the browser, the arrow climbs through the bar on an ascent and the bar is gone around Lumen.

### A4. Readouts

The rules above, as pure functions with their tests. `FlightReadouts` gains fields; `vesselStats` and the other recorded results do not (see Hard constraints).

**Tests:** Δv left equals the engineer's figures on the pad and after each press of a scripted boosted flight (within 0.5%, as Milestone 3 step 6's checks); a zero-gravity burn of the reported stage Δv empties the stage; time to impact on Lumen equals the time rails warp's impact stop uses; the braking start, followed by a scripted full-thrust burn, stops above the ground in a vertical fall on Lumen for three masses; every readout is null where it should be; the cache agrees with a fresh computation; the readouts change nothing (a world compared before and after).
**Physics core:** no (read-only). **Save format:** no.
**Done when:** the tests pass and the goldens are unchanged.

**Built (2026-11-14):** `src/sim/world/flightPlanning.ts`. The three readouts are a separate function, `planningReadouts`, rather than new fields of `FlightReadouts`: the career update calls `flightReadouts` every tick, and Δv left must not run there. The HUD calls `planningReadouts` for the flown vessel only. Δv left flies the engineer's computation (`vesselStats`) on the vessel as it is, the presses already made counted as one; it is cached per blueprint and stage counter and recomputed when the propellant changes by more than 0.05% of the vessel's mass or the pressure by more than 250 Pa (the test bounds the lag at 2 m/s). Time to impact uses the event finder's own `timeToRadius`, except on a path so close to straight down that the conic formulas lose accuracy, where a radial Kepler solution is used (rails warp has the same weak spot; see `docs/handoff.md`). The braking start takes the surface speed as a vertical fall.

### A5. The new readouts on the HUD

> **Changed after the advisor's review of 4a:** the braking start is given only when the fall is within about 27° of vertical (sideways speed at most half the downward speed); otherwise the line reads "Slow sideways speed first", because a vertical model calls a shallow descent from orbit "too late".

- Δv left: stage and vessel, in the right-hand column under the propellant gauge.
- Time to impact and braking start: shown only when descending towards the ground below a height (starting value 20 km) or when the time to impact is under a few minutes; otherwise hidden, so the HUD does not fill up in orbit.

**Tests:** the show-or-hide rule as a pure function.
**Physics core:** no. **Save format:** no.
**Done when:** in the browser, the Δv left falls as a stage burns and steps at a separation; the braking line appears over Lumen and, flown by hand, stops the lander above the ground.

### A6. Flight report and flight record

The rules above.

**Tests:** the sampler (thinning keeps the first and last samples and every event; a rails span adds samples at the coarser rate); the record from a scripted career flight (milestones and science match the career's own ledger) and from a Sandbox flight (the same list without rewards).
**Physics core:** no. **Save format:** no (the report is not saved).
**Done when:** in the browser, a crash, a landing and a recovery each show the report, and its events line up with the messages seen during the flight.

### A7. Touchdown pause

The rules above.

**Tests:** the delay as a small pure state machine (shown after the pause; cancelled by a key or a lift-off; a crash not delayed).
**Physics core:** no. **Save format:** no.
**Done when:** in the browser, a landing on Lumen settles before the summary appears.

### A8. Hints, controls, tutorial, documents, review

- The hints that tell the player to press T for SAS also mention the menu; the controls reference lists the clickable SAS menu; the tutorial's SAS step points at the menu (its text only; its steps are unchanged).
- `docs/handoff.md` (state, hand checks), `docs/design-status.md` (§3 flight, §14 game shell), `CLAUDE.md` (decisions). The advisor reviews 4a.

**Tests:** all of them; the tutorial and hint tests updated for the new text only.
**Done when:** the list "Before calling 4a done" is satisfied.

### B0. Records first

Before warp is touched:

- **A rails-warp golden** (`src/sim/world/goldenWarp.test.ts`, its own files): the "On the way to the moon" scenario warped at the top rails level until it reaches Lumen, changes sphere of influence and is stopped before the ground; and a low-orbit vessel with a node, warped until warp stops before the burn. Full snapshots (`fullWorldSnapshot`) and every event field. Today no golden covers rails warp.
- **A version 6 save taken mid-rails-warp**, with where it goes over the next ticks, written once (`src/sim/save/fixtures/save-v6-warp*.json`), for B3's migration.
- **Physics warp equals stepping, in every situation.** `warp.test.ts` already checks that 50 ticks at 4× equal 200 steps for a coasting vessel in orbit. Extend it to a burning ascent through the air, a parachute descent and a touchdown with legs, at every physics level offered; B5 adds its new levels to the same test.

- **Warp levels by factor, not index.** B5 inserts physics levels, which shifts every rails index. B0's records therefore store the warp factor and kind, not `warpIndex` (`fullWorldSnapshot` keeps `warpIndex`, so these records use a snapshot that replaces it), and their scripts choose levels by factor (a helper, `warpIndexOf(factor)`). Otherwise B5 would break records that may not be re-recorded. (The older records store `warpIndex` too, but only ever use 1×–4×, whose indices B5 does not move: the new levels go after 4×.)

**Tests:** the new goldens pass on today's code and fail when a constant is nudged (checked once by hand, then reverted); `git diff` shows no older record changed.
**Physics core:** no (tests only). **Save format:** no (the fixture records version 6).
**Done when:** the records exist and pass.

**Recorded (2026-11-14):** `src/sim/world/goldenWarp.test.ts` with `golden/warp-transfer-to-lumen.json` (top rails warp: into Lumen's sphere at tick 11, stopped before the ground at tick 14), `golden/warp-low-orbit-node.json` (1,000× until the stop before the burn), and `save/fixtures/save-v6-warp.json` with `save-v6-warp-after.json` (a version 6 save at 10,000× rails warp, then 150 ticks). Snapshots and scripts use the warp level by kind and factor (`warpWorldSnapshot`, `warpIndexOf` in `src/sim/testing/golden.ts`). Each record failed when `warpStopBeforeImpactS` and `warpStopBeforeBurnS` were nudged by hand, and passed once they were put back. `warp.test.ts` checks physics warp against single steps for a burning ascent, a parachute descent and a touchdown on legs at every physics level in the tuning. No older record or fixture changed.

### B1. Warp indicator

The rules above, for today's levels; B5 adds levels and the delivered speed.

**Tests:** the indicator's state as a pure function (lit arrows, kind, label, refusal text).
**Physics core:** no. **Save format:** no.
**Done when:** in the browser, clicking an arrow sets that level, a refused rails level in the air says why, and the indicator reads at a glance at 75% and 200%.

### B2. Maneuver node editing

The rules above.

**Tests:** the panel's figures as pure functions of the node (they equal `nodeInfo` and the prediction); fine steps change the node by exactly the step; moving by a whole orbit keeps the predicted orbit after the burn; deleting clears it. The map's prediction code is unchanged.
**Physics core:** no. **Save format:** no.
**Done when:** in the browser, a Lumen encounter can be set up with the panel alone, without dragging a handle.

### B3. Warp to a point

The rules above. **Consult the advisor first** on the warp target in the world and the save format change.

- Sim: `warpTargetS` (and kind) in `WorldState`; a `setWarpTarget` command (and clearing); `railsTick` and the physics tick stop at it by the rules above; a `warpStopped` reason `target`.
- Save format 7: schema, migration (6 → 7: no target), the B0 fixture loads and continues bit-for-bit, a save taken mid-warp-to loads and stops at the same point.
- UI: in the map's node panel "Warp to node"; on a click on the orbit a small menu ("Place node here", "Warp to here"); buttons or keys for "next Ap", "next Pe", "next SOI change". Keys are new bindable actions, defaults chosen from keys no action uses.

**Tests:** warp to apoapsis stops exactly at the apoapsis time (rails stops are exact in time); to a clicked point, at the time that point is reached; an earlier atmosphere entry, impact stop or SOI change of the active vessel stops warp first and drops the target, while an unattended vessel's event does not; warp to the next SOI change stops just after it; each refusal (escape path, nothing found) gives its reason; warp to the node stops where it stops today; the B0 rails golden is unchanged with no target set; saving mid-warp and loading reaches the same stop bit-for-bit; a version 6 save at every warp level loads at the same factor; one message and sound test per `warpStopped` and `warpRefused` reason.
**Physics core:** the rails warp tick (orbit code). **Save format: yes (6 → 7).**
**Done when:** the tests pass, the B0 goldens and every older record are unchanged, and in the browser each kind of warp-to stops where the map said it would.

**Built (2026-11-14), with the advisor's corrections:** the target carries its vessel's id and is dropped at the top of a tick whenever that vessel is not the one flown (or a node target's node is gone), besides the explicit clears. A node target stops in `railsTick`'s existing burn-stop branch, so it stops where warp stops for the burn by construction; a change-of-sphere target stops on the change itself, never on a separately computed time. Extra refusals: a change of sphere when the air or the ground comes first, an apoapsis at or beyond the edge of the sphere, a point not ahead, standing on the ground. Save format 7 was checked with doctored level lists (physics `[1, 2, 3, 4, 8, 16]`): the version 6 fixture loads at every old level with the same factor, and the B0 transfer record comes out the same. Keys: J (next apoapsis), K (next periapsis), L (next change of sphere); buttons Ap, Pe and SOI in the clock panel; "Warp to node" on the node panel; a click on the orbit offers "Place node here" (with Orbital navigation) and "Warp to here". **Found:** across a change of sphere of influence, a reloaded world and an unbroken one end up a few last digits apart, with or without a target, because rails warp re-searches the next event from the load time; it was not fixed (a fix would change the B0 records); see `docs/handoff.md`.

### B4. Measure what a warp tick costs

Measurement only; no level is added here.

- A benchmark script (`npm run bench:warp`, not part of `npm test`) that times `tickWorld` at physics warp for 1, 4, 8 and 16 steps per tick on: the "Many flights" scenario, a 30-part booster rocket in the air with its dropped boosters nearby, and a parachute descent. It reports the median and worst tick in milliseconds. Starting point: a session on an Apple M5 Mac measured 2–10 µs per `stepWorld` (about 5 µs for a 16-part booster rocket while burning, 10 µs for "Many flights"), which suggests the sim's arithmetic is not the limit.
- In the dev build, the developer menu shows the time spent in the sim, in drawing and in the HUD per frame, so the same split can be read in the browser.
- The list of things done once per tick (see Rules) is checked in the code, with what each would do at 16×.
- **Confirm** that 16× fits by the rule above, and write the figures here. If it does not, stop and report.

**What a session can measure:** the benchmark, on whatever machine it runs on (this session's was an Apple M5 Mac, model Mac17,3; whether it is the user's MacBook Air is not known), and the browser's frame split, but only while the browser pane is visible: a hidden pane draws about one frame a second.
**What needs the user's MacBook Air:** the frame rate and frame split in a normal browser window at the chosen levels, with a 30-part rocket and "Many flights" (hand check 2 extended), and whether control feels right at those levels.
**Tests:** none (measurement). **Physics core:** no. **Save format:** no.
**Done when:** the figures are written here, 16× is confirmed (or reported), and what still needs the reference machine is written down.

**Measured (2026-11-14)** with `npm run bench:warp` (`bench/warpTick.measure.ts`, outside `npm test`) on this session's machine, an Apple M5 (model Mac17,3; whether it is the user's MacBook Air is not known). Levels 8× and 16× were put into a copy of the tuning for the measurement only. 300 ticks after 30 of warm-up, per scene and level, in milliseconds per tick:

| Scene | 1× median / worst | 4× | 8× | 16× median / p99 / worst |
|---|---|---|---|---|
| Many flights (13 vessels, the pad rocket and four landers in physics) | 0.019 / 0.145 | 0.060 / 0.240 | 0.076 / 0.442 | 0.078 / 0.250 / 0.264 |
| 29-part booster rocket in the air, a dropped pair of boosters nearby (5 vessels) | 0.011 / 0.094 | 0.037 / 0.106 | 0.022 / 0.120 | 0.041 / 0.183 / 0.189 |
| Parachute descent | 0.004 / 0.009 | 0.014 / 0.192 | 0.030 / 0.107 | 0.028 / 0.075 / 0.110 |

**16× is confirmed:** the worst tick seen at any level, 0.44 ms, is under 3% of a 60 Hz frame (16.7 ms). The sim's arithmetic is not the limit; drawing is (in the browser pane: about 0.4 ms of drawing and 0.3 ms of HUD per frame in "Many flights", read from the developer menu's new line "sim · draw · HUD").

**Things done once per tick, checked in the code, and what each does at 16×** (a tick is 16 steps, 0.27 s of game time):

- **Career update and science sampling** (`updateCareer`, once per tick in `tickWorld`): situations are sampled every 0.27 s of game time instead of every 0.07 s. Bands are kilometers deep, so only a band crossed in under 0.27 s could be missed; B5 tests a normal ascent and a parachute descent at the top level.
- **The flight scene's statistics and the flight report's samples** (`FlightScene.step`, `logTick`): read once per tick; the highest altitude and top speed may miss a peak between two ticks by up to 0.27 s of flight (small; the report samples every game second anyway).
- **The HUD, hints, tutorial, audio levels** (`frame`): once per drawn frame, from the readouts; unaffected by the level. Hints and the tutorial move on by state, and every event still reaches them.
- **Autosave**: by real time; unaffected.
- **Input**: read per tick. Held throttle moves the throttle per tick, but engines are off above 4×. A held steering key sets `steer`, which stays set for every step of the tick, so the vessel turns the same in game time at every level (B5 tests it).

**What needs the user's MacBook Air:** the frame rate and the developer menu's split in a normal browser window at 16× with a large booster rocket and "Many flights" (hand check 2, extended), and whether control feels right at 8× and 16× (hand check 24).

### B5. Faster physics warp

The rules above. **Consult the advisor first** on the tick, the loop and the per-tick work.

- `data/tuning.json`: the new physics levels (from B4), the drop height and time, and whether the drop goes to 1× or 4×. Tuning schema and this file's table.
- The sim: refusing levels above 4× with the throttle open, dropping to 4× when the throttle opens, the automatic drops (near the ground, parachute opening) as warp changes inside the tick with a `warpStopped` reason (`ground`, `parachute`).
- The app: the loop reports delivered game seconds per real second; the level falls to the highest that fits when frames cannot afford it; the indicator shows the delivered factor.

**Tests:** N steps at every level give the same vessels, bit for bit, as N single steps (B0's test, with the new levels, compared by step count); every golden unchanged (`career-hop` in particular, which lands at 4×); the rails fallback for a thrusting vessel lands at 4×; a drop fires at the step its condition is met, not at the end of the tick; a parachute descent and a coast from engine cut-off to apoapsis timed at each level (game time identical, real time shorter); the throttle refusal and drop; the automatic drops fire at their thresholds; science sampling at the top level still records each band on a normal ascent and on a parachute descent; the loop's delivered-speed figure as a pure function of frame times.
**Physics core:** the tick (`tickWorld`) and the main loop; RK4 and the step are not touched.
**Save format:** no further change: B3's format 7 already saves the warp level as kind and factor, so inserting levels moves nothing. (A save made at a new level, loaded by an older build, is not supported, as with any newer save.) B5 must come after B3.
**Done when:** the tests pass, the goldens are unchanged, and in the browser (pane visible) a parachute descent at the top level takes the expected real time and drops to 1× when the parachute opens.

> **Contradiction in this plan, followed as the user decided:** the "Done when" above and hand check 8 say the drop goes to **1×**; the user's answer 4 (below) says **4×**, and rule 4 says 4×. Built: the drop goes to 4× (`fastWarp.dropToFactor`).

**Built (2026-11-14), with the advisor's corrections:** levels 1, 2, 3, 4, 8 and 16 (`physicsWarpLevels`); `fastWarp` in `data/tuning.json` (`enginesUpToFactor` 4, `dropToFactor` 4, `dropWithinImpactS` 10, `dropBelowM` 500). One rule for engines, the same one rails warp uses (`engineStatus(...).burning`), applied when a level is chosen, after the tick's commands and after every step; 4× is found by factor. A level above 4× is refused while an engine burns (`thrusting`), the ground is close (`ground`) or the parachute is open and the vessel not landed (`parachute`), and the request lands at 4×. After every step above 4× the same rules can drop the warp to 4× (`warpStopped` `engines`, `ground` or `parachute`, carrying `toFactor`; worded "slowed to 4×"; any "warp to" target is kept), and that tick stops stepping. A refused rails level falls back to 4× for a thrusting vessel or near the ground, and to 16× in air otherwise. The level list was changed alone first, and every record, the mission and the career passed before any rule was written; the tests that stated the old rules were changed: the level list (`warp.test.ts`, `catalog.test.ts`), the thrusting fallback (now 4×), and the equals-stepping test (now compared by the number of steps actually flown, warp events left out). The tuning check that rails levels be faster than the top physics level was dropped: 16× physics now sits before 10× rails, so the warp-up key from 16× slows time (the user is asked about this). The app's warp meter (`src/app/warpMeter.ts`) keeps about a second of counted frames (in flight, a vessel flown, a physics level, nothing paused or open); it shows the delivered speed past a 10% shortfall and steps the level down to the fastest that fits only after a shortfall lasting a second over at least three frames; frames over 0.5 s (stalls, resumes) and frames that do not count start it again. B4's benchmark, run again with the per-step checks: worst tick 0.5 ms at 16×.

**Found:** in the tracking station nothing is flown, so physics warp runs one step per tick at every physics level: the warp-up key passes through five levels (2× to 16×) that all run at 1× before reaching 10× rails (three before this step). Not changed; reported to the user.

### B6. Lumen transfer helper

- On the map, around Cradle: a marker on the orbit where the next transfer burn to Lumen starts (the phase angle for a Hohmann-like transfer from the current orbit), with the time until it and the Δv it needs.
- A button "Place node for Lumen" sets the maneuver node there with that prograde Δv. The player can then fine-tune it with B2's panel and warp to it with B3. Locked in a career until Orbital navigation (it places a node).
- Only from a closed orbit around Cradle, roughly circular (eccentricity below a tuned value); otherwise it says why it cannot help.
- The full planner for every body is Milestone 12; this helper is written so that it can become part of it (pure function: orbit, target body, time → burn time and Δv).

**Tests:** from the "Low orbit" scenario the placed node's predicted path meets Lumen's sphere; the scripted pilot's own transfer (which waits for the same phase angle) agrees with the helper's time within a few seconds; it refuses from a highly eccentric orbit and around Lumen.
**Physics core:** no (prediction and node only). **Save format:** no.
**Done when:** in the browser, from low orbit, one click places a node that the map shows meeting Lumen.

**Built (2026-11-14):** `transferWindow` (`src/sim/orbit/transfer.ts`, a new pure function; no existing orbit code changed): from a closed orbit around Lumen's parent no more eccentric than `transferHelperMaxEccentricity` (0.1) and going round the same way, the time the moon leads by half a turn less its travel during the transfer (refined on the real orbit), and the prograde Δv by vis-viva that lifts the far point to the moon's orbit. Refusals: not around Cradle, an open path, too eccentric, the wrong way round. On the map, an upward chevron marks the window on the orbit, and a "Lumen transfer" panel (left of the map, above the node panel) gives the time and Δv and the button "Place node for Lumen" (disabled in a career until Orbital navigation). Tested: from low orbit the node's predicted path meets Lumen's sphere; the scripted pilot departs within 10 s of the helper's time (the pilot aims within 0.01 rad, about 8 s). Checked in the browser: one click placed an 878.6 m/s node that meets Lumen.

### B7. Hints, controls reference and tutorial

The map hint mentions the node panel and warp-to; the warp hint mentions the faster levels and why they refuse; the controls reference lists the new actions; the tutorial's warp and node steps point at the new controls (text only).

**Tests:** hint and tutorial tests for the new text.
**Done when:** the texts name the bound keys and the browser shows them.

### B8. Documents, hand checks and review

`docs/handoff.md`, `docs/design-status.md` (§4 navigation and map, §11 technical notes), `CLAUDE.md` (decisions; the event finder wording from B3; the save format version). The advisor reviews 4b.

**Done (2026-11-14).** The advisor's review of 4b asked for: a look at 4b's screens at other sizes (below); the records checked again (no old record or fixture, and none of B0's, changed; `golden.test.ts` changed only where two `serializeSave` calls, run only when a fixture is missing, gained the catalog argument); its own words for "Warp to node" once the burn is due (`burnNow`: "It is already time to burn"); and `CLAUDE.md` brought up to date (physics warp to 16×, `npm run bench:warp`, the warp records outside `golden:update`).

**Sizes measured in the browser** with the map open, the Lumen helper and the node panel both showing. The map's left column is now fitted each frame to stop above the HUD where the two overlap side to side, and to reach the window's foot where they do not; the HUD's node strip steps aside while the node panel is open (it shows the same figures).

| Window, interface size | Left column | Clock panel and warp row |
|---|---|---|
| 1,024 × 768, 100% | fits whole | fits |
| 1,024 × 768, 75% | fits whole | fits |
| 1,024 × 768, 200% (capped to about 142%) | scrolls | fits |
| 800 × 600, 100% | scrolls | fits |

At large sizes in small windows the HUD at the bottom is so wide that it lies under the left column on either side, so the column scrolls; capping the interface size to fit the map would have limited it to about 100% on a 768 px tall screen. On a MacBook Air window at 100% (about 1,470 × 830) the HUD leaves the left side free and the column fits whole (by arithmetic, not looked at). Hand check 21 covers it.

## Records

| Record | When | Why |
|---|---|---|
| Rails-warp golden: to Lumen and down; to a node | B0, before B3 | No golden covers rails warp today; B3 changes `railsTick` |
| Version 6 save mid-rails-warp, and where it goes | B0, before B3 | B3 changes the save format; written once |
| Physics warp equals stepping in the air, burning, under a parachute, landing | B0, extended in B5 | B5 adds levels; this is the property that makes them safe |
| (none for 4a) | | 4a changes no flight; its readouts are tested against the sim directly |

Existing records (`golden.test.ts`, `goldenSideParts.test.ts`, the old-format fixtures) are not re-recorded.

## Hand checks this milestone adds

### 4a

1. **The SAS menu and the atmosphere bar.** Launch, fly to orbit using only the mouse for SAS (click Prograde after the turn). Are the icons and the bar readable at a glance? In a new career, is it clear why Prograde is locked?
2. **The Δv and braking readouts.** On the way down to Lumen, wait for the braking line, start the burn when it says, and land. Did the readout help, and did it trust the right moment?
3. **The flight report.** Crash a rocket on purpose, then land one. Read each report: do the graphs and events tell the story of the flight?
4. **The touchdown pause.** Does the lander visibly settle before the summary appears, without feeling slow?
5. **Interface size.** Settings → Interface size at 75% and 200%: does anything overlap on the MacBook's screen?

### 4b

6. **Node editing with the mouse.** From low orbit, set up a Lumen encounter using only the node panel's buttons, then only the mouse wheel on the handles.
7. **Warp to a point.** Warp to apoapsis, to periapsis, to a clicked point and to the node: does each stop where expected, and does an earlier event stop it with a clear message?
8. **The new warp levels.** Under a parachute and on a coast up to apoapsis, use the top physics level. Does control feel right, does it drop to 1× near the ground and when the chute opens, and does the indicator ever claim more than it delivers? On the MacBook Air, does the frame rate stay near 60 at the top level with a big rocket?
9. **The Lumen helper.** From low orbit, place the node with one click and fly it.

After this milestone about 25 checks wait. `docs/roadmap.md` part 8 says which should be done before which later milestone.

## Before calling 4a done

- Steps A0–A8 are ticked.
- `npm test` and `npm run build` pass; every golden record, `mission.test.ts` and `progression.test.ts` pass unchanged; `git diff` shows no record or fixture rewritten.
- The new readouts are pure, tested against the sim, and change nothing.
- The advisor has reviewed 4a.
- `docs/handoff.md` lists 4a's hand checks; `CLAUDE.md` and `docs/design-status.md` are updated.
- The user has been told what could not be checked by a session.

## Before calling 4b done

- Steps B0–B8 are ticked.
- `npm test` and `npm run build` pass; every golden record (B0's included), `mission.test.ts` and `progression.test.ts` pass unchanged; `git diff` shows no record or fixture rewritten.
- Save format 7 has its migration, its schema, the version 6 fixture and a test that the fixture loads and continues bit-for-bit.
- The top physics level is set from B4's measurement, and what needs the reference machine is written down.
- Every test listed in `CLAUDE.md` still exists and passes.
- The advisor has reviewed B3, B5 and 4b as a whole.
- `docs/handoff.md` lists 4b's hand checks; `CLAUDE.md` and `docs/design-status.md` are updated.
- The user has been told what could not be checked by a session.

## Answers from the user (2026-11-14)

1. **Spelling:** all user-facing text moves to American spelling (A1). Documentation written from now on uses American spelling too; existing documents are not rewritten for it.
2. **Hand checks:** the user flew the Lumen mission by hand and found the frame rate fine. Audio is not a focus for now. The other checks were not done; the user assumes they are fine.
3. **Flight report:** kept for the session only, not saved.
4. **Automatic warp drop:** to 4×, and only above 4×.
5. **Split:** both halves approved, built in order: 4a, then 4b.
6. **The Milestone 3b findings:** decided. The vacuum engine now also requires the Stability system; boosters carrying less than a stack at the same mass is accepted.
7. **Top physics warp level:** 16× (levels 1, 2, 3, 4, 8, 16).
