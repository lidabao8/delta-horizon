# Look and feel: SFS-style world, KSP + ZTheme-style interface

> **PROPOSAL, waiting for the user.** First written 2026-11-29. **Revised the same day** from the user's two ZTheme screenshots (flight and assembly building), and on the user's instruction to ignore the project's own limits in favor of the best look. See "Project limits this proposal ignores" below. Nothing here is built or approved. Once you pick the phases, each becomes its own `docs/archive/milestone-*.md` plan.

**The request:** the game should *look* as close to Spaceflight Simulator 1 (SFS 1.x, the released game, not SFS 2) as possible, and its *interface* should be as close to Kerbal Space Program with the ZTheme UI mod as possible.

## How the two references split

| Layer | Reference | What it covers |
|---|---|---|
| **The world** (everything PixiJS draws) | SFS 1 | Parts, engines and flames, sky, ground, terrain, launch site, planets, stars, parachutes, explosions, re-entry, the builder's work area |
| **The interface** (everything DOM/CSS draws) | KSP layout, ZTheme skin | Panels, buttons, type, the flight HUD's arrangement, staging, windows, menus, the map's markers, the builder's panels |
| **The seams** | both | **Builder:** the rocket and grid look like SFS, while the part list, staging, tooltips and stats are laid out like KSP's assembly building. **Map:** the planets are drawn SFS-style, but the orbit lines, markers and node handles follow KSP. |

---

## Project limits this proposal ignores

You asked me to set aside the project documents' limits for the sake of the look. These are the ones that would have held back an item below. Each one is still in `CLAUDE.md` or `docs/decisions.md` until you approve a phase. Then I would update those files and log the change in `docs/decisions.md`, as the workflow asks.

| # | Limit (where it is written) | What the proposal does instead | Items |
|---|---|---|---|
| L1 | **Only part sprites may be image files** (`CLAUDE.md` Stack; `decisions.md` 2026-11-14) | Image files for ground and planet textures, terrain, clouds, the launch site, backdrops, UI icons, panel textures and hazard stripes | B1–B5, A1.4, A5 |
| L2 | **No asset files beyond part sprites**, so no font file (same) | One or two bundled web fonts for the KSP-like type and the odometer digits | A1.2, A2.3 |
| L3 | **Effects drawn as translucent bands, not shaders**; a 2 ms effects budget (`milestone-6.md` 6a, "Budget") | WebGL shaders and Pixi filters: glow and bloom on flames and re-entry, atmosphere scattering, soft shadows, and lighting from the real sun direction | B1.1, B2, B4 |
| L4 | **Particle cap 120 / 60 / 0** (`milestone-6.md` 6d) | A cap of about 600 at High for SFS-style smoke columns and launch clouds, with real-machine measurement | B2.2 |
| L5 | **Debris removed at 5 km; goldens unchanged** (the open debris decision, `decisions.md` 2026-11-20; `milestone-6b.md`) | Dropped stages persist, tumble and crash visibly. Six golden records and two balance checks are re-recorded | B2.5 |
| L6 | **Smooth spherical bodies; "rovers and terrain" deferred** (`decisions.md:187`) | Real terrain: hills, mountains and craters that you see and land on. Contact code and goldens change | B3.4 |
| L7 | **Golden records only re-recorded "when a change to flight is meant"** (`CLAUDE.md` Commands, Testing) | Re-record them where L5, L6 and B1.3 move them | L5, L6, B1.3 |
| L8 | **Stay in scope; build only the current milestone; milestone order in `roadmap.md`** (`CLAUDE.md` Workflow) | This whole proposal is out of the roadmap's order | all |
| L9 | **No crew until Milestone 13** (`CLAUDE.md` scope; `roadmap.md`) | Crew portraits in the bottom-right corner, as in your screenshot. This needs at least a "who is aboard" list per capsule: a small, early piece of Milestone 13 | A2.13 |
| L10 | **One generic propellant** (`CLAUDE.md` design decisions) | *Not ignored.* The KSP resource window shows Liquid Fuel/Oxidizer because KSP has both. Splitting ours would change gameplay, not looks. Ours shows Propellant, Charge, Ablator (shield) and any other quantity that exists. Say if you want it split anyway | A2.7 |
| L11 | **No wings, fins or lift** (`CLAUDE.md`) | *Not ignored*: it is gameplay, not looks | — |

