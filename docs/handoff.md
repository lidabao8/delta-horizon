# Handoff: where things stand

Search this file for your area, or read one section. Rewritten 2026-12-21 against the code and git history. Every decision is in `docs/decisions.md`. The longer notes this file used to hold are in `docs/archive/handoff-2026-12-21.md` (fusion, N to X) and `docs/archive/handoff-milestones.md` (1 to 18).

**All work is merged into `main`.** No branch holds unmerged work (checked 2026-12-21). Formats: save 34, design and blueprint 5, workbench 3.

## What is built

| Area | What there is | Plan |
|---|---|---|
| 1–5, 3b, SFS | Flight physics, orbits, rails warp, patched conics, map and nodes, science and tech, side boosters, crossfeed, legs, the free builder (grid snap, no root part, mirror) | `docs/archive/` |
| 7–11 | Docking and RCS, experiments and game rules, power and comms, heat and structure, the inner system | `docs/archive/` |
| 6, S, PA, LF, UX, KS | Part art drawn in code, terrain, lights, action groups, camera modes, records, science per subject | `docs/archive/` |
| 12t, 12p | Nuclear and ion engines and other parts; the transfer planner | `docs/archive/milestone-12t.md`, `docs/milestone-12p.md` |
| Fusion | D and He-3 with boil-off, burn warp, Tempest, Titanus, Aster and their moons | `docs/milestone-fusion.md` |
| N | The Neighborhood: stars at fixed places, Cinder and Gloam, warp to 10⁸× between stars, the stellar map | `docs/milestone-n.md` |
| R | Relativity above 1% of c, a clock for every vessel, trips to other stars | `docs/milestone-r.md` |
| A | Penning traps, accelerator rings, Fusion Power Plant, catalyzed fusion and beam-core drives | `docs/milestone-a.md` |
| I | Ramjet, magnetic and light sails, laser array, dust and Whipple Shields, data rate | `docs/milestone-i.md` |
| T | The Twins, Lantern (pulsar beam), the Maw (horizon), clocks slowed by gravity | `docs/milestone-t.md` |
| X | 60 tech nodes, 68,543 science, Deep space branch, Droplet Radiator, Deep Space Dish | `docs/milestone-x.md` |

**After X (2026-12-15 to 12-21).** Search `docs/decisions.md` by date or word:

- **Flight plans:** plans of steps (burn, coast, brake, program) made on the map with handles; burn programs run by the sim (`world/burnPlan.ts`, `burnProgram.ts`, `flightPlanning.ts`).
- **Flight:** a blocked engine fires and its exhaust heats the part in the way; revert returns to the pad, with Undo revert; a g-force meter.
- **Rebalance (12-19):** chemical parts are closer to KSP, with a new starter rocket. The prompt it came from is done.
- **Parts:** six beam and panel parts placed by two ends, drawn in front of or behind other parts. Smarter auto staging and decoupler shrouds.
- **Interstellar gaps closed (12-19):** Relativistic navigation gates the trip planner to other stars and the HUD ship clock (Science and Career); planets block laser beams; unflown lit sails are pushed (`world/backgroundSails.ts`); dust cuts parts off unflown vessels (`world/backgroundLoss.ts`); two experiments of their own pay between the stars.
- **Look:** a flow shader for re-entry and Mach effects, cycling menu scenes, background mountains, a lens shader round the Maw on the map, faster map drawing.
- **New game** offers Science and Sandbox only (12-20). Career's code, tests and old saves stay.
- **3D look, L0–L6 (12-20, 12-21):** Settings > Display > 3D look, off by default until the user has tried it. Flight, the map's worlds and the builder's rocket are drawn in 3D over the same 2D physics; particles, labels, markers and the menu backdrops stay 2D. The parts are in `gallery3d.html`, published with the game.

**Not built:** the rest of Milestone 12 (porkchop plot, aerocapture prediction), and Milestones 13 to 17 (`docs/roadmap.md`).

## Waiting for the user

- Try the 3D look and say whether it should be on by default.
- Choose the next work.
- Decide what to do about the 12 flight checks that fail on the Mac (below).

## Flight checks

**77 checks. On 2026-12-21, on the user's Mac: 65 pass, 12 fail. Flight itself has not changed.** The records were redone on 2026-12-20 in a cloud session, where all 77 passed, and the baseline says 0 failing. The Mac rounds the last digits of some sums differently, and those checks compare every digit. Proof: the commit that made the records (`a87e31c`) fails the same 12 on the Mac, and no sim code or data has changed since.

So on the Mac `npm run flight-check` prints "CHANGED BY THIS WORK (12)" with nothing changed:

- `golden.test.ts`: lumen-tilted-touchdown, node-burn, starter-ascent, starter-early-drops, three-tanks
- `goldenFree.test.ts`: side-engine
- `goldenMission.test.ts`: the Cradle to Lumen mission
- `goldenReturn.test.ts`: the Lumen return
- `goldenSideParts.test.ts`: boosters-ascent, boosters-crossfeed-ascent, legs-stowed-landing
- `goldenWarp.test.ts`: on the way to the moon at the top level

**How to check a change on the Mac:**

1. `npm run flight-check`: exactly these 12 should fail. Any other is a real change.
2. `COMPARE_GOLDEN=1 npm run flight-check` allows a difference of one part in 10⁹. Exactly 2 should fail: the Lumen mission and the Lumen return, where rounding grows over a long flight. Any other is a real change.
3. Those two long flights cannot show a small change on the Mac. When a change touches what only they cover, say so in the Flight impact line, or run flight-check in a cloud session.

