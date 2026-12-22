# Milestone N: the Neighborhood (space between the stars)

> **Built, and merged into `main` by 2026-12-14.** The status, branch and test figures below are from when it was written.

**Status:** detailed plan, written 2026-12-13 from the umbrella plan `docs/plan-interstellar.md` (milestone N). **Approved (user, 2026-12-13).** Not built. The build prompt is `docs/archive/milestone-n-prompt.md`.

**What it adds:**
- space outside Halcyon's system, where there is no gravity and ships move in straight lines
- a second star system to arrive at: the red dwarf **Cinder** and its tidally locked planet **Gloam**
- the stellar map: a neighborhood scale and a galactic-disk scale
- deep warp levels, offered only between the stars
- light and boil-off that come from whichever star a ship is near

**What it does not add:** relativity, antimatter, new engines, the other targets (Twins, Lantern, the Maw), or new tech nodes. Those are milestones R, A, I, T and X. With today's engines nobody can actually make the trip in reasonable time (a fusion ship at 300 km/s needs ~420 game years), so in this milestone the new space is reached through **dev scenarios** and Sandbox. That is expected; Milestone R makes the trip playable.

**Decided (user, 2026-12-13; logged in `docs/decisions.md`):**
- the "Eras 0–4, inner system" scope rule is lifted for this work
- distances are 1/10 of real: Cinder is 4×10¹⁵ m (0.42 ly) from Halcyon
- the speed of light stays real (used here only for readouts: "fraction of c", light-years)
- the names Cinder and Gloam
- Cinder and Gloam earn science at about double Rust's multipliers (section 1.6); no existing value changes
- the work is done on a new branch, `claude/milestone-n`, made from `claude/combined-round4-test`

**Hard rule:** every flight that exists today stays **bit-for-bit the same**. The new paths (a parent with no mass, fixed star positions, deep warp) run only when a vessel is outside Halcyon's sphere or in Cinder's system. Steps that touch flight code end with `npm run flight-check`.

---

## 1. How it works

### 1.1 The frame
- **A new root body, `neighborhood`** ("the Neighborhood" in text): no mass, no radius, no surface, no rotation. It is the first entry in `data/bodies.json`. It is a "space" body (`space: true`), not a star or a world.
- **Halcyon becomes its child at a fixed position (0, 0)** with no velocity. Every Halcyon-relative number stays the same. Root-relative positions add Halcyon's zero offset, which is exact in floating point.
- **Stars sit at fixed positions.** A star whose parent is the Neighborhood has `position: { xM, yM }` instead of `orbit`. It never moves. `bodyStateAt` returns `{ r: position, v: 0 }` for it.
- **A star's sphere of influence is set in data** (`soiRadiusM`), because the usual formula needs a parent with mass.
  - Halcyon: **2×10¹² m**, about ten times Aster's orbit.
  - Cinder: **5×10¹¹ m**.
  - The schema's existing check (every child's orbit and sphere fit inside the parent's) now also applies to Halcyon.
- **Still patched conics:** one parent at a time. Halcyon's pull beyond 2×10¹² m (under 3.3×10⁻⁷ m/s²) is dropped at the boundary.

### 1.2 Moving with no gravity
- `propagateKepler(state, 0, dt)` returns the straight line `r + v·dt`, `v`. This is a new first branch in `orbit/kepler.ts`; every existing caller passes μ > 0 and is untouched.
- **Physics mode** needs no change for gravity (μ/r² with μ = 0 is zero). It is checked by test anyway, and no code may divide by μ along the way.
- Anything that turns a state into orbit elements (`elementsFromState`) must not be called with μ = 0. Every caller is audited (section 3, step N2) and given a "space" path or a refusal.

### 1.3 Events
- **Leaving Halcyon's system:** Halcyon's sphere is now finite, so the existing `soiExit` candidate in `findNextEvent` applies to it. An ellipse whose apoapsis stays inside 2×10¹² m never produces it.
- **In the Neighborhood:** a new `findNextEventInSpace` in `orbit/events.ts`, called from `findNextEvent` when the body has μ = 0.
  - The only event is `soiEntry` into a star's sphere. It is an exact line–sphere test against fixed spheres: no sampling, no search horizon.
  - No impact, no atmosphere, no `soiExit` (the root has no parent).
  - If no star lies ahead the event is null and the coast goes on forever.
