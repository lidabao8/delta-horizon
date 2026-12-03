# Handoff history (archived 2026-11-20)

Moved out of `docs/handoff.md` to keep that file short. These sections describe finished milestones (7, the user's requests for 5, 4 and 3b, and the state after 3b). The text is unchanged, so some figures in it (test counts, save format numbers, "next" steps) are out of date. The current state is in `docs/handoff.md`.

## The user's answers on Milestone 7 (2026-11-15)

- Every part collides with other vessels; too fast breaks them. Several chained maneuver nodes now. Side docking included. RCS blocks turn and move. Warp: physics to 16×, rails from 100× (no 10× rails). Everything else as recommended (pumping at once; one Docking node; refuelling by pumping; arrow keys and Y).
- **Hand checks 11 and 12 cannot be done** (user). Docking is therefore not tuned by hand; its values stay starting values until the user can play.
- 7a and 7b are balanced to cost about the same: 7a has the warp change, chained nodes and the port parts besides the rendezvous tools; 7b has collision and docking.

## Milestone 7b: collision and docking (built 2026-11-16)

**Where it stands.** Steps **B0 to B8 are built, ticked and committed** (B2 was split into B2a and B2b; B6b was added at the user's request); `docs/archive/milestone-7.md` has a "Built" note under each. `npm test` and `npm run build` pass; no golden record or old-format fixture has changed. Nothing is pushed. **Save format is at 10.** Milestone 7 is done; next is Milestone 5 once the user approves its plan (`docs/archive/milestone-5.md`, a proposal).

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

**Where it stands.** Steps **A0 to A10 are built, ticked and committed**; `docs/archive/milestone-7.md` has a "Built" note under each. The same session goes on to 7b. `npm test` and `npm run build` pass; no golden record or old-format fixture has changed. Nothing is pushed.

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

- **`docs/archive/milestone-7.md` says it was approved on 2026-11-14;** `CLAUDE.md` and this file say 2026-11-15. The answers are the same; the later date is the one in the decisions log.
- **The plan's rule text is numbered as the draft was** (its sections "Save format 8 (A1)", "Targets (A1, A2)" and so on); the steps were renumbered A0–A10. The step list and "What the answers change" are what was built.
- **A maneuver node is deleted at every change of sphere** (`changeBody`), which the plan's chained nodes ("nodes past a change of sphere apply in the new sphere") did not allow for. See A3 in `docs/archive/milestone-7.md`.
- **Control torque is clamped to 0.1–1.0 rad/s²,** so "RCS adds to the control torque" needs a rule for how it combines with the clamp. See A6.
- **Switching vessels stops every vessel's turn** (all go on rails for a moment). A target left with SAS off is still after any switch.
- **A1 defines save format 8 whole** (the plan allowed either A1 or A2 to). The target names the vessel it belongs to, and each maneuver node carries `bodyId` and `spheresAhead`: both were the advisor's additions to the plan's format.
- **A target cannot be chosen from the tracking station's list** (the plan said it could): a target belongs to the flown vessel, and nothing is flown there. It is chosen on the map in flight, or with Y.
- **The tracking station's dead physics-warp presses (found in Milestone 4b) are fixed in A1:** with nothing flown, 2× to 16× now really run that fast.

## Milestone 4b: map, nodes and time warp (built 2026-11-14)

- **Built** (`docs/archive/milestone-4.md`, steps B0–B8): records of rails warp and a version 6 save mid-warp; a time-warp indicator in the clock panel (arrows, delivered speed, refusals, Ap / Pe / SOI buttons); a node panel and mouse-wheel editing; warp to the node, a clicked point, the next apoapsis (J), periapsis (K) or change of sphere (L); save format 7; physics warp at 8× and 16× with engines off above 4× and drops to 4× near the ground and under a parachute; the Lumen transfer helper; hints, controls and tutorial text.
- **Measured (B4, on an Apple M5, model Mac17,3):** the worst warp tick at 16× is 0.5 ms with every check, under 3% of a frame. Whether it is the user's MacBook Air is not known.
- **Checked by the session:** 797 tests, the build, and the browser pane (the indicator and a refused level, the node panel setting up a Lumen encounter, warp to a change of sphere and to a clicked point, a refusal message, a descent at 16× slowing to 4×, the Lumen helper's one click). Not checked: real-time speed at 16× (the pane was hidden, so it ran slowly), the frame rate on the MacBook Air, and how control feels at 8× and 16×. Hand checks 22–25 below.

## Milestone 4a: the flight screen (built 2026-11-14)

- **Built** (`docs/archive/milestone-4.md`, steps A0–A8): American spelling in everything the player reads; a clickable SAS menu beside the attitude dial; an atmosphere bar; Δv left (stage and total), time to impact and the latest braking start on the HUD; a flight report (graphs and a record) after a landing, a loss, a recovery and from the pause menu; a 1.5 s pause before the landed summary.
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

- **Milestone 3b is built** (`docs/archive/milestone-3b.md`, steps 0–6), which finishes Milestone 3: the new parts can be researched in a career, scripted tests fly boosted, crossfed and legged rockets, legs swing out and in when drawn, every burning engine has a plume, and the HUD has a legs line with a warning.
- **The two balance findings are decided** (below): the vacuum engine now also needs the Stability system, and boosters carrying less than a stack is accepted.
- **Next: build Milestone 4** (`docs/archive/milestone-4.md`, approved 2026-11-14 with the user's answers): 4a, the flight screen, then 4b, map, nodes and time warp. `docs/next-session-prompt.md` is the prompt for that session.
- **Still waiting for the user:** the open decisions in `CLAUDE.md` under "Proposed, not decided" (reasons in `docs/roadmap.md` part 9). None blocks Milestone 4.
- **Not done:** a full code review. The list under "What the code contradicted" below is the nearest thing to one.
- **Hand checks to do before particular milestones** (`docs/roadmap.md` part 8): the frame rate (check 2) before Visual effects; the boosters and legs by hand (checks 11, 12, 14) before docking is tuned; a career by hand (checks 8, 16) before science rewards change; everything before heat. Checks 1 and 2 are done.
- **Document issues found** are listed in `docs/roadmap.md` part 9. `docs/design-status.md` §13 still says "now version 5" (the save format is 6). `DESIGN.md` differs from some decisions (no rule about sprites; its §7 and §10 describe Hardcore as its own mode); `CLAUDE.md` wins, and `DESIGN.md` is changed only with the user's approval.

### Findings from Milestone 3b, and what the user decided (2026-11-14)

- **A 9 t stack rocket already reaches a Lumen flyby** (step 1, `docs/archive/milestone-3b.md`). Found by the check 3b added, not caused by 3b: boosters do no better. Cradle offers 105 science before any Lumen flight. A player who skips the Stability system can collect all of it: the first orbit can be flown by hand on SAS Hold, and the scripted pilot did so. That pays for staging, wider tanks and the vacuum engine (95). A two-stage stack (Engine A, then Vacuum Engine) then flies from the 9 t launchpad into Lumen's sphere, skipping the 30 t launchpad for the flyby. The vacuum engine is what makes it possible: the best Engine-A-only 9 t stack runs dry in the transfer burn. **Options:** (a) accept it as a shortcut for players who skip Stability; (b) price the vacuum engine above 70 science (it is 60; staging and wider tanks leave at most 70 of Cradle's 105); (c) make the vacuum engine also need the Stability system (15 + 20 + 15 + 60 = 110, more than 105); (d) lower the 9 t launchpad's limit. Making it need the First orbit milestone would **not** close it: the shortcut already has its orbit. **Decided (user): option (c).** The vacuum engine node now also requires the Stability system, so with what it needs it costs 110 science. `progression.test.ts` checks that this is more than Cradle gives, and that a 9 t stack without the vacuum engine runs dry on the way.

- **Boosters carry less to orbit than a stack of the same launch mass** (step 2). At 27.9 t, by Δv left in orbit: stack 4,609 m/s, boosters without crossfeed 3,955, with crossfeed 4,563. The rocket equation gives the same order before any flying (vacuum Δv: stack 8,078, crossfeed 7,939, boosters 7,456 m/s), so this is a property of the parts, not of the scripted piloting. It was checked for three booster sizes, not for every design. Each booster's Engine A (700 kg) is weight a stack does not carry, and on the 30 t launchpad one Engine A still lifts a stack. Boosters' use today is thrust above about 36 t (the 100 t launchpad). **Decided (user): accepted.** Boosters are for rockets heavier than one Engine A can lift; solid motors (Milestone 10) may change this. `mission.test.ts` pins it as accepted.

### What the code contradicted (found while building Milestone 3b)

The planning documents were written without reading the code. Where the code says otherwise, it is written here (a code review was never done; this is the nearest thing to one):

- **Career costs for the new parts were already built.** `data/parts.json` has `costFunds` for the radial decoupler (₣400), landing leg (₣700) and nose cone (₣200). Only their tech nodes were missing, which is why they were locked in a career.
- **The legs indicator was half built.** The readouts already compute the legs' state, and `legs.warnBelowM` (2,000 m) is already in `data/tuning.json`; only the HUD did not show either. The legs events already had their messages and sounds.
- **The engine sound already followed total thrust** of every burning engine.
- **Side columns were already drawn in flight**, on the correct side; only the legs (a plain rectangle) and the plumes (one, the core engine's) were simple. A vessel whose core engine was not burning showed no plume at all, even with boosters burning.
- **The HUD's stage propellant** read the tanks the core engine reaches, not the stage's pools.
- **"A Lumen rocket needs the 30 t launchpad"** (`docs/archive/milestone-2.md`, `progression.test.ts`) holds only for the one rocket the test refuses: a 9 t stack reaches a Lumen flyby (finding above).
- **`docs/archive/milestone-3.md` expected boosters to carry more than a stack;** at the same launch mass they carry less (finding above).
- **There is no Δv readout in flight** (the roadmap's Milestone 4 entry asked; the code answers: none).
- **Hints were shown in flight only.** The off-centre thrust hint is the first shown in the builder.
- **The builder's Undo button** worked with quick real clicks (hand check 13's report was not reproduced).
- **The maneuver node's warp stop is not in the shared event finder.** `CLAUDE.md` lists the node among `findNextEvent`'s events; the code computes the node's stop in `railsTick` (`world/warp.ts`), beside the finder's events. Warp still never passes it. Milestone 4's step B3 keeps it there and corrects the wording.
- **Saves store the warp level as an index** into the list of levels (`warpIndex`). Adding physics levels (Milestone 4, B5) would shift every rails index, so the Milestone 4 plan saves kind and factor instead (format 7, in B3).
- **`docs/archive/milestone-3b.md` step 4's test list** says the legs warning is "on above the height, off below it"; the rule ("descending toward a surface below 2,000 m") was built, and the tests follow the rule.
- **The stack-only golden snapshots** recorded only the core column's parts, and neither the stage counter nor the legs. The new records use a fuller snapshot; the old ones are unchanged.

## State

- **Milestone 1 (first flight to Lumen, full game shell):** built. Step 18 stays unticked until the user has flown the mission by hand and checked the frame rate on the reference machine.
- **Milestone 2 (career and tech tree):** built, balanced by a scripted career, and waiting for the user to play a career by hand.
- **Milestone 3 (rocket design depth): built**, steps 0–7 in Milestone 3 and steps 8–10 as Milestone 3b.
  - **Built in Milestone 3:** golden regression tests; blueprint format 2 and save format 6; radial decoupler, landing legs (G to deploy or stow), nose cone; parts placed in two dimensions; several engines, feed pools, inward-only crossfeed and drain order; stored staging with side-stack separation; ground contact with legs; engineer's figures for boosted rockets; the builder (side parts, mirror symmetry with R, side columns, staging list, crossfeed switch, drain order, TWR body selector, CoM/CoT markers).
  - **Built in Milestone 3b:** golden records of boosted, lopsided and legged flights; the Side boosters and Landing legs research (50 and 40 science); a builder hint for off-centre thrust; the scripted pilot staging by the engineer's rule; boosted, asparagus and legs flights in `mission.test.ts`; legs drawn swinging out and in, a plume for every burning engine; the HUD's legs line and warning, stage propellant over every lit engine, booster messages; the builder's thrust marker for a chosen stage.
- **Roadmap:** the order in `docs/roadmap.md` part 1 is approved (Milestones 3b to 18, with part sprites after Visual effects). The earlier order (Milestones 3–6) is kept in its part 10 as history. See "Planning state" above.
- `npm test` (684 tests) and `npm run build` pass. Save format version 6 (unchanged by 3b). Golden regression: `src/sim/world/golden.test.ts`; `npm run golden:update` only when a change to flight is meant.
