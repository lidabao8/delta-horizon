# Prompt for the next session: choose what comes after Milestone 10

> Written 2026-11-20, after Milestone 10 (atmosphere, heat and structure) was built. Run it on **Opus**. For reviews use the `advisor` subagent (`.claude/agents/advisor.md`; pass `model: "opus"` when Fable is out of usage credits, as it was in the last session). If no advisor can be started, say so and carry on.

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game. Run setup commands yourself and explain things plainly. When he must do something, give exact clicks and keys.

## Read first

1. `CLAUDE.md`, then `docs/decisions.md` (the last lines are the newest: the Milestone 10 lines explain every tuning choice), then `docs/handoff.md` (the Milestone 10 section at the top: what is built, the reductions, what the advisor found, hand checks 56 to 66), then `docs/design-status.md`.
2. Run `npm install` if needed, `npm test` (1,182 tests in 123 files), `npm run build` and `git log --oneline | head`. Tell the user if anything fails before you change anything.

## What to do

**Do not pick the next milestone yourself: ask the user.** The options:

- **Finish the small Milestone 10 loose ends** (all in `docs/handoff.md`): heat conduction between parts and a cooling constant per part; a delay before a joint breaks; bending loads; interstage and cargo bay as their own parts; dropping a fairing on a docked or sideways vessel; heat state across docking and undocking (ids can collide); showing a shield's ablator left; the solid motor's useless thrust-limit slider; a better fairing drawing.
- **The queued follow-ups** (`docs/decisions.md`, 2026-11-20): gimbal visuals, every engine gimbals (remove the Gimbal Engine), RCS exhaust effects, an RCS off switch.
- **The next milestones in `docs/roadmap.md`:** 6 (visual effects), 9 (probes, power, comms), 11 (the inner system), 15 (reusability) and the others.
- **Hand checks.** 55 and 56 to 66 in `docs/handoff.md` have never been done by the user; the balance of science, funds, heat and structure was tuned by script only. Offer to walk him through some.

## Rules that stand

Plan before big changes and wait for approval; approved plans are followed step by step. Commit after each working feature with `set -o pipefail; npm test 2>&1 | tail -6 && npm run build && git add -A && git commit -m "..."` (never chain with `;`), on `main`, do not push. The sim is pure and deterministic; every time-dependent system defines its warp catch-up; data lives in `data/*.json` and `data/tuning.json`; American spelling for what the player reads; consult the advisor before changing the physics core, orbit code or save format, and before declaring a milestone done. The heat numbers sit on a knife-edge for the scripted Lumen return: if a change to drag, mass or heat moves the pilot, stop and ask. Browser pane: the page is 1024x768 but screenshots are 800x600 (multiply by 1.28); `window.__dh` has the world, readouts, dispatch and scenarios.

## At the end

Update `docs/handoff.md`, `docs/design-status.md` and `CLAUDE.md`, rewrite this file, commit, and give the user a short plain summary.
