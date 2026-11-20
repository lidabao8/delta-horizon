# Prompt for the next session: the user's choice (Milestone 11 is built)

> Written 2026-11-20, after all of Milestone 11 (the inner system, 11a to 11d) was built and committed. **The user has not yet chosen what comes next: ask them first, and list the options below. Do not pick for them.** Run on **Opus**. For reviews use the `advisor` subagent (`.claude/agents/advisor.md`) or the built-in advisor tool, not both for one question; consult it **before** any change to the physics core, orbit code, coordinate system or save format.

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game. Run setup commands yourself and explain things plainly.

## Read first
1. `CLAUDE.md`, then `docs/decisions.md` (the last lines), then `docs/handoff.md` (the Milestone 11c/11d and 11a/11b sections: state, findings, hand checks 67 to 77 that the user still has to do), then `docs/design-status.md` and `docs/roadmap.md`.
2. Run `npm install` if needed, `npm test` (1,302 tests in 136 files), `npm run build`, `git log --oneline | head`. Tell the user if anything fails.

## The options to put to the user
- **Milestone 9: probes, power and comms** (not built; it also brings sunlight falling with distance, which the inner-system hooks left out, and Rust's dust storms).
- **Milestone 12: transfer planning and Era 4 propulsion** (the transfer window planner, aerocapture predictions, nuclear thermal; the Rust transfer is now flown by hand from the map).
- **Later roadmap items** in `docs/roadmap.md` (13 crew and life support, 14 contracts and facilities, 15 reusability, 16 ISRU and depots, 17 Hardcore and Challenges, 18 whole-game balance and the finished tech tree, S part sprites).
- **Fixes from Milestone 11 the user may want:** direct aerocapture at Vesper is impossible with the Milestone 10 heating (see the handoff: change Vesper's air or the heating power?); the science-budget guard and the tree's size (Milestone 18); the "Lumen transfer" panel showing at any body; Halcyon-frame HUD wording; a scripted planet transfer for the pilot.
- **Still queued from before:** gimbal visuals, every engine gimbals (remove the Gimbal Engine), RCS exhaust effects and an RCS off switch, and the small Milestone 10 loose ends (`docs/handoff.md`).
- **The user's hand checks** 8, 55 to 66 and 67 to 77 have never been done: offer to walk through them.

## Rules (from CLAUDE.md and the milestone work)
- Plan before big changes and wait for approval; follow an approved plan step by step; keep `docs/decisions.md` current with one dated line per decision.
- Never change an expected value in `mission.test.ts` or `progression.test.ts`, or re-record a golden record, without asking the user. The goldens include `goldenMission` and `goldenReturn` (Cradle to Lumen and back, made before Halcyon became the root).
- Save format stays 14 unless a new saved field is needed (then one bump with a migration and an old-version fixture).
- Each step: tests, `set -o pipefail; npm test 2>&1 | tail -6 && npm run build && git add -A && git commit -m "..."`; look in the browser at anything visible (a dev server may already run on port 5173: use `preview_start` with a `url`); commit on `main`, do not push.
- Facts that bite: `homeId` (Cradle) is not `rootId` (Halcyon); `warpToIndex(tuning)` is the "top" level the tests use, the real top is 1,000,000×; a game day is Cradle's 6 hours; Vesper's air crushes tanks, so scenarios there use a capsule.

## At the end
Update `docs/handoff.md`, `docs/design-status.md`, `CLAUDE.md`; rewrite this file for what comes after; commit; give the user a short plain summary with the decisions you need from them.
