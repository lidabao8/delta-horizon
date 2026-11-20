# Prompt for the next session: Milestone 8, Science depth, game rules and Science mode

> Written 2026-11-19 (by the advisor), after Milestone SFS (the free builder) was built on top of Milestone 5. The user asked for **Milestone 8** next. Run it on **Opus**. For reviews, use the `advisor` subagent (`.claude/agents/advisor.md`, called with the Agent tool). It runs on Fable, which has run out of usage credits before. If it fails, start it with `model: "opus"` and note that in `docs/handoff.md`. If no advisor can be started, say so and carry on.

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game. Run setup commands yourself and explain things plainly. When he must do something, give exact clicks and keys.

## Read first

1. `CLAUDE.md` (the rules). Then `docs/decisions.md`: "Design decisions" (main parts have no depth, and small parts "attach on top of main parts"), the log (the 2026-11-19 lines are the SFS rules), and "Proposed, not decided" (two lines there are this milestone's and wait for the user).
2. `docs/handoff.md`, top first: the SFS section (model, builder, known limits, hand checks), then the hand-check list (the last number is 48, so new checks start at 49).
3. `docs/roadmap.md`: part 3, item **8**; part 4, proposal **D** (Science mode and the rules table); part 6 (balance; "instruments alone cannot buy out the tree"); part 8, item 3 (hand check 8, a career played by hand, comes before rewards change); part 9, decisions 7 and 15.
4. `docs/milestone-2.md`, `src/sim/career/`, `data/career.json` and `data/tech.json` (13 nodes), which this milestone extends. Also `docs/milestone-sfs.md` (built notes and both Opus reviews) and `src/sim/vessel/freeBuilder.ts` and `placed.ts`, for how the builder places and joins parts now.

Then run `npm install` if needed, `npm test` (1,102 tests in 112 files), `npm run build` and `git log --oneline | head`. Tell the user if anything fails before you change anything.

## Where things stand

- **Formats:** blueprint and design format 4 (every part has `place {x, y, rot, flip}`); save format 12 (`SAVE_FORMAT_VERSION`, `src/sim/save/game.ts`); workbench record version 2.
- **The builder is free placement in the style of Spaceflight Simulator.** It works out joins from touching faces (gap at most 0.02 m, shared edge at least 0.1 m) and stores them as the `attachedTo` tree; the sim never works them out itself.
- **Builder controls:** click a part to pick it up, click again to set it down; `E` turns a part a quarter turn, `F` flips it; Ctrl or Cmd drags one part alone; Alt copies; a part that touches nothing stays loose on the table; any overlap past 1e-6 m is refused.
- **SFS limits that matter here:** side parts (legs, RCS, side ports, radial decouplers) stay upright and join only by their side face; `flip` means something only for side kinds; lying engines are lit through `splitVessel` staging; `activeEngine`, the `Pilot` and `stageList` look only at the core's bottom engine; lying parts in a docked partner are untested; a part lifted with its twin leaves the twin; resizing a tank carries what hangs past it.
- **Golden records** (`src/sim/world/`): `golden`, `goldenSideParts`, `goldenWarp`, `goldenRendezvous`, `goldenDocking`, `goldenFreePlacement` and `goldenFree` (`.test.ts`).

## What this milestone is

Roadmap item 8: science becomes something the player plans a mission around, a game's rules are chosen when it is created, and Science mode becomes worth playing. That covers: small surface-mounted experiment parts (thermometer, barometer, camera, Geiger counter, magnetometer, seismometer, orbital mapping camera, surface sample), each working in some situations; regions (named longitude arcs of a body's surface); the flyby situation and the sample-return bonus; a science list (collected, remaining, worth); game rules in the save, with presets (reward multipliers, part cost multiplier, starting funds, whether revert and quickload are allowed; Hardcore is a preset, not a mode in the code); Science mode (the tech tree without money); about five instrument tech nodes. It touches the save format, and the physics core only for the mass of the small parts.

## How to work

- **Plan first.** Write `docs/milestone-8.md` in the style of the other milestone files: goal, rules with starting values, numbered steps with "done when", a table of which steps touch the physics core or the save format and where the advisor is consulted, records, hand checks, a before-calling-it-done list, and questions. **Wait for the user's approval.** Ask him plainly:
  1. **How small parts attach.** The free builder has no depth and refuses overlaps, so the plan must choose. Recommendation: **overlay**: a small part is dropped inside a host part's outline, is drawn in front of it, moves, turns and separates with it, adds mass and function, and adds no drag, contact or collision. It needs a new `attachedTo` form, so blueprint and design format 5 and save format 13, through `upgradeBlueprint`. The alternative is new side parts on a face: no new link form, but they compete with legs and RCS for faces, stay upright, cannot sit on top of or below a part, and change the silhouette. Either way the plan must list every reader that counts these parts (mass, center of mass, inertia: the physics-core change) and every reader that skips them (drag, contact spans, collision, `canFire`'s plume strip, `overlapsOf`, `joinsOf`); gate the skip so a design without instruments runs the same float operations; say what happens when the host turns, flips, resizes, is lifted with or without Ctrl, or is deleted; and round-trip `workbench-v1.json`, `workbench-v2-pre-sfs.json` and `freeBuilderOldDesigns.test.ts`.
  2. **Science mode's launchpad gate** (proposed: levels open with milestones).
  3. **Regions, and "each situation pays once"** (proposed).
  4. **The balance change** (roadmap decision 15).
  5. **Whether to split into 8a and 8b.**
  6. **Hand check 8.** Today's science and funds numbers have never been played by hand. Can he play a career before rewards change?
