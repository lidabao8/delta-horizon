# Milestone 1: First flight to Lumen

**Goal:** build a rocket in the builder, reach orbit around Cradle, transfer to Lumen, and land on it, inside a complete game shell (menus, saves, settings, audio, tutorial).

This file is the full specification and build order for Milestone 1. It is written so that a new session can build the whole milestone from it without any earlier conversation.

## How to pick this up

1. Read `CLAUDE.md` (the rules) and this file (the plan). `DESIGN.md` is the long-term vision; do not build from it.
2. Read `docs/handoff.md`: where things stand, how to check the game in the browser, and notes for the remaining steps.
3. Look at the status list below and at `git log`. Continue from the first unticked step.
4. This plan is approved. Work through the steps in order without asking for approval again. Ask the user only when you need to deviate from the plan or a decision here turns out to be wrong.
5. Finish each step completely: code, tests passing (`npm test`), `npm run build` passing, a look at the game in the browser for anything visible, then tick the step below and commit.
6. If you change a decision, a formula or a value in this file, update this file in the same commit. Record new decisions in the `CLAUDE.md` decisions log.
7. Every number in this file marked as a starting value is a hand estimate. Tests and playtesting decide the final values.

## Status

- [x] 1. Project skeleton
- [x] 2. Math and data
- [x] 3. Orbit core
- [x] 4. Vessel model
- [x] 5. Flight physics, headless
- [x] 6. Flight view
- [x] 7. Staging, parachute, landing and SAS
- [x] 8. Builder, engineer's panel and design library
- [x] 9. Map view
- [x] 10. Rails and timewarp
- [x] 11. Sphere of influence and trajectory patches
- [x] 12. Maneuver nodes and the Lumen landing (built and tested; the hand-flown flight from pad to Lumen is still to do, in step 18)
- [x] 13. Several flights, space centre and tracking station
- [x] 14. Game saves and main menu (export and import are covered by tests, not yet tried with real files in the browser)
- [x] 15. Settings, key rebinding and accessibility (75% and 200% scale looked at in step 18; a rebound key in flight after a reload is unit-tested only)
- [x] 16. Audio (every sound but the torn parachute triggered in the browser and measured on the audio buses, and the three sliders checked the same way; not yet heard by a person)
- [x] 17. Tutorial and hints (played in the browser from the main menu to a parachute landing with real clicks and keys, waiting time fast-forwarded by script; not yet played by a person)
- [ ] 18. Balance and full playthrough: built, awaiting the user's checks. Balance is settled and the whole mission is flown end to end by a scripted test. Still to do, by the user: fly the mission by hand, and check 60 fps on the reference machine.

## Scope

In the milestone:

- **Builder:** side-view grid, five parts (capsule, procedural tank, one engine, decoupler, parachute), stacking only, undo and redo, a starter rocket, a per-engine thrust limit.
- **Engineer's panel (togglable):** Δv and TWR per stage for vacuum and sea level, burn time, total mass.
- **Flight:** thrust with pressure-dependent Isp, gravity, drag, staging, SAS (hold, prograde, retrograde), parachute, touchdown check.
- **Orbits:** Cradle and Lumen, both rotating, patched conics, rails timewarp.
- **Map:** orbit display, maneuver nodes, Lumen encounter patch, closest-approach marker.
- **Several flights at once:** vessels persist, and you can switch between them, recover them or end them.
- **Space centre and tracking station:** the hub between flights.
- **Saving:** several named games, autosave and continue, quicksave and quickload, named manual saves, revert, a design library, export and import.
- **Game shell:** main menu, pause menu, flight HUD, event messages, flight summary.
- **Settings:** key rebinding, UI scale, graphics quality, fullscreen, audio volumes, accessibility options.
- **Audio:** sound effects and background music.
- **Tutorial:** a guided first launch and one-time contextual hints.

Not in the milestone: career (funds, science, reputation, contracts), the tech tree, game modes other than a plain sandbox, heat, Mach effects, crew, resources, other bodies, side attachment, symmetry, surface-mounted parts, docking, vessel-to-vessel collisions, comms, the transfer window planner, terrain, and Hardcore features.

## Starting values

### Bodies

| Body | Radius | Surface gravity | μ (m³/s²) | Rotation | Orbit |
|---|---|---|---|---|---|
| Cradle | 640 km | 9.81 m/s² | 4.0182 × 10¹² | 6 h, clockwise | none (root body) |
| Lumen | 180 km | 1.6 m/s² | 5.184 × 10¹⁰ | tidally locked | circular, radius 11,500 km, clockwise, period about 122,240 s (34 h) |

