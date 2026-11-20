# Prompt for the next session: Milestone 10, Atmosphere, heat and structure

> Written 2026-11-20, after Milestone 8 (science depth, game rules, Science mode) was built. The user asked for **Milestone 10** next. Run it on **Opus**. For reviews use the `advisor` subagent (`.claude/agents/advisor.md`; pass `model: "opus"` if Fable is out of usage credits, and note that in `docs/handoff.md`). If no advisor can be started, say so and carry on.

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game. Run setup commands yourself and explain things plainly. When he must do something, give exact clicks and keys.

## Read first

1. `CLAUDE.md` (the rules), then `docs/decisions.md` (search it for "drag", "atmosphere", "parachute", "overlay", "rules", "heat", "staging"; the last lines are the newest decisions).
2. `docs/handoff.md`: the Milestone 8 section at the top (state, known limits, hand checks 49 to 55), then the hand-check list (the last number is 55, so new checks start at 56).
3. `docs/roadmap.md`: part 3, item **10** (this milestone), the "approved plan in part 10" it refers to, part 6 (balance, "Atmospheric flight and launch"), and part 4 proposal D (the rules table: heat and structure entries arrive with this milestone).
4. `docs/milestone-8.md` (how a milestone plan and its built notes are written; rules are in `world.rules`, presets in `data/career.json`) and the code the milestone touches: `src/sim/flight/` (forces, drag, RK4), `src/sim/bodies/atmosphere.ts`, `src/sim/vessel/` (assembly, `massProps`, `placed.ts`, `staging.ts`, `separation.ts`), `src/sim/world/advanceVessel.ts`, `data/bodies.json`, `data/parts.json`, `data/tuning.json`.

Then run `npm install` if needed, `npm test` (1,135 tests in 117 files), `npm run build` and `git log --oneline | head`. Tell the user if anything fails before you change anything.

## Where things stand

