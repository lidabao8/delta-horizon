# Milestone 11: The inner system

> **APPROVED 2026-11-20 (the user: "Approve, build 11a", then "build 11b too after 11a, don't pause to wait for me"). 11a built; 11b next.** Original note: The user has already decided: **no Shards and no Hearth**, and **Milestone 9 (probes, power, comms) is not built first**, so **sunlight falling with distance is left out** of every body's hook (that also drops Rust's dust-storm solar penalty). Baseline checked before planning: `npm test` 1,188 tests in 124 files pass, `npm run build` passes.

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
1. **[BUILT] Goldens first.** Built: `goldenMission.test.ts` (pad to landing on Lumen, with the map's predicted patches) and `goldenReturn.test.ts` (the whole Lumen return, whole world incl. part temperatures), both recorded on the unchanged code and passing bit for bit after the root change; the seven older goldens untouched. List what the seven `golden*.test.ts` files and `mission.test.ts` already cover; if the whole scripted Cradle → Lumen → Cradle flight, its map prediction and a rails warp to Lumen are not all held bit-for-bit, add one such record before anything changes. *Done when* it passes on the untouched code. **Advisor.**
2. **[BUILT] Home is not root.** Built: `home: true` on a body in `data/bodies.json` (at most one, needs a launch site; none means the root), `BodySystem.homeId`, `Catalog.homeBodyId`; every `rootId` that meant home now says `homeId`. `Pilot.transferToLumen` measured Lumen's lead against Cradle's centre through the root frame: it now uses Lumen's parent-relative state (test support only, same flight).
2b. **Home is not root (original text).** Add `homeId` to the body system (from a `"home": true` flag in `data/bodies.json`, validated: exactly one) and replace the `rootId` uses that mean "home" (list above). *Done when* every test and golden passes with no value changed. Touches the coordinate system code lightly.
3. **[BUILT] Halcyon, and Cradle on an orbit around it.** Built: Halcyon (`star: true`, no landing: touching it destroys the vessel, cause `star`, message "fell into Halcyon and burned up"), Cradle orbiting it at 1.5e10 m, e 0.02, clockwise (in the direction of its own spin, like Lumen), Cradle SOI 93,000 km. The map shows the current body's family only (that body, its parent unless a star, its children) until the system map of 11c; the builder's body selector skips stars. No save-format change: tests load old saves and a vessel beyond 93,000 km (`farOutOldSave.test.ts`: outward goes to Halcyon, inward is carried on, in physics and on rails). New tests: `halcyonRoot.test.ts` (chain continuity Lumen to Cradle to Halcyon, physics exit, prediction equals rails, star burn-up). Updated tests that encoded "Cradle is the root": `bodies.test.ts`, `catalog.test.ts`, `soi.test.ts` (its frame is now Cradle-centred); no expected value in `mission.test.ts`, `progression.test.ts` or any golden changed. Halcyon has a science entry (multiplier 2) only because the loader requires one for every body; the advisor says to let the loader accept none and settle values in 11d.
3b. **Original text.** Add Halcyon (first in the list) and give Cradle its orbit. Halcyon surface contact destroys the vessel (a new `destroyed` cause, a message). The map shows the current body's frame (step 11c does the system view). *Done when* all goldens, `mission.test.ts` and `progression.test.ts` pass unchanged, plus new tests: a vessel at Cradle has the same state before and after; a Lumen → Cradle → Halcyon escape has continuous position and velocity at each SOI change; prediction equals rails warp across both. Touches the orbit code (SOI chain), the coordinate system. **Advisor before and after.** The save format is not expected to change here; if a field is needed it is the one bump of the milestone (save 15, with a migration and a save-14 fixture).

### 11b: The new bodies and elliptical orbits
1. **[BUILT] Data and schema.** Built: Ember, Vesper, Rust, Flint, Ash in `data/bodies.json` with the table's values (all planets clockwise; Ash counter-clockwise; Ember tidally locked; Vesper spinning slowly against its orbit), Pip in its own commit (every golden, `mission.test.ts` and `progression.test.ts` passed at once, unchanged). The schema now checks that each moon's sphere of influence is at least 1.5 times its radius and that its orbit plus sphere fit inside its parent's sphere. A body no longer needs a science entry (it pays nothing until 11d gives it values); Halcyon has none. `surfaceHeat` and `maxPressurePa` were NOT added (the advisor: nothing uses them until 11d). Tests: `innerSystem.test.ts`.
1b. **Original text.** Add Ember, Vesper, Pip, Rust, Flint and Ash to `data/bodies.json` (values above, once approved), widen the body schema for `surfaceHeat` and `maxPressurePa` (parts), validate that every SOI fits (radius < SOI, children inside parent's SOI, moons' orbits inside their SOI). Test: every body's period, SOI and the transfer times in the table come out as listed.
2. **[BUILT] Elliptical planet orbits** tested end to end: vis-viva and energy for e = 0.10 around Halcyon; the tidal-lock rotation of an eccentric orbit is defined (one mean turn per orbit; Ember's face drifts by up to 11° either way, which is accepted).
3. **[BUILT] Landing and surface flight on each new body** (scenarios `orbit-<body>` and `landed-<body>` for Ember, Vesper, Rust, Pip, Flint, Ash; `spawnLanded`; `otherWorlds.test.ts`: standing for 10 s, a ten-minute circular orbit, soft landings on the moons, a hard drop destroying the lander on Ember and Rust). Original text: through the existing code: ground contact, rotation, atmosphere, launch-site-free landing (no pad). Scenario entries in `scenarios.ts` for a landed vessel on each body and a low orbit at each.
4. **[BUILT, looked at in the browser: Vesper ground, Rust orbit and map with its moons, Pip ground; no console errors]** Rendering of the new bodies with the existing planet shading (sky colors, ground colors, atmosphere halo from the data).

### 11c: The system map, faster warp and the event finder across planets
1. **System scale on the map.** A zoom/scope control: Local (the current body's SOI, as today) and System (Halcyon at the center, planet orbits drawn as ellipses, the vessel's patch chain across SOIs). Frame subtraction in float64 before drawing. Test: rendered coordinates at Rust's distance stay small.
2. **Event finder at system scale.** SOI exit from Cradle, entry to Rust (and then Flint, Ash), closest approach to a body, atmosphere entry, surface impact; search horizon and step sized from the orbit periods (up to 217 days); a 5-patch chain. Test: a Cradle → Rust transfer predicted by `predictPatches` equals the same flight by rails warp to within the finder's tolerance. **Advisor before.**
3. **Rails warp to 1,000,000×**, "warp to" an encounter, stop before an SOI change, a node or an impact. The scripted `Pilot` flies a Cradle → Rust transfer and a capture, as a new test (`transfer.test.ts` style); `mission.test.ts` and `progression.test.ts` do not change.
4. **Warp HUD and map** show the new level and the date in days and years once it is long.

### 11d: Hooks, science, milestones, the engineer's panel
1. Ember surface heat and Vesper pressure rules (with warp catch-up stated), tests, and a heat/pressure line in the HUD where they apply.
2. Science situations and regions for each new body; the science tech nodes and reward values as for Lumen (Rust and Vesper worth more).
3. Career milestones for the new bodies and a new tech node set only if needed to reach Ember or Vesper (an extra tank or an engine is *not* assumed; first measure what the existing parts can do with the scripted pilot, then ask the user).
4. The engineer's panel body selector and Δv budget legs for the new bodies; a few hints (first transfer, first aerobrake at Vesper, first landing on Ember's night side).
5. **Balance by script only** (`progression.test.ts` style): a scripted Rust landing and a Vesper aerobrake exist, within the heat and pressure limits, with the parts a career can reach. **Advisor before settling the balance and before calling the milestone done.**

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