- **Direction:** Cradle spins clockwise and Lumen orbits clockwise, so that "east" is to the right on screen at launch. The sim still uses counter-clockwise-positive angles; these bodies simply have a negative direction.
- **Cradle atmosphere:** exponential, sea-level density 1.225 kg/m³, sea-level pressure 101,325 Pa, scale height 5,600 m, hard top at 70 km.
- **Launch site:** on Cradle's surface at body-fixed longitude π/2 (the top of the planet at time zero).
- **Lumen sphere of influence:** about 2,020 km.
- **Low Cradle orbit (80 km):** about 2,360 m/s, period about 1,915 s.
- **Cradle surface speed from rotation:** about 186 m/s.
- **Estimated mission Δv:** about 3,400 m/s to orbit, 880 m/s for the transfer, 310 m/s to capture at Lumen and 600 m/s to land. Roughly 5.2 km/s in total.

### Parts

| Part | Size | Dry mass | Key stats |
|---|---|---|---|
| Capsule | 1.25 m × 1.2 m | 800 kg | Reaction-wheel torque 5,000 N·m (the turn it gives is limited, see Rotation), crash tolerance 12 m/s |
| Tank (procedural) | diameter 0.6–2.5 m, length 0.5–12 m | 10% of propellant mass | Propellant density 1,000 kg/m³, crash tolerance 8 m/s |
| Engine | 1.25 m × 1.5 m | 700 kg | Thrust 400 kN vacuum, Isp 320 s vacuum / 280 s sea level, crash tolerance 8 m/s |
| Decoupler | 1.25 m × 0.2 m | 50 kg | Eject impulse 2,500 N·s |
| Parachute | 0.6 m × 0.4 m | 100 kg | Deployed drag area (Cd·A) 1,600 m², safe speed 600 m/s |

Every part also has `drag: { topCd, bottomCd }`: capsule 0.25 / 1.0, tank 0.6 / 0.8, engine 0.6 / 1.0, decoupler 0.6 / 0.8, parachute 0.35 / 0.8.

The parachute values were raised in step 7 from the first estimate (500 m², 250 m/s). The empty lander falls at about 270 m/s near the ground, so 250 m/s could only be met by deploying near the top of the arc, and 500 m² brought it down at 7.7 m/s against an engine crash tolerance of 8 m/s. With 800 m² the empty lander lands at about 6 m/s.

In step 18 (user decision) the parachute became self-opening and was enlarged. At 800 m² the fully fuelled starter lander came down at 9.3 m/s and was destroyed from any height, and a tail-first fall from 40 km or more never slowed below 350 m/s before the ground. Staging the parachute now **arms** it; it opens by itself once the vessel is descending, below the opening height (1,000 m above the ground), in air and slower than its safe speed. With 1,600 m² and 600 m/s the full lander lands at about 6.5 m/s and the empty one at about 4.3 m/s, and a tail-first fall from 115 km (the top of a straight-up first-stage hop) still ends in a landing. When it opens, SAS switches to retrograde on surface velocity, so the vessel hangs tail-down and lands upright.

The game has one engine type, so a lander's engine is far too strong for Lumen's gravity (a thrust-to-weight ratio above 50). Each engine therefore has a **thrust limit** (1–100%), set in the builder and stored in the blueprint. The engineer's panel and the sim both apply it.

### Starter rocket

Three stages, top to bottom. It should fly the whole mission with margin.

| Stage | Parts | Hand-estimated Δv (vacuum) |
|---|---|---|
| 3 (lander) | Parachute, capsule, tank 1.25 m × 2 m, engine at 10% thrust limit | 2,650 m/s |
| 2 | Decoupler, tank 1.25 m × 4 m, engine | 1,990 m/s |
| 1 | Decoupler, tank 2.0 m × 4 m, engine | 2,190 m/s |

Liftoff mass is about 25 t with a sea-level TWR of about 1.4.

### Tuning constants

Gameplay constants live in `data/tuning.json`, validated like the other data files. Starting values:

| Constant | Value |
|---|---|
| Side drag coefficient | 1.0 |
| Touchdown: max horizontal speed | 3 m/s |
| Touchdown: max tilt | 0.35 rad (20°) |
| Physics range around the active vessel | 5,000 m |
| SAS natural frequency | 2 rad/s |
| Velocity reference switches at | 30 km |
| Physics warp levels | 1, 2, 3, 4 |
| Rails warp levels | 10, 100, 1,000, 10,000, 100,000 |
| Maximum predicted patches | 3 |
| Encounter search window | 3 vessel orbits |
| Warp stops before a burn starts | 10 s |
| Warp stops before an impact | 30 s |
| Parachute opening time | 2 s |
| Armed parachute opens below | 1,000 m above the ground |
| Turning: angular acceleration from torque, kept between | 0.1 and 1.0 rad/s² |
| Autosave interval | 180 s |
| Camera aligns to local vertical below | 30 km (blending out by 60 km) |

## Physics reference

Constants: g₀ = 9.80665 m/s². The fixed step is 1/60 s.

### Forces on a vessel

