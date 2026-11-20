# Prompt for the next session: the user chooses

> Written 2026-11-20, after Milestone 9 (probes, power and comms) was built. **Do not pick the next milestone for the user: ask which one they want** (or, if they already named one in their message, plan that one). Run on **Opus**. For reviews use the `advisor` subagent (`.claude/agents/advisor.md`; pass `model: "opus"` if Fable is out of usage credits and say so in the handoff) or the built-in advisor tool, not both for one question. Consult the advisor **before** each change to the physics core, orbit code, coordinate system or save format, and before declaring a milestone done.

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game. Run setup commands yourself and explain things plainly. When he must do something, give exact clicks and keys. He **cannot play-test for now**, so balance is by script (see `probeBalance.test.ts`, `mission.test.ts`, `progression.test.ts`) and the handoff must say what was not looked at.

## Read first
1. `CLAUDE.md` (the rules), then `docs/handoff.md` (state, known limits, hand checks; hand checks 8 and 55 to 83 have never been done by the user) and `docs/design-status.md` (what of `DESIGN.md` exists). Search `docs/decisions.md` for anything you touch (the last lines are the newest).
2. The roadmap entry of whatever is chosen in `docs/roadmap.md` (part 3), and its plan file style (`docs/milestone-9.md`, `docs/milestone-10.md`, `docs/milestone-11.md`).
3. Run `npm install` if needed, `npm test` (1,339 tests in 141 files), `npm run build`, `git log --oneline | head`. Tell the user if anything fails before you change anything.

## Where things stand
Built: Milestones 1, 2, 3, 3b, 4, 5, 7, SFS, 8, 9, 10 and 11. Save format 15 (a vessel's optional `chargeJ`), blueprint and design format 4. Milestone 9 added a second stored quantity (charge), batteries, solar cells and arrays (light falls with the square of the distance from Halcyon, zero in shadow), a fuel cell, probe cores, antennas and relays, a line-of-sight comm network, instruments sent only over a link, the map's comm overlay and two milestones. A probe with no charge cannot steer, run SAS or send science; capsules never lose control; a lost link never stops control. Dust storms, signal delay, panel pointing, RTGs and reactors are not built.

## The options (ask the user which)
- **Milestone 12: transfer planning and Era 4 propulsion** (`docs/roadmap.md` item 12): a transfer window planner for every body, aerocapture and aerobraking predictions, several maneuver nodes, ion and nuclear engines (the ion engine draws charge: use `src/sim/power/` and `charge.ts`; the warp catch-up for a long ion burn at physics warp must be defined before it is built), radiators. Large; needs a plan and approval first.
- **Milestone 13: crew, EVA and life support**, then 14 (contracts and facilities), 15 (reusability), 16 (ISRU), 17 and 18 (balance, tree growth: the science-budget guard in `scienceBudget.test.ts` must be reset there), and the sprites milestone (S), 6 (visual effects): see `docs/roadmap.md`.
- **Queued follow-ups, not scheduled** (each needs a short plan; `docs/decisions.md`, 2026-11-20): gimbal visuals, every engine gimbals, RCS exhaust effects and an RCS off switch.
- **Small loose ends**: the Milestone 10 leftovers listed in `docs/handoff.md`, and the Milestone 9 known limits (panels that point, shadow from more than the host's family, the "capsule" wording of the one-command-part message).

## How to work
- **Plan first, then wait for approval** (unless the user has already said to build it all). Write `docs/milestone-N.md` in the style of `docs/milestone-9.md`: goal, rules and starting values, numbered steps with "done when", which steps touch the physics core, save format or warp catch-up and where the advisor is consulted, golden records (ideally none change), hand checks (from 84), a before-calling-it-done list, and questions.
- After approval, follow the plan step by step; for each step: code and tests; `set -o pipefail; npm test 2>&1 | tail -6 && npm run build && git add -A && git commit -m "..."` (never chain with `;`); look in the browser at anything visible (a dev server may already run on port 5173: use `preview_start` with a `url`; `window.__dh` gives `loadScenario`, `advance`, `dispatch`, `readouts`); log decisions as dated lines at the bottom of `docs/decisions.md`. Commit on `main`, do not push.
- Rules from `CLAUDE.md` stand: the sim is pure and deterministic; patched conics; one event finder; data in `data/*.json` validated by Zod; American spelling for anything the player reads; every format change bumps the version with a migration and an old fixture; **existing designs must fly exactly as before and no golden or expected value changes without asking**.
- If usage runs short, stop at the end of a step: commit, update `docs/handoff.md` with exactly where things stand, and rewrite this file as the prompt to continue.

## At the end
Update `docs/handoff.md`, `docs/design-status.md` and `CLAUDE.md` (current milestone, formats, test count); rewrite this file for whatever the user chooses next (do not pick for them); commit; give the user a short plain summary: what was built, what the code contradicted in the documents, which tests or golden records changed and why, what you could not check, what the advisor changed, and the decisions you need from him.
