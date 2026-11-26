# Prompt for the next session: the user's choice (not yet made)

> Written 2026-11-24 after Milestone 18's first pass (a balance audit with no value changed). **Do not pick the next work for the user.** Ask which, from the options below. Run on **Opus**. Use the `advisor` subagent (or the built-in advisor tool, not both for one question).

You are taking over Delta Horizon, a 2D rocketry game in TypeScript (Vite, PixiJS, Vitest, Zod). The user, Terence, is not a command-line expert and wants a complete, playable game; run setup commands yourself and explain plainly. He **cannot play-test for now**, so look at the game in the browser pane after every visible change and say exactly what was not looked at. Read `CLAUDE.md`, `docs/handoff.md` (state, limits, hand checks; checks 2, 8 and 55 to 112 have never been done by the user), `docs/design-status.md`. Run `npm install` if needed, `npm test` (1,418 tests in 162 files), `npm run build`.

## What was just done
Milestone UX (`docs/milestone-ux.md`): small details from KSP and SFS, save format 16, no golden moved. Before it, Milestone 12t (`docs/milestone-12t.md`): Era 4 tech, eight nodes and the tree merges (P7), no golden moved. Before it, Milestone 18's first pass (`docs/milestone-18.md`): findings F1 to F12 and proposals P1 to P8 in `docs/balance-audit.md`, a generated `docs/balance-table.md`, audit tests in `src/sim/career/audit/` that pin each finding as it stands, two new hints, and a packaging comparison (`docs/packaging.md`). **No data value changed.**

## Options to put to the user
1. **Apply audit proposals** (`docs/balance-audit.md`, "Proposed changes" and "Decisions for the user"). Apply only the rows the user approves, one commit each, with the scripted career's rows before and after. Applying a proposal fails its pinned audit test on purpose: update that test in the same commit. P4 (the engines) moves golden records: ask before re-recording.
2. **Debris** (`docs/milestone-6b.md` item 2): keep dropped stages until they land, re-recording six goldens and two balance checks (11 tests in 7 files), or leave it.
3. **More sprites:** the other parts (probe core, batteries, solar, antennas, parachutes, legs, ports, RCS, heat shield, fairing, strut, nose cone) and the Gimbal engine.
4. **Milestone 12** (transfer planning and Era 4 propulsion), **13** (crew and EVA), the rest of `docs/roadmap.md`; the queued **every engine gimbals** and **RCS off switch** (ask first). Milestone 18's second pass (the tree at 30 to 45 nodes, re-pricing) comes after 12 to 17.
5. **Packaging:** only if the user wants a desktop app now (`docs/packaging.md` recommends staying in the browser; check Safari first if Tauri is chosen).

## Rules that stand
Follow `CLAUDE.md`: plan first and wait for approval for anything big, tick steps, `set -o pipefail; npm test 2>&1 | tail -6 && npm run build && git add -A && git commit -m "..."` (never chain with `;`), log decisions as dated lines in `docs/decisions.md`, American spelling for player text, advisor before declaring a milestone done. After any data change, regenerate the balance table (`UPDATE_BALANCE_TABLE=1 npx vitest run src/sim/career/balanceTable.test.ts`).
