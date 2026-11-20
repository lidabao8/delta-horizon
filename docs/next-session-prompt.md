# Prompt for the next session: the queued follow-ups after Milestone 8

> Written 2026-11-20. Milestone 8 is built (`docs/milestone-8.md`, `docs/handoff.md` top section). The user queued three things (also in `docs/decisions.md`). Run on **Opus**. Use the `advisor` subagent (`model: "opus"` if Fable is out of credits). Each item needs a short plan and the user's approval first.

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert: run setup yourself and explain plainly. Read `CLAUDE.md`, `docs/handoff.md` (top section, then the hand-check list: new checks start at 56), and the last lines of `docs/decisions.md`. Run `npm test` and `npm run build` first.

## The three follow-ups

1. **Gimbal visuals.** Engine gimbal is built (the Gimbal Engine, `gimbalDeg` 6, torque in `gimbalTorqueNm`). Draw the nozzle and the exhaust swinging with the gimbal angle in flight (and the builder if useful). The sim must stay untouched by drawing; the angle comes from the steering the sim already computes.
2. **Every engine gimbals.** Remove the Gimbal Engine part and give every engine a gimbal range in `data/parts.json`. Old designs and saves that use `engine-g` must load (map it to Engine A, or keep the id as an alias); the tech node that unlocked it needs a new job or goes. Golden records that fly `engine-g` or any engine will change if gimbal torque changes: check with `COMPARE_GOLDEN=1 npx vitest run`, never re-record without telling the user why, and consult the advisor first (physics core).
3. **RCS exhaust and an RCS off switch.** Draw puffs from RCS thrusters while they fire, and add an option to turn RCS off (a bound key and a HUD switch, sent to the sim as a command so it stays deterministic; it is state on the vessel, so it is a save format change: bump, migrate, fixture).

## Milestone 8 leftovers (not asked for, for the user to decide)

The sample-return bonus was dropped with the surface sample. The instrument thumbnails in the parts list are plain boxes. Resizing a tank does not move an instrument inside it. The science numbers were never played by hand (hand check 55). Visual effects (roadmap item 6) and sprites (S) are still ahead.

## Rules that stand

Follow `CLAUDE.md`. Commit on `main` with the chain `set -o pipefail; npm test 2>&1 | tail -6 && npm run build && git add -A && git commit -m "..."` (never `;`: a broken build was once committed that way). Do not push.
