# Milestone 18: Whole-game balance audit (option a)

> **Started 2026-11-24.** The prompt (`docs/archive/milestone-18-prompt.md`) asks the user first whether to (a) audit what exists, (b) build Milestones 12 to 17 first, or (c) something else. The user said "don't ask me anything, just implement for now and questions at the end", so this session took **(a), the recommended option**. That instruction settles the choice of option only: it does **not** approve balance changes. So this pass **changes no career or flight value in `data/*.json`, re-records no golden and relaxes no existing test**. Every proposed change is a row in "Proposed changes" below and waits for the user. The user cannot play-test, so everything here is by script.

**Goal:** one measured pass over the game as it stands (Milestones 1 to 11, S, 6 and 6b): a table of every part, node and reward that regenerates itself; reference missions for the content that exists; checks that each part earns its place and no exploit is open; tree pacing and economy numbers at each gate; findings with proposed changes for the user to approve; the tutorial and hints brought up to date; a packaging comparison. The tree stays open for Milestones 12 to 17.

## Rules

- **Baseline, untouched:** the golden records, `mission.test.ts`, `progression.test.ts`, `scienceBudget.test.ts` and every existing expectation. New checks go in new test files.
- **Each result is labelled** *flown* (the scripted `Pilot`, a player's controls only) or *by Δv budget* (rocket equation from the catalog), as `progression.test.ts` already does.
- **Findings, not fixes:** a finding states a number; a proposal is a row (value, before, after, effect on the scripted career). Nothing in the proposals is applied until the user approves it. Out of scope as well: debris persistence, removing the Gimbal Engine, the RCS off switch (all queued for the user).
- **No new autopilots.** Planet flights reuse `aimedTransfer.ts`; docking reuses `testing/docking.ts` and `approach.ts`.
- Test time: long flights carry the 600 s timeout used elsewhere; the added time to `npm test` is reported.

## Steps

1. **Plan** (this file). *Done when* committed.
2. **The balance table.** `src/sim/career/balanceTable.ts` builds a Markdown table from the catalog: the 34 parts (mass, cost, thrust, Isp, node that unlocks it), the 24 nodes (cost, prerequisites, milestone gates, what they unlock), the 17 milestone rewards and the launchpad steps. `balanceTable.test.ts` fails when `docs/balance-table.md` is stale; `UPDATE_BALANCE_TABLE=1 npx vitest run src/sim/career/balanceTable.test.ts` rewrites it. *Done when* the file exists and the check passes.
3. **Exploit and gate checks** (`src/sim/career/exploits.test.ts`, `gates.test.ts`): what Cradle can really give in science before Lumen (situations by region, instruments, the milestones that need no Lumen) against the 9 t gate's assumption of 105; whether a probe core or solid motors let the 4.5 t pad reach orbit, and whether a probe orbit counts as First orbit; recovery never refunding more than was paid; sponsorship per flight and per minute against a first-time milestone; the funds floor not becoming spendable money (an existing test); instruments alone not buying the tree. *Done when* each is a passing test or a written finding.
4. **Reference missions and the engine comparison** (`src/sim/career/referenceMissions.test.ts`, `engineChoice.test.ts`): a relay satellite and a science probe (flown), a shielded return and a fairing payload (the return is already flown; the fairing flown to orbit), a two-launch docking (flown with the existing docking support where it reaches), a Rust lander and an Ember flyby (by Δv budget, with the aimed transfer as the flown check where it exists), a Vesper capture (propulsive; aerocapture has no corridor, recorded as a finding). For engines: the lightest and the cheapest stage for each payload and Δv target, per engine; every engine should win at least one case and none all.
5. **"Remove it", tree pacing, economy** (`partRoles.test.ts`, `treePacing.test.ts`): for each part class, which reference mission needs it, is helped by it, or neither; science at each gate of the scripted career (20, 70, 55, 102, 182 after each flight) against the nodes then open; the fraction of the tree affordable at first orbit and first landing; nodes that change nothing in play; funds slack at each gate; Vesper and Ember hazards against a capsule.
6. **Tutorial and hints:** bring `src/app/tutorial.ts` and `src/app/hints.ts` up to date (probes, power and comms, heat, Vesper's air, docking, RCS, the part menu's camera actions); look at the first ten minutes in the browser pane.
7. **Packaging:** `docs/packaging.md`, one page: stay in the browser, Tauri, Electron; a recommendation. Not built.
8. **Findings and docs:** `docs/balance-audit.md` (the findings with numbers, and the proposed changes as rows), handoff, design-status, decisions, CLAUDE.md, roadmap, next-session prompt; advisor review; commit.

## Golden and test impact

None expected: no data value changes. New test files only. If any existing test moves, the step stops and reports it.

## Hand checks (from 98)

98. **A whole career by hand** from the first sounding rocket to a Rust landing (the main one): note the flights per gate, when money or science ran short, which nodes you bought and which you never wanted.
99. The tutorial from the main menu, start to parachute landing, after this pass's text changes.
100. The hints for probes, power, heat and Vesper appear once each at sensible moments.

## Before calling it done

- `npm test` and `npm run build` pass; no existing expectation changed.
- `docs/balance-table.md` regenerates and is current.
- Every finding has a number and a label (flown or by budget); every proposal is a row with before and after.
- The handoff says what was not checked by hand.

## Questions (for the end)

Collected in `docs/balance-audit.md`, "Decisions for the user".

## Status

- [x] 1. Plan
- [x] 2. Balance table (`docs/balance-table.md`, `src/sim/career/balanceTable.ts`)
- [x] 3. Exploit and gate checks (`src/sim/career/audit/treePacing`, `economy`, `padSkip`)
- [x] 4. Reference missions and engine comparison (`audit/referenceMissions`, `audit/engineChoice`)
- [x] 5. Remove it, tree pacing, economy (`audit/partRoles`; tree pacing and economy above)
- [x] 6. Tutorial and hints (two new hints: `heating`, `partMenu`; probe steering advice; the tutorial's last card)
- [x] 7. Packaging (`docs/packaging.md`)
- [x] 8. Findings and docs (`docs/balance-audit.md`)

## Built (2026-11-24): what differs from the plan

- The audit tests live in `src/sim/career/audit/` (six files), not under the names planned in step 3 to 5. Shared sums are in `src/sim/testing/audit.ts`.
- The relay satellite carries a mirrored pair of Small Relays: one Relay Dish on one side tips a probe rocket over (finding F7).
- Not flown, by budget instead: Rust, Ember and Vesper missions; a two-launch docking and a fairing payload (covered by existing goldens and tests). See `docs/balance-audit.md`, "Not done".
- Test impact: no existing test changed. New: 22 tests in 7 files (1,387 in 154). The audit adds about 2 s to `npm test`.
- Advisor: consulted before the plan (built-in advisor tool); its points shaped the step order, the stale `cradleScience()` check (F2) and the probe pad-skip check (F5). The end review found F2 had counted a Cradle flyby (corrected: the gate holds by 0.25, not open by 1.3) and F7 was asymmetry, not torque (re-flown: the 7.8 t probe rocket orbits with mirrored parts); the probe hint was reworded to match, and F4 reframed after reading the 2026-11-13 decisions.
