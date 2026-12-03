# Milestone 3: Rocket design depth

> **Approved on 2026-11-14** by the user, with one change to the proposal: landing legs deploy and retract (decision D below). Build it step by step without asking again.

**Goal:** rockets that are designed, not just stacked. Side boosters hung on radial decouplers and built in mirrored pairs; several engines firing at once; crossfeed with a sensible drain order; staging that the player can edit; landing legs; and an engineer's panel that shows where the centre of mass and the thrust are and warns when they disagree. Every stack-only rocket that flies today flies exactly as before.

## How to pick this up

1. Read `CLAUDE.md` (the rules), then `docs/handoff.md`, then this file. `docs/roadmap.md` says where this milestone sits. `DESIGN.md` is the long-term vision; do not build from it.
2. Look at the status list below and at `git log`. Continue from the first unticked step.
3. Once approved, work through the steps in order without asking again. Ask the user only to depart from the plan, or when a decision here turns out to be wrong.
4. Finish each step completely: code, tests passing (`npm test`), `npm run build` passing, a look at the game in the browser for anything visible, then tick the step below, log any decision in `CLAUDE.md`, and commit.
5. **Consult the advisor** (`advisor` subagent) before starting each step marked **Physics core** or **Save format**, and before declaring the milestone done. Give it the question, the files and what you tried.
6. Numbers marked as starting values are hand estimates. Tests decide the final values; record changes here in the same commit.

## Status

- [x] 0. Golden regression: record today's stack-only behaviour (`src/sim/world/golden.test.ts`; `npm run golden:update` rewrites the records, never the old-format fixtures)
- [x] 1. Blueprint format 2, save format 6, new part definitions (**Save format**). Stage numbers are optional in designs and every spawn auto-stages (see Data and save formats); the overlap check moved to step 2.
- [x] 2. Assembly in two dimensions: positions, mass properties, drag (**Physics core**). `Assembly.parts` became `core` and `allParts`; the dev menu's "Side parts" scenario shows a one-sided booster drawn on the correct side.
- [x] 3. Several engines, feed pools, crossfeed and drain order (**Physics core**). `autoStage`'s side-stack rule (boosters light with the first press, rings drop next) was brought forward from step 4, because the drain order depends on it. Three more golden flights (static fire, node burn, three-tank stage) were recorded first.
- [x] 4. Stored staging and separation of side stacks (**Physics core**). All decouplers of a stage separate at the same instant; one event per press (with lists of engines, pieces and decouplers). A golden of separations on the pad was recorded first.
- [x] 5. Ground contact and landing legs (**Physics core**). Leg values changed (they did not reach below an engine) and both toggles are refused while landed; see Deploying and retracting legs.
- [x] 6. Engineer's readouts: piecewise Δv, TWR by body, CoM and CoT, warnings. `vesselStats` now takes a staged blueprint (`staged()` caches `autoStage` per design) and flies the presses with the sim's feed rules; the warning fraction is `thrustOffsetWarnFraction` in the tuning file.
- [x] 7. Builder: side attachment, mirror symmetry, staging editor, markers. Built with the mouse in the browser: mirrored radial decouplers and booster tanks; staging list, crossfeed switch, fuel flow for a selected engine, TWR body selector. Not done: the thrust marker shows the first stage only (not a chosen stage).
- [x] 8. Flight view, HUD and audio for the new parts. Built as Milestone 3b steps 3–4 (`docs/archive/milestone-3b.md`).
- [x] 9. Career: costs, two tech nodes, balance checks with the new parts. Built as Milestone 3b step 1; the starting values (₣400, ₣700, ₣200; 50 and 40 science) were kept. One check found something to report (a 9 t stack reaches a Lumen flyby; see `docs/archive/milestone-3b.md`).
- [x] 10. Scripted flights, hand-check list and documents. Built as Milestone 3b steps 2 and 6. Boosters did not carry more than a stack of the same mass, as this plan expected; reported to the user (`docs/archive/milestone-3b.md` step 2).

## Hard constraints

- **Stack-only rockets do not change.** The starter rocket, every design in the library and every vessel in a save fly bit-for-bit as before. Step 0 records this and every later step keeps it. If a step cannot keep it, stop and ask the user: it would be a balance change.
- `mission.test.ts` and `progression.test.ts` keep passing with their current designs and margins. They are regression checks.
- No aerodynamic torque and no lift, still. Drag acts through the centre of mass.
- Every part stays parallel to the vessel's axis. Nothing is rotated or angled in the sim, even if it is drawn angled (a leg).
- The sim stays pure, deterministic and plain data (`CLAUDE.md`).

