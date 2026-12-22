# Roadmap

> **Read this only when choosing the next milestone** (2026-12-03). It is long; for the current state see `docs/handoff.md`. Search it or read one part, not the whole. **As of 2026-12-21:** Milestones 1 to 11, S and the first pass of 18 are built, 12 partly; 13 to 17 are not. Fusion, N to X and the 3D look came later and are not in this file.

> **Partly approved on 2026-11-14.** This file was written as a proposal in a planning session that read the documents only (no source code was inspected and no tests or builds were run). The user then approved the parts listed in "Decisions taken" below. Everything else in parts 1–9 is still a proposal.
>
> The order approved earlier the same day, and the `DESIGN.md` review, are kept unchanged in part 10 as history. The order in part 1 replaces that earlier order.

## Decisions taken (user, 2026-11-14, after reading the proposal)

Where parts 1–9 below still say "needs approval" or "proposed" about one of these, this list wins.

1. **The milestone order in part 1 is approved**, as written (Visual effects before docking; Reusability after the Era 4 milestones). Every milestone still needs its own detailed plan and approval before it is built.
2. **Milestone 3b is approved** (`docs/archive/milestone-3b.md`) and is built next.
3. **Part sprites are approved** ("do sprites anyway"). The "no asset files" rule in `CLAUDE.md` now covers audio only. Milestone S is no longer optional and sits after Visual effects (Milestone 6). Open: where the images come from and under what licence.
4. **"2.5D" is approved** as defined in part 4.
5. **Rules per save are approved, with Hardcore as a preset.** Failures are off unless a game's rules switch them on.
6. **Faster physics warp is approved as recommended** in part 4, proposal C.
7. **The builder places parts by pick up and place:** click a part and it follows the cursor, snapping to a valid place when near one; click again to place it. This replaces "drag and drop" in Milestone 5 and settles how the builder is meant to work.
8. **The additions from part 5 are included** ("include the KSP/SFS features if not already included"). Read as: every item in groups 1, 2 and 4; nothing from group 3. Named by the user: Δv during flight, the Δv budget in the builder, the flight report, the transfer planner. Where each goes:

| Addition (part 5 item) | Milestone |
|---|---|
| Warp to a point (1) | 4 |
| Δv shown in flight (6) | 4 |
| Flight report with graphs (17): altitude, speed and propellant first | 4; dynamic pressure and temperature added in 10 |
| A record of what a flight achieved, in every mode (11) | 4, on the same screen as the flight report |
| Transfer planner that places the burn (3) | 12; a small Lumen helper (marks the next window, can place the node) in 4 |
| Δv budget in the builder (16) | 5 for Cradle and Lumen; every body in 12 |
| Upcoming events for every flight (2), propellant pumping (7) | 7 |
| Experiments and regions (4), rules and presets (5), Sandbox aids (8: endless propellant, no crash damage, no heat damage), map from an orbiting camera (13) | 8 (the heat aid in 10) |
| Action groups (9), comm link (14) | 9 |
| Scorch marks (12) | 10 |
| Launch escape system (10) | 13 |
| Player-made parts and planets (15) | After 18 |

Decided after Milestone 3b (2026-11-14, see `CLAUDE.md`): the hand checks done (the mission and the frame rate), American spelling throughout the game's text, and Milestone 4's plan. Still open (part 9): Science mode's launchpad gate; whether a Lumen return needs a heat shield; several maneuver nodes; whether a lost link blocks control; hull collisions; corrections to `DESIGN.md` and `docs/design-status.md`; where sprite art comes from.

Built: Milestone 1 (first flight to Lumen and the game shell), Milestone 2 (career and tech tree) and Milestone 3 steps 0–7 (rocket design depth). What of `DESIGN.md` exists is in `docs/design-status.md`; what waits for a person's hands is in `docs/handoff.md`.

How to read this file:

- **Documented** means a project document says so. **Assumed** means it follows from the documents but was not checked against the code. **Recommended** is this session's proposal.
- A milestone number is always given with its name, because this proposal renumbers the old plan (see the table in part 1). References to "Milestone 4" (docking) and "Milestone 5" (heat) in `CLAUDE.md` and `docs/archive/milestone-3.md` use the old numbers and are left as they are.

Contents: 1 the order · 2 finishing Milestone 3 · 3 the milestones · 4 the user's proposals A–E · 5 comparison with KSP and Spaceflight Simulator · 6 balance · 7 completeness tables · 8 hand checks · 9 decisions needed and documentation issues · 10 history.

---

## 1. The order (approved 2026-11-14)

> **Changed 2026-11-14 (user, after Milestone 4 was approved):** Rendezvous and docking (Milestone 7) is built straight after Milestone 4, and Builder: pick up and place (Milestone 5) after it. Names and numbers do not change, and nothing else moves. The table below is in the new order. Some reasons under "Why this order" (the builder rework before docking ports; visual effects before docking) were written for the earlier order and are kept as written; docking ports are placed with the builder as it is, and Milestone 5 revisits them.

| No. | Name | Objective | Size | Changes existing flight or balance? | Old number |
|---|---|---|---|---|---|
| 3b | Finish rocket design depth | Milestone 3 steps 8–10: the new parts drawn properly, usable in a career, flown by scripted tests | Small–medium | No (one check may report a finding) | Milestone 3, steps 8–10 |
| 4 | Flight interface, map and time warp | SAS icons, atmosphere bar, warp indicator, better maneuver nodes, warp to a point, faster physics warp, Δv in flight, a flight report, "program" spelling | Medium–large | No flight change; adds warp levels | new |
| 7 | Rendezvous and docking | Targets, target and radial SAS modes, RCS, docking ports, refuelling, several capsules | Large | No: only adds | Milestone 4 |
| 5 | Builder: pick up and place | Click a part, it follows the cursor and snaps, click to place; move whole sections; fuel flow drawn on the rocket; a Δv budget | Medium (uncertain) | No | new |
| 6 | Visual effects (graphics stage 1) | Exhaust particles, smooth sky, planet shading and halo, stars, cosmetic re-entry glow, engine shrouds, shaded parts | Medium | No (drawing only) | new |
| S | Part sprites (graphics stage 2) | Image sprites for parts, three-piece resizable tanks | Medium, plus the art | No | new; approved 2026-11-14 |
| 8 | Science depth, game rules and Science mode | Small surface-mounted parts, experiments, regions, sample return, per-save rules and presets, Science mode | Large | **Yes: career science rewards** | from "later" |
| 9 | Probes, power and comms | Uncrewed probe cores, electricity, solar panels and batteries, antennas, relays, the comm overlay | Medium–large | Adds; power must not burden existing designs | from "later" |
| 10 | Atmosphere, heat and structure | Temperature, Mach, dynamic pressure, joint loads, struts, re-entry heating, heat shields, fairings, solid motors, drogue | Very large | **Yes, deliberately** | Milestone 5 |
| 11 | The inner system | Halcyon as the root, Ember, Vesper, Rust and moons, Pip, elliptical orbits, the system map, faster rails warp | Large–very large | Adds; Cradle–Lumen must be untouched | Milestone 6, first half |
| 12 | Transfer planning and Era 4 propulsion | Transfer window planner, aerocapture predictions, gravity-assist previews, nuclear and ion engines, radiators | Large | Adds | Milestone 6, second half |
| 13 | Crew, EVA and life support | Named crew with roles, crewed and uncrewed capsules, spacewalks, the astronaut complex, life support | Large | **Yes: what a capsule is** | from "later" |
| 14 | Contracts, reputation and facilities | Offered and generated contracts, reputation, the remaining facilities and their limits | Large | **Yes: career income** | from "later" |
| 15 | Reusability (Era 3) | Stage recovery, booster fly-back, refurbishment and wear, heat tiles, Era 3 engines | Large, high risk | **Yes: career costs** | from "later" |
| 16 | ISRU and depots | Drills, refineries, propellant made away from Cradle, depots and tankers | Medium–large | Adds; changes late-game Δv budgets | from "later" |
| 17 | Hardcore and Challenges | Reliability and prototypes, limited ignitions, permadeath, hand-made challenge scenarios | Medium | Only in Hardcore | from "later" |
| 18 | Whole-game balance and the finished tech tree | The 30–45 node tree settled, every part and reward re-checked end to end | Medium | **Yes: a tuning pass** | new |

### Why this order

Dependencies that fix the order (each is used in part 3):

- **Milestone 3 first.** Until its career step is done the radial decoupler, legs and nose cone are locked in a career (documented in `docs/handoff.md`), and nothing flies boosted rockets in the scripted tests. Building on top of that leaves three milestones' worth of half-finished work.
- **Map and warp tools before docking.** A rendezvous is several node burns and a lot of warping. Fine node editing, warp-to-a-point and the SAS icon menu (which target modes will join) should exist first.
- **The builder rework before new kinds of part.** Docking ports, surface-mounted parts and fairings are all new things to place. Reworking the mouse handling once, before them, is cheaper than after.
- **Per-save rules before heat and before reliability.** If the rules a game is played under are stored in the save first, heat and failures arrive as rule entries with defaults, not as special cases.
- **Experiments before Science mode.** Science mode with today's science (documented: a capsule records seven situations across Cradle and Lumen, each once) would be finished in an evening.
- **Power before ion engines, comms, ISRU and life support.** All four consume electricity.
- **Heat before aerocapture and before reusable heat tiles.**
- **Crew before contracts.** Tourism and rescue contracts need crew; satellite contracts need probes; station contracts need docking; survey contracts need experiments.
- **Docking before heat** (unchanged from the approved order): docking only adds, heat changes every re-entry.

Choices that are judgement, not dependency:

- **Visual effects (graphics stage 1) has no dependency in either direction.** It only draws, so it can go anywhere. It is placed sixth because (a) it cannot break a flight or a save, (b) a session can check it by looking at the game, (c) every later milestone's new parts and bodies then use the effects that exist. It is **not** placed first, because Milestone 3's unfinished work and the map tools are worth more to play. The user approved this slot on 2026-11-14.
- **Interface before graphics** because the interface work includes things docking needs; graphics includes nothing anything needs.
- **Reusability (Era 3) after Era 4's milestones.** This keeps the approved order's deliberate skip (part 10, review item 16). Booster fly-back is the riskiest feature in the design, and it needs heat first. It does not need the planets. If the user would rather the eras arrive in order, Reusability can move to just after Atmosphere, heat and structure; nothing else has to change.
- **One fact would change the first half of this order: whether the user can play now.** `docs/handoff.md` lists all 13 hand checks as waiting, but the proposals in this session's brief describe things only seen in play (the sky's visible colour layers, the landed screen appearing at once). If the checks are being done, docking can come sooner. If they cannot be done for a long time, milestones 3b–6 are the safest work, because none of them depends on tuned feel. See part 8.

---

## 2. Finishing Milestone 3

**Documented state** (`docs/archive/milestone-3.md`, `docs/handoff.md`): steps 0–7 are built. Not built:

- **Step 8:** flight drawing of the new parts (legs are plain rectangles, only the core engine has a plume), the HUD's legs indicator and retracted-legs warning.
- **Step 9:** career costs, two tech nodes ("Side boosters", "Landing legs") and the balance checks. Until then the new parts are Sandbox only.
- **Step 10:** scripted boosted, crossfed and legs flights in `mission.test.ts`, and the documents.
- **Left over from step 7:** the centre-of-thrust marker shows the first stage only, not a chosen stage.
- **Hand check 13:** the builder's Undo button seemed not to respond to two quick clicks in an automated check.

**Approved on 2026-11-14: finish it as its own small milestone, 3b, before anything else.** Planned in `docs/archive/milestone-3b.md`.

