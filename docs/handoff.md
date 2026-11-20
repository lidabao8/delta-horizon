# Handoff: where things stand

Updated 2026-11-20, after Milestone 8 (science depth, game rules and Science mode; see the first section below) and the builder's empty-grid start. Read `CLAUDE.md` (rules; the full decisions are in `docs/decisions.md`), then this file, then `docs/design-status.md` (what of `DESIGN.md` exists). The milestone plans are `docs/milestone-1.md` to `docs/milestone-4.md`, `docs/milestone-3b.md` and `docs/milestone-7.md` (all built). **Milestone 5 is built** (see the section below). **Milestone 8 is built** (section below). **Next, at the user's request: Milestone 10, Atmosphere, heat and structure** (it needs its own plan and the user's approval first; `docs/next-session-prompt.md` is the prompt). Still queued, not scheduled: gimbal visuals, every engine gimbals (remove the Gimbal Engine), RCS exhaust effects and an RCS off switch. The Spaceflight Simulator style builder is built (section below). `docs/roadmap.md` holds the approved order for everything after. `git log --oneline` has one commit per step.

## Milestone 8: science depth, game rules and Science mode (built 2026-11-20)

**Where it stands.** 8a to 8g are built and committed on `main` (nothing pushed); `docs/milestone-8.md` has a built note per step. **Save format 13; blueprint and design format stay 4** (the new `overlay` attachment node only widens what is accepted). The user cut the camera, Geiger counter, mapping camera and surface sample, so four instruments exist.
- **Rules (8a):** `world.rules` (presets Relaxed, Standard, Hardcore in `data/career.json`; Standard = today exactly); chosen in the New game dialog; Hardcore turns off Revert and quickload. Funds multiplier applies to milestone and sponsorship funds only; part cost multiplier to launch and recovery alike.
- **Instruments (8b):** overlay parts inside a host (drag one onto a tank or the capsule in the builder; Science group in the parts list). They add mass and cost, nothing else. Four: thermometer (all bands and flyby), barometer (air), magnetometer (high air, space, flyby), seismometer (landed, not at home).
- **Science (8c, 8d, 8e):** regions are longitude arcs per body (`career.json`); flyby is space on a path with energy at or above zero. `runExperiment` pays 40% when run and 60% on recovery, once per (instrument, place, region) in the game. Flight HUD has an Experiments panel; Mission control has the science list. Dev scenario "Instruments, career, 12 km up".
- **Science mode (8f):** "Start a science game": no money, the launchpad opens with milestones.
- **Balance (8g):** instrument values are small (all 43 experiments about 445 science against a 635 tree); `scienceBudget.test.ts` guards it. **Not tuned by hand.**
- **Known limits:** palette thumbnails of the instruments are plain boxes; resizing a host tank does not move an instrument inside it; instruments on a docked partner count in mass but are untested in flight; the builder's empty-grid start (this session's earlier change) keeps the first part as an immovable root (delete it to start over); results on a recovered docked pair are paid once per key.
- **Hand checks to do (49 on):**
49. **Rules.** New game: pick each rule set. Hardcore: the pause menu has no Revert, and F9 (quickload) says it is off. Relaxed: rewards and starting funds are higher.
50. **Instruments in the builder.** Builder, new rocket: set a capsule down, then pick a Thermometer from the Science group and click inside the capsule. An amber box appears in front of it. Lift the capsule's tank with a thermometer on it (click it): the thermometer goes too. Delete the tank: it goes too.
51. **A science flight.** Career (needs Basic instruments researched: 20 science) with a thermometer and barometer on the capsule: fly up. The Experiments panel (top left) shows Ready with a worth in the air; run both, then go to space: the barometer says "Does not work here". Land back at Cradle and recover: do you get the rest of the science?
52. **Regions.** Fly the same instrument over different places; does the worth change with where you are? Read the Science section of Mission control.
53. **A Lumen landing.** With a seismometer land on Lumen in two different places: does the second region pay differently?
54. **Science mode.** Start a science game; reach space and orbit: does the launchpad grow (Mission control)? Is it playable with no money?
55. **Hand check 8 (a career played by hand).** Does the science pace feel right now: too slow, too fast? Say so and the instrument values change.

## Milestone SFS: the free builder (built 2026-11-19)

