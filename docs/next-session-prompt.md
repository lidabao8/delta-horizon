# Prompt for the next session: finish Milestone 10, or choose what is next

> Written 2026-11-20, after the first session of Milestone 10 (atmosphere, heat and structure). Run it on **Opus**. For reviews use the `advisor` subagent (`.claude/agents/advisor.md`; pass `model: "opus"` when Fable is out of usage credits, as it was in the last session). If no advisor can be started, say so and carry on.

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game. Run setup commands yourself and explain things plainly. When he must do something, give exact clicks and keys.

## Read first

1. `CLAUDE.md`, then `docs/decisions.md` (the last lines are the newest decisions: the Milestone 10 lines explain every tuning choice).
2. `docs/handoff.md`: the Milestone 10 section at the top (what is built, what is not, what the code contradicted, hand checks 56 to 60).
3. `docs/milestone-10.md`: the plan with its answers at the top and the "Built notes" table at the bottom.
4. The code: `src/sim/flight/heat.ts`, `structure.ts`, `forces.ts`, `src/sim/bodies/atmosphere.ts`, the heat and structure blocks at the end of `advanceFlying` in `src/sim/world/advanceVessel.ts`, `data/tuning.json` (`transonicDrag`, `heat`, `structure`), the `heat-shield` entry in `data/parts.json`.

Then run `npm install` if needed, `npm test` (1,154 tests in 120 files), `npm run build` and `git log --oneline | head`. Tell the user if anything fails before you change anything.

## What the user decided for Milestone 10 (2026-11-20)

One milestone, no 10a/10b split; a Lumen return needs a heat shield (done, tested both ways); heat is a game rule with a slider (done); he cannot play-test now, so balance is by script only; fairing contents are hidden from view but the physics still counts them (he answered: contents keep mass and joint loads, add no drag, and the fairing takes the heat).

## What is left of Milestone 10 (in the order I would do it)

1. **Splitting at a broken joint** (physics core; advisor first). Today a joint or part over its limit destroys the vessel. Make it split at the joint: a cut-at-joint operation next to `splitAtDecouplers` in `src/sim/vessel/staging.ts` and `src/sim/world/split.ts`; a short delay before a joint breaks (state on the vessel, so a save bump if added; do not bump the format a second time if it can be avoided: the format is 14 now). The lost part of a heat failure should drop off too.
2. **Struts** (join two columns, add to the limits of the joints between them), and the **structural preview** in the builder at a stated reference condition (full thrust at sea level plus drag at a stated speed and height).
3. **Fairings, interstages, cargo bays**: real mass and cost; the user's reading is contents hidden from view and counted by physics.
4. **Drogue chute and solid rocket motors** (no throttle, no shutdown, fixed burn, high thrust, low Isp, cheap). Re-check the boosters-versus-stack finding in `docs/decisions.md` (2026-11-14) after solids exist.
5. **Per-part pressure tolerances** (the schema has `maxQPa`; only the default is used), engine heat, heat conduction between parts, the **plasma blackout notice**, the **re-entry glow and scorch marks** driven by the real temperatures.
6. Hand checks and the docs for each step.

## Balance guard

Existing ascents and the Lumen mission must not overheat or break with default rules: `mission.test.ts` and `progression.test.ts` pass today (their only changes this milestone are listed in `docs/handoff.md`). Never change an expected value in them to make new work pass without asking. Golden records: re-record on purpose, one file at a time, and say which moved. The heat numbers sit on a knife-edge for the scripted Lumen return (see the decisions log); a small change to drag or mass can move the pilot. If a change makes the pilot miss, stop and ask.

## How to work

Plan each step briefly, build it with tests, run `set -o pipefail; npm test 2>&1 | tail -6 && npm run build && git add -A && git commit -m "..."` as one chain (never with `;`), look at anything visible in the browser (page is 1024x768, screenshots 800x600: multiply by 1.28; `window.__dh` has the world, readouts, dispatch and scenarios), log decisions as dated lines at the bottom of `docs/decisions.md`, commit on `main`, do not push. The rules in `CLAUDE.md` stand (pure deterministic sim; every time-dependent system defines its warp catch-up; data in `data/*.json`; American spelling). Stay in scope: no probes, power or comms (9), no inner-system content (11), no reusability (15). The queued gimbal and RCS follow-ups (`docs/decisions.md`, 2026-11-20) are not part of this; do not start them unless he says so.

## At the end

Update `docs/handoff.md`, `docs/design-status.md` and `CLAUDE.md`; rewrite this file for whatever the user chooses next (list the options: the queued gimbal and RCS follow-ups, 6, 9, 11 and the others in `docs/roadmap.md`, and ask him; do not pick); commit; give the user a short plain summary: what was built, what the code contradicted, which tests and records changed and why, what you could not check, what the advisor changed, and the decisions you need from him.

## Also from the advisor's review (not fixed)

See the Milestone 10 section of `docs/handoff.md`: dock and undock heat mixing, side-column joint loads, the departures from the plan that still need the user's sign-off (destroy instead of split, 1.5x pressure margin, one cooling constant), and the ablator display.