- **Keep steps 8–10 together.** Each is small, they share one goal ("Milestone 3 is done"), and Milestone 3's own "before calling it done" list cannot be met without all three.
- **Change their order: career first, scripted flights second, drawing last.** The first two are checked by tests alone. Drawing needs the browser, and the scripted flights give it something to show.
- **Trim step 8 to "correct, not pretty".** Draw legs, side columns and a plume for every lit engine in the existing vector style, and add the HUD items. Exhaust particles and engine shrouds belong to Visual effects (Milestone 6), so the same thing is not drawn twice.
- **Add golden records of a boosted flight and a legs landing.** The documents mention golden records only for stack-only rockets and separations on the pad. Milestones 4 and 7 touch warp and the vessel model; the booster and legs behaviour built in steps 2–5 should be pinned bit-for-bit before they do.
- **Not folded into Milestone 4** (Flight interface, map and time warp), although step 8 is interface work: mixing an approved-then-paused milestone into a new, unapproved one would blur what "Milestone 3 done" means.

---

## 3. The milestones

Each entry gives the objective, the main additions, what it depends on, whether it changes existing flight or balance, its size, the hand checks it will add, and its risks and open questions. Detailed plans are written one milestone at a time; only 3b has one.

### 3b. Finish rocket design depth

See part 2 and `docs/archive/milestone-3b.md`. Depends on nothing. Size small–medium. No flight change. One balance check may report a finding rather than pass: whether side boosters let the 9 t launchpad reach a Lumen flyby (`docs/archive/milestone-3.md`, step 9). Hand checks: about 3 new (how legs and boosters look in flight, the legs warning, researching the two nodes in a career). Risk: the documents disagree a little on how much of step 8 already exists (the "Next stage" line was built in step 4), so its first task is to look.

### 4. Flight interface, map and time warp

**Objective:** the controls a player touches every minute become clickable, visible and precise, and waiting gets shorter.

Step outline (to be turned into a full plan once 3b is done):

1. **Records first:** a test that N steps at 4× physics warp give the same world, bit-for-bit, as N steps at 1× (if no such test exists), before warp is touched.
2. **Wording:** user-facing "programme" becomes "program". (Decision 8 asks whether all user-facing British spellings should change.)
3. **SAS icon menu** beside the attitude indicator: one clickable icon per mode, the current one lit, locked ones (in a career) shown locked with the node that unlocks them. It sends the same commands the T key does.
4. **Atmosphere bar** near the attitude indicator: a horizontal bar from blue (surface) to black (space) with an arrow at the vessel's place. Hidden around airless bodies.
5. **Warp indicator** in the KSP style: a row of arrows, lit up to the current level, clickable; physics and rails levels look different; when a level is refused it says why (thrusting, in air, about to hit).
6. **Readouts:** time to impact, the latest moment to start a braking burn, and Δv left in the current stage and in the whole vessel during flight. `DESIGN.md` §3 already says these readouts come before any autopilot. Pure functions in the sim's readouts, so they match the sim.
   - **Flight report and flight record** (approved additions): when a flight ends, graphs of altitude, speed and propellant against time with events marked, and a list of what the flight achieved, in every mode. The samples are gathered by the app from the readouts; the sim is not changed.
   - **Lumen transfer helper** (the approved planner in small form): the map marks the next transfer window and can place the node for it.
7. **A short pause between touchdown and the landed screen** (proposal A): the vessel is seen to settle before the summary appears. App-side only; the sim's `landed` event and its timing do not change.
8. **Maneuver node editing:** select a node; fine steps by mouse wheel or +/− buttons on each handle; a small panel with the numbers (prograde, radial, total Δv, time to node, burn time); move the node earlier or later, and by a whole orbit; a delete button and key; clearer handles. Still one node per vessel (decision 10 asks about more).
9. **Warp to a point:** "warp to node" (stops at the burn lead time, as warp already does), "warp to here" on a clicked point of the orbit, and "warp to next" apoapsis, periapsis or change of sphere of influence. The chosen time becomes one more entry for the shared event finder, so warp still never passes an earlier event; if it stops early it says what stopped it.
10. **Faster physics warp** (proposal C; see part 4): measure first, then add levels above 4×.
11. Hints, the controls reference and the tutorial text updated; documents.

- **Depends on:** 3b (the HUD items it adds are placed here too).
- **Touches the sim:** steps 6 (readouts), 9 (a warp command and the event finder) and 10 (the loop). Steps 9 and 10 need the advisor. Step 9 may add a field to the saved world (a warp target), which would be a save format change.
- **Changes flight or balance:** no. The goldens, `mission.test.ts` and `progression.test.ts` must pass unchanged. Faster warp changes how long things take in real time, not what happens.
- **Size:** large, now that the approved additions are in it. If its plan runs past about twelve steps, split it in two: the flight screen first, the map and warp second.
- **Hand checks (about 7):** the flight report read after a crash; the SAS icons and bar read at a glance; node fine-editing with a mouse; warp-to stops where expected; control at the new warp levels; the touchdown pause feels right; nothing overlaps at 75% and 200% interface size.
- **Risks and questions:** warp-to interacting with several vessels' events (documented: rails warp takes the next event across all vessels); HUD crowding on a 13-inch screen; faster warp making the already twitchy hover throttle worse (`docs/handoff.md`); whether Δv-left is already on the HUD (not documented either way).

### 5. Builder: pick up and place

**Objective:** building feels like KSP's editor, in two dimensions.

