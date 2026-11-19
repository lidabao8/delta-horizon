# Prompt for session 1 of Milestone SFS (the simulation, steps F0-F5)

You are taking over Delta Horizon (TypeScript, Vite, PixiJS, Vitest, Zod). The user is not a command-line expert: run setup yourself. Be economical with usage: Sonnet or Opus is fine; no browser use in this session (the builder comes in session 2); call the `advisor` subagent (`model: "opus"` if Fable is out of credits) only before F1 (the format), before F4 (thrust and feed) and before declaring the session done.

Read, in this order: `CLAUDE.md`, `docs/milestone-sfs.md` (the whole file: "The user's answers" and "Change of answer 2" at the bottom win over everything above them; the advisor's review section wins over the draft design), `docs/handoff.md` (only the Milestone 5 part). Run `npm test` and `npm run build` (1,066 tests pass at the start) and tell the user if anything fails.

The plan is approved by the user's answers: stored `attachedTo` tree with fixed root plus per-part `place {x,y,rot,flip}` (rot in quarter turns, positions relative to the root's center, mirror twins as exact negations); 90 degree steps plus flip; builder table's up is the frame; a fired decoupler always drops its own side; every old design gets an explicit `place` at load and the golden records are re-recorded.

Do F0 to F5 only, in the order the review gave: F0 (audit all readers, including the "thrust along the nose" ones), then the general code (F2 to F4) tested first on an in-memory type, then F1 (blueprint 4, design 4, save 12, migrations writing `place` from the current assembly, fixtures written once), then F5 (staging, separation, docking). Chain `npm test && npm run build && git commit`; commit on `main`, do not push; tick steps in `docs/milestone-sfs.md` with a short "Built" note; log decisions in `docs/decisions.md`.

Re-recording rule (keep it cheap): do not run `npm run golden:update`. When the new path is complete, for each golden test file run the old-vs-new comparison first: every figure within 1e-9 relative. If larger, fix the code. Only then re-record that file alone with `UPDATE_GOLDEN=1 npx vitest run <file>` and check `git status`. `mission.test.ts` and `progression.test.ts` must pass unchanged; if not, stop and report.

Stop at the end of F5 (the builder is session 2). Update `docs/handoff.md`, tick the status line, rewrite this file as the prompt for session 2 (F6 to F8), commit, and summarize for the user: what was built, which tests and records changed and by how much, what the advisor changed, and any decision you need.
