# Milestone N: handoff

**For:** whoever continues this work, for example a cloud session with only the repo. Read this file, then `CLAUDE.md` (the rules) and `docs/milestone-n.md` (the plan). Written 2026-12-14.

## Where things stand

- **Branch:** `claude/milestone-n`, cut from `claude/combined-round4-test` (2eea8b4). Not merged anywhere. Whether to merge, and into what, is the user's call: ask.
- **Milestone N is built:** steps N1 to N10 of `docs/milestone-n.md`, one commit each, plus one fix to the Kepler solver (commit "Kepler solver: solve very fast hyperbolas near a light star").
- **Checks at the end:**
  - `npm test`: 85 failures, the same 85 that failed before the milestone (listed in `docs/archive/milestone-n-test-failures.txt`). No new failures.
  - `npm run build`: passes.
  - `npm run flight-check`: 107 run, 75 failing, no change from the baseline (2026-12-04). The 75 already failed and cannot show a change; see "Flight checks" in `docs/handoff.md`.
  - During the build every flight-sensitive step was also checked by a local, uncommitted comparison of all dev scenarios before and after: nothing changed.
- **Next work is the user's choice.** Don't start anything below without asking.

## What Milestone N added

| Area | What | Main files |
|---|---|---|
| Bodies | A massless root body `neighborhood` (`space: true`). Stars at fixed positions: Halcyon at the origin (sphere 2×10¹² m), Cinder 0.42 ly away (red dwarf, 3,000 K), with its tidally locked planet Gloam | `data/bodies.json`, `src/sim/data/bodySchema.ts`, `src/sim/bodies/system.ts` (`starOf`, `bodyStarStateAt`, `isSpace`) |
| Flight | Straight lines between the stars (`propagateKepler` with μ = 0) and an exact line–sphere entry test | `src/sim/orbit/kepler.ts`, `src/sim/orbit/spaceEvents.ts`, `src/sim/orbit/events.ts` |
| Warp | 10⁷× and 10⁸× only between the stars; entering a system drops to 1,000,000× | `data/tuning.json` (`deepSpaceWarpLevels`), `src/sim/world/deepWarp.ts`, `src/sim/world/warp.ts` |
| Light | Light, heat and boil-off from the vessel's own star; none between the stars | `src/sim/power/sunlight.ts`, `src/sim/power/fuelUpkeep.ts` |
| Science | Cinder and Gloam multipliers, Gloam's regions (Sunward Basin, the twilight belts, Nightside Ice) | `data/career.json` |
| Saves | Format 27, empty migration, fixture of format 26 | `src/sim/save/game.ts`, `src/sim/save/fixtures/save-v26-rust.json` |
| Map | Three scales by zoom (star system, Neighborhood, galactic disk), stars as colored dots with light-year distances, straight paths, "You are here" | `src/render/mapView/mapScale.ts`, `stellarLayer.ts`, `starfield.ts`, `mapView.ts` |
| HUD | Between the stars: nearest star and distance, speed, share of c, time to the next star's system; odometer in light-years | `src/sim/world/interstellarReadouts.ts`, `src/ui/hud/flightHud.ts` |
| Flight view | Other stars as points in the sky; a cooler star's light tints the parts | `src/render/flightView/farStars.ts`, `stars.ts`, `flightView.ts`, `src/app/flightScene.ts` |
| Text | Light-years from 0.01 ly; long times as Cradle years and days ("12 y 140 d"; a Cradle year is 464 game days, about 116 Earth days); "Left Halcyon's system" / "Entered Cinder's system" | `src/ui/format.ts`, `src/ui/eventMessages.ts` |
| Refusals | Between the stars: maneuver nodes, burn programs other than "Burn for Δv", and flip-and-burn to another star | `src/sim/world/commands.ts`, `src/sim/world/flipBurn.ts` |
| Dev | Group "Interstellar": Leaving Halcyon's system, Between the stars, Arriving at Cinder, Low orbit at Gloam, Landed on Gloam | `src/sim/world/scenarios.ts`, `src/ui/devMenu.ts` |

