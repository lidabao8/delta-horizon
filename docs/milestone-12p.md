# Milestone 12p: transfer planner (steps 1 to 4 built 2026-12-03)

The part of Milestone 12 that makes the planets reachable without guessing. Written 2026-12-03. Focus: science and sandbox games. The career's gating stays as it is (no career work for now).

## What exists

- `src/sim/orbit/transfer.ts`: `transferWindow()`, the Lumen helper. It handles only a moon of the body you orbit, from a near-circular orbit, and returns when to burn prograde and how much.
- `src/app/flightScene.ts` `lumenTransfer()` calls it with `'lumen'` hard-coded. `src/ui/transferPanel.ts` shows it on the map, and the map marks the burn point.
- Maneuver nodes chain (several per vessel), "warp to" a time exists, and the one event finder predicts encounters (`src/sim/orbit/events.ts`, `patches.ts`, `approach.ts`).

## What the player gets

On the map, pick any body as the target. The transfer panel shows:
- the next window, as a date and "in 41 d 3 h"
- the departure burn's Δv and the flight time
- an estimate of the capture burn at arrival

Two buttons: **Warp to window** and **Place node**. The node it places gives a real encounter in the predicted path (the closest approach is shown as now).

## Steps

| # | What | Who | Size |
|---|---|---|---|
| 1 | **Any moon, not only Lumen:** `transferWindow` gets its target from the map's target; the panel and marker name it. | Claude | small |
| 2 | **Planet to planet:** from a parking orbit around Cradle (or any planet), a window to another planet of the same star. A Hohmann transfer between the two planets' orbits around Halcyon, found against their real positions over time (orbits are elliptical, so the phase is searched, not taken from a formula). Then the hyperbolic excess speed, the departure burn from the parking orbit (`√(v∞² + 2μ/r) − v_circular`) and the point in the parking orbit where to burn, so the escape heads the right way. Pure functions in `src/sim/orbit/`, with tests. | Claude | medium |
| 3 | **Refine against the real prediction:** a small search on the node's time and Δv that minimizes the closest approach in the predicted patches (the same event finder rails warp uses), so "Place node" gives an encounter, not just a good guess. | Claude | medium |
| 4 | **The panel:** target, wait, date, Δv, flight time, capture estimate, the two buttons, refusals in plain words ("orbit Cradle first", "your orbit is too eccentric"). Built on the API from steps 1 to 3. | Claude | small |
| 5 | **Later, optional:** a porkchop plot (departure date against flight time, colored by Δv; click a cell to place the node), needing a Lambert solver. Only if steps 1 to 4 feel too limited. | Claude | large |

## Who does what: one switch

Steps 1 to 4 are all Claude, in one session: the panel is small and depends on the API from steps 1 to 3, so handing it to Gemini would add two switches for little saving. Then one block of Gemini work:

1. **Claude block:** steps 1 to 4, then a look in the browser. Commit.
2. **Gemini block** (`docs/gemini-gem.md`, job recipes), all in a row with no Claude in between: screenshot polish (recipe 6), which now includes the planner panel; then text, CSS, tooltips, tutorial and hints. Commit after each recipe.
3. Back to Claude only for what Gemini could not fix, collected into one list and brought in one session.

Step 5 (porkchop) is a later Claude block, if wanted.

## Flight impact

**None expected.** The planner only reads orbits and places a node through the existing node command; nothing about how rockets fly changes. Steps 1 to 3 touch `src/sim/orbit/`, which counts as flight-sensitive, so each ends with `npm run flight-check` and a Flight impact line. The tuning value `transferHelperMaxEccentricity` stays as it is.

## How to check it (hand checks)

1. A sandbox game: put a rocket in low Cradle orbit, target Lumen, Place node, burn: an encounter appears.
2. Same with Ember (inward) and Rust (outward): Warp to window, Place node, burn; the map shows an encounter with Ember or Rust.
3. The capture estimate against what the capture burn actually took.
4. The panel's wording when no window can be offered.

## Status

- [x] 1 Any moon
- [x] 2 Planet to planet
- [x] 3 Refine against prediction
- [x] 4 Panel
- [ ] 5 Porkchop (optional, later)

## What was built and what differs

- Code: `src/sim/orbit/transferPlan.ts` (routes, capture estimate), `interplanetary.ts` (planet windows), `refine.ts` (aiming), `src/ui/transferPanel.ts`, wiring in `src/app/flightScene.ts` (`plannerTargetId`, `transferPlan`, `aimTransfer`) and `src/app/game.ts`. Tests: `transferPlan.test.ts`, `refine.test.ts`, `transferPanel.test.ts`.
- Advisor review before step 2: planets go clockwise, so every direction comes from each orbit's own sense; the refinement scores with `closestApproach` to the target, not the patch's `closest` (which names the planet just left); the burn is timed so the vessel leaves the sphere near the departure.
- From low Cradle orbit the aimed node gives an encounter with Lumen, Pip, Ember, Vesper and Rust (closest pass 1 to 207 km up), in under 0.1 s each. Pip's unaimed guess meets Lumen first; aiming moves it past.
- With no target, the planner aims at Lumen while orbiting Cradle (the old helper's behavior); with a vessel targeted it hides; otherwise it asks for a target.
- The panel's capture figure is a Hohmann estimate (Ember: about 2.8 km/s); the message after "Place node" gives the figure from the aimed path (Ember: about 3.6 km/s). Not unified.
- Not built: departures from a moon's orbit, or from around a moon to a planet ("unsupported"); a burn's finite length is not allowed for (long low-thrust burns will miss more).
- Looked at in the browser: the panel for Lumen and Ember, Place node (Ember encounter, 24.6 km), Warp to window (stops 54 s before). Not looked at: flying the burn to Ember by hand, the planner in a narrow window.