- **Gravity:** a = −μ r / |r|³, from the parent body only.
- **Atmosphere:** altitude h = |r| − R. Below the top, ρ = ρ₀ e^(−h/H) and p = p₀ e^(−h/H). At or above the top, both are zero.
- **Thrust:** full-throttle mass flow is ṁ = thrustVac / (IspVac · g₀). Isp at pressure p is IspVac + (IspSl − IspVac) · clamp(p / 101,325 Pa, 0, 1). Thrust is throttle · thrustLimit · ṁ · g₀ · Isp(p), along the vessel's axis (cos θ, sin θ), where θ is the direction of the nose.
- **Drag:** the atmosphere moves with the body: v_atm = ω × r, with ω = ±2π / rotation period. With v_rel = v − v_atm, drag is −½ ρ |v_rel| v_rel · CdA. It is drag only: the force is always straight against v_rel, with no lift and no torque.
- **Drag area depends on shape and attitude.** With φ the angle between the nose and v_rel, CdA = end-on · cos²φ + side · sin²φ + parachute. End-on is the nose-first value when cos φ ≥ 0 and the tail-first value otherwise. Nose-first: walking down the stack from the top, each part contributes its `drag.topCd` times the ring of its face that sticks out beyond everything above it (π/4 · (d² − widest so far²)). Tail-first is the same walk from the bottom with `drag.bottomCd`. Side is the side drag coefficient times Σ diameter × height. The parachute's drag area ramps up linearly over its opening time and does not depend on attitude.
- **Only the lowest part can fire.** An engine runs only when nothing is attached below it. It drains every tank between itself and the next decoupler above, each by the same fraction.

### Rotation

- State is the angle θ and angular rate. Angular acceleration is torque / I.
- Torque is the steering command (−1 to 1) times the control torque. The control torque is the capsule's `torqueNm`, limited so that the angular acceleration it gives (torque / I) stays between the tuned minimum and maximum (0.1 and 1.0 rad/s²): a bare capsule does not spin up absurdly fast, and a full rocket can still be steered. A vessel with no `torqueNm` (debris) gets none. SAS uses the same control torque.
- I is the sum over parts of m(3r² + h²)/12 plus m·d², where d is the part's distance from the vessel's centre of mass along the axis.
- There is no aerodynamic torque. Rotation commands are ignored while landed.

### SAS

- **Off:** the vessel spins freely.
- **Hold, prograde, retrograde:** drive θ toward a target with a critically damped controller: commanded angular acceleration = ωₙ² · error − 2ωₙ · angular rate, converted to torque with I and clamped to the available torque. The error is wrapped to (−π, π].
- **Braking limit:** a heavy vessel with little torque cannot stop in time if it follows that law from far away, so the approach rate is also capped at √(2 · 0.7 · a_max · |error|), the speed it can still brake from. Written as 2ωₙ(wanted rate − rate), with wanted rate = sign(error) · min(ωₙ|error|/2, braking rate), this is the same controller near the target.
- **Steering wins:** while the player steers, SAS is idle. In hold mode the held direction becomes where the vessel will come to rest when the keys are released.
- **Default:** a new vessel starts in hold mode.
- **Velocity reference:** prograde and retrograde follow orbital velocity (relative to the parent body) or surface velocity (v − v_atm). The reference switches automatically when the vessel climbs or descends through the switch altitude, and by key.

### Integration

- RK4 over position, velocity, angle, angular rate and propellant mass. Commands apply at the start of a step. Mass, centre of mass and I are recomputed once per step.
- **Burnout:** if the propellant would run out during a step, split the step at the burnout time: integrate the first part with thrust and the rest without.
- During rails warp the vessel's angle is frozen.

### Ground contact

- **Contact** happens when any corner of the vessel's bounding rectangle reaches the body's radius.
- **Touchdown check**, using velocity relative to the rotating surface: the vessel lands if vertical speed is within the lowest part's crash tolerance, horizontal speed and tilt are within the tuning limits. Otherwise the whole vessel is destroyed.
- **Landed** vessels store the body, a body-fixed longitude and settle upright. Their inertial position and velocity follow the body's rotation.
- **Lift-off:** a landed vessel is released when its thrust along local vertical exceeds its weight. It starts with the surface point's velocity.
- The pad is an ordinary landed state at the launch site. Throttle works while landed, so a static fire drains propellant.

### Kepler propagation (universal variables)

Given r₀, v₀, μ and a time Δt:

1. r₀ = |r₀|, v_r0 = (r₀ · v₀) / r₀, α = 2/r₀ − |v₀|²/μ.
2. Solve for χ by Newton's method, with z = αχ²:
   - F(χ) = (r₀ v_r0 / √μ) χ² C(z) + (1 − α r₀) χ³ S(z) + r₀ χ − √μ Δt
   - F′(χ) = (r₀ v_r0 / √μ) χ (1 − z S(z)) + (1 − α r₀) χ² C(z) + r₀
   - Starting guess χ = √μ |α| Δt. For a hyperbola, where χ grows like log Δt, use the asymptotic guess sign(Δt) √−a · ln(−2μαΔt / (r₀·v₀ + sign(Δt) √(−μa) (1 − r₀α))) when it is valid and smaller.
