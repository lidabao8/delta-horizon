# Milestone 3b: Finish rocket design depth

> **Approved by the user on 2026-11-14.** Build it step by step without asking again. Written from the documents alone (no code was read), so step 0 begins by looking. Steps 8–10 of `docs/archive/milestone-3.md` were set aside by the user; this plan brings them back in a different order with a few additions.

**Goal:** Milestone 3 is finished. The radial decoupler, landing legs and nose cone can be researched and bought in a career; scripted tests fly a boosted rocket, a crossfed rocket and a lander on legs; and the flight view and HUD show the new parts correctly. Nothing that flies today flies differently.

Why this comes first, and why as its own milestone, is in `docs/roadmap.md` part 2.

## How to pick this up

1. Read `CLAUDE.md` (the rules), `docs/handoff.md`, `docs/archive/milestone-3.md` (the rules for every part and system here; they are not repeated) and then this file.
2. Look at the status list below and at `git log`. Continue from the first unticked step.
3. Once approved, work through the steps in order without asking again. Ask the user only to depart from the plan, when a step says "stop and report", or when a decision here turns out to be wrong.
4. Finish each step completely: code, tests passing (`npm test`), `npm run build` passing, a look at the game in the browser for anything visible, then tick the step below, log any decision in `CLAUDE.md`, and commit.
5. **Consult the advisor** (`advisor` subagent) before step 2 settles any career number, before any step that turns out to need the physics core or the save format after all, and before declaring the milestone done.
6. Numbers marked as starting values are hand estimates. Tests decide the final values; record changes here in the same commit.

## Status

- [x] 0. Look first, then record: golden records of a boosted flight and a legs landing. What already exists is listed under step 0; six flight records and five design records added in `src/sim/world/goldenSideParts.test.ts`.
- [x] 1. Career: costs, two tech nodes, balance checks (Milestone 3 step 9). Prices 50 and 40 kept; boosters open nothing early; **a pre-existing finding reported to the user**: a 9 t stack rocket already reaches a Lumen flyby (see step 1).
- [x] 2. Scripted flights: boosted, crossfed and on legs (Milestone 3 step 10, first half). Table under step 2. **Reported to the user:** at the same launch mass, boosters carry less to orbit than a stack, and crossfeed only about matches it.
- [x] 3. Flight drawing of side parts, legs and plumes (Milestone 3 step 8, first half). Legs swing out and in; a plume per burning engine. The 30-part frame rate was not measured (hidden pane).
- [x] 4. HUD, messages and audio for legs and stages (Milestone 3 step 8, second half). Legs line and warning, stage propellant over every lit engine, booster wording.
- [x] 5. Leftovers: the thrust marker for a chosen stage, the Undo button. The marker follows a clicked stage; the Undo fault was not reproduced with real clicks (hand check 13 kept).
- [x] 6. Documents, hand checks and review (Milestone 3 step 10, second half). Advisor reviewed; see step 6.

## Hard constraints

- **Nothing that flies today changes.** Every golden record, `mission.test.ts` and `progression.test.ts` pass with their current designs, margins and expected values. If a step cannot keep that, stop and ask the user: it would be a balance change.
- **No step is expected to touch the physics core or the save format.** Each step says so below. If one finds that it must, stop, consult the advisor and ask the user before going on.
- Existing golden records and old-format fixtures are never re-recorded here. Step 0 only adds records.
- The rules in `docs/archive/milestone-3.md` stand as written (attachment, feed, staging, separation, legs, career).
- The sim stays pure, deterministic and plain data (`CLAUDE.md`).

## Scope

In:

- Career costs and the two tech nodes for the new parts, with the balance checks from `docs/archive/milestone-3.md` step 9.
- A scripted pilot that can fly boosted rockets, and three scripted flights.
- Correct drawing of side columns, legs (out, in and moving), a plume for every lit engine, and dropped boosters.
- The HUD's legs indicator and retracted-legs warning; one message and one sound per group of engines.
- The centre-of-thrust marker for a chosen stage; the Undo button looked into.
- Golden records for boosted and legged vessels.