- **Balance guard.** The capsule's existing automatic situations (`body:band` in `career.recorded`) stay exactly as they are. Regions, the flyby situation and the sample-return bonus pay only through experiments, so `progression.test.ts` and `mission.test.ts` pass unchanged. If that cannot hold, stop and ask. The plan must also show that instruments alone cannot buy out the tree, and must avoid a dominant "science bus" (every instrument on every flight).
- **Results.** The plan says where experiment results live (the vessel, the capsule or the instrument part) and what happens to them through `splitVessel`, docking capture, undocking and recovery. Today dropped pieces carry no science records, and a docked recovery counts every owner's records.
- **Warp catch-up.** Situations are sampled once per tick, so a vessel can pass through a band unsampled during rails warp. Say how experiments handle this.
- **After approval**, follow the plan step by step without asking again; ask only to depart from it. For each step: write the code and tests; run the checks and commit as one chain so a failure stops the commit: `set -o pipefail; npm test 2>&1 | tail -6 && npm run build && git add -A && git commit -m "..."` (never chain with `;`, which once let a broken typecheck through); look in the browser at anything visible; tick the step with a short "Built" note; log decisions as dated lines at the bottom of the log in `docs/decisions.md`. Commit on `main`. Do not push.
- **Advisor** before the save-format step, before any physics-core change (the mass of small parts), before settling the science balance, and before declaring the milestone done.
- **Nothing that flies today changes.** The seven golden records, `mission.test.ts`, `progression.test.ts` and every fixture pass unchanged. Never re-record an existing record, and never change an expected value to make new work pass. Where a test states a rule the user changed, change the test and name it in the commit. `COMPARE_GOLDEN=1 npx vitest run` shows the largest difference. New records go in their own files, recorded alone (`UPDATE_GOLDEN=1 npx vitest run <file>`) and checked with `git status`. Do not use `npm run golden:update`.
- **Saves.** Any change to what is saved bumps the version, adds a migration in `src/sim/save/game.ts`, and writes a fixture of the old version once (`save-v12-*.json` with its `-after`). A new field with a default must load from every older fixture, and default rules must reproduce today's game exactly.
- **Rules from `CLAUDE.md` stand.** Flying vessels are read through `vesselAssembly` (guarded by `mergedAssembly.test.ts`). The sim is pure and deterministic and reaches the UI only through events. Data lives in `data/*.json`, validated by Zod. Everything the player reads uses American spelling.
- **Browser pane.** The page is 1024×768 but screenshots are 800×600, so multiply screenshot coordinates by 1.28. Take a screenshot before reading a result, because the pane runs slowly while hidden. In the builder, one click on a part picks it up and a second click sets it down. For a Ctrl-drag, send pointer events through JavaScript (`ctrlKey: true`). `window.__dh` gives the world, readouts, dispatch and scenarios. A look in the pane is not a hand check.
- **Hand checks** are written in `docs/handoff.md` (from 49 on) with exact clicks and keys. You cannot do them yourself.
- **Stay in scope:** no probes, power or comms (9), no heat (10), no visual effects (6), no sprites (S).
- **If usage runs short**, stop at the end of a step: commit, update `docs/handoff.md` with exactly where things stand, and rewrite this file as the prompt to continue.

## At the end

1. Update `docs/handoff.md`, `docs/design-status.md` and `CLAUDE.md` (current milestone, formats, test count).
2. Rewrite this file for whatever the user chooses next (6, S or 9; each needs its own plan and approval).
3. Commit.
4. Give the user a short, plain summary: what was built; what the code contradicted in the documents; which existing tests changed and why; what you could not check; what the advisor changed; and the decisions you need from him.

## Queued after Milestone 8 (user, 2026-11-20)

1. Draw nozzle and exhaust swinging with gimbal angle (gimbal is built).
2. Remove the Gimbal Engine; every engine gimbals (migrate old designs; goldens).
3. RCS exhaust effects and an RCS on/off option.

See the log in `docs/decisions.md`.
