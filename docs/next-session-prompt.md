# Prompt for the next session

Use this only after the user has approved `docs/milestone-3.md` (its top box will say "Approved"). Paste the text below into a new Claude Code session opened in this folder.

---

Build Milestone 3 of Delta Horizon (rocket design depth). The plan in `docs/milestone-3.md` is approved.

Read, in this order: `CLAUDE.md`, `docs/handoff.md`, `docs/milestone-3.md`, then `docs/roadmap.md` for context. Run `npm test` and `npm run build` first to confirm a clean start.

I can't play the game by hand for a while, so:
- The scripted full-mission and full-career tests (`mission.test.ts`, `progression.test.ts`) and the golden tests from step 0 are regression checks that must keep passing.
- Don't change existing flight feel or balance unless a test shows it's broken. If a step can't keep stack-only rockets bit-for-bit the same, stop and ask me.
- Keep the "Waiting for hand checks" list in `docs/handoff.md` up to date as you add things.

Work through the steps in order without asking for approval. For each step: code and tests, `npm test` and `npm run build` passing, a look in the browser for anything visible, tick the step, log decisions in `CLAUDE.md`, commit. Consult the `advisor` subagent before every step marked Physics core or Save format, before settling any balance number, and before declaring the milestone done; tell me when you decide against its advice and why.

Be straightforward about what you could not check. When something needs my hands, give me exact clicks and keys. Finish with a short report: what was built, what you verified and how, and what is still unverified.
