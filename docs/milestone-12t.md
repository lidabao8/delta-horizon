# Milestone 12t: new tech (ion, nuclear, power, heavy lift) and the tree merges

> **APPROVED 2026-11-24 (the user: "add everything you just said").** The list came from this session's proposal: every part in its tables (core and extras), the eight nodes, and the three merges (Drogue chutes into Heat shields, Struts and fairings into Side boosters, Thrust vectoring retired with the Gimbal Engine). Waste heat is kept minimal so the reactor and radiators mean something; the transfer planner and the rest of Milestone 12 are **not** part of this (they were only a question). The user cannot play-test: balance by script; every value is a starting value.

**Goal:** the tech of Era 4 that fits the game's rules (one generic propellant; engines differ by Isp and thrust; no wings, jets, monopropellant or boil-off), a reaction wheel, heavy lift for the 100 t pad, and a tree of 29 nodes whose late nodes give the inner system's science something to buy (audit finding F1).

## Rules and starting values

**Parts** (all new; none is used by any existing design, golden or scripted flight):

| Part | Values | New rule it needs |
|---|---|---|
| Nuclear Engine (`engine-n`) | 60 kN, Isp 800/185 s, 2,500 kg, ₣12,000, 1.25 × 2.6 m | `engine.heatFraction` 0.03 (its own share of jet power heating its part, instead of `tuning.heat.engineHeatFraction` 0.0005): a long burn overheats it without radiators |
| Ion Engine (`engine-ion`) | 1.5 kN, Isp 4,000/100 s, 250 kg, ₣9,000, 0.8 × 0.8 m | `engine.drawW` 1,000: draws charge in proportion to its output while it burns; it does not burn with no charge |
| Resistojet (`engine-rj`) | 400 N, Isp 600/150 s, 40 kg, ₣1,500, 0.5 × 0.4 m | `engine.drawW` 300 |
| Heavy Engine (`engine-h`) | 1,500 kN, Isp 300/285 s, 2,400 kg, ₣9,000, 2.5 × 2.2 m | none |
| RTG (`rtg`) | 100 W always, 80 kg, ₣8,000, side part 0.5 × 0.6 m | `generator.watts`: constant output, no sun needed |
| Large Solar Array (`solar-array-large`) | 1,200 W at Cradle, deploys in vacuum, 150 kg, ₣6,000, side part 0.2 × 3 m | none (`solar`) |
| Fission Reactor (`reactor`) | 3,000 W, 900 kg, ₣20,000, 1.25 × 1.2 m | `reactor.watts`, `reactor.wasteW` 1,000,000: its output is scaled by min(1, radiator capacity / waste) |
| Radiator (`radiator`) | rejects 1.5 MW, 60 kg, ₣3,000, side part 0.2 × 2 m | `radiator.rejectW`: sets the reactor's output, and is taken off a nuclear engine's heat input |
| Reaction Wheel (`reaction-wheel`) | 3,000 N·m, 20 W while steering, 100 kg, ₣1,500, 1.25 × 0.4 m | `reactionWheel.torqueNm`, `.drawW` (added to the turning torque, and to the draw while SAS or steering is on) |
| Inflatable Heat Shield (`inflatable-shield`) | 4 m across when inflated, 1.25 × 0.3 m stowed, 150 kg, ₣4,000, ablator 50% at 80 MJ/kg | `heatShield.inflatedDiameterM`: the stage key inflates it (it is stageable, staged with the parachutes by default); stored as the blueprint part's `params.inflated` (a widening of blueprint format 4, like `overlay` was) |
| Adapter (`adapter`) | 2.5 m below, 1.25 m above, 1 m tall, 120 kg, ₣400, resizable like the nose cone | `shape: "taper"` with `topFraction` 0.5 (drawing only; drag by its Cd as any part) |
| 5 m tanks | tank `maxDiameterM` 2.5 → 5 | none |