3. Stumpff functions:
   - z > 0: C = (1 − cos √z)/z, S = (√z − sin √z)/√z³
   - z < 0: C = (cosh √−z − 1)/(−z), S = (sinh √−z − √−z)/√(−z)³
   - near zero (|z| < 0.01): use the series to z⁴: C = 1/2 − z/24 + z²/720 − …, S = 1/6 − z/120 + z²/5040 − …
   - C is computed in half-angle form, 2 sin²(√z/2)/z and 2 sinh²(√−z/2)/(−z), which avoids the cancellation in 1 − cos.
4. f = 1 − (χ²/r₀) C, g = Δt − χ³ S / √μ, then r = f r₀ + g v₀.
5. ḟ = (√μ / (|r| r₀)) (α χ³ S − χ), ġ = 1 − (χ²/|r|) C, then v = ḟ r₀ + ġ v₀.

Notes:

- For closed orbits, reduce Δt by whole periods first, to the range ±half a period.
- If Newton's method fails to converge, fall back to a bracketed root finder.
- Negative Δt works.
- Bodies use the same propagator: on load, their orbit elements are converted to a state vector at epoch.

### Orbital elements (2D, display only)

- h = x·v_y − y·v_x. Its sign is the direction (positive is counter-clockwise).
- ε = v²/2 − μ/r, a = −μ/(2ε).
- Eccentricity vector e = ((v² − μ/r) r − (r · v) v) / μ. Argument of periapsis is its angle. For a near-circular orbit, use the position's direction.
- Periapsis radius a(1 − e). Apoapsis radius a(1 + e) for e < 1. Period 2π√(a³/μ). Semi-latus rectum p = h²/μ, and r(ν) = p / (1 + e cos ν).

### Events

One function returns the next event for a vessel on a conic. Rails warp and map prediction both use it.

- **Radius crossings** (atmosphere top, surface, SOI exit): find the true anomaly where r(ν) equals the radius, then the time to reach it. Inbound crossings are before periapsis, outbound after. Time from true anomaly:
  - ellipse: tan(E/2) = √((1−e)/(1+e)) tan(ν/2), M = E − e sin E, n = √(μ/a³)
  - hyperbola: tanh(F/2) = √((e−1)/(e+1)) tan(ν/2), M = e sinh F − F, n = √(μ/(−a)³)
  - A root find on |r(t)| − radius using the propagator is an acceptable alternative.
- **SOI radius:** a · (μ_child / μ_parent)^(2/5).
- **SOI entry** (encounter search): there is no closed form.
  - Skip the search if the vessel's radius range cannot reach the child's orbit plus or minus its SOI.
  - Otherwise sample d(t) = |r_vessel(t) − r_child(t)| − r_SOI over the search window, with a step no larger than a quarter of the SOI radius divided by the largest relative speed.
  - Refine a sign change with the root finder. Track the minimum of d for the closest-approach marker.
- **Search horizon:** the end of the searched window is itself an event, so warp never runs past what has been searched.
- **Maneuver node:** the burn start time minus the lead time.
- **Unattended vessels:** a vessel on rails whose path reaches an atmosphere or a surface is destroyed at that moment, with a message.

### SOI transitions

- Leaving a child body: r′ = r + r_child(t), v′ = v + v_child(t), and the parent becomes the child's parent.
- Entering a child body: r′ = r − r_child(t), v′ = v − v_child(t).
- Enter only while moving inward and leave only while moving outward, so a vessel on the boundary does not flip back.

### Trajectory patches and maneuver nodes

- **Patches:** from the current state, find the next event, end the patch there, transform if it is an SOI change, and continue, up to the maximum patch count. Atmosphere entry and impact end the prediction with a marker.
- **Node:** a time plus prograde and radial Δv. At the node time, add prograde · v̂ + radial · n̂ to the velocity, where n̂ is perpendicular to v̂ and points away from the body. Patches after the node are drawn in a different colour.
- **One node per vessel.** It must lie on the first patch of the vessel's path. Changing body removes it.
- **SAS maneuver mode** (added in step 12): points the nose along the node's burn. It joins the SAS cycle only while a node exists.
- **When the burn starts:** thrust within a minute of the suggested start time counts as the node's burn. Earlier thrust does not.
- **Burning a node:** the node's Δv is fixed as an inertial vector when the burn starts. The HUD shows the remaining vector's length, and the attitude indicator shows its direction. The node completes when less than 1 m/s remains.
- **Burn time estimate:** t = m₀ (1 − e^(−Δv / (Isp g₀))) / ṁ for the current stage. The HUD suggests starting half that time before the node.

### Timewarp

- **Physics warp (1–4×):** run that many fixed steps per frame.
- **Rails warp (10× and up):** each frame advances by warp × frame time, shortened to land exactly on the next event across all vessels.
- Rails warp is refused while the active vessel is thrusting or inside an atmosphere; the warp level then stops at the fastest physics level. Landed vessels may warp.
- Opening the throttle or pressing the stage key during rails warp ends the warp first.
- Warp drops to 1× at atmosphere entry, at a node's lead time and when an impact is next. It continues across SOI changes.

