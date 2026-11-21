# Milestone 6: Visual effects (graphics stage 1: no image files)

> **APPROVED 2026-11-20 (the user: "i give permission to build it").** Drawing only: nothing under `src/sim/` imports an effect, no golden or expected value changes. The user cannot play-test now, so every step is looked at in the browser pane and the handoff says what was not looked at. The frame-rate hand check (2) on the real MacBook Air is still owed.

**Goal:** the flight view and map look like one consistent, lit, slightly 3D world, engines are told apart at a glance, and exhaust, sky and re-entry react to the real sim state, all within a frame budget.

## Rules and starting values

- **Budget.** Effects add under about 2 ms per frame at High quality in the browser pane (measured with the Dev panel's draw ms before and after). Every effect scales with the graphics quality (`low` / `medium` / `high`) and the reduced-flashing setting.
- **One particle layer** (`src/render/effects/particles.ts`) with a hard cap: **High 120, Medium 60, Low 0** live particles for all exhaust and RCS together. A few large soft particles (one shared generated soft-dot texture), none for engines off screen, none under reduced flashing except a steady plume (no flicker, no puffs).
- **One colour source per body** for sky (flight) and atmosphere ring (map): `skyLowColor` / `skyHighColor` from `data/bodies.json`, through one pure function `skyColourAtDensity` in `src/render/sky/skyColour.ts`. New drawing-only fields per body in `appearance` (Zod, optional): `haloColor`, `starTint` are not needed; every body with an atmosphere already has sky colours or falls back to its ground colour.
- **Continuous sky.** Colour and opacity are continuous functions of air density (already a 256-row strip); banding is removed by raising the strip to 1024 rows with ordered dither noise added in the texture, and by more ring vertices where the fade is steepest. The colour fade runs on `density^0.4` (later than today's `sqrt`) so the flight sky stays blue longer; tuned by screenshot against the map ring at the same altitude.
- **2.5D light.** One light direction (screen-left-up, `LIGHT = (-0.6, 0.8)`), later bent to the real sun direction (`src/sim/power/sunlight.ts`, read only). Cylinders get a horizontal gradient (highlight at 30% from the lit side, shade on the far edge), cones and bells likewise, planets a radial gradient plus a soft halo ring. Done with a few cached gradient textures, not shaders.
- **Engines** each get their own silhouette, drawn by one function per kind in `src/render/flightView/engineGraphic.ts`: Engine A (medium bell with a turbopump block), Gimbal (same bell on a swivel mount with two actuator rods), Vacuum (wide long extension nozzle), Lander (short, stubby, with a wide skirt), Solid motor (a casing with a short fixed nozzle). Pure functions of the part's size, so tests can check outlines differ.
- **Shrouds.** An engine directly above a stack decoupler draws a shroud (a cylinder skirt as wide as the decoupler, covering the engine to the bell's mid-length) that is part of the decoupler's drawing, so it leaves with it. No change to drag, mass or staging.
- **Exhaust.** The plume shape depends on thrust and pressure (tight and bright in thick air, wide and faint in vacuum, optional shock diamonds at High in the tight regime); smoke or spark particles come only from the particle layer.
- **Gimbal.** The nozzle swings by the gimbal deflection, a drawing of existing sim state: a pure readout `gimbalCommand` (steering torque demand over the limit, −1 to 1) added to `FlightReadouts` if no existing value gives it; never stored in the world.
- **RCS.** A puff from the nozzle(s) that fire for each translate and turn command (a small, short-lived particle; same cap).
- **Re-entry glow** is driven by `FlightReadouts.heatFraction`, `plasmaBlackout`, `shieldLeft` only (no second source). Reduced flashing: steady, no flicker.
- **Star field:** three layers (far, mid, near) shifting very slightly with the camera focus (parallax of at most a few pixels per layer), with brightness classes.

## Steps

| # | Step | Done when |
|---|---|---|
| 6a | Shared light and shading helpers; every existing part drawn shaded (cylinders, cones, probe, solar, dish, battery, heat shield, fairing, overlays); tests for the pure helpers | Seen in builder and flight; tests pass |
| 6b | Five distinct engine forms; shrouds on decouplers | Each engine readable at a glance in the palette and in flight |
| 6c | Sky: continuous, dithered, later colour fade, shared colour function with the map ring; per-body sky; the shaded planet and halo on the map | Screenshots at several altitudes show no layers; flight sky and map ring match |
| 6d | Particle layer, enhanced plume, RCS nozzle puffs, quality scaling, cap measured | Cap held and frame cost measured |
| 6e | Gimbal swing (builder and flight) | Nozzle follows steering in a scripted flight |
| 6f | Re-entry glow from the heat model; parallax star layers; sunlight-side lighting | Seen on a re-entry scenario and at 4× warp |

## Golden and test impact

None expected: the render code is not read by the sim. `npm test` must stay at 1,340+ tests with no golden re-recorded.

## Hand checks (from 84)

84. Frame rate at each quality level on the MacBook Air. 85. The sky from pad to orbit, no visible layers. 86. The flame and particles at 4× warp. 87. The effects on every world (Ember, Vesper, Rust and moons). 88. Each engine recognizable in the palette and in flight. 89. Gimbal swing visible during a steered burn. 90. RCS puffs match the keys pressed. 91. Decoupler shroud leaves with the stage.

## Before calling it done

Advisor consulted; docs, handoff, design-status, CLAUDE.md updated; frame cost reported.

## Built (what differs from the plan above)

All of 6a to 6f built 2026-11-20 (commits on `main`). What differs from the plan:

- **6a:** shading is a fixed set of five translucent bands per solid of revolution (`flightView/shading.ts`), not gradient textures: cheaper, and it works through the upside-down and turned-part drawing wrappers. The light is fixed upper-left; bending it to the real sun direction was **not done** (parts keep one light).
- **6b:** `engineKind` picks the form from the part's numbers (solid, gimbalDeg, Isp ratio above 1.8, thrust at or below 60 kN), so a new engine gets the nearest form. Shroud = a skirt drawn by the decoupler over the engine above it (`isShrouded`).
- **6c:** the flight sky strip is 1024 rows by 64 columns with fixed dither noise; colour mix is `density^0.3`, opacity `1 - exp(-5 d^0.4)` (`render/skyColour.ts`, tested for step size between rows). The map's atmosphere is six stacked discs from the same curve (`atmosphereRings`), and map planets are shaded balls lit toward Halcyon. No new `bodies.json` fields were needed.
- **6d:** cap 120 / 60 / 0 (high / medium / low), none under reduced flashing; measured peak 22 for one engine at the pad. Smoke only (no sparks); RCS jets by nozzle and key; shock diamonds at high quality. Particles live in game time and are cleared above 0.5 s per frame (fast warp).
- **6e:** the gimbal swing is derived from the change in the vessel's spin between two frames (no aerodynamic torque exists), smoothed. **Not done: the builder shows the nozzle at rest** (no demo swing). Gimbal engines under a decoupler's shroud do not swing (hidden). New dev scenario `gimbal-pad`.
- **6f:** re-entry glow already ran from the heat model (Milestone 10: `heatLook`), left as is. Star parallax: the far batch is fixed, the two nearer batches slide 3e-5 and 7e-5 px per metre, tiled 2x2 so the wrap never shows.

**Frame cost (browser pane, High quality):** the Dev panel's draw time is about 0.4 ms on `side-parts` with three engines lit (17 live particles) and about 0.5 ms on `crowd` ("Many flights"), with the particle cap at 120 or forced to 0 alike (the effects are not measurable CPU-side), against a 2 ms budget; the pane itself runs at 2 to 17 fps while scripted, so the real-machine check (hand check 2 and 84) is still owed.

**Not looked at:** every world's sky (only Cradle), the RCS jets at a readable zoom, the re-entry glow, 4x warp, the gimbal swing at its 6 degree size, a crowded scene's frame cost.
