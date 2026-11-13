# Prompt for the next session

Paste the text below into a new Claude Code session opened in this folder.

---

Finish Milestone 1 of Delta Horizon. Steps 1 to 15 are done and committed; steps 16 (audio), 17 (tutorial and hints) and 18 (balance and full playthrough) remain, followed by the "Before calling the milestone done" list.

Start by reading, in this order: `CLAUDE.md` (the rules and decisions log), `docs/handoff.md` (where things stand, how to check the game in the browser, and notes for each remaining step), then the sections of `docs/milestone-1.md` for the step you are on. Run `npm test` and `npm run build` first to confirm the starting point is clean.

The plan in `docs/milestone-1.md` is approved, so work through the remaining steps in order without asking for approval. Ask me only if you need to depart from the plan or a decision in it turns out to be wrong. For each step: write the code and its tests, get `npm test` and `npm run build` passing, look at anything visible in the browser, tick the step in `docs/milestone-1.md`, add any decision to the log in `CLAUDE.md`, and commit.

Use the advisor. There is an `advisor` subagent (it runs on Fable) defined in `.claude/agents/advisor.md`. Consult it with the Agent tool before changing the physics core, orbit code, coordinate system or save format, before settling each balance change in step 18, and before declaring the milestone done. Give it the specific question, the files involved and what you have tried. Treat its answer as advice to weigh, and tell me when you decide against it and why.

Be straightforward about what you could not check. You cannot hear audio, and scripted flights are not the same as flying by hand. When a step's "done when" needs my ears or my hands, do everything you can check yourself, then tell me exactly what to listen for or fly, in plain steps. I am not a command-line expert: run commands yourself, and when I must do something, give me the exact clicks or keys.

Step 18 needs two decisions from me, so raise them when you get there, each with your recommendation: how re-entry and the parachute should work now that drag depends on attitude (the fully fuelled starter lander still falls too fast tail-first), and whether steering torque should be capped or scaled (a bare capsule spins far too fast, the full rocket turns very slowly).

When everything is ticked, finish with a short report: what was built in this session, what you verified and how, what is still unverified, and what you suggest for the next milestone.