## Known limits worth remembering

**Flight and vessels**
- Crew portraits are derived, not saved. The 2D look has no cast shadows between parts; the 3D look does.
- Rails warp removes falling debris. A rails vessel whose periapsis lies within an airless world's hills counts as an impact.
- The Δv readout ignores charge; a capsule with no charge keeps its reaction wheel.
- Radiators set the reactor's output and cool the nuclear engine; there is no separate waste heat.
- Vesper aerocapture has no corridor.
- A ship whose center of mass is off its axis spins in burn warp, because SAS can't hold it in the long steps. Build interstellar ships balanced.

**Between the stars**
- An exactly radial escape (no sideways motion) stops warp as "impact"; only a hand-made state can do this.
- Unprotected fusion fuel boils off at about 0.125% a day (D) or 0.25% (He-3), so a decades-long coast loses nearly all of it.
- The last leg into a star system waits in a circular orbit of the star, 3 × the target planet's orbit out, until the planet is on its own side. A trip that arrives closer in than that flies straight in.
- An unflown light sail on rails is pushed for at most 4,000 steps a tick, then coasts for the rest of the tick. Ramjet, magnetic sail and dust work only between the stars. Large dust hits come from a seeded share per slot of path.
- Orbits at Lantern and the Maw are Newtonian (no precession, no innermost stable orbit). A weak ship's arrival there ends far out (√(10 μ/a)).
- The Maw bends the stars behind it on the map only; the flight view draws plain shapes.
- Long times count Cradle years (464 game days, about 116 Earth days).

**Not seen in a browser when built** (tests only; the notes don't say whether anyone has looked since): the new parts, effects and screens of A, I, T and X, the moving sky of R, and the 3D look. Look before building on them.

**Most likely to feel wrong to a human** (written before the 12-19 rebalance): hovering over Lumen; the steering rate (`turnAcceleration`, 0.1–1.0 rad/s²); the parachute opening only below 1 km, with SAS switching to retrograde; warp dropping to 4× about 10 s before a fast impact.

## How the game is put together

- `src/app/game.ts` is the shell: modes (`menu`, `spaceCentre`, `builder`, `flight`, `tracking`), overlays, saving, settings, audio, hints, tutorial, career screens. Start here.
- `src/app/flightScene.ts` owns the world while flying or tracking (steps it with `tickWorld`, builds the flight and map frames, holds the revert points). `src/app/builderScene.ts` owns the design and its undo history and applies research limits.
- `src/sim/world/`: `state.ts`, `commands.ts`, `step.ts`, `advanceVessel.ts` (forces, parachute, steering, touchdown, crashes), `warp.ts` (`tickWorld`, which also runs the career update), `fleet.ts` (recovery), `soi.ts`, `rails.ts`, `readouts.ts`, `scenarios.ts`, `charge.ts`, `comms.ts`.
- Interstellar code: `sim/flight/relativisticStep.ts`, `fieldForces.ts`; `sim/world/shipClock.ts`, `relPlanner.ts`, `relFlipBurn.ts`, `deepWarp.ts`, `burnWarp.ts`, `annihilation.ts`, `antimatterUpkeep.ts`, `laserLight.ts`, `dust.ts`, `pulsarBeam.ts`, `compactClock.ts`.
- `src/sim/career/`: `state.ts`, `tech.ts`, `costs.ts`, `science.ts`, `experiments.ts`, `milestones.ts`, `update.ts`, `launch.ts` (launch limits). Science mode uses these too.
- Sim events (`src/sim/world/events.ts`) drive messages (`src/ui/eventMessages.ts`), sounds (`src/audio/eventSounds.ts`), hints and the tutorial. Both switches are exhaustive: a new event type must be handled in both.
- Drawing: parts in `src/render/parts/` (one kit, three detail tiers), effects in `src/render/effects/` and `src/render/flightView/flowFx.ts`, 3D in `src/render3d/` (`flight3d.ts`, `partModels.ts`, `worldLook.ts`).

## Checking the game in the browser

- Start the `dev` entry of `.claude/launch.json` with the preview tool (http://localhost:5173), or `dev-alt` (5174) if the port is taken. The part galleries are `/gallery.html` (2D, dev server only) and `/gallery3d.html`.
- Every build, the published one too, has the dev panel (the ` key) and `window.__dh`: `world`, `readouts`, `audio`, `scenarios`, `dispatch(command)`, `loadScenario(id)` (`pad`, `low-orbit`, `falling`, `transfer`, `lumen-legs`, `crowd`; the full list is in `__dh.scenarios`) and `advance(steps, heldActions)`.
- The game steps only when the page animates; a hidden pane runs at about one frame a second. Use `advance` to move time, real key presses for keys, a real click to start audio.
- Scope DOM button lookups to `.overlay` or the panel in question: the hidden main menu has buttons with the same names.
- A custom shader needs `#version 300 es` in its source, or PixiJS compiles it as WebGL 1 and it can fail. Check the browser console after changing one.

## Conventions that are easy to miss

- A change to what is saved needs a new `SAVE_FORMAT_VERSION`, a migration in `src/sim/save/game.ts`, a fixture of the old version and the schema in `src/sim/save/worldSchema.ts`.
- New tuning constants go in `data/tuning.json` and `src/sim/data/tuningSchema.ts`. Science and tech numbers go in `data/career.json` and `data/tech.json`.
- After a data change, regenerate the balance table (command in `CLAUDE.md`).