Tests added: `src/sim/bodies/neighborhood.test.ts`, `cinderGloam.test.ts`, `src/sim/world/neighborhoodFlight.test.ts`, `deepWarp.test.ts`, `interstellarReadouts.test.ts`, `interstellarScenarios.test.ts`, `src/sim/power/starLight.test.ts`, `src/sim/save/format27.test.ts`, `src/sim/orbit/fastHyperbola.test.ts`, `src/render/mapView/stellarMap.test.ts`.

## Known limits

- **An exactly radial escape** (zero sideways motion, straight out from a star) breaks the orbital elements: warp stops with a false "impact". Only a hand-made state can do this, never a real launch. A fix that returned "no impact" there made warp hang (the elements even read the escape as a closed orbit), so it was dropped. The "Leaving" scenario starts 2×10¹⁰ m to the side for this reason. A real fix needs `elementsFromState` and `timeToRadius` (`src/sim/orbit/`) to handle zero angular momentum. That code is flight-sensitive: ask first.
- **Fast passes near a star are solved** since the Kepler fix: the new fallback runs only where the solver used to throw, so no earlier result changed.
- **Boil-off between the stars** (floor 0.25, unchanged on purpose): deuterium about 0.125% a day (about 37% a year), helium-3 about 0.25% a day (about 60% a year). A decades-long coast loses nearly all unprotected fusion fuel. Changing it is a balance decision for the user.
- **Burn warp** keeps its own 10⁵× cap at the deep warp levels.
- **Escape paths from Halcyon** now end at its sphere (2×10¹² m) and continue as a straight line, instead of stopping at the search horizon. No check or scenario moved.
- **Warp tick time at 10⁸×:** median about 0.08 ms with 17 vessels, worst about 0.5 ms (budget 5 ms). `npm run bench:warp` has a deep case.

## Not yet looked at in the game

Each was checked by tests only, or not at all. A session with a browser can look at each in one pass with the dev panel's "Interstellar" group and `window.__dh`:

- The "Leaving" and "Arriving" scenarios played through (tests confirm both cross their sphere).
- Low orbit at Gloam.
- Cinder's own system at the closest map scale, and Gloam's night side on the map.
- The hover label on the "Enter Cinder's system in …" marker.
- Setting a star as the target from the map.
- Halcyon's point in Gloam's daytime sky.
- Sound for the new messages.

## Possible next work (ask the user first)

1. Merge `claude/milestone-n`, and decide into which branch.
2. The looks above, and fixes for anything that looks wrong.
3. The optional Gemini jobs in `docs/milestone-n.md` §4: galactic disk art, Gloam and Cinder surfaces, the sky star field, body descriptions and hints.
4. The radial-escape limit above.
5. Milestone R (relativity): needs its own detailed plan first, like `docs/milestone-n.md`. Outline in `docs/plan-interstellar.md`.

## Rules that matter most here

All in `CLAUDE.md`. In short:

- **Flight impact.** Anything under `src/sim/flight/`, `orbit/`, `bodies/`, `vessel/`, `power/`, `world/` (except `scenarios.ts` and readout text), `src/sim/save/`, `src/sim/math/`, or the data files can change how rockets fly. Run `npm run flight-check` after such a change and end the task with a "Flight impact" line. Never re-record golden records or save a new baseline without the user's yes.
- **Tests.** While working, run only the touched test files and `npm run typecheck`. Compare a full `npm test` against `docs/archive/milestone-n-test-failures.txt`.
- **On the user's Mac** (not in the cloud): run tests with `nice -n 10 env VITEST_MAX_WORKERS=3`, never several heavy suites at once, and give one-off checks a time limit. The user objects to long full-CPU runs.
- **Docs.** One dated line per decision at the bottom of `docs/decisions.md`; state in `docs/handoff.md`. Commit after each working step; don't push unless the user says so.
- **Text.** User-facing text in American spelling; ids and saved names don't change.

## Quick start

```bash
npm install
npm run typecheck
npx vitest run src/sim/world/interstellarScenarios.test.ts src/sim/orbit/fastHyperbola.test.ts
npm run dev          # then the dev panel's "Interstellar" group
```
