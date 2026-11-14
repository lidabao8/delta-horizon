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
- No asset files: graphics are vector shapes drawn with PixiJS, and there are no image or audio files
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
- **Two orbit modes, cleanly switched.** *Physics mode:* RK4 at the fixed step, for the active vessel (and debris near it) at 1–4× warp. *Rails mode:* analytic Kepler propagation, for bodies always, for every other vessel, and for the active vessel during rails warp (only allowed with no thrust, above the atmosphere, not in ground contact).
- **A rails orbit is a state vector at an epoch** (`r0`, `v0`, `t0`, parent body), propagated with universal variables so ellipses, hyperbolas and near-circular orbits share one code path. Classical elements (a, e, Ap, Pe) are derived for display only. Physics → rails stores the state bit-for-bit; rails → physics evaluates the orbit at the current time.
- **Patched conics, for the whole game.** Each vessel orbits exactly one body at a time. Sphere-of-influence transitions recompute the orbit relative to the new body. There is no N-body mode.
- **One event finder.** Rails warp and map trajectory prediction use the same "next event" code (SOI exit, SOI entry, atmosphere entry, surface impact, maneuver node). Warp never steps past an event.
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
docs/            milestone plans, handoff notes for a new session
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
- **The Milestone 1 plan is already approved.** Follow `docs/milestone-1.md` step by step without asking again. Tick each step in its status list when it is done. Ask only when you need to deviate from it.
- **Explain setup plainly.** The user is not a command-line expert. Run setup commands yourself where you can, and give exact commands when they must run something.
- **Consult the advisor** before changing the physics core, orbit code, coordinate system or save format, and before declaring a milestone done. The advisor is the `advisor` subagent in `.claude/agents/advisor.md`, which runs on Fable: call it with the Agent tool, giving the question, the files involved and what you have tried. If it is not available in a session, say so and carry on.
- **Commit after each working feature** with a clear message. Don't commit broken builds.
- **Stay in scope.** Don't add features from later eras or later milestones. If something in DESIGN.md seems needed early, ask first.
- **Keep this file current.** When we make a decision, add it to the decisions section in one line.
- **Look at the game in the browser** after visual changes, rather than assuming it renders correctly.

## Current milestone

**Milestone 1: First flight to Lumen.** The full specification, physics reference, starting values and 18-step build order are in `docs/milestone-1.md`. That file also tracks which steps are done.

Goal: build a rocket, reach orbit around Cradle, transfer to Lumen, and land, inside a complete game shell.

1. **Builder:** side-view grid, five parts (capsule, procedural tank, one engine, decoupler, parachute), stacking only, with undo and redo, a starter rocket and a per-engine thrust limit.
2. **Engineer's panel (togglable):** Δv and TWR per stage, for vacuum and sea level, plus burn time and total mass.
3. **Flight:** thrust with pressure-dependent Isp, gravity, drag that depends on the vessel's shape and attitude, staging, and basic SAS (hold, prograde, retrograde, following orbital or surface velocity).
4. **Orbits:** Cradle and Lumen only, both rotating, patched conics, rails timewarp.
5. **Map view:** maneuver nodes with prograde/retrograde and radial handles, the Lumen encounter patch, and a closest-approach marker.
6. **Several flights at once:** vessels persist; you can switch between them, recover them or end them.
7. **Space centre and tracking station:** the hub between flights.
8. **Saving:** several named games, autosave with continue on reopening, quicksave and quickload, named manual saves, revert to launch or builder, a design library, and export/import to files.
9. **Game shell:** main menu, pause menu on Esc, the flight HUD, event messages and a flight summary.
10. **Settings:** key rebinding, UI scale, graphics quality, fullscreen, audio volumes and accessibility options.
11. **Audio:** synthesized sound effects and generative background music.
12. **Tutorial:** a guided first launch and one-time contextual hints.

Details that the goal depends on:

