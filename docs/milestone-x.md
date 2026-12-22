# Milestone X: The bigger tech tree

> **Built, and merged into `main` by 2026-12-16.** The status, branch and test figures below are from when it was written.

**Status:** plan, written 2026-12-15 from `docs/archive/milestone-x-prompt.md` and `docs/plan-interstellar.md` (milestone X). **Approved 2026-12-15: the user chose all 9 suggested answers (section 9), Stellar cartography kept.** Branch `claude/milestone-x`, **based on `claude/milestone-t` at 705fee5** (T is not merged into `main`: `docs/milestone-t.md` is absent from `main`).

**What it adds:**
- the **Fusion era** branch: today's single Fusion node split into four (Fusion drives, Fusion reactors, Droplet radiators, Zero boil-off cryo)
- the **Deep space** branch: Deep space network and Stellar cartography (new), with I's Magnetic sails and Interstellar probes moved into it
- two new parts: the **Droplet Radiator** and the **Deep Space Dish** (questions 4 and 5)
- a branch label on every interstellar-era node, drawn on the tech tree screen
- save format 32 (an old save that researched Fusion keeps every part it had)

**What it does not add:** no change to any existing part, body or science multiplier; A's and I's node prices stay (question 2); Career's economy is not touched.

## 1. The tree

### 1.1 As it is (claude/milestone-t, `npm run science-table`)

