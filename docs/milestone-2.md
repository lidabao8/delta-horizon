# Milestone 2: Career and tech tree

**Goal:** a Career mode in which the trip to Lumen is earned: early hops pay for and unlock what orbit needs, and orbit unlocks what Lumen needs. Sandbox stays as it is.

Started 2026-11-13 at the user's request ("do career and tech tree, make sure the values and mechanics are balanced"). Milestone 1 step 18 still waits for the user's hand-flown check.

## Status

- [x] 1. Plan and data: `data/career.json`, `data/tech.json`, part costs, two new engines
- [x] 2. Career state in the sim, save format version 4
- [x] 3. Science: situations, recording, transmission and return
- [x] 4. Funds: launch cost, launchpad limit, recovery refund, sponsorship, the funds floor
- [x] 5. Milestones: world firsts that pay funds and science
- [x] 6. Tech tree: research (with milestone gates), locked parts, tank diameters, throttling, SAS modes and maneuver nodes
- [x] 7. UI: new game mode, space centre totals, Research, Mission control, builder costs and locks, flight messages (looked at in the browser; not yet played by a person)
- [x] 8. Balance: `src/sim/career/progression.test.ts` plays a career from the first hop to landing on Lumen (scripted; not yet played by hand)

## Scope

In: two game modes (Sandbox, Career); Funds and Science; part costs; launch cost, launchpad mass limit and upgrades; recovery refunds; science from situations; milestones; a tech tree of about ten nodes; two new engines.

Out (later): Reputation, repeatable or generated contracts, crew, facilities other than the launchpad, a Science-only mode, Hardcore, science parts and experiments, biomes, deadlines.

## Rules

### Modes

- A new game asks for a mode. **Sandbox:** everything unlocked, no money, as in Milestone 1. **Career:** funds, science and the tech tree.
- The mode is part of the world (`world.career`, null in Sandbox), so it is saved with the game.

### Funds

- Every part has `costFunds`. A tank's cost is its dry structure (a cost per m³ of volume) plus its propellant (a cost per kg). Values live in `data/parts.json` and `data/career.json`.
- **Launching** deducts the design's full cost. A launch the player cannot afford is refused, with the reason.
- **Launchpad:** the launch mass is limited by the launchpad level, and this is the main gate on progress (2.7 t, 4.5 t, 9 t, 30 t, 100 t). Upgrades cost funds. Research limits tank diameter, not length: stacking tanks would get round a length limit anyway.
- **Recovery** of a vessel landed on Cradle refunds a fraction of its parts' cost and of the propellant still in it, plus a **sponsorship** by the best place the capsule reached. Sponsorship is the one income paid again and again.
- **Funds floor:** a launch is topped up to a floor that rises with milestones (₣9,000, then ₣12,000 after space, ₣30,000 after orbit, ₣45,000 after a Lumen flyby). It never lifts funds above the floor and does not pay for upgrades; recovery refunds only the share of a launch the career paid itself (`fundedShare`), so it cannot be farmed by launching and recovering, and a career can never be stuck with nothing to fly. After the first orbit it is the Lumen programme's budget: it covers a Lumen rocket.

### Science

- A **situation** is a body plus a band: `landed`, `lowAir`, `highAir`, `lowSpace`, `highSpace`. Bands come from altitude: air bands only for bodies with an atmosphere, split at `lowAirBelowM`; space split at `lowSpaceBelowM`. Landed on the home body does not count.
- A vessel with a capsule **records** each situation the first time it is in it. It is worth `base value × body multiplier`.
- On recording, a fraction (`transmitFraction`) is credited at once (transmitted). The rest is credited when a vessel carrying that record is **recovered** on Cradle. Each situation pays its transmitted part once and its returned part once, over the whole game.
- Records travel with the capsule: when stages separate, they stay with the half that has the capsule.
- **Warp catch-up:** situations are sampled at the end of every loop tick. During rails warp a vessel can pass through a band between ticks without recording it; entering a sphere of influence always samples the new body. This is accepted: the player slows down near the places worth recording.

### Milestones

World firsts, each paid once (funds and science): reach 10 km, reach space, reach orbit, return from space, Lumen flyby (enter its sphere of influence), Lumen orbit, land on Lumen, return from Lumen (a recovered capsule that has landed on Lumen). Conditions are code; rewards are data.

### Tech tree

- Nodes cost science, require earlier nodes and may require milestones (navigation, deep throttling and heavy tanks need a first orbit; the vacuum engine needs space; the lander engine needs a Lumen flyby). Unlocks are data: parts, tank diameter, the lowest thrust limit, SAS modes and the maneuver node.
- The parachute still turns SAS to retrograde when it opens, even before that mode is researched: it is the parachute's doing, not the player's.
- Locked parts cannot be added in the builder and a design using them cannot be launched. Locked SAS modes are skipped by the SAS key. Maneuver nodes cannot be placed until researched.
- The sim enforces the unlocks (commands are refused), so the readouts and the rules agree.

## Balance as played by `progression.test.ts`

| Flight | Result | After it |
|---|---|---|
| 1. Sounder (2.7 t) | peak 37 km; Reach 10 km | ₣30.1k, 20 science |
| 2. Space hopper (4.5 t) | peak 344 km; Reach space, Return from space | ₣45.5k, 70 |
| 3. Orbiter (9 t, two stages) | 75 × 229 km orbit, then home; First orbit | ₣47.6k, 55 |
| 4. Lumen flyby (30 t) | 29 km over Lumen; Lumen flyby | ₣30.1k, 102 |
| 5. Lumen lander (30 t) | lands with 626 kg to spare; Orbit Lumen, Land on Lumen | ₣100k, 182 |

Between flights it researches staging; stability and wider tanks; navigation; deep throttling; and buys three launchpad upgrades. Six flights is the efficient path; a new player with failures and detours should take about ten to twelve.

## Balance targets

- The first career launch is affordable and reaches 10 km with the starting parts.
- Two or three early flights pay for staging and longer tanks; orbit is reachable within about six flights.
- Lumen needs the maneuver node and deep throttling (or the lander engine), and enough funds for a launchpad upgrade.
- A player who recovers vessels rarely runs out of money; one who never recovers can still progress, more slowly.
- `src/sim/career/career.test.ts` (or a scripted test like `mission.test.ts`) plays a career from the first hop to landing on Lumen with the real data, and checks the funds never go negative and each step is affordable.