## Data formats

All data files are validated with Zod on load. A failed validation shows a readable error screen.

**Parts** are a common header plus optional capability blocks:

```json
{
  "id": "engine-a",
  "name": "Engine A",
  "dryMassKg": 700,
  "diameterM": 1.25,
  "heightM": 1.5,
  "crashToleranceMS": 8,
  "engine": { "thrustVacN": 400000, "ispVacS": 320, "ispSlS": 280 }
}
```

- **`command`:** `torqueNm`.
- **`tank`:** diameter and length ranges, `propellantDensityKgM3`, `dryMassFraction`. Capacity is the cylinder volume times density.
- **`decoupler`:** `ejectImpulseNs`.
- **`parachute`:** `deployedDragAreaM2`, `maxSafeDeploySpeedMS`.

**Bodies** have `id`, `name`, `parent`, `radiusM`, `gravParamM3S2`, either `rotationPeriodS` with `rotationDirection` or `tidallyLocked: true`, an optional `atmosphere` block, an optional `orbit` block (`semiMajorAxisM`, `eccentricity`, `argPeriapsisRad`, `meanAnomalyAtEpochRad`, `direction`) and an optional `launchSite`.

**The starter rocket** is a blueprint in `data/starter-rocket.json`.

**Blueprints** are a format version, a name and a list of part instances. Each instance has an id, a `partId`, its `params` (tank diameter and length, engine thrust limit) and an `attachedTo` link naming the parent instance and node. Milestone 1 uses only the `top` and `bottom` nodes. A valid blueprint has exactly one capsule.

**Saves** are format version 2. Version 1 (before first-landing records and maneuver nodes) is kept as a fixture in `src/sim/save/fixtures/` and migrates on load. A save also holds the two worlds the revert buttons return to.

**Saves** are a format version plus the whole world: game time, every vessel (blueprint, state, mode, propellant, stage, parachute state), debris, maneuver nodes and the active vessel. Settings and the design library are stored separately from saves.

## Game flow

- **Main menu:** continue, new game, load, settings, import and export.
- **Space centre:** shows the game date and opens the builder, the launchpad and the tracking station.
- **Builder:** build or load a design, then launch.
- **Launchpad:** launches a design from the library. If a vessel is already on the pad, the game offers to recover it first.
- **Flight:** the flight view and the map.
- **Tracking station:** the map with a list of every vessel. You can fly one, recover one that is landed on Cradle, or end a flight. Timewarp works here.

Rules for several flights:

- Only the active vessel is controlled. Other vessels within the physics range run in physics mode without control. All others are on rails or landed.
- You can leave a flight or switch vessels only when the active vessel is landed, or is coasting above any atmosphere. Otherwise the pause menu offers revert or abandoning the flight.
- Vessels do not collide with each other and cannot dock.
- The game date starts at zero and is shown as a day number and a clock, with a 6-hour Cradle day.

Saving rules:

- A game has one autosave, one quicksave and any number of named manual saves.
- Autosave runs on every scene change, at the autosave interval, and when the page is hidden or closed.
- Revert to launch restores a snapshot of the whole world taken at lift-off. Revert to builder also reopens the design.
- Storage is IndexedDB for games and designs, and localStorage for settings. The game asks the browser for persistent storage.

## Controls

Default bindings. Every action goes through a bindings table so it can be rebound in settings.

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
| / | Stop timewarp |
| Tab | Toggle the engineer's panel |
| [ / ] | Switch to previous / next vessel in range |
| Esc | Pause menu |
| F5 / F9 | Quicksave / quickload |
| Delete | Delete the selected part or node |
| Cmd+Z / Shift+Cmd+Z | Undo / redo (builder) |
| Mouse wheel, drag | Zoom, pan (map and builder) |

The game must stop the browser's own action for bound keys (for example F5 reloading the page).

## Look and assets

- **No asset files.** Parts, bodies and effects are vector shapes drawn with PixiJS. All audio is synthesized with the Web Audio API. Text uses the system font stack, with tabular numerals for readouts.
- **Style:** dark, calm instrument-panel UI. Readouts are compact and always show units.
- **Colour is never the only signal.** Map markers differ by shape as well as colour.
- **Target:** a steady 60 fps on an M5 MacBook Air at native resolution.

## Steps

### 1. Project skeleton

- Set up Vite, strict TypeScript, PixiJS, Vitest and Zod, plus a `.gitignore`.
- `src/main.ts` opens a blank PixiJS canvas that fills the window and follows resizes, at the device pixel ratio.
- Add the boundary test: nothing under `src/sim/` imports PixiJS or references `document` or `window`.
- Add `.claude/launch.json` with a `dev` entry for `npm run dev`, so a session can open the game in its browser pane.
- Fill in the Commands section of `CLAUDE.md`.

