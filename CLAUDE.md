# CLAUDE.md — Delta Horizon

A 2D rocketry sandbox for desktop: a side-view builder in the style of Spaceflight Simulator, with KSP-level numbers underneath. The full vision is in `DESIGN.md`. **Treat DESIGN.md as the long-term vision, not a task list.** Only build what the current milestone below asks for.

**Where DESIGN.md and this file disagree, this file wins.** The "Design decisions" section below lists every change we have made to the vision.

## Stack

- TypeScript (strict mode) + Vite
- PixiJS for rendering (2D)
- Vitest for tests
- Zod for data schema validation
- Plain DOM/CSS for the HUD and panels (no UI framework)
- No game engine and no physics library: the orbital and flight physics are our own code.
- Target: desktop browser, keyboard and mouse. The reference machine is an M5 MacBook Air. No touch or mobile support.

## Commands

<!-- Claude: fill these in once the project is scaffolded -->
- `npm run dev`: start the dev server
- `npm run build`: production build
- `npm test`: run tests

## Design rules

- **Gameplay and fun come before realism.** Use the real formulas (rocket equation, vis-viva, drag), but tune constants, part stats and body sizes for play. When a realistic value makes the game worse, change the value.
- **The numbers are still the gameplay.** Whatever values we choose, the readouts must be consistent with what the sim actually does.

## Architecture rules

- **Simulation and rendering are separate.** Physics/sim code never imports PixiJS or touches the DOM. The renderer reads sim state and draws it.
- **Fixed physics timestep.** The sim advances in fixed 60 Hz steps, independent of frame rate. Rendering interpolates between steps.
- **Data-driven content.** Parts, planets and (later) tech nodes are defined in JSON files under `data/`, validated against a schema on load. No hard-coded part stats in game logic.
- **Two orbit modes, cleanly switched.** *Physics mode:* RK4 at the fixed step, for the active vessel (and debris near it) at 1–4× warp. *Rails mode:* analytic Kepler propagation, for bodies always, for every other vessel, and for the active vessel during rails warp (only allowed with no thrust, above the atmosphere, not in ground contact).
- **A rails orbit is a state vector at an epoch** (`r0`, `v0`, `t0`, parent body), propagated with universal variables so ellipses, hyperbolas and near-circular orbits share one code path. Classical elements (a, e, Ap, Pe) are derived for display only. Physics → rails stores the state bit-for-bit; rails → physics evaluates the orbit at the current time.
- **Patched conics, for the whole game.** Each vessel orbits exactly one body at a time. Sphere-of-influence transitions recompute the orbit relative to the new body. There is no N-body mode.
- **One event finder.** Rails warp and map trajectory prediction use the same "next event" code (SOI exit, SOI entry, atmosphere entry, surface impact, maneuver node). Warp never steps past an event.
- **A vessel is one rigid body** with state (x, y, θ) and their rates. No per-part joints or flex. Part breakage (later) comes from computed joint loads, not simulated springs.
- **Every time-dependent system defines its warp catch-up.** Anything that changes over time (later: heat, boil-off, life support) must say how it advances across a large rails-warp step before it is built.
- **The sim is deterministic and its state is plain serializable data.** Player input reaches the sim only as commands (throttle, steer, stage, SAS mode, warp).
- **Blueprints are part instances with `attachedTo` links**, so in-plane side attachment and surface mounts can be added without changing the format.
- **Keep modules small and focused.** Prefer many small files over a few huge ones.

## Folder layout

```
data/            bodies.json, parts.json
docs/            milestone plans
src/sim/         pure TypeScript, no PixiJS or DOM
  math/          vec2, angles, root finding
  data/          Zod schemas, catalog loading
  bodies/        body state at time t, atmosphere, SOI
  orbit/         Kepler propagation, elements, events, patches, maneuver nodes
  vessel/        blueprint, assembly, mass properties, staging, Δv
  flight/        forces, RK4, attitude, SAS, ground contact
  world/         world state, fixed step, rails warp, commands
src/render/      PixiJS: floating-origin camera, flight, map and builder views
src/ui/          DOM HUD and panels
src/app/         main loop, scenes, input → commands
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

Run `npm test` before declaring any physics change done.

## Workflow

- **Plan before big changes.** For anything touching more than a few files, describe the plan first and wait for approval.
- **Consult the advisor** (if one is configured) before changing the physics core, orbit code, coordinate system or save format, and before declaring a milestone done.
- **Commit after each working feature** with a clear message. Don't commit broken builds.
- **Stay in scope.** Don't add features from later eras or later milestones. If something in DESIGN.md seems needed early, ask first.
- **Keep this file current.** When we make a decision, add it to the decisions section in one line.
- **Look at the game in the browser** after visual changes, rather than assuming it renders correctly.

## Current milestone

**Milestone 1: First flight to Lumen.** The step-by-step plan is in `docs/milestone-1.md`.

Goal: build a rocket, reach orbit around Cradle, transfer to Lumen, and land.

1. **Builder:** side-view grid, five parts (capsule, procedural tank, one engine, decoupler, parachute), stacking only. You can revert from flight to the builder at any time.
2. **Engineer's panel (togglable):** Δv and TWR per stage, for vacuum and sea level, plus total mass.
3. **Flight:** thrust with pressure-dependent Isp, gravity, simple drag, staging, and basic SAS (hold, prograde, retrograde).
4. **Orbits:** Cradle and Lumen only, both rotating, patched conics, rails timewarp.
5. **Map view:** maneuver nodes with prograde/retrograde and radial handles, the Lumen encounter patch, and a closest-approach marker.

Details that the goal depends on:

- The capsule has built-in reaction-wheel torque. There are no separate control parts.
- Staging order is generated from the stack. No drag-and-drop staging.
- Landing is a touchdown check: speed and tilt within tolerance means landed, otherwise a crash. No legs, no tipping physics.
- The parachute is for test hops on Cradle. Lumen has no atmosphere, so that landing is under engine power.
- Dropped stages keep flying until they hit the ground.
- Bodies are perfect circles. No terrain.
- Test scenarios (JSON world states such as "in low Cradle orbit") are allowed as fixtures.

Out of scope for Milestone 1: career, tech tree, heat, Mach effects, crew, resources, other planets, side attachment, symmetry, surface-mounted parts, docking, comms, the transfer window planner, and saving/loading (unless needed for testing).

## Design decisions (changes to DESIGN.md)

All agreed on 2026-11-11.

**Scope**

- The game covers Eras 0–4 only. Eras 5–12 are not planned, which also removes industry, colonies, logistics routes and mega-scale structures from §8.
- Still planned for after Milestone 1: career, the tech tree, heat, Mach effects, in-plane side attachment and symmetry, surface-mounted parts, docking, the transfer window planner, comms, ISRU and depots, and (Hardcore only) reliability.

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
- 2026-11-11: Design decisions above agreed after the DESIGN.md review. DESIGN.md itself has not been edited to match.
