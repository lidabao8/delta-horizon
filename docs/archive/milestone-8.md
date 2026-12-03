# Milestone 8: Science depth, game rules and Science mode

> **APPROVED 2026-11-20 (the user said "build milestone 8" with the recommended answers); in progress.** Sub-milestones are 8a to 8h. Answers to the questions at the end win over everything above them. Start values are for planning; the balance step tunes them with the advisor.

**Goal:** science becomes something the player plans a mission around; a game's rules are chosen when it is created; Science mode (the tree, no money) becomes worth playing.

## Rules and starting values

- **Small parts (instruments)** are drawn *in front of* a host part ("overlay"), move, turn and separate with it, add mass and function, and add no drag, contact or collision. Mass 5–40 kg each, cost 200–1,800 funds.
- **Experiments** (8): thermometer, barometer, camera, Geiger counter, magnetometer, seismometer, orbital mapping camera, surface sample. Each works only in listed situations (for example barometer: lowAir/highAir; seismometer: landed; surface sample: landed, and a bonus when the capsule is recovered).
- **A result** is one experiment in one situation (`body:band`) and, for landed and low bands, one region. **Each (experiment, situation, region) pays once per game.** Value = experiment base × band value × body multiplier (the capsule's existing tables), 40% when the experiment is done (transmitted) and 60% on recovery, as the capsule's situations pay today.
- **Regions:** named longitude arcs per body, in `data/bodies.json` (for example Lumen: four arcs; Cradle landed: three; Pip: two). Only landed and low-space/low-air bands use regions; others have one.
- **Flyby** situation (`body:flyby`): first time a vessel leaves a body's sphere of influence having passed below its low-space altitude without orbiting; pays only through experiments. **Sample-return bonus:** a surface sample recovered at the home body pays +50% of its value, once per body.
- **Science list:** a panel (Mission control) of every (experiment, situation, region): collected, remaining, worth.
- **Game rules** (`rules` in the save), chosen at creation: funds reward multiplier, science reward multiplier, part cost multiplier, starting funds, revert allowed, quickload allowed, science-mode flag. Presets: **Relaxed**, **Standard** (= today's game exactly), **Hardcore** (a preset only), **Custom**. Fixed after creation; shown read-only in the pause menu.
- **Science mode:** every part cost is 0, funds are not shown, the tree is paid in science. **Launchpad gate (proposed):** levels open with milestones (second level after Reach space, third after Orbit, fourth after Lumen flyby, fifth after Lumen landing) instead of funds.
- **Tech nodes (5):** Basic instruments (thermometer, barometer), Surface science (seismometer, surface sample), Imaging (camera), Fields (Geiger counter, magnetometer), Orbital survey (mapping camera). 20–70 science each, after existing nodes (total of 5 ≈ 200).

## Balance guard

- The capsule's `body:band` records (`career.recorded`) are untouched. Regions, flyby and the sample bonus pay **only through experiments**, so `progression.test.ts` and `mission.test.ts` (no instruments) pass unchanged.
- **Instruments cannot buy out the tree:** a new `scienceBudget.test.ts` sums every payable (experiment, situation, region) reachable up to each milestone (Cradle only; Cradle plus Lumen flyby; Lumen landing) and asserts it is below the cost of the nodes then open plus the next, so the tree always needs a farther destination. Each situation paying once caps the total, so there is no repeat-flight farm.
- **No dominant science bus:** instruments weigh 5–40 kg against a launchpad's 2,700 kg first level, cost real funds (about 8% of the first rocket for a full set), and each experiment works in only some situations, so a full set is only worth carrying where it pays. The advisor checks this before the balance is settled; if one set on every flight is clearly best, mass and cost go up.

## Where results live

On the **vessel**, as `science: { partId, experimentId, situation, region, doneAt }[]`, keyed by the instrument's instance id.
- **`splitVessel` / staging:** results travel with their instrument's part; dropped pieces carry their own, and pieces carrying results are recovered like the capsule.
- **Docking:** a merged vessel keeps every owner's results; undocking returns each to its owner by part id. Recovery of a docked pair counts each result once (a set of keys, not a sum).
- **Recovery** pays the 60% remainder and marks the keys in the world's `scienceDone` set, which is what "pays once" reads.
- A destroyed vessel loses its unrecovered share (the 40% paid when done stays, as the capsule's does today).

## Warp catch-up

Situations are sampled once per tick, so rails warp can pass through a band unsampled. An experiment is **run by the player** (a button in the HUD list, or the part menu), only while the vessel is in a valid situation, and never during rails warp (the button is off at rails warp, as the thrust is). Warping to a point stops at situation changes (the event finder already stops at SOI and atmosphere edges; low-space entry joins it), so a band is never skipped silently.

## The small parts: overlay (recommended) and what it costs

A small part carries `attachedTo: { instanceId: host, node: 'overlay', at: { x, y } }` (position inside the host's outline, in the host's frame). Format changes: **blueprint and design format 5, save format 13**, through `upgradeBlueprint` (every old blueprint is valid unchanged; the bump records that `overlay` is now a node).

| Reader | Overlay parts |
|---|---|
| `massProps` (mass, center of mass, inertia) | **counted** (the one physics-core change; gated so a design without instruments runs the same float operations) |
| `deltaV`, `designCost`, `vesselStats` | counted |
| `drag`, `contact`, `collision`, `canFire` plume strip, `overlapsOf`, `joinsOf`, stack and side rules | skipped |
| `separation` / `splitVessel` | moves with its host |
| `render` (builder and flight) | drawn on top of the host |

Host behavior: a host that turns, flips or is resized keeps the part at the same relative spot (resize keeps it inside the outline or refuses); lifting a host carries its overlays; Ctrl-lifting a host alone leaves its overlays on the table loose; deleting a host deletes its overlays. Round trips: `workbench-v1.json`, `workbench-v2-pre-sfs.json`, `freeBuilderOldDesigns.test.ts`.

**Alternative:** new side parts on a face. No new link form and no format 5 for overlays, but they compete with legs and RCS for faces, stay upright, cannot sit on top of or below a part, and change the silhouette.

## Steps

| # | Step | Done when | Physics core / save format | Advisor |
|---|---|---|---|---|
| 8a | Rules in the world: `rules` object, presets, defaults reproduce today; menu at creation, read-only in pause menu | Standard game identical bit-for-bit; every fixture loads | **Save format 13** | Before |
| 8b | Overlay link, small-part data schema, builder placement and drawing | A part can be placed, turned with its host, lifted, deleted, saved, loaded | **Blueprint/design 5**; **mass props** | Before |
| 8c | Regions and the flyby situation in data and sim | Region of a vessel is readable; flyby event emitted once | save (read-only data) | |
| 8d | Experiments: data, running them, results on the vessel, payout, recovery, split, docking | One scripted mission per experiment pays as expected; no double pay | save | |
| 8e | Science list panel and HUD experiment list | Collected, remaining, worth readable | | |
| 8f | Science mode and the launchpad milestone gate | A Science-mode game reaches orbit with the scripted pilot | save | |
| 8g | Five instrument tech nodes, `scienceBudget.test.ts`, balance | Budget test passes; `progression` and `mission` unchanged | | **Before settling** |
| 8h | Hand checks, docs, advisor review | Handoff list from 49; milestone note ticked | | Before done |

Records: new golden files only (`goldenInstruments.test.ts`, one with an overlay design and one without proving no change). No existing record is re-recorded.

## Hand checks (from 49)

49 Create a game with each preset and read the rules in the pause menu. 50 Plan and fly a science mission (barometer and thermometer to high air); read the science list. 51 Land on Lumen with a seismometer and a surface sample, recover it, check the bonus. 52 Start a Science-mode game and play to orbit. 53 **Hand check 8:** play a career by hand before rewards change (question 6).

## Before calling it done

Every golden record, `mission.test.ts`, `progression.test.ts` and every fixture pass unchanged; new fixtures `save-v12-*` with `-after`; `npm run build`; advisor review; handoff, design-status, CLAUDE.md updated; next-session prompt rewritten.

## Questions for the user (my recommendation first)

1. **How small parts attach:** overlay (above) or side parts on a face.
2. **Science mode's launchpad gate:** levels open with milestones.
3. **Regions, and "each situation pays once":** yes to both.
4. **The balance change (roadmap decision 15):** the guard above (instruments cannot out-earn the tree; capsule records unchanged).
5. **Split into 8a (rules, regions, experiments, science list) and 8b (Science mode, instrument nodes, balance)?** Recommended: one milestone, in the step order above, with a commit per step.
6. **Hand check 8:** can you play a career by hand first? Recommended: yes, before 8g settles the balance.

## Built notes

- **8a built 2026-11-20.** Save format 13: `world.rules` (presets Relaxed, Standard, Hardcore in `data/career.json`; Standard defaults for every old save), the career's `experiments`, `experimentsReturned`, `flybys` and `sampleBonus`, and `vessel.science` (objects `{partId, key}`, kept with the part when a vessel or a docked partner is split). Advisor changes: the funds multiplier applies to milestone and sponsorship funds only (never refunds); the part cost multiplier applies to launch and recovery alike; `startFunds` is a multiplier used once at creation; Hardcore turns off Revert and quickload. The New game dialog has a rules choice for careers. Tests: `format13.test.ts`, fixtures `save-v12-career(.json, -after.json)` (the docked migration is covered by `save-v11-docked.json`). Existing tests changed only for the new format number and the new default fields; `golden.ts` records the career without the new lists, so no record was re-recorded. Docked partners keep their own `science` in `partner.science` (not under prefixed ids on the host, as the advisor suggested); revisit in 8d if the merged-assembly cache rebuild on each run matters.
- **8b built 2026-11-20 (PAUSED here at the user's request; 8c to 8h not started).** Overlay parts: `overlay: true` in part data, `attachedTo.node: 'overlay'` with the part's own `place` authoritative (no second `at` position, per the advisor). **Departure from the plan:** the blueprint and design format stays 4 (the new node only widens what is accepted, every old blueprint is valid unchanged), so only the save format moved (13); this saves touching every test builder and fixture. `Assembly.overlays` is absent unless a vessel has some, so every existing vessel runs the same arithmetic; overlays count in `massProps`, `deltaV`'s mass, `designCost`/`recoveryFunds` and the research check (`massParts`), and in nothing else (not drag, contact, collision, `canFire`, overlaps or joins). The builder (`freeBuilder.ts`): an instrument is dropped inside a part (`mergePiece`), is carried with its host by lifting, is deleted with it, and lies loose if its host is lifted alone. Drawn as an amber box in front of the host. The eight instruments (thermometer, barometer, camera, Geiger counter, magnetometer, seismometer, mapping camera, surface sample) and their five tech nodes (`instruments`, `imaging`, `fields`, `surfaceScience`, `orbitalSurvey`, 195 science in all) are in the data now, with their `instrument` blocks (bands, value, regional, returned-only), but nothing runs an experiment yet (8d). Known limits: the palette thumbnails of the instruments are plain boxes; docked partners' overlays are carried into the merged vessel's mass but untested in flight; resizing a host tank does not move an instrument inside it. Tests: `overlay.test.ts`, and `catalog.test.ts` / `paletteGroups.test.ts` list the new parts and the Science group.
- **8c and 8d (sim side) built 2026-11-20 (resumed after the pause).** The user cut the camera, Geiger counter, mapping camera and surface sample, so four instruments remain: thermometer (every band and flyby), barometer (low and high air), magnetometer (high air, space, flyby), seismometer (landed). The nodes `imaging` and `orbitalSurvey` went with them (`instruments` 20, `fields` 40, `surfaceScience` 45). **Regions** are longitude arcs per body in `data/career.json` (four each at Cradle and Lumen, worth 1.0 to 2.0 times); they apply to the landed, low-air and low-space bands. **Flyby** is space around a body on a path with energy at or above zero (value 15 times the body's multiplier). `src/sim/career/experiments.ts` holds the places, keys (`instrument@body:band#region`), values and shares; the `runExperiment` command (refused for the wrong place, a repeat on the same vessel, or rails warp) pays 40% now, and recovery pays the other 60% once per key in the whole game (`experimentsReturned`). Standing on the home body is nowhere (as for the capsule's own records). Value = band value x body multiplier x region multiplier x instrument value. Dropped pieces carry their results (`scienceOf`). Tests: `experiments.test.ts`. Not yet: the HUD list to run them, the science list, Science mode, the balance test.
- **8e built 2026-11-20.** The flight HUD has an Experiments panel (top left, under the clock) listing the flown vessel's instruments: Ready with what a run is worth here, Done here, Does not work here, or "Slow the warp" in rails warp; its Run button queues `runExperiment`. Mission control has a Science section: every experiment the game offers (instrument x body x band x region), collected / run and waiting to come home / open, and the worth still open. Dev scenario "Instruments, career, 12 km up" carries all four. Checked in the browser (thermometer over the Dune seas paid 2.5 science, 40% of 6.3).
- **8f built 2026-11-20.** Science mode: "Start a science game" in the New game dialog (`rules.scienceMode`). Launches cost nothing (still refused for mass and research), funds are never paid (milestones, sponsorship, recovery), the launchpad cannot be bought and instead opens with milestones (`scienceModePad` in `data/career.json`: Reach space, First orbit, Lumen flyby, Land on Lumen open levels 2 to 5), funds are hidden in the summaries, Mission control and the builder. Research still costs science. Tests: `scienceMode.test.ts`.
- **8g built 2026-11-20 (balance, before the advisor's final review).** Instrument values are small on purpose: thermometer 0.10, barometer 0.14, magnetometer 0.16, seismometer 0.22 (times band, body and region). All 43 experiments together are worth about 445 science against a 635-science tree; at Cradle about 55 in all; the best single run (a seismometer in the Rille valleys at Lumen) about 44. `scienceBudget.test.ts` holds this: every instrument together under 75% of the tree, Cradle's under 20%, everything at Cradle (capsule situations, home milestones, instruments) under 50%, no run worth more than two thirds of the dearest node. First draft values (1.0 to 2.2) made Lumen worth 3,900 science: caught by the sum before it shipped. "No science bus" check: an instrument weighs 10 to 30 kg and costs 300 to 1,200 funds, and pays once per place, so carrying all four everywhere earns only where they work.
- **Advisor's final review (Opus, 2026-11-20) and what it changed.** One blocker, fixed: `splitVessel` (staging a vessel with a turned part, or undocking) crashed on any vessel carrying an instrument, because it looked parts up in `allParts`, which leaves overlays out; it now uses `massParts`, with a test that stages a turned-tank rocket carrying a thermometer (it fails without the fix). No double pay or funds path was found (splitting, docking, recovery and Science mode all checked). Fixed nits: the HUD's worth now includes the reward multiplier and shows the 60% still due on return; a test name. Accepted: with the Relaxed preset (science x1.5) all instruments together are worth about 667 against a 635 tree (the budget test checks Standard); one low orbit collects every low-space region (design note); `career.flybys` and `career.sampleBonus` are saved but unused (drop at the next format bump); Science mode's launchpad levels are 2 to 5 in the player's numbering (data levels 1 to 4).
