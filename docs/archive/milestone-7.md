# Milestone 7: Rendezvous and docking

> **Approved by the user on 2026-11-14, with the answers listed under "Answers from the user" at the end, which change several rules below.** Where a rule or step below and those answers differ, the answers and the section "What the answers change" win. Build 7a, then 7b, step by step without asking again; ask only to depart from the plan or where a step says "stop and report".

**Goal:** two vessels meet in orbit, join, share propellant and part again. The player picks a target, reads how far and how fast it is, plans the meeting with chained maneuver nodes and Milestone 4's map tools, closes the last meters on RCS, and docks, nose to nose or side by side. Vessels collide with each other, and a hit too fast breaks them. Every flight's next events are listed in one place, and propellant can be pumped by hand. Nothing that flies today flies differently, apart from the one warp change the user asked for (no 10× rails level).

**The split, balanced so each half costs about the same** (user, 2026-11-14). Both halves are built in one session, 7a then 7b (user, 2026-11-15); the split marks where 7a's checks and review happen.

- **Milestone 7a: rendezvous and the parts** (steps A0–A10). The warp levels, save format 8, targets and readouts, chained maneuver nodes, the closest approach, the new SAS modes, RCS blocks, pumping, the upcoming-events list, and the docking port parts (stack and side) placed with the builder.
- **Milestone 7b: collision and docking** (steps B0–B8). Blueprint format 3 and save format 9, assembling a docked vessel (end to end or side by side), vessel-to-vessel collision with breaking, capture, undocking, several capsules, refuelling and the career, and starting values in place of tuning by hand.

## How to pick this up

1. Read `CLAUDE.md`, `docs/handoff.md`, then this file. `docs/archive/milestone-4.md` holds the map, node and warp tools this milestone builds on; `docs/archive/milestone-3.md` the attachment tree, feed and separation rules it extends.
2. Once approved, work through the steps in order without asking again. Ask only to depart from the plan, where a step says "stop and report", or when a decision here turns out to be wrong.
3. Finish each step completely: code and tests, `npm test` and `npm run build` passing, a look at the game in the browser for anything visible, then tick the step, log any decision in `CLAUDE.md`, and commit.
4. **Consult the advisor** before every step marked **physics core**, **orbit code** or **save format** below, and before declaring either half done.
5. Numbers marked as starting values are estimates; tests and hand checks decide them.

## Status

### Milestone 7a: rendezvous and the parts

- [x] A0. Look first; records of two vessels flying close together; version 7 saves with two vessels and at 10× rails warp
- [x] A1. Warp levels: physics to 16×, rails from 100× (no 10×) (**orbit code: warp; save format**)
- [x] A2. Save format 8, whole; targets and target readouts (**save format**)
- [x] A3. Several chained maneuver nodes (**orbit code: prediction and warp stops**)
- [x] A4. Closest approach between two vessels on the map
- [x] A5. SAS target, anti-target, radial in and radial out
- [x] A6. RCS blocks: turning and translation (**physics core**)
- [x] A7. Pumping propellant between tanks by hand
- [x] A8. Upcoming events for every flight, with warp to each (**orbit code: warp targets**)
- [x] A9. Docking port parts, stack and side, placed with the builder as it is (no docking yet)
- [x] A10. Hints, controls, documents and review of 7a

### Milestone 7b: collision and docking

- [x] B0. Records first: the assembly figures of every design kind, and a version 8 save
- [x] B1. Save format 9: docked partners and the control part (**save format**) — changed during 7b, see "Changed during 7b"
- [x] B2a. The merged vessel's shape, every part working in it (**physics core**)
- [x] B2b. Merged staging and the splitter (**physics core**)
- [x] B3. Collision between vessels, and breaking (**physics core**)
- [x] B4. Capture: two ports meet and the vessels become one (**physics core**)
- [x] B5. Undocking, and records of a docked pair (**physics core**)
- [x] B6. Several capsules, and "control from here" (**physics core: SAS reference**)
- [x] B6b. The part menu in flight (right click): tanks and pumping, engines' thrust limit, Isp and an off switch (**save format 10**)
- [x] B7. Refuelling across a dock; the Docking node and First docking milestone
- [x] B8. Starting values written down; hints, controls, documents, hand checks and review

## What the code does today (read 2026-11-14)

- **Nearby vessels already fly together.** `stepPhysics` advances every vessel each step; `manageRange` keeps vessels within `physicsRangeM` (5 km) of the flown one in physics and puts the rest on rails. A rendezvous inside 5 km is already two rigid bodies integrated side by side; nothing makes them interact.
- **A vessel that is not flown keeps its SAS mode.** Leaving it puts it on rails (`unattended`: throttle and steering zeroed, turn rate zeroed by `toRails`); back in physics range, `toPhysics` sets its hold angle to where it points. So a target on Hold keeps its attitude, one on Prograde turns to follow its motion, one with SAS off keeps a zero turn rate. A0 confirms this in a test; B4's capture assumes a target that turns slowly or not at all.
- **Splitting a vessel is solved.** `separateStage` splits a blueprint by subtree, places each piece where it was, moving as that part of the vessel was moving, with a push that conserves momentum. Undocking reuses it.
- **Joining two vessels is not.** A blueprint is one attachment tree with one root; every part's axis points the same way; part ids are unique only within a blueprint (two starter rockets share every id, and propellant is keyed by id); stages are one counter per vessel (`engineLit` is `stage < nextStage`); parachute, legs, node and throttle exist once per vessel; `designIssues` wants exactly one capsule.
- **Nothing ties the parachute to the top of a stack** (`parachute.ts`, `blueprint.ts`); the starter rocket carries it below its capsule. A nose docking port therefore does not exclude a parachute.
- **The map and node tools are ready** (Milestone 4): the node panel, warp to a point, the SAS menu, the shared prediction code. One node per vessel; a rendezvous is several burns planned one after another.
- **The event finder** already gives each vessel's next change of sphere, entry into air or impact, cached per vessel by rails warp; the upcoming-events list reads the same answers.
- **Keys:** J, K and L became the warp-to keys in Milestone 4; the arrow keys and Y are free.

## Hard constraints

- **Nothing that flies today changes.** Every golden record (`golden.test.ts`, `goldenSideParts.test.ts`, `goldenWarp.test.ts`), `mission.test.ts` and `progression.test.ts` passes with its current designs and expected values. A vessel with no RCS part, no docking port and no target flies bit for bit as before.
- **Existing records and old-format fixtures are never re-recorded.** New records go in their own files, recorded alone, checked with `git diff`.
- **The Milestone 3b design records pin whole objects** (`vesselStats`, `massProps`, `dragProfile`, `contactShape`). Nothing in this milestone adds a field to those results; new figures go in new functions.
- **The sim stays pure, deterministic and plain data.** Capture and undocking are decided in the step from the world alone.
- **One maneuver node per vessel** until the user decides otherwise.
- **RCS is never a better engine than an engine** (roadmap part 6): its specific impulse is below every engine's, its thrust small.

## Scope

In:

- Targets: a vessel or a body, chosen from the map, the tracking station or a key; target readouts; the closest approach between the flown vessel and its target.
- SAS target, anti-target, radial in and radial out, in the SAS menu.
- RCS: a small thruster part; translation along and across the vessel with new bindable keys; it burns the one propellant.
- Pumping propellant between tanks of one vessel (and, once docked, between the two halves).
- A list of upcoming events for every flight, with "warp to" for each.
- A stack docking port, placed with the builder as it is; capture; undocking; several capsules with "control from here"; refuelling by pumping across a dock.
- Career: a Docking node, a "First docking" milestone.

Out (other milestones in `docs/roadmap.md`, or by question):

- **Side docking ports** (the roadmap names "stack and side variants"): a nose docked to a side port sits crosswise, and the one-axis vessel model (mass, drag, contact) cannot hold a crosswise partner. Only stack ports, end to end, in this milestone; question 3.
- Pick-up-and-place placement of the new parts, alignment aids in the builder (Milestone 5 revisits them; see B3).
- Several maneuver nodes (Milestone 12, if the user agrees); the full transfer planner (12).
- Docking autopilots or a "dock" button (autopilots are deferred by decision).
- Hull-to-hull collision between vessels, unless the user decides otherwise (question 1).
- Engines drawing across a dock (question 7), crew transfer (Milestone 13), probes and power (9), depots and tankers as their own parts (16).

## Rules (starting values)

### Save format 8 (A1, whole)

