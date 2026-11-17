# CLAUDE.md — Delta Horizon

A 2D rocketry sandbox for desktop: a side-view builder in the style of Spaceflight Simulator, with KSP-level numbers underneath. The full vision is in `DESIGN.md`. **Treat DESIGN.md as the long-term vision, not a task list.** Only build what the current milestone below asks for.

**Where DESIGN.md and this file disagree, this file wins.** The "Design decisions" section below lists every change we have made to the original vision. DESIGN.md was rewritten to match on 2026-11-11.

## Stack

- TypeScript (strict mode) + Vite
- PixiJS for rendering (2D)
- Vitest for tests
- Zod for data schema validation
- Plain DOM/CSS for the HUD and panels (no UI framework)
- Web Audio API for sound, synthesized in code
- Graphics are drawn in code with PixiJS. Parts may also use image sprites once the part-sprites milestone is built (user decision, 2026-11-14, replacing "no asset files"). Audio stays synthesized: there are no audio files
- No game engine and no physics library: the orbital and flight physics are our own code.
- Target: desktop browser, keyboard and mouse. The reference machine is an M5 MacBook Air. No touch or mobile support.

## Commands

<!-- Claude: fill these in once the project is scaffolded -->
- `npm install`: install the packages (once, after cloning)
- `npm run dev`: start the dev server at http://localhost:5173 (press Ctrl+C to stop it)
- `npm test`: run all tests once
- `npm run test:watch`: re-run tests as files change
- `npm run typecheck`: type-check without building
- `npm run build`: type-check, then make the production build in `dist/`
- `npm run preview`: serve the production build locally
- `npm run golden:update`: re-record the golden regression files (only when a change to flight is meant). It does not cover the Milestone 4 warp records (`goldenWarp.test.ts`), which are re-recorded on their own: `UPDATE_GOLDEN=1 npx vitest run src/sim/world/goldenWarp.test.ts`
- `npm run bench:warp`: time a warp tick at 1, 4, 8 and 16 steps per tick on busy scenes (not part of `npm test`)

`.claude/launch.json` has a `dev` entry, so a session can open the game in its browser pane.

## Design rules

- **Gameplay and fun come before realism.** Use the real formulas (rocket equation, vis-viva, drag), but tune constants, part stats and body sizes for play. When a realistic value makes the game worse, change the value.
- **The numbers are still the gameplay.** Whatever values we choose, the readouts must be consistent with what the sim actually does.

## Architecture rules

- **Simulation and rendering are separate.** Physics/sim code never imports PixiJS or touches the DOM. The renderer reads sim state and draws it.
- **Fixed physics timestep.** The sim advances in fixed 60 Hz steps, independent of frame rate. Rendering interpolates between steps.
- **Data-driven content.** Parts, planets and (later) tech nodes are defined in JSON files under `data/`, validated against a schema on load. No hard-coded part stats in game logic. Gameplay constants (drag coefficient, touchdown limits, warp levels and so on) live in `data/tuning.json`.
- **The sim emits events.** Each step returns a list of events (stage separated, landed, destroyed, entered a sphere of influence). Messages, audio and the tutorial react to these; the sim knows nothing about them.
- **Input goes through a bindings table.** Keys map to named actions, and actions become sim commands, so every control can be rebound.
- **Two orbit modes, cleanly switched.** *Physics mode:* RK4 at the fixed step, for the active vessel (and debris near it) at 1–16× warp (more steps per tick, never a larger step; engines only up to 4×). *Rails mode:* analytic Kepler propagation, for bodies always, for every other vessel, and for the active vessel during rails warp (only allowed with no thrust, above the atmosphere, not in ground contact).
- **A rails orbit is a state vector at an epoch** (`r0`, `v0`, `t0`, parent body), propagated with universal variables so ellipses, hyperbolas and near-circular orbits share one code path. Classical elements (a, e, Ap, Pe) are derived for display only. Physics → rails stores the state bit-for-bit; rails → physics evaluates the orbit at the current time.
- **Patched conics, for the whole game.** Each vessel orbits exactly one body at a time. Sphere-of-influence transitions recompute the orbit relative to the new body. There is no N-body mode.
- **One event finder.** Rails warp and map trajectory prediction use the same "next event" code (SOI exit, SOI entry, atmosphere entry, surface impact). Rails warp also stops before the maneuver node's burn and at a "warp to" target, compared with the finder's events in one place (`railsTick`). Warp never steps past an event.
- **A vessel is one rigid body** with state (x, y, θ) and their rates. No per-part joints or flex. Part breakage (later) comes from computed joint loads, not simulated springs.
- **Every time-dependent system defines its warp catch-up.** Anything that changes over time (later: heat, boil-off, life support) must say how it advances across a large rails-warp step before it is built.
- **The sim is deterministic and its state is plain serializable data.** Player input reaches the sim only as commands (throttle, steer, stage, SAS mode, warp).
- **Blueprints are part instances with `attachedTo` links**, so in-plane side attachment and surface mounts can be added without changing the format.
- **Saves are versioned JSON.** Serialising, validating and migrating saves and designs is pure code in `src/sim/save/`. Browser storage (IndexedDB) and file export/import live in `src/app/storage/`. Every format change bumps the version and adds a migration plus a fixture of the old version.
- **The loop tolerates gaps.** The game pauses when its tab is hidden, and the main loop caps how much time it will catch up after a long frame.
- **Keep modules small and focused.** Prefer many small files over a few huge ones.

## Folder layout

