# Prompt for a cloud session on Milestone R: Relativity

> Written 2026-12-14 at the user's request, after Milestone N was finished. Run on **Opus 5.5** in a **cloud session** on the GitHub repo `lidabao8/delta-horizon`. It starts from `main`, so Milestone N must be merged into `main` and pushed first. Paste everything below the line.

---

You are planning and then building **Milestone R (Relativity)** of Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game. Run commands yourself and explain things plainly.

Milestone N (the Neighborhood) is built and merged: a massless root body holds the stars, paths between stars are straight lines, Cinder and Gloam exist, there are deep warp levels (10⁷×, 10⁸×) and a stellar map, and the save format is 27. Milestone R comes next. It adds relativistic motion above 1% of c, a clock for each ship, warp that follows the crew, a relativistic flip-and-burn planner, and the aberration and Doppler look at high speed. It is the second of the milestones toward antimatter and interstellar flight. Nothing from A, I, T or X is built here.

## You are in a cloud session
- You work in a fresh clone of the repo on a new branch. Run `npm install` first.
- There may be no browser pane. If you can't look at the game, say so plainly for each visual step and list what the user should look at locally. Don't claim you checked something you couldn't see.
- **Commit after each step and push your branch** so the user can pull it. Never push to `main` (every push to `main` publishes the game to GitHub Pages) and never merge.
- Keep CPU use moderate: `VITEST_MAX_WORKERS=3` for test runs.

## Read first
1. `CLAUDE.md`, and follow it throughout, above all the **Flight impact** rules.
2. `docs/plan-interstellar.md`: section 1 (the numbers), section 2 (the open questions) and **milestone R in section 3**. That is the outline for this milestone.
3. `docs/milestone-n.md` and `docs/archive/milestone-n-prompt.md`, as the model for the detailed plan you will write and for how a milestone is run here.
4. `docs/handoff.md`: the Milestone N entry and its known issues (radial escape stops warp as "impact"; boil-off between the stars).
5. Search `docs/decisions.md` for "relativ", "warp", "flip", "burn warp", "boil-off", "proper time", "save format" and "Milestone N" before changing those systems. Don't read either doc whole.
6. The code R will touch, starting with:
   - `src/sim/flight/` (the integrator and thrust)
   - `src/sim/world/flipBurn.ts`, `world/burnWarp.ts`, `world/deepWarp.ts`, `world/warp.ts`
   - `src/sim/world/interstellarReadouts.ts`, `world/fuelUpkeep.ts`
   - `src/sim/power/` (batteries; ship systems will run on ship time)
   - `src/sim/save/game.ts` (format 27 today)
   - `src/render/flightView/farStars.ts` (the stars that will shift and change color)

## Phase 1: write the plan, then stop
There is no detailed plan for R yet. Write **`docs/milestone-r.md`** in the same shape as `docs/milestone-n.md`: how it works (relativistic momentum, proper time, gravitational slowing left to Milestone T, warp in ship time, which systems run on ship time, HUD and map readouts, the planner, burn warp in free space, the look), the expected flight impact, numbered steps R0–R10 with files and tests, and risks.

Key points the plan must cover:
- **Every existing flight stays bit-for-bit the same.** The relativistic path switches on only above 1% of c. Nothing that flies today comes near that (fusion ships reach a few hundred km/s, about 0.1% of c). Show that the switch itself can't change floating-point results below the threshold, and say how a ship crossing the threshold (both ways) stays continuous.
- **Relativity follows the crew** (existing ruling): warp runs at the chosen rate of the flown ship's proper time; background vessels on rails use home time.
- Proper time per vessel is saved: format 28, with a migration and a format 27 fixture.
- Every new time-dependent system states its warp catch-up.
- Keep modules small: new files for the relativistic step, the ship clock and the planner.

Then **ask the user these and wait for answers before building:**
1. **Boil-off between the stars** (plan question 8). Today's floor (`boilOffSunFloor` 0.25) loses about 0.125% of deuterium a day, so a multi-year coast loses nearly all unprotected fusion fuel. Keep it, lower it between the stars, or leave it to a cryo tech node? Give your recommendation.
2. Anything in your plan that departs from the outline in `docs/plan-interstellar.md`, or a choice the outline leaves open (for example the exact threshold, or whether the HUD shows contracted distance on the map too). Recommend one answer for each.

Present the plan briefly in chat (what gets built, in what order, what you expect `flight-check` to show) and wait for the user's go-ahead. Once they approve, follow the steps in order without asking again. Ask only to depart from the plan.

## Phase 2: build
- **Start (R0):** run `npm run flight-check` and write down the starting result. Some career checks already fail; that is known and not yours to fix. `docs/archive/milestone-n-test-failures.txt` lists the 85 tests that failed before Milestone N. Compare any full `npm test` against it: anything not on the list is new.
- After every flight-sensitive step, run `npm run flight-check`. If anything changed, stop and report it to the user in plain words before going on.
- Never re-record golden records or save a new baseline without the user's yes in this session.
- **Don't change any existing constant, part stat or tuning value** as a side effect. New tuning values go in `data/tuning.json` with new names.
- Tests: while working, run only the files you touch (`npx vitest run <path>`) and `npm run typecheck`. Add tests for the physics: momentum never reaching c, γ and proper time over a known constant-thrust burn (compare with the formulas in plan section 1), continuity across the 1% threshold, and save round-trips with the format 27 fixture. Run the full `npm test` and `npm run build` in the last step.
- **Commit after each step** once its tests pass and it type-checks, with a clear message that gives the flight-check result. Push the branch.
- The advisor subagent is off for Opus sessions unless the user turns it on.
- User-facing text uses American spelling; ids stay as they are.

## If something turns out wrong
If a step doesn't fit the code (a caller the plan missed, or a design that would change existing flights), stop there. Tell the user what you found and your proposed change, and wait for their answer. Small details inside a step (file and helper names) are yours to settle; say what you chose.

## When you finish
- Update `docs/handoff.md`, `docs/decisions.md` (one short dated line per decision), `CLAUDE.md` ("Current state") and `docs/plan-interstellar.md` (mark R built).
- Tell the user, in plain words:
  - what was built, and the branch name to pull
  - what to try: the dev scenarios you added (a Cinder trip by relativistic flip-and-burn, and so on)
  - what you couldn't look at in the cloud and they should check locally
  - ship time and home time for a 1 g trip to Cinder, compared with plan section 1 (1.26 y and 1.35 y)
- End with the **Flight impact** line as `CLAUDE.md` defines it.