Defined completely in A1, so that no later step of 7a changes the format again (as Milestone 4's B3 did): `world.target` (below); the SAS mode list with `target`, `antiTarget`, `radialIn`, `radialOut`; the vessel's RCS input `translate: { along, across }` (each −1, 0 or 1); a warp target that may name a vessel that is not flown (A7). Migration from 7: no target, no translation.

### Targets (A1, A2)

- `world.target`: `{ kind: 'vessel' | 'body', id }` or null. It belongs to the flight in progress: set by the player, kept across ticks and saves, cleared when another vessel is flown or the target vessel is gone.
- Chosen by a menu on clicking a vessel or body on the map ("Target", as the orbit click in Milestone 4), from the tracking station's list, or with **Y** (a new bindable action) cycling the vessels in physics range.
- **Readouts** (pure, `src/sim/world/targetReadouts.ts`): distance between centers of mass, relative speed, closing rate (speed along the line between them, positive when closing), and the target's direction for the attitude dial. For a body: distance to its surface.

### Closest approach (A3)

- For the flown vessel and a target vessel around the same body: the time and distance of the closest approach over the next orbits (`encounterSearchOrbits`), by sampling both orbits with the shared Kepler code and refining, as the child-body encounter search does, in a new function (the existing search is not changed). Two markers (one on each path) with the distance and time; the node panel's "After" line gives it when a node is set ("Closest to target 1.2 km").
- Not across a change of sphere; it says so.

### SAS modes (A4)

- **Target** and **anti-target** point at and away from the target (vessel or body); **radial in** and **radial out** toward and away from the body being orbited. In the SAS menu as four more icons, each its own shape; the T key's cycle includes them when allowed.
- In a career, the target modes come with the Docking node, the radial modes with the Stability system (question 6).

### RCS (A5)

- **A part,** "RCS Thrusters": a side part on a tank or capsule, placed as landing legs are today, mirrored as usual. Starting values: 40 kg, 1 kN of thrust per part in each direction, specific impulse 220 s in vacuum and 120 s at sea level (below every engine's), ₣500.
- **Translation only,** through the center of mass: it never turns the vessel (a simplification; reaction wheels turn it). Four new bindable actions (forward, back, left, right along and across the vessel's axis), default the arrow keys.
- **It counts as burning** in Milestone 4's one rule (`enginesBurning`): firing RCS refuses rails warp and physics warp above 4×, and drops warp to 4×, exactly as an engine does.
- **Propellant:** the feed planner treats each RCS part as an engine at its mount point: it reaches tanks by Milestone 3's rules (stopped by decouplers), and where it reaches the same tanks as an engine it joins that engine's pool, which drains by equal fraction as pools do today. A vessel without RCS gets the same feed plan as before, so every record is unchanged.
- **Physics core:** `advanceVessel` gains the translation force and the RCS flow; RK4 already carries one propellant value per pool.

### Pumping (A6)

- A small panel lists the flown vessel's tanks with their propellant. The player picks a tank to pump from, one to pump to, and an amount (or "all that fits"). A `pumpPropellant` command moves it **at once**, mass conserved exactly; refused across a part that stops feed (a decoupler; a docking port until B7), and while any engine or RCS fires.
- At once rather than at a rate, so pumping has no warp catch-up to define (`CLAUDE.md`: every time-dependent system must say how it advances over a large rails step); question 5.

### Upcoming events (A7)

- A list, in the tracking station and on the map, of every non-debris vessel's next event: change of sphere (to which body), entering air, impact, its node's burn; and, for the flown vessel, its closest approach to the target. Times from the same code rails warp uses. Sorted by time.
- **"Warp to" each.** In flight, warp to an event of the flown vessel is Milestone 4's warp to a point, unchanged. In the tracking station (nothing flown), warp to another vessel's event is new: the warp target names that vessel, and rails warp stops just before its event (**orbit code**: `withLiveTarget` and `railsTick` learn this case; with a vessel flown, Milestone 4's rules stand).

### Docking (B1–B6)

- **One kind of port, joined end to end.** The Docking Port is a stack part; its open face points along the vessel's axis (up when it sits on top of a column, down at the bottom). Two ports join only face to face along one axis: a top port to a top port (nose to nose, the partner reversed) or a bottom port to a top port (the partner the same way up). Any other meeting is not captured.
- **Blueprint format 3 (B1):** an attachment may be **reversed** (`attachedTo.reversed: true`): the subtree beyond it is turned end for end along the axis. Format 2 blueprints are format 3 ones with nothing reversed; designs and saves migrate by changing the number. Designs (the builder, the library, launch) never contain a reversed attachment; only a docked vessel does.
- **The partner is frozen while docked (B1, B2).** At capture the partner's parts are renamed (a prefix per dock, so no id is shared) and their stage numbers set aside: with no stage, no partner engine, parachute, legs or decoupler can fire, and none is "fireable" (B2 makes `fireableEngines` skip frozen parts). Its throttle, steering, SAS, node, parachute and legs state, name, career records and `fundedShare` are kept on the vessel (`docked: [{ dockId, portIds, name, ids, stages, state }]`, save format 9) and given back at undocking. Only its mass, its tanks (for pumping) and its capsule (for "control from here") take part while docked. So reversed engines never push, and the thrust, staging, Δv and Milestone 4's readouts need no reversed-thrust case.
- **Assembly (B2, physics core):** a reversed subtree's parts are placed head down along the same axis; mass properties, drag (end faces swapped), contact shape and feed all follow from where the parts are. For every blueprint with nothing reversed the results are the same objects, bit for bit.
- **Capture (B4, physics core):** after each step, for each pair of physics vessels with free ports: open faces within 0.4 m, closing slower than 0.5 m/s, axes within 10° of facing each other (starting values, `docking` in `data/tuning.json`) → one vessel: the partner's tree hung from the flown vessel's port (reversed for nose to nose), one rigid body with the summed momentum and angular momentum about the joint center of mass, the flown vessel's id. A `docked` event. If neither vessel is flown, nothing docks.
- **Undocking (B5):** a command on a docked port splits the vessel at that dock by subtree, with `separateStage`'s placement and a push of 0.2 m/s each way; the partner gets back its ids, stages, state, name and history and is a vessel again, not debris. An `undocked` event.
- **Several capsules (B6):** a docked vessel may have several capsules; designs at launch still need exactly one. The **control part** (a capsule) sets which way is "up" for the attitude dial and SAS (for a reversed capsule, up is the other way); engines still push where they point. "Control from here" chooses it; it defaults to the flown vessel's own capsule.

### Career (B7)

- A **Docking** node: the docking port, RCS thrusters, the target SAS modes. Needs Orbital navigation and a first orbit. Starting price 60 science.
- A **First docking** milestone: two vessels docked in orbit around any body. Starting reward ₣20,000 and 15 science.
- `progression.test.ts` carries no port or RCS and must pass unchanged; a scripted docking flight shows the milestone is reachable and the node is not a shortcut through the tree.

## Steps

> Renumbered after the user's answers. Where a step's text and "What the answers change" differ, the latter wins.

### A0. Look first, and records

- Read `advanceVessel`, `feed.ts`, `assemble.ts`, `separation.ts`, `stepPhysics`, `fleet.ts` (`unattended`), `rails.ts` (`toRails`, `toPhysics`) and the save code for what A1–A7 touch; write the findings here, and anything the code contradicts in `docs/handoff.md`.
- **Records** (`src/sim/world/goldenRendezvous.test.ts`, its own files): two vessels coasting within physics range for a few minutes, one under SAS Hold and one with SAS off turning slowly, at 1× and at 4× physics warp. Full snapshots with every event.
- **Version 7 saves:** two vessels near each other mid-flight, and where they go over the next ticks (`save-v7-pair*.json`); and a world at 10× rails warp (`save-v7-rails10.json`), for A1's migration.

**Tests:** the records pass on today's code and fail when a constant is nudged (by hand, then reverted); a test that an unflown vessel in physics range on Hold keeps its attitude.
**Physics core:** no. **Save format:** no.
**Done when:** the records exist and pass, and the findings are written here.

**Recorded (2026-11-15):** `src/sim/world/goldenRendezvous.test.ts` with `golden/rendezvous-pair-coast.json` and `golden/rendezvous-pair-coast-4x.json` (two vessels 150 m apart in low orbit for three minutes, the flown one on Hold and turning to its held direction, the other with SAS off turning at 0.02 rad/s; they drift a few tens of meters and never touch), `save/fixtures/save-v7-pair.json` with `save-v7-pair-after.json` (the same pair with a maneuver node, saved in format 7, then 600 ticks) and `save/fixtures/save-v7-rails10.json` (low orbit at 10× rails warp). The pair is built by `pairInOrbit` in `src/sim/testing/pairs.ts`. The records failed when `sasNaturalFrequencyRadS` (2 → 2.1) and `physicsRangeM` (5,000 → 100) were nudged by hand, and passed once each was put back. No older record or fixture changed.

**Found in the code (2026-11-15):**

- **A vessel that is not flown keeps its attitude on Hold exactly, and keeps turning with SAS off** while it stays in physics range (tested). **Any switch of vessel stops every vessel's turn:** `switchVessel` puts all of them on rails for a moment, and `toRails` zeroes the turn rate (tested). So a target is still, or turning at the rate it had, never tumbling faster.
- **`changeBody` deletes the maneuver node at every change of sphere.** The answers ask for nodes "past a change of sphere" that "apply in the new sphere"; A3 must therefore let a node say which sphere it was planned in, and keep those on the change.
- **`nodeInfo` and `nodeVector` propagate around the current body only,** and run every step (rails warp's burn stop, maneuver SAS) and every frame (the HUD). A prediction through several spheres is too costly to run there; A3 keeps the first node's figures as they are when it lies in the current sphere.
- **Control torque is clamped:** `controlTorqueNm` turns any raw torque into an angular acceleration between 0.1 and 1.0 rad/s² (`turnAcceleration`). "RCS adds 2,000 N·m per block to the control torque" would change nothing wherever the clamp binds, which is most vessels. A6 decides, with the advisor, how RCS torque combines with the clamp.
- **One rule says "burning"** (`engineStatus(...).burning`), used by rails warp, physics warp above 4× and leaving a vessel (`leaveBlocker`). RCS joins it there, so leaving a vessel while its RCS fires is refused too.
- **A version 7 save at a warp level the list does not have is refused** (`worldIssues`), not loaded at 1×. So removing 10× rails needs the migration; it cannot be left to a tolerant read.
- **A warp target already names its vessel** (`warpTarget.vesselId`), and `withLiveTarget` drops any target whose vessel is not flown. A8 changes that rule for the case of nothing flown.
- **The record snapshots list `node: vessel.node`** (`src/sim/testing/golden.ts`). When A3 turns the node into a list, the snapshot helper keeps writing the first node in the old shape, so no record changes.
- **The tracking station already lists vessels, and `vesselsInRange` already gives the vessels the Y key should cycle.**

### A1. Warp levels: physics to 16×, rails from 100×

The user's answer 10, as "What the answers change" describes: `railsWarpLevels` 100, 1,000, 10,000, 100,000; the tuning check that rails levels be faster than the top physics level restored; a save at 10× rails loads at 100× rails.
**Tests:** the level list; the warp-up key from 16× reaches 100× rails; the A0 fixture at 10× rails loads at 100×; a version 6 save at index 4 (10× rails) loads at 100×; every golden record, `mission.test.ts` and `progression.test.ts` pass unchanged; the tests that named 10× rails change, and the commit names them.
**Physics core:** no. **Orbit code:** the warp levels. **Save format:** the migration (with A2's format 8, or its own bump if A1 lands first; see "What the answers change"). Advisor first.
**Done when:** the tests pass and, in the browser, `.` from 16× goes to 100×.

**Built (2026-11-15), in three commits, with the advisor's corrections:**

1. **Save format 8, whole** (A1 needed the bump, so it defines all of it; A2–A9 only use it): `world.target` as `{ vesselId, kind: 'vessel' | 'body', id }` (it names the vessel it was chosen for, as the warp target does, so one check drops it when another vessel is flown); `vessel.translate` (`{ along, across }`, each −1, 0 or 1); `vessel.nodes` in place of `vessel.node`, each node with `bodyId` (the body it is planned around) and `spheresAhead` (changes of sphere between the vessel and the burn; 0 for every migrated node); the SAS modes `target`, `antiTarget`, `radialIn`, `radialOut`; a warp target of kind `event`; and `{rails, 10}` loading as `{rails, 100}`. In this step a vessel still has at most one node and every reader goes through `firstNode`; the new SAS modes keep the attitude and cannot be chosen; no command makes an `event` target. **RCS needs no saved switch:** it fires for translation and for steering by hand, never for SAS (decided here so the format could be frozen; A6 builds it).
2. **The levels:** `railsWarpLevels` is 100, 1,000, 10,000, 100,000; the tuning check that every rails level is faster than the top physics level is back.
3. **The tracking station's dead presses are fixed** (the advisor found it cheap and safe): with nothing flown, a physics warp level now runs all of its steps each tick, so the level shown is the speed delivered. With a vessel flown nothing changes, except that after the flown vessel is destroyed later ticks run the level's steps instead of one.

Tests changed because they stated the old rules (named in the commits): `maneuver.test.ts`, `game.test.ts`, `careerSave3b.test.ts`, `warpTarget.test.ts`, `warp.test.ts`, `fastWarp.test.ts`, `catalog.test.ts`, `flightPlanning.test.ts`. No record or fixture changed. Checked in the browser: six presses of `.` from 1× reach "100× rails".

### A2. Save format 8, whole; targets and target readouts

Every format 8 field (above), its schema and migration; then targets: a `setTarget` command (and clearing), the map's target menu, the tracking station's list, the Y key.
**Tests:** a target is set, kept across ticks and saves, cleared when another vessel is flown or the target is gone; the version 7 fixture loads (no target, no translation) and goes on bit for bit; a version 8 save with every new field round-trips.
**Physics core:** no. **Save format: yes (7 → 8)**, advisor first.
**Done when:** in the browser, a vessel on the map can be targeted and the choice survives a save and load.

Then the target readouts (the draft's A2):


Distance, relative speed and closing rate as pure functions; a target strip on the HUD when a target is set; a target marker on the attitude dial.
**Tests:** the readouts against hand-worked cases; closing rate positive when closing; nothing shown without a target; the readouts change nothing in the world.
**Physics core:** no. **Save format:** no.
**Done when:** in the browser, the strip follows a target vessel during an approach.

**Built (2026-11-15):** format 8 was defined in A1; A2 uses it. `setTarget` (a vessel other than the flown one, or a body; `kind: null` clears). `src/sim/world/target.ts`: `liveTarget` (what every reader uses: null once the vessel it was set for is not flown, or the target vessel is gone), the per-tick clearing beside the warp target's, `targetReadouts` (distance between centers of mass, or to a body's surface; relative speed; closing rate, positive while closing; direction for the dial) and `nextTargetInRange` (the Y key: each vessel in physics range in turn, then none). The HUD shows a target strip above the cluster and a hexagon marker on the dial; the map rings the target and a click on a body or another vessel offers "Center here" and "Set as target" (or "Clear target"). A developer scenario "Two vessels in orbit". **Not built: choosing a target from the tracking station's list.** A target belongs to the flown vessel (the advisor's change to the format), and nothing is flown there. Checked in the browser: Y targets the vessel 2 km ahead and the strip reads 2.00 km and 6.6 m/s; the map's menu targets Cradle. A save and load of the target is checked by test, not in the browser.

### A3. Several chained maneuver nodes

The user's answer 2, as "What the answers change" describes: an ordered list of nodes, each planned from the path the previous one leaves; the node panel's "Add node after"; maneuver SAS, the HUD and warp follow the first node.
**Tests:** one node predicts, warps and burns bit for bit as before (every Milestone 4 node, warp-to and record test unchanged); two nodes: the prediction after the second equals applying both burns in order by hand; completing the first moves to the second; deleting one keeps the others; nodes in a save (format 8).
**Physics core:** no. **Orbit code: yes** (the prediction with several nodes, the warp stop before the first), advisor first. **Save format:** the node list (format 8, defined in A2).
**Done when:** in the browser, a Lumen transfer and a capture burn can be planned as two nodes and the map shows the orbit around Lumen after both.

**Built (2026-11-15), with the advisor's corrections:**

- **Prediction:** `predictChain` (`src/sim/orbit/patches.ts`) applies each node to the path the one before it leaves; a node whose time falls on a later patch is applied there, around that patch's body. For one node on the first patch it is the same arithmetic as `predictWithNode`, which is unchanged (tested equal). A node that says where it was planned (the sim's nodes carry `bodyId` and `spheresAhead`) is reached only if the path still has it there, so the map never draws a burn the sim will not offer; a node being edited is found by its time alone.
- **Commands** (`src/sim/world/nodes.ts`): `setNode` and `removeNode` take an `index` (default 0; one past the last adds a node). The sim works out each node's body and changes of sphere itself, from one chain prediction, and plans the later nodes again after an edit; a Δv-only edit of the last node costs no prediction. Refused: a time out of order with its neighbors, or (for any node but the first) a time the path does not reach.
- **Which node counts:** `burnNode` is the first node when no change of sphere lies ahead of it. `nodeInfo`, maneuver SAS, the burn's accounting, the HUD, the T key and warp's stop before the burn all use it; completing it makes the next one first.
- **Changes of sphere:** nodes planned in the sphere being left are dropped (a lone node, as always); nodes planned beyond the change stay; if the node then first was not planned for the new body, it and everything after it go. Rails warp carries on through the change and stops before the next burn, or **at the change itself when that burn is already due** (the advisor's find: otherwise warp would run past it).
- **"Warp to node"** with the first node beyond a change of sphere is refused with its own words ("warp to the change of sphere first").
- **The map and panel:** every reached node is marked; the selected one has the handles. The node panel says "Maneuver node 2 of 3", steps between nodes (‹ ›), and offers "Add node after": the new node starts with no Δv at the low point of the first patch around another body (where a capture burn belongs), else half an orbit on. Only the first node can be placed by clicking the orbit; later nodes move with the panel's time buttons. A node other than the first shows no burn time.
- **Known limits, recorded:** a node cannot be inserted before an existing later node (only changed or added at the end). If the first node completes with the throttle still open and the second is due within a minute, the leftover thrust counts for the second. A node whose planned change of sphere never happens (the player flew another path) cannot be burned until it is edited or deleted; the map shows it as not reached.

Checked in the browser: from low orbit, "Place node for Lumen", 4 m/s less, "Add node after", 200 m/s retrograde: the second node is around Lumen and the panel reads "Ap 227.4 km · Pe 72.40 km" around Lumen, drawn on the map. Every record and every Milestone 4 node and warp-to test passes unchanged.

### A4. Closest approach between two vessels

The rules above, as a new function beside the encounter search.
**Tests:** for two known orbits the closest approach matches a fine brute-force sampling; markers on both paths; refused across spheres; the prediction code's results for existing cases unchanged (Milestone 4's tests and records pass).
**Physics core:** no. **Orbit code:** a new function only. **Save format:** no.
**Done when:** in the browser, adjusting a node with the panel moves the closest-approach markers and the distance.

**Built (2026-11-15):** `closestApproach` (`src/sim/orbit/approach.ts`) samples both orbits and narrows every dip; `targetApproach` (`src/sim/world/targetApproach.ts`) runs it for the flown vessel and its target vessel along one patch of the flown vessel's predicted path, from the patch's start to the first of: the patch's end, the end of the target's own coast (its next event from the shared finder), or `encounterSearchOrbits` orbits. A target around another body gives "Around another body"; a landed target gives nothing. The map draws the target's orbit thin in the target's color and two hexagons (where each will be) joined by a line, labeled "Closest to target 425 m in 00:11:25"; the node panel has a "Closest" line. Both use the path after the selected node when it is reached, else the path as it is, and are worked out again only when the prediction, the target or the selected node changes (`FlightScene.targetApproach`). Checked in the browser: with the rendezvous scenario, a 20 m/s node gives 609 m; +10 m/s on the panel moves the markers and gives 425 m.

### A5. SAS modes

The four modes, their icons, the T key's cycle.
**Tests:** each mode's pointing as a pure function; the menu's state (locked in a career until its node); a vessel in each mode turns to the expected angle; the modes in a save (format 8 from A1).
**Physics core:** the SAS target angle only (the controller is unchanged); advisor with A5. **Save format:** no change (A1 defined it).
**Done when:** in the browser, target mode points the nose at a nearby vessel and holds it.

**Built (2026-11-15):** `sasTarget` points target and anti-target along the direction to the target (vessel or body) and radial out and in along the vessel's position from the body's center; with no target the target modes keep the attitude, as maneuver mode does with no node. The direction is worked out once per step in `stepPhysics`, for the flown vessel only and only in a target mode (`targetReadouts(...).bearingRad`), and handed to `advanceVessel` as a new last argument; every other vessel gets null, so nothing else changes. `unattended` turns a target mode into Hold. The T key cycles off, hold, prograde, retrograde, maneuver (with a node), radial out, radial in, target and anti-target (with a target); the SAS menu has nine icons in two columns of five, each its own shape (radial: spokes out, spokes in; target: a hexagon, a crossed hexagon), disabled with a reason when there is no node or target. In a career the radial modes come with the Stability system (its description says so); the target modes are locked, naming "Docking", until B7 adds that node. Tests changed because they stated the old cycle (named in the commit): `sas.test.ts`, `sasMenu.test.ts`, `flightControls.test.ts`. Checked in the browser: in the rendezvous scenario, target mode turns the nose to the vessel 2 km ahead and holds it there.

### A6. RCS blocks: turning and translation

The rules above, with the user's answer 5: RCS blocks turn the vessel as well as moving it ("What the answers change").
**Tests:** translation in zero gravity changes velocity by thrust × time / mass along the right axis and nothing else (no turn); propellant used matches the flow at the stated Isp; an RCS part sharing tanks with an engine drains with it by equal fraction; firing RCS refuses rails warp and drops warp above 4×; a vessel with an RCS part and no input flies exactly as one without it; RCS's Isp is below every engine's in the catalog (a data test); A0's records and every older one unchanged.
**Physics core: yes** (forces in `advanceVessel`, RCS in the feed plan, RCS in `enginesBurning`), advisor first. **Save format:** no change (A1 defined `translate`).
**Done when:** in the browser, the arrow keys move a vessel sideways and back without turning it.

**Built (2026-11-15), with the advisor's corrections:** the "RCS Block" (`rcs-block`: a side part placed as legs are, 40 kg, ₣500; its `rcs` block: 1 kN per direction, Isp 220 s vacuum and 120 s at sea level, 2,000 N·m for turning). The arrow keys (four bindable actions) send `setTranslate`; each axis is −1, 0 or 1. **Translation** pushes through the center of mass along the nose and to the vessel's left, never turning it. **Turning by hand** (never SAS): the torque is the wheels' (as limited today) plus each fed block's 2,000 N·m, capped at the top of the turn range; the blocks fire, and burn, only for the share of their torque the cap lets through, so a light vessel already turning as fast as allowed never fires them (`src/sim/world/rcs.ts`). **Feed:** the blocks reach tanks from their mount by the engines' walk; `feedPlan(…, withThrusters)` includes them only while RCS is in use (advisor: an idle vessel's pools must stay exactly as before), joining an engine's pool where they share a tank. **Burning:** `EngineStatus.burning` stays engines only (the node's burn, lift-off, sound); a new rule `thrusting` (engines or RCS) is what rails warp, physics warp above 4× and leaving a vessel check. RCS fires only for a flying vessel in physics, never debris, a landed vessel or the lift-off step; a translation command ends rails warp and any "warp to", as the throttle does. Dry blocks add no torque. Measured against the designs: two blocks lift a 12 t hopper's hand turn from 0.41 to 0.74 rad/s², an orbiter's from 0.10 to 0.17; a full starter rocket gains 9% for about 0.9 kg/s (starting values, untested by hand). Tests: translation by the rocket equation, across and both ways, flows, the shared pool, refusals, and the same craft with inert blocks (a test catalog without `rcs`) flying a burn, a coast and an SAS turn identically. Tests changed because they stated the old rules or texts (named in the commit): `catalog.test.ts` (the part list; RCS is Sandbox-only until B7), `bindings.test.ts`, `eventMessages.test.ts`, `warpIndicator.test.ts`. A developer scenario "RCS near a vessel". Checked in the browser: holding ← for 2 s adds 1.06 m/s to the vessel's left and nothing along; ↑ adds 1.07 m/s along; the nose and turn rate stay still; the blocks are drawn on both sides of the tank.

### A7. Pumping

The rules above: a `pumpPropellant` command and a small panel.
**Tests:** mass conserved exactly; refused across a decoupler and while engines or RCS fire; an amount above what the source holds moves what it holds, and above what the destination takes moves what fits; the center of mass moves as expected.
**Physics core:** no (a command between steps). **Save format:** no.
**Done when:** in the browser, propellant can be moved from a lander's tank to its upper tank and back.

**Built (2026-11-15):** `src/sim/vessel/pump.ts` (pure: which tanks connect, why two cannot be pumped between, the move itself) and the `pumpPropellant` command (`fromId`, `toId`, `amountKg`, null for all that fits). It moves at once, no more than the source holds and no more than the destination takes; the source loses exactly what the destination gains, and the total is the same to the last bit of rounding (tested within 1e-9 kg; "exactly" in the plan cannot hold bit for bit for every pair of doubles). Walls: a stack decoupler, a radial decoupler without crossfeed (with crossfeed the player may pump either way); docking ports join them in A9. Refused while `thrusting` (an engine or RCS). The pump panel (P, rebindable) lists the flown vessel's tanks top first ("Tank 1  720 kg / 736 kg"), takes a click for the source and one for the destination, offers 100 kg, 1 t and "All that fits", and says why it cannot pump. The developer scenario "RCS near a vessel" now has two tanks. Checked in the browser with real clicks: all that fits from the lower tank into the upper, then 100 kg asked back, of which the 73 kg that fitted moved.

### A8. Upcoming events

The rules above: the list, and "warp to" each, including another vessel's event in the tracking station.
**Tests:** the list equals each vessel's `findNextEvent` answer and node stop; sorted; warp to another vessel's event in the tracking station stops just before it; with a vessel flown, every Milestone 4 warp-to test passes unchanged; the Milestone 4 warp records unchanged.
**Physics core:** no. **Orbit code: yes** (warp targets for unflown vessels), advisor first. **Save format:** no change (A1 allows it).
**Done when:** in the browser, from the tracking station, warp to a second vessel's arrival at Lumen stops before it.

**Built (2026-11-15), with the advisor's corrections:** `vesselUpcoming` / `upcomingEvents` (`src/sim/world/upcoming.ts`, read only): each non-debris, non-landed vessel's next change of sphere (naming the body entered), entry into air or impact from the shared finder, searched afresh so rails warp's cached answers are never seeded by the list (advisor: that would shift warp's times in the last bits; a test runs a rails warp with and without reading the list every tick and gets equal worlds), and the start of its burn from `nodeInfo`. The app keeps them between frames (`src/app/upcomingList.ts`: on rails until the orbit changes, in physics a few times a second). In flight the map has an "Upcoming events" panel listing every flight's events and the flown vessel's closest approach to its target on the path as flown; only the flown vessel's rows offer "Warp to", mapped onto Milestone 4's kinds unchanged (change of sphere → `soi`, burn → `node`, anything else → `point`). In the tracking station the same list offers "Warp to" for every vessel: `setWarpTarget` kind `event` with the vessel and the event's time stops `warpStopBeforeEventS` (10 s, new in `data/tuning.json`) before it, or `warpStopBeforeImpactS` before an impact. The sim bounds it (advisor): refused with a vessel flown (`flying`), too soon to stop before (`notAhead`), or after that vessel would reach the air or the ground (`lostFirst`, since warp would never stop for a vessel lost first). An `event` target lives while nothing is flown and its vessel exists; every other kind keeps Milestone 4's rule. `railsTick` needed no change. The arrow keys on a vessel without fed RCS blocks no longer end rails warp (the advisor's catch from A6). Checked in the browser: the transfer scenario's arrival at Lumen listed on the map and in the tracking station; "Warp to" there stopped 10 s before it with "Timewarp stopped: at the event". **Found:** with nothing flown, a vessel on rails changes sphere only during rails warp; at a physics warp level (1× to 16×) in the tracking station it carries on along its old orbit past the boundary until rails warp next runs, which then applies the change at once. This was so before Milestone 7 and is not changed (orbit code beyond this step); recorded in `docs/handoff.md`.

### A9. Docking port parts, stack and side

Both port parts (stack and side, "What the answers change") in `data/parts.json` (50 kg, small drag, blocks feed like a stack decoupler), in the builder's palette, placed with the builder as it is (a stack part, like a decoupler). **What Milestone 5 must revisit:** placing ports and RCS thrusters by pick up and place, showing which way a port faces, and side docking ports if the user wants them (question 3).
**Tests:** designs with ports validate; a port blocks feed; its mass and drag.
**Physics core:** no. **Save format:** no.
**Done when:** in the browser, a port can be added to the top of a capsule and to the bottom of a stage.

**Built (2026-11-15):** "Docking Port" (`docking-port`, a stack part, 1.25 m × 0.3 m) and "Side Docking Port" (`side-docking-port`, a side part, 0.4 m across × 1 m), each 50 kg, ₣800, drag 0.6 at both ends, with a `dockingPort: { kind }` block (a side port must be a side part, a stack port must not). Both are walls for the feed (engines never draw across them) and for the pump. `portFacing` / `openPorts` (`src/sim/vessel/ports.ts`) say which way a port's open face points: a stack port toward the end with nothing attached (up on top of a column, down at the bottom; a port with parts on both ends has none), a side port outward. They are drawn as a dark collar with a cyan plate on the open face, so the player sees which way it points. Sandbox only until B7's Docking node. Checked in the browser by dragging from the palette, as the builder works today: a port on top of the starter rocket's capsule, one under its last engine (which, like any part below an engine, stops that engine firing), and a mirrored pair of side ports on a tank. **What Milestone 5 must revisit:** placing ports and RCS blocks by pick up and place, showing which way a port faces while placing it, aligning side ports between two designs, and warning when a port under an engine stops it firing.

### A10. Hints, controls, documents and review of 7a

Hints for targets, RCS and pumping; the controls reference; `docs/handoff.md` (hand checks), `docs/design-status.md` (§2 vehicle assembly: RCS; §3 control; §4 map), `CLAUDE.md`. The advisor reviews 7a. The same session then goes on to 7b.
**Tests:** hint and controls tests for the new text. **Physics core:** no. **Save format:** no.
**Done when:** the list "Before calling 7a done" is satisfied.

**Built (2026-11-15):** hints "A target", "RCS blocks" and "Pumping propellant" (each once, naming the keys bound); the controls reference lists the five new actions from the bindings table (the arrow keys and P); `docs/handoff.md` (7a's state, findings, hand checks 26–30), `docs/design-status.md` (§2, §3, §4, §13), `CLAUDE.md`. The advisor's review of 7a as a whole and what it changed are recorded in `docs/handoff.md` (touchdown in the new modes tested, the upcoming list's search horizon, two missing tests, small fixes).

### B0. Records first

Before blueprints and assembly change:
- **Assembly figures of every kind of design** the game has (stack, boosters, asparagus, lopsided, legged, the starter rocket, one with RCS from A5): mass, center of mass and inertia, drag both ways, the contact rectangles, `vesselStats`, and the feed plan's pools and their amounts (`goldenDocking.test.ts`, its own files). Derived results and chosen fields, not the whole `assemble` or `feedPlan` objects, so that B2 may add what it needs to the parts without breaking the record.
- **A version 8 save** mid-rendezvous (two vessels, a target, RCS in use), with where it goes, for B1.

**Tests:** the records pass and fail when a constant is nudged (by hand, then reverted).
**Physics core:** no. **Save format:** no.
**Done when:** the records exist and pass.

**Recorded (2026-11-15):** `src/sim/world/goldenDocking.test.ts` with `golden/docking/assembly-*.json` for twelve designs (the starter rocket, sounder, space hopper, orbiter, boosters, boosters with an upper stage and crossfeed, asparagus, lopsided, legged lander, an RCS craft, a tug with a nose port, RCS and a side port, and an engineless tanker with a bottom port): every part's place and size, the columns and side parts, mass properties full, half and empty, drag, both contact shapes, `vesselStats`, each engine's and RCS block's reach, and the feed plan's pools, engines and blocks (full, half, and full with RCS in use). And `save/fixtures/save-v8-rendezvous.json` (the "RCS near a vessel" craft targeting the vessel ahead, SAS on target, RCS firing forward, saved after four seconds) with `save-v8-rendezvous-after.json` (two more seconds firing, then a coast; 900 ticks). Test support `src/sim/testing/docking.ts` (`tug`, `tanker`). The records failed when the docking port's mass (50 → 51 kg) and the RCS thrust (1,000 → 1,001 N) were nudged by hand, and passed once each was put back. No older record or fixture changed.

### B1. Blueprint format 3 and save format 9

`attachedTo.reversed`; the docked-partner records (`docked`, above) and the control part on the vessel; schemas; migrations (blueprint 2 → 3: nothing reversed; save 8 → 9: nothing docked, the control part the capsule).
**Tests:** every old design and save fixture loads; a format 3 blueprint with nothing reversed gives the same assembly as its format 2 self; a design with a reversed attachment is refused for launch; the B0 save loads and goes on bit for bit.
**Physics core:** no. **Save format: yes** (blueprint 2 → 3, save 8 → 9), advisor first.
**Done when:** the tests pass and every record is unchanged.

### B2. Assembling a docked vessel, partner frozen

The rules above; `fireableEngines`, staging and the parachute and legs skip frozen parts.
**Tests:** every B0 and 3b record unchanged; a reversed copy of a design has the same mass, the mirrored center of mass, the swapped end-on drag; a pair joined nose to nose has the hand-worked center of mass and inertia; a frozen partner's engines never fire, its parachute never opens, its stages are never counted.
**Physics core: yes** (assembly, feed, staging), advisor first. **Save format:** no.
**Done when:** the tests pass.
Side-by-side partners too ("What the answers change"): a partner with its own side columns; if the assembly cannot place it, **stop and report**.

### B3. Collision between vessels, and breaking

The user's answer 1, as "What the answers change" describes: oriented contact rectangles between every pair of physics vessels, an impulse conserving momentum, no bounce, and destruction above the touching part's crash tolerance (`destroyed`, cause `collision`).
**Tests:** two vessels drifting into each other slowly stop against each other with momentum conserved; fast, the one whose touching part cannot take it is destroyed; vessels that never touch fly bit for bit as before (A0's records and every older one unchanged); deterministic; a vessel and its own dropped stage at separation do not collide at once (pieces start apart or are ignored for a short time: decide and test).
**Physics core: yes**, advisor first. **Save format:** the new cause in events only (events are not saved).
**Done when:** the tests pass, and in the browser two vessels set to drift together meet and stop, or break.

### B4. Capture

The rules above.
**Tests:** two vessels approaching port to port at 0.3 m/s dock; at 0.8 m/s, or 20° askew, they do not; nose to nose and nose to tail both join the right way up; linear and angular momentum conserved exactly across the merge; vessels with no ports, or not in physics, never interact (A0's records unchanged); deterministic.
**Physics core: yes** (a vessel-to-vessel pass in `stepPhysics`), advisor first. **Save format:** uses format 9.
**Done when:** the tests pass, and in the browser two vessels set up close together (a dev scenario) dock.

### B5. Undocking, and records of a docked pair

The rules above. Then, as new records for later milestones (the roadmap asks for them): a docked pair's mass properties, drag and contact shape before undocking, and each half's after (`goldenDocking.test.ts`, recorded once B5 works).
**Tests:** dock then undock gives back two vessels with their own ids, names, stages, state, records and blueprints (each equal to what it was); momentum conserved; the push separates them; a save mid-dock loads and undocks the same.
**Physics core: yes** (the split and the partner's restored state), advisor first. **Save format:** uses format 9.
**Done when:** the tests pass and the new records exist.

### B6. Several capsules

The rules above: the control part, "control from here", the attitude dial and SAS following it.
**Tests:** a docked pair controlled from either capsule shows the dial and points SAS the right way; launching a design with two capsules is still refused.
**Physics core: yes** (SAS's reference direction), advisor first. **Save format:** uses format 9.
**Done when:** in the browser, controlling from the partner's capsule turns the dial over.

### B7. Refuelling and the career

Pumping across a dock (A6's command, allowed across a docked port). This departs from the roadmap's "refuelling with Milestone 3's feed rules": engines do not draw across a dock (question 7). The Docking node and the First docking milestone.
**Tests:** a tanker docked to a lander refuels it and undocks; `progression.test.ts` unchanged; a scripted docking flight in a career reaches First docking; the node's price checked against what a career has earned by then.
**Physics core:** no. **Save format:** no.
**Done when:** the tests pass, and in the browser a docked tanker refuels a lander.

### B8. Starting values written down; hints, controls, documents, hand checks and review

`docs/handoff.md` (hand checks; what Milestone 5 must revisit), `docs/design-status.md` (§1 infrastructure, §2 docking ports, §3 RCS), `CLAUDE.md`. The advisor reviews 7b.
**Done when:** the list "Before calling 7b done" is satisfied.
Hand checks 11 and 12 are not possible (user): docking is not tuned by hand in this milestone. Write the starting values (capture, RCS, undocking push, collision) in this file as untested by hand, and add hand checks for when the user can play.


**Built (2026-11-16): the starting values, none tuned by hand** (the user cannot do hand checks 11 and 12; they tune docking later by feel). All in `data/parts.json` and `data/tuning.json`:

| What | Value | Where |
|---|---|---|
| RCS Block | 40 kg, ₣500, 1 kN each way, Isp 220 s vacuum / 120 s sea level, 2,000 N·m for hand turning | `rcs-block` |
| Docking Port (stack) | 50 kg, ₣800, 1.25 m × 0.3 m, drag 0.6 both ends, crash tolerance 10 m/s | `docking-port` |
| Side Docking Port | 50 kg, ₣800, 0.4 m across × 1 m, drag 0.6, crash tolerance 10 m/s | `side-docking-port` |
| Capture | faces within 0.4 m, within 10°, relative speed at most 0.5 m/s, closing at least 0.001 m/s | `docking` |
| Undocking push | 0.2 m/s each way (the faces part at 0.4 m/s) | `docking.undockSpeedMS` |
| Collision | no bounce, no friction; a part breaks above its own crash tolerance; overlap under 1 mm left alone | `collision.ts` |
| Warp to another vessel's event | stops 10 s before (30 s before an impact) | `warpStopBeforeEventS` |
| Docking node | 60 science, after Orbital navigation and a first orbit | `data/tech.json` |
| First docking | ₣20,000 and 15 science | `data/career.json` |

Also built in B8: a hint the first time a vessel docks (what works, the part menu, Undock). The controls reference lists every key from the bindings table; the part menu is a right click, named in the hint. Documents: `docs/handoff.md` (7b's state, findings, hand checks 31–37), `docs/design-status.md`, `CLAUDE.md`. The advisor's review of 7b is recorded in `docs/handoff.md`.

## Records

| Record | When | Why |
|---|---|---|
| Two vessels coasting close together, at 1× and 4× | A0, before A5 | Nothing records two vessels in physics at once; RCS changes `advanceVessel` |
| Version 7 save with two vessels near each other | A0, before A1 | A1 changes the save format |
| Assembly figures, stats and feed pools of every design kind | B0, before B1–B2 | B2 changes how a vessel is assembled |
| Version 8 save mid-rendezvous | B0, before B1 | B1 changes the blueprint and save formats |
| A docked pair before undocking, and each half after | B5, once docking works | Protects docking for later milestones (roadmap) |

Existing records are never re-recorded.

## What touches the physics core, the orbit code or the save format

> Written before the answers. Also: A1 (warp levels, a save migration), A3 (orbit code: the prediction with several nodes), A6 (RCS turning as well), B3 (physics core: collision between vessels). The step numbers in the table are the draft's: its A1–A7 are now A2, A4–A6, A8; its B3 is A9.

| Step | Touches | Advisor |
|---|---|---|
| A1 | Save format 8 (all its fields) | Before |
| A3 | Orbit code: a new closest-approach function (nothing existing changed) | With A1 |
| A4 | SAS target angle (controller unchanged) | With A5 |
| A5 | Physics core: RCS force and flow, RCS in the feed plan and in the one "burning" rule | Before |
| A7 | Orbit code: warp targets for unflown vessels | Before |
| B1 | Blueprint format 3, save format 9 | Before |
| B2 | Physics core: assembly, feed and staging with reversed, frozen parts | Before |
| B4 | Physics core: vessel-to-vessel capture in the step | Before |
| B5 | Physics core: the undocking split and restored state | Before |
| B6 | Physics core: SAS's reference direction from the control part | Before |

Thrust direction is not touched: a reversed partner's engines are frozen.

## Hand checks this milestone adds

### 7a

1. **A rendezvous by hand.** Launch two vessels into orbit (the second a little later), target the first from the second, and bring them within 100 m using nodes and the closest-approach markers. Are the readouts and markers enough?
2. **The last meters on RCS.** Inside 100 m, use the arrow keys to match speed and close at a walking pace. Is the thrust right?
3. **Pumping.** Move propellant between a lander's tanks and back. Is the panel clear?
4. **The upcoming events.** With three flights under way, open the tracking station: is the list readable, and does each "warp to" stop where expected?

### 7b

5. **Docking.** Bring two ports together slowly and dock; then try faster and askew. Does capture feel right?
6. **Undocking.** Undock and back away on RCS.
7. **Refuelling.** Dock a tanker to a lander in orbit, pump, undock, and land on Lumen with it.
8. **Control from the other capsule.** On a docked pair, control from the partner's capsule: do the dial and SAS make sense?

After this milestone about 33 checks wait; `docs/roadmap.md` part 8 says which should be done before which later milestone. **Hand checks 11 and 12 (flying boosters, landing on legs) should be done before step B8.**

## Before calling 7a done

- Steps A0–A10 are ticked.
- `npm test` and `npm run build` pass; every golden record (A0's included), `mission.test.ts` and `progression.test.ts` pass unchanged; `git diff` shows no record or fixture rewritten.
- Save format 8 has its migration, schema, the version 7 fixture and a test that it loads and continues bit for bit.
- RCS's specific impulse is below every engine's (a data test), and RCS counts as burning for warp.
- The advisor has reviewed A1, A2, A3, A6, A8 and 7a as a whole.
- `docs/handoff.md` is updated with 7a's state, so a later session could carry on from 7b if this one stops.
- `docs/handoff.md` lists 7a's hand checks; `CLAUDE.md` and `docs/design-status.md` are updated.

## Before calling 7b done

- Steps B0–B8 are ticked; the starting values are written down as untested by hand.
- `npm test` and `npm run build` pass; every golden record (B0's and B5's included) and both scripted balance tests pass unchanged.
- Save format 9 has its migration, schema, validation, fixtures and load-and-continue tests (blueprint format 3 was dropped during 7b: designs do not change).
- Docking and undocking conserve momentum exactly, and undocking gives each vessel back exactly what it had when nothing fired, drained or was pumped while docked (tested); otherwise its own parts, ids and state, with propellant and staging as they are.
- The advisor has reviewed B1, B2a, B2b, B3, B4, B5, B6 and 7b as a whole.
- `docs/handoff.md` lists 7b's hand checks and what Milestone 5 must revisit; `CLAUDE.md` and `docs/design-status.md` are updated.

## Questions the draft asked (answered: see the next section)

1. **Hulls:** do docking ports alone meet, with hulls of different vessels passing through each other (recommended; in `CLAUDE.md`'s "Proposed, not decided")? If hulls should collide, B4 becomes a rigid-body contact system between vessels, larger than the rest of 7b together; the plan would need a new step for it and its own records.
2. **Maneuver nodes:** keep one node per vessel through this milestone, planning a rendezvous one burn at a time (recommended; also in "Proposed, not decided")? If several nodes are wanted now, the node commands, the node panel, the prediction, warp to the node and the save format all change, and that is best its own milestone before 7, or folded into 12 as proposed.
3. **Side docking ports:** leave them out of this milestone (recommended; the one-axis vessel model cannot hold a partner sitting crosswise), or plan the larger change they need?
4. **Split:** build 7a, then 7b, as with Milestone 4?
5. **RCS:** a separate side part (recommended), or built into every capsule? Translation only, through the center of mass (recommended), or also turning? **Pumping:** at once when asked (recommended: no warp catch-up to define), or at a rate over time?
6. **Career:** one Docking node with ports, RCS and the target modes at 60 science (recommended), or a separate Rendezvous node for the target modes? The radial modes with the Stability system?
7. **Refuelling:** only by pumping across a dock (recommended; a port blocks feed like a decoupler, so engines never draw across it), or should engines draw across a dock automatically? The roadmap said "using Milestone 3's feed rules"; this plan departs from that.
8. **Keys:** the arrow keys for RCS translation and Y to cycle targets (both free today)?
9. **Hand checks 11 and 12** (flying boosters, landing on legs) gate the tuning step B8: can they be done before then?

## Answers from the user (2026-11-14)

1. **Hulls collide.** Every part of a vessel collides with every other vessel; a hit faster than the touching parts can take breaks the vessel (no "hulls pass through").
2. **Several maneuver nodes, chained**, now in this milestone (not Milestone 12): each node plans from the path the one before it leaves.
3. **Side docking is included**, besides stack docking.
4. **Split:** 7a, then 7b; move work from 7b to 7a so each costs roughly the same usage.
5. **RCS** is a part, "RCS blocks", that both turns the vessel and moves it. **Pumping** at once: accepted as recommended.
6. **Career:** one Docking node at 60 science with ports, RCS and the target modes; radial modes with the Stability system (as recommended).
7. **Refuelling** only by pumping across a dock (as recommended).
8. **Keys:** arrow keys for RCS translation, Y to cycle targets (as recommended).
9. **Hand checks 11 and 12 cannot be done.** Docking is not tuned by hand in this milestone: the starting values stand, and the user tunes them later by feel.
10. **Warp levels:** physics warp up to 16×, then rails above that; no 10× rails level.

## Changed during 7b (user, 2026-11-15): docked vessels are one vessel, and everything works

These win over everything above, including "What the answers change" and the rules and steps for docking (B1–B6).

**The user's answers.** "When docked, both vessels essentially merge into one"; asked whether the partner's engines, RCS, decouplers and parachute should work while docked, the user chose **everything works**: every engine and RCS block fires (an engine on a partner docked nose to nose pushes the other way), the partner's decouplers separate, its parachute and legs work, and Space stages all of it. This replaces "the partner is frozen while docked".

**Storage (the session's choice, agreed with the advisor; to be confirmed by the user in the summary).** Blueprint format 3 and `attachedTo.reversed` are dropped: designs do not change. Save format 9 gives a vessel:

- `docked`: one entry per partner, `{ dockId, hostPortId, portId, partner }`. `partner` is the partner's own state with its own blueprint, stage numbers, `nextStage`, name, SAS mode, nodes, career records and its own `docked` list, but no motion and no propellant. Whether it is turned end for end is derived from the two ports' facings, not stored. `dockId` is derived (`d1`, `d2`, … in order).
- The partner's propellant lives in the vessel's `propellant` under prefixed ids (`d1/tank`), so mass, the walls and pumping work on one list.
- `controlPartId`: the capsule the vessel is controlled from (B6); null means its own capsule.
- Checked on load: ids without the separator `/`, both ports exist and face each other, no port used twice, prefixed propellant keys match the partner's tanks. A vessel with nothing docked saves and loads exactly as in format 8.

**The merged vessel (B2a).** Each partner is assembled by itself (with its own partners, recursively) and placed rigidly: turned 180° in the plane when its port faces the same way as the host's (along and across both change sign), and moved so the two port faces meet. Its parts get prefixed ids and, when turned, `reversed: true`. Stack and side docking, and partners with their own side columns, all come from the same placement, so B2's "stop and report" case no longer arises. Every part works in it: engines (thrust along their own nose, so a reversed engine pushes backward, with the matching torque), RCS (directions turned), wheels (all capsules), drag (a reversed part's end faces swapped), contact and legs (a reversed leg reaches up). Δv, thrust, burn time and the node's remaining Δv use the merged vessel's mass and signed thrust along the nose; where the engineer's computation cannot take a merged vessel, the HUD says so rather than show a wrong figure. A vessel with nothing docked assembles to the very object it does today.

**Staging (B2b, B4).** Stage numbers are not rewritten. Each partner keeps its own numbers and `nextStage`, live while docked: a part of a partner is lit when its stage is below that partner's `nextStage`. Space fires the vessel's own next stage while it has one, then each partner's in dock order; the HUD's Next stage line follows the same order. The parachute and the legs have one state for the merged vessel (arming any parachute arms it; G moves every leg), which both halves keep at undocking.

**The splitter (B2b, new step).** One function over the merged vessel's parts and joints (attachments and docks) removes the joints that part (fired decouplers, or the dock being undone) and turns each piece into a vessel, placed and moving as that part of the vessel was, with momentum conserved. Rules: the piece holding the flown vessel's own root stays the flown vessel; a piece holding a partner's root gets that partner's stored identity back (name, id, stages, SAS, nodes, records); a dropped piece of the host that holds a port carries the partner docked to it. Undocking (B5) is the same function with one dock removed, plus the push apart.

**The user's answers before B4 (2026-11-15).** Asked about the one throttle driving opposed engines on a docked pair, the user asked instead for a way to **switch an engine off** ("this way you can disable one of the engines to go in a direction"), within a **right-click menu on parts in flight**: a tank shows how much propellant it holds and pump controls; an engine shows its thrust limit (adjustable), its current Isp, its gimbal limit, and a switch to turn it off. The staging question (the host's stages before a partner's) was not answered: it stays as built, to revisit with the builder in Milestone 5. **New step B6b** builds the part menu and the engine switch (save format 10: each vessel's and partner's switched-off engines, by its own part ids; the thrust limit changed in flight is the blueprint's own `thrustLimit`). **Gimbal** (also asked for: "make engines gimbal but not too much") changes how every existing rocket flies, so every golden record would change, which the user's rules forbid without their agreement: it is not built in Milestone 7; the part menu shows "no gimbal" for now, and the summary asks the user where gimbal should go.

**What "gives back exactly what it had" now means.** Undocking returns each vessel's own parts, ids, name, stage numbers, state and records exactly. Its propellant, its `nextStage` and its parachute and legs come back as they are at undocking: equal to before docking only when nothing fired, drained or was pumped while docked (tested in that case).

**Built B1 (2026-11-15):** `VesselState.docked` (`DockedPartner`: `dockId`, `hostPortId`, `portId`, `partner`) and `controlPartId`; `PartnerState` is a vessel without propellant, body, motion, attitude, controls, parachute and legs; `DOCK_SEPARATOR` is `/`. The schema refers to itself (a partner may have partners). Migration 8 → 9: nothing docked, control part null. Checked on load (`dockIssues` in `src/sim/save/game.ts`): part ids without `/`, unique `d1`-style dock ids, both dock parts existing and being docking ports, no port holding two partners or used by two docks (at the same or the next level), each partner's blueprint valid, and every prefixed propellant key naming a partner's tank. That the two ports face each other is checked when the merged vessel is assembled (B2a). Tests: format 9 round-trips a lone vessel, a docked pair and a partner with a partner; bad records are refused; every old fixture loads (B0's version 8 save goes on bit for bit). Tests changed because they listed what each format added (named in the commit): `game.test.ts`, `careerSave3b.test.ts`, `target.test.ts`. No record or fixture changed.

**Steps, replacing B1–B5's texts:**

- **B1. Save format 9** (the fields above, schema, migration 8 → 9: nothing docked, control part null; validation). Tests: every old fixture loads; B0's version 8 save loads and goes on bit for bit; a format 9 save with a docked pair round-trips; bad dock records are refused. **Save format: yes**, advisor first.
- **B2a. The merged vessel's shape and parts** (`vesselAssembly`, cached by identity; every reader of a vessel's parts goes through it). Tests: every B0 and older record unchanged; a nose-to-nose partner's lit engine pushes the pair toward the tail at F/m; two opposed equal engines give no net push while both drain; a reversed off-axis engine turns the right way and a mirrored pair cancels; a merged pair's hand-worked mass properties. **Physics core: yes**, advisor first.
  **Built B2a (2026-11-15), in three commits, with the advisor's corrections:** `vesselAssembly` (`src/sim/vessel/merged.ts`) returns the blueprint's own assembly when nothing is docked, else the merged one, cached by the `docked` list and blueprint; `dockPlacement` puts each partner's port face on the host's (turned when they face the same way; a stack port never meets a side port; a docked port is no longer open), and the save checks call it. `StackPart.reversed` and `Assembly.docks` appear only on merged vessels. Drag (a turned column's or side part's end faces swap), contact (a turned column's top is its own bottom) and legs (a turned leg reaches toward the nose and does not count for tipping over) follow. Every reader of a flying vessel goes through `vesselAssembly`; a guard test (`src/sim/mergedAssembly.test.ts`) keeps it so. Engines: a partner's part is lit by the partner's own stage counter (`partOwner`, `engineLit`); a turned engine pushes toward the tail (`BurningEngine.direction`), its torque from its offset signed by that; thrust sums, the node's burn time and the braking start are signed (multiplying by +1 is exact, so no undocked figure moved). RCS blocks are **not** turned (advisor: each pushes either way, so turning them would cancel the host's). Delta-v left reads "— docked" (the engineer's computation reads one design). Drawing: a turned part is drawn upside down about its own center, a turned engine's flame points toward the nose. `src/sim/world/dock.ts` joins two records (`joinRecords`), used by test support and a developer scenario "Docked nose to nose". Tests: the shapes (nose to tail, nose to nose, side by side, a side partner with boosters), a turned partner's engine pushing toward the tail by the rocket equation, opposed engines cancelling while both drain, a turned off-axis engine's turn, RCS across the dock, a partner's engine refusing rails warp. Every record unchanged. Checked in the browser: the docked pair drawn nose to nose, delta-v "— docked". **Not done:** a mirrored pair of turned off-axis engines cancelling (no simple symmetric docked design: one partner of a mirrored pair is turned, the other not).

- **B2b. Merged staging and the splitter.** Tests: Space fires the host's stages, then the partner's; a partner's decoupler fired while docked drops the right piece with momentum conserved; a host decoupler drops a piece that carries its partner. **Physics core: yes**, advisor first; records of a docked pair's separation once it works.
  **Built B2b (2026-11-15), with the advisor's corrections:** records are rebuilt through units (`src/sim/world/dock.ts`): a merged vessel is broken into units (one owner's parts each) joined by dock edges, and rebuilt from a root unit by walking outward, so docks are always flat and in placement order, every partner's port is its own part, and the control part is renamed with its unit or dropped when it leaves (`unitsOf`, `rebuild`, `flattened`, `joinRecords`). The splitter (`src/sim/world/split.ts`, `splitVessel`) cuts each unit at its fired decouplers, groups the pieces the remaining docks join, and makes one vessel per group: the flown vessel's own root keeps the vessel (same id, still flown); a piece with a partner's root gets that partner's identity back; any other is new debris (no nodes, no science records), carrying what is docked to it. Each group starts where its parts were, moving as they moved, turned by 180° when its root was turned; pushes are impulses (decouplers' through the centers of mass, in pairs; B5's undocking push at a point, turning the pieces). A vessel with nothing docked still separates through `separateStage`, so every record is unchanged. Staging (`src/sim/world/mergedStaging.ts`): the vessel's own stages first, then each partner's, each by its own counter; the HUD's Next stage line and stage tanks follow. New record: `golden/docking/flight-docked-pair.json` (the developer scenario's pair, both engines lit and opposed, then a coast). Tests: parts in the same places before and after a split, momentum kept, a chain of three cut in the middle, a turned piece, a partner left rooted at a decoupler saving and loading, the control part renamed and reset, staging order. Checked in the browser: Space twice and Z on the docked pair: both flames, pointing away from each other, and the pair holds still.

  **Built B3 (2026-11-15), with the advisor's corrections:** `src/sim/world/collision.ts` and a pass in `stepPhysics` after every vessel has moved. **Every part is a box** (as tall as the part, as wide as its diameter, legs as mounted), not the contact rectangles (advisor: the core's widest box would meet before a side port could, and pieces overlap at birth): the user's "every part collides". A probe before writing (detection only, throwing on any overlap, over the whole suite) found one overlap in every recorded flight: a booster engine's box and the core engine's, 6 mm deep, at the moment they separate, moving apart. Only parts moving toward each other respond: an impulse along the separating-axis normal stops their closing (no bounce, no friction), applied to both velocities and turn rates, so linear and angular momentum are kept; the contact point is the middle of the corners inside each other, so a square face-on hit turns nothing. When they still overlap by more than 1 mm they are moved apart along the normal by inverse mass (the shared center of mass stays put), and the angular momentum that move would add while they slide is taken back from their spins. A vessel is destroyed when the closing speed exceeds its touching part's crash tolerance (`destroyed`, cause `collision`, with the closing speed, the other vessel and where, so the explosion and the wreck camera stay in space). **Separation:** pieces start touching and moving apart, so they never respond. **Capture's speed rule, settled now (advisor):** because there is no bounce, a hit that is too fast stops dead with the ports close together; capture (B4) therefore needs the ports to be closing at between 0.05 and 0.5 m/s, so a stopped or separating pair never docks. Tests: a slow head-on bump (both move on at half speed, no turn), an off-center hit keeping linear and angular momentum, a mirrored approach, a hard hit breaking both, determinism, boosters dropping without a collision; every older record unchanged. `npm run bench:warp`: the worst tick at 16× with five vessels is still about 0.5 ms. Developer scenario "Drifting into each other". Checked in the browser: two craft closing at 1 m/s meet port to port and stop. **Known limits:** at 60 Hz a 1.25 m hull is passed through without touching above about 75 m/s relative; a landed vessel takes no part (a flying one passes through it).

  **Built B4 (2026-11-15), with the advisor's corrections:** save format 10, defined whole here (each dock's `lead`, the vessel it arrived with, so undocking gives a group back its identity; each vessel's and partner's `disabledEngines` for B6b). Capture (`src/sim/world/capture.ts`) runs in `stepPhysics` before collisions: only the flown vessel docks, never debris, with a vessel in physics around the same body. Two open ports of the same kind (stack with stack, side with side) dock when their faces are within 0.4 m, facing each other within 10°, moving relative to each other at no more than 0.5 m/s in any direction (advisor: not only along the normal) and closing at least 0.001 m/s (advisor: just above rounding, so a pair stopped against each other docks once pushed; a too-fast hit stops dead and stays undocked), and when `dockPlacement` accepts them. The closest such pair wins. The merged vessel (`joinRecords`) keeps the flown vessel's id, attitude and controls, sits at the pair's center of mass moving at its velocity, and turns at the rate that keeps the pair's angular momentum about that center. `docked` and `undocked` events with messages and sounds; values in `data/tuning.json` (`docking`), untuned. Tests: a dock at 0.3 m/s with both spinning (linear and angular momentum kept), nose to nose and nose to tail the right way up, side ports, no dock at 0.8 m/s over five seconds but a dock once pushed on RCS, none at 20° askew or sliding sideways, a stack port against a side port colliding, debris and nothing flown, determinism, and a pair captured at its partner's port saving and giving the pair back on undocking. Developer scenario "Docking approach" (ports 2 m apart, closing at 0.25 m/s). Checked in the browser: it docks ("Docked with Visitor"). **Found while checking:** coming in at 1 m/s over 16 m, the faster craft's orbit rises and it arrives half a meter to the side: too far to dock until lined up with ←/→ (orbital mechanics, as it should be). **Not done (advisor, does not block):** the merged attitude is the flown vessel's, so a light tug docking 10° off swings a heavy partner's far end by meters in one step; sharing the snap by inertia would avoid it.

  **Built B5 (2026-11-15), with the advisor's corrections:** an `undock` command (either port of a dock, by its merged id; refused while thrusting, for a port that is not docked, on rails or on the ground; ends rails warp like staging). It splits the vessel at that dock through the splitter and pushes the halves apart at the port's face along its facing, sized (turning included, as the collision pass does) so the faces part at twice `undockSpeedMS` (0.4 m/s). The flown half keeps its id; the other gets back the identity of the vessel it arrived as. Advisor's fixes: the splitter no longer resets the flown vessel's held direction (it did at every split since B2b); and since a docked vessel has one parachute state, a half whose parachutes have not fired comes back stowed and one whose parachute stage has fired never comes back stowed (armed instead). An `undocked` event. Tests: dock then undock gives both records back exactly when nothing fired, drained or was pumped; a spinning side-by-side pair keeps linear and angular momentum and parts at about 0.4 m/s without docking again; refusals; a partner staged while docked comes back with its counter moved on and its engine lit; an armed parachute does not come back stowed; a save made while docked undocks the same. New record: `golden/docking/undock-docked-pair.json` (the pair's mass properties, drag and contact before, each half's after, and a minute of flight). Checked in the browser (developer hooks; the menu that offers Undock comes in B6b): "Undocked from Visitor", the two drift apart. **Known limits:** which half's parachute was torn or opened while docked is not known (one state); the legs likewise, but G fixes them.

  **Built B6 (2026-11-15), with the advisor's corrections:** a `setControlPart` command (a capsule of the merged vessel by its merged id; the vessel's own capsules are stored as null; anything else refused; checked on load). `controlOffsetRad` is π when the controlling capsule is a turned partner's. SAS takes its inputs in that capsule's frame and its target back, so every mode points that capsule's nose (no lookup and no arithmetic with no control part, so no record moved); the attitude dial's nose follows; the arrow keys move toward that capsule's nose and left (`translate` is in the control frame); the hull, its drawing, contact and the map keep the vessel's own angle. Undocking or any split now keeps the player with the capsule they control from (a splitter rule, advisor: not a vessel switch afterwards, which would stop every vessel's turn): that piece is flown with the controls, target and SAS mode, the vessel's own half is left at rest (a target mode becomes Hold), and the held direction turns with the flown piece's frame. A partner's maneuver nodes are dropped at capture (they were planned for a path it no longer flies alone). Tests: the command and its refusals, prograde settling from either capsule with the dial agreeing, choosing a turned capsule in Hold turning nothing, ↑ toward the controlling nose, undocking while controlled from the partner (momentum kept, the player goes with it), the load check, designs still needing one capsule. Test changed because it stated the old rule: `split.test.ts` (the control part's piece is now the flown one). Checked in the browser: the dial turns over when controlled from the partner's capsule. **To tell the user:** maneuver mode turns the controlling capsule's nose along the burn, so controlling from a turned capsule points the host's engines backward and the node's remaining Δv grows while burning; control from a capsule facing the engines that will burn (hand check 8). The mission clock and flight report restart when undocking hands the player the partner's half (a new flown id).

  **Built B6b (2026-11-15):** a right click on a part of the flown vessel in the flight view (not on the map) opens a menu beside the cursor (`src/ui/partMenu.ts`, its content a pure `partMenuModel`; the part found under the cursor by `FlightScene.partAt`, the smallest part box there). A tank: its propellant, "Pump from here" and "Pump into here" (the pump opens with that tank chosen). An engine: Burning / Lit, throttle closed / Not lit yet / Switched off; its specific impulse at the pressure around it; its thrust limit with −10% and +10% (`setThrustLimit`, written into its owner's blueprint, no lower than a career allows); "Gimbal: None yet"; and Switch off / Switch on (`setEngineEnabled`, the owner's `disabledEngines`, save format 10). A switched-off engine never burns, and the node's burn time and the braking start leave it out. A docking port: which way it faces, what it is docked to, and Undock (refused while thrusting). A capsule: Control from here. Esc or × closes the menu. Tests: opposed docked engines cancelling until the partner's is switched off, the thrust limit (steps, floor, owner, refusal for a tank), a switched-off engine kept in a save, and the menu's content for an engine, a tank, a port and a capsule. Checked in the browser: on the docked pair with both engines burning, a right click on the visitor's engine and Switch off: its flame goes out and the pair accelerates.

  **Built B7 (2026-11-15/16):** the pump crosses a dock: a docked port leads on to the port it is docked to, a free port is still a wall, and engines still never draw across a dock (question 7 stands). The pump panel names a partner's tanks ("Tank 2 (Visitor)"). The **Docking** node (60 science; needs Orbital navigation and a first orbit; unlocks the two ports, the RCS Block and SAS target and anti-target; nothing else needs it) and the **First docking** milestone (₣20,000 and 15 science: the flown vessel docked, not landed). Price: by a first orbit a career has earned about 45 science from milestones alone (reach 10 km, space, orbit, return from space), which Orbital navigation (45) takes; Docking at 60 comes after a few more situations or a Lumen flyby, so it is a step after navigation, not a shortcut through the tree. `progression.test.ts` passes unchanged. Tests: a tanker docked to a lander refuels it by pumping and each keeps its propellant on undocking; the lander's engine reaches only its own tank; the node's place in the tree; docking in a career pays First docking once. Tests changed because they stated the old rules: `catalog.test.ts` (the Milestone 7 parts are no longer Sandbox only), `sasModes7.test.ts` (the target modes now come with Docking, as A5 said they would). Checked in the browser: on the docked pair, the pump moved the visitor's propellant into the host's tank.

- **B3. Collision** as planned. **B4. Capture** as planned, keeping the pair's combined center of mass position and velocity exactly, snapping attitude only, and taking angular momentum about that center. **B5. Undocking** through the splitter. **B6–B8** as planned.

## What the answers change (these win over the rules and steps above)

- **Warp levels (A1, new).** `railsWarpLevels` becomes 100, 1,000, 10,000, 100,000 (the 10× level goes); the warp-up key from 16× goes to 100× rails. Restore the tuning check that rails levels be faster than the top physics level (dropped in Milestone 4). A save at 10× rails (format 7 `{rails, 10}`, or a version 6 index 4) loads at 100× rails: the 7 → 8 migration maps it, with a fixture taken in A0 first. This changes how existing worlds warp (only that level), so: every golden record, the scripted mission and career must still pass (they never use 10× rails; `goldenWarp` scripts choose levels by factor and use 1,000×, 10,000× and 100,000×); the tests that name 10× rails (`fastWarp.test.ts`'s rails fallback, the level lists) change, and the commit names them. Advisor first. The tracking station's dead physics presses (`docs/handoff.md`) stay as they are unless the advisor sees a cheap fix.
- **Chained maneuver nodes (A3, new).** A vessel holds an ordered list of nodes (`nodes`, save format 8; `node` migrates to a one-element list). The prediction applies them in order along the path (`predictWithNode` generalised: each node's burn is applied to the path the previous one leaves; nodes past a change of sphere apply in the new sphere). The node panel edits the selected node and offers "Add node after"; maneuver SAS and the HUD follow the first node; completing the first moves to the next; rails warp stops before the first node's burn; warp to node means the first. `setNode` and `removeNode` gain an index. Hard constraint: a vessel with one node predicts, warps and burns bit for bit as before (Milestone 4's records and tests). Advisor first (orbit code). A3 also removes "Proposed: more than one maneuver node" from `CLAUDE.md`.
- **RCS blocks (A6).** The part is "RCS Block" (a side part, placed as legs are). Each block gives translation (1 kN starting value per block, through the center of mass) and adds to the vessel's control torque for turning (`command.torqueNm`-like, a starting value of 2,000 N·m per block), firing (and using propellant) when turning as well as translating. Turning with RCS counts as burning only while its thrusters fire; the reaction-wheel turning of capsules is unchanged. A vessel without blocks keeps its torque and feed bit for bit.
- **Docking port parts move to 7a (A9).** "Docking Port" (stack) and "Side Docking Port" (a side part on a tank or capsule, open face outward), in `data/parts.json`, the palette and the builder as it is; they block feed like decouplers; nothing docks until 7b. What Milestone 5 must revisit: placing ports and RCS blocks by pick up and place, showing which way a port faces, aligning side ports.
- **Side docking (B1, B2, B4).** Two side ports join face to face with the vessels' axes parallel (the same way up or reversed), the partner hanging across from the flown vessel like a side column. B2 must place a partner that has its own side columns (nested); if the assembly cannot, **stop and report**. A stack port meeting a side port (a crosswise partner) is never captured; the vessels collide instead.
- **Collision (B3, new; replaces "hulls pass through").** Every vessel in physics collides with every other in physics, using each vessel's contact rectangles (the shape ground contact already uses), oriented, with an impulse that conserves momentum (no bounce, starting value) and friction none. If the closing speed at the contact exceeds the crash tolerance of a touching part, that vessel is destroyed, as on the ground (a `destroyed` event with the cause `collision`); both may be. Deterministic; vessels that never come within reach fly bit for bit as before (A0's records). Capture (B4) is checked before collision: two ports meeting within the capture limits dock instead of colliding. Advisor first; records first (A0's pair records cover vessels that do not touch).
- **No tuning step by hand.** B8 writes the starting values down (capture distance, speed and angle, RCS thrust and torque, the undocking push, the collision rule) as untested by hand, and adds hand checks for when the user can play. Hand checks 11 and 12 are recorded as not possible (user).
- **Save format 8 (A2)** also holds the node list (A3) and allows a rails 100× level for migrated 10× saves (A1 happens first and may itself need the format bump: if so, A1 defines format 8 whole and A2 only uses it).
- **Questions 1 and 2 of the draft** are decided: `CLAUDE.md`'s "Proposed, not decided" loses the hull and maneuver-node lines.