**Done when:** `npm run dev` shows a blank page, and `npm test` and `npm run build` pass.

### 2. Math and data

- `sim/math/`: 2D vectors, angle wrapping, a bracketed root finder.
- `sim/data/`: Zod schemas for parts, bodies, tuning and blueprints, and a loader that returns a validated catalog. The app loads the JSON; the sim receives the catalog as an argument.
- `data/bodies.json`, `data/parts.json` and `data/tuning.json` with the starting values above.

**Tests:** the real data files load; a missing field, a negative mass and an unknown parent body are each rejected with a readable message.

### 3. Orbit core

- `sim/orbit/kepler.ts`: the universal-variable propagator.
- `sim/orbit/elements.ts`: elements from a state vector, and a state vector from elements.
- `sim/bodies/`: a body's position and velocity at time t, its rotation angle, the atmosphere model and the SOI radius.

**Tests:** energy stays constant across 1,000 propagated orbits; vis-viva holds at sampled points; propagating by one period returns to the start; the same checks pass for hyperbolic, near-circular and clockwise orbits; the body figures in "Starting values" come out as estimated.

### 4. Vessel model

- `sim/vessel/blueprint.ts` and `assemble.ts`: turn a blueprint into a vessel, sizing procedural tanks from diameter and length.
- `massProps.ts`: total mass, centre of mass, moment of inertia and bounding rectangle.
- `staging.ts`: generate the stage list from the stack. Each stage press either lights the lowest engine, or fires the lowest decoupler and lights the engine above it. The parachute is the last stage.
- `deltaV.ts`: Δv, TWR at ignition and burnout, and burn time per stage, at vacuum and at Cradle sea level, with the thrust limit applied.

**Tests:** the rocket equation for a known stage; a two-stage total; tank mass scales with volume; staging order for a three-stage stack; a blueprint without a capsule is rejected; the starter rocket's figures match the table above within a few percent.

### 5. Flight physics, headless

- `sim/flight/forces.ts`, `integrator.ts` and `attitude.ts`, as described in the physics reference.
- `sim/world/`: the world state, the command types, the fixed step, and a list of events produced by each step (stage separated, parachute deployed, landed, destroyed and so on). The UI, messages and audio consume these events.

**Tests:** a zero-gravity burn matches the rocket equation to 1 part in 10⁶; a 100-orbit coast drifts in energy by less than 1 part in 10⁹; a falling body reaches the analytic terminal velocity; sea-level thrust is lower than vacuum thrust by the Isp ratio; the same commands always produce the same world.

### 6. Flight view

- `src/app/`: the main loop with a fixed-step accumulator and interpolation, and keyboard input turned into commands through the bindings table.
- The loop pauses when the tab is hidden and caps catch-up after a long frame.
- `src/render/camera.ts`: floating origin in float64, zoom, and rotation to local vertical near a surface.
- `src/render/flightView/`:
  - the vessel drawn from its parts, and an exhaust plume that grows with throttle
  - the ground and atmosphere drawn only for the visible arc, never as one giant circle
  - regular surface markings and the launch pad, so ground speed and rotation are visible
  - a star field fixed in the inertial frame, and sky colour that fades with air density
- `src/ui/`: the flight HUD with an attitude indicator (prograde and retrograde markers), altitude, vertical and horizontal speed, game date and mission time, throttle, propellant, SAS mode and warp level.
- The pause menu on Esc: resume, revert and a controls reference. The sim stops while it is open.
- A readable error screen if the data files fail validation.
- In dev builds only: a menu that loads test scenarios, and a `window.__dh` handle exposing the world state and command dispatcher for checking the game from the console.
- Test scenarios are builder functions in `sim/world/scenarios.ts` that make a world from the current rocket and data, not stored JSON, so they cannot go stale while the world format is still changing. Stored fixtures begin with the versioned save format in step 14.
- Ground contact and the touchdown check (listed under step 7) are built here, because crashing needs them.
- A hard-coded copy of the starter rocket sits on the pad at Cradle.

**Done when:** you can launch, steer and crash in the browser at a steady 60 fps.

### 7. Staging, parachute, landing and SAS

- The stage command: decoupling splits off a debris vessel and applies the eject impulse to both halves.
- Debris runs in physics mode within the physics range. Outside it, debris goes on rails if it is above the atmosphere and is removed otherwise.
- Parachute: opening raises drag area over the opening time. A parachute that is out and moving through air faster than its safe speed is torn away. (Changed in step 18: staging arms the parachute, and it opens by itself when descending below the opening height and slower than its safe speed; see Parts.)
- Debris outside the physics range and above the atmosphere goes on rails (from step 10).
- `contact.ts`: pad hold, the touchdown check, lift-off and the landed state.
- `sas.ts`: hold, prograde and retrograde, with the velocity reference.
- On-screen messages for events, and a simple explosion on a crash.
- A flight summary that states how the flight ended, with revert to launch and revert to builder.

