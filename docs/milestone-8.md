# Milestone 8: Science depth, game rules and Science mode

> **DRAFT 2026-11-20, waiting for the user's approval.** Nothing here is built. Answers to the questions at the end win over everything above them. Start values are for planning; the balance step tunes them with the advisor.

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
| M0 | Rules in the world: `rules` object, presets, defaults reproduce today; menu at creation, read-only in pause menu | Standard game identical bit-for-bit; every fixture loads | **Save format 13** | Before |
| M1 | Overlay link, small-part data schema, builder placement and drawing | A part can be placed, turned with its host, lifted, deleted, saved, loaded | **Blueprint/design 5**; **mass props** | Before |
| M2 | Regions and the flyby situation in data and sim | Region of a vessel is readable; flyby event emitted once | save (read-only data) | |
| M3 | Experiments: data, running them, results on the vessel, payout, recovery, split, docking | One scripted mission per experiment pays as expected; no double pay | save | |
| M4 | Science list panel and HUD experiment list | Collected, remaining, worth readable | | |
| M5 | Science mode and the launchpad milestone gate | A Science-mode game reaches orbit with the scripted pilot | save | |
| M6 | Five instrument tech nodes, `scienceBudget.test.ts`, balance | Budget test passes; `progression` and `mission` unchanged | | **Before settling** |
| M7 | Hand checks, docs, advisor review | Handoff list from 49; milestone note ticked | | Before done |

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
6. **Hand check 8:** can you play a career by hand first? Recommended: yes, before M6 settles the balance.