**Waste heat (minimal):** only the nuclear engine and the reactor make it. The nuclear engine heats its own part like any engine (engine heat is a rule that can be switched off), at its own `heatFraction`, minus the vessel's radiators' `rejectW` (never below zero). The reactor makes no part heat; it gives power only in the share its radiators can reject. No new vessel state, nothing on rails (engines never burn on rails; the reactor's output is a constant of the design).

**Electric engines:** an engine with `drawW` burns only while the vessel has charge (`chargeJ` > 0); while it burns it draws `drawW × output`. Charge is brought forward as now (the draw is part of the step's draw). Engines never burn on rails, so warp catch-up is unchanged.

**Tech** (29 nodes):

| Node | Science | Needs | Gate | Unlocks |
|---|---:|---|---|---|
| Attitude control (`attitude`) | 40 | Stability system | reachSpace | Reaction Wheel |
| Heavy lifters (`heavyLift`) | 150 | Heavy tanks | returnFromLumen | Heavy Engine, Adapter, tanks up to 5 m |
| Electric propulsion (`electric`) | 160 | Relays and fuel cells | halcyonOrbit | Ion Engine, Resistojet |
| Advanced solar (`advancedSolar`) | 120 | Solar power | halcyonOrbit | Large Solar Array |
| Radioisotope power (`rtgPower`) | 180 | Advanced solar | emberLanding, vesperLanding or rustLanding (any one) | RTG |
| Nuclear propulsion (`nuclear`) | 250 | Vacuum engine, Heavy lifters | halcyonOrbit | Nuclear Engine, Radiator |
| Fission power (`fission`) | 220 | Radioisotope power | rustLanding | Fission Reactor, Radiator |
| Aerobraking (`aerobraking`) | 140 | Heat shields | halcyonOrbit | Inflatable Heat Shield |

"Any one" of several milestones needs a new optional `requiresAnyMilestone` list on a node.

**Merges:** Drogue chutes into Heat shields (renamed "Re-entry"); Struts and fairings into Side boosters; Thrust vectoring removed. A career that researched a removed node keeps what it unlocked: `data/tech.json` gets a `retired` list (node id and its unlocks), counted by `allowed()` but never offered. The Gimbal Engine is marked `retired: true` in `parts.json`: hidden from the builder's parts list, unlocked by no node, but old designs and saves still load and fly it (no save migration).

## Golden and test impact

- No golden or scripted value should move: every new rule is zero or absent for every existing part. The goldens and balance checks are run after each step.
- Expected test changes (consequences of the merges and the bigger tree, reported): `progression.test.ts` asserts Side boosters unlocks exactly the radial decoupler and nose cone (it will also unlock the strut and fairing); the Milestone 18 audit tests pin the old tree (tree 925, the Lumen-landing share); `scienceBudget.test.ts` bounds are relative to the tree (looser); the balance table regenerates; catalog tests that list parts or nodes.
- Save format stays 15; blueprint and design format stays 4 (`params.inflated` widens it).

## Steps

1. **Data and schema:** the parts, the nodes, the merges, `retired`, `requiresAnyMilestone`, tank 5 m; palette groups and hover text for the new parts; the Gimbal Engine hidden. *Done when* the catalog loads, the builder lists the parts, nothing existing changes.
2. **Power:** RTG and reactor output (with radiators) in the power summary, charge and the Power panel; electric engines' draw and their "no charge, no thrust"; the reaction wheel's torque and draw. *Done when* tests show an ion burn draining a battery and stopping at zero, an RTG keeping a probe alive in shadow, a reactor's output following its radiators, and the goldens unchanged.
3. **Heat:** the nuclear engine's own heat fraction, less the radiators. *Done when* a long nuclear burn overheats without radiators and not with two.
4. **Inflatable shield and adapter:** staging inflates the shield (drag and heat use the wide face); the adapter is drawn as a taper. *Done when* an inflated shield brakes harder in a scripted fall, and the builder draws the adapter.
5. **Balance by script:** an ion probe burn's length at 4× warp, a nuclear transfer stage against the Vacuum Engine (the engine table), the tree's pace with the new nodes, the science budget. Look in the browser.
6. **Docs:** handoff, decisions, design-status, CLAUDE.md, balance table; advisor review; commit.

## Hand checks (from 101)

101. Build an ion probe with a Large Solar Array and a battery pack: does a burn feel long but bearable at 4× warp, and does it stop when the battery runs out? 102. A nuclear transfer stage: does it overheat in a long burn without radiators? 103. The inflatable shield on a Vesper or Rust entry. 104. The Research screen with 29 nodes: readable?

## Status

- [ ] 1. Data and schema
- [ ] 2. Power
- [ ] 3. Heat
- [ ] 4. Inflatable shield and adapter
- [ ] 5. Balance by script
- [ ] 6. Docs