- `world/soi.ts` (`soiTarget`, `changeBody`) already works through `bodyStateAt` and `parentId`, so the hand-offs work once fixed positions return the right state. Tests prove all four (out of and into a star's sphere, in physics and on rails).
- `orbit/patches.ts` chains the map prediction across both hand-offs. A patch around the Neighborhood is drawn as a straight segment.

### 1.4 Deep warp
- `tuning.json` gets `deepSpaceWarpLevels: [10000000, 100000000]` (10⁷×, 10⁸×). They are appended after the rails levels, so every saved `warpIndex` keeps its meaning.
- They are offered only while the flown vessel's body is the Neighborhood. Entering a star's sphere drops warp to the top rails level, with a `warpStopped` event (reason `starSystem`, text "Entered Cinder's system").
- Burn warp (engines marked `burnWarp`) keeps thrusting at the deep levels as at the rails levels. The step rule is unchanged.
- **Catch-up:** at 10⁸× a tick covers ~1.7×10⁶ s (19 days). Background vessels at home, boil-off, batteries, scoops, surface heat and comms all already work per tick with closed forms. The step checks each with a test at the deep levels, and times a tick with `npm run bench:warp`. Budget: a tick under 5 ms with the dev scenarios' fleets.

### 1.5 Light, heat and fuel
- **The vessel's star:** a new helper `starOf(system, bodyId)` returns the nearest ancestor that is a star (or none, in the Neighborhood), and `bodyStarStateAt` gives a body's state relative to that star.
  - For every body in Halcyon's system the result equals today's `bodyRootStateAt`.
  - The callers are listed in step N5: `power/sunlight.ts`, `world/fuelUpkeep.ts`, `app/game.ts`, `app/hudExtras.ts`, `app/flightScene.ts`.
- **Each star has a brightness.** `luminosity` is relative to Halcyon (default 1, so Halcyon's numbers don't change) and `temperatureK` sets its color. Flux = luminosity × (reference distance / distance)².
- **In the Neighborhood:** no sunlight (flux 0, not lit); solar panels give nothing.
- **Boil-off in the Neighborhood:** it uses the existing floor (`boilOffSunFloor`, 0.25). A 1.35-year coast would boil off ~46% of unprotected deuterium.
  - **Do not change the floor.** Report the numbers to the user in the handoff; the floor's future is a question for Milestone R.
- **Comms:** rules unchanged. The home station reaches 10¹² m, so a ship between the stars or at Cinder has no link unless relays carry it. That is meant.

### 1.6 Cinder and Gloam

| Body | Parent | Placement | Radius | μ (m³/s²) | Other |
|---|---|---|---|---|---|
| **Cinder** (red dwarf) | Neighborhood | position (3.2×10¹⁵, 2.4×10¹⁵) m: 4×10¹⁵ m from Halcyon | 1.05×10⁷ m | 1.6×10¹⁷ (0.12 × Halcyon) | star; `soiRadiusM` 5×10¹¹; `luminosity` 0.0017; `temperatureK` 3,000; rotation period ~1.2×10⁶ s |
| **Gloam** (eyeball world) | Cinder | circular-ish orbit, a = 6.0×10⁸ m, e = 0.01 (period ≈ 2.7 days) | 700 km | 5.4×10¹² (surface gravity ≈ 11 m/s²) | `tidallyLocked`; thin air (about half of Cradle's surface pressure, its scale height tuned so a heat shield matters); terrain |

- At 6.0×10⁸ m, Gloam gets about the same sunlight flux as Cradle (√0.0017 × 1.5×10¹⁰ ≈ 6.2×10⁸ m), so solar panels behave as at home, but the light is red.
- **Gloam's biomes** (longitude arcs in `data/career.json`, as for the other worlds) are fixed to the surface. Because it is locked, longitude means "how high the star stands":
  - **Sunward Basin**: the scorched point under the star, with mild day-side surface heat, much weaker than Ember's.
  - **Twilight Ring**: the terminator, both sides.
  - **Nightside Ice**: the far side.
- **Science:** Cinder and Gloam get entries in `data/career.json` (where each body's situation multipliers, sponsorship multiplier and biomes live). The multipliers are about double Rust's (Rust: landed 7, low space 5.5): proposed Gloam landed 14, low air and high air 9, low space 11, high space 8; Cinder low space 12, high space 8. This is **balance-sensitive** (approved by the user): no existing value changes, and the balance table gains rows.
- Gloam's numbers are a starting point; the build session may tune them for play and says what it chose.

### 1.7 The stellar map
- **Zoom floor:** `mapView.ts` `MIN_ZOOM` goes from 2×10⁻⁹ to about 10⁻¹⁷ px/m (a 100,000 ly disk across the screen). The floating origin is kept: positions are made relative to the view centre in float64 before Pixi sees them.
- **Three scales**, chosen by zoom, with a short label in the corner ("Halcyon system", "Neighborhood", "Galactic disk"):
  1. **System (today's map):** unchanged up to its old zoom floor.
  2. **Neighborhood:**
     - stars as colored dots (color from `temperatureK` through `render/blackbody.ts`), each with its name and its distance from the focus in light-years
     - each star's sphere drawn as a faint ring
     - vessels between the stars, with their straight prediction line and the point where it enters a star's sphere
  3. **Galactic disk:**
     - a backdrop drawn in code: a flat 2D disk with spiral arms and a bright core, seeded so it never changes
     - a "You are here" marker over the neighborhood
     - scenery only: nothing to click except the neighborhood marker, which zooms back in
- **Background stars:** a few hundred scenery dots (seeded) in the neighborhood scale, too dim to label, never targets. Only data bodies can be focused or targeted.
- **Focus and target:** a star can be clicked to focus and set as the target. Distance and closing speed come from root positions (`world/target.ts` already uses `bodyRootStateAt`).
- **Distances:** `formatDistance` shows light-years from 0.01 ly up (1 ly = 9.4607×10¹⁵ m), e.g. "0.42 ly".

### 1.8 Flight view and HUD
- **In the Neighborhood:**
  - Altitude, apoapsis and periapsis are replaced by: "Interstellar space", the nearest star and its distance, speed relative to the Neighborhood, and that speed as a fraction of c (e.g. "0.0067c").
  - Time to the next star's sphere comes from the event finder.
- **Messages:** the `soiChanged` events read "Left Halcyon's system" and "Entered Cinder's system".
- **Time:** mission time and warp-to times show years and days when long (e.g. "12 y 140 d").
- **Sky:** other stars show as fixed colored points in the flight view's backdrop, brightness by distance and luminosity. From Gloam, Halcyon is a yellow point; from Cradle, Cinder is a faint red one. Cinder's light tints the part lighting red-orange (`render/sceneLights.ts` gets the light color from the vessel's star).
- **Maneuver nodes** are refused in the Neighborhood for now (no conic to place them on), with a clear message. Burn programs other than "Burn for Δv" are refused there too. Flip-and-burn to a body in another star system is refused ("Interstellar flip and burn comes later"). Milestone R adds the real planner.

### 1.9 Saves
- **Save format 27.** What a world can hold changes: a vessel may be in the Neighborhood or Cinder's system, and `warpIndex` may name a deep level.
- The migration from 26 changes no data (as with format 22).
- Add a fixture `save-v26-*.json` (a current save with a vessel at Rust, say) and a round-trip test for a vessel coasting in the Neighborhood.
- Bump the format even though the migration is empty, following the advisor's earlier "bump, not widen".
- **Old saves:** a vessel already beyond 2×10¹² m and moving outward is handed to the Neighborhood on its next tick, the way `farOutOldSave.test.ts` handles the old Cradle case. Add the same test for Halcyon.

---

## 2. Flight impact (expected)

| Area | Change | Expected |
|---|---|---|
| `orbit/kepler.ts` | new μ = 0 branch first | no change (never taken today) |
| `orbit/events.ts` | Halcyon's `soiExit` now exists; new space search | no change for closed orbits around Halcyon. **Possible change:** a vessel on an escape path from Halcyon gets a new event, and its encounter search window is now capped by it. Report any check that moves. |
| `bodies/system.ts` | fixed positions, root-relative loop through Halcyon | no change (adds exact zeros) |
| `data/bodies.json` | Neighborhood first in the list, Cinder and Gloam added | no change in flight. Check that nothing depends on body list order or on `list[0]` being Halcyon. |
| `power/sunlight.ts`, `world/fuelUpkeep.ts` | the vessel's star and its luminosity | no change (Halcyon's luminosity is 1) |
| `world/warp.ts`, `tuning.json` | appended deep levels | no change (indices kept) |
| `src/sim/save/` | format 27, empty migration | old saves load as before |
| career data | science multipliers for two new bodies | balance table gains rows; no existing value changes |

## 3. Steps

Each step ends with its tests passing, `npm run typecheck`, and a commit. Steps that touch flight code also end with `npm run flight-check`; report any change before going on.

**N0. Start**
- Make the branch `claude/milestone-n` from `claude/combined-round4-test`.
- Run `npm run flight-check` before any change, so a check that was already failing is not blamed on this work.
- The decisions are already logged; nothing to ask.
- *Done when* the branch exists and the starting flight-check result is written down.

**N1. Body data and the frame**
- **Schema** (`data/bodySchema.ts`):
  - `space: true` for a root with no radius or mass (radius, rotation and gravity optional only there)
  - `position` and `soiRadiusM` for stars whose parent is a space body
  - `luminosity` (default 1) and `temperatureK` for stars
  - validation: exactly one space body, it is the root; stars under it have a position and no orbit; everything else is as today
- **System** (`bodies/system.ts`):
  - `Body` gains `isSpace` and `fixedPositionM`; `bodyStateAt` handles fixed bodies; `bodyRootStateAt` walks through them
  - new helpers `starOf`, `bodyStarStateAt` and `isVisitable` (not the space body)
  - `homeId` must stay Cradle: check that the home flag is present, since the fallback "root is home" would now pick the Neighborhood
- **Data:** add the Neighborhood and Halcyon's `position` and `soiRadiusM` to `bodies.json`; Cinder and Gloam come in N6.
- **Tests:**
  - the new schema rules
  - Halcyon-system root states are identical to before (compare against values computed by the old loop for every body at several times)
  - a fixed star's state
- *Flight-sensitive:* run flight-check. Expected: no change.

**N2. Straight lines and events**
- **Propagation:** the μ = 0 branch in `kepler.ts`, and `findNextEventInSpace`.
- **Audit** every caller of `elementsFromState`, `timeToRadius`, `body.mu` and `body.radiusM` in `src/sim/world/`, `src/sim/orbit/` and `src/app/` for the space body. Give each a space path or a refusal, and list them in the commit message. Known places:
  - `world/readouts.ts`
  - `world/upcoming.ts`
  - `world/warpTarget.ts`
  - `world/maneuverInfo.ts`
  - `world/burnProgram.ts`
  - `world/flipBurn.ts`
  - `world/programPath.ts`
  - `world/burnWarp.ts`
  - `world/rails.ts` (`railsBlocker`, `groundClearanceM`)
  - `app/nodeEditing.ts`
- **Patches:** `patches.ts` chains across both hand-offs.
- **Tests:**
  - a straight line is exact
  - entry time into a sphere is exact (against a hand calculation)
  - a vessel leaves Halcyon's sphere and enters Cinder's, in physics and on rails, with position and velocity continuous across each hand-off (in the style of the existing sphere-of-influence continuity test)
  - the map prediction matches the flight across both hand-offs (in the style of the existing prediction test)
  - a vessel in the Neighborhood with no star ahead coasts with no event
  - `farOutOldSave`-style tests for a vessel beyond Halcyon's sphere
- *Flight-sensitive:* run flight-check. Report any escape-path change.

**N3. Save format 27**
- Bump the format, add the empty migration, the `save-v26-*.json` fixture and round-trip tests: a vessel in the Neighborhood, and one at a deep warp level.
- *Flight-sensitive (save).* Run flight-check.

**N4. Deep warp**
- Add the tuning levels; offer them only in the Neighborhood; drop to the top rails level on entering a star's sphere, with the new reason and its message; burn warp keeps working at the deep levels.
- **Tests:**
  - the deep levels are refused at home
  - a coast from just outside Halcyon's sphere to Cinder's sphere entry at 10⁸× lands on the event exactly
  - a background vessel in orbit at Rust stays on its orbit through a 10⁸× tick
- Time it with `npm run bench:warp` (add a deep-warp case) and report the time per tick.
- *Flight-sensitive.* Run flight-check.

**N5. The vessel's star**
- Switch sunlight, boil-off, the HUD's sunlight readout, game.ts's boil-off warning and the part lighting to `starOf` / `bodyStarStateAt` with luminosity.
- **Fix the hard-coded "Halcyon is the star" places:**
  - `world/aimedTransfer.ts` (`getBody(bodies, 'halcyon')` → the home world's star)
  - `career/milestones.ts`
  - `app/hints.ts`
  - `app/game.ts` line ~1550 (the body list leaves out the root; it must now leave out the space body and still list Halcyon as before)
- **Check every other `rootId` and `bodies.list` user**:
  - `comms.ts`
  - `scienceExport.ts`
  - `context.ts`
  - `commands.ts`
  - `builderScene.ts`
  - `flightScene.ts`
- **Tests:**
  - sunlight in Halcyon's system unchanged (same numbers as before at a set of places)
  - Gloam's flux
  - no light in the Neighborhood
  - boil-off at the floor between the stars
- *Flight-sensitive (power, fuel upkeep).* Run flight-check.

**N6. Cinder and Gloam**
- Add both to `bodies.json` with the numbers in section 1.6, including terrain, air, biomes and appearance (simple colors; the look can be polished later), and the science multipliers.
- **Tests:**
  - Gloam is tidally locked and its sunward biome faces Cinder
  - a low orbit round Gloam is stable on rails
  - Gloam's sphere fits inside Cinder's
- Regenerate the balance table (the command is in `CLAUDE.md`).
- *Flight-sensitive (bodies) and balance-sensitive.* Run flight-check.

**N7. The stellar map**
- The zoom floor, the three scales, star dots and rings, straight prediction lines, focus and target on stars, the light-year format, background stars and the galactic disk backdrop.
- Rendering only. Keep new drawing code in new small files under `render/mapView/` (for example `neighborhoodLayer.ts`, `galacticDisk.ts`, `starDots.ts`) rather than growing `mapView.ts`.
- Look at each scale once in the browser.

**N8. Flight view and HUD**
- The space readouts, messages, long time format, sky star points and the star's light color.
- The refusals for nodes, burn programs and interstellar flip-and-burn, with clear text.
- Look once in the browser: between the stars, and landed on Gloam.

**N9. Scenarios**
- A dev group "Interstellar" in `world/scenarios.ts`:
  - "Leaving Halcyon's system": just inside 2×10¹² m, outbound at 2×10⁶ m/s
  - "Between the stars": coasting to Cinder at 2×10⁶ m/s
  - "Arriving at Cinder": just outside its sphere, inbound
  - "Low orbit of Gloam"
  - "Landed on Gloam": in the Sunward Basin
- Keep the speeds under 1% of c (3×10⁶ m/s), so Milestone R's relativity does not change these scenarios.
- Play each once in the browser with `window.__dh`.

**N10. Finish**
- Run the full `npm test`, `npm run build` and `npm run flight-check`.
- Update `docs/handoff.md` (what was built, what was not looked at, the boil-off numbers from section 1.5), `docs/decisions.md` (one line per decision), `CLAUDE.md` (scope line and current state) and `docs/plan-interstellar.md` (N marked built).
- End with the Flight impact line.

## 4. Optional Gemini jobs (after N10, if the user wants them)

- the galactic disk backdrop's art (arms, dust lanes, core glow)
- Gloam's surface look (day side, terminator, ice) and Cinder's surface (spots, flares)
- the sky star field in the flight view
- body descriptions and hint text for the new places

## 5. Risks and open points

- **Hidden "the root is the star" assumptions** beyond the ones found by search. The test for "Halcyon-system results unchanged" is the safety net, along with flight-check.
- **Body list order:** the Neighborhood comes first. Anything that iterates bodies in order (science subject lists, map drawing order, the dev panel) may show a new first entry. Only the space body is skipped; the order of the rest is unchanged.
- **The encounter search for escape paths** around Halcyon is now capped by the new sphere exit. It is the most likely source of a flight-check change.
- **Map precision:** at 10⁻¹⁷ px/m, any place that hands Pixi a raw root position instead of a view-relative one will jitter or vanish. Grep the map code for root positions given to Pixi.
- **Readouts must match the sim:** "fraction of c" and light-years are display only, but the time to the next star's sphere must come from the same event finder that warp uses.
