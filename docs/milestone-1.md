# Milestone 1: First flight to Lumen

**Goal:** build a rocket in the builder, reach orbit around Cradle, transfer to Lumen, and land on it.

The rules this plan follows are in `CLAUDE.md`. This file is the build order. Each step ends with `npm test` passing and a commit. Steps that change what is on screen also end with a look at the game in the browser.

## What is in the milestone

- **Builder:** side-view grid, five parts (capsule, procedural tank, one engine, decoupler, parachute), stacking only, undo and redo, a starter rocket.
- **Engineer's panel (togglable):** Δv and TWR per stage for vacuum and sea level, total mass.
- **Flight:** thrust with pressure-dependent Isp, gravity, drag, staging, SAS (hold, prograde, retrograde), parachute, touchdown check.
- **Orbits:** Cradle and Lumen, both rotating, patched conics, rails timewarp.
- **Map:** orbit display, maneuver nodes, Lumen encounter patch, closest-approach marker.
- **Saving:** design library, autosave and continue, quicksave and quickload, revert to launch or builder, export and import.
- **Game shell:** main menu, pause menu with a controls reference, flight HUD, event messages, flight summary.

Milestone 1 flies one vessel at a time, plus its dropped stages. Starting a new launch ends the current flight after a confirmation.

Not in the milestone: career, tech tree, heat, Mach effects, crew, resources, other planets, side attachment, symmetry, surface-mounted parts, docking, comms, the transfer window planner, terrain, the space centre and tracking station, several flights at once, several named save games, settings and key rebinding, audio, and the tutorial.

## Starting values

These are starting points to tune in step 13, not final numbers. The mission figures are hand estimates; steps 3 and 11 check them in tests.

| Body | Radius | Surface gravity | μ (m³/s²) | Rotation | Orbit |
|---|---|---|---|---|---|
| Cradle | 640 km | 9.81 m/s² | 4.018 × 10¹² | 6 h | none (root body) |
| Lumen | 180 km | 1.6 m/s² | 5.184 × 10¹⁰ | locked to its orbit | circular, 11,500 km radius, about 34 h period |

- **Cradle atmosphere:** exponential, sea-level density 1.225 kg/m³, scale height 5.6 km, hard top at 70 km.
- **Lumen sphere of influence:** about 2,020 km.
- **Low Cradle orbit (80 km):** about 2,360 m/s, 32 minute period.
- **Estimated mission Δv:** about 3,400 m/s to orbit, 880 m/s for the transfer, 310 m/s to capture at Lumen and 600 m/s to land. Roughly 5.2 km/s in total.

## Data formats

A part is a common header plus optional capability blocks. The five parts use `command`, `tank`, `engine`, `decoupler` and `parachute`.

```json
{
  "id": "engine-a",
  "name": "Engine A",
  "dryMassKg": 500,
  "diameterM": 1.25,
  "heightM": 1.5,
  "crashToleranceMS": 8,
  "engine": { "thrustVacN": 215000, "ispVacS": 310, "ispSlS": 265 }
}
```

- **`command`:** `torqueNm`, the built-in reaction-wheel torque.
- **`tank`:** allowed diameter and length ranges, propellant density, and the dry-mass fraction. Capacity comes from the cylinder volume.
- **`decoupler`:** `ejectImpulseNs`.
- **`parachute`:** deployed drag area and the maximum safe deploy speed.

A body has `id`, `name`, `parent`, `radiusM`, `gravParamM3S2`, `rotationPeriodS`, an optional `atmosphere` block and an optional `orbit` block.

A blueprint is a list of part instances. Each has an instance id, a `partId`, its `params` (tank diameter and length) and an `attachedTo` link naming the parent instance and node. Milestone 1 only uses the `top` and `bottom` nodes.

## Controls

Starting bindings, easy to change later.

| Key | Action |
|---|---|
| A / D | Rotate left / right |
| Shift / Ctrl | Throttle up / down |
| Z / X | Full throttle / cut throttle |
| Space | Activate next stage |
| T | Cycle SAS mode |
| V | Switch velocity reference (orbit / surface) |
| M | Toggle map view |
| , / . | Timewarp down / up |
| Tab | Toggle the engineer's panel |
| Esc | Pause menu |
| F5 / F9 | Quicksave / quickload |
| Cmd+Z / Shift+Cmd+Z | Undo / redo (builder) |
| Mouse wheel, drag | Zoom, pan (map and builder) |

## Steps

### 1. Project skeleton

- Set up Vite, strict TypeScript, PixiJS, Vitest and Zod, plus a `.gitignore`.
- `src/main.ts` opens a blank PixiJS canvas that fills the window.
- Add the boundary test: nothing under `src/sim/` imports PixiJS or references `document` or `window`.

