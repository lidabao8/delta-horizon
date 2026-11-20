# Milestone 11: The inner system

> **APPROVED 2026-11-20 (the user: "Approve, build 11a", then "build 11b too after 11a, don't pause to wait for me"). ALL FOUR PARTS BUILT (11a to 11d, 2026-11-20).** Note: The user has already decided: **no Shards and no Hearth**, and **Milestone 9 (probes, power, comms) is not built first**, so **sunlight falling with distance is left out** of every body's hook (that also drops Rust's dust-storm solar penalty). Baseline checked before planning: `npm test` 1,188 tests in 124 files pass, `npm run build` passes.

**Goal:** somewhere to go beyond Lumen: Halcyon becomes the root of a system, Cradle orbits it, and the player can fly a transfer to Ember, Vesper and Rust (and their moons) and land there. **Cradle–Lumen must fly exactly as before.**

## What the code search found ("Cradle is the root")

The orbit code is already more general than the roadmap feared. Checked in `src/sim/bodies/system.ts`, `src/sim/world/soi.ts`, `src/sim/orbit/patches.ts`:

- **Already generic:** body orbits are state vectors around a parent (`bodyStateAt`), `bodyRootStateAt` sums up the chain, SOI changes go parent ↔ child, `tidallyLocked` and `direction: "cw"` (retrograde) work on any parent. Vessels are stored relative to their own body, so a vessel near Cradle keeps Cradle-relative coordinates by construction, and **saves do not need to be rewritten** (bodies themselves are not saved).
- **The real problem is one word meaning two things:** `sim.bodies.rootId` is used as "the home world" in about 17 places outside the sim's body code: `src/app/game.ts:128`, `flightScene.ts:113,134,769`, `builderScene.ts:146`, `flightLog.ts:221`, `src/sim/career/update.ts:60,142`, `experiments.ts:48`, `world/step.ts:77`, `world/fleet.ts:96`, `world/scenarios.ts` (5 uses), `testing/pairs.ts:22`, `testing/sim.ts:23`, `testing/flights.ts:190,246`, plus 10 test references. Once Halcyon is the root, every one of these must say **home body (Cradle)** instead. This is step 11a-2.
- **Not yet known (the steps find out):** the map draws "relative to the root body" (`mapView.ts`), so with a moving Cradle it must re-centre on the vessel's current body; whether `predictPatches` and the event finder behave with a 3-deep chain (Lumen → Cradle → Halcyon) and at distances of 10^10 m; what happens to a vessel that falls into Halcyon (no surface exists yet).
- **Floating point:** positions are float64; at Rust's distance (2.3 × 10^10 m) the spacing between numbers is about 4 micrometers, so physics is safe. Rendering is already floating-origin; the system map must subtract before converting. A unit test will assert this.

## Rules and starting values

### Scale (derived, not chosen)
The game scale is lengths ÷10 and gravitational parameters ÷100 (real surface gravity). Applying it to the Sun–Earth system: Halcyon μ = 1.327 × 10^18 m³/s², Cradle at 1.5 × 10^10 m. This gives Cradle a **116-day year**, a Hohmann transfer Cradle → Rust of **82 days** (the roadmap's "about 80"), Cradle → Vesper 46 days, Cradle → Ember 34 days. From the 100 km Cradle orbit the Rust departure burn is about **1.1 km/s** (Cradle's own orbit speed is 2.4 km/s there) and Cradle's SOI is **93,000 km** (Lumen's orbit, 11,500 km, is well inside).

### Bodies (all values are starting points, tuned by script, not by play; `data/bodies.json`)

