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

**N, the Neighborhood (2026-12-13, merged into `main` 2026-12-14):** a massless root body `neighborhood` (`space: true`) holds the stars at fixed positions: Halcyon at the origin (sphere 2×10¹² m) and Cinder, a red dwarf 0.42 ly away, with its tidally locked planet Gloam (air, a hot Sunward Basin, an icy night side). Between the stars a path is a straight line (`propagateKepler` with μ = 0, exact line–sphere entry in `orbit/spaceEvents.ts`); warp adds 10⁷× and 10⁸× there only (`world/deepWarp.ts`), dropping to 1,000,000× on entering a system. Light, heat and boil-off come from the vessel's own star (`starOf`, `bodyStarStateAt`). The map zooms out to the Neighborhood and the galactic disk (`render/mapView/mapScale.ts`, `stellarLayer.ts`, `starfield.ts`); the HUD shows the nearest star, speed and share of c (`world/interstellarReadouts.ts`); other stars are points in the sky (`render/flightView/farStars.ts`). Save format 27. Dev group "Interstellar" (five scenarios). Maneuver nodes, burn programs other than "Burn for Δv" and interstellar flip-and-burn are refused between the stars (Milestone R adds the planner). Plan: `docs/milestone-n.md`; handoff for continuing it: `docs/milestone-n-handoff.md`.