## Scope

In:

- Side attachment of parts on the left and right of main parts, at any height along the side.
- Mirror symmetry in the builder (on by default), plus one-sided attachment with symmetry off (decision A).
- Radial decoupler, with a crossfeed switch.
- Several engines burning at once, each with its own thrust limit.
- Fuel flow: which tanks feed which engines, crossfeed through radial decouplers, and an automatic drain order.
- Staging stored in the design and editable in the builder, generated automatically by default.
- Landing legs that deploy and retract.
- A nose cone.
- Engineer's panel: Δv, TWR and burn time for parallel stages; TWR on a chosen body; centre of mass (full and empty) and centre of thrust markers; a warning when thrust is off-centre; a fuel flow view.
- Flight: drawing side parts and legs, booster separation, a "next stage" line on the HUD.
- Career: costs for the new parts and two tech nodes.

Out (later milestones):

- **Struts** (moved to Milestone 5, heat and structure): a vessel is one rigid body and joint loads are not computed yet, so a strut would do nothing. Adding a part with no effect would break "the numbers are the gameplay".
- Joint loads, breakage, Q limits, heat (Milestone 5).
- Docking ports, RCS, several capsules in one vessel (Milestone 4).
- Surface-mounted small parts, fairings, cargo bays, solid rocket motors, gimbal.
- Manual drain priorities per tank (the automatic order covers the common cases; the flow view shows it).

## Decisions (user, 2026-11-14)

- **A. One-sided attachment: allowed.** Symmetry is on by default; with it off, a single part can be attached on one side. Thrust that misses the centre of mass then turns the vessel, the panel warns about it, and SAS must fight it. Without this, the centre of mass could never leave the axis and the CoM/CoT markers and warnings would never show anything. Docking (Milestone 4) will make lopsided vessels anyway, so the sim needs two-dimensional mass properties either way.
- **B. Struts deferred** to Milestone 5 (see Out). Agreed.
- **C. A nose cone: added.** Side boosters end in a blunt tank top, which makes noticeable drag; a nose cone gives them a pointed end. It is one small part with no new code.
- **D. Legs deploy and retract** (the user chose this over "always out"). A key toggles every leg on the vessel; see "Landing legs" under Rules. While landed, the key is refused both ways (stowing would drop the vessel onto its engine, deploying would lift it a metre in one step).

## Rules

### Attachment

- **Main parts** (capsule, tanks, engines, stack decoupler, parachute, nose cone) keep their `top` and `bottom` nodes. Tanks and the capsule also have **side nodes**, `left` and `right`, which accept only **side parts**: the radial decoupler and the landing leg.
- A side part is placed at a height along its parent's side, `alongM`: the distance from the parent's top face down to the side part's centre. It snaps to 0.1 m and must lie within the parent's height.
- **A side node takes several parts** (a leg and a radial decoupler on the same side of a tank, say). The schema's "one child per node" check (`usedNodes` in `blueprintSchema.ts`) applies to `top` and `bottom` only; side parts are kept apart by the overlap rule instead.
- A **side column** hangs from a radial decoupler's outer face: the first main part attaches by its side to the decoupler and is centred on it vertically; further main parts stack on its top and bottom nodes as in a normal stack.
- The **core column** is the column that holds the root part. Today every vessel is one core column.
- **No overlaps.** The rectangles of two parts may touch but not overlap. The builder refuses such a placement, and `designIssues` reports it.
- **Mirror symmetry.** With symmetry on, placing a side part also places its twin on the other side at the same height, and everything added to one side column is added to its twin. Twins are linked in the blueprint (`mirror`, naming the partner instance). Resizing, thrust limits, crossfeed and staging changes apply to both. Removing either removes both. Symmetry is a builder setting, not part of the design; the sim ignores `mirror`.
- **One-sided parts** (symmetry off) are allowed (decision A).

### Mass properties