```
data/            bodies.json, parts.json, tuning.json, starter-rocket.json
docs/            roadmap, milestone plans, handoff notes for a new session
src/sim/         pure TypeScript, no PixiJS or DOM
  math/          vec2, angles, root finding
  data/          Zod schemas, catalog loading
  bodies/        body state at time t, atmosphere, SOI
  orbit/         Kepler propagation, elements, events, patches, maneuver nodes
  vessel/        blueprint, assembly, mass properties, staging, Δv
  flight/        forces, RK4, attitude, SAS, ground contact
  world/         world state, fixed step, rails warp, commands
  save/          save and design formats, validation, migrations
  testing/       test support only (reads the real data files); sim code never imports it
src/render/      PixiJS: floating-origin camera, flight, map and builder views
src/ui/          DOM HUD, menus, settings, tutorial and panels
src/audio/       Web Audio sound effects and music
src/app/         main loop, scenes, bindings, input → commands
  storage/       IndexedDB, settings, file export and import
```

Tests sit next to the code as `*.test.ts`.

## Physics conventions

- **SI units everywhere** in the sim: meters, kilograms, seconds, newtons, kelvin, radians. Convert only for display (km, km/s, °C, etc.).
- **World positions are float64** (plain JS numbers) and relative to the parent body. Never store world positions in Float32Array or pass them to the GPU directly.
- **Floating origin:** render everything relative to the camera / active vessel, so values sent to PixiJS stay small.
- **Sim coordinates are y-up, angles counter-clockwise from +x.** The renderer flips y for the screen. Do not mix the two conventions in sim code.
- **Frames:** vessel state is relative to its parent body's centre, in non-rotating axes. Body rotation only affects the surface, landed vessels and the atmosphere's velocity.
- **Scale:** the system is about 1/10 real size with real surface gravity (low Cradle orbit is roughly 2.4 km/s). Body values live in `data/bodies.json`.
- **Bodies rotate.** A landed vessel moves with the surface, and drag uses velocity relative to the rotating atmosphere.
- **Parts are solids of revolution.** Motion is 2D, but mass, volume and drag area are computed in 3D from diameter and length (area = π d²/4).
- **Engine Isp depends on ambient pressure.** This is core, not a toggle. Engines carry a vacuum and a sea-level Isp.
- **No lift.** There are no wings, fins or grid fins, so aerodynamics is drag only.
- Name variables with units when ambiguous: `altitudeM`, `massKg`, `ispS`, `thrustN`.

## Testing

Physics code needs unit tests. At minimum:

- Rocket equation: Δv matches $\Delta v = I_{sp}\, g_0 \ln\!\left(\frac{m_0}{m_f}\right)$ for a known stage.
- Burn: a zero-gravity burn integrated in physics mode reaches the rocket-equation Δv.
- Orbits: specific orbital energy $\varepsilon = \frac{v^2}{2} - \frac{\mu}{r}$ stays constant (within tolerance) over many orbits with no thrust.
- Vis-viva: speed at any point satisfies $v^2 = \mu\left(\frac{2}{r} - \frac{1}{a}\right)$.
- Hyperbolic orbits: propagation and vis-viva hold for e > 1.
- Rails ↔ physics switching: position and velocity match before and after the switch.
- SOI transitions: a craft leaving one body and entering another has continuous position and velocity.
- Prediction matches flight: the map's predicted patches agree with where rails warp actually takes the vessel.
- Boundary: nothing under `src/sim/` imports PixiJS or references `document` or `window`.
- Saves: saving then loading gives an identical world, and the sim continues bit-for-bit the same from a loaded state as from the original. Old-version fixtures migrate.

Run `npm test` before declaring any physics change done.

## Workflow

- **Plan before big changes.** For anything touching more than a few files, describe the plan first and wait for approval.
- **Approved milestone plans are followed step by step** without asking again. Tick each step in its status list when it is done. Ask only when you need to deviate from it.
- **Explain setup plainly.** The user is not a command-line expert. Run setup commands yourself where you can, and give exact commands when they must run something.
- **Consult the advisor** before changing the physics core, orbit code, coordinate system or save format, and before declaring a milestone done. The advisor is the `advisor` subagent in `.claude/agents/advisor.md`, which runs on Fable: call it with the Agent tool, giving the question, the files involved and what you have tried. If it is not available in a session, say so and carry on.
- **Commit after each working feature** with a clear message. Don't commit broken builds.
- **Stay in scope.** Don't add features from later eras or later milestones. If something in DESIGN.md seems needed early, ask first.
- **Keep this file current.** When we make a decision, add it to the decisions section in one line.
- **Look at the game in the browser** after visual changes, rather than assuming it renders correctly.

## Current milestone

**Milestone 5: Builder** (`docs/milestone-5.md`) is **approved (user, 2026-11-16) and being built**: 5a and 5b are built (drag and click to carry, loose sections, parts grid, part menu, Δv budget, free placement, scalable nose cone, formats 3 and 11); gimbal is the last piece. It includes the user's builder requests of 2026-11-15 (parts stay where they are let go, no dropping to connect, dragging placed parts, snapping for tank scaling, a grid of part thumbnails, KSP's main interactions, a scalable nose cone, free placement of every part) besides the planned pick up and place and what Milestone 7 left for the builder. `docs/next-session-prompt.md` is the prompt for the session that builds it once approved. Start from it, `docs/handoff.md` (state, hand checks) and `docs/design-status.md`. Built so far:

