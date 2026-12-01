# Improvement review (2026-11-30)

A full pass over what is built, looking for changes to make, with the most attention on **Career** and **Science** games. Sources: the docs (`handoff.md`, `design-status.md`, `balance-audit.md`, `decisions.md`), the career, science and UI code, and about twenty minutes in the browser pane (a new career, the space center, Mission control, Research, the builder, a dev-scenario flight at 12 km, and the map). **Nothing was changed.** Nothing here is approved: each item is a suggestion.

Tags: **[H]** high impact, **[M]** medium, **[L]** small polish. **(S)** small job, **(M)** medium, **(L)** large. **(G)** probably moves golden records or balance checks.

Already built and so left out: revert 30 s / 3 min / to last burn, the RCS off switch (B), every engine gimballing, the optional end screen, ignition failures and shutdowns, Science games with no pad limit, "Switch to" on the map, the docking pull, part search, subassemblies, action groups, camera modes, records and flags.

---

## 1. Career: the biggest gaps

### 1.1 Money stops mattering after first orbit (audit F3, F4) [H]
- **What is wrong.** The funds floor (₣30k after orbit, ₣45k after the flyby) pays for the whole Lumen rocket (₣24.9k). After about the third flight, funds have no role except launchpad upgrades. Sponsorship on a floor-paid flight even turns the floor into free money (₣0 → ₣4k a hop).
- **Suggestions, smallest first:**
  1. Apply audit **P3** (sponsorship × the share of the launch the career paid). (S)
  2. Make the floor **one launch per day** or **"a loan"**: a floor-paid launch shows in red, and the shortfall is taken from the next rewards. That keeps "never stuck" and stops it replacing income. (S–M)
  3. Lower the floor as the career grows instead of raising it: the floor exists so a beginner can't get stuck, and a career that has reached Lumen doesn't need ₣45k a launch. (S, data)
  4. Give funds **more things to buy** (1.3 Facilities), so earning matters. (M)
  5. **Contracts** (1.2) as the main income, so money pulls the player toward goals. (L)

### 1.2 Contracts (asked for on 2026-11-30, not built; Milestone 14) [H] (L)
The career has 17 fixed milestones and nothing repeatable except sponsorship. A small contract board would add the most new play to Career mode. A first set that fits what already exists:
- **Altitude / speed test:** "Reach 25 km over the Dune seas", "Pass 1,000 m/s below 15 km" (both are just flight readouts).
- **Place a satellite:** "Put a probe in orbit around Cradle with Ap 300–400 km, Pe above 250 km, with a link" (uses `satelliteMilestones` and the readouts). Later at Lumen, Pip, Rust.
- **Relay network:** "Two relays around Lumen in view of each other" (comms already computes links).
- **Survey:** "Run the Barometer low in the air over the Badlands" (uses experiment keys and regions, which already exist).
- **Land at a spot:** "Land within 5 km of 40°E on Lumen" (longitude is already computed for regions).
- **Recover a part / test a part:** "Fire a Vacuum Engine above 60 km" (KSP's part tests: great for unlocking new parts with a reason to fly them).
- **Tourism** waits for crew (Milestone 13); **rescue** waits for EVA.
- Rules: 3–5 offered at once, an advance on accept, a reward on completion, a deadline in game days (Cradle day = 6 h) or none on Relaxed; generated from a seed, so the sim stays deterministic.

### 1.3 Facilities: only the launchpad upgrades [M] (M)
Each building could have 2–3 levels with a visible change on the space center screen:
- **Research building:** more nodes visible, or a "science per day" trickle from stored results (KSP-style labs) as a late money/science sink.
- **Tracking station:** level 1 shows only your own orbit; level 2 shows encounters and other vessels' paths; level 3 the system view and upcoming events for every flight. (Careful: the maneuver nodes are already gated by the Navigation node; don't gate twice.)
- **Mission control:** contract slots (needs 1.2).
- **Builder:** a part-count or height limit at level 1 (SFS-style), lifted by upgrades. Gives Science mode a constraint too (2.2).
- Show the level on the building itself (a bigger pad tower, more dishes on tracking), so upgrades feel physical.