- The capsule has built-in reaction-wheel torque. There are no separate control parts.
- Staging order is generated from the stack. No drag-and-drop staging.
- Landing is a touchdown check: speed and tilt within tolerance means landed, otherwise a crash. No legs, no tipping physics.
- The parachute is for test hops on Cradle. Lumen has no atmosphere, so that landing is under engine power.
- Dropped stages keep flying until they hit the ground. Vessels do not collide with each other and cannot dock.
- Only the active vessel is controlled. You can leave a flight or switch vessels only when the active vessel is landed or coasting above any atmosphere.
- An unattended vessel whose path reaches an atmosphere or a surface is destroyed at that moment.
- The game has one engine type, so each engine has a thrust limit set in the builder. Without it a lander is uncontrollable in Lumen's gravity.
- The flight HUD shows an attitude indicator with prograde, retrograde and maneuver markers, altitude, vertical and horizontal speed, apoapsis and periapsis with time to each, mission time, throttle, propellant, SAS mode and warp level.
- Bodies are perfect circles. No terrain.
- Bad data files and corrupt saves produce a readable error screen, not a blank page.
- Test scenarios (world states such as "in low Cradle orbit") are builder functions in `src/sim/world/scenarios.ts`, and a dev-only menu can load them.

Out of scope for Milestone 1: career (funds, science, reputation, contracts), the tech tree, game modes other than a plain sandbox, heat, Mach effects, crew, resources, other planets, side attachment, symmetry, surface-mounted parts, docking, comms, the transfer window planner, terrain, and Hardcore features.

## Design decisions (changes to DESIGN.md)

All agreed on 2026-11-11.

**Scope**

- The game covers Eras 0–4 only. Eras 5–12 are not planned, which also removes industry, colonies, logistics routes and mega-scale structures from §8.
- Still planned for after Milestone 1: career, the tech tree, heat, Mach effects, in-plane side attachment and symmetry, surface-mounted parts, docking, the transfer window planner, comms, ISRU and depots, and (Hardcore only) reliability.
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
- Reliability, prototype status and random part failures exist in Hardcore only.
- The engineer's panel is togglable, not always visible.
- EVA suits and the first-spacewalk milestone move to Era 2.
- Signal delay affects data such as research transmission, never player controls.
- Builder: main parts (capsules, tanks, engines) sit only in the screen plane and have no depth. Small surface-mounted parts (science modules, power, life support) attach on top of main parts.
- Booster landing (Era 3) works by fly-back: after the main flight, the player jumps back to separation and flies the booster.
- The system is about 1/10 real size with real surface gravity, and bodies rotate.

**Recorded in case later eras return**

- He-3 can be collected in small amounts without scoops, so the fusion gate is reachable.
- Relativity follows the crew, not the player: time only runs slower while the player is focused on that ship.

## Decisions log

<!-- Add one line per decision, newest at the bottom -->