**Where it stands.** Steps F0 to F10 are built and committed on `main` (nothing pushed); `docs/milestone-sfs.md` has a built note per step and the advisor reviews. **Blueprint and design format 4, save format 12.** `npm test` (1,102 tests in 112 files) and `npm run build` pass.
- **The model:** every part has `place {x, y, rot, flip}` (table meters from the root's centre, quarter turns counter-clockwise). One assembler (`placed.ts`) places everything; the old stack rules (`stackAssemble.ts`) only write places for old designs at load (`withStoredPlaces`) and for blueprints that have none. Joins are worked out from geometry by the builder (`freeBuilder.ts`: `joinsOf`, `retree`, `mergePiece`, `lift`, `deletePart`, `reorient`, `resizePlaced`) and stored as the `attachedTo` tree; the sim never derives them.
- **The builder:** pick a part from the list or the rocket and drop it: it snaps to faces, edges and the grid, and joins where faces touch; `E` turns it a quarter, `F` flips it (also in the part menu); Ctrl or Cmd drags just one part; Alt copies; a part that touches nothing stays loose on the table; mirror symmetry places twins. Tanks resize by handle or menu and carry what hangs past them.
- **Flight:** lying engines push across the axis (thrust vector, torque by height above the center of mass, exact cancellation of mirrored pairs); parts lying on their side are drawn rotated, with plumes; stages with such parts separate through `splitVessel`.
- **Tools:** `COMPARE_GOLDEN=1 npx vitest run` compares every golden record to 1e-9 and prints the largest difference (use before re-recording). Golden records for free rockets: `goldenFree.test.ts`.
- **Known limits:** side parts (legs, RCS, side ports, radial decouplers) stay upright; docks that need a quarter turn are refused; `activeEngine`, the scripted `Pilot` and `stageList` look only at the core's bottom engine (a lying engine joins the first stage); the engineer's stage readouts follow the core's bottom engine; maneuver-mode SAS aims at the engines the next press will light when a lying engine is on a single vessel (`burnEngines`), and at the capsule's nose on a docked one until a lying engine is lit; vessels launched from the builder carry places only because the builder writes them; `flip` is only meaningful for side parts; lying parts in a docked partner are untested; lying tanks have no resize handles (use the menu); a part lifted with its twin leaves the twin in place.
- **Checked in the browser (2026-11-19):** click to pick up and click to set down, a mirror twin appearing on a drop, Delete taking both twins and Undo bringing them back, Ctrl-drag lifting one tank alone (the rest of the rocket stays loose), no console errors. Not looked at by eye: tank handles, flip on a leg or RCS block, lying parts in flight. `builderScene.test.ts` drives the scene with stubs; `workbench-v2-pre-sfs.json` is a pre-SFS workbench fixture.
- **Hand checks to do:** build the starter rocket from nothing and fly it to Lumen; lay a tank on its side and fly; put an engine pair on opposite sides and watch the burn; turn and flip with `E` and `F` and the right-click menu; open every library design and launch it; hold Ctrl while dragging a middle part.

## Milestone 5: the builder (built 2026-11-16 and 2026-11-17)

**Where it stands.** Milestone 5 is built and committed on `main` (nothing pushed): 5a (steps A0–A9), 5b (B0–B6), the user's later changes, and engine gimbal. `npm test` (about 1,055 tests) and `npm run build` pass. **Blueprint and design format 3, save format 11.** `docs/milestone-5.md` has the answers, a built note per step, and the reviews.

- **The builder now:** drag and drop, or click to pick up and click to set down (a part follows the pointer until the next click; Esc or right click puts it back); a part let go away from the rocket stays loose, drawn at 75% and not part of the rocket (kept in the saved table, never in a design or launch); lifting a part takes everything beyond it (away from the capsule) with its mirror twin, Alt copies, dragging the capsule slides the whole rocket; the rocket keeps its capsule still when parts are added or removed; a parts grid with pictures; a right-click part menu; the "Snap tank sizes" setting (default on); fuel flow arrows; docking port marks; a blocked-engine warning; a Δv budget (Cradle orbit to Lumen and back, with its assumptions); free placement (any main part except the capsule and a stack decoupler hangs from the side of a tank or capsule at a height, with mirror twins; no research needed); the nose cone sized like a tank.
- **Gimbal (last):** the Gimbal Engine (`engine-g`, 6°, after the Thrust vectoring node: 45 science, needs Staging and reaching space) adds `thrust × lever to the center of mass × sin(angle)` to the turning torque while it burns (`gimbalTorqueNm`, `advanceVessel.ts`). Exactly zero for every other engine, so no existing record changed. The engineer's panel does not mention it yet. Not tuned by hand.
- **Reviews:** the A2 plan by the Fable advisor; 5a as a whole by the built-in reviewer; the 5b plan and the finished 5b by the Opus advisor subagent (Fable was out of usage credits; run `advisor` with `model: "opus"` if it still is).
- **Tests that changed, and why:** the builder scene's `assemble(` count (`mergedAssembly.test.ts`) and the stored table's type (`storage.test.ts`); version numbers in `format9`, `target`, `builder`, `sideParts`, `blueprintSchema`, `careerSave3b`, and `golden/builder-ops.json`'s `formatVersion` fields only; three rule changes in `sideParts.test.ts` and `vessel.test.ts`, and two refusals in `sections.test.ts` and `builderDrop.test.ts` that format 3 removed; the catalog's part list (gimbal engine). No golden flight record, `mission.test.ts` or `progression.test.ts` changed.
- **Known limits:** a turned docked partner with a stack decoupler above the held part of a hung column may push its piece the wrong way; a mirrored pair let go loose is two separate pieces; loose pieces follow no capsule if it is deleted (they are in table meters); the part menu has no mirror item (R toggles mirror); `autoStage` order for a decoupler in a hung column, `portFacing` for a stack port held on a side, and landing with a side-hung engine below the core were not checked; the Δv budget's margin over the scripted Lumen landing is inferred, not measured; docking-port arrows were not looked at in the browser pane.
- **Hand checks to do:** 8, 9, 13 (rewritten), and 40–47 at the end of this file (the 5a ones, free placement, gimbal).

## The user's answers on Milestone 7 (2026-11-15)

- Every part collides with other vessels; too fast breaks them. Several chained maneuver nodes now. Side docking included. RCS blocks turn and move. Warp: physics to 16×, rails from 100× (no 10× rails). Everything else as recommended (pumping at once; one Docking node; refuelling by pumping; arrow keys and Y).
- **Hand checks 11 and 12 cannot be done** (user). Docking is therefore not tuned by hand; its values stay starting values until the user can play.
- 7a and 7b are balanced to cost about the same: 7a has the warp change, chained nodes and the port parts besides the rendezvous tools; 7b has collision and docking.

## Milestone 7b: collision and docking (built 2026-11-16)

**Where it stands.** Steps **B0 to B8 are built, ticked and committed** (B2 was split into B2a and B2b; B6b was added at the user's request); `docs/milestone-7.md` has a "Built" note under each. `npm test` and `npm run build` pass; no golden record or old-format fixture has changed. Nothing is pushed. **Save format is at 10.** Milestone 7 is done; next is Milestone 5 once the user approves its plan (`docs/milestone-5.md`, a proposal).

- **Built:** records of every design kind's assembly and a version 8 save (B0); save format 9, docked partners and the control part (B1); docked vessels as one vessel with every part working, turned partners included (B2a); one splitter for decouplers anywhere and for undocking, and merged staging (B2b); collisions between vessels, part by part, breaking above a part's tolerance (B3); capture and save format 10 (B4); undocking (B5); control from here (B6); the right-click part menu in flight and switching engines off (B6b); refuelling across a dock, the Docking node and First docking (B7); starting values, a hint, documents (B8).
- **The user's decisions during 7b (2026-11-15):** docked vessels are one vessel and everything works; an engine off switch in a right-click part menu (in place of a throttle rule); gimbal not built (it would change every record; the user is asked where it goes); the builder requests for Milestone 5 (below).
- **The session's choice, for the user to confirm:** a docked vessel is stored as the host plus its partners' own records, placed rigidly at the ports (save format 9/10), instead of the plan's blueprint format 3 with reversed attachments. Saved designs did not change.
- **Developer scenarios added in 7b:** "Docked nose to nose", "Docking approach" (ports 2 m apart, closing at 0.25 m/s).

**What the advisor changed in 7b:** B1: dock checks on load (separator, ports, twice-used ports, prefixed propellant). B2a: RCS blocks not turned on a turned partner; side ports face away from their parent; docked ports are not open; placement checked on load; a guard test against reading a flying vessel's blueprint alone; three green commits. B2b: flat docks in placement order; units and edges for joining, flattening and splitting; the control part renamed or dropped; pushes as impulses; dropped pieces carry no nodes or science records. B3: every part a box (not the contact rectangles); a probe over the whole suite before writing; contact at the middle of the overlap; push-apart only after an impulse; capture's speed window settled with collision. B4: the capture floor just above rounding; the whole relative speed bounded; debris never docks; each dock's `lead`, so undocking gives a group its identity. B5: the flown vessel keeps its held direction through a split; a fired parachute stage never comes back stowed; the undocking push sized at the faces; undocking refused while thrusting. B6: "you stay with the capsule you control from" as a splitter rule; a partner's nodes dropped at capture; the control part checked on load and stored as null for the vessel's own capsule. The review of 7b as a whole: see the end of this section.

**Checked in the browser by the session:** the docked pair drawn nose to nose, the turned engine's flame pointing the other way, the pair holding still with both engines burning (B2a, B2b); two craft meeting and stopping (B3); a dock from the approach scenario (B4); an undock, "Undocked from Visitor" (B5); the dial turning over when controlled from the partner's capsule (B6); the right-click menu on an engine, Switch off, the pair accelerating (B6b); pumping from the visitor's tank into the host's (B7). **Not checked:** anything by hand or by feel; capture and collisions at physics warp above 1× by eye; the menus at large interface sizes; the hints shown in the game other than the pumping one.

### Found while building 7b

- **A dock is lost when the faster craft's orbit rises:** coming in at 1 m/s over 16 m, it arrives half a meter to the side, too far to dock until lined up with ←/→ (orbital mechanics, as it should be; hand check 32 shows it).
- **At 60 Hz a 1.25 m hull passes through another without touching above about 75 m/s relative,** and landed vessels take no part in collisions (a flying one passes through one standing on the ground).
- **The merged attitude is the flown vessel's:** a light tug docking 10° off swings a heavy partner's far end by meters in one step (sharing the snap by inertia would avoid it; not done).
- **One parachute and one legs state for a docked vessel:** which half's parachute was torn or opened while docked is not known after undocking (a fired stage never comes back stowed); legs likewise, but G fixes them.
- **Maneuver mode points the controlling capsule's nose along the burn:** controlling from a turned partner's capsule points the host's engines backward, and the node's remaining Δv grows while burning. Control from a capsule facing the engines that will burn.
- **The mission clock and flight report restart** when undocking hands the player the partner's half (a new flown id).
- **Δv left reads "— docked"** while docked: the engineer's computation reads one design at a time.
- **Space fires the host's stages before any partner's** (the user did not answer the question; kept as built, to revisit with the builder).
- **Ending a flight with a docked vessel removes its partners with it,** without a separate message.
- **The tutorial's and the booster messages' wording read the vessel's own parts only:** for a docked vessel, "boosters separated" and the tutorial's count of decouplers left ignore the partner's parts (wording only).
- **A version 9 save whose partner held partners of its own** migrates each with itself as its dock's lead (format 9 existed only during Milestone 7b; the sim never made such saves).

### The advisor's review of 7b as a whole (2026-11-16), and what it changed

- **A version 9 fixture with a docked pair** (`save-v9-docked.json` and its `-after`), so the 9 → 10 migration is tested on a dock and the flight goes on as recorded.
- **Switching an engine on with the throttle open now ends rails warp first** (it left the vessel burning on rails before), and ends a "warp to" as opening the throttle does; tested.
- **Recovering a docked vessel in a career pays for every owner's parts and propellant at its own funded share, and counts every owner's science records and return milestones** (it paid for the host only); tested.
- Confirmed by the review: no older record or fixture changed; an undocked vessel assembles and separates exactly as before; capture, collision and the splitter keep momentum. The rest (ending a flight, wording, nested format 9 leads) recorded above as known limits.


## The user's requests for Milestone 5, the builder (2026-11-15, during 7b)

To be included in the Milestone 5 proposal and its prompt, besides what was planned (pick up and place, placing docking ports and RCS blocks, showing a port's facing, aligning side ports, warning when a part under an engine stops it):

1. Parts stay where they are when let go.
2. Parts do not drop down by themselves to connect to other parts.
3. Parts already placed can be dragged.
4. A setting turns snapping on for scaling a fuel tank.
5. The parts palette is a grid with thumbnails.
6. Overall, the builder has the same main interactions and interface as KSP's.
7. The nose cone is scalable like a fuel tank.
8. Every part can be placed freely: tanks and engines anywhere, not only snapped to each other or to decouplers.

Also asked for (2026-11-15, during 7b), outside the builder: **engines that gimbal, "but not too much"**. Not built in Milestone 7, because it changes how every existing rocket flies and so every golden record; it needs the user's agreement to record new ones, and a home in the roadmap (the user is asked). The right-click part menu in flight and the engine off switch asked for at the same time are built in Milestone 7b (step B6b).

## Milestone 7a: rendezvous and the parts (built 2026-11-15)

**Where it stands.** Steps **A0 to A10 are built, ticked and committed**; `docs/milestone-7.md` has a "Built" note under each. The same session goes on to 7b. `npm test` and `npm run build` pass; no golden record or old-format fixture has changed. Nothing is pushed.

- **Built:** warp levels (physics 1–16×, rails from 100×) and save format 8 (A1); targets and their readouts (A2); chained maneuver nodes (A3); the closest approach to a target vessel on the map and in the node panel (A4); SAS radial out, radial in, target and anti-target (A5); RCS blocks for translation and hand turning (A6); pumping propellant (A7); the list of upcoming events with warp to each, including another vessel's event from the tracking station (A8); the Docking Port and Side Docking Port parts (A9); hints for targets, RCS and pumping, documents (A10).
- **Save format 8 is unchanged since A1.** 7b defines format 9 (B1).
- **Developer scenarios added:** "Two vessels in orbit" (A2) and "RCS near a vessel" (A6: a small craft with two tanks and RCS blocks 200 m behind another vessel).

**Decisions taken in 7a (also in `CLAUDE.md`):** RCS fires for translation and for steering by hand, never for SAS; the feed plan includes RCS blocks only while RCS is in use; `thrusting` (engines or RCS) gates rails warp, fast physics warp and leaving, while `burning` stays engines only; pumping is at once; the upcoming events are searched afresh, never through rails warp's cache; the tracking station's "warp to" another vessel's event is a warp target of kind `event`, bounded by the sim.

**What the advisor changed in 7a:** A1/A2 (format 8): the target names its vessel; nodes carry `spheresAhead` as well as `bodyId`; the 10× rails migration and the level change in separate commits; the tracking station's dead warp levels fixed; explicit branches for the new SAS modes and the `event` kind. A3: map and sim agree on stale nodes; warp stops at a change of sphere when the node planned there is already due; `changeBody` drops the chain behind a node planned for another body. A6: the feed plan must not change while RCS is idle (`withThrusters`); `burning` and `thrusting` kept apart (otherwise a tap of an arrow key near a node would start the node's burn); RCS only in physics; dry blocks give no torque; a translation command ends rails warp as the throttle does, and (found at A8) only on a vessel whose RCS blocks have propellant. A8: the list must not seed rails warp's event cache; the sim bounds the `event` stop (refused when flying, too soon, or after the vessel would be lost); the list's closest approach uses the path as flown.

**Checked in the browser by the session:** `.` from 1× reaches "100× rails" (A1); Y targets the vessel 2 km ahead (A2); a Lumen transfer plus a capture node (A3); the closest-approach markers move as a node is edited, 609 m → 425 m (A4); target mode points at the vessel ahead and holds it; nine SAS icons fit in two columns (A5); ← for 2 s adds 1.06 m/s to the vessel's left and nothing along, the nose stays still, the blocks are drawn (A6); pumping all that fits and back with real clicks (A7); the upcoming events on the map and in the tracking station, and "Warp to" stopping 10 s before another vessel's arrival at Lumen (A8); ports dragged onto the top of a capsule, under an engine and on the side of a tank (A9). **Not checked:** anything by hand or by feel; the arrow keys held down for real (the pane's key presses are too short to hold; the held keys were driven through the developer hooks); a save and load of a target in the browser (tested in code only); the hints shown in the game (tested in code only).

**Hand checks for 7a** are 26–30 under "Waiting for hand checks" below. Hand checks 11 and 12 cannot be done (user).

### The advisor's review of 7a as a whole (2026-11-15), and what it changed

- **Touchdown in the new SAS modes:** already turned into Hold (every mode but Off does); a test now lands in each. A vessel left in a target mode is given a fresh hold angle (a landed vessel never passes through `toPhysics`).
- **The upcoming list went stale at a search horizon:** a vessel whose encounter lies beyond the finder's window would show nothing and then change sphere. The list now searches again once the horizon passes, as rails warp does (tested by counting searches).
- **Two tests the plan names were missing:** RCS at 16× drops warp to 4×; a career with every node researched still lacks the target modes (to be flipped in B7).
- **Small fixes:** the arrow keys on a landed vessel no longer end rails warp; a closest approach that has passed is searched again (during rails warp the map's prediction is not redone); the hint checks stop looking once the three hints are seen; hand check 24's text names 100× rails.
- **Known limit, not changed:** RCS thrust never counts toward a maneuver node's remaining Δv, so a correction flown on RCS alone leaves the node uncompleted (delete it by hand).

### Found while building 7a

- **With nothing flown, a vessel on rails changes sphere only during rails warp.** At a physics warp level (1× to 16×) in the tracking station it carries on along its old orbit past a sphere's edge until rails warp next runs, which then applies the change at once. This was so before Milestone 7; not changed (orbit code beyond the plan). It matters after a "warp to" another vessel's arrival: at 1× nothing seems to happen at the moment of arrival.
- **Refusing rails warp while thrusting gives 4×** (Milestone 4's rule), for RCS as for an engine.
- **The "drops to 4×" message still says "engines run only up to 4×"** when it is RCS that fires. Not changed.
- **A part below an engine stops that engine firing** (Milestone 3's rule), so a docking port under a stage's engine silently disables it in the builder. Milestone 5 should warn.
- **Pumping conserves mass to the last bit of rounding, not bit for bit:** the source loses exactly what the destination gains, but two sums of doubles can differ in the last bit.

### What the code contradicted, or what changed from the plan (7a)

- **`docs/milestone-7.md` says it was approved on 2026-11-14;** `CLAUDE.md` and this file say 2026-11-15. The answers are the same; the later date is the one in the decisions log.
- **The plan's rule text is numbered as the draft was** (its sections "Save format 8 (A1)", "Targets (A1, A2)" and so on); the steps were renumbered A0–A10. The step list and "What the answers change" are what was built.
- **A maneuver node is deleted at every change of sphere** (`changeBody`), which the plan's chained nodes ("nodes past a change of sphere apply in the new sphere") did not allow for. See A3 in `docs/milestone-7.md`.
- **Control torque is clamped to 0.1–1.0 rad/s²,** so "RCS adds to the control torque" needs a rule for how it combines with the clamp. See A6.
- **Switching vessels stops every vessel's turn** (all go on rails for a moment). A target left with SAS off is still after any switch.
- **A1 defines save format 8 whole** (the plan allowed either A1 or A2 to). The target names the vessel it belongs to, and each maneuver node carries `bodyId` and `spheresAhead`: both were the advisor's additions to the plan's format.
- **A target cannot be chosen from the tracking station's list** (the plan said it could): a target belongs to the flown vessel, and nothing is flown there. It is chosen on the map in flight, or with Y.
- **The tracking station's dead physics-warp presses (found in Milestone 4b) are fixed in A1:** with nothing flown, 2× to 16× now really run that fast.

## Milestone 4b: map, nodes and time warp (built 2026-11-14)

- **Built** (`docs/milestone-4.md`, steps B0–B8): records of rails warp and a version 6 save mid-warp; a time-warp indicator in the clock panel (arrows, delivered speed, refusals, Ap / Pe / SOI buttons); a node panel and mouse-wheel editing; warp to the node, a clicked point, the next apoapsis (J), periapsis (K) or change of sphere (L); save format 7; physics warp at 8× and 16× with engines off above 4× and drops to 4× near the ground and under a parachute; the Lumen transfer helper; hints, controls and tutorial text.
- **Measured (B4, on an Apple M5, model Mac17,3):** the worst warp tick at 16× is 0.5 ms with every check, under 3% of a frame. Whether it is the user's MacBook Air is not known.
- **Checked by the session:** 797 tests, the build, and the browser pane (the indicator and a refused level, the node panel setting up a Lumen encounter, warp to a change of sphere and to a clicked point, a refusal message, a descent at 16× slowing to 4×, the Lumen helper's one click). Not checked: real-time speed at 16× (the pane was hidden, so it ran slowly), the frame rate on the MacBook Air, and how control feels at 8× and 16×. Hand checks 22–25 below.

## Milestone 4a: the flight screen (built 2026-11-14)

- **Built** (`docs/milestone-4.md`, steps A0–A8): American spelling in everything the player reads; a clickable SAS menu beside the attitude dial; an atmosphere bar; Δv left (stage and total), time to impact and the latest braking start on the HUD; a flight report (graphs and a record) after a landing, a loss, a recovery and from the pause menu; a 1.5 s pause before the landed summary.
- **Order changed by the user (2026-11-14):** Milestone 7 (Rendezvous and docking) comes straight after Milestone 4, before Milestone 5.
- **Checked by the session:** tests (720 at the end of 4a), the build, and the browser pane (SAS clicks, a locked mode in a career, the bar climbing and gone at Lumen, the braking line followed to a stop 14 m above Lumen, the report after a crash, a landing and a recovery, no overflow at 75% or 200%). Not checked: how any of it feels, the touchdown pause's timing by eye (the pane was hidden, so its clock ran slowly), and the MacBook's screen. Hand checks 17–21 below.

### What the code contradicted, or what changed from the plan (4a)

- **The new readouts are not fields of `FlightReadouts`.** The plan said they would be; but the career update calls `flightReadouts` every tick, and Δv left (the engineer's computation) must not run there. They are `planningReadouts`, which the HUD calls for the flown vessel only.
- **A perfectly straight-down path** (no sideways motion at all in the non-rotating frame) makes `timeToRadius` in the orbit code return 0: the conic's formulas degenerate. The impact readout uses a radial Kepler solution for such paths. Rails warp's impact stop uses `timeToRadius` and would stop warp at once in that case, which is harmless; it was not changed (orbit code). It can only happen over a body that does not rotate, and on Lumen even a vertical fall has the surface's 9 m/s of sideways motion.
- **The Next stage line** ("Drop stage, light engine") spilled out of its panel before this milestone; it now wraps.
- **The developer menu** (dev build only) covers the left HUD column at 200% interface size. Players never see it.

### Found while building 4b

- **A save reloaded across a change of sphere of influence is not bit for bit the same** as a flight that carried on unbroken: they end a few last digits apart. Rails warp remembers each vessel's next event from the moment it last searched; a loaded world searches again from the load time, and the two times differ in the last bits. It is so today without any "warp to" (the B0 save record passes because its "after" record was itself recorded from the loaded save). Same-sphere stops reload exactly (tested). Not fixed in B3: the fix would change the B0 warp records, which may not be re-recorded.
- **A "warp to" started in the air or with the engine running** runs at physics speed (rails warp is refused there) and stays at physics speed after leaving the air: it does not step up to rails warp by itself. The player can press `.` to go faster.

- **The plan said "drops to 1×" in two places** (B5's "Done when" and hand check 8), against the user's answer and its own rule 4 ("to 4×"). Built as the user decided: 4×.
- **The tuning file required every rails level to be faster than the top physics level.** The approved levels (16× physics, rails from 10×) broke that rule, so it was dropped; the warp-up key from 16× now goes to 10× rails, which is slower. The user is asked whether to keep it or, for example, remove the 10× rails level.
- **In the tracking station, physics warp does nothing faster than 1×** (nothing is flown, and physics warp runs one step per tick with no flown vessel). Before this milestone three presses of `.` were dead there; now five are. Not changed.
- **On a fast parachute descent, warp slows to 4× for the ground before the parachute opens:** falling at around 200 m/s, the ground is under 10 s away at about 1.9 km, above the 1 km where the parachute opens. The parachute rule matters for slower descents.

### The advisor's review of 4a, and what it changed

- **The flight report followed the wrong vessel** after a switch (`[` / `]`) or after flying another vessel from the tracking station: the log was only renewed on a load. It now starts afresh whenever another vessel is taken over (`logForWorld`), and keeps the last flight's log while nothing is flown (after a loss, or on leaving).
- **"Brake in" called a normal descent "too late".** It models a vertical fall, so on a descent from low Lumen orbit (about 460 m/s sideways at 10 km) it gave a false amber warning. It now gives a time only when the fall is within about 27° of vertical (sideways speed at most half the downward speed); otherwise it reads "Slow sideways speed first". The scripted Lumen landing comes in nearly vertically (about 30 m/s sideways) and was never affected.
- **The spelling check now covers the sim's strings too** (refusals, design issues, scenario descriptions): it found "fuelled" in the On the pad scenario and "colour" in a data-file error message, both fixed.
- **To know (not changed):** any key press during the 1.5 s pause cancels the landed summary for good, as the plan says. A player who presses X at touchdown after a powered landing never sees it; hand check 20 asks about this. In Sandbox the record's "Firsts" leave out the two Return milestones, which a career judges on recovery from what the capsule carried home. Only the pause's state machine is tested; its key and lift-off cancels in `game.ts` were not exercised in the browser.
- **The browser pane runs the game only while it is drawn.** With the pane hidden, the touchdown pause barely counted down until a screenshot was taken; this is the pane, not the game.

## Where things stand (after Milestone 3b, 2026-11-14)

- **Milestone 3b is built** (`docs/milestone-3b.md`, steps 0–6), which finishes Milestone 3: the new parts can be researched in a career, scripted tests fly boosted, crossfed and legged rockets, legs swing out and in when drawn, every burning engine has a plume, and the HUD has a legs line with a warning.
- **The two balance findings are decided** (below): the vacuum engine now also needs the Stability system, and boosters carrying less than a stack is accepted.
- **Next: build Milestone 4** (`docs/milestone-4.md`, approved 2026-11-14 with the user's answers): 4a, the flight screen, then 4b, map, nodes and time warp. `docs/next-session-prompt.md` is the prompt for that session.
- **Still waiting for the user:** the open decisions in `CLAUDE.md` under "Proposed, not decided" (reasons in `docs/roadmap.md` part 9). None blocks Milestone 4.
- **Not done:** a full code review. The list under "What the code contradicted" below is the nearest thing to one.
- **Hand checks to do before particular milestones** (`docs/roadmap.md` part 8): the frame rate (check 2) before Visual effects; the boosters and legs by hand (checks 11, 12, 14) before docking is tuned; a career by hand (checks 8, 16) before science rewards change; everything before heat. Checks 1 and 2 are done.
- **Document issues found** are listed in `docs/roadmap.md` part 9. `docs/design-status.md` §13 still says "now version 5" (the save format is 6). `DESIGN.md` differs from some decisions (no rule about sprites; its §7 and §10 describe Hardcore as its own mode); `CLAUDE.md` wins, and `DESIGN.md` is changed only with the user's approval.

### Findings from Milestone 3b, and what the user decided (2026-11-14)

- **A 9 t stack rocket already reaches a Lumen flyby** (step 1, `docs/milestone-3b.md`). Found by the check 3b added, not caused by 3b: boosters do no better. Cradle offers 105 science before any Lumen flight. A player who skips the Stability system can collect all of it: the first orbit can be flown by hand on SAS Hold, and the scripted pilot did so. That pays for staging, wider tanks and the vacuum engine (95). A two-stage stack (Engine A, then Vacuum Engine) then flies from the 9 t launchpad into Lumen's sphere, skipping the 30 t launchpad for the flyby. The vacuum engine is what makes it possible: the best Engine-A-only 9 t stack runs dry in the transfer burn. **Options:** (a) accept it as a shortcut for players who skip Stability; (b) price the vacuum engine above 70 science (it is 60; staging and wider tanks leave at most 70 of Cradle's 105); (c) make the vacuum engine also need the Stability system (15 + 20 + 15 + 60 = 110, more than 105); (d) lower the 9 t launchpad's limit. Making it need the First orbit milestone would **not** close it: the shortcut already has its orbit. **Decided (user): option (c).** The vacuum engine node now also requires the Stability system, so with what it needs it costs 110 science. `progression.test.ts` checks that this is more than Cradle gives, and that a 9 t stack without the vacuum engine runs dry on the way.

- **Boosters carry less to orbit than a stack of the same launch mass** (step 2). At 27.9 t, by Δv left in orbit: stack 4,609 m/s, boosters without crossfeed 3,955, with crossfeed 4,563. The rocket equation gives the same order before any flying (vacuum Δv: stack 8,078, crossfeed 7,939, boosters 7,456 m/s), so this is a property of the parts, not of the scripted piloting. It was checked for three booster sizes, not for every design. Each booster's Engine A (700 kg) is weight a stack does not carry, and on the 30 t launchpad one Engine A still lifts a stack. Boosters' use today is thrust above about 36 t (the 100 t launchpad). **Decided (user): accepted.** Boosters are for rockets heavier than one Engine A can lift; solid motors (Milestone 10) may change this. `mission.test.ts` pins it as accepted.

### What the code contradicted (found while building Milestone 3b)

The planning documents were written without reading the code. Where the code says otherwise, it is written here (a code review was never done; this is the nearest thing to one):

- **Career costs for the new parts were already built.** `data/parts.json` has `costFunds` for the radial decoupler (₣400), landing leg (₣700) and nose cone (₣200). Only their tech nodes were missing, which is why they were locked in a career.
- **The legs indicator was half built.** The readouts already compute the legs' state, and `legs.warnBelowM` (2,000 m) is already in `data/tuning.json`; only the HUD did not show either. The legs events already had their messages and sounds.
- **The engine sound already followed total thrust** of every burning engine.
- **Side columns were already drawn in flight**, on the correct side; only the legs (a plain rectangle) and the plumes (one, the core engine's) were simple. A vessel whose core engine was not burning showed no plume at all, even with boosters burning.
- **The HUD's stage propellant** read the tanks the core engine reaches, not the stage's pools.
- **"A Lumen rocket needs the 30 t launchpad"** (`docs/milestone-2.md`, `progression.test.ts`) holds only for the one rocket the test refuses: a 9 t stack reaches a Lumen flyby (finding above).
- **`docs/milestone-3.md` expected boosters to carry more than a stack;** at the same launch mass they carry less (finding above).
- **There is no Δv readout in flight** (the roadmap's Milestone 4 entry asked; the code answers: none).
- **Hints were shown in flight only.** The off-centre thrust hint is the first shown in the builder.
- **The builder's Undo button** worked with quick real clicks (hand check 13's report was not reproduced).
- **The maneuver node's warp stop is not in the shared event finder.** `CLAUDE.md` lists the node among `findNextEvent`'s events; the code computes the node's stop in `railsTick` (`world/warp.ts`), beside the finder's events. Warp still never passes it. Milestone 4's step B3 keeps it there and corrects the wording.
- **Saves store the warp level as an index** into the list of levels (`warpIndex`). Adding physics levels (Milestone 4, B5) would shift every rails index, so the Milestone 4 plan saves kind and factor instead (format 7, in B3).
- **`docs/milestone-3b.md` step 4's test list** says the legs warning is "on above the height, off below it"; the rule ("descending toward a surface below 2,000 m") was built, and the tests follow the rule.
- **The stack-only golden snapshots** recorded only the core column's parts, and neither the stage counter nor the legs. The new records use a fuller snapshot; the old ones are unchanged.

## State

- **Milestone 1 (first flight to Lumen, full game shell):** built. Step 18 stays unticked until the user has flown the mission by hand and checked the frame rate on the reference machine.
- **Milestone 2 (career and tech tree):** built, balanced by a scripted career, and waiting for the user to play a career by hand.
- **Milestone 3 (rocket design depth): built**, steps 0–7 in Milestone 3 and steps 8–10 as Milestone 3b.
  - **Built in Milestone 3:** golden regression tests; blueprint format 2 and save format 6; radial decoupler, landing legs (G to deploy or stow), nose cone; parts placed in two dimensions; several engines, feed pools, inward-only crossfeed and drain order; stored staging with side-stack separation; ground contact with legs; engineer's figures for boosted rockets; the builder (side parts, mirror symmetry with R, side columns, staging list, crossfeed switch, drain order, TWR body selector, CoM/CoT markers).
  - **Built in Milestone 3b:** golden records of boosted, lopsided and legged flights; the Side boosters and Landing legs research (50 and 40 science); a builder hint for off-centre thrust; the scripted pilot staging by the engineer's rule; boosted, asparagus and legs flights in `mission.test.ts`; legs drawn swinging out and in, a plume for every burning engine; the HUD's legs line and warning, stage propellant over every lit engine, booster messages; the builder's thrust marker for a chosen stage.
- **Roadmap:** the order in `docs/roadmap.md` part 1 is approved (Milestones 3b to 18, with part sprites after Visual effects). The earlier order (Milestones 3–6) is kept in its part 10 as history. See "Planning state" above.
- `npm test` (684 tests) and `npm run build` pass. Save format version 6 (unchanged by 3b). Golden regression: `src/sim/world/golden.test.ts`; `npm run golden:update` only when a change to flight is meant.

## What Milestone 2 added

- **Modes:** New game offers a Career or a Sandbox game. `world.career` is null in Sandbox.
- **Funds:** parts cost money (`costFunds`; tanks by volume and propellant). Launching pays the full cost. Recovering a capsule on Cradle refunds 80% of the share the career paid itself, plus a sponsorship by the best place it reached (the one repeatable income).
- **Funds floor:** a launch costing up to the floor (₣9k, rising to ₣45k with milestones) is always possible; the programme pays only the shortfall, which can never be spent on upgrades.
- **Science:** situations (body × landed, low/high air, low/high space) recorded by the flown capsule; 40% paid at once, the rest when it is recovered. Each situation pays once.
- **Milestones:** eight world firsts (Reach 10 km to Return from Lumen) paying funds and science.
- **Research:** nine nodes in `data/tech.json`, some gated by milestones. Unlocks parts, tank diameter, the lowest thrust limit, SAS modes and maneuver nodes. The sim refuses locked SAS modes and nodes.
- **Launchpad:** mass limits 2.7, 4.5, 9, 30 and 100 t, upgraded in Mission control. This is the main gate on progress.
- **New parts:** Vacuum Engine (120 kN, Isp 350/150) and Lander Engine (45 kN, Isp 315/270).
- **UI:** Research and Mission control at the space centre, funds and science there, locks and cost/mass lines in the builder, refusal messages, career messages in flight, a career intro (the tutorial is offered in Sandbox only).
- **Balance tests:** `src/sim/career/progression.test.ts` flies a career with the scripted pilot (`src/sim/testing/flights.ts`): sounder (37 km), space hop (344 km), 9 t orbiter, Lumen flyby, Lumen landing, and a 29 t Lumen return that lands, lifts off, comes home and is recovered. It also checks no launchpad's best rocket reaches the next step early.

## Waiting for hand checks

None of these can be done by a session: they need a person's hands, ears or the reference machine. **Status (user, 2026-11-14):** checks 1 and 2 done; check 3 deferred; the rest not done, and the user assumes they are fine. They stay listed so they can be done when something feels wrong. Ask a session to start the game, or run this in a terminal in the project folder:

```bash
npm run dev
```

then open http://localhost:5173. The developer menu (top right since Milestone 4b, dev build only) toggles with the ` key.

1. **Done by the user (2026-11-14).** ~~Fly the whole mission by hand (Milestone 1, step 18).~~ Nothing new to report beyond what is listed below. New game → Start a sandbox game → No thanks → Builder → Launch. Z (full throttle), Space (lift off). At about 1 km hold D for 1–2 seconds to lean east, then T until SAS shows Prograde. Space each time a stage runs dry. X when Apoapsis reads about 85 km. Press . (full stop) to speed time up to the apoapsis, then Z until Periapsis is above 70 km, then X. M opens the map: click your orbit and choose "Place node here" (since Milestone 4b a click opens a small menu), drag the green prograde handle (or use the node panel's + buttons) until "Encounter" appears, T to Maneuver, . to warp (it stops before the burn), Z when "Start burn in" reaches zero, X when the node is done. Warp to Lumen, burn retrograde at the low point to slow down, then land: T to Retrograde, V for surface speed, Shift and Ctrl for throttle. Touch down below 8 m/s, upright.
2. **Done by the user (2026-11-14): fine.** ~~Frame rate on the MacBook Air.~~ With `npm run dev`: developer menu → Many flights, then Z and Space. The developer menu shows frames per second; it should stay near 60.
3. **Deferred by the user (audio is not a focus for now).** Listen to the audio (Milestone 1, step 16). New game → Start a sandbox game → No thanks. Listen for menu music; Builder (lighter music); Launch, Z, Space (ignition whoosh, rising rumble); Esc (rumble and music fade, menu clicks still sound), Esc again; press . before 33 km (a low "denied" tone); higher up the rumble should go duller; X then Space (stage bang); Esc → Settings, move each volume slider to zero and back (each silences only its own sounds). In a falling flight, listen for wind, the parachute whoosh and the touchdown thud; a crash gives an explosion.
4. **The tutorial, played by a person (step 17).** New game → Start a sandbox game → Start the tutorial, and follow the cards to a parachute landing.
5. **A rebound key after a reload (step 15).** Esc → Settings → click the key next to Full throttle → press a new key → Done. Reload the page (Cmd+R), Continue, launch, and press the new key.
6. **Interface size on the MacBook (step 15).** Esc → Settings → Interface size at 75% and 200%. The size in use is capped to fit the window.
7. **Export and import with real files (step 14).** Main menu → Import and export → export a game, then import the file.
8. **Play a career (Milestone 2).** New game → Start a career. In the builder: New, then drag parts from the list onto the rocket (a part let go away from the rocket stays loose, grayed out); drag a tank's square handles to resize it (the first tanks must be at most 1 m wide). Fly, recover capsules (Recover vessel after landing), spend science in Research, upgrade the launchpad in Mission control. Note how many flights orbit and Lumen take, and whether money runs short.

9. **Build a booster rocket with the mouse (Milestone 3).** Sandbox game → Builder. Drag Radial Decoupler from the parts list onto the side of a tank (with Mirror on, a twin appears on the other side). Drag a Propellant Tank onto a decoupler's outer face, then an Engine A below it, and a Nose Cone above. Press R and add one Landing Leg on one side only. Is it easy to aim at the side of a part? Do the markers (yellow circles: centre of mass full and empty; triangle: centre of thrust) make sense?
10. **Edit the staging (Milestone 3).** In the builder's Staging list, drag a part onto another stage, or onto "New stage"; Automatic puts it back. Is it clear what each stage does? The HUD's Next stage line says what Space will do.
11. **Fly boosters and a lopsided rocket (Milestone 3).** Launch the booster rocket: do the boosters drop cleanly (one press drops both) and does it fly straight? Developer menu → Side parts loads a lopsided rocket: Z, Space; it should swing right.
12. **Land on legs (Milestone 3).** Put legs at the foot of a lander's tank, retract them after launch (G) and deploy them on the way down (G). Do legs make a Lumen landing feel more forgiving?
13. **The builder's Undo and Redo (Milestone 3, rewritten in Milestone 5 A2).** Drag a part onto the rocket, drag another off it and let it go in empty space (it stays, grayed out), then click Undo twice and Redo twice (and Cmd+Z / Shift+Cmd+Z). Each drop is one step. Do they work, and does the loose section come and go with them?

14. **How the new parts look in flight (Milestone 3b).** Sandbox game → Builder → build check 9's booster rocket (or any with boosters) → Launch → Z, Space. Three flames should show. When "Boosters out of propellant" appears, press Space: one "Boosters separated" message and one bang, and both boosters fall away. Then developer menu (the ` key) → Legs over Lumen: press G and watch the legs swing out, G again to stow them. Do the legs read as out or in at a glance? Do the plumes and the separation look right?
15. **The legs warning (Milestone 3b).** Developer menu → Legs over Lumen, and press nothing. Below 2 km the Legs line on the HUD (right panel) turns amber: "Stowed! Press G". Is it noticed in time? Press G (it clears at once), then land: Space lights the engine, T until SAS shows Retrograde, V until the speed reads Surface, Shift and Ctrl for throttle. Touch down on the legs.
16. **The new parts in a career (Milestone 3b).** New game → Start a career. After a first orbit, research Heavy tanks and then Side boosters (50 science); after a Lumen flyby, research Lander engine and then Landing legs (40). Quicker: developer menu → Career: after a flyby → Esc → Space centre → Research. Do the prices feel fair beside the other nodes, and is a boosted rocket worth building? (See the finding above: on the 30 t launchpad a stack carries more.)

17. **The SAS menu and the atmosphere bar (Milestone 4a).** New game → Start a sandbox game → No thanks → Builder → Launch. Z, Space; after the push east (hold D for 1–2 s at about 1 km), click the Prograde icon (the circle with three stubs) in the column of icons left of the round dial, instead of pressing T. Watch the bar under the dial: the arrow should climb from the blue end to the black end by 70 km. Are the icons and the bar readable at a glance? Then: Esc → Main menu → New game → Start a career, launch the first rocket, hover over the Prograde icon: is it clear why it is locked?
18. **The Δv and braking readouts (Milestone 4a).** Developer menu (the ` key) → Legs over Lumen. Press Space to light the engine, G for the legs, click the Retrograde icon (circle with a cross), and press V until the speed under the dial reads Surface. Watch "Brake in" at the foot of the left column; when it says Now, press Z (full throttle), and cut with X as the vertical speed reaches zero, then land gently with Shift and Ctrl. Did the line help, and was its moment right? Also watch Stage Δv and Total Δv in the right column fall while burning.
19. **The flight report (Milestone 4a).** Launch the starter rocket and crash it on purpose (Z, Space, then X after a few seconds and let it fall). Read the report in the "Flight ended" panel: hover over the dotted lines in the graphs to see what happened when. Then Revert to launch, fly a hop with the parachute (Z, Space, X after ~20 s, Space until the parachute is armed) and land: read that report too. Esc → Flight report shows it at any time. Do the graphs and the list tell the story of the flight?
20. **The touchdown pause (Milestone 4a).** In check 19's parachute landing, watch the moment of touchdown: the "Landed on Cradle" panel should appear about 1.5 s later, after the rocket has settled. Does it feel right, neither abrupt nor slow? Then land under power (Legs over Lumen, as in check 18) and press X (cut throttle) right as you touch down: the landed panel is skipped, because any key press in the pause cancels it. Is that acceptable, or should only some keys cancel it?
21. **Interface size (Milestones 4a and 4b).** Esc → Settings → Interface size at 75%, then at 200% (on the MacBook the 200% is capped to what fits). In flight, does anything on the HUD overlap or get cut off, including the Impact and Brake lines (Legs over Lumen shows them)? Then press M with a node placed: at large sizes the map's left column (Lumen transfer and the node panel) scrolls rather than run into the HUD; is that acceptable, or should the HUD shrink while the map is open?

22. **Node editing with the mouse (Milestone 4b).** Sandbox game → Builder → Launch, fly to orbit as in check 1 (or developer menu → Low orbit). Press M, click your orbit and choose "Place node here". In the panel at the left: click + beside Prograde (10 m/s a click; hold Shift for 100, Alt for 1) until "After" reads "Meets Lumen", using −1m / +1m to move the node if needed. Then Delete node and do it again with only the mouse wheel over the green prograde handle on the map. Is the panel clear? Is the wheel easy to aim?
23. **Warp to a point (Milestone 4b).** From low orbit after a small prograde burn (an ellipse): press J (or click Ap under the clock): warp should stop at the apoapsis, with "Timewarp stopped: at apoapsis". Then K (periapsis). On the map, click a point on your orbit and choose "Warp to here". With a node, open its panel and click "Warp to node": it stops shortly before the burn should start. From developer menu → On the way to the moon, press L: it stops just inside Lumen's sphere. Does each stop where you expected, and does an earlier event (entering the air, an impact) stop it with a clear message?
24. **The new warp levels (Milestone 4b).** Developer menu → Falling from 3 km; press Space until the HUD's Parachute line reads Armed, then press `.` (full stop) five times to reach 16×. Warp should slow to 4× by itself near the ground ("Timewarp slowed to 4×: the ground is close") or when the parachute opens. On a coast to apoapsis after an ascent, use 16× again. Does control feel right at 8× and 16×? Does the indicator ever claim more than it delivers? Since Milestone 7, `.` from 16× goes to 100× rails (the 10× rails level is gone). On the MacBook Air: with a big booster rocket and with developer menu → Many flights, does the frame rate stay near 60 at 16×? The developer menu's second line shows where each frame's time goes (sim, drawing, HUD).
25. **The Lumen helper (Milestone 4b).** From low orbit (developer menu → Low orbit), press M: the "Lumen transfer" panel at the left gives the next window. Click "Place node for Lumen", then "Warp to node" in the node panel, turn to the node (click the diamond in the SAS menu), and burn with Z until the node's Δv is used up (X). Does the path meet Lumen?

Old test data: the browser pane holds a game called "My space programme" made under old career numbers. Start a fresh career rather than continuing it.

### Milestone 7a (added 2026-11-15)

26. **A rendezvous by hand (7a).** New game → Start a sandbox game → No thanks → Builder → Launch, and fly to orbit (or developer menu, the ` key → Two vessels in orbit). Press Y: the strip above the instruments names the other vessel with its distance and speed. Press M: its orbit is drawn in pink, and two hexagons mark the closest approach with its distance and time. Click your orbit → "Place node here"; in the node panel use + and − beside Prograde and the time buttons until the "Closest" line reads under 1 km. Click "Warp to node", burn (click the diamond in the SAS menu, then Z, and X when the node's Δv is used up). Are the readouts and markers enough to plan the meeting?
27. **The last meters on RCS (7a).** Developer menu → RCS near a vessel (a craft with RCS blocks 200 m behind another). Press Y to target the vessel ahead, click the hexagon icon in the SAS menu (Target), and hold ↑ to close in; hold ↓ to slow down, ← and → to move sideways. The strip's relative speed and "along the line" tell you how fast you close. Is 1 kN per block right: too fast, too slow? Then hold A or D: the craft turns a little faster than without blocks. Does that feel right?
28. **Pumping (7a).** In the same scenario, burn the engine for a few seconds (Z, then X) so the tanks have room. Press P: the pump panel lists Tank 1 and Tank 2. Click Tank 2, then Tank 1, then "All that fits"; then the other way with "100 kg". Is the panel clear? Try it while holding ↑: it should refuse ("Not while engines or RCS fire").
29. **The upcoming events (7a).** Developer menu → On the way to the moon; press M: the "Upcoming events" panel lists the arrival at Lumen. Esc → Tracking station: the same list, with "Warp to". Click it: warp should stop about 10 s before the arrival, with "Timewarp stopped: at the event". With several flights under way (fly two or three, then Esc → Tracking station), is the list readable, and does each "Warp to" stop where expected?
30. **The new SAS modes (7a).** In any orbit, click the radial out icon (three spokes from a dot) and radial in (spokes pointing into a ring): the nose turns straight away from and toward the planet. With a target (Y), the hexagon icons point at and away from it. Nine icons sit in two columns beside the dial: are they readable, and is each one's shape clear?

### Milestone 7b (added 2026-11-16)

31. **Docking (7b).** Developer menu (the ` key) → Docking approach: two craft with their ports 2 m apart, closing slowly; within a few seconds "Docked with Visitor". Then Developer menu → Docking approach again and hold ↑ (forward RCS) to come in faster than 0.5 m/s: they should bump and stop instead; let go, then tap ↑ once: they dock. Try coming in about 20° askew (A or D first): no dock. Do capture's limits feel right (0.4 m, 10°, 0.5 m/s)?
32. **A rendezvous ending in a dock (7b).** Developer menu → RCS near a vessel (200 m behind a vessel without a port): use it to practise closing in. For a real dock, launch two vessels with a Docking Port on top (Builder → drag a Docking Port onto the capsule's top), meet in orbit as in hand check 26, and close the last meters on RCS. Is lining up sideways (← and →) manageable?
33. **Undocking (7b).** On a docked pair (Developer menu → Docked nose to nose), right click either docking port → Undock. The two should drift apart at about 0.4 m/s. Back away on RCS. Does the push feel right?
34. **Everything works (7b).** Developer menu → Docked nose to nose: press Space twice (both engines lit), Z (full throttle): the pair does not move (the engines face opposite ways). Right click the visitor's engine (on the right) → Switch off: the pair accelerates. Then −10% and +10% on an engine: does the thrust limit and the status line read clearly?
35. **Refuelling (7b).** Docked nose to nose: burn a little on the host's engine only (switch the visitor's off), then press P: "Tank 2 (Visitor)" is the partner's. Pump from it into Tank 1 with "All that fits". Or right click a tank → "Pump from here". Undock and check each kept its propellant (the right panel's propellant figure). Is it clear which tank is whose?
36. **Control from the other capsule (7b).** Docked nose to nose: right click the visitor's capsule → Control from here: the attitude dial turns over (the nose now points the other way). Click Prograde in the SAS menu: the visitor's nose turns along the motion. Then undock while controlling from it: you keep flying the visitor. Do the dial and SAS make sense?
37. **Collisions (7b).** Hold ↑ in Docking approach for several seconds to hit hard (a capsule takes about 12 m/s): above a part's tolerance the vessel breaks up ("broke up in a collision"). Is the threshold believable?

## Most likely to feel wrong to a human

- **Hovering over Lumen.** The lander engine at 10% gives 40 kN, so hovering takes 10–17% throttle, and throttle moves 50% per second: a fifth of a second of Shift. A lower thrust limit or a slower throttle rate may be needed.
- **Steering.** Every vessel turns between 0.1 and 1.0 rad/s² (`turnAcceleration`). The full starter rocket's push east is now 1–2 seconds of D; it may feel twitchy or sluggish.
- **The parachute.** It only opens below 1 km, so descents look like free fall until then, and SAS switches to retrograde by itself when it opens.
- **The first career tank.** A new tank is 1.25 m wide, wider than a new career allows (1 m), so the builder flags it until it is resized.
- **Career money.** After a first orbit the funds floor pays for a Lumen rocket, so money may stop mattering; before that, a few crashes leave only the floor's small rockets.
- **Science numbers.** Rewards are small (2 to 100 science) and research costs 15 to 80; whether that feels rewarding is untested.
- **Map nodes.** Dragging handles and reading the encounter at a glance has only been scripted.
- **Sound design.** Every sound is synthesized and has never been heard by a person.
- **The warp-up key from 16×** goes to 10× rails, which is slower (the approved levels put 16× physics before 10× rails).
- **Warp slowing to 4× by itself** near the ground: on a fast fall it happens about 10 s before impact, which may feel early or late.
- **The node panel and the Lumen helper** take the left of the map; in a short window the column scrolls.

## How the game is put together

- `src/app/game.ts` is the shell: modes (`menu`, `spaceCentre`, `builder`, `flight`, `tracking`), overlays, saving, settings, audio, hints, tutorial and career screens. Start reading here.
- `src/app/flightScene.ts` owns the world while flying or tracking (steps it with `tickWorld`, builds the flight and map frames, holds the revert point). `src/app/builderScene.ts` owns the design and its undo history, and applies research limits.
- `src/sim/world/`: `state.ts`, `commands.ts`, `step.ts`, `advanceVessel.ts` (forces, parachute, steering limit, touchdown), `warp.ts` (`tickWorld`, which also runs the career update), `fleet.ts` (recovery pays out here), `soi.ts`, `rails.ts`, `readouts.ts`, `scenarios.ts`.
- `src/sim/career/`: `state.ts`, `tech.ts` (what research allows), `costs.ts`, `science.ts`, `milestones.ts`, `update.ts`, `launch.ts` (`launchRefusal`, `launchDesign`, the funds floor, research, the launchpad).
- Sim events (`src/sim/world/events.ts`) drive messages (`src/ui/eventMessages.ts`), sounds (`src/audio/eventSounds.ts`), hints and the tutorial. Both switches are exhaustive: a new event type must be handled in both.
- `src/audio/`: pure level curves, event sounds and music composer, plus the Web Audio engine. `src/app/hints.ts` and `src/app/tutorial.ts` are pure; `src/ui/guide.ts` draws their cards.

## Checking the game in the browser

- Start it with the `dev` entry in `.claude/launch.json` (the preview tool), at http://localhost:5173. If another session holds that port, the `dev-alt` entry starts a second server on the next free port.
- The dev build exposes `window.__dh`: `world`, `readouts`, `audio`, `dispatch(command)`, `loadScenario(id)` (`pad`, `low-orbit`, `falling`, `transfer`, `career-pad`, `career-late`, `side-parts`, `lumen-legs`, `crowd`) and `advance(steps, heldActions)`.
- The game only steps when the page animates; a hidden pane runs at about one frame a second. Use `advance` to move time, real key presses for keys, and a real click to start audio.
- Scope DOM button lookups to `.overlay` or the panel in question: the hidden main menu has buttons with the same names. Screen coordinates can drift when the pane is resized; DOM clicks are steadier for panel buttons.

## Conventions that are easy to miss

- Each step: code and tests, `npm test` and `npm run build` pass, a look in the browser for anything visible, tick the step, log any decision in `CLAUDE.md`, commit.
- A change to what is saved needs a new `SAVE_FORMAT_VERSION` (now 6), a migration in `src/sim/save/game.ts`, a fixture of the old version and the schema in `src/sim/save/worldSchema.ts`.
- New tuning constants go in `data/tuning.json`, `src/sim/data/tuningSchema.ts` and the milestone file's table. Career numbers go in `data/career.json` and `data/tech.json`; rerun `progression.test.ts` after changing them.
- Consult the `advisor` subagent (Fable) before physics, orbit, coordinate or save changes, before settling balance, and before declaring a milestone done.
- The user is not a command-line expert: run commands yourself and give exact clicks and keys.

## Milestone 5 hand checks (added in A2)

40. **Build from nothing by dragging (A2).** Builder → New. Drag a Propellant Tank from the list so its top edge is just under the capsule: a yellow bar shows the place and the part is drawn solid. Add an engine under it, a parachute above the capsule. Is it clear where each part will go before you let go? Drag a part to empty space and let go: it stays there, grayed out, and the panel says it is not part of the rocket. Press Esc (or right-click) mid-drag: everything returns to how it was.
41. **Loose sections (A2).** Drag the lowest stage (tank and engine) off the rocket into empty space. Drag it back under the rocket: it joins. Drop another on the parts list: it is deleted. Reload the page: the loose section is still on the table. Click Launch with a loose section on the table: only the rocket flies.
42. **Docking marks in the builder (A7).** Builder → drag a Docking Port onto the capsule's top: a green arrow points up out of it. Drag a Side Docking Port onto a tank: an arrow points outward and green ticks show its height on both sides. Put a tank under an engine: a warning names the engine. Do the marks read clearly?
43. **Rearranging with the mouse (A3).** Builder → open the booster rocket (or build one: Radial Decoupler on a tank with Mirror on, a tank on its outer face, an engine and a nose cone). Drag one booster's decoupler off: both boosters come (Mirror on), the rest stays still, and the yellow bar or dot shows where it would join. Put it back. Hold Alt and drag a tank: a copy comes and the rocket stays. Drag the capsule: the whole rocket slides. Undo and Redo each of these.
44. **Part menu (A5).** Right click an engine, a radial decoupler, a tank and the lowest part. Do the thrust limit, crossfeed, size and stage items change the part, and does the menu close after one choice?
45. **Δv budget and fuel flow (A8).** Select the starter rocket's lowest engine: blue arrows run from the tanks it draws on. In the Δv budget pick Lumen landing, then remove a tank and watch the margin turn red. Then fly the rocket to Lumen as in check 1: does the budget's order of size match what the flight used?
46. **Free placement (5b).** Builder → New. Drag a Propellant Tank beside the capsule: a yellow dot marks where it will hang; let go and it joins with a mirrored twin (R turns mirror off first for one). Add an Engine A under it, then Launch. Does it fly as the engineer's panel (Tab) says, and does a single side tank warn about thrust off center? Right click the hanging tank and choose Delete: only its column goes. Drag the Nose Cone onto the top and drag its square handles to resize it.
47. **Gimbal (Milestone 5).** Sandbox → Builder → build a rocket with a Gimbal Engine (Engines group) in place of Engine A, launch, turn SAS off with T and hold D or A while the engine burns: does it turn faster than with Engine A? Is 6° and 4,500 funds a sensible start?
48. **Grid and off-axis parts (Milestone 5).** Builder → New, put a tank under the capsule, then turn Mirror off (R) and drag an Engine A under it, off to one side: a yellow bar and dot show the place, and it hangs flush there. Hold Shift while dragging: does it move in finer steps? Settings → Snap to grid off: exact positions. Put two engines side by side under a wide tank (widen it with its handles). Does a lone off-center engine warn about thrust off center? With a part in hand, click anywhere in the side panel: it is thrown away.