55 nodes, 60,043 science. Before A: 35 nodes, 7,343 (Fusion 1,200 the top). A: 11 nodes, 20,000. I: 9 nodes, 32,700. Science on offer (every subject's cap): 370,047.

### 1.2 Fusion era (splits today's `fusion` node)

| Node (id) | Cost | Needs | Unlocks |
|---|---:|---|---|
| Fusion drives (`fusion`, renamed, id kept) | 1,200 | Nuclear propulsion, Fission power (as today) | Fusion Drive, Fusion Torch, Cryo Tank, Sphere Tank, Inflatable Sphere, Atmospheric Scoop, Magnetic Scoop |
| Fusion reactors (`fusion-reactors`) | 1,800 | Fusion drives | Fusion Power Plant (moved from Antimatter physics) |
| Droplet radiators (`droplet-radiators`) | 1,500 | Fusion drives | Droplet Radiator (new part) |
| Zero boil-off cryo (`zero-boiloff-cryo`) | 1,200 | Fusion drives | Cryo-Cooler (moved from Fusion) |

Era total 5,700. The first fusion ship costs what it costs today (1,200); boil-off waits for the cryo node. The `fusion` id stays, so A's tree and old saves still find it.

### 1.3 Deep space

| Node (id) | Cost | Needs | Unlocks |
|---|---:|---|---|
| Deep space network (`deep-space-network`) | 2,500 | Relays and fuel cells, Fusion drives | Deep Space Dish (new part) |
| Stellar cartography (`stellar-cartography`) | 1,500 | Deep space network | choosing another star as the map target (question 6) |
| Magnetic sails (moved, I) | 3,200 | Relativistic navigation **and Deep space network** | Magnetic Sail Coil (as today) |
| Interstellar probes (moved, I) | 3,600 | Light sails **and Deep space network** | Light Sail L (as today) |

Only the drawing branch and one added requirement change for the two moved nodes; their costs and parts stay.

### 1.4 Antimatter and Interstellar

Unchanged (A: 11 nodes, 20,000; I: 9 nodes, 32,700), except Antimatter physics now needs **Fusion reactors** (its rings run on the plant's power) and no longer unlocks the Fusion Power Plant.

### 1.5 Branch labels

A new optional `branch` field on tech nodes: `fusion-era`, `deep-space`, `antimatter`, `interstellar`. The tree screen colors those nodes by branch and puts the branch name above its first node. Nodes without it are drawn as today.

### 1.6 The new tree

60 nodes, **68,543 science** (+8,500).

## 2. The new parts (flight-sensitive, additive)

| Part | Node | Size | Mass | What it does |
|---|---|---|---|---|
| **Droplet Radiator** | Droplet radiators | side-mount, deploys like the panel | 200 kg | rejects 30 MW (the panel Radiator: 3 MW for 60 kg, so 3× better per kg). Suits the Fusion Torch (30 MW) and the Power Plant (25 MW) |
| **Deep Space Dish** | Deep space network | side-mount, deploys | 250 kg | radio range 3×10¹⁶ m (about 3 ly): Cinder, the Twins and Lantern can send science home; the Maw (106 ly) stays out of reach |

For the dish to link, the home station's range (`tuning.power.stationRangeM`, 10¹² m) goes up to 3×10¹⁶ m. Every existing antenna reaches less than 10¹² m and a link uses the shorter of two ranges, so no existing link changes. This is the one existing constant X changes, so it is in question 5.

## 3. Pacing (caps of every subject; real play collects less)

| Stage | Science on offer by then | Tree due by then | Share |
|---|---:|---:|---:|
| First fusion ship (inner system: planets, Lumen, Pip, Flint, Ash, Halcyon) | 14,265 | 7,343 (pre-fusion + Fusion drives) | 51% |
| Fusion era done (+ gas giant moons) | 29,429 | 11,843 | 40% |
| First star trip (+ the Neighborhood within 0.2 ly of Halcyon, reachable by a fusion ship) | 47,429 | 35,843 (+ Deep space 4,000 + A 20,000) | 76% |
| Before Lantern and the Maw (+ the far Neighborhood, Cinder and Gloam, the Twins) | 90,847 | 68,543 (whole tree, I included) | 75% |
| Whole game (+ Lantern, the Maw) | 370,047 | 68,543 | 19% |

Checks (as tests): each era's tree fits under its row; the whole game holds more than 1.25 × the tree (85,679); `treePacing`'s "capsule science in the whole game (88,020) beats the tree" keeps passing (68,543).

## 4. Career

The new nodes show in Career at the same costs (as A and I did); the new parts get `costFunds` placeholders; `data/career.json` is not touched (umbrella question 9).

## 5. Saves

- **Format 32.** Migration from 31: a save that researched `fusion` also gets `fusion-reactors`, `droplet-radiators`, `zero-boiloff-cryo` and `stellar-cartography`, so it keeps every part it had and its star targets. Nothing else changes. Fixture `save-v31-*.json` (a Science-mode save that researched Fusion and Antimatter physics).
- A save that did not research Fusion gets nothing (it could not reach the stars yet).

## 6. Flight and balance impact (expected)

- **Balance-sensitive:** `data/tech.json`, `src/sim/career/`. The balance table and the audit's tree numbers regenerate.
- **Flight-sensitive (additive):** `data/parts.json` (two new parts), `data/tuning.json` (station range, question 5), `src/sim/save/` (format 32), `src/sim/world/commands.ts` (the star-target lock, Science and Career only).
- **Expected flight-check:** no change from T's 74 failing of 107 (no existing part, flight or golden record changes). The balance table will show the new nodes and parts.

## 7. Steps

- **X0** baselines: `npm run flight-check`, `npm run bench:fingerprint`, full `npm test` saved as `docs/archive/milestone-x-test-failures.txt`.
- **X1** tech data: schema `branch` field; split Fusion; Deep space nodes; moved requirements. Tests: every part unlocked by exactly one node (known exceptions: Radiator in two, four parts in none), every node reachable from the start, the pacing table of section 3. Run flight-check and science-table.
- **X2** saves: format 32, migration, fixture, round-trip tests.
- **X3** Droplet Radiator: part data, drawing, tests (heat rejected, deploy).
- **X4** Deep Space Dish and station range: part data, drawing, comms tests (a dish at Lantern links; at the Maw it does not; existing links unchanged).
- **X5** Stellar cartography lock: `setTarget` on another star refused in Science and Career without the node (a message says why); Sandbox unchanged. Tests.
- **X6** tree screen: branch colors and labels; test that every branch lays out without overlap. Not browser-checked if no browser pane.
- **X7** balance table regenerated, `npm run science-table`, full tests, build, docs, next prompt or end of the plan.

## 8. Risks

- Old saves that researched Fusion: covered by the migration and fixture.
- A Science-mode save mid-trip to a star without Fusion researched cannot exist (no ship gets there), so the target lock takes nothing away.
- The tree screen gets 5 more nodes in a long chain; it may need wider scrolling (checked by the layout test, not by eye).

## 9. Open questions (recommended answer in each)

1. Career: the new nodes show in Career at the same costs, Career's economy untouched. **Yes.**
2. A's 11 nodes keep 20,000 and I's 9 nodes keep 32,700. **Yes.**
3. Fusion era: four nodes as in 1.2 (1,200 / 1,800 / 1,500 / 1,200), the Power Plant moves to Fusion reactors. **Yes.**
4. Droplet Radiator: a new part, 30 MW for 200 kg. **Yes.**
5. Deep Space Dish: a new part reaching about 3 ly (not the Maw), with the station's range raised to match. **Yes.**
6. Stellar cartography: in Science and Career, targeting another star waits for this node; old saves with Fusion get it free. **Yes** (the other choice: leave the node out).
7. Magnetic sails and Interstellar probes move into Deep space (they gain Deep space network as a requirement). **Yes.**
8. Lantern's and the Maw's science stay as large as they are (no multiplier changes). **Yes.**
9. Tree screen: color and label the four new-era branches. **Yes.**

## 10. As built (2026-12-15)

Built on `claude/milestone-x` as planned, with the user's nine answers. Commits X1 to X7.

**What it holds:** 60 tech nodes and 68,543 science; the Fusion era split (Fusion drives keeps the id `fusion`); the Deep space branch with Deep space network and Stellar cartography; the Droplet Radiator (30 MW, 200 kg) and the Deep Space Dish (3×10¹⁶ m, folds); the station's reach 3×10¹⁶ m; the `starTargets` unlock and the `targetRefused` event; era colors and labels on the research screen (`ERA_BRANCHES`, `eraLabels` in `src/ui/techTree.ts`); save format 32.

**Pacing (caps of every subject, `treeX.test.ts`):**

| Stage | Science on offer | Tree due | Share |
|---|---:|---:|---:|
| First fusion ship (inner system) | 14,265 | 7,343 | 51% |
| Fusion era done | 29,429 | 11,843 | 40% |
| First star trip | 47,429 | 35,843 | 76% |
| Before Lantern and the Maw | 90,847 | 68,543 | 75% |
| Whole game | 370,047 | 68,543 | 19% |

**Changes from the plan:**
- Stellar cartography covers another star **and every body of its system** (a planet of Cinder or the Twins too); the space between the stars is not counted. The plan said "another star".
- The two parts' data and the station's reach came in X1 with the tech data; X3 and X4 are one commit of tests. Both parts draw and fold with the existing radiator and dish code; no drawing code was added.
- The balance table was regenerated in X1, not X7, so every later flight-check had no stale table.
- `bench:fingerprint`: only the 15 `career-late` runs changed, because that scenario researches every node outside the antimatter branch and so now holds the five new nodes in `career.researched`. With `researched` left out of the hash, all 15 match `claude/milestone-t` exactly: no flight changed.

**Checks:** `npm test` 85 failing (the same 85 as the baseline in `docs/archive/milestone-x-test-failures.txt`), 2,113 passing; `npm run build` passes; `npm run flight-check` 107 run, 74 failing, no change (tree pacing passes since T). **Not seen in a browser** (no browser in this session that can open the local server).