| Body | Parent | Orbit a (m) | e | Radius | μ (m³/s²) | Surface g | Notes |
|---|---|---|---|---|---|---|---|
| Halcyon | none | none | | 70,000 km | 1.327e18 | (star) | Root. No landing: reaching its radius destroys the vessel ("burned up in Halcyon"). |
| Ember | Halcyon | 5.85e9 | 0.10 | 240 km | 2.1e11 | 3.6 | Airless, tidally locked, SOI 11,100 km. |
| Vesper | Halcyon | 1.08e10 | 0.01 | 600 km | 3.2e12 | 8.9 | Slow retrograde spin (23 days). Air: 26 kg/m³, 2.0 MPa, 400 K, scale height 12 km, top 140 km. SOI 61,000 km. |
| Cradle | Halcyon | 1.5e10 | 0.02 | unchanged | unchanged | | Phase at epoch 0; nothing near it changes. |
| Lumen | Cradle | unchanged | | unchanged | | | Unchanged. |
| Pip | Cradle | 2.5e7 | 0.02 | 8 km | 6.4e6 | 0.1 | Tidally locked. SOI 120 km. **Outside Lumen's orbit** so no scripted Lumen flight can cross it. |
| Rust | Halcyon | 2.28e10 | 0.09 | 340 km | 4.3e11 | 3.7 | Day 22,200 s. Air: 0.03 kg/m³, 1.1 kPa, 215 K, scale height 8 km, top 60 km (parachutes barely work). SOI 57,700 km. Epoch phase set so a Cradle → Rust window is open near game start (about 44° ahead; the planner is Milestone 12). |
| Flint | Rust | 1.2e6 | 0.01 | 14 km | 2.5e7 | 0.13 | Prograde. SOI 24 km. |
| Ash | Rust | 3.0e6 | 0.01 | 9 km | 1.0e7 | 0.12 | **Retrograde** (`DESIGN.md` §3). SOI 42 km. |

(Moon names Flint and Ash are placeholders for the user to change. Colors and sprites follow the existing `appearance` fields.)

### Hooks (only with systems that exist; sunlight left out)
- **Ember: thermal.** Needs one new small rule: a landed or very low vessel on the day side (longitude within 90° of the Halcyon direction; Ember is locked so this is fixed) takes surface heat, using the existing Milestone 10 part temperatures. A body field `surfaceHeat` (day-side surface temperature in K, none for Cradle) feeds the existing heat code. Sunlight falling with distance is *not* used. **Question 3.**
- **Vesper: pressure and thick air.** Aerobraking works by itself (density 26 kg/m³ is real air for the existing drag and heat code). "Landers get crushed" needs one new rule: a part's `maxPressurePa` (default high enough that nothing on Cradle changes, lower for capsules and tanks), checked against ambient pressure under the existing `pressureFailure` rule. **Question 3.**
- **Rust: thin air.** Comes from the numbers above, no new system. Dust storms are left out (they need sunlight).
- **Pip and the Rust moons:** tiny gravity, practice landing and docking with a body; science situations and regions for each new body (`src/sim/career`, `data/` science files, as Milestone 8 did for Lumen).
- **Career milestones:** "Land on Rust", "Land on Vesper", "Land on Ember", "Reach Pip", "Land on a Rust moon", "Orbit Halcyon" (data in `data/career.json`).
- **Engineer's panel:** the body selector lists all bodies with a surface; the Δv budget table gains legs for the new bodies.

