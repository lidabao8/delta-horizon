# Fusion milestone: the Gemini jobs

> **Done:** the Gemini jobs were wired in (wave 1). Kept because `npm run bundle` reads this file.

Claude built the simplest working version of every step in `docs/milestone-fusion.md` (2026-12-04). These jobs are what is left. Each one is a separate Gemini chat in your Delta Horizon Gem. Use the recipe named for each (in `docs/gemini-gem.md`).

## What already works (don't redo)
- **Fusion fuel, kept separate.** Deuterium and helium-3 live in fusion tanks only, and fusion engines draw only on them. Pumping never mixes fuels, and fuel cells and RCS use chemical propellant only.
  - Code: `vessel/sizing.ts`, `vessel/feed.ts`, `vessel/pump.ts`, `power/summary.ts`
- **New parts** (`data/parts.json`), all unlocked by the "Fusion propulsion" tech node:
  - tanks: Cryo Tank, Sphere Tank, Inflatable Sphere (inflated by its stage)
  - engines: Fusion Drive, Fusion Torch
  - Atmospheric Scoop, Magnetic Scoop, Cryo-Cooler
- **Switching fuel:** "Switch to Helium-3 / Deuterium" in the part menu, for a fusion engine at any time, or for an empty fusion tank.
- **Burn warp** (`world/burnWarp.ts`, `world/warp.ts`): engines marked `burnWarp` (both fusion engines and the ion engine) keep burning at 8×, 16× and the rails levels, up to 100,000×, in vacuum. When the burn ends, the ship goes back on rails.
- **The gas giants** Tempest, Titanus and Aster (`data/bodies.json`): no surface, the air thickens below the cloud tops, and a crush floor deep down.
- **Harvesting and boil-off** (`world/fuelUpkeep.ts`): dipping with a scoop, passive magnetic collection and boil-off are applied every step and every warp tick. A cryo-cooler stops boil-off.
- **Launch fill:** fusion tanks launch full in Sandbox and empty in Science and Career.
- **Test scenario:** Dev panel → "Fusion ship at Tempest".

## How to run each job
1. Run `npm run bundle -- --job N` (N is the job number, such as 1 or 1b). It writes one file, `gemini-bundle/job-N.md`: this job list and only the code that job touches, with the data files cut to the fusion entries. A Gemini message reads only about 80 KB of attachments in all, split into several files or not, so every job file is kept under 60 KB (the script warns if one is not). The rules are in the Gem's instructions. Leave the Gem's knowledge empty.
2. Start a new chat in the Gem, attach `gemini-bundle/job-N.md` (the + or paperclip button), and paste: "Do job N from docs/fusion-gemini-jobs.md in the attached file. Answer with one unified diff (git format, paths starting with a/ and b/), all files in a single code block. New files must appear in the diff too. Then a "Wiring for Claude" section." Gemini sees an attached file only in the message it came with, so each job is one message: the file and this prompt together. If a test fails, redo the job in a new chat with the error added to the prompt.
3. **Before the first job only:** run `git add -A` once (a checkpoint; it commits nothing).
4. Copy Gemini's diff (the copy button on its code block), then run `pbpaste | git apply --3way` in Terminal, in the project folder.
5. Run the job's test command, then `npm run typecheck`. If either fails, paste the output to Gemini, ask for a corrected diff, undo (`git restore .` then `git clean -fd src data docs`), and apply the new diff.
6. When both pass, run `git add -A` (the next checkpoint) and go on to the next job. Don't commit: Claude commits after reviewing.

## Jobs (in this order)

**Job 1: engine and part art** (recipe 6, polish from screenshots). Two chats: **job 1** is the two engines (first bullet), **job 1b** the tanks and other parts (the rest).
- Give the Fusion Drive and the Fusion Torch an engine form of their own in `src/render/parts/engines.ts`, with a blue-white plume.
- Draw the Sphere Tank and the inflated Inflatable Sphere as circles, not boxes, and the packed Inflatable Sphere as a folded bundle.
- Frost the Cryo Tank. Draw the scoop as an intake, the Magnetic Scoop as a ring, and the Cryo-Cooler as a finned box.
- Test: `npx vitest run src/render` must pass. The test "every engine in the game has a form of its own" fails until this is done.

**Job 2: gas giant looks** (recipe 6). Two chats: **job 2** is the flight view, **job 2b** the map.
- Cloud bands for the three giants in the flight view (job 2) and on the map (job 2b). Rings for Titanus. No ground drawn at the floor.
- Test: `npx vitest run src/render`