**Limits I kept, and why:**
- **The sim/render separation and determinism** (`CLAUDE.md` Architecture). These are about code, not looks, and keeping them costs nothing visually.
- **Save migrations.** Every format bump still gets a migration and an old-version fixture, so your saves keep loading.
- **Readouts must match the sim** ("the numbers are the gameplay"). This is not a limit on looks.
- **One limit that isn't in the project documents, and is mine:** I won't copy art, icons, fonts, textures or logos from SFS, KSP or ZTheme, or recreate them pixel for pixel. Everything is our own art in that style. ZTheme is GPL v3, and its README asks that it not be fed into AI tools. KSP's assets are proprietary. So the items below describe traits you can see in your screenshots: colors, layout, shapes and proportions. They are drawn fresh.

Key: **Sim** = touches simulation, golden records or the save format. **Size** = S (an hour or two), M (a session), L (more than a session).

---

## What your ZTheme screenshots show (the target traits)

- **Panels:** near-black charcoal (about `#1b1d21`, slightly translucent), square corners, no visible border. Thin, slightly lighter separators between rows.
- **Window title bars:** a **deep crimson** bar (about `#8c1c1c`) with bold white text. A `#` icon and a **pin** icon sit on its right (part windows).
- **Section headers:** a small ▶/▼ triangle and bold white text that folds the section.
- **Action buttons:** a **bright blue rectangle** (about `#2c9cf0`) as the left part of each row, with the label in white text beside it.
- **Sliders and bars:** **green** fills (about `#4caf3a`) with the value in white at the right end. Resource bars show "7265 / 7450" in the bar, plus a rate in brackets.
- **Steppers:** small blue − and + buttons around a value, with an orange end button (Flow Priority).
- **Headings and highlights:** **yellow** titles (window names, "Cost: 200.00", "[RMB] More Info"), **orange** sub-headings ("Vessel Situation", "Craft Stats"), and **orange chips** for Δv per stage ("442m/s").
- **Hazard stripes:** orange-and-black diagonal bands frame the Δv total, the funds counter and the RESET button.
- **Odometers:** white digits on black wheels for altitude ("008685 K"), funds ("2,433,138"), the stage counter ("010") and the Δv total.
- **Top bar (builder):** a search field and filter buttons in **cyan**, the design name in **orange/yellow** in the middle, and colored square buttons on the right: cyan (new), yellow/blue (load/save), green (launch) and red (exit).
- **App toolbar:** square icon buttons in a column on the right edge (flight) or a row along the bottom right (builder), in mixed bright colors.
- **Staging stack:** each stage is a row of square gray part icons with the stage number and pause bars ("‖ 4"). To its left sits a compact stats block (ISP, Thrust, TWR, Burn) and an orange Δv chip.
- **Navball cluster:** a round ball at the bottom center. The speed mode ("Orbit") and value sit above it, flanked by round **RCS** and **SAS** toggles (SAS glows green). The throttle arc and labels are on its left, a "HDG 309°" heading box below it, and small SAS mode icons on its left.
- **Bottom left (flight):** the stage counter odometer, and **ROLL / PITCH / YAW** input bars with tick marks.
- **Top left (flight):** warp chevrons in yellow, orange and red, the word "WARP", signal and comm icons, and a "T+ 0y, 2d, 04:51:01" box with a "MET" tab.
- **Top center (flight):** the altitude odometer, an **ATMOSPHERE** tick gauge under it, and a small round **vertical-speed** dial beside it.
- **Dialogs** (science report): green title text, yellow-green body text, and big square icon buttons (green ↓ keep, blue ↑ transmit) on the right.
- **Tooltips** (part hover): yellow-green title, a part image at the top left, stats in light blue on the right, then the manufacturer, a description, and the cost in yellow at the bottom.
- **Type:** a small, clean sans at about 11–12 px, dense rows.