### Time and warp
- `railsWarpLevels` gains **1,000,000** at the end (`[100, 1000, 10000, 100000, 1000000]`). The new level is appended so a saved warp index keeps its meaning. A Rust transfer is then about 7 s of real time at the top level, about 70 s at 100,000×.
- **Warp catch-up (required by CLAUDE.md):** the new bodies add no time-dependent system except Ember's surface heat. It applies only to landed or low vessels, so rails warp (no ground contact, above atmosphere) never integrates it, and a landed vessel under warp is already handled by the existing landed-heat catch-up from Milestone 10. State this explicitly in the code comment.
- Events: a step at 1,000,000× is about 4.6 hours; the event finder already refuses to step past an event, and the finder must still catch the smallest SOI (Flint's is only 24 km across its radius, so a fast flyby crosses it in seconds); this is tested in step 11c-2.

## Steps

Each step: code and tests, then `set -o pipefail; npm test 2>&1 | tail -6 && npm run build && git add -A && git commit -m "..."`, a look in the browser for anything visible, a "Built" note here, a dated line in `docs/decisions.md`. Commits are on `main`, never pushed.

### 11a: Halcyon becomes the root (Cradle and Lumen unchanged)
1. **[BUILT] Goldens first.** Built: `goldenMission.test.ts` (pad to landing on Lumen, with the map's predicted patches) and `goldenReturn.test.ts` (the whole Lumen return, whole world incl. part temperatures), both recorded on the unchanged code and passing bit for bit after the root change; the seven older goldens untouched.
2. **[BUILT] Home is not root.** Built: `home: true` on a body in `data/bodies.json` (at most one, needs a launch site; none means the root), `BodySystem.homeId`, `Catalog.homeBodyId`; every `rootId` that meant home now says `homeId`. `Pilot.transferToLumen` measured Lumen's lead against Cradle's centre through the root frame: it now uses Lumen's parent-relative state (test support only, same flight).
3. **[BUILT] Halcyon, and Cradle on an orbit around it.** Built: Halcyon (`star: true`, no landing: touching it destroys the vessel, cause `star`, message "fell into Halcyon and burned up"), Cradle orbiting it at 1.5e10 m, e 0.02, clockwise (in the direction of its own spin, like Lumen), Cradle SOI 93,000 km. The map shows the current body's family only (that body, its parent unless a star, its children) until the system map of 11c; the builder's body selector skips stars. No save-format change: tests load old saves and a vessel beyond 93,000 km (`farOutOldSave.test.ts`: outward goes to Halcyon, inward is carried on, in physics and on rails). New tests: `halcyonRoot.test.ts` (chain continuity Lumen to Cradle to Halcyon, physics exit, prediction equals rails, star burn-up). Updated tests that encoded "Cradle is the root": `bodies.test.ts`, `catalog.test.ts`, `soi.test.ts` (its frame is now Cradle-centred); no expected value in `mission.test.ts`, `progression.test.ts` or any golden changed. Halcyon has a science entry (multiplier 2) only because the loader requires one for every body; the advisor says to let the loader accept none and settle values in 11d.

### 11b: The new bodies and elliptical orbits
1. **[BUILT] Data and schema.** Built: Ember, Vesper, Rust, Flint, Ash in `data/bodies.json` with the table's values (all planets clockwise; Ash counter-clockwise; Ember tidally locked; Vesper spinning slowly against its orbit), Pip in its own commit (every golden, `mission.test.ts` and `progression.test.ts` passed at once, unchanged). The schema now checks that each moon's sphere of influence is at least 1.5 times its radius and that its orbit plus sphere fit inside its parent's sphere. A body no longer needs a science entry (it pays nothing until 11d gives it values); Halcyon has none. `surfaceHeat` and `maxPressurePa` were NOT added (the advisor: nothing uses them until 11d). Tests: `innerSystem.test.ts`.
2. **[BUILT] Elliptical planet orbits** tested end to end: vis-viva and energy for e = 0.10 around Halcyon; the tidal-lock rotation of an eccentric orbit is defined (one mean turn per orbit; on an eccentric orbit the face is aligned with the parent at the mean position, so Ember swings up to about 11.5° each way: tested).
3. **[BUILT] Landing and surface flight on each new body** (scenarios `orbit-<body>` and `landed-<body>` for Ember, Vesper, Rust, Pip, Flint, Ash; `spawnLanded`; `otherWorlds.test.ts`: standing for 10 s, a ten-minute circular orbit, soft landings on the moons, a hard drop destroying the lander on Ember and Rust).
4. **[BUILT, looked at in the browser: Vesper ground, Rust orbit and map with its moons, Pip ground; no console errors]** Rendering of the new bodies with the existing planet shading (sky colors, ground colors, atmosphere halo from the data).

### 11c: The system map, faster warp and the event finder across planets
1. **[BUILT] System scale on the map.** The N key (`toggleMapScope`) switches the map between the local view and the whole system (Halcyon in the middle, every planet's orbit, the vessel's patch chain with "Encounter" and "Closest to Rust" marks); the zoom now reaches 2e-9 px/m; orbits and rings many screens wide or centered far off screen are skipped, and so is anything drawn off screen, so the local view is exactly as before (no stray line for Cradle's own orbit). The stopgap family filter is gone. The map was looked at in the browser with a transfer to Rust. **Deviation:** the "rendered coordinates stay small" test was not written (the map is PixiJS); the sim side (adding a moon's state to its planet's at 2e10 m keeps millimeters) is tested in `innerSystem.test.ts`, and the map subtracts in float64 before drawing, as before.
2. **[BUILT] Event finder across planets.** The finder code did not need to change for transfers: `transferToPlanets.test.ts` shoots an impulsive prograde burn from a 100 km Cradle orbit (`src/sim/world/aimedTransfer.ts`, a shooting method on the real conics, also used by the dev scenario "On the way to Rust") at Rust (82 days), Vesper (46) and Ember (34): the predicted chain is Cradle, Halcyon, the planet; rails warp at the top level meets the same two sphere changes at the predicted times (to a hundredth of a second), arrives with the predicted state (a meter and a micrometer per second), and carries on safely. `smallSpheres.test.ts` checks Pip's, Ash's and Flint's tiny spheres. `maxPredictedPatches` is 5 (Cradle, Halcyon, Rust, Flint is four). **Deviation:** the scripted `Pilot` does not fly the transfer (aiming a mid-course correction to a 58,000 km target by script was out of proportion); the aimed burn stands in for what a player does with nodes. The advisor was not consulted before this step because the finder was not changed for the transfers; it was changed afterwards for Ember's heat zone (below) with the advisor's review.
3. **[BUILT] Rails warp to 1,000,000×**: appended to `railsWarpLevels`. A new tuning value `warpToFactor` (100,000) keeps "warp to" and the pilot at the old level, so every golden and balance check stands (the tests' "top level" is now `warpToIndex`). The new level is chosen by hand. A transfer to Rust is about 70 s at 100,000× and 7 s at 1,000,000×.
4. **[BUILT] Dates.** Durations past a thousand hours show game days ("328d 04:00:00"). **A game day is one turn of Cradle (6 hours), the same day the date shows ("Day 338"): a Cradle year is about 464 of them and a transfer to Rust about 328; elsewhere in this plan and the roadmap "days" are 24 hours (82 days).** `GAME_DAY_S` is checked against Cradle's data by a test.

### 11d: Hooks, science, milestones, the engineer's panel
1. **[BUILT] Ember's day-side heat and Vesper's crush** (the user chose both). *Ember:* a `surfaceHeat` field on a body (600 kW/m² at noon, falling with the cosine of the angle from the point facing Halcyon, to nothing on the night side and 20 km up) heats every part; temperatures use the existing heat system. With these numbers a bare capsule at noon takes about 55 minutes to reach its limit, a decoupler a minute, tanks and engines minutes; the night side is harmless, and a point 60° from noon is survivable for a capsule. *Warp catch-up (the rule in CLAUDE.md):* a standing vessel is caught up in closed form (`ambientCatchUp`), exact for one step or a whole rails tick; the warp stops 10 s before a part would reach its limit (reason `heat`); the 20 km hot zone ends the flown vessel's rails warp like an atmosphere does (the finder, `railsBlocker`), so a descent over noon ends the same way in physics and on rails (tested). A standing vessel whose part goes over its limit is destroyed (it cannot split); in flight the part is lost. The heat rule's slider at 0 switches it off. *Vesper:* each part has a `maxAmbientPressurePa` (default 1 MPa; tank 0.4 MPa, capsule, parachute, legs, strut, shield and solids 3 MPa) checked against ambient pressure under the structure rule: the part furthest over its limit is lost with what hangs beyond it (or the vessel is destroyed on the ground). Vesper's surface is 2 MPa: tanks go at about 19 km up. Cradle (101 kPa) and Rust (1 kPa) are untouched.
2. **[BUILT] Science, milestones, engineer's panel, hints.** Science values for the new worlds (multipliers Halcyon 2, Ember 3, Vesper 4, Rust 4.5, Pip 3, Flint 3, Ash 3.5; regions on Ember, Vesper, Rust). The science-budget guard now measures Cradle and Lumen as before, each other world on its own (under three quarters of the tree), and all worlds together (under three times the tree): the tree is 755 science and Lumen alone is worth 390, so with six more worlds the old guard could not hold; **the bound is to be set again when the tree is finished (Milestone 18), and once Lumen has paid for the tree the new worlds' science has little to buy.** Rust's multiplier was lowered from 5 to 4.5 so no single run exceeds two thirds of the dearest node. Six new career milestones (no save bump: the list of ids is wider, like `drogueAtS` before): Orbit Halcyon 40k funds and 40 science, Reach Pip 30k and 30, Land on Ember 100k and 80, Land on Vesper 100k and 80, Land on Rust 120k and 100, Land on a moon of Rust 150k and 120. The engineer's panel body selector lists every world with ground; the Δv budget gains Ember, Vesper and Rust legs (transfer from the 100 km orbit, capture, landing; Vesper's landing is 0 because the air does the braking): from the pad Rust is 6,190 m/s and Vesper 5,365 (the starter rocket has 6,834 and reaches both), Ember 8,613 (it does not). Hints: leaving Cradle, Ember's heat, Vesper's air, Rust's thin air.
3. **[BUILT] Scripted landings.** `scriptedLandings.test.ts`: the starter rocket in low orbit lands on Rust and Ember under engine power with propellant left; a capsule with a heat shield entering Vesper at 2,700 m/s comes down under its parachute (peak heat below 90% of the shield's limit); at 2,000 m/s no shield is needed.
   **Finding (not fixed): direct aerocapture at Vesper does not work.** The speed a Hohmann arrival reaches at the top of the air is about 3,050 m/s, near escape speed. A scan of entry angles shows no usable corridor: a pass that stays shallow skips out untouched, and 0.3 km lower the capsule burns up even with a shield (periapsis windows of about 500 m). Heating at that speed grows far faster than drag (the Milestone 10 speed power of 16). The hook "aerobraking is very effective" holds from a parking orbit (about 2 km/s: a deorbit burn of tens of m/s, no shield) but not as a direct capture from the transfer, which still costs a propulsive capture of about 940 m/s (in the budget). The user may want Vesper's air or the heat power looked at.
5. **[DONE] Balance by script only**; the advisor reviewed the work after 11c and 11d.

## Golden records
Taken first (11a-1) and **none may change** in 11a. 11b to 11d add records for the new flights only. If any existing record has to change, stop and ask first. `COMPARE_GOLDEN=1 npx vitest run` shows the largest difference.

## Touches the sensitive code (advisor is consulted at each)

| Step | Orbit code | Coordinate system | Save format | Advisor |
|---|---|---|---|---|
| 11a-1 goldens | no | no | no | after |
| 11a-2 home vs root | no | yes (naming of the frame) | no | before |
| 11a-3 Halcyon root | yes (SOI chain) | yes | maybe (one bump, with migration + fixture) | before and after |
| 11b | no (data) | no | no | at the end of 11b |
| 11c-1..3 | yes (event finder, patches, warp) | yes (map frame) | possible (warp index only appended: no bump) | before 11c-2, at the end |
| 11d | no | no | maybe (new science and milestone records: folded into the one bump) | before balance, before done |

## Hand checks (the user does these; numbered from 67; exact clicks and keys written into `docs/handoff.md` at the end)
- 67: fly a transfer to Rust by hand (set a node, warp, correct, capture).
- 68: the system map: scope buttons, planet orbits and the patch chain.
- 69: warp at the top level, and that it stops before an encounter.
- 70: a landing on each new body (Ember day side and night side, Vesper aerobrake and landing, Rust with a parachute that barely helps, Pip, a Rust moon).
- 71: Lumen and Cradle flights feel exactly as before.
- (Hand checks 8, 55 and 56 to 66 from earlier milestones were never done by the user.)

## Before calling it done
- Every golden for Cradle–Lumen unchanged; `mission.test.ts` and `progression.test.ts` unchanged.
- Transfer prediction agrees with rails warp (new test); float range test at Rust's distance.
- `npm test`, `npm run build` pass; a look in the browser at the system map and a landed vessel on each body.
- `docs/handoff.md` (Milestone 11 section, hand checks), `docs/design-status.md`, `CLAUDE.md` (current milestone, formats, test count) and `docs/next-session-prompt.md` updated; decisions logged.
- Advisor reviews logged (and a note in the handoff if it ran on Opus).

## Out of scope
The Shards and Hearth (user decision), Milestone 9 and sunlight, the transfer window planner and Era 4 propulsion (12), crew (13), contracts (14), reusability (15), sprites (S), the queued gimbal and RCS items.

## Questions for the user
1. **Sub-milestones.** Build 11a to 11d in order, pausing for your word after each? (Recommended: yes, 11a first, since it is the risky orbit change.)
2. **The body table.** Are the numbers above (scale ÷10 lengths, ÷100 μ; 116-day Cradle year; 82-day trip to Rust; Pip outside Lumen at 25,000 km; Rust's moons Flint and Ash with Ash retrograde) good to go into `data/bodies.json`, or do you want to change any, including the moon names?
3. **The two hook rules.** Ember: add a surface-heat rule for the day side (recommended, uses the Milestone 10 heat system). Vesper: add a per-part pressure limit so landers can be crushed (recommended; it needs one new number on parts, with a high default so Cradle is unaffected). Both, or only one, or neither (then Ember and Vesper are just airless and thick-air rocks)?
4. **Play-testing.** I assume you cannot play-test before the balance is settled (as in Milestone 10), so the scripted pilot sets it and hand checks 67 to 71 wait for you. Correct?