- 2026-11-11: Architecture agreed: RK4 at 60 Hz, rails orbits stored as state vectors with universal-variable propagation, one shared event finder, single rigid body per vessel, deterministic serializable sim state, Zod schemas, DOM for UI, and the folder layout above.
- 2026-11-11: Design decisions above agreed after the DESIGN.md review, and DESIGN.md rewritten to match. The Era 5–12 text is kept in its appendix as "not planned".
- 2026-11-11: Saving moved into scope, then the whole game shell moved into Milestone 1 at the user's request: several flights, space centre, tracking station, named save games, settings, audio, tutorial and accessibility.
- 2026-11-11: Cradle spins clockwise and Lumen orbits clockwise, so "east" is to the right on screen at launch.
- 2026-11-11: Milestone 1 uses no asset files. Graphics are vector shapes and all audio is synthesized, so nothing needs to be sourced or licensed.
- 2026-11-11: `docs/milestone-1.md` is the approved, self-contained build plan. Its part and body numbers are hand estimates to be tuned in its final step.
- 2026-11-12: `src/sim/` also may not import Node built-ins. Only `*.test.ts` files and `src/sim/testing/` may read files; the boundary test enforces this.
- 2026-11-12: A decoupler leaves with the lower half when it fires. A vessel's blueprint shrinks as stages drop, and the dropped half becomes its own blueprint.
- 2026-11-12: The starter rocket is a blueprint in `data/starter-rocket.json`, validated against the catalog like any design.
- 2026-11-12: A vessel's position is its centre of mass. `stepWorld` is a pure function: it returns a new world and the step's events, and never changes the world it is given.
- 2026-11-12: Propellant mass is part of the RK4 state, so mass changes within a step; inertia and centre of mass are recomputed once per step.
- 2026-11-12: Test scenarios are builder functions, not stored JSON, until the save format is versioned in step 14.
- 2026-11-12: The app draws only when its own loop says so (`autoStart: false`), and the dev build exposes `window.__dh` for checking the game from the console.
- 2026-11-12: Drag depends on the vessel's shape and attitude (user decision): end-on drag from each part's `drag.topCd` / `bottomCd` and the rings that stick out, side-on drag from diameter × height, blended by cos² and sin² of the angle to the airflow. Still drag only, with no lift or torque.
- 2026-11-12: Parachute retuned to 800 m² and 350 m/s, and it is torn away whenever it moves through air faster than its safe speed. SAS has a braking limit and new vessels start in hold mode.
- 2026-11-12: The game opens in the builder (until the space centre arrives in step 13). The design open in the builder is saved to browser storage on every change; named designs live in the same IndexedDB store.
- 2026-11-12: Builder operations treat the stack as a list, top first, and always rebuild the blueprint with the top part as the root.
- 2026-11-12: The warp level is one index over the physics levels followed by the rails levels, held in the world state. `tickWorld` runs one loop tick at the current warp; `stepWorld` is always exactly one physics step.
- 2026-11-12: Rails warp stops for the active vessel at the top of an atmosphere, or 30 s before it would hit an airless body. Unattended vessels that reach either are lost.
- 2026-11-12: One event finder (`findNextEvent`) serves rails warp and map prediction: atmosphere entry, impact, SOI exit, SOI entry by sampled search, and the search horizon.
- 2026-11-12: A vessel has at most one maneuver node. SAS gained a maneuver mode that points along the node's burn, because completing a burn needs it.
- 2026-11-12: Key events with no physical key code fall back to the typed character, so virtual keyboards and automation can press punctuation keys.
- 2026-11-12: The game opens in the space centre. Time stands still in the space centre and the builder, and runs in flight and in the tracking station.
- 2026-11-12: Leaving a flight puts every flying vessel on rails with nothing active. "Revert to builder" restores the world as it was before that launch.
- 2026-11-12: The save format is at version 2, with a version 1 fixture and migration. A save holds the world and the two revert points. Storage tests run against `fake-indexeddb`.
- 2026-11-12: The game opens at the main menu. Autosave runs on every change of place, every 180 s of play, and when the page is hidden or closed.
- 2026-11-13: Settings live in localStorage, apart from saves, and are read tolerantly: anything missing, mistyped or unknown falls back to its default. A colour-vision-safe palette swaps the marker colours; markers always differ by shape as well.
- 2026-11-13: An `advisor` subagent on Fable is defined in `.claude/agents/advisor.md`. `docs/handoff.md` records the state of the milestone and notes for steps 16 to 18.
- 2026-11-13: Audio lives in `src/audio/` and reacts to sim events and flight readouts from `game.ts`. Pausing silences flight sounds and music but not interface clicks; a hidden tab suspends the audio context. Warning tones come from existing events (burnout, torn parachute, warp stopped or refused); there is no ground-proximity alarm. The dev handle reports the audio state and levels as `__dh.audio`.
- 2026-11-13: The parachute arms when staged and opens by itself once descending below 1,000 m (`parachuteOpenBelowM`), in air and slower than its safe speed; on opening, SAS switches to surface retrograde (user decision). Parachute retuned to 1,600 m² and 600 m/s. The HUD shows why an armed parachute is waiting. Save format is at version 3 with a version 2 fixture.
- 2026-11-13: The control torque is limited so that torque / inertia stays between 0.1 and 1.0 rad/s² (`turnAcceleration` in tuning); a vessel with no torque gets none (user decision).
- 2026-11-13: The tutorial is a pure step machine in `src/app/tutorial.ts`: each step finishes on game state (throttle, decouplers left, parachute armed, landed), not on one-off events, so pressing ahead or burning out still moves it on. Starting it opens the starter rocket in the builder. It is not saved: a reload ends it. Hint triggers are pure (`src/app/hints.ts`) and the hints seen are stored with the settings.
- 2026-11-13: Step 18 kept the starter rocket and Lumen's start position unchanged; `mission.test.ts` now flies the whole mission end to end as the margin check. The interface scale in use is capped to fit the window. Map labels step aside rather than overlap.
- 2026-11-13: On touchdown, SAS switches from a velocity-following mode to hold, so a vessel that landed under its parachute does not tip over when it lifts off again.
