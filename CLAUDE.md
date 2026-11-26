# CLAUDE.md — Delta Horizon

A 2D rocketry sandbox for desktop: a side-view builder in the style of Spaceflight Simulator, with KSP-level numbers underneath. The full vision is in `DESIGN.md`. **Treat DESIGN.md as the long-term vision, not a task list.** Only build what the current milestone below asks for.

**Where DESIGN.md and this file disagree, this file and `docs/decisions.md` win.** The summary at the end of this file lists the main changes to the original vision; `docs/decisions.md` holds every decision in full (dated log, design decisions, proposals waiting for the user). DESIGN.md was rewritten to match on 2026-11-11.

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
- `npm run sprites`: regenerate the part PNGs in `public/sprites/` from `scripts/generate-sprites.mjs` (re-run after changing the size of a part that has a `sprite`; `src/render/spriteData.test.ts` fails until you do)
- `UPDATE_BALANCE_TABLE=1 npx vitest run src/sim/career/balanceTable.test.ts`: regenerate `docs/balance-table.md` after a data change (the test fails while it is stale)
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
- **Every time-dependent system defines its warp catch-up.** Anything that changes over time (heat and charge so far; later: boil-off, life support) must say how it advances across a large rails-warp step before it is built. Charge samples the vessel's own path 24 times over the tick and uses the mean light.
- **The sim is deterministic and its state is plain serializable data.** Player input reaches the sim only as commands (throttle, steer, stage, SAS mode, warp).
- **Blueprints are part instances with `attachedTo` links**, so in-plane side attachment and surface mounts can be added without changing the format.
- **Saves are versioned JSON.** Serialising, validating and migrating saves and designs is pure code in `src/sim/save/`. Browser storage (IndexedDB) and file export/import live in `src/app/storage/`. Every format change bumps the version and adds a migration plus a fixture of the old version.
- **The loop tolerates gaps.** The game pauses when its tab is hidden, and the main loop caps how much time it will catch up after a long frame.
- **Keep modules small and focused.** Prefer many small files over a few huge ones.

## Folder layout

