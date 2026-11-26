# Milestone UX: small details from KSP and Spaceflight Simulator

> **APPROVED 2026-11-26 (the user: "add all except part colors and skins, abort key, precision steering, throttle presets, screenshot key, alarms, sharing designs").** The list came from this session's comparison. **Already in the game, so not built again:** chained maneuver nodes ("Add node after"), burn time in the node panel, clicking a body on the map to focus it. The user cannot play-test: every feel value is a starting value; look in the browser after each visible change.

## What gets built, and the defaults chosen without asking

| # | Feature | Default chosen |
|---|---|---|
| 1 | **Part search** | A text box above the parts list; filters by name as you type; empty groups hide. |
| 2 | **Subassemblies** | "Save as subassembly" on a selected part saves it and everything hanging from it (what lifting it carries) into the design library, marked as a subassembly; the library's "Add to rocket" picks it up as a carried piece, as Alt-copy does. |
| 3 | **Library cards** | Each saved design shows a small drawing (its parts' outlines), mass, part count, total vacuum Δv and cost. |
| 4 | **Pre-launch checklist** | The builder's warnings list gains: no parachute; a probe with no power source; first-stage thrust below its weight on Cradle; no engine. Clicking Launch with warnings asks "Launch anyway?". |
| 5 | **Launch clamps** | A side part (Staging node). While a vessel stands on the pad with a clamp it cannot lift off; the stage key releases the clamps (they stay on the pad, removed from the vessel). Auto-staging puts them on the press after the first engines light. |
| 6 | **Action groups** | In the builder's part menu: "Action group: none, 1 to 9". In flight, keys 1–9 (rebindable) act on that group's parts: engines switch on and off, legs deploy or stow, parachutes arm, inflatable shields inflate, lights switch on and off. Stored on the blueprint part (`group`). A docked partner's groups are not used. |
| 7 | **Rename a vessel in flight** | "Rename vessel" in the pause menu and on the command part's menu. |
| 8 | **Sandbox cheats** | Two checkboxes in the new-game dialog, Sandbox only: infinite propellant (tanks never drain) and no crash damage (a touchdown or ground hit never breaks the vessel). Heat already has its slider. Stored in the game's rules. |
| 9 | **Camera modes** | C cycles: Auto (today's view), Chase (the nose always points up the screen) and Free (north up, never rotates). Shown in the HUD. |
| 10 | **Zoom to fit** | H fits the whole vessel on screen (flight and builder). |
| 11 | **Camera shake** | A short, small shake at lift-off and at each stage separation; off under "Reduce flashing" and at the lowest graphics quality. |
| 12 | **Body stats on the map** | Focusing a body shows a panel: radius, surface gravity, air (pressure at the ground, top), day length, sphere of influence, and the Δv budget to orbit and land there from Cradle. |
| 13 | **Markers on the predicted path** | Icons where the path enters the air or hits the ground, with the time to it. |
| 14 | **Δv map** | A screen (from the map and the builder's budget) drawing the Δv budget as a chart: Cradle to orbit, then to each moon and planet, with orbit and landing legs. |
| 15 | **Copy a node** | "Copy node" in the node panel adds the same burn one orbit later. |
| 16 | **Plant a flag** | When landed away from Cradle: "Plant flag" (part menu of the command part, and the landed summary). A flag is drawn on the ground in flight and as a mark on the map. Kept in the world. |
| 17 | **Records** | Kept in the world for the whole game: highest altitude and fastest speed (per body), farthest from Cradle, longest flight, landings per body. A "Records" screen at the space center. |
| 18 | **First-landing card** | On a game's first landing on a body (the existing `firstLanding` event): a card with the body, mission time and distance travelled. |
| 19 | **Lights and day and night** | A Light part (overlay, Utility); on by part menu or action group; drawn as a glow cone, visible at night. The flight view's sky and ground darken on a body's night side (the sun's angle at the vessel), sky colour curve unchanged by day. |
| 20 | **Autosave slots** | Three autosaves in rotation, each shown with its time in Load game. |

## Formats (after the advisor's review)

- **Save format 16, in one step:** rules gain optional `infinitePropellant` and `noCrashDamage` (present only in a sandbox game that turns them on: absent from every preset, so no golden changes); the world gains `flags` (absent: none); a vessel gains `lightsOn` (absent: off). **Records and distance travelled are not in the world** (they would move every golden, and need a warp rule): the app keeps them from the readouts and the flight log, and the save keeps records beside the world, not inside it. Migration from 15 and a fixture of format 15.
- Lights draw no charge. A missing parachute warns only on a crewed capsule. "Launch anyway?" asks only for the new safety warnings, never for loose sections. Copy node is off when the path after the node is not closed. The first-landing lines join the existing landed summary.
- **Blueprint format 4 widened** by `group` (1–9) on a part and `subassembly` on a design, as `overlay` and `inflated` were. Logged.

## Golden and test impact

None expected: every new rule and field is absent or off for existing flights; launch clamps and lights are new parts. `COMPARE_GOLDEN=1` after each sim step.

## Steps (one commit each)

1. Builder: search, checklist, library cards, subassemblies.
2. Camera: modes, zoom to fit, shake.
3. Map: body panel, markers, Δv map, copy node.
4. Autosave slots.
5. Sim and save format 16 (one step): launch clamps, action groups, rename, cheats, flags, lights and night; records and the first-landing lines in the app.
6. Browser look, docs, advisor review.

## Hand checks (from 106)

106. Search the parts list; save a lander as a subassembly and add it to a new rocket. 107. A clamped rocket on the pad: engines at full, then the stage key releases it. 108. Put the landing legs in group 1 and the engines in group 2; press 1 and 2 in flight. 109. Each camera mode, H, the shake at lift-off. 110. Plant a flag on Lumen; see it on the map; check Records. 111. Night on Lumen with a light on.

## Status

- [x] 1. Builder
- [x] 2. Camera
- [x] 3. Map
- [x] 4. Autosave slots
- [x] 5. Sim and save format 16
- [x] 6. Docs

## Built (2026-11-26): what differs from the plan

- **Already there before this milestone:** chained nodes, burn time in the node panel, click-to-focus on the map, and the atmosphere and impact markers on the predicted path (only the time to each was added).
- **Advisor (built-in tool), before the save work:** records and distance travelled stay out of the world (they would move every golden); the cheat rules are present only when on; one format bump for everything saved; "Launch anyway?" only for the new checklist warnings; a missing parachute only warns on a crewed capsule; lights draw no charge; Copy node only on a closed path; the first-landing lines join the landed summary. All followed.
- **Subassemblies** are flagged on the library record, not in the design file, so the design format is unchanged; exporting the library loses the flag (they import as designs). The launchpad's chooser does not list them.
- **Camera mode** shows as a message when C is pressed, not as a HUD line.
- **Launch clamps** leave the vessel when released and are not drawn on the pad afterwards. They weigh nothing. Auto-staging moves every later stage one press on only for a design that carries one.
- **Action groups** act on engines (switch), legs, parachutes (arm), inflatable shields and lights; not on decouplers (the stage key does that). A docked partner's groups are ignored. Keys 1 to 9 (rebindable).
- **Night:** the pad is at dusk when a game starts and in full night for about two of Cradle's six hours, so half of all launches are darker than before (the deepest night dims land and sky by 45%; vessels stay lit). Fades out by 50 km up (or 70% of the air's top). Stars are not brightened.
- **Flags** are planted 8 m beside the vessel, named after it; drawn as a pole and banner in flight and a pennant on the map.
- **Records** (highest and fastest per body, farthest from Cradle, longest flight, landings per body) are kept by the app from the flown vessel each frame and saved beside the world; a game from before has none until it flies again.
- **Autosaves:** the newest three are kept (an old single autosave counts as one).
- **Tests changed (consequences, not balance):** the builder menu's items, the controls table (C, H, 1 to 9), the capsule's flight menu, the starting node's unlocks (the Light), the guard on `assemble(` call sites (the library cards), the storage test (three autosaves), and the format tests' "saves as format 15" → 16. **No golden record changed** (`COMPARE_GOLDEN=1`).
- **Looked at in the browser:** part search, the library card, Chase camera and zoom to fit, the map's body panel and the Δv map, night at the pad, a flag on Rust. **Not looked at:** subassemblies picked up from the library, the Launch anyway? dialog, action groups pressed in flight, the builder's action-group item, a launch clamp on the pad, a light at night, the Records screen, the first-landing lines, the shake, the sandbox checkboxes.
- **Advisor's end review (built-in tool) changed:** a design saved under a subassembly's name no longer overwrites it, and a whole-rocket subassembly is named "<design> assembly"; **a subassembly without a capsule could not be loaded** (the design rule wanted exactly one capsule): pieces now allow none (never two), tested with fake storage; flags are kept through a launch, leaving flight and removing a vessel (tested); the light's glow was 40 m across (its reach in metres, about 1,100 pixels at the default zoom) and is now a halo of fixed size on screen (about 60 pixels; changed by calculation, not looked at); the checklist is worked out once per design, not every frame; a stage of only clamps (or an inflatable shield) now reads "Release clamps" ("Inflate shield") in the HUD's Next stage line. Checked: the cheats hold under physics warp (the one caller of `advanceVessel` passes the game's rules whole).
- **Known limit:** records are not rewound by Revert (a reverted flight's bests and landings stay); a quickload restores them. A subassembly exported with the library imports as a design, and one with no capsule then fails to import.