**Done when:** `npm run dev` shows a blank page, and `npm test` and `npm run build` pass.

### 2. Math and data

- `sim/math/`: 2D vectors, angle wrapping, a bracketed root finder.
- `sim/data/`: Zod schemas for parts, bodies and blueprints, and a loader that returns a validated catalog.
- `data/bodies.json` (Cradle, Lumen) and `data/parts.json` (the five parts).

**Tests:** the real data files load; a missing field, a negative mass and an unknown parent body are each rejected with a readable message.

### 3. Orbit core

- `sim/orbit/kepler.ts`: propagate a state vector forward by any time using universal variables.
- `sim/orbit/elements.ts`: semi-major axis, eccentricity, apoapsis, periapsis, period and direction from a state vector.
- `sim/bodies/`: a body's position and velocity at time t, its surface rotation angle, the atmosphere model and the SOI radius.

**Tests:** energy stays constant across 1,000 propagated orbits; vis-viva holds at sampled points; propagating by one period returns to the start; the same checks pass for hyperbolic, near-circular and clockwise orbits; the starting values above (orbital speed, period, SOI radius) come out as estimated.

### 4. Vessel model

- `sim/vessel/blueprint.ts` and `assemble.ts`: turn a blueprint into a vessel, sizing procedural tanks from diameter and length.
- `massProps.ts`: total mass, centre of mass and moment of inertia.
- `staging.ts`: generate the stage list from the stack. Each stage press either lights the lowest engine, or fires the lowest decoupler and lights the engine above it. The parachute is the last stage.
- `deltaV.ts`: Δv, TWR at ignition and burnout, and burn time per stage, at vacuum and at Cradle sea level.

**Tests:** the rocket equation for a known stage; a two-stage total; tank mass scales with volume; staging order for a three-stage stack; a blueprint without a capsule is rejected.

### 5. Flight physics, headless

- `sim/flight/forces.ts`: gravity from the parent body, thrust along the vessel axis with Isp interpolated by ambient pressure, and drag against the rotating atmosphere.
- `integrator.ts`: RK4 over position, velocity, angle, angular rate and mass. A step that crosses burnout is split at the burnout time.
- `attitude.ts`: reaction-wheel torque to angular acceleration.
- `sim/world/`: the world state, the command types and the fixed 60 Hz step.

**Tests:** a zero-gravity burn matches the rocket equation to 1 part in 10⁶; a 100-orbit coast drifts in energy by less than 1 part in 10⁹; a falling body reaches the analytic terminal velocity; thrust at sea level is lower than in vacuum by the Isp ratio.

### 6. Flight view

- `src/app/`: the main loop with a fixed-step accumulator and interpolation, and keyboard input turned into sim commands.
- `src/render/camera.ts`: floating origin, zoom, and rotation so that local "up" is screen-up near a surface.
- `src/render/flightView/`: the vessel drawn from its parts, engine exhaust, the ground and atmosphere drawn only for the visible arc, and a star background.
- `src/ui/`: the flight HUD. An attitude indicator with prograde and retrograde markers, altitude, vertical and horizontal speed, mission time, throttle and propellant.
- The velocity reference (orbit or surface) switches automatically by altitude and by key.
- The pause menu on Esc: resume, revert and a controls reference. The sim stops while it is open.
- The game pauses when its tab is hidden, the loop caps catch-up after a long frame, and the canvas follows window resizes.
- A readable error screen if the data files fail validation.
- A dev-only menu that loads test scenarios.
- A hard-coded test blueprint sits on the pad at Cradle.

**Done when:** you can launch, steer and crash in the browser at a steady 60 fps.

### 7. Staging, parachute, landing and SAS

- The stage command: decoupling splits off a debris vessel and applies the eject impulse to both halves.
- Debris runs in physics mode while near the active vessel. On rails, it is removed when its path meets the atmosphere or the surface.
- Parachute: deploying raises drag area; deploying above the safe speed destroys it.
- `contact.ts`: the pad holds the vessel until thrust exceeds weight. Touchdown within the speed and tilt limits means landed; anything else is a crash. A landed vessel moves with the rotating surface.
- `sas.ts`: hold, prograde and retrograde, as a damped controller driving the reaction wheel. Prograde and retrograde follow the current velocity reference.
- Vessels do not collide with each other.
- On-screen messages for events (stage separated, parachute deployed, parachute destroyed) and a simple explosion on a crash.
- A flight summary that states how the flight ended, with revert to launch and revert to builder.

**Tests:** separation conserves momentum; mass drops by the discarded stage; touchdown just inside and just outside each limit; SAS settles on a target heading; a vessel on the pad stays on the pad as Cradle rotates.

