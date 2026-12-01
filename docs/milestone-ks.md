# Milestone KS: science like KSP's Science mode (built 2026-12-01)

Asked by the user on 2026-12-01: "redo the science progression to be exactly like how KSP science mode works, where you have to run each science experiment per biome or scenario. Keep the panel where you can see and run all the experiments. Include a crew report experiment."

## What changes for the player

1. **Science comes only from experiments.** The automatic science for entering a place (today: a capsule records "high in the air over Cradle" by itself, 40% at once and 60% on recovery) is removed. Nothing pays science unless you run something. (Vessels still remember where they have been, for sponsorship and the "return" milestones.)
2. **Each experiment pays per subject.** A subject is *experiment × body × situation*, and *× biome* where that experiment cares about biomes in that situation (KSP's "biome mask"). Situations are KSP's: landed, flying low, flying high, in space low, in space high (no "splashed": there are no oceans). Our regions become the biomes.
3. **Diminishing returns, as KSP does it.** Each subject has a cap. A result brought home pays `(cap − already collected) × base / cap`; sent by radio it pays that times the experiment's transmit share. So the first return of a crew report pays everything, a second pays nothing; a seismometer (base 20, cap 22) pays 20, then about 1.8, then less. Sending first and returning later collects the rest, never more than the cap.
4. **Run, then keep or send.** Running an experiment stores the result on the vessel (any number, as if collected into the capsule). The panel then offers **Send** (pays the transmit share, needs a link and charge as today) for each stored result; whatever was not sent pays the rest on recovery. A result can be run again in a new place. This replaces today's "sent automatically when there is a link". *(Question 4.)*
5. **Crew report.** Every crewed capsule carries one, built in (no part to add, no research needed): works in every situation, biome-dependent landed and flying low, base 5, cap 5, sent at 100%. Probe cores have none (as in KSP).
6. **Landed on Cradle counts** (KSP lets you do science at KSC's biomes): Cradle's landed situation exists, at a low multiplier.
7. **The experiments panel stays**, listing every experiment on the vessel (the crew report first), each with where it would run ("Landed, Dune seas"), what a run is worth now (0 when the subject is used up, so you can see at a glance what is worth doing), and Run; stored results with their Send value; **Run all** (runs every experiment that would pay here). Mission control's science list shows every subject with collected / cap.
8. **No flyby situation.** KSP has none; passing a world counts as in space high or low there.

## Values (KSP's stock numbers where an equivalent exists)

Experiments:

| Experiment | Base | Cap | Sent | Situations | Biome-dependent in |
|---|---:|---:|---:|---|---|
| Crew report (capsule, built in) | 5 | 5 | 100% | all | landed, flying low |
| Thermometer | 8 | 8 | 50% | landed, flying low, flying high, space low | landed, space low |
| Barometer | 12 | 12 | 50% | landed, flying low, flying high (worlds with air) | landed, flying low |
| Seismometer | 20 | 22 | 45% | landed | landed |
| Magnetometer | 20 | 22 | 40% | flying high, space low, space high | space low |

Situation multipliers per body (KSP's Kerbin, Mun, Minmus, Kerbol, Moho, Eve, Duna, Ike, matched to our worlds):

| Body (KSP twin) | Landed | Flying low | Flying high | Space low | Space high |
|---|---:|---:|---:|---:|---:|
| Cradle (Kerbin) | 0.3 | 0.7 | 0.9 | 1 | 1.5 |
| Lumen (Mun) | 4 | — | — | 3 | 2 |
| Pip (Minmus) | 5 | — | — | 4 | 2.5 |
| Halcyon (Kerbol) | — | — | — | 11 | 2 |
| Ember (Moho) | 10 | — | — | 8 | 7 |
| Vesper (Eve) | 8 | 6 | 6 | 7 | 5 |
| Rust (Duna) | 8 | 5 | 5 | 7 | 5 |
| Flint, Ash (Ike) | 8 | — | — | 7 | 5 |

Biomes: the four regions Cradle, Lumen, Ember, Vesper and Rust already have; **new four-region sets for Pip, Flint and Ash** (names to be written; Halcyon has none). The band heights (flying low below, space low below) stay as they are.

**Science on offer** (every subject collected in full, by script): Cradle 317, Lumen 989, Pip 1,267, Halcyon 439, Ember 2,589, Vesper 3,252, Rust 3,129, Flint 2,130, Ash 2,130; about 16,200 in all, against a tree of 2,185. Cradle alone (317) buys the early tree: the first crew reports (37 from Cradle) pay for Staging, Stability system or Basic instruments; with instruments Cradle gives the rest. Lumen and Cradle together (about 1,300) buy about 60% of the tree, as in KSP where the Mun and Minmus carry the middle game. Tree costs are not changed in this plan; they can be tuned after a play-through.

## Changes in code (one commit per step)

- **KS1 Data and schema:** `InstrumentSchema` becomes `{ base, cap, transmit, bands, biomeBands }` (`value` and `regional` go); the capsule gets an instrument (a command part may carry one; today only overlay parts may); `career.json` science gets per-body situation multipliers in place of `bands` × `multiplier`, regions for Pip, Flint and Ash, and loses `transmitFraction` and `flyby`.
- **KS2 Sim:** `experiments.ts` rewritten around subjects (`subjectKey`, `subjectValue`, `paid(cap, collected, scalar)`); `CareerState` gets `scienceCollected: Record<subjectKey, number>` in place of `experiments`, `experimentsReturned`, `recorded`, `returned`, `flybys`, `sampleBonus` (situations a vessel visited stay on the vessel for sponsorship and milestones); `updateCareer` stops paying situation science; `runExperiment` stores only; a new command `transmitResult`; `payRecovery` pays stored results by the formula.
- **KS3 Save format 18:** migration from 17 (old paid experiment keys become collected amounts at the new values, capped; old automatic situation science is dropped from the record but the science already in the bank stays), a fixture of a version-17 career save, and the advisor's review before it lands.
- **KS4 Panel and screens:** experiments panel (crew report row, worth now, Run, stored results with Send, Run all), Mission control science list by body showing collected / cap, the flight report's science lines, messages, the hints that mention science.
- **KS5 Science mode rules** (questions 2 and 3).
- **KS6 Checks:** own tests for the formula, the subjects, the crew report, transmit then return, the migration; a flight in the browser (a hop: crew reports per biome, thermometer, Send, recovery).

**Tests that will move** (you asked not to chase golden records): every golden and balance check that carries career science (`progression.test.ts`, `mission.test.ts`'s science figures, the audit tests, `scienceBudget.test.ts`, `experiments.test.ts`, `scienceMode.test.ts`, the career goldens). They will be left failing or rewritten only where they test the new rules; the report will list them.

## Questions for the user (answered 2026-12-01: all four as recommended)

1. Career too, or Science mode only? (Recommended: both. It is one science system; Career is marked incomplete anyway, and keeping two rule sets would double the work.)
2. In Science mode, do milestones still pay science? (KSP's Science mode has no milestones. Recommended: no science from milestones; they still show as achievements.)
3. In Science mode, do research nodes still wait for milestones (e.g. Orbital navigation needs First orbit)? (KSP's tree only needs science and the node before. Recommended: drop the milestone gates in Science mode.)
4. Running an experiment: store it and let the player choose Send, as KSP does (recommended), or keep today's automatic sending whenever there is a link?

## Built (2026-12-01)

All of KS1 to KS6, as planned, with the user's four answers: one science system for Career and Science; Science games pay no science for milestones (shown as achievements) and ignore milestone gates on research; results are stored and sent by choice.

What differs from the plan or was added:
- The Experiments panel says where the vessel is for science ("Here: flying low over Cradle, Dune seas"); each experiment shows what a result is worth brought home and sent; **Run all** appears when two or more would pay. Messages name the subject with the biome's name.
- A vessel holds at most one result per subject (a second Run of the same subject is refused with "You already hold that result").
- Sponsorship (career funds on recovery) still uses the places a vessel visited, with the body's old multiplier, now `sponsorshipMultiplier`.
- Regions for Pip (Salt flats, Ice ridges, Great basin, Frosted lowlands), Flint (Scarps, Gray plains, Polar crater, Long ridge), Ash (Cinder fields, Old vents, Ash dunes, Highlands).
- `scienceBudget.test.ts` (the old "three times the tree" bound) is removed; the new pool check is in `experiments.test.ts`.

Tests: own tests in `src/sim/career/experiments.test.ts` (formula, subjects, biomes, crew report, holding, recovery, Sandbox, Science-mode rules, the pool) and `src/sim/save/format18.test.ts` (migration from a version-17 fixture); `comms.test.ts`'s sending tests rewritten for Send. **Moved and left failing (balance, as the plan said):** `audit/treePacing.test.ts` (two), `progression.test.ts` ("cannot help reach Lumen the first time"). Pre-existing failures are unchanged.

Seen in the browser: the panel at 12 km over Cradle (Run all stored three results; Send paid the crew report's 3.5 in full), Mission control's science list by body. Not looked at: a full recovery's report, the panel landed or in space, a Science game's research screen without milestone locks.

## Tree prices like KSP's (2026-12-01, the user: "make the tree prices comparable to KSP for the same general unlocks")

Each node is priced at the tier of the KSP node that unlocks the same kind of part (KSP's tiers: 5, 15–20, 45, 90, 160, 300, 550, 1,000). The tree goes from 2,140 to 6,968 science, about 43% of the 16,200 on offer (as in KSP, Kerbin, the Mun and Minmus buy the middle of the tree; the planets pay for the top).

| Node | Was | Now | KSP equivalent |
|---|---:|---:|---|
| Staging | 15 | 5 | Basic Rocketry / Engineering 101 (decouplers) |
| Solid motors | 30 | 5 | Basic Rocketry (RT-10 Hammer) |
| Basic instruments | 20 | 5 | Engineering 101 (2HOT thermometer) |
| Re-entry | 60 | 15 | Survivability (heat shield, drogue) |
| Stability system | 15 | 18 | Stability |
| Wider tanks | 20 | 20 | General Rocketry |
| Orbital navigation | 45 | 45 | Flight Control |
| Attitude control | 40 | 45 | Flight Control (reaction wheels) |
| Deep throttling | 40 | 45 | Flight Control tier |
| Vacuum engine | 60 | 45 | Advanced Rocketry (LV-909 Terrier) |
| Side boosters | 80 | 45 | General Construction (radial decouplers, struts, nose cones, fairings) |
| Probes | 30 | 45 | Basic Science (probe cores) |
| Heavy tanks | 60 | 90 | Fuel Systems (2.5 m tanks) |
| Lander engine | 80 | 90 | Propulsion Systems |
| Landing legs | 40 | 90 | Landing |
| Magnetic fields | 40 | 90 | Space Exploration |
| Solar power | 35 | 90 | Electrics |
| Surface science | 45 | 160 | Advanced Exploration |
| Dish antennas | 45 | 160 | Advanced Electrics |
| Docking (ports and RCS) | 60 | 160 | Specialized Construction |
| Relays | 60 | 300 | Electronics |
| Heavy lifters | 150 | 300 | Heavier Rocketry (3.75 m) |
| Advanced solar | 120 | 550 | Large Electrics (Gigantor) |
| Aerobraking | 140 | 550 | Advanced Aerodynamics tier (inflatable shield) |
| Electric propulsion | 160 | 1,000 | Ion Propulsion |
| Nuclear propulsion | 250 | 1,000 | Nuclear Propulsion (LV-N) |
| Radioisotope power | 180 | 1,000 | Experimental Electrics (PB-NUK) |
| Fission power | 220 | 1,000 | Experimental Electrics tier (no stock reactor) |

With prerequisites: the vacuum engine costs 88, docking 223, heavy lifters 415, nuclear 1,478, ion 1,613. In a Career game milestones still pay science and gate nodes as before. `docs/balance-table.md` is regenerated; the balance audit tests (`treePacing`, `progression`) were already failing after the science rework and move further.