### 1.4 Onboarding in a career [H]
- **The tutorial is not offered in a career.** The career's first card says "New to the game? The tutorial is offered in a Sandbox game" (`game.ts:937`). Most new players start a career and will never see the tutorial. Suggestions: offer it in a career, flying a *loaned* starter rocket that costs nothing and is not recorded; or give the career a **"First flight" guided card** that walks the first sounding rocket in the career's own builder with only the basic parts. (M)
- **No "what next" guidance.** After the intro card, nothing says what to aim for. Add a small **"Next goal" strip** on the space center (the cheapest unreached milestone, its reward, and one line on how: "Fly above 10 km and come back under the parachute"). (S)
- **Mission control milestones have no description** (`careerScreens.ts`: name and reward only). Add one line each ("Reach space: rise above Cradle's air, 70 km") and, for reached ones, the date and vessel. (S)
- **The milestone list is in a tiny scroll box** (two rows visible at 1280×800 in the browser) while the 155-row experiment list takes the rest. Give milestones the space; collapse the experiment list by body (1.6). (S)
- The career's first card mentions Lumen only; the system now has six more worlds. Update the line, and the main menu tagline "Build a rocket. Reach orbit. Land on Lumen." (S)

### 1.5 Research screen [M]
- **Locked and gated nodes look the same.** A node blocked by a missing *milestone* ("needs first orbit") should look different from one blocked by *missing science* (lock icon + milestone name vs. cost in red). Today all non-ready nodes are the same grey. (S)
- **Lines cross behind nodes** (e.g. the line into Re-entry runs through other boxes). Route lines in the gaps between columns, or bend them at the column gap only. (S–M)
- **No pan or zoom:** the tree (29 nodes) is wider than the window. Drag to pan, wheel to zoom, and a "fit" button. (S)
- **A researched node should show "new" on its parts** in the builder until first used (a small dot), so the player sees what they bought. (S)
- **Locked parts in the builder say "Not researched yet"** but not *which* node or its cost. Show "Research: Vacuum engine (60 science)" and let a click open Research on that node. (S)
- **A "Hide locked parts" toggle** in the parts list; locked parts are mixed in with usable ones. (S)
- Node **descriptions** could each say what new trip the node makes possible ("Lets a 9 t rocket reach Lumen"), the way SFS and KSP sell a node. (S, text)

### 1.6 Mission control's science list [M] (S)
- 155 rows sorted by instrument then value, so the top of the list is **Rust and Vesper barometer rows** a new player cannot reach. Default the list to **places you have been** (Cradle, then whatever you have visited), grouped by body with a total per body ("Cradle: 12 of 30 collected, 9.2 science open").
- Hide rows for **instruments not researched yet**, or show them dimmed under a heading.
- Filters: body, instrument, "open only".
- The "…" mark for "run, waiting to come home" is easy to miss; use words ("Sent: 40% paid, bring home for 60%").

### 1.7 Recovery and the end of a flight [M]
- **Show where the money came from** on recovery: parts refunded ₣x (80% of the share you paid), propellant ₣y, sponsorship ₣z by situation, science by situation and instrument. Today it is one "recoveryPaid" line. This also teaches the player the economy. (S)
- **Recovery value depends on distance from the pad** in KSP; here it is flat. A small bonus for landing near the pad (or within the Launch plains region) would give a reason to aim landings, and later reusability (Milestone 15). (S, data + code) (G?)
- The flight report could list **"new this flight"**: first situations, first experiments, milestones, records broken. (S)