**R, Relativity (2026-12-14, branch `claude/milestone-r`, not merged):** above 1% of c (speed relative to the parent body, `relativity.thresholdFractionOfC` 0.01) a step integrates proper velocity u = γv (`flight/relativisticStep.ts`; below it every step is today's, bit for bit, checked by flight-check and a fingerprint of every scenario, `npm run bench:fingerprint`). Every vessel keeps its own clock, `clockLagS` (`world/shipClock.ts`; save format 28, absent = 0). Warp follows the flown crew's clock (×γ); batteries, boil-off, scoops and spool-up run on ship time; between the stars boil-off uses `boilOffInterstellarFloor` 0.02. Burn warp works between the stars up to 10⁸× (`world/burnWarp.ts`, a step at most one crew day). A flip and burn to a body of another star (`world/relPlanner.ts`, `relFlipBurn.ts`) tracks rapidity on the profile acosh(1 + 0.8·a·d/c²) to an arrival point 0.9 of the target star's sphere out, then hands over to today's flip and burn; the burn program panel takes a push (g) and a cruise (× c) and shows ship time, home time, top speed and propellant. The HUD shows the ship and home clocks, γ, home days per ship day and the distance seen from the ship (length contraction); the map labels the star with both distances; mission time is ship time. Above 1% of c the sky is aberrated and Doppler shifted per star point (`render/flightView/aberration.ts`). Dev group "Relativity" (four scenarios, infinite propellant). Plan: `docs/milestone-r.md`.

**A, Antimatter (2026-12-15, branch `claude/milestone-a` from `claude/milestone-r`, not merged):** antimatter is held only in Penning traps (`penning-trap-1`, `-2`, `-3`; Trap III sized by the player, weighing 5% of what it holds), shown in its own units (ng to t, `math/antimatter.ts`). A trap holding anything draws 100 W, 1 kW or 5 kW; it fails when its power stops, when a load passes its limit (15, 10, 6 g) or when it is destroyed, and its blast reaches 10 km × kg^(1/3), at most 20 km, destroying the holding vessel and everything in reach (`world/annihilation.ts`). Six accelerator rings (`accelerator-ring-1` to `-6`: 1 ng to 1 t a day, 10 kW to 1 GW) run on RTGs, fission reactors and the 250 MW Fusion Power Plant (burns D or He-3 at full rate while on); the Antimatter Reactor (5 MW from antimatter, started on 1 MJ of charge) powers traps, not rings (`world/antimatterUpkeep.ts`). Warp catch-up (`world/antimatterCatchUp.ts`) stops warp before the flown vessel's traps lose power and sets off background blasts at the end of the tick. Two new drives feed from two pools, fusion fuel and a trap (`vessel/feed.ts`): the Catalyzed Fusion Drive (2 MN, Isp 60,000 s on D, 120,000 s on He-3, 10⁻⁸ antimatter) and the Beam-Core Drive (8 MN, exhaust 0.6c, equal masses of D and antimatter); the Δv readout is relativistic for exhaust above 1% of c, and the trip planner counts both pools. Records: antimatter made, the first nanogram, gram and ton, the first trip to another star. Save format 29 (`vessel.machines`, the records). 11 tech nodes, 20,000 science. Part drawings, engine forms, the blast's flash and sound, trap and production lines in the part menu and antimatter units in the pump panel. Dev group "Antimatter" (four scenarios, real propellant). The reference beam-core ship (`world/antimatterShips.ts`, 91 t dry, 779 t full, 344 t of antimatter) flies 1 g from Cradle orbit to Cinder's arrival point in 1.33 years of ship time and 1.41 of home time, top speed 0.55c, mass ratio 7.7. Production: a Ring VI fills that ship in 344 days on four power plants and about 86 t of deuterium; a Ring V would take about 940 years. Plan: `docs/milestone-a.md`; next milestone's prompt: `docs/milestone-i-prompt.md`.

**I, Interstellar drives (2026-12-15, branch `claude/milestone-i` from `claude/milestone-a`, not merged):** the space between the stars holds a thin medium (`tuning.interstellar`, `math/interstellar.ts`): gas at about 0.1 atoms per cm³ and dust. Three field drives work only there (`world/fieldForces.ts`): the Bussard ramjet (`ramjet-scoop` with its fusion core, gathers hydrogen above 3% of c and burns it; its scoop drags), the magnetic sail (`magsail`, brakes against the gas, at most 2 g) and the light sail (`light-sail`, `light-sail-large`) pushed by the Laser Array I (1 GW on four fusion power plants, `world/laserLight.ts`; the beam works anywhere, aims at the target the player sets, and bodies do not block it). Above 5% of c dust wears the leading part of each column (`world/dust.ts`): Whipple Shields (2.5 m 5.25 t, 5 m 21 t) give up ablator first; above 10% of c rare large hits come from a seeded share per slot of path. Comms stay instant, but the data rate falls with speed (`comms.ts linkRate`, "Data rate" in the power panel). 9 tech nodes (32,700 science), Science mode only; science between the stars pays from the space body (500 low, 900 high, 6× sponsor). Records: the first ramjet and first sail trips to another star. Save format 30. Dev group "Interstellar drives" (four scenarios). A's beam-core scenario now carries a Whipple Shield (96 t dry, 784 t full) and its fingerprint was re-recorded with the user's yes. **The Milestone R Gloam stop is fixed** (`world/relFlipBurn.ts`): a trip from another star stops first in a circular orbit of the star 3 × the target's orbit out, waits until the target is within 35° of its own side, then flies today's flip and burn. Plan and "As built": `docs/milestone-i.md`; next milestone's prompt: `docs/milestone-t-prompt.md`.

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
- **Milestone N:** an exactly radial escape (zero sideways motion) breaks the orbital elements, so warp stops as "impact"; only a hand-made state can do this. Fast near-radial passes by a star are solved (2026-12-13 fix in `orbit/kepler.ts`). Long times count Cradle years (464 game days, about 116 Earth days): "12 y 140 d".
- **Milestone R arrival (fixed in I):** the last leg into a star system now waits in a circular orbit of the star 3 × the target planet's orbit out until the planet is on its own side (at most about one planet orbit, 2.7 days for Gloam), then flies today's flip and burn. A trip that arrives closer in than the staging point, or a planet with no stage inside half the star's sphere, still flies straight in as before.
- **Milestone I has not been seen in a browser:** the new part drawings, the sail and scoop forms, the beam, the dust readout and the "Data rate" line are checked by tests only.
- **Milestone I limits:** a light sail on rails that is not flown gets no push; bodies do not block the laser beam; dust does not destroy parts of vessels on rails that are not flown (their wear is kept and the part goes when the vessel is next flown); ramjet, magnetic sail and dust work only between the stars (light works anywhere); large dust hits come from a seeded share per slot of path, not a true random draw.
- **R's interstellar scenarios now take dust:** `relativity-coasting` and `relativity-braking` fly unshielded capsules above 5% of c, so they now wear (only the new `dust` record on the vessel differs in the fingerprint). They were left as they are; adding a Whipple Shield to them waits for the user.
- **Milestone A has not been seen or heard in a browser:** the part drawings, both engine forms and plumes, the blast's flash and its sound, the part-menu lines and the pump panel's units are checked by tests only.
- **Lopsided ships spin in burn warp:** a ship whose center of mass is off its axis turns under thrust, and in burn warp's long steps SAS cannot hold it, so it spins and loses push (older behavior, found in Milestone A). Build interstellar ships balanced (radiators and side parts in mirrored pairs).
- **Milestone A's reference ship uses Sphere Tanks** (7% dry) where the plan counted on inflatable spheres (2.5%); the trip still fits, with 9 t to spare.
- **Milestone R's moving sky has not been seen in a browser;** the engine light shader has still never been compiled either. While moving above 1% of c the galaxy band's faint glow is hidden (its dots stay).
- **Milestone N boil-off between the stars** (floor 0.25 before Milestone R, now 0.02 between the stars): deuterium about 0.125% a day, helium-3 about 0.25% a day, so a decades-long coast loses nearly all unprotected fusion fuel.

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
