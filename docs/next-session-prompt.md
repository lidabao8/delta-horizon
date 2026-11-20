# Prompt for the next session: Milestone 11c and 11d (finish the inner system)

> Written 2026-11-20, after 11a and 11b were built. The plan is **approved** (`docs/milestone-11.md`): the user said "build 11a" and then "build 11b too, don't pause". Run it on **Opus**. For reviews use the `advisor` subagent (`.claude/agents/advisor.md`) or the built-in advisor tool, not both for one question. **The advisor must be consulted BEFORE each orbit-code, coordinate-system or save-format change** (in 11a it was consulted after; do not repeat that).

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game. Run setup commands yourself and explain things plainly.

## Read first
1. `CLAUDE.md`, then `docs/decisions.md` (the last lines: Milestone 11 decisions), then `docs/handoff.md` (the "Milestone 11a and 11b" section: state, limits, hand checks 67 to 69), then **`docs/milestone-11.md`** (the approved plan: steps 11c and 11d, their "done when", the table of sensitive steps).
2. The code: `src/sim/bodies/system.ts` (root, home, `isStar`), `src/sim/world/soi.ts`, `rails.ts`, `warp.ts` (`railsTick`), `src/sim/orbit/events.ts` and `patches.ts` (the one event finder), `src/app/flightScene.ts` (`mapFrame`: it filters the map to the vessel's body family as a stopgap), `src/render/mapView/mapView.ts`, `data/bodies.json`, `data/tuning.json` (`railsWarpLevels`).
3. Run `npm install` if needed, `npm test` (1,250 tests in 132 files), `npm run build`, `git log --oneline | head`. Tell the user if anything fails.

## What is left (from the plan)
- **11c-1: the system map.** A scope control: Local (today) and System (Halcyon at the center, planet orbits as ellipses, the vessel's patch chain across spheres). Subtract in float64 before drawing; test that drawn coordinates at Rust's distance stay small. Remove the map's stopgap family filter in `flightScene.mapFrame` once the scopes exist. Look at the HUD and flight view for a vessel in Halcyon's frame (altitude and "Surface" speed are measured against Halcyon; decide what the HUD should show out there).
- **11c-2: the event finder across planets** (advisor first): SOI exit from Cradle, entry to Rust and then Flint or Ash, closest approach, a 5-patch chain, search horizon sized from periods up to 217 days. Already verified in 11b: Pip's, Ash's and Flint's small spheres are caught at top warp (`smallSpheres.test.ts`). Test a Cradle to Rust transfer predicted equals rails warp.
- **11c-3: rails warp to 1,000,000×**: append it to `railsWarpLevels` (old saves keep their index), the `Pilot` flies a Cradle to Rust transfer and capture as a new test; `mission.test.ts` and `progression.test.ts` must not change.
- **11c-4: HUD and map date** in days and years once long.
- **11d:** Ember day-side surface heat and Vesper's per-part crush pressure (plan question 3, recommended: both, with new body and part fields and a high default so Cradle is unaffected; state the warp catch-up in a code comment); science multipliers and regions for the new worlds (a balance call: instruments must not buy the tree, `scienceBudget.test.ts`; advisor first); career milestones ("Land on Rust", "Land on Vesper", "Land on Ember", "Reach Pip", "Land on a Rust moon", "Orbit Halcyon"); the engineer's panel body selector and Δv budget legs; a few hints; a scripted Rust landing and Vesper aerobrake as balance checks. Vesper's air ends abruptly at 140 km with about 2e-4 kg/m3 left: look at it.

## Rules (from the milestone and CLAUDE.md)
- Never change an expected value in `mission.test.ts` or `progression.test.ts`, or re-record a golden, without asking the user. Cradle to Lumen must fly exactly as before.
- Save format stays 14 unless a new saved field is needed (then one bump with a migration and an old fixture).
- No probes, power, comms (9), no transfer planner (12), no crew, contracts, reusability, sprites. No Shards or Hearth. No sunlight.
- Each step: tests, `set -o pipefail; npm test 2>&1 | tail -6 && npm run build && git add -A && git commit -m "..."`, look in the browser at anything visible (dev server on port 5173 may already run: use `preview_start` with `url`), tick the step in `docs/milestone-11.md`, log decisions in `docs/decisions.md`. Commit on `main`, do not push.
- If the user's play-testing is unavailable (assume so), balance is by script only; hand checks go in `docs/handoff.md` from 70 on.

## At the end
Update `docs/handoff.md`, `docs/design-status.md`, `CLAUDE.md`; rewrite this file as the prompt for whatever the user chooses next (do not pick for them; list: Milestone 9, 12, the queued gimbal and RCS follow-ups, the small Milestone 10 loose ends); commit; give a short plain summary including questions needing the user's decision (moon names Flint and Ash are placeholders; play-testing).