### 1.8 Career pacing numbers (from the audit, still open) [H]
- **F2** – the 9 t pad's Lumen gate holds by 0.25 science. Apply **P1** (Vacuum engine 60 → 70 science) and fix `cradleScience()` to count instruments. (S)
- **F5** – a 4.5 t probe reaches orbit and earns First orbit and First satellite without the 9 t pad. Apply **P2** (Probes need `orbit`, not `reachSpace`). (S)
- **F8** – the Solar Array is worse than Solar Cells per kg and per ₣. Apply **P5** (120 → 200 W). (S)
- **F9** – the Whip and Long Antenna have no job. Apply **P6** (Long Antenna 8 → 14 Gm), or merge the Whip into the probe core's radio and retire it. (S)
- **F6** – the Lander Engine is the best stage in 22 of 36 jobs. Optional **P4** (G).
- **F12** – Vesper aerocapture has no corridor. Either thin Vesper's upper air, or let the Inflatable Heat Shield widen the corridor (its whole point), and add a corridor test. (M) (G?)
- **Pad level 5 (100 t, ₣100k)** is only needed for an Ember landing (F10). Check that a 100 t rocket isn't trivially reached with the funds floor before then.
- **Milestones skip whole worlds.** There is no milestone for orbiting Ember, Vesper or Rust, only landing; a flyby or orbit milestone per world (like Lumen's flyby / orbit / landing ladder) gives smaller steps on the way to the big landings. (S, data) Same for **"return from" each world** (only Lumen has one).
- **Records** could pay a small reward for the first time each is set (highest, fastest), as a gentle early goal. (S)

### 1.9 Smaller career details [L]
- The top bar shows `₣25,000 · 0 science`. Add the **funds floor** next to it on hover, and a **change animation** (+₣6,000 rolling up) when money arrives. (S)
- Hardcore: no revert or quickload, but autosaves still rotate. Decide whether the three autosaves can be loaded in Hardcore (today they're a back door, if loadable). (S)
- A **career summary screen** (main menu or space center): days played, flights, money earned/spent, science by world, milestones timeline. Nice for a "complete game" feel. (M)
- When **a flight ends far from home** (landed on Lumen), offer "Leave it there" vs "End flight" clearly, and show it on the tracking station as a base, so landers left behind feel like progress.

---

## 2. Science mode

### 2.1 What Science mode is today
Same tree, no money, and since 2026-11-30 **no launchpad limit**. Milestones pay only science; the experiment list is shown.

### 2.2 The problem: no constraint at all [H]
With no money and no mass limit, the only limit is which parts are researched. A player can stack 20 Engine A's and many 1 m × 9.5 m tanks and reach Lumen with the first node, so the early tree has nothing to push against. Options (pick one):
1. **Restore the milestone-gated pad** (`scienceModePad` still exists in `career.json`, now unused). Simple, and it was the original design. (S)
2. **A part-count limit** per launch that grows with milestones (SFS uses size limits): 15 / 25 / 40 / unlimited parts. Easy to explain, and it rewards clever designs instead of big ones. (S–M)
3. **A height and width limit** (the builder's grid area), raised by milestones. (S)

### 2.3 Make Science mode about science [M]
- **Science per instrument is tiny near home**: a Thermometer low over Cradle is worth 0.6 science, a Barometer 0.9 (seen in flight), while the first nodes cost 15–20 and later ones 150–250. Running instruments at home feels pointless; KSP's early game is exactly "go everywhere on Kerbin with a thermometer". Raise instrument values on Cradle (or Cradle's multiplier for instruments only) so a Cradle survey pays roughly one or two early nodes. Re-check F2 after (instruments count toward that gate). (S, data)
- **A built-in "crew report" on the capsule** (and "probe telemetry" on the probe core): a free instrument that works in every band and region. Every flight then has a button to press, and early flights pay. (S–M)
- **"Run all" button** in the Experiments panel, and a **keyboard key** (e.g. X) for it. (S)
- **An instrument-ready cue**: when you cross into a new band or region where an instrument would pay, flash the Experiments panel title and play a soft chime; show the region name on the HUD ("Over: Badlands ×1.5"). Today the region is only visible inside the panel's text. (S)
- **Region boundaries on the map**: draw the region arcs on each body (thin ticks on the surface with names) when the Experiments panel is open or a filter is on. (S–M)
- **Sample-return bonus** (in the design, not built): a result brought home pays more than its 100%, e.g. ×1.25 for a landed result, so returning is worth the extra Δv. (S)
- **Science mode end goal**: the tree finishes at 2,185 science; give the mode a finish line ("All of the inner system surveyed") and a summary screen. (S)
- Science mode's Mission control still says "Launchpad: no weight limit"; if 2.2 adds a limit, update it.

### 2.4 Shared science systems (both modes) [M]
- **Diminishing returns instead of "once only"** for situation science: today each body × band pays once per game, so a second flight to the same place earns nothing. KSP's 3-run decay (100%, 50%, 25%) gives repeat flights some value and smooths pacing. (M) (G: balance checks)
- **More instruments later**: the user dropped the camera, Geiger counter, mapping camera and surface sample. If science feels thin after the value changes above, a single **"Surface sample"** (landed only, capsule must be recovered, high value) is the one that most adds a reason to return. Ask before adding.
- **Instrument values by world** look right in the late game (Rust landed seismometer about 50 science) but are under 1 at Cradle; the spread is ×50 between home and Rust. A flatter spread (×10–15) makes the early game work without changing the late game.
- **Transmission costs charge (20 kJ)** but there is no data size or transmit time. Fine as is; a short "sending…" bar (2–5 s) would make sending feel like an action. (S)

---

## 3. Building (the builder)

### 3.1 Feedback while building [M]
- **A live "can it reach?" line** in the Δv budget: pick a goal from a list ("Orbit", "Lumen landing and return", "Rust orbit") and show green/red with the margin, from the Δv map figures that already exist. Beginners don't know what 3,400 m/s means. (S)
- **TWR at lift-off warning** in red under 1.2 (lift-off fails) and amber above 2.5 for capsule rockets (heats and steers badly); the checklist asks "Launch anyway?" but a live warning while building is better. (S)
- **Center of mass travel**: show CoM full and empty together on the rocket with a line between them, for each stage (exists for a chosen stage; make it a toggle that shows all). (S)
- **Off-center warning for one heavy side part** (audit F7: one Relay Dish tips a probe rocket over). Confirm the builder warns for this case; if not, add it. (S)
- **Staging problems**: warn when a stage has engines but no decoupler between it and the next, when a parachute stage comes before the last engine stage, or when a decoupler would drop the capsule. (S–M)
- **Part tooltip comparison**: hovering a part in the list while one is selected on the rocket shows "vs. current: +40 Isp, −220 kg". (S)

### 3.2 Comfort [L]
- **Keyboard shortcuts list** in the builder (a "?" button or holding a key): double-click carry, Option copy, Shift double grid, mirror, undo. The input changed many times on 2026-11-30; the user's own muscle memory will need it too. (S)
- **Rotate a carried part** with R / Q / E (where allowed), like SFS. Check what exists. (S)
- **Fuel-flow arrows on the rocket**: the design status says "a fuel flow map drawn on the rocket" is not built. (M)
- **Copy a whole stage**: select a stage in the staging list and Option-drag to clone it. (M)
- **Recent designs bar**: the last three launched designs as one-click thumbnails at the top. (S)
- **Design library sort and tags** (by mass, Δv, "lander", "probe"). (S)
- **Rename the design inline** on the title bar (it is "Untitled rocket" until saved). (check)
- The parts list's **group icons on the left edge** are tiny and unlabeled; show the group name on hover and at the top of each group. (S)

### 3.3 Parts and roles [M]
- The **Fuel Cell is hidden** in the data (still in the code). Either bring it back (it covers night-side power for crewed landers) or remove it from the Power panel text. (S)
- **Struts change little** (audit F11: worst joint 42% of its limit). Either raise loads a bit (more struts needed on wide boosters) or keep struts as a cosmetic/safety part and say so in their card. (S) (G?)
- **Batteries vs. capsule**: the capsule's built-in 2 MJ battery is large; crewed designs never need batteries. That's fine for fun; mention it in the capsule's card.
- **Solid motors resize** with thrust scaling (2026-11-30). Add a **thrust limit / thrust curve** choice in the part menu (SFS lets you set SRB thrust), since solids can't throttle. (S–M)

---

## 4. Flight: controls and HUD

### 4.1 Things seen in the browser [M]
- **The Experiments panel covers the event messages** (the "Recorded: low in the air over Cradle (+2 science)" line was half hidden under it at 1280×800). Move messages to the center column below the altimeter, or push panels aside. (S)
- **The map opens with four panels and a hint at once** (Cradle facts, Lumen transfer, Upcoming events, the hint) on a 1280×800 screen; the planet is half covered. Open only the panels the player opened last time; collapse body facts to a title bar by default. (S)
- **"Lumen transfer" is shown while suborbital** ("Only from a roughly circular orbit"). Hide it until the vessel is in orbit around Cradle. (S)
- **Upcoming events says "Nothing ahead: every flight coasts on a closed orbit"** while the flown rocket is falling through the air at 151 m/s (the event finder can't predict impact inside the air). The text is wrong in that case: say "In the air: impact time is on the HUD" or show the HUD's impact time there. (S)
- **The body panel's "Day 06:00:00"** reads like a date next to "Day 1 00:00:17" in the corner. Label it "Day length". (S)
- **The stage list (bottom left)** packs ISP / Thrust / TWR / Burn in tiny text for every stage. Show the full figures only for the current stage, and Δv only for the rest. (S)

### 4.2 Controls [M]
- **Throttle presets**: Z full, X cut exist (check); add **Shift+Z = TWR 1.0 hold** for landings, or a "hover" assist. Landing on Lumen by hand with a 4% throttle step is the hardest thing in the game for a new player. (S–M)
- **Suicide-burn cue**: the HUD already has "Brake in"; turn it into a vertical bar that fills toward the moment to burn, with a tone at 3–2–1. (S)
- **Fine control mode** (Caps Lock in KSP): halves turning and RCS for docking. (S)
- **SAS "hold the current heading"** after a turn should not overshoot; check the feel by hand (hand check).
- **Throttle by mouse wheel over the throttle gauge.** (S)
- **"Warp to" from the HUD**: right-click the Ap/Pe readouts to warp there (it exists on the map; one click from flight is faster). (S)
- **Hold-to-stage**: optional setting to require holding Space 0.3 s, against accidental staging (KSP has a stage lock). Or a **stage lock** key. (S)

### 4.3 HUD content [L]
- **Altitude above ground vs. sea level**: the HUD now splits them (LF). Make the label obvious near hills ("Ground 1.2 km · Sea 2.6 km"). (S)
- **Mach and Q** row exists; colour Q red above the tank crush/fairing limits so structure failures are not a surprise. (S)
- **Heat row**: show the hottest part's name and its % of limit; blink above 80%. (S)
- **Charge row**: time left on the battery at the current draw ("2 min 10 s left"). (S)
- **Link row**: signal strength bar and which relay, not just Linked/Lost. (S)
- **Landing legs warning** exists; also warn when the parachute is not armed below 3 km on a falling capsule. (S)

---

## 5. Map and navigation

- **The transfer planner for every body** (Milestone 12, not built). The Lumen helper exists; a planetary transfer today needs trial and error with nodes (hand check 71 asks whether that is "fun or too fiddly"). A porkchop-free version is enough: "Next window to Rust: in 41 days, about 1,080 m/s; Place node". [H] (L)
- **Aerocapture / aerobraking prediction** (Milestone 12): show the periapsis's peak heat and whether the vessel survives, on the predicted path. [M] (M)
- **Map clutter**: give each map panel a pin, and remember which were open. [L] (S)
- **Planet labels on the system map** with distance and a "time to closest window" hint. [L] (S)
- **Maneuver node "+1 orbit / −1 orbit" buttons** exist; add **"circularize at Ap/Pe"** one-click node. Beginners spend a long time on this. [M] (S)
- **Node Δv split** shown as burn time *for the current stage* and a warning if the stage runs dry mid-burn (with the next stage's time). [M] (S)
- **Closest approach marker** to bodies (not only vessels): "Closest to Lumen: 2,300 km in 3d 4h". [L] (S)
- **Clicking a later patch after a change of sphere** does not warp there (noted as not done on 2026-11-30). [L] (S–M)

---

## 6. Visuals and atmosphere

### 6.1 Seen in the browser [M]
- **The space center at the start of a career is dusk-grey**: a flat grey sky, dark brown ground, small buildings far apart, little colour. (A new game starts at dusk on purpose: 2026-11-26.) First impressions matter: start a new career in the morning, or make dusk warmer and more colourful (the sunset glow exists in flight). Make the buildings larger and closer, with lit windows and a flag. (S)
- **The main menu planet has blue blocky patches along its rim** (sea facets or cloud lumps reading as squares at that size). Check at the menu's zoom; maybe round them or hide them there. (S)
- The **research screen and Mission control** are dark grey lists; a little colour per branch (propulsion orange, power yellow, science green) would help the tree read at a glance. (S)

### 6.2 Atmosphere in flight [M]
- **Sound and look of breaking the sound barrier**: a vapor cone flash at Mach 1 (SFS-style white ring) and a boom. (S)
- **Re-entry**: flames exist; add the plasma's **blackout tint** on the screen edges and the radio crackle sound. (S)
- **Shadow of the rocket on the ground** near the pad (a soft ellipse that shrinks with altitude): cheap and grounds the launch. (S)
- **Launch tower / umbilical** that swings away at lift-off, steam from the pad's flame trench for the first seconds. (M)
- **Dust kicked up** by an engine near the ground when landing on Lumen, Rust or Pip (particles already exist). Very good for landings: it shows the ground is close. (S)
- **Lumen and the other worlds seen in the Cradle sky** at the right place and phase (the map knows where they are). (S–M)
- **Halcyon's light colour** at each world: warmer and brighter at Ember, dimmer at Rust (lighting already uses the sun's direction). (S)
- **Ember's day side** could shimmer (heat haze) and glow on the ground; **Vesper** could have a thick yellow haze that hides the ground until low; **Rust** red dust in the air. Each world's sky and ground are its identity. (M)
- **Night on Cradle**: city lights or none? (No cities in the setting.) Stars and the other planets visible at night are enough; check the darkness level by hand (hand check 111).

### 6.3 Interface style [L]
- Panels use red title bars everywhere (Hint, Experiments, Link, Resources). Use the red for warnings only and a neutral or blue title for normal panels, so warnings stand out. (S)
- Mixed casing: "NAME OF THE GAME" (all caps labels) next to sentence case elsewhere. Pick one. (S)

---

## 7. Audio

- **Music has three moods** (menu, builder, flight). Add **space** (above the air: sparser, lower), **map**, and **arrival** (a short phrase on entering a new world's sphere or landing on a new world). [M] (S–M)
- **A sting for milestones and research** (a short rising chord), and a soft **cash register / coin** for funds. Rewards feel bigger with sound. [M] (S)
- **Engine sound by engine type** (solid crackle, vacuum engine thinner, ion hum, nuclear deep). Check what `eventSounds.ts` does today: it keys on events, the continuous engine sound may be one voice. [L] (S–M)
- **Space silence**: engine sound muffles as the air thins (exists via `airFraction`? check), replaced by a low cabin rumble. [L] (S)
- **UI clicks** on buttons and part placement in the builder (a soft snap sound when a part attaches). [L] (S)

---

## 8. Game shell and settings

- **The New game dialog is taller than a 1280×800 window**: the three Start buttons sat at y ≈ 867 of 800, below the screen edge, and scrolling the page did not reach them (seen in the browser pane). On a MacBook Air at default scaling the window is about 1470×830 inside the browser. Make the dialog scroll, or put the Start buttons at the top/in a fixed footer. [H] (S) **Check this first on the real machine.**
- **The New game dialog puts the mode last.** Choose Career / Science / Sandbox first (three big cards with a one-line description each), then the rules for that mode. Today the "Sandbox only" checkboxes are shown for a career too, and the mode text is buried under nine controls. [M] (S)
- **Presets explained**: "Standard / Relaxed / Hardcore" with what each changes in a small table. [L] (S)
- **Settings**: add "Show hints again" and "Restart the tutorial" if not there; a **controls page with pictures** of the main keys. [L] (S)
- **Pause when the browser tab loses focus** exists; also **autosave on tab close**. (check) [L]
- **Loading old saves**: the probe core is now 1 m wide (2026-11-30), so a stored design with parts on its sides may overlap and fail its load check. Make sure the player gets a clear message and the design opens loose instead of failing. [M] (S)

---

## 9. Balance details (numbers to look at)

| Where | Now | Thought |
|---|---|---|
| Instrument value at Cradle | 0.5–0.9 science a run | Raise for Cradle so a home survey is worth 1–2 early nodes (2.3) |
| Science spread home → Rust | about ×50 | ×10–15 |
| Funds floor after flyby | ₣45k | Lower, or make it a loan (1.1) |
| Sponsorship on floor-paid flights | full | P3 |
| Vacuum Engine node | 60 science | 70 (P1) |
| Probes node | needs reachSpace | needs orbit (P2) |
| Solar Array | 120 W | 200 W (P5) |
| Long Antenna | 8 Gm | 14 Gm or retire (P6) |
| Landed-only milestones at Ember, Vesper, Rust | 100k–150k funds | Add orbit / flyby steps with smaller rewards (1.8) |
| Vesper aerocapture | no corridor | widen with the inflatable shield or thinner upper air (F12) |
| Science mode | no money, no pad limit | add a part-count or pad limit (2.2) |
| Capsule battery | 2 MJ | fine; say so in its card |
| Struts | worst joint 42% | leave, or raise loads (3.3) |

---

## 10. Bugs and rough edges seen (small, worth fixing first)

1. New game dialog: Start buttons below the window at 1280×800 (8).
2. Experiments panel covers event messages (4.1).
3. Upcoming events: "every flight coasts on a closed orbit" while falling in air (4.1).
4. "Lumen transfer" panel while suborbital (4.1).
5. Body panel "Day" label reads as a date (4.1).
6. Main menu tagline and the career intro only mention Lumen (1.4).
7. Tutorial not offered in a career (1.4).
8. Mission control: milestone rows have no "how", and the box shows two rows (1.4).
9. Science list starts with unreachable Rust/Vesper rows (1.6).
10. Locked parts don't name the node to research (1.5).
11. The page reloaded twice during this review while I was in the space center and builder, dropping me back at the main menu: most likely Vite reloading because `src/ui/hud.css` was being edited (it shows as modified in git). Not a game bug, but if it happens without edits, look at it.

---

## 11. Decisions already waiting for you (from the docs)

- Audit proposals P1–P6 and the decisions at the end of `docs/balance-audit.md`.
- A capsule's instrument with no link: stored instead of paid 40% (`handoff.md`, Milestone 9 known limits): keep it, exempt crewed vessels, or give capsules a longer radio.
- Packaging (stay in the browser for now).
- Stale lines in `DESIGN.md` and `design-status.md` (several design-status lines are behind: e.g. "Struts, fairings, cargo bays: not built", "only two bodies, ten parts").

## 12. Suggested order

1. **Quick fixes** (section 10) and the **New game dialog** (8). Small, visible, no balance risk.
2. **Career guidance**: next-goal strip, milestone descriptions, recovery breakdown, research screen states, locked-part node names, the tutorial in a career (1.4–1.7).
3. **Science feel**: Cradle instrument values, crew report, Run all, region on the HUD, science list grouped by body (2.3, 1.6), then re-run the audit tests.
4. **Science mode constraint** (2.2).
5. **Audit proposals** P1, P2, P3, P5, P6.
6. **Contracts and facilities** (1.2, 1.3): the big career milestone.
7. **Transfer planner and aerocapture prediction** (Milestone 12's rest).
8. **Atmosphere polish** (6.2) and **audio** (7) alongside any of the above.

Not looked at this time: a full career played by hand (still the main gap), a planetary transfer by hand, docking by hand, the builder's input since the 2026-11-30 changes, frame rate on the MacBook Air.