**Done when:** a suborbital hop lands under the parachute in the browser.

### 8. Builder and engineer's panel

- Builder operations (add, remove, resize, reorder) as pure functions in `sim/vessel/`, so they can be unit tested. Undo and redo keep a history of blueprints.
- `src/render/builderView/`: the grid, a part palette, drag to stack with snapping to top and bottom nodes, drag handles for tank length and diameter, and delete.
- `src/ui/`: the togglable engineer's panel, reading from `deltaV.ts`.
- Launch moves the design to the pad. Revert returns to the builder with the design intact.
- `sim/save/`: the versioned design format, with validation.
- `src/app/storage/`: IndexedDB storage. The design library saves, loads, renames and deletes named designs, and the design open in the builder is saved automatically.
- The test blueprint from step 6 becomes the starter rocket in the library.

**Tests:** each builder operation; undo and redo; the panel's figures equal the `deltaV.ts` output for the same blueprint; a design survives a save and load unchanged; a corrupt design is rejected with a readable message.

**Done when:** a rocket built from scratch launches, reverting brings it back, and it is still in the library after reloading the page.

### 9. Map view

- `src/render/mapView/`: bodies, the vessel's current conic sampled from its elements, apoapsis and periapsis markers with readouts, zoom, pan and focus.
- The flight HUD gains apoapsis and periapsis with the time to each.
- The M key switches between flight and map without pausing the sim.

**Done when:** you can fly to a stable Cradle orbit and confirm it from the map's periapsis readout.

### 10. Rails and timewarp

- `sim/orbit/events.ts`: the time at which an orbit next crosses a given radius, used for atmosphere entry, surface impact and SOI exit.
- `sim/world/rails.ts`: put a vessel on rails, advance it, and take it off.
- Warp levels: 1–4× stay in physics mode; 10× up to 100,000× use rails and are refused while thrusting, in atmosphere or in ground contact.
- Warp shortens its step to land exactly on the next event, then drops to 1× where needed.

**Tests:** physics → rails keeps position and velocity bit-for-bit; rails → physics matches the analytic state to 1 part in 10⁹; warp at the top level stops at atmosphere entry; a long warp leaves the orbit's elements unchanged.

### 11. Sphere of influence and trajectory patches

- SOI exit and entry transitions that re-express position and velocity relative to the new body.
- Encounter search: scan the vessel's path against Lumen's, then refine the crossing time with the root finder. The scan step is tied to how long an SOI crossing takes, so encounters are not skipped.
- `sim/orbit/patches.ts`: the predicted chain of up to three patches from the current state.
- The map draws each patch relative to its body, plus a closest-approach marker when there is no encounter.

**Tests:** absolute position and velocity are continuous across both transitions; the predicted patches match where warp takes the vessel; an encounter is still caught at the highest warp level.

### 12. Game saves

- `sim/save/`: the versioned save format for the whole world (time, vessels, orbits, debris), with validation and a migration path.
- Autosave on every scene change, every few minutes, and when the page closes.
- Quicksave and quickload on F5 and F9, and from the pause menu.
- Revert to launch, from a snapshot taken at liftoff.
- A main menu: continue, new game, and export or import of the save and the design library as files.
- A corrupt or unreadable save shows a readable error and leaves the previous autosave in place.

**Tests:** saving then loading gives an identical world; a loaded world continues bit-for-bit the same as the original over 10,000 steps; a fixture in the previous format version migrates; a corrupt save is rejected.

**Done when:** closing the tab mid-orbit and reopening the game continues the same flight, and quickload returns to the quicksave.

### 13. Maneuver nodes and the Lumen landing

- Click the orbit to place a node. Drag the prograde/retrograde and radial handles to set its Δv, drag the node to move it in time, and delete it.
- The map shows the patches that follow the node. The HUD shows Δv remaining, time to the node and estimated burn time, and the attitude indicator shows the burn direction.
- Nodes are part of the save.
- Warp stops shortly before a node.
- Landing on Lumen, and detection of the goal: landed on Lumen. Messages for entering and leaving Lumen's sphere of influence.
- Balance the five parts so the mission is achievable with a two- or three-stage rocket and some margin, and make sure the starter rocket can fly it.
- A headless end-to-end test: from the "low Cradle orbit" fixture, apply the node's Δv, warp, and arrive inside Lumen's SOI.

**Done when:** the full mission, from an empty builder to standing on Lumen, has been flown by hand in the browser.

## Before calling the milestone done

- All tests listed in `CLAUDE.md` exist and pass.
- The full mission has been flown in the browser on the reference machine.
- `CLAUDE.md` is updated: commands confirmed, any new decisions logged, and the next milestone written in.