- **Milestone 7: Rendezvous and docking** (`docs/milestone-7.md`), 7a (A0–A10) and 7b (B0–B8, with B2a/B2b and the user's B6b): targets, chained nodes, closest approach, the target and radial SAS modes, RCS blocks, pumping, upcoming events, docking ports (stack and side), collisions, capture, docked vessels as one vessel with every part working, undocking, control from here, the right-click part menu with an engine off switch, refuelling across a dock, the Docking node and First docking; save format 10.
- **Milestone 1: First flight to Lumen** (`docs/milestone-1.md`): builder, flight physics, orbits, map and maneuver nodes, several flights, space centre and tracking station, saving, the game shell, settings, audio, tutorial and hints. The user flew the mission by hand and found the frame rate fine (2026-11-14).
- **Milestone 2: Career and tech tree** (`docs/milestone-2.md`): Sandbox or Career, funds, science, milestones, a tech tree, launchpad upgrades.
- **Milestone 3: Rocket design depth** (`docs/milestone-3.md`), steps 0–7: side attachment, mirror symmetry, radial decouplers, crossfeed, several engines, stored staging, landing legs, the builder and engineer's panel for them.
- **Milestone 3b: Finish rocket design depth** (`docs/milestone-3b.md`), Milestone 3's steps 8–10: the new parts in a career (eleven tech nodes), scripted boosted, asparagus and legs flights, legs and plumes drawn in flight, the HUD's legs line and warning, booster messages, the thrust marker for a chosen stage.
- **Milestone 7a: Rendezvous and the parts** (`docs/milestone-7.md`, steps A0–A10): warp levels, save format 8, targets, chained nodes, closest approach, the new SAS modes, RCS blocks, pumping, upcoming events, docking port parts.
- **Milestone 4: Flight interface, map and time warp** (`docs/milestone-4.md`), 4a and 4b: SAS menu, atmosphere bar, Δv and braking readouts, flight report, touchdown pause; warp indicator, node panel, warp to a point (save format 7), physics warp to 16×, the Lumen transfer helper.

Each milestone file holds its plan, rules, values and status. Follow an approved milestone plan step by step without asking again; ask only to depart from it.

## Design decisions (changes to DESIGN.md)

All agreed on 2026-11-11.

**Scope**

- The game covers Eras 0–4 only. Eras 5–12 are not planned, which also removes industry, colonies, logistics routes and mega-scale structures from §8.
- Still planned: heat, Mach effects, in-plane side attachment and symmetry, surface-mounted parts, docking, the transfer window planner, comms, ISRU and depots, crew, reputation and contracts, and reliability (off unless a game's rules switch it on). Career and the tech tree exist in a first form (Milestone 2).
- The whole game shell (DESIGN.md §14) is in Milestone 1: the space centre, the tracking station and several flights at once, several named save games, settings and key rebinding, audio, the tutorial and accessibility options.

**Added**

- Saving and loading (DESIGN.md §13): save games holding the whole world and career progress, autosave, quicksave and quickload, revert, a design library, export/import, and a versioned format with migrations. Saves live in browser storage on the player's computer.
- The game shell (DESIGN.md §14): main menu, space centre, tracking station, pause menu, flight HUD, event messages, settings, audio, tutorial, pausing when the tab is hidden, and accessibility.
- Builder undo and redo, a starter rocket, and a per-engine thrust limit.
- The design library is shared by all save games.

**Removed**

- N-body mode. Patched conics are used for the whole game.
- Wings, fins, grid fins and lift, and with them spaceplanes, air-breathing jets and the runway. In a side view these surfaces would act out of the screen plane.
- Ullage.
- Spring joints and structural flex. A vessel is one rigid body; breakage comes from computed joint loads.
- The "radial depth" flag, YAML data files, historical replays, and the "fly with one thumb" goal.

**Changed**

- Platform is desktop, keyboard and mouse.
- Gameplay and fun come before realism; values may be less realistic.
- Isp versus ambient pressure is core, not a realism toggle.
- Reliability, prototype status and random part failures are off unless a game's rules switch them on. Hardcore is the preset that does; a Custom game may. (Changed 2026-11-14 from "Hardcore only".)
- The engineer's panel is togglable, not always visible.
- EVA suits and the first-spacewalk milestone move to Era 2.
- Signal delay affects data such as research transmission, never player controls.
- Builder: main parts (capsules, tanks, engines) sit only in the screen plane and have no depth. Small surface-mounted parts (science modules, power, life support) attach on top of main parts.
- Booster landing (Era 3) works by fly-back: after the main flight, the player jumps back to separation and flies the booster. High-risk: it needs its own design pass before Era 3 is planned.
- The system is about 1/10 real size with real surface gravity, and bodies rotate.

**Agreed on 2026-11-14 (review in `docs/roadmap.md`)**

- Tank diameters are capped at 5 m, raised by research and launchpad upgrades (not 10 m).
- Drag comes from per-part coefficients; shape comes from parts such as the nose cone.
- One generic propellant: no boil-off, ISRU makes "propellant", RCS burns it, engines differ by Isp and thrust only.
- No signal delay; comms (if built) are range and line of sight only. Plasma blackout is cosmetic.
- No burning under rails warp; ion engines are tuned so their burns take minutes at physics warp.
- No "splashed" science situation (no oceans).
- The tech tree aims at 30–45 nodes over Eras 0–4.
- Only the inner system is planned: Ember, Vesper, Cradle (Lumen, Pip), Rust, optionally the Shards. Titanus, Aster and the outer reaches are not planned.
- Deferred: gimbal and vernier engines, autopilots (readouts first). The structural preview uses a stated reference condition, not "the expected max Q".
- Sandbox is everything unlocked, no money. Rules are chosen when a game is created, not flipped during play. (Changed 2026-11-14 from "there are no physics toggles".)

**Recorded in case later eras return**

- He-3 can be collected in small amounts without scoops, so the fusion gate is reachable.
- Relativity follows the crew, not the player: time only runs slower while the player is focused on that ship.

## Decisions log

One line per decision, newest at the bottom. Where a later decision replaced an earlier one, the line states the current rule.

**Architecture and process**

- 2026-11-11: RK4 at 60 Hz; rails orbits as state vectors with universal-variable propagation; one shared event finder (`findNextEvent`: atmosphere entry, impact, SOI exit, SOI entry by sampled search, search horizon) for rails warp and map prediction; one rigid body per vessel; deterministic, serializable sim state; Zod schemas; DOM UI; the folder layout above.
- 2026-11-11: Design decisions above agreed after the DESIGN.md review; DESIGN.md rewritten to match, with Eras 5–12 kept in its appendix as "not planned".
- 2026-11-11, changed 2026-11-14: Audio is synthesized only. Graphics are drawn in code; image sprites for parts are allowed from the part-sprites milestone on (user decision, replacing "no asset files"). Where the images come from, and their licence, is open.
- 2026-11-12: `src/sim/` may not import PixiJS, the DOM or Node built-ins. Only `*.test.ts` files and `src/sim/testing/` may read files; the boundary test enforces this.
- 2026-11-12: `stepWorld` is a pure function and always exactly one physics step; `tickWorld` runs one loop tick at the current warp and then the career update. The warp level is one index over the physics levels, then the rails levels, held in the world state.
- 2026-11-12: A vessel's position is its centre of mass. Propellant mass is part of the RK4 state; inertia and centre of mass are recomputed once per step.
- 2026-11-12: The app draws only when its own loop says so (`autoStart: false`). The dev build exposes `window.__dh` (world, readouts, audio, dispatch, scenarios, advance). Test scenarios are builder functions in `scenarios.ts`.
- 2026-11-12: Key events with no physical key code fall back to the typed character, so virtual keyboards and automation can press punctuation keys.
- 2026-11-13: An `advisor` subagent on Fable (`.claude/agents/advisor.md`). `docs/handoff.md` records where things stand; `docs/design-status.md` records what of DESIGN.md is built.
- 2026-11-13: Scripted flights for tests use the `Pilot` in `src/sim/testing/flights.ts`, which flies with only the controls a player has. `mission.test.ts` (starter rocket to Lumen) and `progression.test.ts` (a career, including a Lumen return) are the balance checks.

**World and flight**

- 2026-11-11: Cradle spins clockwise and Lumen orbits clockwise, so "east" is to the right on screen at launch.
- 2026-11-12: Drag depends on shape and attitude (user decision): end-on drag from each part's `drag.topCd` / `bottomCd` and the rings that stick out, side-on from diameter × height, blended by cos² and sin² of the angle to the airflow. Drag only: no lift, no torque.
- 2026-11-12: A decoupler leaves with the lower half; the vessel's blueprint shrinks and the dropped half becomes its own vessel. Science records stay with the upper half.
- 2026-11-12: Rails warp stops for the active vessel at the top of an atmosphere, or 30 s before it would hit an airless body. Unattended vessels that reach either are lost.
- 2026-11-12, changed 2026-11-15: A vessel has a chain of maneuver nodes (one until Milestone 7). SAS has a maneuver mode that points along the first node's burn.
- 2026-11-12: SAS has a braking limit; new vessels start in hold mode. On touchdown, a velocity-following SAS mode switches to hold, so a landed vessel lifts off upright.
- 2026-11-13: The parachute arms when staged and opens by itself once descending below 1,000 m (`parachuteOpenBelowM`), in air and slower than its safe speed; it is torn away if it then meets air faster than that. On opening, SAS switches to surface retrograde, even in a career that has not researched that mode (user decision). 1,600 m², 600 m/s. The HUD shows why an armed parachute is waiting.
- 2026-11-13: The control torque is limited so that torque / inertia stays between 0.1 and 1.0 rad/s² (`turnAcceleration`); a vessel with no torque gets none (user decision).
- 2026-11-13: The starter rocket (`data/starter-rocket.json`, validated like any design) and Lumen's start position stay as they are: `mission.test.ts` lands with about 900 m/s to spare.

**Game shell, saves and settings**

- 2026-11-11: Saving and then the whole game shell moved into Milestone 1 at the user's request.
- 2026-11-12: The game opens at the main menu. Time stands still in the space centre and the builder, and runs in flight and the tracking station. Leaving a flight puts every flying vessel on rails with nothing active; "Revert to builder" restores the world as it was before that launch.
- 2026-11-12: Autosave on every change of place, every 180 s of play, and when the page is hidden or closed. The design open in the builder is saved on every change; named designs share the IndexedDB store. Storage tests run against `fake-indexeddb`.
- 2026-11-12: Builder operations treat the stack as a list, top first, rebuilding the blueprint with the top part as the root.
- 2026-11-13, changed 2026-11-16: The save format is at version 11 (fixtures for versions 1–10; 11 changed only the blueprints' version number, Milestone 5b B1), designs at format 3. A save holds the world and the two revert points; since version 7 the warp level is saved as kind and factor, not as its index.
- 2026-11-13: Settings live in localStorage and are read tolerantly. A colour-vision-safe palette swaps marker colours; markers also differ by shape. The interface scale in use is capped to fit the window. Map labels step aside rather than overlap.
- 2026-11-13: Audio (`src/audio/`) reacts to sim events and readouts from `game.ts`. Pausing silences flight sounds and music but not interface clicks; a hidden tab suspends the audio context. Warnings come from existing events; there is no ground-proximity alarm.
- 2026-11-13: The tutorial (`src/app/tutorial.ts`) is a pure step machine moved on by game state, not one-off events; starting it opens the starter rocket in the builder; a reload ends it. It is offered in Sandbox games only. Hint triggers are pure (`src/app/hints.ts`); hints seen are stored with the settings, and their text follows what a career has researched.

**Career (Milestone 2)**

- 2026-11-13: Milestone 2 (career and tech tree) at the user's request ("make sure the values and mechanics are balanced"). A game is Sandbox or Career (`world.career`, null in Sandbox). In the New game dialog, Enter starts a career.
- 2026-11-13: Career rules live in `src/sim/career/`, numbers in `data/career.json` and `data/tech.json`. Milestone conditions are code (Lumen by id); rewards are data. Situations are sampled once per tick for the flown vessel only.
- 2026-11-13: The launchpad mass limit (2.7, 4.5, 9, 30, 100 t) is the main gate; research limits tank diameter, not length (stacked tanks got round a length limit). Research may require milestones.
- 2026-11-13: Two new parts, a Vacuum Engine and a Lander Engine, chosen without asking the user; they are in Sandbox too.
- 2026-11-13: Recovery refunds 80% of the share of a launch the career paid itself (`fundedShare`), plus a sponsorship by the best place the capsule reached: the one repeatable income, chosen without asking the user.
- 2026-11-13: The funds floor (chosen without asking the user): a launch costing up to the floor (₣9k, rising to ₣45k with milestones) is always possible; the programme pays only the shortfall, so nothing of it can be spent on upgrades and a career can never be stuck. Launching goes through `launchDesign`.
- 2026-11-13: Return from Lumen needs a capsule that landed on Lumen. Orbit milestones need the low point at least 10 km up (`orbitMinPeriapsisM`), or above the air.
- 2026-11-13: Left out of Milestone 2: reputation, generated contracts, crew, facilities other than the launchpad, a Science-only mode, Hardcore, experiments and biomes.

**Roadmap and Milestone 3**

- 2026-11-14: Roadmap (`docs/roadmap.md`, user approved): 3 rocket design depth, 4 rendezvous and docking, 5 heat and structure, 6 interplanetary (inner system only). Struts move to Milestone 5, where joint loads give them a purpose.
- 2026-11-14: Milestone 3 approved (user): stack-only rockets fly bit-for-bit as before (golden tests first); two-dimensional mass properties with thrust torque, one-sided attachment allowed with symmetry off; crossfeed inward only through radial decouplers; the tanks dropped soonest drain first; staging stored per part in blueprint format 2 (save format 6); a nose cone; the new tech nodes need a first orbit.
- 2026-11-14: Landing legs deploy and retract (user decision, over "always out"): one `toggleLegs` key (G) for the whole vessel, 1.5 s to move, counted only when fully out, refused while landed, spawned deployed.
- 2026-11-14: The `DESIGN.md` review's recommendations were all agreed (user) and applied to `DESIGN.md`; see "Agreed on 2026-11-14" above.
- 2026-11-14: Golden regression tests (`src/sim/world/golden.test.ts`) hold what stack-only rockets did before Milestone 3, bit-for-bit, with old-format save and design fixtures written once.
- 2026-11-14: Blueprint format 2 and save format 6: staging is stored per part (`stage`), vessels carry `nextStage` and `legs` instead of `engineIgnited`; debris never burns. Stage numbers are optional in designs and every spawn auto-stages until the builder edits stages (Milestone 3 step 7). Side parts stay out of the builder palette until step 7.
- 2026-11-14: Parts are placed in two dimensions (`acrossM`, positive to the vessel's left; drawn at x = −acrossM). The core column is placed exactly as a stack always was; side columns hang flush on radial decouplers. Mirrored designs sum their across moments side by side so the centre of mass stays exactly on the axis. Contact is a list of rectangles (the core's bounding rectangle first); one `standingHeightM` serves every landed pose. Columns' end-on drag adds without shadowing; leg faces count only when deployed.
- 2026-11-14: Several engines (`vessel/feed.ts`): an engine fires when it is the last part of its column; it reaches tanks through the tree, stopped by stack decouplers, and through a radial decoupler only inward and only with crossfeed on; it draws on its soonest-dropped reachable tanks; engines sharing tanks form a pool that drains by equal fraction. RK4 carries one value per pool (every fireable engine's, burning or not); a step is split at each pool burnout and the feed re-planned. Off-centre thrust turns the vessel (−offset × thrust), summed side by side so mirrored engines cancel exactly. `autoStage` lights side engines with the first press and drops radial rings next, outermost first.
- 2026-11-14: Separation splits by subtree: each decoupler leaves with everything beyond it, all of a stage's decouplers at the same instant; a dropped booster is rooted at its radial decoupler (allowed for flying pieces, not designs). Each piece keeps its place and the vessel's turn; pushes are along the axis (stack) or outward (radial), so a mirrored pair's cancel on the core. One `stageSeparated`, `engineIgnited` or `engineBurnout` event per press or instant, listing every part. The HUD has a Next stage line.
- 2026-11-14: The builder edits the attachment tree: columns (core and side) as lists, side parts on tanks and the capsule, mirror twins together (symmetry toggled with R), overlapping placements refused. A design either has no stage numbers (automatic) or the player's own, which launch keeps.
- 2026-11-14: Milestone 3 steps 8–10 set aside (user): the next session reviews the code and writes a roadmap for the rest of `DESIGN.md` before more building.
- 2026-11-14: Landing legs (G, rebindable) take 1.5 s to swing and count only when fully out; they are refused both ways while landed (changing user decision D's detail, reported to the user), and settle at touchdown so a landed vessel's legs never change. Deployed feet reach 2.6 m down and 0.8 m out; the touching part's own crash tolerance applies; on legs with feet on both sides the tilt limit is the tip-over angle, between 20° and 34°. The crash cause comes from the same limits.
- 2026-11-14: The engineer's panel flies the stage key's sequence with the sim's own feed rules: burn segments split at each pool burnout, each at the burning engines' combined Isp; the next press comes when the burning engines it would drop are dry (or all are, if it drops none). A single-engine stage computes exactly as before. Stages report several engines, the centre of thrust, and an off-centre warning when thrust torque exceeds half the control torque.

- 2026-11-14 (3b step 1): Side boosters (radial decoupler, nose cone; needs staging, heavy tanks and a first orbit; 50 science) and Landing legs (needs the lander engine; 40 science) added to `data/tech.json` at the plan's starting prices (advisor agreed). A builder hint, "Thrust off centre", is the one hint shown outside flight. The scripted pilot steers by hand on Hold when a career refuses SAS Prograde or Retrograde. A dev scenario "Career: after a flyby", and a second launch entry (`dev-alt`) for when port 5173 is taken.

- 2026-11-14 (3b step 2): The scripted pilot stages by the engineer's panel's rule (`Pilot.stageDue`), which gives the old decision for every stack-only flight. Boosted, crossfed and legs flights are in `mission.test.ts`; boosters are compared with a stack by Δv left in orbit at the same launch mass, each flown with its best push east.

- 2026-11-14 (3b step 3): Legs are drawn as a housing, strut and foot pad, folded within their mount and, fully out, with the foot exactly where the sim's contact shape has it; they swing evenly over the deploy time (drawing only). Every burning engine has its own plume. A dev scenario "Legs over Lumen".

- 2026-11-14 (3b step 4): The HUD has a Legs line (Out, Moving, Stowed) that warns "Stowed! Press G" from the readout `legsWarning` (legs stowed or stowing, descending, below `legs.warnBelowM`). Stage propellant counts every tank the lit engines reach, the old figure for a stack. Messages name boosters ("Boosters separated", "Boosters out of propellant") through `onBooster`; sim events are unchanged.

- 2026-11-14 (3b step 5): Clicking a staging row chooses the stage whose centre of thrust the builder marks (again to go back to the first). The builder's Undo button was not found faulty with real clicks; hand check 13 stays.

**Roadmap decisions (2026-11-14, after the planning session)**

- 2026-11-14: The milestone order in `docs/roadmap.md` part 1 is approved (user), changed later the same day so that 7 comes straight after 4: 3b finish rocket design depth; 4 flight interface, map and time warp; 7 rendezvous and docking; 5 builder pick up and place; 6 visual effects; S part sprites; 8 science depth, game rules and Science mode; 9 probes, power and comms; 10 atmosphere, heat and structure; 11 the inner system; 12 transfer planning and Era 4 propulsion; 13 crew, EVA and life support; 14 contracts, reputation and facilities; 15 reusability; 16 ISRU and depots; 17 Hardcore and Challenges; 18 whole-game balance. Older lines' "Milestone 4" (docking), "Milestone 5" (heat) and "Milestone 6" (interplanetary) are now 7, 10 and 11–12. Each milestone still needs its own approved plan.
- 2026-11-14: Milestone 3b (`docs/milestone-3b.md`) approved (user): career first, scripted flights second, drawing last, with golden records of a boosted flight and a legs landing taken first.
- 2026-11-14: Part sprites approved (user, "do sprites anyway"): a `sprite` entry in part JSON, three-piece resizable tanks, generated drawing as the fallback. The part's metres stay the truth; the sim is not touched.
- 2026-11-14: "2.5D" approved (user) as depth shown by drawing: parts shaded as round bodies, planets as spheres, layered stars. No 3D renderer and no change to the sim.
- 2026-11-14: Rules are chosen when a game is created and stored in the save, as presets plus individual settings; Hardcore is a preset, not a separate mode in the code (user). Defaults reproduce the game as it is.
- 2026-11-14: Faster physics warp approved as proposed (user): more fixed steps per frame, never a larger step; the top level set by measurement on the reference machine; engines off above 4×; an automatic drop near the ground and when the parachute opens.
- 2026-11-14: The builder places parts by pick up and place (user): click a part and it follows the cursor, snapping to a valid place when near one; click again to place it. No holding the button down.
- 2026-11-14: Additions from the comparison with KSP and Spaceflight Simulator approved (user, "include the features"): Δv shown in flight, a flight report and a flight record in every mode (Milestone 4, extended in 10), a Δv budget in the builder (Cradle–Lumen in Milestone 5, every body in 12), a transfer planner that places the burn (12, with a small Lumen helper in 4), a list of upcoming events for every flight and propellant pumping (7), Sandbox aids (endless propellant, no crash damage, no heat damage) and a map from an orbiting camera (8), action groups (9), scorch marks (10), a launch escape system (13), player-made parts and planets (after 18). Not included: a choice of world scale, strategies, rovers, a science lab.

**After Milestone 3b (user, 2026-11-14)**

- 2026-11-14: Hand checks: the user flew the Lumen mission by hand (check 1) and found the frame rate fine (check 2), so Milestone 1 step 18 is done. Audio is not a focus for now (check 3 deferred). The other checks were not done; the user assumes they are fine.
- 2026-11-14: All user-facing text moves to American spelling ("program", "center", "color"), in Milestone 4 step A1. Identifiers, data keys and saved names do not change. Documentation written from now on uses American spelling; existing documents are not rewritten for it.
- 2026-11-14: The vacuum engine node also requires the Stability system (user, on 3b's finding that a 9 t stack could reach a Lumen flyby): with what it needs it costs 110 science, more than Cradle's 105, so a first Lumen flyby needs the 30 t launchpad again.
- 2026-11-14: Accepted (user): at the same launch mass on the 30 t launchpad, boosters carry less to orbit than a stack. Boosters are for rockets heavier than one Engine A lifts (about 36 t); solid motors (Milestone 10) may change this.
- 2026-11-14: Milestone 4 approved (user), split into 4a and 4b, built in that order. The flight report is kept for the session only, not saved. The automatic physics warp drop goes to 4× (and acts only above 4×). The top physics warp level is 16×; step B4 measures that it fits.
- 2026-11-14: Milestone 7 (Rendezvous and docking) is built straight after Milestone 4, and Milestone 5 (Builder: pick up and place) after it (user). Milestone names and numbers do not change; nothing else in the order moves. Docking ports are therefore placed with the builder as it is.
- 2026-11-15: Milestone 7 approved (user) with answers: every part of a vessel collides with other vessels, and a hit too fast breaks it; several chained maneuver nodes per vessel, in Milestone 7; side docking included; RCS blocks turn the vessel and move it; pumping at once; one Docking node (60 science) with ports, RCS and the target modes; refuelling only by pumping; arrow keys for RCS, Y for targets. Split 7a / 7b of about equal size. Hand checks 11 and 12 cannot be done (user): docking keeps its starting values, tuned by the user later.
- 2026-11-15: One session builds all of Milestone 7, 7a then 7b (user, replacing "7a in one session, 7b in the next"); it ends by proposing Milestone 5.
- 2026-11-15: Warp levels (user): physics warp up to 16×, then rails from 100×; the 10× rails level goes (Milestone 7 step A1), and saves at 10× rails load at 100×. Built in A1.
- 2026-11-14 (4a): The HUD's SAS menu sends the T key's `setSasMode` command; locked modes name their research (`sasModeUnlocks`). The atmosphere bar is linear in altitude, in the body's sky colors. Δv left, time to impact and the braking start are `planningReadouts` (`src/sim/world/flightPlanning.ts`), kept out of `flightReadouts` because the career update runs that every tick; Δv left is the engineer's computation on the vessel as it is, cached within 2 m/s. The flight report's log (`src/app/flightLog.ts`) samples the readouts each game second (ten on rails) and marks the messages the player saw; Sandbox lists the milestones its flight meets, without rewards. The landed summary waits 1.5 s of real time (`touchdownPause.ts`). After the advisor's review: the report's log starts afresh when another vessel is flown, and Brake in gives a time only for a fall within about 27° of vertical (otherwise "Slow sideways speed first").
- 2026-11-14 (4b, B0–B3): Warp records by kind and factor (`goldenWarp.test.ts`). The warp indicator sits in the clock panel; the node panel (left of the map) edits the node with buttons and the wheel. "Warp to" (`setWarpTarget`, `world.warpTarget` with its vessel id): the node, a clicked point, the next apoapsis (J), periapsis (K) or change of sphere (L); time targets stop in `railsTick` beside the node stop, the node target where warp stops for the burn, the sphere target just after the change; the flown vessel's change of sphere ends any other "warp to"; cleared at 1×, by stage, throttle, or another vessel flown. Save format 7 (advisor reviewed). A click on the orbit opens a menu (place node, warp to here).
- 2026-11-14 (4b, B4–B5): Physics warp levels 1, 2, 3, 4, 8, 16 (measured: worst tick 0.5 ms at 16× on an M5). Above 4× (`fastWarp` in `data/tuning.json`): engines may not burn (the rails "thrusting" rule), and warp drops to 4× within 10 s of impact, below 500 m while descending, or under an open parachute, checked after every step; levels above 4× are refused while those hold. Rails levels need not be faster than the top physics level (16× physics, then 10× rails). The app steps the level down after a sustained shortfall of delivered speed (`warpMeter.ts`), and the indicator shows the delivered speed. `npm run bench:warp` times a warp tick (outside `npm test`).

- 2026-11-15 (7a, A0–A1): Records of two vessels flying close together (`goldenRendezvous.test.ts`, re-recorded only on their own). Save format 8, defined whole in A1: `world.target` (naming the vessel it belongs to), `vessel.translate`, `vessel.nodes` (each node with `bodyId` and `spheresAhead`) in place of `vessel.node`, four more SAS modes, a warp target of kind `event`. Rails warp is 100×, 1,000×, 10,000×, 100,000×, and every rails level must be faster than the top physics level. With nothing flown, physics warp runs all of a level's steps (the tracking station's levels were dead before). RCS fires for translation and for steering by hand, never for SAS, so it needs no on/off switch (advisor; built in A6).
- 2026-11-15 (7a, A2): Targets: `setTarget` (a vessel or a body), read through `liveTarget` and dropped when the vessel it was set for is no longer flown or the target vessel is gone; `targetReadouts` (`src/sim/world/target.ts`); Y cycles the vessels in physics range. A target is chosen on the map in flight or with Y, not in the tracking station (nothing is flown there).
- 2026-11-15 (7a, A3): A vessel has a chain of maneuver nodes (replacing "at most one"): `setNode` and `removeNode` take an index; `predictChain` applies each node to the path the one before leaves, in the new sphere after a change of sphere; the sim works out each node's body and changes of sphere (`src/sim/world/nodes.ts`); only `burnNode` (the first, in the present sphere) is burned, aimed at and warped to; rails warp stops at a change of sphere when the node planned there is already due.
- 2026-11-15 (7a, A4–A5): The closest approach to the target is searched along one patch of the flown vessel's path (after the selected node, else as it is), ended by either vessel's next event or `encounterSearchOrbits` orbits; it is drawn on the map with the target's orbit and given in the node panel. SAS target, anti-target, radial out and radial in: the target's direction is worked out in `stepPhysics` for the flown vessel only; a vessel left in a target mode goes to Hold; the radial modes come with the Stability system, the target modes with the Docking node (B7).
- 2026-11-15 (7a, A6): RCS Block (`rcs-block`, side part): translation through the center of mass on the arrow keys; turning by hand adds 2,000 N·m per fed block to the limited wheel torque, capped at the top of the turn range, and burns only for the share used; never for SAS. The feed plan includes blocks only while RCS is in use. `thrusting` (engines or RCS) is the rule for rails warp, fast physics warp and leaving; `burning` stays engines only. RCS fires only in physics, never on debris or landed vessels.
- 2026-11-15 (7a, A7–A8): Pumping is a `pumpPropellant` command, at once, refused across a decoupler (or a radial decoupler without crossfeed) and while thrusting; the panel opens with P. Upcoming events (`upcoming.ts`) are searched afresh, never through rails warp's cache; in flight only the flown vessel's events offer "warp to" (Milestone 4's kinds); in the tracking station a warp target of kind `event` names another vessel and stops `warpStopBeforeEventS` (10 s) before its event, refused when flying, too soon, or after the vessel would be lost.
- 2026-11-15 (7a, A9–A10): Docking Port (stack) and Side Docking Port parts, walls for feed and pumping, their open face drawn; Sandbox only until B7. Hints for targets, RCS and pumping. 7a is built; hand checks 26–30.
- 2026-11-15 (7b): Docked vessels are one vessel and everything works (user): every engine (reversed ones push backward), RCS, decoupler, parachute and leg of both. Stored as save format 9 `docked` partners placed rigidly at the port, with prefixed propellant; designs do not change (blueprint format 3 dropped; the session's choice with the advisor, for the user to confirm). Each partner keeps its own stage numbers; Space fires the host's, then each partner's. One splitter handles decouplers and undocking.
- 2026-11-15 (7b, user): A right-click part menu in flight (tanks: propellant and pumping; engines: thrust limit, Isp, an off switch) is added to Milestone 7b as step B6b, answering the opposed-engines question. Gimbal is asked for but not built in Milestone 7 (it would change every golden record); where it goes is put to the user.
- 2026-11-15 (7b, B1–B4): Save format 10 (format 9: `docked` partners and `controlPartId`; format 10: each dock's `lead` and `disabledEngines`). Every part of a vessel is a box for collisions; only approaching parts respond, inelastically, with momentum kept. Capture: faces within 0.4 m, within 10°, relative speed at most 0.5 m/s and closing at least 0.001 m/s; only the flown vessel docks, never debris; the merged vessel keeps the flown vessel's id and attitude.
- 2026-11-16 (7b, B5–B8): Undocking pushes the faces apart at 0.4 m/s; the player stays with the capsule they control from; a partner's nodes are dropped at capture. The right-click part menu and `disabledEngines` (B6b). Pumping crosses a dock; engines never do. Docking node (60 science, after Orbital navigation and a first orbit; ports, RCS, target modes) and First docking (₣20,000, 15 science). Docking's values are starting values, untested by hand. Milestone 7 is built.

- 2026-11-16 (Milestone 5, user): approved with answers: drag and drop only (no click to pick up or set down), a part let go away from the rocket stays loose and grayed out; tank size snapping on by default; 5a then 5b; free placement from the start; gimbal after Milestone 5 and before the handoff; docked storage and Milestone 7 stay. 5a built: the workbench (rocket plus loose sections, positions in table metres) with its own record version 2, section operations (`sections.ts`), the drop decision (`builderDrop.ts`), picking up is relative to the capsule, a parts grid, a part menu, the Snap tank sizes setting (default on), a Δv budget. Reviews: the A2 plan by the Fable advisor; 5a as a whole by the built-in reviewer (the Fable advisor was out of usage credits).

- 2026-11-17 (Milestone 5, user): click to pick up and click to set down work in addition to dragging; loose parts are drawn at 75%; the rocket keeps its capsule where it is when parts are added or removed. This replaces "drag and drop only, no click" above.
- 2026-11-17 (Milestone 5b): blueprint, design format 3 and save format 11. A main part (not the capsule, not a stack decoupler) may hang from the left or right of a tank or capsule at a height (`alongM`), starting a column of its own keyed by its held part's id; mirror twins as for side parts; no research needed. The nose cone is sized like a tank (0.5–5 m), exact at its catalog size, mass and price by volume away from it, tank research needed only when wider than both. Feed is unchanged: tanks joined without a decoupler share a drop number and drain together. A stack decoupler above its parent pushes the piece it drops upward (this also corrects older radial-booster columns with a decoupler above the held tank, which used to push into the tank). Reviews: A2 plan by the Fable advisor; the rest by the built-in reviewer and the Opus advisor subagent (Fable out of usage credits).
- 2026-11-17 (Milestone 5, user: "essentially copy Spaceflight Simulator's builder"): a "Snap to grid" setting, default on, 0.05 m grid, 0.01 m with Shift; main parts may hang off the axis on any face (`attachedTo.acrossM`, an optional field added to blueprint format 3 without a version bump because format 3 was not yet released: for the user to confirm) so engines can sit off-center under a wide tank and tanks off-center from the capsule; every main part has sides; clicking or dropping on the side panel deletes a carried part.

## Proposed, not decided

Nothing in this section is a decision. Each line waits for the user; the reasons are in `docs/roadmap.md` part 9. When the user decides one, move it to the decisions log above as a dated line and delete it here.

- Proposed: Science mode's launchpad levels open with milestones, because it has no funds.
- Proposed: regions (named arcs of a body's surface) as the 2D form of biomes; each situation still pays once.
- Proposed: a lost comm link never stops the player controlling a probe; it stops transmission only.
- Proposed deferrals: rovers and terrain, radiation dose.
- Open: where sprite images come from, and under what licence.
- Open: `DESIGN.md` and `docs/design-status.md` have stale lines (`docs/roadmap.md` part 9) and `DESIGN.md` §7 and §10 still describe Hardcore as its own mode; they are edited only with the user's approval.
- Open since the first roadmap: should a Lumen return need a heat shield?