**Job 3: panels and readouts** (recipe 2 and recipe 1). Two chats: **job 3** is the Resources panel lines, **job 3b** the BURN WARP tag.
- In the Resources panel, show chemical propellant, deuterium and helium-3 on separate lines. Today they are added together, which is wrong.
- Add a harvest line while collecting: kg per hour, using `collectionKgS` from `world/fuelUpkeep.ts`.
- Add a boil-off line: kg per day lost, using `boilOffRates`.
- Show a "BURN WARP" tag in the warp bar while the flown vessel is burning at a rails level. `burnWarpOnly` from `world/burnWarp.ts` tells you when.
- Tests: `npx vitest run src/ui`, plus a small test for each new readout.

**Job 4: the thrust path on the map** (recipe 7, a large addition as new files)
- A new file, `src/sim/world/thrustPath.ts`, with `thrustPath(world, sim, aheadS)`. It returns points that copy the flown vessel forward with `burnAdvanceFlown` (`world/burnWarp.ts`), in slices of one tick at the current warp, up to `tuning.fusion.burnWarp.pathAheadS`, or until the burn stops. Return the vessel's positions relative to its body, as `{ x, y, bodyId }[]`.
- A new file, `src/render/mapView/thrustPathLayer.ts`, draws it as a dashed orange line.
- Include `thrustPath.test.ts`: the path's last point must match where `tickWorld` takes the vessel over the same number of ticks.
- End with a "Wiring for Claude" section saying where it should be called (the map view is not attached; Claude connects the layer).

**Job 5: fusion engine ignition and standby** (recipe 7)
- A new file, `src/sim/world/fusionEngine.ts`, using the `engine.fusion` data already in `parts.json`: `ignitionKg`, `ignitionJ`, `spoolS`, `standbyFraction`, `powerW`, `wasteW`.
- Pure functions:
  - `ignitionCost(def)`
  - `thrustShare(litAtS, nowS, def)`: thrust ramps from 0 to 1 over `spoolS`
  - `standbyFlowKgS(def, ispS)`: `standbyFraction × thrustVacN ÷ (ispVacS × 9.80665)`
  - `fusionPowerW(assembly, litEngineIds)`
  - `radiatorThrottleLimit(assembly)`: the share of the engines' `wasteW` the radiators can reject
- Include tests for each. **Don't edit `advanceVessel.ts`.** List under "Wiring for Claude" what needs to change there, and what the vessel must save (a save format change).

**Job 6: Inflatable Sphere rules** (recipe 7). Two chats: **job 6** is refusing to inflate (first bullet), **job 6b** the builder (the rest).
- Refuse to inflate inside an atmosphere, or above 50 Pa dynamic pressure, with a message.
- In the builder, check the inflated outline for overlaps.
- In the builder, add a slider for the inflated size (`inflatedDiameterM`, 4–14 m).
- Allow it only at the end of a stack, or mounted on the side.
- Tests: `npx vitest run src/sim/vessel src/sim/world/commands`

**Job 7: Sandbox option and trip records** (recipe 7)
- A game option, "Fusion tanks start full" (today Sandbox fills them and Science leaves them empty; see `withoutFusionFuel` in `world/spawn.ts`).
- Fastest-trip records in `world/records.ts`: time from launch to entering each giant's sphere of influence.
- Tests for both.

**Job 8: hints and sounds** (recipes 1, 3, 4 and 5). Two chats: **job 8** is the hints, **job 8b** the sounds.
- A hint the first time the player reaches a gas giant ("Dip into the air with a scoop, or orbit with a magnetic scoop").
- A hint when fusion fuel boils off.
- Sounds: the fusion hum, the scoop rumble, the inflation.

**Job 9: balance** (recipe 9)
- Run `npm run science-table`, then follow recipe 9 with these questions:
  - Is 1,500 science right for the Fusion node?
  - Do the giants need science values?
  - Are the scoop rates, boil-off rates and engine stats fun?
- All of these numbers are data in `data/parts.json`, `data/bodies.json` (under `gasGiant`) and `data/tuning.json` (under `fusion`).

## Back to Claude (once, at the end)
Say: "Wire in the fusion Gemini jobs." Claude will:
- connect jobs 4 and 5 (the thrust path and engine ignition, which touch `advanceVessel` and the save format)
- review everything Gemini changed for flight impact
- run the flight check
- commit
