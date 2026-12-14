# Prompt for a session on Milestone N: the Neighborhood

> Written 2026-12-13 at the user's request. Run on **Opus 5.5**. Paste everything below the line into a new Claude Code session opened in the Delta Horizon folder.

---

You are building **Milestone N** of Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game; run commands yourself and explain plainly.

Milestone N adds the space between the stars: a massless root body (the Neighborhood) with Halcyon fixed at its origin, straight-line motion outside a star's sphere of influence, the red dwarf Cinder with its tidally locked planet Gloam, deep warp levels, light from whichever star a ship is near, and a stellar map. It is the first of five milestones toward antimatter, relativity and interstellar flight.

## Read first
1. `CLAUDE.md`, and follow it throughout, above all the **Flight impact** rules.
2. `docs/milestone-n.md`, the detailed plan. **It is the plan for this session.** Follow its steps N0–N10 in order.
3. `docs/plan-interstellar.md` (the umbrella plan) for context only. Do not build anything from milestones R, A, I, T or X.
4. Search `docs/decisions.md` and `docs/handoff.md` for "Halcyon", "root", "sphere of influence", "warp", "sunlight", "boil-off" and "save format" before changing those systems. Don't read either file whole.
5. The code named in the plan, starting with:
   - `src/sim/bodies/system.ts`
   - `src/sim/data/bodySchema.ts`
   - `src/sim/orbit/kepler.ts`, `orbit/events.ts`, `orbit/patches.ts`
   - `src/sim/world/soi.ts`, `world/warp.ts`
   - `src/sim/power/sunlight.ts`
   - `src/sim/world/fuelUpkeep.ts`
   - `src/render/mapView/mapView.ts`

## Already decided (user, 2026-12-13): don't ask again
These are logged in `docs/decisions.md` and reflected in `CLAUDE.md`'s scope line:
1. The "Eras 0–4, inner system" scope rule is lifted for the interstellar work (Eras 8 and 9). Era 10 and later stay out.
2. Distances are 1/10 of real: Cinder sits 4×10¹⁵ m (0.42 light-years) from Halcyon. The speed of light stays real.
3. Names: Cinder (the red dwarf) and Gloam (its planet). Later targets: the Twins, Lantern, the Maw.
4. Cinder and Gloam earn science at about double Rust's multipliers (plan section 1.6). No existing value changes.
5. Work on a new branch, `claude/milestone-n`, made from `claude/combined-round4-test`.

Questions still open in `docs/plan-interstellar.md` (beam-core speed, the Maw's distance, antimatter production, dust shields, comms, boil-off between the stars, tech costs) belong to later milestones. Don't decide them here.

## Start (step N0)
Make the branch, run `npm install` if needed, then `npm run flight-check`, and write down the starting result. Some career checks already fail; that is known and not yours to fix. Then go straight on to N1.

## Rules for this milestone
- **Every existing flight stays bit-for-bit the same.** New code paths run only for the space body, fixed stars, Cinder's system and the deep warp levels.
- After every flight-sensitive step, run `npm run flight-check`. If anything changed, stop and report it to the user in plain words before going on.
- Never re-record golden records or save a new baseline without the user's yes in this session.
- The plan names one likely change: the encounter search on escape paths from Halcyon, now capped by Halcyon's new sphere exit. If it shows up, report it, explain it, and ask.
- **Don't change any existing constant, part stat or tuning value** as a side effect: in particular, not the boil-off floor. Report its numbers between the stars instead (plan section 1.5).
- The save format goes to 27, with an empty migration and a fixture of format 26.
- Keep modules small: new drawing in new files under `src/render/mapView/`, and space-specific orbit code in small functions or files, not grown into large ones.
- Tests: while working, run only the files you touch (`npx vitest run <path>`) and `npm run typecheck`. Run the full `npm test` and `npm run build` in step N10.
- **Commit after each step** (N1 to N9) once its tests pass and it type-checks. Use a clear message that lists any flight-check result. Don't push.
- **Look at the game** after the visual steps (N7 map, N8 flight view, N9 scenarios): `preview_start` with the `dev` entry from `.claude/launch.json`, then load scenarios with `window.__dh` or the dev panel. Take one look per changed screen, not a tour. Say what you did not look at.
- The advisor subagent is off for Opus sessions unless the user turns it on.
- User-facing text uses American spelling; ids stay as they are.

## If something in the plan turns out wrong
The plan was written from a read of the code, not from building it. If a step doesn't fit the code (a caller the audit missed, or a design that would change existing flights), stop at that point. Tell the user what you found and your proposed change, and wait for their answer before departing from the plan. Small details inside a step (file names, helper names, exact Gloam numbers) are yours to settle; say what you chose.

## When you finish (step N10)
- Update `docs/handoff.md`, `docs/decisions.md` (one short dated line per decision), `CLAUDE.md` (the scope line and "Current state") and `docs/plan-interstellar.md` (mark N built).
- Tell the user, in plain words:
  - what was built
  - what to try: the dev scenarios in the "Interstellar" group
  - what you did not look at
  - the boil-off numbers between the stars
  - the time per tick at 10⁸× warp
- End with the **Flight impact** line as `CLAUDE.md` defines it.