**Tests:** separation conserves momentum; mass drops by the discarded stage; touchdown just inside and just outside each limit; SAS settles on a target heading without oscillating; a vessel on the pad stays on the pad as Cradle rotates.

**Done when:** a suborbital hop lands under the parachute in the browser.

### 8. Builder, engineer's panel and design library

- Builder operations (add, remove, resize, reorder, set thrust limit) as pure functions in `sim/vessel/`. Undo and redo keep a history of blueprints.
- `src/render/builderView/`: the grid, a part palette, drag to stack with snapping to top and bottom nodes, drag handles for tank length and diameter, and delete.
- `src/ui/`: the togglable engineer's panel, reading from `deltaV.ts`, and the thrust-limit control for a selected engine.
- Launch moves the design to the pad. Revert returns to the builder with the design intact.
- `sim/save/`: the versioned design format, with validation.
- `src/app/storage/`: IndexedDB storage. The design library saves, loads, renames and deletes named designs, and the design open in the builder is saved automatically.
- The starter rocket is always present in the library.

**Tests:** each builder operation; undo and redo; the panel's figures equal the `deltaV.ts` output for the same blueprint; a design survives a save and load unchanged; a corrupt design is rejected with a readable message.

**Done when:** a rocket built from scratch launches, reverting brings it back, and it is still in the library after reloading the page.

### 9. Map view

- `src/render/mapView/`: bodies, the vessel's current conic sampled from its elements, apoapsis and periapsis markers with readouts, zoom, pan and focus on a body or vessel.
- Positions are computed in float64 relative to the camera before they reach PixiJS. Line widths and icons stay a constant size on screen.
- The M key switches between flight and map without pausing the sim.
- The flight HUD gains apoapsis and periapsis with the time to each.

**Done when:** you can fly to a stable Cradle orbit and confirm it from the map's periapsis readout.

### 10. Rails and timewarp

- `sim/orbit/events.ts`: radius crossings for atmosphere entry, surface impact and SOI exit.
- `sim/world/rails.ts`: put a vessel on rails, advance it, and take it off.
- The warp levels and rules from the physics reference, with the warp level shown in the HUD.

**Tests:** physics → rails keeps position and velocity bit-for-bit; rails → physics matches the analytic state to 1 part in 10⁹; warp at the top level stops at atmosphere entry; a long warp leaves the orbit's elements unchanged; a landed vessel stays on its surface point through a warp.

### 11. Sphere of influence and trajectory patches

- SOI exit and entry transitions.
- The encounter search and the search horizon.
- `sim/orbit/patches.ts`: the predicted chain of patches from the current state.
- The map draws each patch relative to its body, with markers for SOI changes, atmosphere entry and impact, plus a closest-approach marker when there is no encounter.
- Messages for entering and leaving a sphere of influence.

**Tests:** absolute position and velocity are continuous across both transitions; the predicted patches match where warp takes the vessel; an encounter is still caught at the highest warp level; a vessel on the boundary does not flip between bodies.

### 12. Maneuver nodes and the Lumen landing

- Click the orbit to place a node. Drag the prograde/retrograde and radial handles to set its Δv, drag the node to move it in time, and delete it.
- The map shows the patches that follow the node. The HUD shows Δv remaining, time to the node, the suggested burn start and estimated burn time, and the attitude indicator shows the burn direction.
- Warp stops before a burn should start.
- Landing on Lumen, and detection of the goal: a "Landed on Lumen" message and summary the first time it happens. The world keeps a list of bodies landed on (other than the root body), so each first landing is announced once.
- Scripted flights in `sim/world/mission.test.ts` fly the starter rocket from the pad to orbit, and from the transfer to a powered landing on Lumen, using only player commands.
- A headless end-to-end test: from the "low Cradle orbit" fixture, apply a node's Δv, warp, and arrive inside Lumen's SOI.

**Done when:** a flight from the pad to a landing on Lumen has been flown by hand in the browser.

### 13. Several flights, space centre and tracking station

- The world holds any number of vessels, following the rules in "Game flow".
- The space centre scene, the launchpad (with the recover prompt), and the tracking station with its vessel list, fly, recover and end-flight actions.
- Leaving a flight and switching vessels, including the check that the active vessel is in a state that allows it.
- Other vessels appear in the flight view and on the map, with labels.
- Rails warp takes the next event across all vessels, and unattended vessels are destroyed when their path reaches an atmosphere or a surface.

**Tests:** switching the active vessel changes nothing about either vessel's position or velocity; warp with three vessels stops at the earliest event among them; an unattended vessel on a path into the atmosphere is destroyed at the right time; recovering removes exactly one vessel.

**Done when:** you can leave one vessel in Cradle orbit, launch a second, and switch between them from the tracking station.

### 14. Game saves and main menu