---

## Part A: the interface (KSP layout, ZTheme skin)

### A1. Theme and building blocks (first: every later item uses them)

| # | Change | Now | Sim | Size |
|---|---|---|---|---|
| A1.1 | **ZTheme design tokens** from the traits above: charcoal panels, square corners, no blur, crimson title bars, blue action buttons, green bars, yellow and orange headings, cyan/green/red top-bar buttons, orange Δv chips. A **dense** spacing scale (rows about 18 px). | `src/ui/base.css` tokens: translucent, `backdrop-filter: blur`, 0.5rem radius, roomy padding (`hud.css` `.hud-panel`), blue accent only | no | S |
| A1.2 | **Type**: one bundled UI font (a clean, open-licence sans close to KSP's in weight and width) at about 11–12 px, plus a bold digit font for odometers. Breaks L2. | `system-ui` (`base.css:21`) | no | S |
| A1.3 | **The window frame**: a crimson title bar, `#` and pin buttons, close ×, drag, foldable ▶ sections, several open and pinned at once, positions remembered. Part menus, app windows and dialogs all use it. | Each panel styled on its own (`powerPanel.ts`, `experimentPanel.ts`, `pumpPanel.ts`, `nodePanel.ts`, `upcomingPanel.ts`, `engineerPanel.ts`, `bodyPanel.ts`) | no | M |
| A1.4 | **Controls kit**: blue action button rows, green slider bars with the value inside, −/+ steppers, segmented toggles (Sea Level / Altitude / Vacuum), checkboxes, resource bars with "now / max (rate)". | Plain buttons and gauges | no | M |
| A1.5 | **Our own icon set** (SVG): part kinds for staging, app toolbar buttons, SAS modes, map filters, warp chevrons, signal strength, and builder categories. Bright and two-tone, as in the screenshots, but drawn by us. | Few glyphs; mostly text | no | M–L |
| A1.6 | **Hazard-stripe and odometer components**: orange/black diagonal frames and rolling-digit counters. | — | no | S |
| A1.7 | **Tooltips** in the ZTheme style (yellow title, blue stats), with key hints. | `title` attributes | no | S |
| A1.8 | Keep the **color-safe palette**, **UI scale** and **rebindable keys** working through all of it. The color-safe set needs its own versions of crimson, green and orange. | `[data-palette='safe']`, `--ui-scale` | no | in every step |

### A2. Flight HUD (layout as in your first screenshot)

| # | Change | Now | Sim | Size |
|---|---|---|---|---|
| A2.1 | **Staging stack down the left edge.** One row per stage: part icons with propellant, heat and charge bars inside, the stage number with ‖ bars, and a stats block (ISP, Thrust, TWR, Burn) with an orange Δv chip. The current stage is highlighted, stages fold, and you can drag parts between stages in flight. | Only a "Next stage" line (`hud/flightHud.ts:236`). The data exists (`vessel/staging.ts`, `deltaV.ts`). | no | L |
| A2.2 | **Bottom-left block**: hazard-striped **total Δv**, the **STAGE odometer**, and **input bars with tick marks** like ROLL / PITCH / YAW. In 2D there is one turn axis plus RCS translate, so the bars are TURN, TRANSLATE X and TRANSLATE Y. | — | no | S |
| A2.3 | **Top center**: the **altitude odometer** (with a k/M unit), the **ATMOSPHERE** tick gauge under it, and a round **vertical-speed dial** beside it. | Altitude in the left column; `atmosphereBar.ts` elsewhere | no | M |
| A2.4 | **Top left**: colored **warp chevrons** with "WARP", signal and comm icons, then the **"T+ … / MET" box**. The date and "Warp to" (Ap, Pe, SOI, node) go in a dropdown under it. | `hud-clock` + `warpIndicator.ts` | no | S |
| A2.5 | **Navball cluster, bottom center.** Draw the 2D dial as a ball: blue sky and brown ground with shading, a degree ring, prograde, retrograde, radial, node and target markers in KSP colors, and a nose "W" marker. Above it, the speed mode (click: Orbit/Surface/Target) and value between the **round RCS and SAS toggles**. On its left, the **throttle arc** with tick marks and the small SAS mode icons. Under it, an **"HDG 309°"** box. | Flat SVG dial (`hud/attitudeIndicator.ts`), speed under it, SAS icons on the left (`sasMenu.ts`), throttle a bar on the right | no | M |
| A2.6 | **App toolbar on the right edge**: a column of square icon buttons opening the windows (Engineer/Flight data, Resources, Power, Science, Pumps, Upcoming, Comms, Action groups, Records, Settings). | Keys and scattered buttons | no | M |
| A2.7 | **Resources window, top right**, as in the screenshot: a checkbox, name, green bar with "now / max (rate)" per resource, and a "Stage view" toggle. | Propellant gauge in the right column; charge in `powerPanel.ts` | no | S |
| A2.8 | **The two readout columns go away.** Their numbers move into a **Flight data** window (A2.6) and into the staging stack. Nothing is lost: the window is open by default and on a key. | `flightHud.ts:205`, `:236` | no | S |
| A2.9 | **Part windows** (right-click a part): a crimson title, `#` and pin, foldable "Part" / "Control" / "Communication" sections, blue action rows, green bars for each stored quantity, and the steppers. Several can be pinned. | `partMenu.ts`: one plain menu | no | M |
| A2.10 | **Science dialog** like the crew report: green title, yellow-green text, data size, recovery and transmit value, and big square keep/transmit/discard buttons. | `experimentPanel.ts` | no | S |
| A2.11 | **Maneuver box** beside the navball: node Δv, burn time and time to the burn, with a bar that drains during the burn. | `nodePanel.ts` | no | S |
| A2.12 | **Screen messages**: centered, upper-third, yellow text with a soft shadow and no box, fading after a few seconds. | `eventMessages.ts`, `messages.ts` | no | S |
| A2.13 | **Crew portraits**, bottom right: framed portraits with names, our own drawn astronaut faces. Needs a simple "who is aboard" (breaks L9). Until then the panel shows the probe or capsule's name. | — | **yes**: a crew list in the save, so a format bump | M |
| A2.14 | **Hints** in the window frame, never over the navball or staging stack. | `guide.ts` | no | S |
| A2.15 | **Dev panel** restyled to match. | `devMenu.ts` | no | S |

### A3. Map and tracking station (KSP conventions)

| # | Change | Now | Sim | Size |
|---|---|---|---|---|
| A3.1 | **Orbit lines**: a distinct color per patch, the planned orbit in its own color, other vessels dimmer, and a fade along the line. | `mapView.ts` ~467 | no | M |
| A3.2 | **Event icons** (Ap, Pe, SOI entry/exit, impact, atmosphere entry, closest approach) in KSP's style. The label shows on hover, and a click pins it. | Always-on text labels (`mapView.ts` ~580) | no | M |
| A3.3 | **Node handles** in KSP colors (prograde/retrograde green, radial cyan), a center you drag along the orbit, and a Δv label. | Four handles (`mapView.ts` ~421) | no | S |
| A3.4 | **Encounter and closest-approach pairs** for a target, with the distance. | Upcoming list only | no | M |
| A3.5 | **Filter buttons**: debris, probes, relays, flags, comms, SOI rings. | Comms toggle | no | S |
| A3.6 | **Tracking station**: a vessel list on the left with type-icon filters and the map filling the rest. Fly, Recover and Terminate buttons in green, orange and red. | `trackingPanel.ts` | no | M |
| A3.7 | **Body info** as a knowledge-base side window. | `bodyPanel.ts`, `bodyFacts.ts`, `deltaVMap.ts` | no | S |

### A4. Builder panels (KSP layout, your second screenshot)

| # | Change | Now | Sim | Size |
|---|---|---|---|---|
| A4.1 | **Parts list on the left**: a **column of category icon tabs** down the edge, the search field above, and a tile grid with sortable column heads (Name, Mass, Cost, Size). Tiles are dark gray squares with a "+" corner and a part image. | Right side, headed sections (`builderPanel.ts`, `paletteGroups.ts`) | no | M |
| A4.2 | **Part tooltip card** (A1.7) with a large part image, stats on the right, maker, description, and cost in yellow. Right-click pins it ("[RMB] More Info"). | Name only | no | M |
| A4.3 | **Top bar**: search and filter buttons (cyan) on the left, the design name in the middle (orange), and **New (cyan), Load (yellow), Save (blue), Launch (green), Exit (red)** square buttons on the right. Undo and Redo. | In the right panel | no | S |
| A4.4 | **Staging stack on the right** with per-stage ISP, Thrust, TWR and Burn and an orange Δv chip, drag-between-stages, and the hazard-striped Δv total with a red **RESET** at the bottom. | `builderPanel.ts:317` rows; `engineerPanel.ts` separate | no | M |
| A4.5 | **Bottom-left**: the hazard-striped **funds odometer** (career) or "Sandbox", the warnings icons (yellow ⚠ count), and the symmetry/snap round buttons. | Mirror toggle in panel | no | S |
| A4.6 | **Engineer's Report window**: orange "Craft Stats" (parts, mass, size) and a "Design checklist" with severity filters, drawn from our pre-launch checklist. | Checklist (Milestone UX) | no | S |
| A4.7 | **Δv Tools window**: choose body, Sea Level / Altitude / Vacuum, altitude, and which per-stage values show (Δv, ISP, Thrust, TWR, Start/End Mass, Burn Time). | Engineer panel | no | M |
| A4.8 | **App toolbar along the bottom right** (same buttons as flight, where they apply). | — | no | S |
| A4.9 | **Load dialog** with a thumbnail, part count, cost, stages, Δv, and a subassemblies tab. | `libraryDialog.ts`, `designCard.ts` | no | S |

### A5. Menus and scenes

| # | Change | Now | Sim | Size |
|---|---|---|---|---|
| A5.1 | **Main menu** over a live scene (a rocket orbiting Cradle at dawn, drawn by the game) with a short list of plain text buttons, KSP-style. | Centered panel (`mainMenu.ts`) | no | M |
| A5.2 | **Space center as a painted side-view panorama** in the SFS world style: hangar, pad, tracking dish, research lab, mission control and a records hall. Buildings light up and name themselves on hover. A top bar shows funds and science odometers, with the app toolbar at the bottom right. Uses image art (L1). | Card grid (`spaceCentre.ts`) | no | L |
| A5.3 | **Pause menu**, **settings** (tabs: General, Graphics, Audio, Controls), **records**, **flight report** and **landed screen**, all in the window frame. | `pauseMenu.ts`, `settingsScreen.ts`, `recordsScreen.ts`, `flightReport.ts`, `flightSummary.ts` | no | M |
| A5.4 | **Research** as a node graph with lines, part icons in each node, a side window for the selected node, and a green unlock button. | `careerScreens.ts` | no | L |
| A5.5 | **Mission control** as a contracts-style list (offered / active / done) with rewards in yellow. | `careerScreens.ts` | no | M |
| A5.6 | **Fades** between scenes and **UI sounds** on clicks and toggles (synthesized, so the audio rule is not even needed). | Instant cut | no | S |

---

## Part B: the world (SFS 1 look)

### B1. Parts

| # | Change | Now | Sim | Size |
|---|---|---|---|---|
| B1.1 | **The SFS part look**: clean flat colors with a crisp **dark outline** and surface detail (panel seams, rivet rows, darker rims), lit by **dynamic lighting** (see "Part lighting" below). | Five translucent bands (`flightView/shading.ts`), no outline, fixed light | no | L |
| B1.2 | **Image art for every part**, made at high resolution (2× or 4× for zoom) by our generator, or hand-made by you. Builder and flight share it. | 7 sprites (`public/sprites/`) | no | L |
| B1.3 | **Tank colors and patterns** chosen per part in the builder (SFS 1.5 lets you pick a tank's color and texture). | One tank color (`render/palette.ts`) | **yes**: a blueprint field, design and save format bumps, migrations | M |
| B1.4 | **Engines**: chunky dark bells with lighter rim bands and visible pumps; a hot glow inside the bell while firing; each form distinct. | `flightView/engineGraphic.ts` | no | M |
| B1.5 | **Capsule, probe, nose cone, fairing** with windows, hatch lines, heat-shield base and seams. | `vesselGraphic.ts`, `capsule.png` | no | S |
| B1.6 | **Animated parts**: legs swing out; a parachute opens as a streamer, then a full striped dome with cords that sways; solar panels unfold; fairing halves peel away and tumble. | `legs.ts`, `parachute.ts` | no | M |

### Part lighting (added 2026-11-29 at the user's request)

- **Dynamic, not painted.** Parts and part sprites carry only colours and surface detail (seams, rivets, bands, grain, outlines). No light or shade is painted into them.
- **A WebGL shader lights every pixel** of a vessel. For each pixel it finds the part under it from that part's real geometry: a cylinder, a cone or frustum, a bell (three frusta), an ogive (three frusta), a capsule frustum. It rebuilds the 3D surface normal there and shades it with ambient + diffuse + a small specular highlight, from the **actual direction of the star**.
- **Continuous.** The light is set every frame in the vessel's own frame, so turning the vessel, orbiting, or the star moving across the sky changes which side is lit.
- **Shadow of a planet.** When the sim's sunlight test says the vessel is in a body's shadow, only the ambient light remains (eased over about half a second).
- **Same in builder and flight.** The builder, its ghost and loose parts, and the parts list's pictures use the same filter with a fixed light from the upper left.
- **What it does not do: cast shadows.** Dynamic surface lighting lights each surface by its own orientation only. Parts do **not** cast shadows on each other (a booster does not darken the core beside it), and nothing self-shadows. The planet's shadow is one lit/unlit factor for the whole vessel, not a shadow edge moving across it. **Cast shadows between parts are a separate, optional feature and are not included** in this milestone.

### B2. Flames and effects

| # | Change | Now | Sim | Size |
|---|---|---|---|---|
| B2.1 | **SFS-style flame**: a long tapered flame with a near-white core and a yellow-orange body, **bloom** around it (shader, L3), length set by throttle, widening and fading with altitude. | `flightView/plume.ts` | no | M |
| B2.2 | **Smoke columns** that linger near the ground and drift with the rotating air, and a **launch cloud** that spreads along the pad (cap about 600 at High, L4). | Cap 120/60/0 (`effects/particles.ts`) | no | M |
| B2.3 | **Re-entry**: a glowing shock shell on the leading side, flame streaks behind, and sparks, with **bloom**. | `heatLook` in `vesselGraphic.ts` | no | M |
| B2.4 | **Explosions**: a fireball with bloom, a dark rising smoke column, tumbling fragments and a brief screen flash (none under reduced flashing). | `flightView/explosions.ts` | no | M |
| B2.5 | **Debris persists**: dropped stages tumble, fall and crash where they land (L5). | Removed at 5 km with a burst | **yes**: six goldens and two balance checks re-recorded | M |
| B2.6 | **RCS puffs** larger and whiter; **heat haze** behind engines on the pad (shader). | `effects/emitters.ts` | no | S |
| B2.7 | **Scorch marks** on the pad and ground after burns and crashes. | — | no | S |

### B3. Sky, ground, terrain and launch site

| # | Change | Now | Sim | Size |
|---|---|---|---|---|
| B3.1 | **SFS-like sky**: a saturated blue near the ground through deep blue to black, a **scattering shader** that warms the horizon at dawn and dusk, and stars fading in only as the sky darkens. | `render/skyColour.ts`, `flightView/sky.ts` | no | M |
| B3.2 | **Textured ground** (images, L1): grass and soil layers on Cradle, regolith on the moons, red sand on Rust, scorched rock on Ember, yellow-haze ground on Vesper. It scrolls with the surface so speed shows. | Flat colored arc (`flightView/ground.ts`) | no | M |
| B3.3 | **Parallax backdrop**: distant mountain silhouettes in two or three layers behind the pad. | Flat horizon | no | M |
| B3.4 | **Real terrain** (L6): a height profile per body (hills on Cradle, craters and ridges on Lumen and Pip, dunes on Rust). Landing on a slope tips you over. | Smooth sphere | **yes**: contact, landing, collision, goldens re-recorded (L7) | L |
| B3.5 | **Launch site**: a concrete pad with a flame trench, a tall lattice tower with a swing arm that pulls back at launch, floodlights, and the hangar and buildings from the space center panorama. | Slab and pole (`ground.ts`) | no | M |
| B3.6 | **Clouds** on Cradle (and haze on Vesper): one or two drifting layers you climb through, which cast a faint shade on the ground. | — | no | M |
| B3.7 | **Water** on Cradle as a drawn sea surface with a shoreline. It is drawing only: oceans as physics were removed, so landing on "sea" behaves like ground unless you also want water physics. | — | no (drawing) | M |

### B4. Planets and space

| # | Change | Now | Sim | Size |
|---|---|---|---|---|
| B4.1 | **Textured planets** in flight and on the map: continents and clouds on Cradle, craters on Lumen, Pip, Flint and Ash, bands on Vesper, dust on Rust. The lit side and night side come from the real sun direction, with an **atmosphere scattering halo** (shader). | Shaded balls (`mapView.ts` ~507) | no | L |
| B4.2 | **Seamless zoom** in flight from the rocket out to the whole planet, with terrain resolving as you come down. | `render/camera.ts` | no | M |
| B4.3 | **Space backdrop**: our own star field image with a faint galaxy band and nebula tint, plus the three parallax dot layers on top. | `flightView/stars.ts` (dots) | no | S |
| B4.4 | **Halcyon**: a glowing disc with a corona and a lens flare when on screen. | — | no | S |
| B4.5 | **Planet shadow**: the rocket dims as it passes into a body's shadow (the sim already knows shadow for charge). | Night on the ground only | no | S |

### B5. Builder work area (SFS)

| # | Change | Now | Sim | Size |
|---|---|---|---|---|
| B5.1 | **SFS build area**: a lighter blueprint-blue background, a fine grid and a bold major grid, with the pad shown under the rocket. | Near-black, gray grid (`render/builderView/builderView.ts`) | no | S |
| B5.2 | **Selection look**: a bright outline on the picked part, join points that flash while dragging, a faded ghost for parts that join nothing, and a red tint on a refused drop. | Partly there | no | S |
| B5.3 | **The same art in builder and flight** (from B1.2). | Mostly | no | — |

---

## Suggested order (phases)

1. **Theme and building blocks** (A1). Every screen gets the ZTheme feel at once.
2. **Flight HUD** (A2.1–A2.12, A2.14). The biggest step toward "KSP + ZTheme".
3. **Part art** (B1.1, B1.2, B1.4, B1.5, B5). The biggest step toward "SFS".
4. **Builder panels** (A4).
5. **World drawing** (B3.1–B3.3, B3.5–B3.7, B4).
6. **Effects** (B2.1–B2.4, B2.6, B2.7, B1.6).
7. **Map and tracking** (A3).
8. **Menus and scenes** (A5).
9. **The items that change the sim or saves**, each with its own plan and the advisor: debris (B2.5), tank colors (B1.3), crew list for portraits (A2.13), terrain (B3.4).

## Decisions for you

1. **Approve setting the limits aside** (L1–L9). For each phase you approve, I update `CLAUDE.md` and log the change in `docs/decisions.md`.
2. **Propellant**: keep one propellant (L10, my recommendation, since it's gameplay), or split it into fuel/oxidizer to match KSP's resource window.
3. **Art source** for textures and backdrops: generated by our scripts (consistent, no licence questions), or your own images.
4. **Which phases, and in what order.**