- The centre of mass becomes a point in vessel axes: `alongM` (along the axis, from the bottom of the core column) and `acrossM` (positive to the vessel's left, a quarter turn counter-clockwise from the axis).
- Inertia is unchanged per part, m(3r² + h²)/12, moved to the centre of mass with m·(Δalong² + Δacross²).
- For a stack-only vessel `acrossM` is exactly 0 and every number equals today's, in the same summation order (the golden tests check this).
- The vessel's position stays its centre of mass. When propellant drains unevenly the centre of mass moves, and the vessel's drawn position follows it, as it already does along the axis.

### Engines and thrust

- **An engine can fire only when nothing is attached to its bottom node** (unchanged rule, now per engine).
- Each lit engine pushes along the vessel's axis with its own throttle × thrust limit × pressure-dependent Isp (unchanged formula).
- **Thrust torque:** an engine whose line of thrust is `d` metres to the side of the centre of mass adds torque `−d · thrust` (sign by the y-up, counter-clockwise convention). Mirrored engines cancel exactly. This is new torque in the rotation equation, added to the control torque. The control torque and its `turnAcceleration` limits are unchanged.
- The throttle is one setting for all lit engines.

### Fuel flow

- **Reach.** An engine can draw from every tank it reaches by walking the attachment tree without crossing a decoupler. A radial decoupler with **crossfeed on** lets propellant flow **inward only**: an engine on the root's side of it can draw from the side column beyond it, but an engine in that side column cannot draw back through it. (Two-way crossfeed would let booster engines burn the core's propellant after their own tanks ran dry, so they would never flame out on their own.) A stack decoupler never passes propellant.
- **Drain order.** Each tank has a drop number: the stage at which it leaves the vessel (the stage of the decoupler that separates it from the root's side), or "never" for tanks that stay to the end. An engine draws only from the reachable tanks with the soonest drop number that still hold propellant. Tanks in the same tier drain by the same fraction, as today.
- **Pools.** Engines drawing from overlapping tiers share one **pool**: the union of those tanks. Each pool drains by equal fraction at the combined flow of its engines. For a stack-only vessel there is exactly one pool, the same tanks as `feedingTanks` today.
- **Results:** with crossfeed off, boosters burn their own tanks and the core burns its own. With crossfeed on, every engine burns the boosters' tanks first, so the core stage is still full when the boosters drop (asparagus staging).
- **Flameout:** an engine with nothing left to draw stops. The other engines keep burning.
- **In the integrator:** the RK4 state holds one propellant value per pool instead of the single `feedPropellantKg`. A step splits at the earliest pool burnout, as it splits at the one burnout today, and pools are recomputed after it. Pools are fixed within a step.

### Staging

- Every stageable part instance (engine, stack decoupler, radial decoupler, parachute) has a stored `stage` number in the blueprint. Stage 0 fires on the first press. Twins always share a stage.
- **Automatic staging** gives every new or migrated design its stage numbers. For a stack-only design it must give exactly today's sequence (`stageList`): light the lowest engine; drop the lowest decoupler and light the engine it exposes, in the same press; finally the parachute. For side stacks it lights booster engines with the core engine and drops the radial decouplers on the next press, in pairs, outermost first.
- The player can move a part to another stage or into a new stage in the builder. Empty stages disappear.
- **Vessel state:** `engineIgnited` is replaced by `nextStage`, the number of the next stage to fire. The engines that are lit are those with a stage below `nextStage`, still attached, and with nothing on their bottom node. The parachute arms when its stage fires (unchanged behaviour).
- One press fires every part in stage `nextStage`, then increments it. A press with nothing left does nothing (as today).
- **Debris never burns.** A dropped piece keeps its parts' stage numbers but none of its engines is lit, even with propellant left (today the dropped half gets `engineIgnited: false`).
- Several engines lighting on one press give one message and one sound, not one per engine.

### Separation

- A decoupler leaves with the side away from the root, as today ("a decoupler leaves with the lower half"). A stack decoupler drops everything below it; a radial decoupler drops itself and its side column.
- A press that fires several decouplers makes one debris vessel per decoupler.
- Eject impulse: a stack decoupler pushes along the axis (unchanged); a radial decoupler pushes outward across the axis. Each pair of impulses is equal and opposite, applied at the centres of mass, with no spin. Momentum is conserved overall.
- Science records stay with the part of the vessel that keeps the root (unchanged).

### Drag

- **End-on drag is computed per column.** Each column (the core and each side column) is walked from its top for nose-first drag and from its bottom for tail-first drag, exactly as the single stack is walked today. Columns do not shadow each other; their Cd·A values add. Side parts (radial decouplers, legs) each add their own face with their own `topCd`/`bottomCd`.
- **Side area** stays the sum of diameter × height over all parts.
- A stack-only vessel has one column and the same profile as today.

### Ground contact and landing legs

- **Contact shape:** the core column's bounding rectangle exactly as today (so stack-only vessels are unchanged), plus one rectangle per side column and per side part. A vessel touches the ground when the lowest corner of any rectangle reaches it.
- **Crash tolerance** is that of the part that owns the lowest corner (today: always the bottom part of the stack).
- **Landing legs** are side parts. Deployed, a leg's rectangle reaches `reachBelowM` below its attach point, so placed low on a tank it extends below the engine and touches first. Retracted, it folds flush against its parent and reaches no lower than its attach point plus half its height. Legs carry a higher crash tolerance either way, but only reach the ground first when deployed.
- **Tilt limit:** when deployed legs touch first, the touchdown tilt limit becomes the vessel's tip-over angle, atan(half the stance width / height of the centre of mass above the feet), but never less than the normal limit (20°) and never more than `legMaxTiltRad`. The stance is the across-axis distance from the centre of mass to the nearer leg foot. Without legs the limit stays 20°.
- **Landed pose:** a landed vessel still stands upright; its centre of mass sits at its height above the lowest point of the contact shape.
- Lift-off and the pad hold are unchanged.

### Deploying and retracting legs

- **One toggle for the whole vessel:** a `toggleLegs` action (default `KeyG`, which no action uses; rebindable) sends a `toggleLegs` command. Legs are not part of staging and `autoStage` ignores them.
- **Vessel state:** `legs: { deployed: boolean; changedAtS: number }` (absent, or ignored, on vessels without legs). A vessel spawns with its legs **deployed**, so a design with legs stands on them on the pad.
- **Moving takes time:** legs swing over `legDeployTimeS`. They count as deployed for contact, drag and the tilt limit only once fully out; while moving, and when retracted, they count as retracted. The renderer animates between the two from `changedAtS`.
- **Moving the legs is refused while landed**, both ways: stowing would drop the vessel onto its engine, deploying would lift it a metre in one step. The refusal is reported as an event (`legsRefused`), so the HUD can say why.
- **Touchdown settles the legs:** out if they were fully out, otherwise stowed (even if they were on their way out), with no movement left. A landed vessel's legs therefore never change under it, on the ground or through a rails warp.
- **One answer per step:** whether the legs are out is decided at the start of each step and used for contact, touchdown limits, standing height and drag throughout it. Predictions (rails warp's impact stop) count legs where they are heading.
- **Overlap:** the design's overlap check uses legs as mounted (stowed); a deployed leg may swing through a neighbouring part. Parts of one vessel never collide.
- **Drag:** deployed legs add their face to the end-on drag (as other side parts do); retracted legs add none, as they sit flush. Their side area is the same either way.
- **Warp catch-up:** the state is a time stamp, so a rails-warp step needs nothing: after it, legs that were moving are fully out or in.
- **HUD:** a legs indicator (out, moving, in), and a warning when descending toward a surface below 2,000 m (`legWarnBelowM`) with retracted legs.
- **Events:** `legsMoving` (with `deploying`) and `legsRefused`; both event switches (`eventMessages.ts`, `eventSounds.ts`) handle them. On a vessel without legs the key does nothing and makes no event.

### Engineer's panel

- **Δv by burn segments.** A stage is flown as segments in which the set of burning engines and draining pools stays fixed. Each segment uses the combined Isp, ΣF / (g₀ Σṁ), and the rocket equation; a segment ends when a pool runs dry. The panel assumes the next stage is pressed when every running engine that press would drop has run dry, or, if it drops none, when all running engines have run dry. For a stack-only stage there is one segment, and the figures equal today's.
- **TWR on a chosen body:** a body selector (Cradle, Lumen) sets the gravity for TWR. Sea-level figures use that body's surface pressure (none on Lumen).
- **Markers:** centre of mass full and empty, and centre of thrust of the selected stage's engines, drawn on the design.
- **Off-centre warning:** for each stage, the torque that the stage's thrust exerts about the centre of mass, at ignition and at burnout. The panel warns when it exceeds `thrustOffsetWarnFraction` of the control torque available, naming the stage and the offset in metres. This one check covers lopsided designs and uneven draining.
- **Fuel flow view:** each engine's reach and drain order, as tiers, for the selected stage.
- All of these are pure functions in `src/sim/vessel/`, so the readouts match the sim.

### Career

- New parts cost funds like the others.
- **Side boosters** node: radial decoupler and nose cone. Requires staging and heavy tanks, and the First orbit milestone, so nothing before orbit changes. Starting cost 50 science.
- **Landing legs** node: requires the lander engine node (so a Lumen flyby). Starting cost 40 science.
- The launchpad mass limits are unchanged and stay the main gate.

## Starting values

### New parts

| Part | Size (across × along) | Dry mass | Key stats | Cost | Drag (top / bottom Cd) | Crash tolerance |
|---|---|---|---|---|---|---|
| Radial decoupler | 0.3 m × 0.8 m | 60 kg | Eject impulse 1,500 N·s outward; crossfeed off by default | ₣400 | 0.6 / 0.8 | 8 m/s |
| Landing leg | 0.4 m × 2.0 m; deployed, its foot reaches 2.6 m below its attach point (its centre) and 0.8 m beyond its outer face | 90 kg | Mounted at the very foot of a tank, its feet sit 1.1 m below an Engine A | ₣700 | 0.6 / 0.8 | 14 m/s |
| Nose cone | 1.25 m × 1.0 m | 40 kg | none | ₣200 | 0.15 / 0.8 | 8 m/s |

### New tuning constants (`data/tuning.json`)

| Constant | Value |
|---|---|
| Legs: maximum touchdown tilt | 0.6 rad (34°) |
| Legs: time to deploy or retract | 1.5 s (`legs.deployTimeS`) |
| Legs: warning below, when retracted and descending | 2,000 m above the ground |
| Side attachment snap | 0.1 m |
| Off-centre thrust warning | thrust torque above 0.5 × available control torque (`thrustOffsetWarnFraction`) |

## Data and save formats

- **Parts:** two new capability blocks in `partSchema.ts`: `radialDecoupler` (`ejectImpulseNs`) and `leg` (`reachBelowM`). A `sideMount: true` flag marks parts that attach only to side nodes. `shape: "cone"` tells the renderer to draw the nose cone pointed (looks only).
- **Blueprint format 2:** `attachedTo.node` gains `left` and `right`, with `alongM` for side links. Instances gain optional `mirror` (partner id), `stage` (integer) and, for radial decouplers, `params.crossfeed` (boolean). Format 1 blueprints migrate by changing only their version number. **Stage numbers are optional in designs** (the builder makes none yet); **every vessel gets them from `autoStage` when it spawns**, whatever the design said, and a saved vessel must have them. Until the engineer's panel reads stored stages (step 6) and the builder edits them (step 7), this keeps the sim and the readouts on the same sequence. Step 7 changes spawning to keep a design's own stage numbers.
- **Save format 6:** vessel `engineIgnited` becomes `nextStage`, vessels gain `legs`, and saved blueprints become format 2. Migration from 5: run automatic staging on each vessel's current blueprint, then set `nextStage` from `engineIgnited` and the parachute state (any status but `stowed` means the parachute's stage has fired). Migrated vessels get `legs: { deployed: true, changedAtS: 0 }` (no saved vessel has legs yet). The two revert points migrate the same way. Keep `save-v5.json` as a fixture.
- **Design files:** version 2 wraps a format 2 blueprint. Keep a version 1 design file as a fixture, and migrate the library's stored designs on load.
- **`data/starter-rocket.json`:** rewritten as format 2. It must give the same assembly, stages and flight as before (step 0's golden tests).

## Steps

### 0. Golden regression

Record today's behaviour before anything changes, so later steps can prove they changed nothing for stack-only rockets.

- A test that flies the starter rocket from the pad with a fixed scripted input (lift-off, a turn, two stagings, parachute) for a few thousand steps and compares the full vessel state at checkpoints with a stored fixture, bit-for-bit.
- The same for one career design from `progression.test.ts` and for a tilted touchdown on Lumen.
- Golden values for `vesselStats`, `massProps`, `dragProfile` and `stageList` of every design used in tests.
- A golden case that stages early, dropping a stage with propellant left, so a later step cannot make debris relight.
- **Fixtures that cannot be made after step 1:** a `save-v5.json` recorded mid-flight (engine lit, parachute armed, both revert points present) together with the world state it reaches after a fixed number of further steps on today's code, and a version 1 design file. Step 1's migration tests compare against these.
- The fixtures live in `src/sim/testing/golden/` (the save and design fixtures in `src/sim/save/fixtures/`) and are generated once by a script that is not run by `npm test`.

**Tests:** the golden tests themselves, passing on the current code.
**Touches:** tests only.
**Done when:** the golden tests pass on today's code and fail if any physics constant is nudged (check once by hand, then revert).

### 1. Blueprint format 2, save format 6, new part definitions

- The schema changes listed under "Data and save formats".
- `autoStage(blueprint, catalog)` in `src/sim/vessel/`: gives stage numbers by the rules above.
- `stackIssues` gains: side nodes accepting only side parts, `alongM` within the parent, main parts on a side only from a radial decoupler's outer face, twins matching (in the schema). The overlap check needs part positions, so it is in step 2.
- Migrations for saves (5 → 6, including revert points), design files (1 → 2) and the starter rocket. Fixtures of the old versions.
- The radial decoupler, landing leg and nose cone in `data/parts.json`, Sandbox only for now (career locks come in step 9).
- **Stack-only staging moves onto stored stages in this step.** Replacing `engineIgnited` with `nextStage` means the stage command and everything that reads it (`commands.ts`, `advanceVessel.ts`, `separation.ts`, `spawn.ts`, `readouts.ts`) switch now, with debris never burning. The golden tests prove a stack-only flight is unchanged. Step 4 then adds only stages with several parts and side separation.
- `stackOrder` and friends keep working on stack-only blueprints.
- The new parts are in no tech node yet, so a career treats them as locked (`tech.ts` allows only listed parts); they appear in Sandbox only until step 9.

**Tests:** `autoStage` reproduces `stageList` for every stack-only design in tests and fixtures; a migrated v5 save loads and continues bit-for-bit like the v5 original; a v1 design migrates; a stack-only flight staged through `nextStage` matches the golden fixtures, including the early-dropped stage that must not relight; overlap, wrong-node and bad-`alongM` blueprints are rejected with readable messages; golden tests still pass.
**Touches:** **Save format**, and the stage command in the vessel state. Consult the advisor on the schema, the migration and the switch to `nextStage` before writing them.
**Done when:** old saves and designs load, the starter rocket is format 2, and the golden tests pass.

### 2. Assembly in two dimensions

- `assemble.ts`: every part gets `alongM` and `acrossM` for its centre, and belongs to a column. The core column is placed exactly as today.
- The overlap check (moved here from step 1): `designIssues` reports parts whose rectangles overlap.
- `massProps.ts`: two-dimensional centre of mass and inertia, by the rules above.
- `drag.ts`: per-column end-on drag.
- `Bounds` becomes the contact shape (core rectangle plus side rectangles); readouts and rails code that use bounds switch to it.
- Every caller that assumed a single stack (`stackOrder`, `parts.at(-1)`, `comM` as a number) is listed and moved to the new shape: at least `builder.ts`, `staging.ts`, `deltaV.ts`, `advanceVessel.ts`, `readouts.ts`, `maneuverInfo.ts`, `separation.ts`, `spawn.ts`, `vesselGraphic.ts` and `builderView.ts`.

**Tests:** a mirrored pair keeps `acrossM` exactly 0; parallel-axis inertia for a known side pair matches a hand calculation; a one-sided part moves the centre of mass by the hand-calculated amount; per-column drag for two side boosters equals the sum of their single-column values; golden tests still pass.
**Touches:** **Physics core.**
**Done when:** a design with side parts assembles with correct mass, centre of mass, inertia and drag, and stack-only results are unchanged.

### 3. Several engines, feed pools, crossfeed and drain order

- `feed.ts` in `src/sim/vessel/`: reach, drop numbers, tiers and pools, by the rules above.
- `FlightParams` holds a list of lit engines with their across-axis offsets; `FlightVars` holds propellant per pool; the integrator splits steps at the earliest pool burnout; `drainTanks` drains each pool by equal fraction.
- Thrust torque from offset engines.
- Flameout of one engine while others burn; an event for it if the HUD or audio needs one (both event switches are exhaustive; handle it in both).

**Tests:** zero-gravity burns reach the rocket-equation Δv for: a stack (unchanged), three engines with separate feeds, and three engines with crossfeed; with crossfeed on, the core tanks are still full when the booster tanks empty; with it off, each engine empties only its own tanks; mirrored engines over a 300 s burn turn the vessel by less than 0.1° with SAS off; a one-sided engine produces the hand-calculated angular acceleration; a burn split at a pool burnout conserves mass to rounding; golden tests still pass.
**Touches:** **Physics core** (the RK4 state and the rotation equation).
**Done when:** a boosted rocket burns its boosters and core in the right order in a headless test.

### 4. Stored staging and separation of side stacks

- Stages with several parts: one press lights several engines, or drops several decouplers; engines light by the rules above. (The switch to `nextStage` itself happened in step 1.)
- Still core-only after step 2, to be made whole-tree here: `splitAtDecoupler` (rebuilds from `coreColumn`, so it would drop side parts from both halves) and the stage command's `inStage` (finds decouplers in the core column only).
- `splitAtDecoupler` becomes a split by subtree; one press can make several debris vessels, each with its own impulse.
- Debris boosters go on rails or are removed by the existing debris rules.
- The HUD gains a "Next stage" line saying what the next press does (for example "Drop 2 boosters").

**Tests:** separating a booster pair conserves total momentum and leaves the core's centre of mass on its axis; a one-sided drop moves it by the hand-calculated amount; the stage sequence of a boosted design matches `autoStage`; a migrated v5 vessel mid-flight stages exactly as it would have before; golden tests still pass.
**Touches:** **Physics core** (separation) and the vessel state from step 1.
**Done when:** a booster rocket drops its boosters in a headless flight and keeps flying straight.

### 5. Ground contact and landing legs

- The contact shape from step 2 in `lowestCornerAltitude`, the touchdown check and the landed pose.
- Crash tolerance of the part owning the lowest corner.
- The legs' tilt limit.
- Deploying and retracting by the rules above: the `toggleLegs` command, its binding, the deploy time, the refusal while landed, drag by leg state, and the events.

**Tests:** a vessel on deployed legs touches first with its feet, and on retracted legs touches with its engine; legs count only after `legDeployTimeS`; retracting while landed is refused with its event; a rails-warp step across a deployment leaves the legs fully out; deployed legs add the expected end-on drag and retracted ones none; a save mid-deployment loads and continues bit-for-bit; a 12 m/s touchdown destroys a legless lander and not one on legs; a 25° touchdown is survived on legs with a wide enough stance and fails without; a landed vessel on legs stays on its surface point through rails warp; lift-off from legs; a stack-only touchdown is unchanged (golden).
**Touches:** **Physics core.**
**Done when:** a lander deploys its legs on the way down and lands on Lumen in a headless test at a speed and tilt that would destroy it without them.

### 6. Engineer's readouts

- `deltaV.ts`: burn segments, by the rules above.
- TWR and sea-level figures for a chosen body.
- Centre of mass full and empty, centre of thrust per stage, the off-centre warning and the fuel flow tiers, as pure functions.
- `maneuverInfo.ts` (burn time for a node) uses the combined flow and Isp of the lit engines.

**Tests:** for a stack-only rocket every figure equals today's (golden); the panel's Δv for a boosted rocket and a crossfed rocket equals an integrated zero-gravity burn staged by the same rule, within 0.5%; burn time likewise; TWR on Lumen equals thrust / (mass × 1.6 m/s²); the warning fires for a one-sided engine and not for a mirrored pair.
**Touches:** readouts only.
**Done when:** every figure the panel will show for a boosted rocket is checked against the sim.

### 7. Builder

- Still core-only after step 2, to be made whole-tree here: `toEntries` in `builder.ts` (every operation rebuilds from `coreColumn`, so editing a design with side parts would drop them), and the builder scene's hit tests and insertion gaps (they read `assembly.core`).
- Builder operations become tree operations: add to a side node at a height (with the twin when symmetry is on), add above or below within any column (list semantics within a column, as today), move, remove (a side part takes its column and its twin), resize and thrust limit (applied to twins), crossfeed switch, move a part between stages.
- A symmetry toggle (a new `toggleSymmetry` action, rebindable) shown in the builder panel. Bindings are one table for every scene and the settings flag clashes, so its default must be a key no other action uses (not `X`, which is Cut throttle; `KeyR` is free).
- Placement refused, with a reason, where parts would overlap or a side part has no side node.
- Drawing: side nodes highlighted while dragging a side part; centre of mass (full and empty) and centre of thrust markers; the off-centre warning; the staging list with drag-and-drop between stages; the fuel flow view for the selected stage; the body selector for TWR.
- Undo and redo cover every operation.

**Tests:** each operation, with symmetry on and off; removing a side part removes its column and twin; undo and redo; editing one twin edits the other; a design built through the operations passes `designIssues`; stage moves keep twins together.
**Touches:** UI and builder operations.
**Done when:** in the browser, a rocket with two side boosters is built with the mouse, its staging is edited, and it launches.

### 8. Flight view, HUD and audio

- Side parts, legs (drawn splayed when out, folded when in, animated between) and side columns drawn in flight and in the builder from the two-dimensional assembly.
- The HUD's legs indicator and retracted-legs warning; a sound and message for legs moving and for a refused retraction.
- Engine plumes for every lit engine; dropped boosters drawn as debris.
- The HUD's stage propellant shows the current stage's pools; the "Next stage" line.
- Audio: the engine rumble follows total thrust; booster separation uses the staging sound.
- Messages for flameout and booster separation, if events were added. Several engines burning out (or lighting) in the same instant give one message and one sound, not one each.

**Tests:** existing renderer tests still pass; event switches handle any new event types.
**Touches:** rendering and UI.
**Done when:** a booster launch looks right in the browser at 1× and 4×, and the frame rate with a 30-part vessel stays near 60 in the dev pane.

### 9. Career

- Costs for the new parts; the two tech nodes in `data/tech.json`; the builder's locks.
- A hint the first time a design has off-centre thrust.
- Balance checks in `progression.test.ts`, with the new parts allowed where the tech tree allows them:
  - the existing career flights are unchanged;
  - the 9 t launchpad and a Lumen flyby. Today's test only refuses one particular Lumen rocket on that launchpad by mass; it does not show that no 9 t rocket can reach Lumen. So compute, by Δv budget with the same 15% margin as the Lumen-return check, the best 9 t stack rocket and the best 9 t boosted rocket against the Δv a Lumen flyby needs. If boosters newly make a flyby possible on the 9 t launchpad, that is a balance change: report it;
  - the 2.7 t and 4.5 t checks still hold (the new nodes need a first orbit, so they cannot help there).
- If any check fails, stop and report it to the user with a recommendation: that would be a balance change.

**Tests:** the checks above; locked parts refused in the builder and at launch.
**Touches:** career data; consult the advisor before settling any balance number.
**Done when:** the scripted career passes unchanged and the new checks pass.

### 10. Scripted flights and documents

- The `Pilot` in `src/sim/testing/flights.ts` learns to fly boosted rockets (stage when the next press's engines have run dry).
- `mission.test.ts` gains: a boosted rocket on the 30 t launchpad reaches orbit with more payload than a stack of the same mass; an asparagus rocket with crossfeed reaches orbit; a lander on legs lands on Lumen with a touchdown the legless lander could not survive.
- Update `docs/handoff.md` (state and hand checks), `docs/design-status.md` (§2 builder and engineer's panel), `CLAUDE.md` decisions, and this file's status and values.

**Tests:** the flights above; all existing tests.
**Touches:** tests and documents.
**Done when:** every step is ticked and the hand checks are listed for the user.

## Hand checks this milestone adds

To be added to "Waiting for hand checks" in `docs/handoff.md` as each step lands:

1. Build a rocket with two side boosters using the mouse, with symmetry on, then turn symmetry off and add a single side part. Is placing parts on the side easy to aim?
2. Edit the staging by dragging parts between stages. Is it clear what each stage does?
3. Fly a booster rocket: do the boosters drop cleanly, and does the rocket keep flying straight?
4. Fly a deliberately lopsided rocket: is the warning clear, and does it feel fair that SAS cannot hold it?
5. Land on Lumen on legs: retract them after launch (G), deploy them on the way down (G). Is the warning noticed in time, and do legs make the landing feel more forgiving?
6. Frame rate on the MacBook Air with a large boosted rocket.

## Before calling the milestone done

- Every step above is ticked.
- `npm test` and `npm run build` pass; the golden tests, `mission.test.ts` and `progression.test.ts` pass unchanged.
- Every test listed in `CLAUDE.md` still exists and passes, and the new physics tests above exist.
- The advisor has reviewed the milestone.
- `docs/handoff.md` lists the new hand checks; `docs/design-status.md` and `CLAUDE.md` are updated.
- The user has been told what could not be checked by a session, and asked whether to start Milestone 4.
