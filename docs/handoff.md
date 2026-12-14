# Handoff: where things stand

Short on purpose. **Search this file for the area you're working on; don't read it whole.** The full notes from every milestone (what each holds, its known limits, "not looked at" lists and the 118 hand checks) are in `docs/archive/handoff-milestones.md` and `docs/archive/handoff-history.md`. Each finished milestone's plan is `docs/archive/milestone-N.md`. Every decision is in `docs/decisions.md`. Rewritten 2026-12-03.

## What is built

- **1–5, 3b:** flight physics (RK4, drag, Isp vs pressure), orbits and rails warp, patched conics, map and maneuver nodes, career (funds, science, tech, launchpads), side boosters, crossfeed, legs, the builder.
- **SFS:** the free builder (drag anywhere, loose sections, grid, mirror).
- **7:** rendezvous and docking (ports, RCS, undocking).
- **8:** science depth, game rules chosen at creation, Science mode.
- **10:** atmosphere, heat (shields, ablator), structure (joint loads break parts).
- **11:** Halcyon is the root star and Cradle the home world (`home: true`); Ember, Vesper, Rust with Flint and Ash, Pip; the system map (N), rails warp to 1,000,000×.
- **9:** charge (`chargeJ`), batteries, solar, fuel cell, probe cores, antennas and relays with a line-of-sight comm network.
- **6, S, PA:** lit and shaded parts, engine forms, particles, sky curve. Every part is drawn in code from one kit in `src/render/parts/` with three detail tiers; part sprites exist but no part uses them. Dev gallery at `/gallery.html`.
- **6b:** landed screen delay, fast path refresh while thrusting, "Center view here".
- **18, first pass:** balance audit, no value changed. Findings F1–F12 and proposals P1–P8 wait for the user in `docs/balance-audit.md`.
- **12t:** Heavy, Nuclear and Ion engines, Resistojet, RTG, Large Solar Array, Fission Reactor with Radiators, Reaction Wheel, Inflatable Heat Shield, Adapter, tanks to 5 m. The Gimbal Engine and Thrust vectoring are retired (hidden, kept for old saves).
- **UX:** part search, subassemblies, design cards, pre-launch checklist, launch clamps, action groups (1–9), camera modes (C), zoom to fit (H), flags, records, lights and night, three autosaves.
- **LF:** WebGL part lighting, persistent debris (falls in physics out to `tuning.debrisRangeM`, 150 km), real terrain (`bodies/terrain.ts`), tank colors, crew portraits, SFS-style space center.
- **KS:** science only from experiments, per subject (experiment × body × situation × biome), KSP's payouts and body multipliers, crew report, run then Send.
- **After KS (2026-12-01):** careers start with a solid motor (`start` node); real propellant densities (save format 20); crashes break up part by part; SFS-style re-entry and aero effects; warp to points on later patches.

**12p (2026-12-03):** the transfer planner: target any moon or planet on the map; the panel shows the window, Δv, flight time and a capture estimate; Place node aims the node against the real prediction; Warp to window (`docs/milestone-12p.md`).