- **How it works (user decision, 2026-11-14):** click a part in the palette and it attaches to the cursor and follows it. Every valid place highlights. When the part comes near one it snaps there, shown in place; a click sets it down. Clicking a part already on the rocket picks it up, with everything attached beyond it, in the same way. Esc or a right-click cancels and puts a picked-up part back where it was. The mouse button is never held down to move a part. (Read from the user's words "the part then follows the cursor until you click again or it snaps": snapping shows where it will go and a click confirms. To be checked with the user when the milestone is planned.)
- **Additions:** the interaction above for every part type, core and side; removing by Delete or by clicking a bin while holding a part; copying a section (Alt-click); snapping to attachment nodes, side parts to the existing 0.1 m step, tank length and diameter to steps with a key held for free sizing; clearer refusals ("overlaps the engine"); the fuel flow drawn on the rocket (the one engineer's-panel item `docs/design-status.md` lists as not built that belongs here); hover and selection feedback throughout; **a mission Δv budget** for Cradle and Lumen (approved addition): pick a destination and the panel lists each leg's Δv against each stage's, with the margin.
- **Depends on:** 3b. Uses Milestone 3's tree operations, so the design format should not change.
- **Changes flight or balance:** no. Designs already saved must load and fly exactly as before; size snapping applies only when the player resizes.
- **Size:** medium, **uncertain**. The documents disagree on what exists today: `docs/archive/milestone-1.md` step 8 says "drag to stack with snapping", hand check 8 says "click parts to add them at the bottom", hand check 9 says side parts are dragged. The plan's first step is to find out.
- **Hand checks (about 4):** build the starter rocket from nothing; rearrange a boosted rocket; resize with and without snapping; read the Δv budget for a Lumen landing and see whether the flight agrees.
- **Risks and questions:** a part held on the cursor is not part of the design, so nothing loose is ever saved and the format and `designIssues` stay as they are. Undo must cover every pick-up and placement. The Δv budget's leg figures (ascent, transfer, capture, landing) must come from the same body data and formulas the sim uses, and say what they assume (the ascent figure depends on how the rocket is flown).

### 6. Visual effects (graphics stage 1)

**Objective:** the game looks finished without a single image file and without touching the sim.

- **Additions:** exhaust particles for every lit engine, sized by thrust and widening as the air thins; a sky that darkens continuously with air density, using the same colours as the atmosphere drawn on the map; a shaded planet with a soft atmospheric halo; a deeper star field (brightness classes, slight parallax between layers); a cosmetic re-entry glow driven by speed and air density; engine shrouds drawn where an engine sits directly above a stack decoupler, leaving with the decoupler; parts shaded as the cylinders and cones they are, lit from one side (the "2.5D" look defined in part 4); all of it tied to the existing graphics quality and reduced-flashing settings.
- **Architecture changes, kept small:** one particle layer; a handful of textures generated in code when the game starts (soft dot, gradient strips); no shaders or post-processing unless a later step shows a need. Everything reads sim state and draws; nothing is stored in the world.
- **Depends on:** nothing. Gate: **hand check 2 (frame rate on the MacBook Air) should be done before this milestone starts**, because it has never been measured and effects are the likeliest thing to hurt it.
- **Changes flight or balance:** no. The engine shroud is a drawing: it must not change drag, mass or staging (a real interstage part comes with fairings in Milestone 10).
- **Size:** medium.
- **Hand checks (about 3):** frame rate with effects at each quality level; the sky from pad to orbit; whether the glow and particles look right at 4× warp.
- **Risks and questions:** frame rate; the glow appearing on flights that will later (Milestone 10) not be hot, or the reverse, until it is driven by the real heat model; bodies need colour values for sky and halo, which are drawing-only fields in `data/bodies.json`.

### 7. Rendezvous and docking

**Objective:** two vessels meet in orbit, join, share propellant and part again. The first step toward "infrastructure builds up".

- **Additions:** as the approved plan in part 10 (targets from the map or tracking list; target, anti-target, radial-in and radial-out SAS modes, added to the icon menu; distance, relative speed and closing rate; vessel-to-vessel closest approach on the map; RCS thrusters for translation burning the one propellant; stack and side docking ports that join two vessels into one attachment tree and split them again; several capsules in one vessel and a choice of which controls; refuelling through ports with Milestone 3's feed rules; a docking tech node and a "First docking" milestone). Proposed additions: pumping propellant between tanks of one vessel by hand, and a list of upcoming events for every flight with warp-to (part 5, items 2 and 7).
- **Depends on:** 3b (side nodes, two-dimensional mass, crossfeed), 4 (node editing, warp-to, the SAS menu), 5 (placing ports).
- **Touches:** the physics core (contact between two vessels is new; RCS adds translation forces) and the save format (several capsules, the target, docked state). Advisor throughout. Golden records of a docked pair's mass properties before and after undocking.
- **Changes flight or balance:** no; it only adds. RCS draws on main propellant, so its Isp must not make it a better engine than the engines.
- **Size:** large.
- **Hand checks (about 5):** a full rendezvous by hand; the last 100 m on RCS; docking at an angle; undocking; refuelling.
- **Risks and questions:** docking is almost all feel (closing speeds of tenths of a metre per second) and cannot be tuned by scripts: **the hand checks for Milestones 1–3 should be done before this milestone's tuning step**. Do hulls collide, or only ports meet? Recommended: only ports capture, hulls pass through each other with a warning, because general collision between rigid bodies is a large system the design does not otherwise need.

### 8. Science depth, game rules and Science mode

**Objective:** science becomes something the player plans a mission around, a game's rules are chosen when it is created, and Science mode becomes worth playing.

- **Additions:**
  - **Small surface-mounted parts** (`DESIGN.md` §2): they sit on top of main parts, add mass and function, and do not change the stack's shape or drag.
  - **Experiments as parts:** thermometer, barometer, camera (returned only), Geiger counter, magnetometer, seismometer (landed only), orbital mapping camera, surface sample. Each works in some situations and pays by situation and region.
  - **Regions** (the 2D form of biomes): named arcs of a body's surface, by longitude. A landed or low-flying vessel is in one region.
  - **The flyby situation** (`DESIGN.md` §6 lists it; it is not built) and the **sample-return bonus**.
  - **A science list:** what has been collected, what remains, and what each is worth, so the numbers are readable.
  - **Game rules stored in the save** with presets (part 4, proposal D), starting with the entries that already have something to act on: reward multipliers, part cost multiplier, starting funds, and whether revert and quickload are allowed.
  - **Science mode:** the tech tree without money. Needs a replacement for the launchpad gate, which is bought with funds (decision 7).
  - About five tech nodes for instruments.
- **Depends on:** 5 (placing small parts on surfaces). The mapping camera is more useful after Milestone 9 (transmission by antenna) but does not need it.
- **Touches:** the save format (rules, experiment results, regions seen). The physics core only for the mass of surface-mounted parts.
- **Changes flight or balance:** **yes.** New science income changes how fast the tree unlocks. `progression.test.ts` carries no instruments, so it should pass unchanged; the plan must show that, and must show the tree cannot be bought out early with instruments alone. Needs the user's approval when planned.
- **Size:** large.
- **Hand checks (about 4):** a science mission planned and flown; the science list read; a Science-mode game started and played to orbit; rule presets chosen at creation.
- **Risks and questions:** a dominant "science bus" (every instrument on every flight) if instruments are too light and cheap; grind if each region pays too little (a search summary of KSP's forum reports players calling reward sliders a "grind" control; the thread was not identified, so this is not verified); warp catch-up for experiments (documented: situations are sampled once per tick, so a vessel can pass through a band unsampled).

### 9. Probes, power and comms

**Objective:** uncrewed spacecraft, and electricity as the thing that keeps them alive.

- **Additions:** probe cores (command without crew; "first satellites" in `DESIGN.md` Era 1); electric charge as a second stored quantity; batteries, body-mounted solar cells, deployable arrays, fuel cells (burning propellant); consumers (reaction wheels, experiments, transmitters); antennas with range and line of sight to Cradle or a relay; relay satellites; the map's comm overlay; science transmission needing a link; about four tech nodes; a "First satellite" milestone. No signal delay (decided).
- **Depends on:** 8 (small parts, transmission of experiment data).
- **Touches:** the physics core lightly (a second resource integrated with the vessel), the save format, and the warp catch-up rule (charge over a long rails step: the average sunlit fraction of the orbit, worked out analytically).
- **Changes flight or balance:** must not for existing designs. Recommended: capsules carry enough built-in charge and generation that every design flying today behaves exactly as before; the goldens prove it.
- **Size:** medium–large.
- **Hand checks (about 3):** a probe that runs out of power; a relay pair used; the overlay read.
- **Risks and questions:** does a lost link ever stop the player controlling a probe (decision 11)? Recommended: never; the link gates transmission and contracts only, matching the earlier ruling that delay "never affects player controls". Shadow needs a sun direction before Halcyon exists (Milestone 11): use a fixed direction until then.

### 10. Atmosphere, heat and structure

**Objective:** the air and the rocket's own strength become things to design for.

- **Additions:** as the approved plan in part 10 (temperature profile and speed of sound; Mach number and a transonic drag rise; dynamic pressure with a Q bar and max Q; joint loads computed each step, joints breaking over their limit; struts; re-entry heating ∝ v³√ρ; part temperatures with conduction and radiation; procedural heat shields with an ablator; the structural preview at a stated reference condition; cooling to equilibrium on rails). Also placed here: **procedural fairings, interstages and cargo bays** (they hide their contents from drag and heat), the **drogue chute**, **solid rocket motors** (no throttle, no shutdown; `DESIGN.md` Era 0), part pressure and heat tolerances, engine heat, the plasma blackout notice, the re-entry glow and scorch marks driven by the real temperatures, and the heat and structure entries in the game rules. About five tech nodes.
- **Depends on:** 3b (boosters give joints loads worth computing), 5 (procedural fairings in the builder), 8 (rules to hold the heating setting).
- **Touches:** the physics core heavily, the save format, and **the golden records, which must be re-recorded on purpose** for any flight through air if the transonic drag rise applies to it.
- **Changes flight or balance:** **yes, deliberately**, and this is why it waits for the user's hands. Open since the approved plan: should a Lumen return (3.3 km/s) need a heat shield? Existing ascents must not overheat or break their joints.
- **Size:** very large. Probably two milestones when planned: structure, Mach and the new parts first; heat second.
- **Hand checks (about 6):** max Q felt on ascent; a joint failure understood from the readouts; a re-entry with and without a shield; a fairing built and jettisoned; a solid booster flight; the load preview believed.
- **Risks and questions:** the largest balance change in the plan; two re-recordings of the goldens if split; fairings making drag trivially low (a dominant "everything in a fairing" design) unless their own mass and cost bite.

### 11. The inner system

**Objective:** somewhere to go beyond Lumen.

- **Additions:** as the approved plan in part 10 (Halcyon as the root body with Cradle orbiting it; Ember, Vesper, Rust and its two moons; elliptical planet orbits; a system scale on the map; rails warp to about 1,000,000×). Also: **Pip**, Cradle's tiny second moon; one retrograde moon at Rust (`DESIGN.md` §3 asks for some); each body's hook from `DESIGN.md` §5 using systems that exist by now (Ember's heat, Vesper's pressure and thick air, Rust's thin air, sunlight falling with distance); the engineer's panel's body selector gaining the new bodies; science situations and regions for them; milestones such as "Land on Rust".
- **Depends on:** 10 (heat and pressure for Ember and Vesper; without it the planets are bare rocks), 9 (sunlight), 4 (warp-to; a transfer is months of game time).
- **Touches:** the orbit code, the coordinate system, the event finder and the save format. Advisor throughout. Golden records of the whole Cradle–Lumen mission before the root body changes.
- **Changes flight or balance:** must not change Cradle–Lumen. Vessels near Cradle keep Cradle-relative coordinates (approved plan). Pip must be placed so that no scripted flight crosses its sphere of influence.
- **Size:** large to very large.
- **Hand checks (about 4):** a transfer to Rust flown by hand; the system map; warp at the top level; a landing on each new body.
- **Risks and questions:** "Cradle is the root" assumptions in the code (flagged in the approved plan, not yet looked for); floating-point range at system scale; whether the Shards and Hearth are built (optional; decide here, with Milestone 16 in mind, because Hearth is where `DESIGN.md` puts water ice).

### 12. Transfer planning and Era 4 propulsion

**Objective:** interplanetary flight is planned with tools, and flown with engines that make it reasonable.

- **Additions:** the transfer window planner (a plot of departure date against flight time coloured by Δv; clicking a cell places the node, as KSP's Maneuver Tool does: [release notes](https://kerbalspaceprogram.com/news/release-kerbal-space-program-1-12-on-final-approach-is-now-available)); aerobraking and aerocapture predictions; gravity-assist previews (the path shown through and beyond a flyby); nuclear thermal engines; ion engines tuned so burns take minutes at physics warp (decided), with resistojets as their small cousin; RTGs and reactors; radiators and waste heat; inflatable heat shields; tank diameters up to the agreed 5 m cap; about five tech nodes. Proposed: a mission Δv budget in the builder (part 5, item 16), and more than one maneuver node (decision 10).
- **Depends on:** 11, 10 (heat for aerocapture and radiators), 9 (power for ion engines).
- **Touches:** the orbit code (prediction through drag is new: the event finder today stops at atmosphere entry), possibly the save format (several nodes).
- **Changes flight or balance:** adds. Ion and nuclear engines are the most likely parts in the game to make everything else pointless; see part 6.
- **Size:** large.
- **Hand checks (about 4):** plan and fly a window; an aerocapture at Vesper; an ion burn at physics warp; radiators sized by the readouts.
- **Risks and questions:** predicting a path through air needs the same drag the flight uses, or the prediction lies ("prediction matches flight" is a required test); whether ion burns at physics warp are bearable depends on Milestone 4's faster warp.

### 13. Crew, EVA and life support

**Objective:** people aboard, with something at stake.

- **Additions:** named crew with roles (Pilot, Engineer, Scientist, Medic), experience and traits; the astronaut complex; capsules with seats (1-crew, 3-crew, lander can) and the difference between a crewed and an uncrewed vessel; EVA suits and spacewalks; "first crewed flight", "first spacewalk" and "crewed mission beyond Lumen" milestones; life support as a rule that can be switched off (`DESIGN.md` §6 calls it a toggle), from consumables to recycling; long-duration modules; fatigue; death, permanent in Hardcore; a launch escape system on an abort key (part 5, item 10; **proposed, needs approval**); about four tech nodes.
- **Depends on:** 9 (probe cores, so "uncrewed" means something; power for life support), 8 (rules; samples collected on EVA), 7 (crew transfer between docked vessels).
- **Touches:** the save format; the warp catch-up rule for life support and fatigue (both are linear in time, so a rails step is a subtraction).
- **Changes flight or balance:** **yes.** Today every capsule flies itself. Recommended: existing saves and designs get a default pilot so nothing stops working; what a pilot unlocks is settled when planned.
- **Size:** large.
- **Hand checks (about 4):** hire and fly a crew; a spacewalk; a mission that runs short of supplies; a crew loss.
- **Risks and questions:** EVA in a side view with no terrain. Recommended: a spacewalk in orbit is a tiny vessel on RCS; on the ground it is an action (plant a flag, take a sample) with the astronaut drawn beside the lander, not a walking simulation. Radiation dose has no source in the planned system (the radiation belts are at Titanus, not planned): recommended to defer it (part 7).

### 14. Contracts, reputation and facilities

**Objective:** the career has a reason to fly the tenth mission, and somewhere to spend the money.

- **Additions:** reputation; a contracts screen; contracts of the kinds in `DESIGN.md` §6 (milestone, tourism, satellite placement, rescue, survey, station-building), generated from what the career can currently do; the remaining facilities (VAB part count and size limits, R&D levels, astronaut complex levels, tracking station levels, the deep-space network raising comm range); the part count limit in the engineer's panel.
- **Depends on:** 13 (tourism, rescue), 9 (satellites), 7 (stations, rescue), 8 (survey).
- **Touches:** the save format; the career rules.
- **Changes flight or balance:** **yes: career income.** Today the documented repeatable income is recovery sponsorship, and the funds floor guarantees a launch. Contracts become the main income; the funds floor and sponsorship must be re-examined with them, with the user's approval.
- **Size:** large.
- **Hand checks (about 3):** a career played from the start with contracts; a contract of each kind completed; money still mattering after a first orbit.
- **Risks and questions:** generated contracts that are impossible or trivially farmed; three currencies with one of them (reputation) doing nothing (a search summary of KSP's forum reports that lowering fund rewards leaves many contracts as poor reputation sources; the thread was not identified, so this is not verified).

### 15. Reusability (Era 3)

**Objective:** "stop throwing rockets away": cost becomes the constraint.

- **Additions:** recovery of landed stages for a share of their cost, with wear per flight and refurbishment; booster fly-back (after the main flight, the player goes back to separation and flies the booster down; its outcome is merged into the one timeline); reusable heat tiles and heat-tolerant tanks; methalox and aerospike engines (by Isp and thrust only); "Land a booster" and "Fly a reusable vehicle 5 times" milestones; about four tech nodes.
- **Depends on:** 10 (heat on the way down), 4 (the braking-burn readout), 3b (legs), 14 (income to weigh the savings against).
- **Touches:** the world state and the save format in a new way (a snapshot per separation). **Needs its own design pass with the advisor before it is planned** (documented in `CLAUDE.md` and `DESIGN.md`).
- **Changes flight or balance:** **yes: career costs.** Recovery already refunds 80% of a recovered capsule's vessel; stage recovery must not make launches free.
- **Size:** large, high risk.
- **Hand checks (about 4):** a booster landed by hand; the jump back understood; a vehicle flown five times; the economics felt.
- **Risks and questions:** time-ordering of career events between the main flight and the fly-back; whether the fly-back is fun or a chore every launch (an "assume it landed as well as last time" shortcut would be an autopilot, which is deferred).

### 16. ISRU and depots

**Objective:** propellant made away from Cradle; the last step of "infrastructure builds up".

- **Additions:** drills and refineries making the one propellant from ice or CO₂; where each body has what; orbital depots and tankers (docked vessels with crossfeed, mostly existing rules); automated refuelling of a docked vessel; about three tech nodes.
- **Depends on:** 7, 9 (power), 11 (somewhere to mine), 10 (drill and refinery heat, if radiators are to matter).
- **Touches:** the save format; the warp catch-up rule (production over a rails step is rate × time, capped by tank space and power).
- **Changes flight or balance:** changes late-game Δv budgets by design. Production rates decide whether a return trip needs to carry its propellant at all.
- **Size:** medium–large.
- **Hand checks (about 3):** refuel on Lumen and fly home; a depot filled and used; a mission that could not have been flown without ISRU.
- **Risks and questions:** which bodies have ice (decide with the Shards and Hearth in Milestone 11); unattended production as free propellant with no cost in time, since warp is free.

### 17. Hardcore and Challenges

**Objective:** the two remaining game modes.

- **Additions:** reliability and prototypes (`DESIGN.md` §7: failure chances that fall with flight time, Block II and III variants, static fires on the pad); limited ignitions, throttle range limits and spool-up; permanent crew death; a Hardcore preset that switches these on; hand-made challenge scenarios with a goal and a score.
- **Depends on:** 8 (rules), 13 (crew). Challenges need only scenarios and can come earlier if wanted.
- **Touches:** the physics core (engine state: ignitions left, spool-up) and the save format. Random failures need a seeded random number stream held in the world, so the sim stays deterministic and a save replays the same.
- **Changes flight or balance:** only in a game whose rules switch these on.
- **Size:** medium.
- **Hand checks (about 3):** a Hardcore career's first ten flights; a failure that felt fair; two challenges.
- **Risks and questions:** whether failures are a per-save setting open to any game, or Hardcore only (decision 6).

### 18. Whole-game balance and the finished tech tree

**Objective:** one pass over the whole game as a whole.

- **Additions:** the tree settled at 30–45 nodes (part 6 counts about 44 if every milestone adds what is listed, so this pass trims); breakthrough nodes marked; every part checked against the others; every reward re-priced against a career played end to end; the tutorial and hints brought up to date; the decision on packaging as a desktop app (`DESIGN.md` §11 leaves it for later).
- **Depends on:** everything.
- **Changes flight or balance:** yes, as a tuning pass, each change reported.
- **Size:** medium.
- **Hand checks:** a whole career, by hand, from the first sounding rocket to Rust.
- **Risks and questions:** a tuning pass this late can undo values the user has already played and liked, so each change is reported against the scripted career before and after; trimming the tree means some built parts lose their node and must be re-homed.
- **First pass done (2026-11-24, `docs/archive/milestone-18.md`):** an audit of what exists (Milestones 1 to 11, S, 6, 6b). Covered: the balance table (generated), every part checked against the others (engines by budget, power and radio parts), reference missions for Milestones 9 to 11 (relay satellite flown; planets by budget), tree pacing, the economy and the exploit list, the tutorial and hints, the packaging decision (written, not built). **No value changed:** findings and proposals are in `docs/balance-audit.md` for the user. **Waits for 12 to 17:** the tree at 30 to 45 nodes, breakthrough nodes, re-pricing rewards against the finished career, the reference vehicles of the later rows (ion probe, nuclear tug, crew, reusability, ISRU), and the hand-played career.

### S. Part sprites (graphics stage 2)

**Approved by the user on 2026-11-14** ("do sprites anyway"). Built after Visual effects (Milestone 6), before docking. It keeps its letter so the other numbers do not move.

**Objective:** parts drawn from images instead of generated shapes.

- **Additions:** an optional `sprite` entry in a part's JSON (image, the pixels-per-metre it was drawn at, where its attachment faces are); resizable tanks from a top cap, a repeating middle and a bottom cap; the generated drawing kept as the fallback for any part without a sprite; a check that a sprite's outline matches the part's size; sprites shaded to match the "2.5D" look of Milestone 6.
- **Depends on:** 6 (so the look is settled first). The "no asset files" rule was changed for this: it now covers audio only.
- **Changes flight or balance:** no. The part's metres stay the truth; the image is fitted to them. Nothing under `src/sim/` reads a sprite.
- **Size:** medium for the code. The art is a separate, larger cost: every part needs drawing.
- **Hand checks (about 2):** tanks at extreme sizes; sprites beside generated parts.
- **Risks and questions:** **where the images come from and under what licence is not decided** and must be before this is planned (drawn for the project, generated, or bought); every part added afterwards needs an image or looks different from its neighbours; a sprite that does not match its part's size makes the contact shape lie to the eye; texture memory and load time on the reference machine.

---

## 4. The user's proposals A–E

Every item has a disposition. **Placed** means it is in the proposed roadmap and is approved when the roadmap is. **Needs its own approval** means it contradicts a written decision or changes balance, so approving the roadmap is not enough. Nothing here is built.

### A. Visual improvements

| Proposal | Disposition | Where | Notes |
|---|---|---|---|
| Dedicated graphics milestone, effects first, sprites second | Placed as two milestones | 6 and S | Stage 1 needs no decision. Stage 2 does. |
| Exhaust particles | Placed | 6 | 3b draws one plain plume per engine first, so flight is correct in the meantime. |
| Re-entry glow | Placed, as cosmetic | 6, then 10 | Driven by speed and air density until the heat model exists, then by real temperatures. |
| Planet shading and atmospheric halo | Placed | 6 | Reused for every planet in Milestone 11. |
| Improved star field | Placed | 6 | |
| Smooth sky darkening | Placed | 6 | Documented design is "sky colour that fades with air density" (`docs/archive/milestone-1.md`); the visible layers the user reports were not checked in code. |
| Sky colours consistent with the map's atmosphere | Placed | 6 | One colour source per body for both views. |
| Decouplers shroud engines | Placed, as a drawing | 6 | Must not change drag or mass (goldens). A real interstage part is in Milestone 10. |
| Short delay before the landed screen | Placed | 4 | It is screen flow, not drawing. The sim's event is unchanged. |
| `sprite` field in part JSON | **Approved 2026-11-14** | S | The "no asset files" rule now covers audio only. |
| Three-piece resizable tanks | **Approved 2026-11-14** | S | Technically ordinary in PixiJS (two cap sprites and a tiling middle). The installed PixiJS version was not checked. |
| Sprites alongside generated drawing | Placed within S | S | Generated drawing is the fallback for parts without a sprite. |
| Scale, rotation, attachment, consistency | Placed within S | S | The sprite declares its scale and faces; a test compares its outline with the part's size. |
| A more polished "2.5D" feel | **Approved 2026-11-14** as the art direction of 6, with the definition below | 6 | |
| Separate visual improvements from rendering architecture | Followed | 6 | See the milestone's "architecture changes". |

**What "2.5D" means here (recommended definition).** The game stays a 2D side view with 2D physics. "2.5D" is depth shown by drawing: parts shaded as round bodies (they already are solids of revolution in the sim) with a lit side and a shadowed side; planets shaded as spheres with a soft edge of atmosphere; several star layers that shift slightly against each other; glow and particles that sit in front of or behind the vessel. It does **not** mean a 3D renderer, 3D models, a tilted camera or anything in the sim. This is achievable with gradients and generated textures in PixiJS.

**On sprites and the "no asset files" rule.** (Decided since: the user chose image sprites. The idea below is still useful inside Milestone 6, as the fallback look for parts without a sprite.) There is a middle path that keeps the rule: generate each part's detailed look once, in code, into a texture at start-up (panel lines, bands, shading). That gives most of the polish of sprites, including three-piece tanks, with nothing to source. Recommended: do that inside Milestone 6, look at the result, and only then decide whether image files are wanted.

### B. Builder and interface

| Proposal | Disposition | Where | Depends on | Dedicated UI milestone, or with its system? |
|---|---|---|---|---|
| Genuine drag-and-drop in the builder | **Decided 2026-11-14 as pick up and place** (click, the part follows the cursor and snaps, click to place) | 5 | 3b; Milestone 3's tree operations | Dedicated: it is a rework of mouse handling across every part type |
| Grid snapping for parts and scaling | Placed | 5 | the same | With the builder rework |
| General interaction and feedback | Placed, spread | 4 (flight, map), 5 (builder) | — | With each screen; the Undo button check is in 3b |
| SAS icon menu beside the attitude indicator | Placed | 4 | — | Dedicated UI; target and radial modes join it in Milestone 7 |
| Atmosphere bar | Placed | 4 | body atmosphere data (exists) | Dedicated UI |
| Time-warp indicator | Placed | 4 | — | Dedicated UI, built with the warp work |
| Better maneuver node creating, moving, editing, deleting | Placed | 4 | — | Dedicated UI; more than one node is decision 10 |
| Warp to a point | Placed | 4 | the shared event finder | With the warp work; see below |
| "programme" → "program" | Placed | 4 | — | A wording step; decision 8 on other spellings |

**Warp to a point: how it should behave (recommended).**

- The chosen time is one more event handed to the event finder that rails warp and the map already share. Warp therefore still never steps past an earlier event (atmosphere entry, impact warning, a change of sphere of influence, another vessel's event) and stops there with a message naming it.
- **With a node:** "warp to node" stops at the burn's lead time, exactly where warp already stops. Creating or moving the node while warping re-aims it.
- **With an encounter:** "warp to next change of sphere of influence" stops just inside the new body's sphere, where a correction burn is cheap.
- **With the rules of warp:** if rails warp is refused (thrusting, in air, about to hit), warp-to is refused with the same reason; it does not climb out of the atmosphere at physics warp by itself in its first version.
- The warp level it picks is the highest that still lands on the time; the player can override it.

### C. Faster time warp inside an atmosphere

**Disposition: placed in Milestone 4 as its own step. Approved by the user on 2026-11-14 as recommended below.**

Documented facts:

- Physics warp runs that many fixed 60 Hz steps per frame (1–4), and `stepWorld` is always exactly one step (`docs/archive/milestone-1.md`, `CLAUDE.md`). Rails warp is refused in an atmosphere and while thrusting.
- A descent under the parachute takes 2–3 minutes at 1× and under a minute at 4× (`docs/archive/milestone-1.md`).
- KSP makes the same split: only physical warp, up to 4×, inside an atmosphere ([KSP wiki, Time warp](https://wiki.kerbalspaceprogram.com/wiki/Time_Warp)), and its wiki warns that physical warp with high thrust can damage a craft ([Physics warp](https://wiki.kerbalspaceprogram.com/wiki/Physics_warp)). Spaceflight Simulator's wiki says a rocket in warp meets no drag or heating ([SFS wiki, Time warp](https://spaceflight-simulator.fandom.com/wiki/Time_warp)).

**Recommended approach: more fixed steps per frame, never a bigger step.** Rails propagation through air would have to ignore drag (the Spaceflight Simulator behaviour), which breaks "the numbers are the gameplay". A bigger timestep changes the physics and the results. Running more of the same steps changes neither: drag, ground contact, parachutes and (later) heating are computed exactly as at 1×, step by step. This is **assumed from the documents, not verified in code**, and it is not free:

- **Cost per frame.** 8× is eight steps per frame, 16× is sixteen, each for the active vessel and any debris near it. The cost of a step has never been measured on the reference machine (hand check 2 is undone). The loop already caps how much it will catch up; at a high level on a slow frame that cap would silently give less than the stated speed.
- **Things done once per frame, not once per step.** Career science situations are sampled once per tick (documented), so a faster tick samples more coarsely. Anything else per-tick needs listing.
- **Control.** Input is read per frame, so at 16× one frame of held throttle is sixteen steps. `docs/handoff.md` already calls hover throttle twitchy at 1×. SAS reacts per step and is unaffected.
- **Events arriving too fast** to react to: parachute opening, touchdown, staging.

Recommended rules, each to be confirmed by measurement:

1. Measure a step's cost first, with a 30-part vessel and debris, on the reference machine. The measurement sets the highest level; do not pick it in advance.
2. New levels above 4× (likely 8×, perhaps 16×) only **while the engines are off**. Opening the throttle drops to 4×. This leaves the ion-engine ruling ("burns take minutes at physics warp") untouched; relaxing it later is a separate decision.
3. Automatic drop to 1× close to the ground (a height or a time-to-impact, in `data/tuning.json`), and when the parachute opens.
4. If a frame cannot afford its steps, the level shown drops; the indicator never claims a speed the game is not delivering.

To test: the same commands at the same steps give a bit-identical world at every level (the property that makes this safe); every existing golden unchanged; a parachute descent and a coast from engine cut-off to apoapsis timed at each level; science sampling at the highest level still records each band on a normal ascent; frame time on the reference machine.

### D. Science mode and game configuration

**Science mode: placed in Milestone 8, after experiments.** `DESIGN.md` §10 already has it ("tech tree only, no money"), and it was left out of Milestone 2 on purpose.

Is the planned mode deep enough beside KSP's? **Not as built today; yes once `DESIGN.md` §6 is built, with three additions.**

- KSP's science comes from different activities done in different situations and biomes, then recovered or transmitted, with transmission usually worth less ([KSP wiki, Science](https://wiki.kerbalspaceprogram.com/wiki/Science); [tutorial](https://wiki.kerbalspaceprogram.com/wiki/Tutorial:Science)).
- Delta Horizon today (documented): a capsule records each situation once (body × landed, low or high air, low or high space), 40% at once and the rest on recovery; nine research nodes. There are no experiments, no regions, and two bodies.
- Already in `DESIGN.md` and not built: experiments per situation × biome, the flyby situation, the sample-return bonus.
- **Recommended additions that fit the design:** (1) regions as longitude arcs, the 2D form of biomes; (2) a science list showing what is collected and what remains; (3) a different gate for the launchpad in Science mode, since its upgrades cost funds (decision 7; recommended: launchpad levels open with milestones).
- **Not recommended:** a science lab that multiplies data over time, or repeatable experiments with shrinking returns. Paying once per situation, as now, is easier to balance and to read.

**Rules chosen when a game is created: placed in Milestone 8 as a framework; individual entries arrive with their systems. Two parts need their own approval.**

- **Form: presets plus individual settings.** Three or four presets (for example Relaxed, Standard, Hardcore) fill in every value; choosing Custom shows them. KSP does the same: four presets and a custom option ([KSP wiki, Game Difficulty](https://wiki.kerbalspaceprogram.com/wiki/Game_Difficulty)). Use multipliers for amounts (rewards, costs, heating) and switches for systems (failures, life support, revert).
- **Storage:** a `rules` object in the saved world, plain data, validated like the rest, with defaults that reproduce today's game exactly. An old save migrates by receiving the defaults. Adding an entry later is a save format change with a migration that fills its default. The sim reads rules from the world, so it stays deterministic.
- **Changing them later:** recommended fixed at creation in the first version and shown read-only in the pause menu. (KSP lets some general options change in play but not the career reward sliders, per the same wiki page.)

| Setting | Kind | Arrives with | Note |
|---|---|---|---|
| Funds and science reward multipliers | Multiplier | 8 | Standard = 1 reproduces today |
| Part cost multiplier, starting funds | Multiplier, amount | 8 | |
| Revert and quickload allowed | Switch | 8 | |
| Link needed to transmit | Switch | 9 | |
| Re-entry heating | Multiplier, 0 = off | 10 | |
| Joint failure and Q limits | Switch | 10 | |
| Life support | Switch | 13 | `DESIGN.md` §6 already calls it a toggle |
| Crew death permanent | Switch | 13 | |
| Contract reward multiplier, reputation | Multiplier | 14 | |
| Random engine shutdowns, ignition failures | Switch plus a rate | 17 | **Contradicts a decision** |
| Limited ignitions, spool-up | Switch | 17 | **Contradicts a decision** |
| Sandbox aids: endless propellant, no crash damage, no heat damage | Switch | 8 and 10 | **Contradicts a decision**; see part 5, item 8 |

**The contradiction (resolved 2026-11-14: the user chose the recommendation below, and `CLAUDE.md` was updated).** `CLAUDE.md` recorded: "Reliability, prototype status and random part failures exist in Hardcore only" and "Sandbox is everything unlocked, no money; there are no physics toggles". Offering failures and heating as settings on any save changes both. **Recommended:** Hardcore becomes a preset of the rules, not a separate mode in the code; failures are off in every other preset but can be switched on under Custom; the "no physics toggles" line is reworded to "rules are chosen when a game is created, not flipped during play". This is decision 6.

### E. Comparison with KSP and Spaceflight Simulator

See part 5.

---

## 5. Comparison with Kerbal Space Program and Spaceflight Simulator

**How far to trust this.** The official KSP wiki and the Spaceflight Simulator fan wiki both refused automated page reads in this session, so the claims below rest on search-result summaries, not on full reads of the linked pages. Each item says what its source supports, and where a summary could not be tied to one page it says "not verified". **Nothing here claims a feature is absent from either game**; where a feature could not be confirmed it says "not verified". Items already in `DESIGN.md` are noted as such and are not new recommendations.

Sizes: S small, M medium, L large.

### Group 1: would substantially improve Delta Horizon

| # | Feature | From | Equivalent here? | Why | Size | Depends on | Balance | Where |
|---|---|---|---|---|---|---|---|---|
| 1 | Warp to a chosen point on the orbit, and to the next node | KSP ("Warp Here" on a clicked point of the orbit: a search summary describes a bug report about it on KSP's official tracker, confirmed on version 1.10.1; which entry was not verified) | Partly: warp stops before a burn by itself | Removes the commonest fiddling in the game | S–M | Event finder | None | 4 (proposal B) |
| 2 | A list of upcoming events for every flight, with alarms | KSP 1.12 Alarm Clock ([wiki, 1.12](https://wiki.kerbalspaceprogram.com/wiki/1.12)) | Partly: warp already stops at the earliest event among all vessels | Several flights at once are planned, not stumbled on | S–M | Tracking station | None | 7, **new: needs approval** |
| 3 | The planner places the transfer burn for you | KSP 1.12 Maneuver Tool ([release notes](https://kerbalspaceprogram.com/news/release-kerbal-space-program-1-12-on-final-approach-is-now-available)) | Planned: transfer window planner | Makes the planner a tool, not a chart | part of 12 | 11 | None | 12 (refines the plan) |
| 4 | Experiments in situations and regions, transmitted or returned | KSP ([wiki, Science](https://wiki.kerbalspaceprogram.com/wiki/Science)) | Planned in `DESIGN.md` §6; situations only today | Gives Science and Career a reason for each flight | L | 5 | **High** | 8 |
| 5 | Presets plus custom rules per save | KSP ([wiki, Game Difficulty](https://wiki.kerbalspaceprogram.com/wiki/Game_Difficulty)) | No | One game serves cautious and expert players | M | Save format | Sets the baseline | 8 (proposal D) |
| 6 | Δv and TWR shown during flight | KSP: its wiki's mod list says a Δv and TWR display for craft under construction joined the stock game in 1.6 ([page](https://wiki.kerbalspaceprogram.com/wiki/KWrocketry)); an in-flight display was **not verified** | In the builder, yes. In flight: not documented | "The numbers are the gameplay" in the place they matter most | S | Existing pure functions | None | 4 |
| 7 | Pumping propellant between tanks and docked craft | KSP (not verified this session); Spaceflight Simulator (not verified) | Planned: refuelling through docked ports | Needed for depots and rescues | S on top of 7 | 7 | Low | 7 |

### Group 2: useful, lower priority

| # | Feature | From | Equivalent here? | Why | Size | Depends on | Balance | Where |
|---|---|---|---|---|---|---|---|---|
| 8 | Sandbox aids: endless propellant, no drag, no heat damage, no gravity, part clipping | Spaceflight Simulator cheats ([wiki](https://spaceflight-simulator.fandom.com/wiki/Cheats)) | No (a developer menu exists in the dev build only) | Learning and testing designs | S each | Rules (8) | Sandbox only | 8 and 10, **contradicts "no physics toggles": needs approval**. Recommended: endless propellant, no crash damage and no heat damage only; no-drag and no-gravity would need the sim to carry switches nothing else wants |
| 9 | Action groups: a key runs chosen actions on chosen parts | KSP ([wiki](https://wiki.kerbalspaceprogram.com/wiki/Action_group)) | One fixed key for legs | Once panels, antennas, experiments and ports exist, one key each stops scaling | M | Bindings table; blueprint format | None | 9, **new: needs approval**. A fixed "run every experiment" key in 8 covers the first need |
| 10 | Abort key and launch escape system | KSP ([tutorial](https://wiki.kerbalspaceprogram.com/wiki/Tutorial:Action_group)) | No | Gives permanent crew death a counter | S–M | 13 | Low | 13, **new: needs approval** |
| 11 | A record of what a flight achieved, shown at its end in every mode | Spaceflight Simulator achievements ([wiki](https://spaceflight-simulator.fandom.com/wiki/Achievements); details not verified) | Partly: a flight summary; milestones in Career only | Sandbox flights get a sense of achievement | S | Existing events | None | 4 or 8, **new: needs approval** |
| 12 | Scorch marks after re-entry | Spaceflight Simulator (its cheat list includes "No Burn Marks": [wiki](https://spaceflight-simulator.fandom.com/wiki/Cheats)) | No | The rocket shows where it has been | S | 10 | None | 10 |
| 13 | A map revealed by an orbiting camera | KSP KerbNet, added in 1.2 ([wiki](https://wiki.kerbalspaceprogram.com/wiki/KerbNet)) | Planned in name: "orbital mapping camera" (`DESIGN.md` Era 2) | Shows regions before landing in them | S–M | 8 | Low | 8 |
| 14 | Probes that need a link for full control | KSP CommNet, 1.2 ([wiki](https://wiki.kerbalspaceprogram.com/wiki/1.2)) | Planned comms: range and line of sight | Makes relays matter | part of 9 | 9 | Medium | 9; recommended **not** to block control (decision 11) |
| 15 | Player-made parts and planets loaded from files | Spaceflight Simulator (mods on PC, a planet editor: [wiki](https://spaceflight-simulator.fandom.com/wiki/Spaceflight_Simulator)) | Data files are JSON and validated, but not loadable by players | Long life for the game | M | Schemas (exist) | Player's own risk | Deferred to after 18 |

### Group 3: too expensive, poorly suited or unnecessary

| Feature | From | Why not |
|---|---|---|
| A choice of world scale (1:20, 1:10, 1:1) | Spaceflight Simulator ([Wikipedia draft](https://www.wikipedia.org/wiki/Draft:Spaceflight_Simulator)) | Every part value, the career and every scripted test are tuned to one scale. A second scale doubles the balance work for no new play. |
| Strategies (trading one career currency for another) | KSP ([wiki](https://wiki.kerbalspaceprogram.com/wiki/Strategies)) | A fourth system on top of three currencies. The game has few enough facilities that it is not missed. |
| Rovers and wheels | KSP; Spaceflight Simulator's store page mentions rovers ([Steam](https://store.steampowered.com/app/1718870/Spaceflight_Simulator/)) | Needs terrain and wheel physics; bodies are smooth circles. `DESIGN.md` Era 4 lists rovers, so this is an explicit deferral, not a cut (part 7). |
| A science lab that turns stored data into more science over time | KSP's Mobile Processing Lab ([wiki](https://wiki.kerbalspaceprogram.com/wiki/Lab)); how it works is from general knowledge, **not verified** this session | Rewards waiting, and waiting is free under warp. |
| Random part failures in every mode | — | Agreed already: Hardcore only (or a custom rule, decision 6). |
| Inclination, 3D building, planes and runways | KSP | Outside a side-view game; lift and wings were removed by decision. |
| Warp that ignores drag in the air | Spaceflight Simulator ([wiki](https://spaceflight-simulator.fandom.com/wiki/Time_warp)) | The readouts would stop matching what happens. |

### Group 4: could set Delta Horizon apart

These are the session's own proposals. No source was found saying either game has or lacks them, so no comparison is claimed. **All approved on 2026-11-14** (see "Decisions taken").

| # | Feature | What it does | Why it fits | Size | Depends on | Balance | Where |
|---|---|---|---|---|---|---|---|
| 16 | Mission Δv budget in the builder | Pick a destination; the panel lists each leg's Δv (ascent, transfer, capture, landing, return) against each stage's Δv, with the margin | The rocket equation is the game; this puts the question and the answer on one screen | M | Body data; transfer maths (exist for Lumen) | None, but it removes guesswork some players enjoy | 12; a Cradle–Lumen version could come with 5 |
| 17 | Flight report with graphs | After a flight: altitude, speed, dynamic pressure, temperature and propellant against time, with events marked | A crash becomes something to read and learn from | S–M | Sampled readouts (app side); Q and heat from 10 | None | 10 |
| 18 | Physics warp that is exactly the same flight at every speed | Already true by design if part 4's proposal C is built: warp is only more of the same steps | Fast and trustworthy where other games are fast or trustworthy | part of 4 | 4 | None | 4 |
| 19 | Booster fly-back on one timeline | Already in `DESIGN.md` Era 3 | Flying your own booster down, after the fact, is this game's own idea | L | 15 | High | 15 |
| 20 | The structural preview that states its assumptions | Already in `DESIGN.md` §2 | Honest numbers instead of a wobble | part of 10 | 10 | None | 10 |

---

## 6. Balance

Balance is part of every milestone's plan, not a last pass. Milestone 18 exists to check the whole, not to start the work. **No numbers are proposed here**: each row says what to measure. Known values and risks are quoted from `docs/archive/milestone-2.md` and `docs/handoff.md`.

### System by system

| System | Intended experience | Documented state | Risks: dominant strategies, exploits, bottlenecks | What to measure, and when |
|---|---|---|---|---|
| Construction costs | Cost shapes a design after orbit; before it, mass does | Parts have costs; tanks by volume and propellant; the launchpad mass limit is "the main gate" | Money stops mattering after a first orbit, because the funds floor pays for a Lumen rocket (`docs/handoff.md`) | Funds left at each gate in the scripted career and in a hand-played one; cost per tonne to orbit for each reference rocket. 3b, then 14 |
| Engine performance | Every engine is the right choice somewhere | Three engines by thrust and Isp (Engine A 400 kN, 320/280 s; Vacuum 120 kN, 350/150 s; Lander 45 kN, 315/270 s) | An engine that is best everywhere, or nowhere. Era 4's nuclear and ion engines are the likeliest | For a set of payloads and Δv targets, which engine gives the lightest and the cheapest stage: every engine must win at least one case, none all. Each milestone that adds an engine |
| Tank capacity and mass | Bigger is simply more; shape is a drag and structure choice | Dry mass 10% of propellant; diameters limited by research | Stacking got round a length limit once already (decided: limit diameter); crossfeed makes side tanks strictly better than stacked ones until structure exists | Payload to orbit: stack against boosted against crossfed at equal launch mass (3b step 2 measures this) |
| Tech progression and unlock costs | A new capability every flight or two; never a wall | Nine nodes at 15–80 science; rewards 2–100 | "Science numbers… whether that feels rewarding is untested"; instruments could buy the tree out early | Science available at each milestone against the total cost of nodes then open; the fraction of the tree affordable at first orbit and first landing. 3b, 8, 18 |
| Funds, science, reputation | Three currencies, each scarce at a different stage | Funds and science built; reputation not | A currency with nothing to buy; the funds floor as free rockets | Slack in each currency at each gate; whether any can be ignored. 14 |
| Contracts | A reason for the next flight that suits what the career can do | Eight fixed milestones | Impossible or farmable generated contracts; one kind paying best per minute | Funds per real minute of the best repeatable contract against a first-time milestone. 14 |
| Atmospheric flight and launch | A gravity turn is learned, not looked up; a bad one costs, a good one pays | About 3,400 m/s to orbit; drag by shape and attitude; steering between 0.1 and 1.0 rad/s² | Steering may feel twitchy or sluggish; with no lift and no aerodynamic torque there is no penalty for flying sideways except drag | Δv to orbit across a spread of turn profiles (the scripted pilot can sweep these); after 10, the same with Mach and Q |
| Orbital and interplanetary travel | Windows matter; waiting is cheap, Δv is not | Transfer to Lumen about 880 m/s; the window comes round once per orbit | Warp makes time free, so anything paid in time alone (life support, production) is weak; aerobraking at Vesper as free Δv | Δv per destination against the best rocket of each launchpad level; time per mission at top warp. 11, 12 |
| Reusability and recovery | Bringing hardware home is a skill that pays | Recovery refunds 80% of the self-funded share, plus sponsorship (the one repeatable income) | Sponsorship farming with a cheap capsule; with stage recovery, launches that cost nearly nothing | Net cost of a reused launch against an expended one, including the player's time. Now (sponsorship), then 15 |
| Reliability and failure settings | Risk the player can lower by testing | Not built | Failures that feel like dice; save-and-reload defeating them | Failure rates against flight hours for a typical career; whether static fires are worth their time. 17 |
| Science mode | The tree is the whole game; flights are chosen for what they teach | Not built | Without funds the launchpad gate vanishes; science as the only currency inflates | Flights to each gate with the scripted pilot under Science-mode rules. 8 |
| Time warp | Waiting is never the hard part | Physics 1–4×, rails to 100,000× | Faster physics warp changing what a held key does; warp skipping a science band | See part 4, proposal C. 4 |
| Landing | Tense, and fair | Touchdown below 8 m/s upright; legs widen both limits | Hover takes 10–17% throttle and a fifth of a second of key (`docs/handoff.md`) | By hand only. Before 7 |

### The size of the tech tree

The agreed target is 30–45 nodes. Counting what each milestone above says it adds (estimates for planning, not decisions): 9 today, +2 in 3b, +2 in 7, +5 in 8, +4 in 9, +5 in 10, +1 in 11, +5 in 12, +4 in 13, +4 in 15, +3 in 16 gives about 44. That is the top of the range, so Milestone 18 expects to merge or drop a few. The rule from the approved review still applies: a node must unlock something that changes play.

### How to test it

**1. Reference vehicles, one or more per technology level.** These are designs kept as files and flown by the scripted pilot. The first six exist in `progression.test.ts`.

| Level | Vehicles |
|---|---|
| 2.7 t launchpad | Sounder |
| 4.5 t | Space hopper |
| 9 t | Two-stage orbiter |
| 30 t | Lumen flyby, Lumen lander, Lumen return (29 t); **3b adds** a boosted rocket, a crossfed rocket and a lander on legs |
| 100 t | A heavy Lumen return with margin (to be designed) |
| With docking (7) | A two-launch Lumen mission assembled in orbit; a tanker |
| With probes (9) | A relay satellite; a science probe to Lumen |
| With heat (10) | A shielded return capsule; a fairing-covered payload |
| Inner system (11–12) | A Rust lander, a Vesper aerobraker, an ion probe, a nuclear tug |
| Crew (13) | A three-seat Lumen mission with supplies |
| Reusability (15) | A fly-back booster and its expendable twin |
| ISRU (16) | A lander that refuels on the surface |

**2. Reference missions, one or more per era:** reach space and return; orbit and return; Lumen flyby, landing and return (all exist); rendezvous and dock; a relay network; a shielded re-entry from Lumen; Rust landing and return; a crewed mission beyond Lumen; five flights of one booster; a mission refuelled away from Cradle.

**3. Expected costs, rewards and rates.** Each milestone plan carries a table like the one in `docs/archive/milestone-2.md` (flight, result, funds and science after it), produced by the scripted career, extended to its new content. A change in any existing row is a balance change and is reported, not absorbed.

**4. Underpowered and overpowered parts.** Two automatic checks per part class: the "wins somewhere, not everywhere" comparison above for engines; and a "remove it" test, in which the reference missions are attempted without the part, to show whether it is needed, helpful or pointless.

**5. Exploits and unintended strategies.** A written list that grows, each with a test where one is possible:

- The funds floor cannot be turned into spendable money (a test exists).
- Each launchpad's best rocket cannot reach the next gate early (tests exist for 2.7 t and 4.5 t; 3b adds 9 t with boosters).
- Recovery never refunds more than was paid.
- Sponsorship income per minute stays below a first-time milestone's.
- Crossfeed flows inward only, so boosters cannot drain the core (a rule; a test exists per `docs/archive/milestone-3.md`).
- Rails warp cannot be used to skip drag or heat (refused in air today; keep it so).
- Production and life support advance correctly over one very large warp step.
- Instruments alone cannot buy out the tree (8).
- RCS is never a better engine than an engine (7).

**6. Play by hand.** Automatic tests show a game is possible and that no number is absurd. They do not show that it is fun, fair or readable. Each milestone ends with a short script for the user: what to fly, and three or four things to note (how many flights a gate took, whether money or science ran short, what felt unfair). A milestone whose balance depends on feel is not called balanced until that has been done; until then its values are marked "starting values", as the milestone files already do.

**How values are calibrated:** hand estimate → scripted flight or career → adjust the data file → scripted check passes with a stated margin → hand play → adjust again. The margin and the result are written in the milestone file.

**Changes to established balance** are never made to let a new feature pass. If a new feature cannot be added without changing a golden record, the scripted mission or the scripted career, the plan stops and asks.

---

## 7. Completeness tables

### Every line of `docs/design-status.md` not marked built

| Section | Item | Where |
|---|---|---|
| §1 | Deep systems (heat, crew, resources) | 10, 13, 16 |
| §1 | Each era changes the game | 7–16 |
| §1 | Infrastructure builds up | 7 (docking, refuelling), 9 (relays), 16 (depots) |
| §2 | Surface-mounted small parts | 8 (instruments), 9 (power, antennas) |
| §2 | Tank diameters to the agreed 5 m cap | 12, as career data, with a balance check |
| §2 | Procedural fairings and heat shields | 10 |
| §2 | Flight drawing of side parts | 3b |
| §2 | Struts | 10 |
| §2 | Docking ports | 7 |
| §2 | Fairings, cargo bays | 10 |
| §2 | Fuel flow map drawn on the rocket | 5 |
| §2 | Structural load preview | 10 |
| §2 | Part count limits | 14 |
| §2 | Part damage: stress and heat tolerances, joint loads | 10 |
| §3 | Elliptical planet orbits, retrograde moons | 11 |
| §3 | Temperature profile | 10 |
| §3 | Mach effects, Q bar, part failure | 10 |
| §3 | Thermal: part temperature, re-entry heating, engine heat | 10; radiators and waste heat in 12 |
| §3 | Plasma blackout (cosmetic) | 6 (glow), 10 (notice) |
| §3 | Realism toggles: limited ignitions, spool-up | 17. (The line also lists gimbal, which is deferred, and boil-off, which was cut: see part 9) |
| §3 | RCS | 7 |
| §3 | Radial and target SAS modes | 7 |
| §3 | Gimbal | Deferred (below) |
| §3 | Autopilots | Deferred (below); readouts in 4 |
| §4 | Gravity-assist previews | 12 |
| §4 | Transfer window planner | 12 |
| §4 | Aerobraking and aerocapture predictions | 12 |
| §4 | Comm network overlay | 9 |
| §4 | System map scale | 11 |
| §5 | Halcyon, Ember, Vesper, Pip, Rust and moons | 11 |
| §5 | The Shards and Hearth | Optional; decided when 11 is planned |
| §5 | Titanus, Aster, outer reaches | Not planned (decided) |
| §6 | Reputation | 14 |
| §6 | Offered and generated contracts | 14 |
| §6 | Facilities: VAB limits, R&D, deep-space network | 14 |
| §6 | Astronaut complex | 13 |
| §6 | Crew | 13 |
| §6 | Life support | 13 |
| §6 | Experiments, biomes, sample bonus | 8 |
| §7 | Reliability and prototypes | 17 |
| §8 | ISRU and depots | 16 |
| §9 | The full tree, breakthrough nodes | A few nodes per milestone; settled in 18 |
| §10 | Sandbox physics toggles | Decided: none. Proposal D reopens it (decision 6) |
| §10 | Science mode | 8 |
| §10 | Hardcore, Challenges | 17 |
| §11 | Computed joint loads | 10 |
| §11 | Burn under warp | Cut (decided) |
| §12 | A new main constraint each era | 10 (heat), 12 (time), 14–15 (cost) |
| §14 | Astronaut complex and contracts screens | 13, 14 |

### In `DESIGN.md` but with no line in `docs/design-status.md`

Found by reading `DESIGN.md`'s era lists against the status file.

| Item (`DESIGN.md`) | Where |
|---|---|
| Electricity: batteries, solar cells and arrays, fuel cells (Eras 1–2) | 9 |
| RTGs, fission reactors, radiators (Era 4) | 12 |
| Probes and "first satellites" (Era 1) | 9 |
| Solid motors, black powder motors (Era 0) | 10 |
| Drogue chute (Era 0) | 10 |
| Interstages (Era 1) | 10 (the part); 6 (the engine shroud drawing) |
| Science instruments: barometer, thermometer, camera, Geiger counter, magnetometer, seismometer, mapping camera, surface samples | 8 |
| The flyby science situation (§6) | 8 |
| 1-crew and 3-crew capsules, lander cans, EVA suits, long-duration modules | 13 |
| Milestones: first crewed flight, first spacewalk, return a surface sample, land a booster, fly a reusable vehicle 5 times, land on Rust, crewed mission beyond Lumen | 13, 13, 8, 15, 15, 11, 13 |
| Era 3 engines (methalox, aerospike), heat tiles, steel tanks, recovery and refurbishment | 15 |
| Nuclear thermal, ion and Hall thrusters, resistojets | 12 |
| Inflatable heat shields, aerocapture | 12 |
| Deep-space relays | 9 (relays), 14 (the network facility) |
| Atmospheric probes | 8 and 9 give this for free: a probe with instruments in the air |
| Rovers (Era 4) | Deferred (below) |
| Radiation dose, radiation shelters (§6, Era 4) | Deferred (below) |
| Crew fatigue (§6) | 13 |
| Flight computers, rendezvous radar, radio guidance, gyroscopes, telemetry (Eras 1–3) | Names for tech nodes that unlock things built elsewhere: SAS modes and node tools (exist), target readouts (7), the flight report (10) |
| Rust's dust storms, sunlight falling with distance | 11 |
| Δv for "any chosen planet's atmosphere" in the engineer's panel (§2) | 11 (the body selector gains the planets) |
| Packaging as a desktop app (§11) | Decided in 18 |

### Deferred, with the reason and when to look again

| Item | Reason | Look again when |
|---|---|---|
| Gimbal and vernier engines | A second source of turning on top of the control torque (decided 2026-11-14) | Hand check 11 shows lopsided rockets cannot be held |
| Autopilots (ascent, braking burn, docking), including Era 3's "suicide burn autopilot" and "autonomous landing" | They fly what the player is meant to understand; readouts first (decided) | The readouts exist (4) and booster landing has been flown by hand (15) |
| Burning under rails warp | Needs a third way of moving a vessel (decided) | Ion burns at physics warp feel bad (12) |
| Rovers | Need terrain and wheels; bodies are smooth circles | After 16, if surface play wants more |
| Terrain | Nothing planned needs it | With rovers |
| Radiation dose and shelters | The radiation belts are at Titanus, which is not planned; no other source exists | A source of radiation is designed (for example, time beyond Cradle's sphere) |
| The Shards and Hearth | Optional (decided) | Planning 11 and 16 |
| Manual drain priorities per tank | The automatic order covers the common cases | Hand checks 9–11 show it frustrates |
| Player-made parts and planets | Needs loading, validation messages and trust rules | After 18 |
| Hull-to-hull collision between vessels | Docking needs only ports to meet | Planning 7 (decision 16) |
| More than one maneuver node per vessel | Decided as one in Milestone 1 | Planning 12 (decision 10) |
| Titanus, Aster, the outer reaches; Eras 5–12; several propellants; boil-off; signal delay; the splashed situation; wings and lift; N-body | Cut or not planned (decided) | Not scheduled |

---

## 8. Hand checks

**Documented:** 13 checks wait in `docs/handoff.md`, covering all of Milestones 1–3. None is recorded as done. **Not known:** whether the user has in fact played since; the brief for this session describes things seen in play. **Nothing has been ticked on that guess.** Decision 2 asks.

Expected growth if nothing is checked: 13 now → about 16 after 3b → 22 after Milestone 4 → 25 after 5 → 28 after 6 → 33 after 7.

Where the pile becomes a real risk:

1. **Before Visual effects (Milestone 6): hand check 2, the frame rate on the MacBook Air.** It has never been measured. Effects and faster physics warp both spend frame time.
2. **Before the tuning step of Rendezvous and docking (Milestone 7): hand checks 1, 11 and 12** (the mission by hand, flying boosters, landing on legs). Docking is tuned by feel on top of steering and throttle that have themselves only been flown by scripts. If steering or throttle later changes, docking is tuned twice.
3. **Before Science depth (Milestone 8) changes career rewards: hand check 8, a career by hand.** The current science and funds numbers have never been played; changing them first means never learning whether the originals worked.
4. **Before Atmosphere, heat and structure (Milestone 10): everything up to it.** This is the milestone that changes existing flights on purpose. Re-tuning it against a game nobody has played is guesswork twice over.

Milestones 3b, 4, 5 and 6 are the safest to build while checks wait: none depends on tuned flight feel, and a session can look at each in the browser. That is one reason they come first. A session's look is not a hand check: it cannot judge feel, sound, or the reference machine.

---

## 9. Decisions needed, and documentation issues

### Decisions for the user

Each with a recommendation. **Decided on 2026-11-14: 1, 3, 4, 5, 6, 12, 13 and 17** (see "Decisions taken" at the top; decision 5 went against the recommendation: the user chose image sprites). **Decided later: 7 and 15** (Milestone 8 plan, 2026-11-20), **8** (American spelling, 2026-11-14), **9** (yes, Milestone 10, 2026-11-20) and **10** (a chain of nodes, Milestone 7a, 2026-11-15); see `docs/decisions.md`. **Still open: 2, 11, 14, 16**, plus where sprite art comes from.

1. **The order in part 1.** Recommended as written. The one open slot is Visual effects (Milestone 6): before docking as proposed, or after it.
2. **Which hand checks have been done?** So the list in `docs/handoff.md` can be made true and the risks in part 8 re-judged.
3. **Milestone 3b** (`docs/archive/milestone-3b.md`). Recommended: approve and build first.
4. **Faster physics warp (proposal C).** Recommended: more fixed steps per frame, the top level set by measurement, engines off above 4×, automatic drop near the ground.
5. **Sprites and the "no asset files" rule.** Recommended: keep the rule for now; generate richer part textures in code in Milestone 6; decide on image files after seeing that.
6. **Rules per save, and failures outside Hardcore (proposal D).** Recommended: Hardcore becomes a preset; failures are off in other presets but available under Custom; "no physics toggles" is reworded to "rules are chosen at creation". Sandbox aids limited to endless propellant, no crash damage, no heat damage.
7. **Science mode's launchpad gate.** Recommended: launchpad levels open with milestones in Science mode.
8. **Spelling.** "programme" → "program" is placed in Milestone 4. The game's text also uses "centre" and "colour". Recommended: change all user-facing text to American spelling in the same step, so it is consistent; leave the documents as they are.
9. **Should a Lumen return need a heat shield?** Open since the approved plan (part 10). Needed before Milestone 10 is planned, not now.
10. **More than one maneuver node per vessel.** Recommended: keep one through Milestone 4; allow several when Milestone 12 is planned, because an interplanetary flight is three burns.
11. **Comms and control.** Recommended: a lost link never stops the player controlling a probe; it stops transmission and fails relay contracts.
12. **New additions from part 5:** the upcoming-events list (item 2), in-flight Δv (6), propellant pumping (7), action groups (9), the escape system (10), the flight record in every mode (11), the mission Δv budget (16), the flight report (17). Recommended: yes to 2, 6, 7, 16 and 17; the others when their milestone is planned.
13. **The definition of "2.5D"** in part 4. Recommended: as written.
14. **Corrections to `docs/design-status.md` and `DESIGN.md`** listed below. Neither file was changed. Recommended: allow the stale lines to be fixed.
15. **Experiments change career science income (Milestone 8).** A balance change to approve when that milestone is planned.
16. **Vessels colliding hull to hull.** Recommended: no; only docking ports meet.
17. **Reusability's place:** after the Era 4 milestones as proposed, or straight after heat so the eras arrive in order.

### Documentation issues found

Reported, not silently resolved. Only the first was fixed, because `docs/handoff.md` was to be updated anyway.

1. **Save format version.** `CLAUDE.md` and the state section of `docs/handoff.md` say 6. The conventions section of `docs/handoff.md` said "now 5" (**fixed**). `docs/design-status.md` §13 still says "now version 5" (**not changed**).
2. **How the builder places parts.** `docs/archive/milestone-1.md` step 8: "drag to stack with snapping". `docs/handoff.md` hand check 8: "click parts to add them at the bottom". Hand check 9: side parts are dragged. Proposal B describes click-to-stack. Not checked in code; Milestone 5's size is uncertain because of it.
3. **`CLAUDE.md`'s "Current milestone"** told the next session to review the code, following `docs/next-session-prompt.md`. This session was told not to. **The code review has not been done**; the pointer was updated to say so.
4. **`DESIGN.md` §9, Era 3** still lists "Propulsive landing (suicide burn autopilot)" and "autonomous landing", while §3 says autopilots are deferred.
5. **`DESIGN.md` §11** lists boil-off under warp catch-up, while §8 says nothing boils off.
6. **`docs/design-status.md` §3** lists gimbal and boil-off among realism toggles "not built"; gimbal is deferred and boil-off was cut.
7. **`DESIGN.md` §3** calls limited ignitions and spool-up "realism toggles (on by default in Hardcore)", which implies they can be switched elsewhere; `CLAUDE.md` says there are no physics toggles and reliability is Hardcore only. Proposal D would settle this (decision 6).
8. **`docs/design-status.md` has no line for electricity** (batteries to reactors), probes, solid motors, the drogue, instruments, rovers, radiation or the flyby situation, all of which are in `DESIGN.md`. The second table in part 7 lists them.
9. **`DESIGN.md` §6 radiation dose** has no source in the planned system: the radiation belts are at Titanus, which is not planned.
10. **`DESIGN.md` Era 4 "rovers"** has no supporting system anywhere (no terrain, no wheels).
11. **The fuel flow view.** `docs/archive/milestone-3.md` step 7 says a fuel flow for a selected engine was built; `docs/design-status.md` says a fuel flow *map drawn on the rocket* is not. Read together they agree (a list exists, a drawing does not), but the wording invites confusion.
12. **Milestone numbers.** `CLAUDE.md` and `docs/archive/milestone-3.md` call docking "Milestone 4" and heat "Milestone 5". Under this proposal those become 7 and 10. The old references were left alone; the table in part 1 maps them.

### What this session could not verify

- Anything about the code. Every statement about what exists comes from the documents.
- The installed PixiJS version, and so the exact names of its particle and tiling features.
- Whether the flight HUD already shows Δv left in the stage.
- How many trajectory patches the map predicts, which sets how much work gravity-assist previews are.
- Full pages of the KSP wiki and the Spaceflight Simulator wiki (both refused automated reads). Not verified at all: Spaceflight Simulator's docking behaviour, fuel transfer, astronauts, its warp levels and its build screen; KSP's full list of advanced difficulty options, and that KSP allows several maneuver nodes.

---

## 10. History: the order approved on 2026-11-14

Kept as it was written. **This is the order in force until the proposal above is approved.** `CLAUDE.md` refers to the review below.

> **Approved by the user on 2026-11-14:** the order, the Milestone 3 plan (with deployable legs) and every recommendation in the DESIGN.md review. The agreed cuts are recorded in `CLAUDE.md` and `DESIGN.md`. Detailed plans are written one milestone at a time: only Milestone 3 has one (`docs/archive/milestone-3.md`).

### Order

| Milestone | Theme | Main additions | Changes existing balance? |
|---|---|---|---|
| 3 | Rocket design depth | Side attachment, mirror symmetry, radial decouplers, several engines, crossfeed and drain order, editable staging, landing legs, CoM/CoT markers | No: stack-only rockets fly bit-for-bit as before |
| 4 | Rendezvous and docking | Targets, target SAS modes, relative readouts, vessel-to-vessel closest approach, RCS, docking ports, refuelling | No: only adds |
| 5 | Heat and structure | Temperature profiles, Mach, dynamic pressure, joint loads, struts, re-entry heating, heat shields | Yes, deliberately: needs the user's hands first |
| 6 | Interplanetary | Halcyon as the root, inner planets, elliptical orbits, system map, faster warp, transfer window planner, aerocapture | Adds; the Cradle–Lumen game is untouched |

**This keeps the user's suggested order, with one change: struts move from Milestone 3 to Milestone 5.** A vessel is one rigid body and joint loads are not computed until Milestone 5, so a strut built earlier would do nothing.

Why this order:

- **Design depth first.** Docking needs the attachment tree with side nodes, several engines, crossfeed (for refuelling) and two-dimensional mass properties (a docked pair is lopsided). Structure needs side boosters to have loads worth computing.
- **Docking before heat.** Docking only adds things, so it cannot break the scripted mission or career while the user is unable to play. Heat necessarily changes every existing re-entry (the scripted Lumen return comes in at 3.3 km/s with no shield), which is exactly the flight feel and balance the user asked not to change yet.
- **Heat before interplanetary.** Interplanetary returns are faster than a Lumen return, and aerocapture needs the heat model.
- Considered and rejected: heat and structure before docking, so struts arrive sooner and everything is script-testable. It loses because it changes balance while nobody can play.

Risk across all four: **hand-check debt.** Every milestone adds checks only a person can do. Docking in particular depends on feel (RCS, approach speeds of a few tenths of a metre per second) and cannot be tuned well by scripts. The user's hand checks for Milestones 1–3 should ideally happen before Milestone 4's tuning step.

### Milestone 3: Rocket design depth

Planned in detail in `docs/archive/milestone-3.md` (approved). In short: side attachment at any height on tanks and the capsule, mirror symmetry on by default (one-sided parts allowed with it off), a radial decoupler with an inward-only crossfeed switch, several engines with thrust torque when off-centre, feed pools with an automatic drain order (tanks dropped soonest drain first), staging stored in the design and editable, landing legs that deploy and retract (G), touch first and widen the tilt limit, a nose cone, and an engineer's panel with burn-segment Δv, TWR on a chosen body, CoM/CoT markers, an off-centre warning and a fuel flow view. Two career tech nodes, gated so nothing before a first orbit changes.

### Milestone 4: Rendezvous and docking

- **Targets:** pick a vessel or body as the target, from the map or the tracking list.
- **SAS:** target and anti-target modes, plus radial in and out (`DESIGN.md` §3).
- **Readouts:** distance, relative speed and closing rate; the closest approach between two vessels on the map, from the shared prediction code.
- **RCS:** small thrusters for translation (new key bindings), burning the main propellant rather than a second resource (see the DESIGN.md review, item 11).
- **Docking ports:** stack and side variants. Two ports that meet within a capture distance, speed and angle join the vessels into one, merging the attachment trees. Undocking splits them again.
- **Several capsules in one vessel,** and choosing which one controls it.
- **Refuelling** through docked ports, using Milestone 3's feed rules.
- **Career:** a docking tech node and a "First docking" milestone.
- **Save format:** blueprints with several capsules, the target and the docking state.
- **Needs the advisor:** vessel-to-vessel contact is new physics, and merging vessels changes the save.

### Milestone 5: Heat and structure

- **Atmosphere:** a temperature profile per body, giving the speed of sound.
- **Mach and Q:** Mach number, a transonic drag rise, and a dynamic pressure (Q) readout with max Q.
- **Joint loads:** each step, the force each joint must carry to move what hangs beyond it with the vessel. A joint over its limit breaks and the vessel splits there.
- **Struts** join two columns and raise the limits of the joints between them.
- **Heat:** re-entry heating ∝ v³√ρ on the face meeting the air, part temperatures with simple conduction to neighbours and radiation to space, and parts lost above their limit.
- **Heat shields:** procedural diameter, an ablator that wears away.
- **Engineer's panel:** a load preview at a stated reference condition (full thrust at sea level, plus drag at a stated speed and height), not "at the expected max Q".
- **Warp catch-up:** a part on rails cools straight to equilibrium.
- **A user decision is needed before planning:** should a Lumen return (3.3 km/s) need a heat shield? If yes, the scripted Lumen return in `progression.test.ts` gains a shield. That is a deliberate balance change, and it is the reason this milestone waits for the user's hands. If no, heat only matters for steep dives and interplanetary speeds.
- **Constraint:** existing ascents must not overheat or break their joints.

### Milestone 6: Interplanetary

- **Halcyon becomes the root body,** with Cradle on an orbit around it. Vessels near Cradle keep Cradle-relative coordinates, so existing saves continue. The code's "Cradle is the root" assumptions must be found first.
- **Inner system only:** Ember, Vesper, and Rust with its moons. Optionally the Shards and Hearth. See the DESIGN.md review, item 12.
- **Orbits:** elliptical planet orbits; a system scale on the map.
- **Warp:** rails levels up to about 1,000,000×. A transfer to Rust is about 80 game days, which is about 70 s of real time at 100,000×.
- **Planning:** a transfer window planner (a porkchop plot of departure date against flight time, coloured by Δv), and aerocapture and aerobraking predictions using Milestone 5's heat.
- **Career:** Era 4 propulsion (nuclear thermal), tech nodes, and milestones such as "Land on Rust".
- **Probably two milestones,** "the system" and "the planner and career", once planned in detail.
- **Needs the advisor throughout:** the root body, the event finder across planets, and save migration.

### Later, not scheduled

Crew and EVA; reputation and generated contracts; surface-mounted parts and science experiments with biomes; comms by range and line of sight; ISRU and depots; reusability and booster fly-back; Hardcore reliability; Titanus, Aster and the outer reaches; fairings and cargo bays; manual drain priorities.

### DESIGN.md review: what is unrealistic or contradicts what is built

Each item names a line of `DESIGN.md`, the fact it runs into, and a recommendation. **The user agreed to every recommendation on 2026-11-14**; they are recorded in `CLAUDE.md`'s design decisions and `DESIGN.md` was edited to match.

1. **Tank sizes up to 10 m** (§2: "0.5 m to 10 m"; Era 2: "larger diameters (up to 10 m)").
   - Built: tanks are 0.6–2.5 m wide, and the largest launchpad takes 100 t.
   - A 10 m × 10 m tank holds about 785 t of propellant, nearly eight times what any launchpad allows.
   - **Recommend:** cap diameters at 5 m and tie the cap to the launchpad levels.
2. **Drag from nose shape (cone, ogive, blunt)** (§3 Atmosphere).
   - Built: drag comes from per-part `topCd` and `bottomCd` and the rings each part adds.
   - **Recommend:** reword to "per-part drag coefficients", and add shape through parts: the nose cone proposed in Milestone 3.
3. **Gimbal and vernier engines** (§3 Control; realism toggles: "gimbal range").
   - Built: there is no thrust torque, and all steering is one control torque held between 0.1 and 1.0 rad/s².
   - Gimbal would add a second, overlapping source of turning.
   - **Recommend:** defer. Revisit only if lopsided Milestone 3 rockets feel uncontrollable.
4. **Structural load preview "for the expected Max Q"** (§2 engineer's panel).
   - Max Q depends on how the rocket is flown, so the builder cannot know it.
   - Joint loads in a rigid, lift-free model are mostly along the axis. Only side boosters make them interesting, which is why structure follows Milestone 3.
   - **Recommend:** preview at a stated reference condition; show live load margins in flight.
5. **Ion engines' "burns run during timewarp"** (§9 Era 4; §11 "burn under warp").
   - `CLAUDE.md`: rails warp is "only allowed with no thrust", and physics warp stops at 4×.
   - A thrusting warp needs a third propagation mode with its own event handling.
   - **Recommend:** cut "burn under warp". Tune ion engines (fun before realism) so their burns take minutes at 4× physics warp. Revisit only if that feels bad.
6. **Booster fly-back: "jump back to the moment of separation"** (§9 Era 3).
   - The world has one deterministic timeline, and rewinding means re-simulating from a snapshot.
   - It is feasible only because vessels never interact: the booster's flight could be flown from a snapshot and its outcome (recovered or lost, and what it pays) merged back.
   - Career events and science would need time-ordering rules.
   - **Recommend:** keep for Era 3 but mark it high-risk; it needs its own design pass. Not in the next four milestones.
7. **"Splashed" science situation** (§6 Science).
   - No body has oceans, and the sim has no water.
   - **Recommend:** cut "splashed" unless oceans are added.
8. **100–130 tech nodes across eight branches** (§9).
   - Built: nine nodes over about ten parts. 100+ nodes would need several times the parts the plans contain.
   - **Recommend:** aim for 30–45 nodes over Eras 0–4, in fewer branches, each node unlocking something that changes play.
9. **Signal delay** (§4 comm overlay; Era 4 "★Signal delay").
   - At 1/10 scale, light time to the inner planets is tens of seconds to about two minutes.
   - It applies only to data, and transmitted science is credited at once. Under rails warp the delay passes in a blink.
   - **Recommend:** cut signal delay. If comms are built, make them range and line of sight only.
10. **Plasma blackout** (§3 Thermal).
    - It "cuts data transmission", which has no gameplay effect for the reasons in item 9.
    - **Recommend:** cosmetic only (a HUD notice and a visual).
11. **Boil-off and named propellants** (§3 realism toggles; §8: "LH₂/LOX", "methalox"; Era 1 "hypergolics").
    - The game has one propellant (1,000 kg/m³) everywhere.
    - Several propellants would touch tanks, engines, feed rules, costs and the career at once.
    - **Recommend:** keep one generic propellant. ISRU makes "propellant", RCS burns it, and boil-off is cut. Engines differ by Isp and thrust, not by fuel.
12. **The full home system** (§5).
    - At 1/10 size with real surface gravity, orbital periods come out at about a third of real: Cradle's year is about 116 days.
    - A transfer to an ice giant like Aster takes about 9.5 game years, which is 50 minutes of real time even at 100,000× warp.
    - Titanus and Aster also outrun Era 4 propulsion.
    - **Recommend:** Milestone 6 builds the inner system only (Ember, Vesper, Rust and moons, optionally the Shards). Defer Titanus, Aster, comets and the outer reaches to "if ever". Halcyon's "solar power" hook waits for a power system.
13. **Autopilots: ascent, suicide burn, docking** (§3 Control).
    - These fly the parts that the "numbers are the gameplay" pillar wants the player to understand.
    - **Recommend:** defer. Prefer readouts first: time to impact, and the suicide-burn start.
14. **Sandbox "physics toggles"** (§10).
    - `CLAUDE.md` made the realism features Hardcore-only, and none exist.
    - **Recommend:** reword Sandbox to "everything unlocked, no money".
15. **"Infrastructure builds up" pillar** (§1).
    - It rests on depots, relays and ISRU, all deferred.
    - Docking and refuelling (Milestone 4) are its first real step.
    - **Note:** the pillar is not met within the next four milestones.
16. **Era 3, reusability, is not in the next four milestones,** although "each era changes the game" (§1).
    - The roadmap goes from Era 2 features (legs, docking) to Era 4 (interplanetary).
    - **Note** this as a deliberate skip; reusability (with item 6) can follow Milestone 6.