```
data/            bodies.json, parts.json, tuning.json, starter-rocket.json
public/sprites/  part PNGs (generated by `npm run sprites`); scripts/ holds the generator
docs/            roadmap, milestone plans, handoff notes for a new session
src/sim/         pure TypeScript, no PixiJS or DOM
  math/          vec2, angles, root finding
  data/          Zod schemas, catalog loading
  bodies/        body state at time t, atmosphere, SOI
  orbit/         Kepler propagation, elements, events, patches, maneuver nodes
  power/         what a vessel's parts do about electricity, sunlight and shadow (Milestone 9)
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

While working, run only the affected test files (`npx vitest run <file>`). Run the full `npm test` before declaring any physics change done and before every commit.

## Workflow

- **Plan before big changes.** For anything touching more than a few files, describe the plan first and wait for approval.
- **Approved milestone plans are followed step by step** without asking again. Tick each step in its status list when it is done. Ask only when you need to deviate from it.
- **Explain setup plainly.** The user is not a command-line expert. Run setup commands yourself where you can, and give exact commands when they must run something.
- **Consult the advisor** before changing the physics core, orbit code, coordinate system or save format, and before declaring a milestone done. The advisor is the `advisor` subagent in `.claude/agents/advisor.md`, which runs on Fable (pass `model: "opus"` when Fable is out of usage credits): call it with the Agent tool, giving the question, the files involved and what you have tried. One review per question is enough: if the session also has a built-in advisor tool, do not ask both the same thing. If no advisor is available, say so and carry on.
- **Commit after each working feature** with a clear message. Don't commit broken builds.
- **Stay in scope.** Don't add features from later eras or later milestones. If something in DESIGN.md seems needed early, ask first.
- **Keep the decisions current.** When we make a decision, add it as one dated line at the bottom of the log in `docs/decisions.md`, not here. Change this file only when a decision changes one of its rules, the current milestone or the summary below.
- **Look at the game in the browser** after visual changes, rather than assuming it renders correctly.


## Current milestone

**Milestones 1, 2, 3, 3b, 4, 5, 7, SFS and 8 are built** (list in `docs/decisions.md`; each `docs/milestone-N.md` holds its plan, values and status).

**Milestone 10 (atmosphere, heat and structure) is built** too. What each milestone holds, its reductions and its hand checks are in `docs/handoff.md` (older milestones: `docs/archive/handoff-history.md`); **Milestone 11 (the inner system) is built:** Halcyon is the root star, Cradle orbits it and is the *home* world (`home: true`; `rootId` is the root, `homeId` the player's home); Ember, Vesper, Rust with Flint and Ash, and Pip; the map's system view (N), rails warp to 1,000,000× (`warpToFactor` keeps "warp to" at 100,000×), Ember's day-side heat, Vesper's crushing air, new milestones and science (plan and deviations: `docs/milestone-11.md`). **Milestone 9 (probes, power and comms) is built:** a second stored quantity (charge, `chargeJ`, absent means full), batteries, solar cells and arrays (light falls with the square of the distance from Halcyon, zero in a body's shadow), a fuel cell, probe cores (a probe with no charge cannot steer, run SAS or send science; a capsule never loses control), antennas and relays with a line-of-sight comm network, instruments sent only over a link, the map's comm overlay, "First satellite" and "First relay" (plan and what differs: `docs/milestone-9.md`; code in `src/sim/power/` and `src/sim/world/charge.ts`, `comms.ts`). The user declined the Shards and Hearth, and cut dust storms and signal delay. **Milestone 6 (Visual effects) is built** (lit and shaded parts, five engine forms, decoupler shrouds, a continuous sky on one colour curve shared with the map, one capped particle layer for exhaust smoke and RCS jets, gimbal swing in flight, star parallax; plan and deviations: `docs/milestone-6.md`). **Milestone S (Part sprites) is built for the first set** (capsule, tank, four engines, decoupler: PNGs generated by `npm run sprites` into `public/sprites/`, an optional `sprite` in part JSON, the generated drawing as the fallback; `docs/milestone-S.md`). **Milestone 6b** (`docs/milestone-6b.md`): the landed screen waits 2.8 s, the predicted path refreshes fast while thrusting, the flight part menu centers the view on a part; **debris persistence is not built and waits for the user's decision** (it would change six goldens and two balance checks). **Milestone 18 has had its first pass: a balance audit of what exists, with no value changed** (`docs/milestone-18.md`; findings F1 to F12 and proposed changes P1 to P8 waiting for the user in `docs/balance-audit.md`; `docs/balance-table.md` is generated from the data; audit tests in `src/sim/career/audit/` pin the findings as they stand). **Milestone 12t (new tech) is built** (`docs/milestone-12t.md`): Heavy, Nuclear and Ion engines, the Resistojet, RTG, Large Solar Array, Fission Reactor with Radiators, Reaction Wheel, Inflatable Heat Shield, Adapter, tanks to 5 m, eight nodes (tree: 29 nodes, 2,185 science), and the merges of audit proposal P7 (Re-entry, Side boosters with struts and fairings; the Gimbal Engine and Thrust vectoring retired: hidden, kept for old saves). The rest of Milestone 12 (transfer planner, aerocapture prediction) is not built. **Milestone UX (small details from KSP and SFS) is built** (`docs/milestone-ux.md`): part search, subassemblies, design cards, a pre-launch checklist, launch clamps, action groups (keys 1 to 9), rename in flight, sandbox cheats, camera modes (C) and zoom to fit (H), camera shake, the map's body panel and Δv map, Copy node, flags, records, lights and night on the ground, three autosaves. **Next: the user's choice** (`docs/next-session-prompt.md`: the other audit proposals, the debris decision, sprites, the rest of Milestone 12, 13). Test count 1,420 in 162 files; save format 16. Still queued, not scheduled: every engine gimbals and an RCS off switch (`docs/decisions.md`, 2026-11-20).

For any session, read `docs/handoff.md` (state, known limits, hand checks) and `docs/design-status.md` (what of DESIGN.md exists). Follow an approved milestone plan step by step without asking again; ask only to depart from it.

## Design decisions in brief

The full list, with dates and reasons, is in `docs/decisions.md`. The ones that shape most work:

- **Scope:** Eras 0–4 only; inner system only (Ember, Vesper, Cradle with Lumen and Pip, Rust, maybe the Shards). Desktop, keyboard and mouse.
- **Removed:** N-body (patched conics always), wings, fins and lift (so no spaceplanes, jets or runway), ullage, joints and flex, signal delay, boil-off, oceans. One generic propellant; engines differ only by Isp and thrust.
- **Changed:** fun before realism; ~1/10 scale with real gravity; bodies rotate; Isp vs pressure is core. Reliability failures are off unless a game's rules switch them on; rules are chosen at game creation (Hardcore is a preset). Sandbox is everything unlocked with no money.
- **Saves:** save format 16 (optional sandbox cheats, planted flags, a vessel's lights, records beside the world; before that a vessel's optional charge; before that heat multiplier and structure switch in the rules, vessel heat; before that game rules, experiment lists, vessel science), designs and blueprints format 4 (every part has a `place`; Milestone 8's `overlay` node only widened it); every bump adds a migration and an old-version fixture. The design library is shared by all saves.
- **Text:** user-facing text uses American spelling; identifiers and saved names do not change.
- **Tests:** golden records (`golden*.test.ts`) hold flights bit-for-bit; `mission.test.ts` and `progression.test.ts` are the balance checks, flown by the `Pilot` in `src/sim/testing/flights.ts` with only a player's controls.
- **Dev tools:** the dev build exposes `window.__dh` (world, readouts, audio, dispatch, scenarios, advance); test scenarios are in `scenarios.ts`.

Before changing a system, search `docs/decisions.md` for it (e.g. "staging", "docking", "warp", "parachute", "builder"): many details (limits, edge cases, user choices) are recorded only there.
