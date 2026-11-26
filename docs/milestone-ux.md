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

- [ ] 1. Builder
- [ ] 2. Camera
- [ ] 3. Map
- [ ] 4. Autosave slots
- [ ] 5. Sim and save format 16
- [ ] 6. Docs