**Not built:** the rest of Milestone 12 (porkchop plot, aerocapture prediction), Milestones 13 and later (`docs/roadmap.md`). Every liquid engine gimbals (2–6°; the solid motor, ion engine and resistojet don't), and RCS has an off switch (B key, HUD light, "No RCS" game option).

**Fusion (2026-12-04):** the fusion milestone (`docs/milestone-fusion.md`: fusion fuels D and He-3 with boil-off, burn warp, the gas giants Tempest, Titanus and Aster, and their moons from 2026-12-13) is built in its simplest working form. Gemini is doing the polish jobs in `docs/fusion-gemini-jobs.md`; Claude wires them in afterwards.

**N, the Neighborhood (2026-12-13, branch `claude/milestone-n`):** a massless root body `neighborhood` (`space: true`) holds the stars at fixed positions: Halcyon at the origin (sphere 2×10¹² m) and Cinder, a red dwarf 0.42 ly away, with its tidally locked planet Gloam (air, a hot Sunward Basin, an icy night side). Between the stars a path is a straight line (`propagateKepler` with μ = 0, exact line–sphere entry in `orbit/spaceEvents.ts`); warp adds 10⁷× and 10⁸× there only (`world/deepWarp.ts`), dropping to 1,000,000× on entering a system. Light, heat and boil-off come from the vessel's own star (`starOf`, `bodyStarStateAt`). The map zooms out to the Neighborhood and the galactic disk (`render/mapView/mapScale.ts`, `stellarLayer.ts`, `starfield.ts`); the HUD shows the nearest star, speed and share of c (`world/interstellarReadouts.ts`); other stars are points in the sky (`render/flightView/farStars.ts`). Save format 27. Dev group "Interstellar" (five scenarios). Maneuver nodes, burn programs other than "Burn for Δv" and interstellar flip-and-burn are refused between the stars (Milestone R adds the planner). Plan: `docs/milestone-n.md`.

## Waiting for the user

- The balance-audit proposals P1–P8 and five open questions (`docs/balance-audit.md`).
- The focus is Science and Sandbox; no career work for now.

## Flight checks

75 of the 107 flight checks fail as of 2026-12-03 (records stopped being re-recorded on 2026-11-30). The user chose not to re-record them, so `npm run flight-check` can show a change only in the other 32. Say so in a Flight impact line when a change touches what only the failing checks cover.

## Known limits worth remembering

- Landed vessels stay upright on slopes; no cast shadows between parts; crew portraits are derived, not saved.
- Rails warp removes falling debris.
- A rails vessel whose periapsis lies within an airless world's hills counts as an impact.
- The Δv readout ignores charge; a capsule with no charge keeps its reaction wheel.
- No separate waste-heat state: radiators set the reactor's output and cool the nuclear engine.
- Vesper aerocapture has no corridor (F12).
- Sound has never been heard by a person; most hand checks have never been done by the user.
- **Milestone N:** the Kepler solver throws ("could not bracket the solution") on a near-radial hyperbola at interstellar speeds (2,000 km/s passing within about 10⁹ m of Cinder), and an exactly radial escape from Halcyon warp-stops as "impact". The scenarios aim 2×10¹⁰ m to the side; a fix in `orbit/kepler.ts` waits for the user. Long times count Cradle years (464 game days, about 116 Earth days): "12 y 140 d".
- **Milestone N boil-off between the stars** (floor 0.25, unchanged): deuterium about 0.125% a day, helium-3 about 0.25% a day, so a decades-long coast loses nearly all unprotected fusion fuel.

## Most likely to feel wrong to a human

- Hovering over Lumen (10–17% throttle, and the throttle moves 50% per second).
- Steering rate (`turnAcceleration` 0.1–1.0 rad/s²): twitchy or sluggish?
- The parachute opens only below 1 km; SAS switches to retrograde when it opens.
- Career money stops mattering after first orbit (the funds floor, F3/F4).
- Warp slowing to 4× by itself about 10 s before a fast impact.

## How the game is put together

- `src/app/game.ts` is the shell: modes (`menu`, `spaceCentre`, `builder`, `flight`, `tracking`), overlays, saving, settings, audio, hints, tutorial, career screens. Start reading here.
- `src/app/flightScene.ts` owns the world while flying or tracking (steps it with `tickWorld`, builds the flight and map frames, holds the revert point). `src/app/builderScene.ts` owns the design and its undo history and applies research limits.
- `src/sim/world/`: `state.ts`, `commands.ts`, `step.ts`, `advanceVessel.ts` (forces, parachute, steering, touchdown, crashes), `warp.ts` (`tickWorld`, which also runs the career update), `fleet.ts` (recovery pays out here), `soi.ts`, `rails.ts`, `readouts.ts`, `scenarios.ts`, `charge.ts`, `comms.ts`.
- `src/sim/career/`: `state.ts`, `tech.ts`, `costs.ts`, `science.ts`, `milestones.ts`, `update.ts`, `launch.ts` (launch refusal, funds floor, launchpad).
- Sim events (`src/sim/world/events.ts`) drive messages (`src/ui/eventMessages.ts`), sounds (`src/audio/eventSounds.ts`), hints and the tutorial. Both switches are exhaustive: a new event type must be handled in both.
- Part drawing: `src/render/parts/` (one kit, three detail tiers). Effects: `src/render/effects/`, `src/render/flightView/flowFx.ts`.

## Checking the game in the browser

- Start it with the `dev` entry in `.claude/launch.json` (the preview tool), at http://localhost:5173. `dev-alt` starts a second server on 5174 if the port is taken.
- The dev build exposes `window.__dh`: `world`, `readouts`, `audio`, `dispatch(command)`, `loadScenario(id)` (`pad`, `low-orbit`, `falling`, `transfer`, `career-pad`, `career-late`, `side-parts`, `lumen-legs`, `crowd`, and more in `scenarios.ts`) and `advance(steps, heldActions)`.
- The game steps only when the page animates; a hidden pane runs at about one frame a second. Use `advance` to move time, real key presses for keys, a real click to start audio.
- Scope DOM button lookups to `.overlay` or the panel in question: the hidden main menu has buttons with the same names.

## Conventions that are easy to miss

- A change to what is saved needs a new `SAVE_FORMAT_VERSION`, a migration in `src/sim/save/game.ts`, a fixture of the old version and the schema in `src/sim/save/worldSchema.ts`.
- New tuning constants go in `data/tuning.json` and `src/sim/data/tuningSchema.ts`. Career numbers go in `data/career.json` and `data/tech.json`.
- After a data change, regenerate the balance table (command in `CLAUDE.md`).
- Flight- or balance-sensitive work ends with a Flight impact line (`CLAUDE.md`).