Out (other milestones in `docs/roadmap.md`):

- Exhaust particles, engine shrouds, shaded parts, any new visual effect: Visual effects (Milestone 6).
- SAS icons, the atmosphere bar, the warp indicator, node editing, new readouts: Flight interface, map and time warp (Milestone 4).
- The pick-up-and-place rework of the builder; the fuel flow drawn on the rocket: Builder (Milestone 5).
- Solid motors, struts, fairings: Atmosphere, heat and structure (Milestone 10).
- Any change to a part's stats, to a launchpad limit, or to an existing tech node.

## Steps

### 0. Look first, then record

The documents disagree a little about what already exists, so begin by finding out, and pin today's behaviour before anything is touched.

- **Look.** Read the flight view, HUD, event messages and audio code for the new parts and list, in this file, what of steps 3 and 4 already exists. (Documented as built in Milestone 3 step 4: the HUD's "Next stage" line. Documented as missing in `docs/handoff.md`: legs drawn as plain rectangles, only the core engine has a plume, no legs indicator or warning.) Check whether the new parts already have `costFunds` in `data/parts.json`.
- **Record.** Add golden records, bit-for-bit like the existing ones, for behaviour built in Milestone 3 steps 2–5 that the documents do not show as pinned:
  - a mirrored two-booster rocket from the pad through booster burnout and separation, crossfeed off;
  - the same with crossfeed on;
  - a one-sided rocket (the "Side parts" scenario) for a few hundred steps, to pin thrust torque;
  - a lander deploying its legs and touching down on Lumen, and one touching down with them stowed;
  - `vesselStats`, `massProps`, `dragProfile` and the stage list for each of those designs.
- The new records are added beside the existing ones. Run the recording so that existing record files are not rewritten, and confirm with `git diff` that none changed.

**Tests:** the new golden tests, passing on today's code.
**Physics core:** no. **Save format:** no. Tests and test support only.
**Done when:** the new records pass on today's code, fail when a physics constant is nudged (check once by hand, then revert), and no existing record or fixture has changed.

**What step 0 found (2026-11-14).** Read from the code, not the documents:

- **Already built, though `docs/handoff.md` lists it as missing:** the three new parts already have costs in `data/parts.json` (radial decoupler ₣400, landing leg ₣700, nose cone ₣200), so step 1 only adds the tech nodes and the checks. The readouts already compute the legs' state (`FlightReadouts.legs`: out, moving, stowed, or null without legs); only the HUD does not show it. `legs.warnBelowM` (2,000 m) is already in `data/tuning.json`. The events `legsMoving` and `legsRefused` already have a message and a sound (both event switches handle them). The engine rumble already follows the total thrust of every burning engine (`thrustN` in the readouts).
- **Already grouped:** one `engineIgnited`, `engineBurnout` or `stageSeparated` per press or instant, listing every part, and the sounds play at most once per step. What is missing is the wording: the messages say "Stage separated" and "Engine out of propellant" whatever the count, and a booster drop reads as a stage.
- **Drawing:** side columns, side parts and the nose cone (an ogive) are already drawn in flight and in the builder, on the correct side (`vesselGraphic.ts` walks every column). Legs are a plain rectangle (the fallback), the same out or in. **Only one plume:** its width comes from the core column's bottom engine and its size from that engine's output, so boosters have no plume, and a vessel whose core engine is not burning has none at all. Debris is drawn from its own blueprint.
- **HUD:** the "Next stage" line exists (Milestone 3 step 4). There is no legs indicator, no retracted-legs warning, and no Δv readout. The stage propellant gauge reads the tanks the core engine reaches (`engineStatus().tanks`), not every burning engine's pools: with crossfeed on that is all of them, with it off the boosters' tanks are left out.
- **Builder:** the thrust marker uses the first stage only, as documented.
- **Golden snapshots** (`vesselSnapshot`) list only the core column's parts and leave out `nextStage` and `legs`. The new records use a fuller snapshot (`fullWorldSnapshot`) with every part, the stage counter and the legs, and every field of each event.

**Recorded** (`src/sim/world/goldenSideParts.test.ts`, files in `src/sim/testing/golden/side-parts/`): a two-booster rocket with an upper stage flown to burnout with crossfeed off and on (staged from the tanks themselves, not from a readout, so later HUD changes cannot change the script); the "Side parts" lopsided rocket for 8 s (it swings over and is lost by tilt after 5 s); a lander falling 30 m onto Lumen at 3 m/s and 23°, with its legs deployed on the way (lands at 10.1 m/s), with them stowed (lost by tilt) and without legs (lost by tilt); and the design figures (every part's position, mass properties full and empty, drag, contact shape and standing height with legs out and stowed, stages, stage contents, `vesselStats` on Cradle and Lumen with the off-centre check) of five designs. Recorded with `UPDATE_GOLDEN=1` on that file alone; `git status` showed no existing record or fixture changed. Checked by hand: raising the side drag coefficient by one part in a million fails the boosted and lopsided flights; a 30 cm change to the leg's reach fails the legs landing and the design records. A 1 cm change to the leg's reach or a 0.01 rad change to a tilt limit changes no flight record (the touchdown falls on the same 1/60 s step, and these flights are not near the limits), but does change the design records.

### 1. Career: costs, two tech nodes, balance checks

From `docs/archive/milestone-3.md` step 9, with a measuring step put in front of the pricing.

- **Measure before pricing.** From the scripted career, write down the science a career holds when each node becomes available, and the total cost of every other node open at that moment. (Documented: 55 science after the first orbit, 102 after the Lumen flyby, 182 after the landing; existing nodes cost 15–80.) Price the two nodes so that neither is free and neither delays the scripted career's existing purchases.
- **Costs** for the radial decoupler, landing leg and nose cone. Starting values (`docs/archive/milestone-3.md`): ₣400, ₣700, ₣200.
- **Two nodes** in `data/tech.json`. Starting values (`docs/archive/milestone-3.md`):
  - **Side boosters:** radial decoupler and nose cone. Requires staging, heavy tanks and the First orbit milestone. 50 science.
  - **Landing legs:** requires the lander engine node (so a Lumen flyby). 40 science.
- The builder's locks for the new parts; refusal at launch for a design that uses a locked one.
- A hint the first time a design has off-centre thrust.
- **Balance checks** in `progression.test.ts`, with the new parts allowed where the tree allows them:
  - the existing career flights are unchanged, row for row, against the table in `docs/archive/milestone-2.md`;
  - the 2.7 t and 4.5 t launchpad checks still hold (the new nodes need a first orbit, so they cannot help there);
  - **the 9 t launchpad and a Lumen flyby.** Today's test only refuses one particular Lumen rocket on that launchpad by mass. Compute, by Δv budget with the same 15% margin as the Lumen-return check, the best 9 t stack rocket and the best 9 t boosted rocket against what a flyby needs.
- **Stop and report** to the user, with a recommendation, if any existing row changes, or if boosters newly make a Lumen flyby possible on the 9 t launchpad. Either would be a balance change. Do not change a part, a limit or an existing node to make a check pass.

**What step 1 found and did (2026-11-14).**

- **Measured** from the scripted career (unchanged): 55 science after the first orbit, 102 after the Lumen flyby, 182 after the landing, as documented. Cradle gives at most 105 science before any Lumen flight (its four situations, 60, and the four milestones that need no Lumen, 45).
- **Prices kept at the starting values** (advisor agreed): Side boosters 50 science (it needs staging and heavy tanks: 145 with its prerequisites), Landing legs 40 (it needs the lander engine: 120 with what the scripted career lacks after the flyby). The scripted career buys neither, so none of its purchases moves. Part costs were already in `data/parts.json` (₣400, ₣700, ₣200; see step 0).
- **Pacing, for the user:** on the scripted path, Side boosters cannot be owned before Lumen science exists (145 > 105), and Landing legs cannot be bought before the first landing (62 science left after deep throttling, against 120 for the lander engine and legs). After the landing, 182 science buys one new branch, not both (230). All eleven nodes cost 425. The game's science through Return from Lumen comes to 545 (340 from situations, 205 from milestones), so the whole tree can be bought; the scripted career has earned 317 by the landing.
- **Locks:** none needed in code. A part is locked unless a researched node lists it, so the palette greys the three parts and `lockedIssues` names the node ("Radial Decoupler is not researched yet (Side boosters)"); launch refuses.
- **Hint:** "Thrust off centre", shown once in the builder when the engineer's off-centre warning is on (`offCentreThrust` in `src/app/hints.ts`). It is the one hint shown outside flight; in the builder it sits on the left, like the tutorial's card.
- **The 9 t launchpad** (Δv budget: 3.4 km/s to orbit and 0.9 to Lumen, plus 15%: 4,945 m/s). Best stack: **5,382 m/s** (Engine A first stage with 2,830 kg, Vacuum Engine upper stage with 3,625 kg). Best boosted: **5,352 m/s** (one pair of 575 kg drop tanks with crossfeed on an Engine A core, Vacuum Engine upper stage). **Boosters do not newly make a flyby possible**, so step 1's stop condition did not fire.
- **Reported to the user, not changed: a 9 t stack already reaches Lumen.** The budget passes, and the scripted pilot flies it. A player who skips the Stability system can collect all 105 of Cradle's science, because the first orbit can be flown by hand on SAS Hold: the pilot flew the scripted 9 t orbiter to 75 × 203 km with only staging and wider tanks researched. That pays for staging, wider tanks and the vacuum engine (95). The career then launches an 8.9 t two-stage stack with a parachute through the ₣30k funds floor (it costs ₣15.8k), reaches orbit and passes into Lumen's sphere with about 360 kg to spare. The vacuum engine is what makes this possible: the best Engine-A-only 9 t stack (4,423 m/s by budget) ran dry in the transfer burn at every push tried. A gate that binds must cost more than the 70 science staging and wider tanks leave: a vacuum engine price above 70, or making it also need Stability (110 in all). Making it need First orbit would not bind. The documents' "a Lumen rocket needs the 30 t launchpad" holds only for the particular rocket the test refuses. This predates 3b. **The user decided (2026-11-14) to make the vacuum engine also need Stability;** `progression.test.ts` now checks that rule and that a 9 t stack without the vacuum engine does not reach Lumen.
- **The scripted pilot** points the vessel by hand (steering with SAS on Hold) when a career refuses SAS Prograde or Retrograde. It never does so when those modes are allowed, so every earlier scripted flight is flown exactly as before.
- **A dev scenario**, "Career: after a flyby", loads a career with everything researched but the two new nodes and 200 science, for checking them in the browser.

**Tests:** the checks above; locked parts refused in the builder and at launch; a save made before this step loads with the two nodes unresearched and nothing else different.
**Physics core:** no. **Save format:** none expected: nodes and costs are data, and a saved career lists the nodes it has researched. If loading an older career save needs a migration after all, stop and treat it as a save format change (new version, migration, fixture, advisor).
**Advisor:** before settling the two node costs.
**Done when:** the scripted career passes unchanged, the new checks pass or have been reported, and in the browser a career can research both nodes and launch a boosted rocket.

### 2. Scripted flights

From `docs/archive/milestone-3.md` step 10.

- The `Pilot` in `src/sim/testing/flights.ts` learns to fly boosted rockets: it presses the stage key when the engines the next press would drop have run dry. It still uses only the controls a player has.
- `mission.test.ts` gains three flights:
  - a boosted rocket on the 30 t launchpad reaches orbit, **and its payload is compared** with a stack rocket of the same launch mass;
  - a crossfed ("asparagus") rocket reaches orbit;
  - a lander on legs lands on Lumen at a speed and tilt that the golden record from step 0 shows destroys the same lander without them.
- Write the results in this file as a table (design, launch mass, payload or margin), in the style of `docs/archive/milestone-2.md`. They are the first entries for boosted rockets in the balance plan (`docs/roadmap.md` part 6).
- **Report, do not tune,** if the boosted rocket does *not* carry more than the stack, or if crossfeed carries far more than either. `docs/archive/milestone-3.md` expects boosters to win; if the flights say otherwise that is a finding about the game for the user, not a reason to change part stats here.

**Tests:** the three flights; every existing flight unchanged.
**Physics core:** no (test support only). **Save format:** no.
**Done when:** the three flights pass repeatably, their figures are in this file, and anything surprising has been reported.

**What step 2 found (2026-11-14).**

- **The pilot's stage rule** is now the engineer's panel's: press when the lit engines the next press would drop have nothing left to burn, or, if it drops none, when every lit engine has nothing left (`Pilot.stageDue`). For one full run of every test, the pilot checked this against the old rule ("the core engine's tanks are empty") at every tick of every stack-only flight, and they never disagreed; the check was then removed. `mission.test.ts` and `progression.test.ts` passed unchanged throughout.
- **The comparison** (`mission.test.ts`, "rockets with side parts"): the same top (parachute, capsule, a 1.25 m × 3 m tank on a Vacuum Engine, a decoupler) on two lower halves of exactly the same launch mass, 27.90 t. Each rocket is flown to orbit with pushes east of 70, 100, 150 and 200 steps, and the best is kept: the most vacuum Δv left in an orbit between 70 and 400 km (the "payload" here: what the rocket still has to spend once in orbit).

| Design | Launch mass | Best orbit | Mass in orbit | Δv left in orbit |
|---|---|---|---|---|
| Stack: 1.5 m first stage on Engine A, 1.25 m × 4 m second stage on Engine A | 27.90 t | 75 × 91 km (push 100) | 7.76 t | **4,609 m/s** |
| Boosted: 1.25 m × 5 m core on Engine A, two 1.25 m × 5 m boosters on Engine A, crossfeed off | 27.90 t | 75 × 196 km (push 200) | 5.12 t | **3,955 m/s** |
| Asparagus: the same with crossfeed on | 27.90 t | 75 × 88 km (push 200) | 7.79 t | **4,563 m/s** |
| Lander on legs, from 2 km over Lumen: brakes to 3 m/s at 30 m, engine cut, steered to 23° | 4.38 t | lands at 10.7 m/s, 23° | | the same lander without legs is lost (tilt) |

  Before any flying, the rocket equation gives the same order at exactly 27.90 t (the engineer's vacuum Δv): stack 8,078 m/s, asparagus 7,939, boosters 7,456. The finding is a property of the parts, not of the scripted piloting. An earlier run over three booster sizes (core 4–6 m, boosters 4–5 m) gave the same order every time: the stack ahead of crossfed boosters by −1% to +4%, and ahead of boosters without crossfeed by 8–20%.
- **Reported, not tuned: boosters do not carry more than a stack.** `docs/archive/milestone-3.md` expected them to win. On the 30 t launchpad a single Engine A (350 kN at sea level) still lifts a stack, so each booster's own Engine A (700 kg) is weight the stack does not carry. Boosters do give thrust a stack cannot: a stack has one engine per stage, so a single Engine A cannot lift a stack heavier than about 36 t. They should therefore come into their own on the 100 t launchpad. That was not flown here. Crossfeed does not carry far more than either. **Accepted by the user (2026-11-14);** `mission.test.ts` pins it as accepted.
- **The legs landing** uses the conditions of step 0's `legless-landing` record (about 10 m/s and 23° at touchdown), and flies the same script without legs to show the loss. The legs are deployed with the legs key on the way down.

### 3. Flight drawing

From `docs/archive/milestone-3.md` step 8, kept to "correct, in the existing style". Start from step 0's list of what exists.

- Side columns and side parts drawn in flight from the two-dimensional assembly, on the correct side, at every attitude.
- Legs drawn splayed when out, folded when in, and moving between over the deploy time, from the vessel's leg state. The same drawing in the builder (stowed, as mounted).
- A plume for every lit engine, each scaled by that engine's thrust. A flamed-out engine has none while the others keep theirs.
- Dropped boosters drawn as debris, each from its own blueprint.
- No particles, shrouds, shading or glow: those are Visual effects (Milestone 6).

**Tests:** existing renderer tests still pass; a renderer test (in the existing style) that a vessel with two lit side engines produces three plumes, and that a leg's drawn pose follows the leg state.
**Physics core:** no. **Save format:** no. Rendering only: nothing under `src/sim/` changes in this step.
**Done when:** in the browser, a booster launch and a legs landing look right at 1× and 4× warp, the lopsided "Side parts" scenario draws its booster on the correct side, and the frame rate with a 30-part vessel stays near 60 in the dev pane (noting that the pane is not the reference machine).

**What step 3 did (2026-11-14).**

- **Legs** (`src/render/flightView/legs.ts`): a hinge housing at the top of the mount, a strut and a foot pad. Folded, the leg lies within its mounted rectangle (the builder draws it so). Fully out, the outer edge of the pad's underside is exactly the sim's foot (`deployedLegs`, now exported from `massProps.ts` for this, unchanged). In between, the strut turns about the hinge evenly over the deploy time (`legsOutFraction`, from the vessel's leg state). The flight view redraws the hull only while the legs move.
- **Plumes:** one per burning engine (`plumeSources`), at its own nozzle, sized by its own output and nozzle width, with its own ground clearance; engines that stop lose theirs. Each flickers out of step with the others.
- **Debris** was already drawn from its own blueprint, and needed nothing.
- **Under `src/sim/`**, against the plan's "nothing changes": `deployedLegs` exported, and a dev scenario "Legs over Lumen" (a legged lander 3 km up with its legs stowed) for this check and hand checks 12 and 3b-2. Neither changes how anything flies; every golden passes.
- **Looked at in the browser:** the lopsided rocket draws its booster on its left and its leg on its right, standing on the leg's foot; a mirrored booster rocket shows three plumes, the boosters' plumes go out at burnout while the core's stays, both boosters drop as separate debris, and it flies straight at 1× and 4×; a legged lander swings its legs out and in over Lumen and lands standing on its feet; legs in the builder are drawn folded. **Not checked:** the frame rate with a 30-part vessel. The browser pane was hidden most of the session, and a hidden pane draws about one frame a second, so no frame rate could be read. Visible, it showed about 60 fps with the lander. This stays with hand check 2 (frame rate on the MacBook Air).

### 4. HUD, messages and audio

The rest of `docs/archive/milestone-3.md` step 8. Start from step 0's list.

- **Legs indicator** on the HUD: out, moving, in. Hidden for a vessel without legs.
- **Retracted-legs warning** when descending toward a surface below `legWarnBelowM` (2,000 m) with legs in. Whether to warn is a pure readout in the sim's readouts, so the HUD and any test agree.
- **Stage propellant** on the HUD shows the current stage's pools, not one tank set.
- **Messages and sounds:** legs moving, a refused toggle (with the reason), booster separation, an engine flaming out while others burn. Several engines lighting, burning out or separating in the same instant give one message and one sound. Both event switches stay exhaustive.
- **Audio:** the engine rumble follows total thrust of all lit engines; booster separation uses the staging sound.

**Tests:** the warning readout (on above the height, off below it, off with legs out, off when climbing, off without legs); event message and sound tests for each event, including the grouped cases.
**Physics core:** no. A new readout is read-only: it must not change any state. **Save format:** no.
**Done when:** in the browser, a legs landing shows the indicator change and the warning appear and clear, and a booster launch gives one separation message and sound.

**What step 4 did (2026-11-14).**

- **Legs line on the HUD** (right column, hidden without legs): Out, Moving, Stowed. The **warning** is a readout, `legsWarning`: legs stowed or stowing (not on their way out), not landed, descending, and the lowest point below `legs.warnBelowM` (2,000 m). The line then reads "Stowed! Press G" (the key as bound) in the warning colour. The plan's test list said "on above the height, off below it", which reads as swapped; the rule above ("descending toward a surface below 2,000 m") was followed. There is no sound for it: there is still no ground-proximity alarm (Milestone 1 decision).
- **Stage propellant** counts every tank the lit engines reach (before anything is lit, the next press's engines), so a booster rocket shows its boosters' propellant too. For a stack it is exactly the old figure, summed in the same order: the stack golden records, whose scripts stage from this readout, pass unchanged.
- **Messages:** "Boosters separated" (or "Booster", "Stage and boosters", "2 stages") and "Boosters out of propellant" (or "Engine", "3 engines"). The sim's events are unchanged (step 0's records pin every field). The game looks up whether a named part is a booster's with a pure helper, `onBooster` in `vessel/tree.ts`. The legs messages and sounds, the grouping of one event per press, and the engine sound following total thrust were already built (step 0) and now have tests for the grouped cases.
- **Looked at in the browser:** over Lumen with legs stowed, the line turns to "Stowed! Press G" below 2 km; G clears it at once ("Moving"), then "Out". A booster drop gave one "Boosters separated" message. **Not heard:** the sounds (the pane's audio needs a real click to start); the cues are covered by tests.

### 5. Leftovers

- **Centre of thrust for a chosen stage.** Milestone 3 step 7 left the builder's thrust marker showing the first stage only. Selecting a stage in the staging list moves the marker (and the off-centre warning's highlight) to that stage's engines.
- **The Undo button** (hand check 13). In an automated check it seemed not to respond to two quick clicks, while Cmd+Z worked. Reproduce it with real clicks in the browser. If it is a fault, fix it and add a test; if it cannot be reproduced, say so in `docs/handoff.md` and leave the hand check in place.

**Tests:** the marker follows the selected stage (a unit test of the function that picks the engines); an Undo test if a fault is found.
**Physics core:** no. **Save format:** no.
**Done when:** the marker follows the selection in the browser, and the Undo question has an answer written down.

**What step 5 did (2026-11-14).**

- **The thrust marker:** a click on a row of the staging list chooses that stage (the row is outlined); the centre-of-thrust triangle and its warning colour then show that stage's engines. Clicking the row again goes back to the first stage, and if an edit removes the chosen stage the marker falls back to the first. The choice is `markedStage` in `src/app/builderMarkers.ts`, tested. Dragging parts between rows still works as before. Seen in the browser: choosing stage 4 of a boosted Lumen Starter moved the marker up to its lander engine.
- **The Undo button: not reproduced.** In the browser, with the pane drawing about one frame a second, two edits (palette clicks) were undone by two quick real clicks on Undo (a double-click), both redone by two quick clicks on Redo, and one Undo then removed exactly one edit. Undo and Redo were disabled and enabled correctly throughout. No fault was found and no code was changed; the earlier report probably came from a scripted click. Hand check 13 stays in the list.

### 6. Documents, hand checks and review

- `docs/archive/milestone-3.md`: tick steps 8–10 with a line pointing here; update its values if steps 1–2 changed any.
- `docs/handoff.md`: state, and the hand checks below. Remove "Note the flight view still draws legs and side engines simply" from hand check 11.
- `docs/design-status.md`: §2 (flight drawing of side parts) and §9 (eleven nodes). Approving this plan approves that update (the planning session was asked not to edit the file; a building session keeps it current, as Milestone 3 did).
- `CLAUDE.md`: the current-milestone section and any decisions.
- The advisor reviews the milestone.

**Tests:** all of them.
**Physics core:** no. **Save format:** no.
**Done when:** every step is ticked and the list below is satisfied.

**The advisor's review (2026-11-14)** found nothing in the code that blocks, and changed the report:

- **The 9 t finding's options.** "Make the vacuum engine need First orbit" was listed as a fix but closes nothing, since the shortcut already has its orbit. Two more flights settled what does bind: the orbiter reaches orbit by hand without Stability (so all 105 science is reachable), and an Engine-A-only 9 t stack does not reach Lumen (so a vacuum-engine gate works if it costs more than 70). The orbit without Stability is now part of the pinned test.
- **The booster finding** now has the rocket equation's figures at exactly the same mass, so it does not rest on the scripted piloting, and it says it covers three booster sizes.
- The science total (545 against the tree's 425) replaced "not totalled here".
- A constraint for Milestone 4: the 3b design records pin whole `vesselStats`, `massProps`, `dragProfile` and `contactShape` objects, so a field added to any of them fails those records. Written into `docs/archive/milestone-4.md`.
- The 30-part frame rate was tried again; the pane was still hidden, so it stays with hand check 2.

**Milestone 3b is done.** The user decided both findings on 2026-11-14: the vacuum engine now also requires the Stability system (finding 1, option c), and boosters carrying less than a stack is accepted (finding 2). Hand checks 14–16 remain listed; the user assumes they are fine.

## Golden and fixture records

| Record | When | Why |
|---|---|---|
| Boosted flight, crossfeed off and on | Step 0, before any change | Pins Milestone 3 steps 2–4 for boosted rockets; later milestones touch warp and the vessel model |
| One-sided rocket | Step 0 | Pins thrust torque |
| Legs landing, deployed and stowed | Step 0 | Pins Milestone 3 step 5; step 2's landing flight is measured against it |
| Readouts for those designs | Step 0 | Pins the engineer's figures for boosted rockets |
| A career save from before step 1 | Step 1, before `data/tech.json` changes | Shows an older career loads with the new nodes unresearched |

Existing records (`src/sim/world/golden.test.ts` and the old-format save and design fixtures) are not re-recorded.

## Hand checks this milestone adds

Hand checks 9–13 in `docs/handoff.md` already cover building, staging, flying and landing the new parts. This milestone adds:

1. **How the new parts look in flight.** Launch a booster rocket and land a lander on legs. Do the legs read as out or in at a glance? Do the boosters' plumes and the separation look right?
2. **The legs warning.** Descend toward Lumen with the legs in. Is the warning noticed in time to press G?
3. **The new parts in a career.** After a first orbit, research Side boosters; after a Lumen flyby, research Landing legs. Do the prices feel fair beside the other nodes, and is a boosted rocket worth building?

After this milestone about 16 checks wait. `docs/roadmap.md` part 8 says which should be done before which later milestone.

## Before calling the milestone done

- Every step above is ticked, and steps 8–10 of `docs/archive/milestone-3.md` are ticked with it.
- `npm test` and `npm run build` pass. The existing golden tests, `mission.test.ts` and `progression.test.ts` pass **unchanged**; the new golden records and flights pass.
- `git diff` shows no existing golden record or old-format fixture rewritten.
- Every test listed in `CLAUDE.md` still exists and passes.
- Anything a step said to "stop and report" has been reported to the user and answered.
- The results table from step 2 is in this file.
- The advisor has reviewed the milestone.
- `docs/handoff.md` lists the new hand checks; `CLAUDE.md` is updated; `docs/design-status.md` is updated.
- The user has been told what could not be checked by a session.
- Then, and not before: `docs/archive/milestone-4.md` (Flight interface, map and time warp) is written as a **proposal** from `docs/roadmap.md` part 3 and its "Decisions taken" list, and the session stops for the user's approval. Milestone 4 is not built in the same breath.