- `sim/save/`: the versioned save format for the whole world, with validation and migrations.
- Several named games, each with an autosave, a quicksave and named manual saves, following the saving rules in "Game flow".
- The main menu: continue, new game, load, delete, and export or import of games and the design library as files.
- Save and load from the pause menu, and quicksave and quickload keys.
- A corrupt or unreadable save shows a readable error and leaves the other saves untouched.

**Tests:** saving then loading gives an identical world; a loaded world continues bit-for-bit the same as the original over 10,000 steps; a fixture in an older format version migrates; a corrupt save is rejected.

**Done when:** closing the tab mid-orbit and reopening the game continues the same flight, quickload returns to the quicksave, and an exported game imports cleanly.

### 15. Settings, key rebinding and accessibility

- A settings screen, reachable from the main menu and the pause menu, stored separately from saves.
- **Controls:** rebind any action, warn about conflicts, reset to defaults. The controls reference reads from the same table.
- **Display:** UI scale (75–200%), graphics quality (effects and star density), fullscreen.
- **Audio:** master, effects and music volume.
- **Accessibility:** a colour-vision-safe palette option, reduced flashing effects, and scalable text through the UI scale.
- **Gameplay:** turn the tutorial and hints on or off, and reset them.

**Tests:** bindings round-trip through storage; a conflicting binding is detected; unknown settings from an older version fall back to defaults.

**Done when:** a rebound key works in flight after a reload, and the UI is usable at 75% and 200% scale.

### 16. Audio

- `src/audio/`: a small engine on the Web Audio API that reacts to sim events and state. Nothing in `src/sim/` knows about audio.
- **Effects:** engine rumble that follows throttle and becomes muffled in vacuum, wind that follows dynamic pressure, staging, parachute, touchdown, explosion, warning tones and UI clicks.
- **Music:** a quiet generative ambient track, with separate moods for the menu, the builder and flight.
- The audio context starts on the first user input, as browsers require. Audio stops when the game is paused or the tab is hidden.

**Done when:** every listed sound plays at the right moment in the browser, and the three volume sliders work.

### 17. Tutorial and hints

- **Guided first launch:** offered on a new game. It walks through the builder with the starter rocket, launch, staging, the parachute and landing, highlighting the relevant control or panel at each step.
- **One-time hints:** first time above the atmosphere, first stable orbit, first time in the map, first maneuver node, first Lumen encounter, first approach to Lumen's surface.
- Each hint can be dismissed, and the settings can turn them off or reset them. Progress is stored with the settings.

**Tests:** hint triggers fire once for the right sim events; a reset makes them fire again.

**Done when:** a new game can be played from the main menu to a parachute landing by following the tutorial alone.

### 18. Balance and full playthrough

How the questions collected while building were settled (2026-11-13):

- **Steering (user decision):** the control torque is limited so that torque / inertia stays between 0.1 and 1.0 rad/s². A bare capsule (raw 29 rad/s²) is held to 1.0; the full starter rocket (raw 0.011 rad/s²) gets 0.1. The ascent's push east is now 1 to 2 seconds of steering (60 to 120 steps in `mission.test.ts`) instead of 5.
- **Parachute and re-entry (user decision):** the parachute arms when staged and opens by itself once descending below 1,000 m, in air and slower than its safe speed; SAS then turns to surface retrograde. Retuned to 1,600 m² and 600 m/s (see Parts). This also settles slow descents: the canopy opens low, so a descent under it takes about 2 to 3 minutes at 1×, under a minute at 4× physics warp.
- **The whole mission:** `mission.test.ts` flies the starter rocket from the pad to orbit, waits for the transfer window, burns for Lumen, corrects on arrival and lands, and keeps about a quarter of the lander's propellant (some 900 m/s) despite a wasteful approach. Longer tanks only added 100–190 kg at touchdown, so the starter rocket is unchanged.
- **Lumen's start position:** no change needed. Seen from low orbit, the transfer window comes round once per orbit (about 32 minutes).
- **Map clutter:** a map label that would cover one already drawn steps down a line.
- **Performance:** with 12 vessels (4 in physics), a frame costs 2–6 ms of main-thread time in the flight view and the map, against 16.7 ms for 60 fps. Measured in the dev browser pane, not on the reference machine.
- **Interface scale:** the scale in use is capped to what fits the window (660 px wide and 460 px high at 100%), so 200% is used in full only in a window at least 1,320 × 920 px; the slider still shows the chosen value.

- Tune the parts, the starter rocket and the tuning constants so the mission is achievable with margin by a new player, and landing on Lumen is controllable.
- Fly the whole mission by hand in the browser, from a new game to standing on Lumen, using only what the game teaches.
- Check performance against the 60 fps target with several vessels in flight.
- Update this file's starting values to the final ones.

## Before calling the milestone done

- Every step above is ticked.
- All tests listed in `CLAUDE.md` exist and pass, and `npm run build` passes.
- The full mission has been flown in the browser on the reference machine.
- `CLAUDE.md` is updated: commands confirmed, new decisions logged, and the user asked what the next milestone should be.