- **Formats:** save format 13 (`SAVE_FORMAT_VERSION`, `src/sim/save/game.ts`); blueprint and design format 4 (every part has `place {x, y, rot, flip}`; Milestone 8's `overlay` node only widened it). Every format change bumps the version and adds a migration and a fixture of the old version.
- **Game rules** live in `world.rules` (presets Relaxed, Standard, Hardcore; Standard reproduces the game exactly). Rules are chosen at creation and fixed. This milestone adds its heating and structure entries.
- **Overlay parts** (instruments) count for mass and cost only (`massParts`), never for drag or contact.
- **Golden records** (`src/sim/world/golden*.test.ts` and fixtures): `golden`, `goldenSideParts`, `goldenWarp`, `goldenRendezvous`, `goldenDocking`, `goldenFreePlacement`, `goldenFree`. `COMPARE_GOLDEN=1 npx vitest run` shows the largest difference.
- **Balance checks:** `mission.test.ts` and `progression.test.ts` fly the scripted `Pilot` (only a player's controls) to Lumen and through the tree; `scienceBudget.test.ts` guards science.
- **Also queued by the user** (not part of this milestone; do not start them unless he says so): gimbal visuals, every engine gimbals (remove the Gimbal Engine), RCS exhaust effects and an RCS off switch. They are in `docs/decisions.md` (2026-11-20).

## What this milestone is

Roadmap item 10: the air and the rocket's own strength become things to design for. The roadmap's list: temperature profile and speed of sound; Mach number and a transonic drag rise; dynamic pressure with a Q bar and max Q; joint loads computed each step with joints breaking over their limit; struts; re-entry heating proportional to v³√ρ; part temperatures with conduction and radiation; procedural heat shields with an ablator; a structural preview at a stated reference condition; cooling to equilibrium on rails; procedural fairings, interstages and cargo bays (hiding contents from drag and heat); the drogue chute; solid rocket motors; part pressure and heat tolerances; engine heat; the plasma blackout notice; the re-entry glow and scorch marks; heat and structure entries in the game rules; about five tech nodes. It touches the physics core heavily and the save format. It is the largest balance change in the plan.

## How to work

- **Plan first, then wait for approval.** Write `docs/milestone-10.md` in the style of `docs/milestone-8.md`: goal, rules with starting values, numbered steps with "done when", a table of which steps touch the physics core or the save format and where the advisor is consulted, golden records and how they will be handled, hand checks, a before-calling-it-done list, and questions. The roadmap says this is **probably two milestones: 10a structure, Mach and the new parts (fairings, interstages, cargo bays, drogue, solid motors, struts); 10b heat.** Recommend that split, with the sub-milestones named 10a and 10b, and ask the user. Also ask him plainly: (1) should a Lumen return (3.3 km/s) need a heat shield (open since the first roadmap); (2) which settings go in the rules (heating multiplier, joint failure, Q limits) and whether Sandbox gets aids such as "no heat damage"; (3) whether he can play-test before the balance is settled (hand check 8 and 55 were never done: the science and funds numbers have not been played by hand).
- **Balance guard.** Existing ascents and the Lumen mission must not overheat or break their joints with default rules: the `Pilot` flights in `mission.test.ts` and `progression.test.ts` should pass unchanged. If that cannot hold, stop and ask. Guard against a dominant "everything in a fairing" design (give fairings real mass and cost) and against heat or structure making the early game feel like a wall.
- **Golden records.** The transonic drag rise changes every flight through air, so the goldens that fly through air **must be re-recorded on purpose**: do it once, only after the user approves the plan, one file at a time (`UPDATE_GOLDEN=1 npx vitest run <file>`), check `git status` and `COMPARE_GOLDEN=1` first to see how large the change is, and say in the commit which records moved and why. Records that do not fly through air (orbit, rails, docking in space) must not change. Never change an expected value in `mission.test.ts` or `progression.test.ts` to make new work pass.
- **Advisor** before any change to the physics core, before the save-format step, before settling the heat and structure balance, and before declaring each sub-milestone done.
- **After approval**, follow the plan step by step without asking again; ask only to depart from it. For each step: write the code and tests; run the checks and commit as one chain so a failure stops the commit: `set -o pipefail; npm test 2>&1 | tail -6 && npm run build && git add -A && git commit -m "..."` (never chain with `;`: a broken build was once committed that way); look in the browser at anything visible; tick the step with a short "Built" note in the milestone file; log decisions as dated lines at the bottom of `docs/decisions.md`. Commit on `main`. Do not push.
- **Rules from `CLAUDE.md` stand.** The sim is pure, deterministic and reaches the UI only through events. Every time-dependent system defines its warp catch-up (heat and cooling must say how they advance across a large rails-warp step before they are built). Data lives in `data/*.json`, validated by Zod, with constants in `data/tuning.json`. Flying vessels are read through `vesselAssembly`. Everything the player reads uses American spelling.
- **Browser pane.** The page is 1024x768 but screenshots are 800x600, so multiply screenshot coordinates by 1.28; take a screenshot before reading a result, and when a real click does not register, click through JavaScript. `window.__dh` gives the world, readouts, dispatch and scenarios (`loadScenario('instruments')` and others). A look in the pane is not a hand check.
- **Hand checks** go in `docs/handoff.md` (from 56 on) with exact clicks and keys. You cannot do them yourself.
- **Stay in scope:** no probes, power or comms (9), no inner-system content (11), no reusability (15), no visual effects beyond the heat glow and scorch marks this milestone names (6), no sprites (S).
- **If usage runs short**, stop at the end of a step: commit, update `docs/handoff.md` with exactly where things stand, and rewrite this file as the prompt to continue.

## At the end

1. Update `docs/handoff.md` (a Milestone 10 section at the top: state, limits, hand checks), `docs/design-status.md` and `CLAUDE.md` (current milestone, formats, test count).
2. Rewrite this file as the prompt for whatever the user chooses next. Do not pick the next milestone yourself; list the options (the queued gimbal and RCS follow-ups, 6, 9, 11 and the others in `docs/roadmap.md`) and ask him.
3. Commit.
4. Give the user a short, plain summary: what was built; what the code contradicted in the documents; which existing tests and golden records changed and why; what you could not check; what the advisor changed; and the decisions you need from him.
