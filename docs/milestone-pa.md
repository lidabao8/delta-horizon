# Milestone PA: Part art (every part redrawn as one polished set)

> **Approved and built 2026-11-30** (the user: "approve and implement everything"; Q1 vector for everything, Q2 polish today's parts, engines made into distinct forms). Drawing only: nothing under `src/sim/` changes, no part size, mass or shape used by the sim changes, no golden record is touched. Three questions for the user are at the end (Q1 to Q3).

**Goal:** every visible part looks like it belongs to one family: clean SFS-style side views with strong silhouettes, light hulls, dark metal, crisp accent stripes and a layer of fine detail (seams, rivet rows, flanges, hatches, pipes, small hardware) that shows up when you zoom in and drops out when you zoom out. The designs are our own, in SFS's general style; no other game's sprites are traced or copied.

## Where things stand (seen in the builder and in flight, 2026-11-30)

- **Three ways of drawing coexist.** PNG sprites (tank top, middle, bottom; decoupler), the vector `drawPart` chain in `render/flightView/vesselGraphic.ts` (most parts), and the projected-solid helpers in `render/flightView/machinery.ts` (heat shield, reaction wheel, RTG, reactor, batteries, antennas, dishes). They differ in detail level and in how they handle colour.
- **Detail is uneven.** The reaction wheel, reactor, heat shield, engines and capsule have real detail. The parachute and drogue (orange boxes), radial decoupler, strut, nose cone, fairing, adapter, docking ports, RCS block and radiator are close to plain shapes. The tank is a white cylinder with grey rings.
- **Scale at which parts are seen.** Builder: about 80 px per metre. Flight, zoomed in: about 10 px per metre. Flight default: about 3 px per metre. Detail drawn at builder scale turns to noise in flight unless it is gated by zoom.
- **Shading is the shader's job.** `render/partLighting.ts` lights every part from its true solid of revolution. Art is flat colour (albedo) plus detail; nothing paints gradients (the capsule's side shadow is the one exception on record, and it is to be removed in this milestone, see A3).

## Rules

1. **Projection.** Pure side view, as today (`machinery.ts` `TILT = 0`): a part keeps its side-view cross-section. Surface features (bands, bolts, fins, spokes, pipes) sit at their true angle round the solid (`x = r·sin θ`), so they bunch toward the edges like on a real cylinder. No ellipses for rings, no top faces.
2. **Flat albedo.** Colours only; the lighting shader adds round shading and the sun. Dark lines are colour, not outlines: **no black outlines** (user rule, 2026-11-30). Shading bands stay vertical only, no end shadows (user rule).
3. **One palette.** All part colours come from named tokens in `render/palette.ts` (new ones below); no inline hex in part art. Tokens:
   - hull: `hullWhite`, `hullGrey`, `hullSeam` (a little darker than the hull, for seams);
   - metal: `metalLight`, `metalMid`, `metalDark`, `bolt`;
   - engines: `bellDark`, `bellRing`, `lipHot` (copper), `lipLight`;
   - accents: `accentOrange`, `accentAmber`, `hazardBlack`, `foilGold`, `foilGoldDark`, `glass`, `glassGlint`, `solarCell`, `solarGrid`, `radiatorPanel`;
   - fabric: `chuteRed`, `chuteWhite`, `packCanvas`.
   Tank skins (`tankSkins.ts`) keep their swatches and use `hullSeam` relative to the chosen skin.
4. **Detail vocabulary** (the kit, `render/parts/kit.ts`): seam (horizontal panel line), stringers (vertical ribs spaced by angle), rivet row (studs round a ring), flange and lip (a joint ring slightly wider than the body), band (painted stripe), hatch (rounded rectangle with hinge and handle), window (glass with a glint), grille or vent (short slots), pipe and elbow, valve, small box (avionics, junction), bolt ring, hazard chevrons, decal stripe. Every size in metres, scaled by the part's diameter so a 0.5 m and a 5 m tank look alike.
5. **Joints read.** Every stackable part has a flange or lip at each attach face in `metalMid`, so stacks read as separate parts with a visible join (SFS's strongest cue).
6. **Level of detail.** Each kit feature has a tier, chosen from the screen size of one metre (`pxPerM`):
   - **Tier 0, always:** silhouette, main colour areas, accent bands thicker than 2 px;
   - **Tier 1, `pxPerM` ≥ 8:** seams, flanges, stringers, hatches, windows, pipes;
   - **Tier 2, `pxPerM` ≥ 30:** rivets, bolts, grilles, small boxes, decals, valve handles.
   A feature thinner than 1 px at the current zoom is left out rather than drawn as a smear. A vessel is redrawn only when its tier changes (or when it changes), so zooming does not redraw every frame. Builder and parts list thumbnails draw at tier 2.
7. **Silhouette and lighting stay paired.** A change to a part's outline changes its `LitShape` in `partLighting.ts` in the same step, and a test checks the outline and the lit shape agree at the part's ends and widest point. A part adds no lit shapes beyond what it uses today (cap `MAX_SHAPES = 96`) unless the crowd scenario still runs at 60 fps.
8. **Builder and flight draw the same art** (user rule). The one known difference stays: the shroud stands behind the engine in the builder and is opaque over it in flight.
9. **States are part of the design.** Each part is designed with all its states: folded and deployed legs, packed and open chutes, folded and extended arrays, radiators and dish, gimbal swing, inflated shield, heat tint, turned end for end and lying on its side (vector art handles these; sprites did not).
10. **Budget.** The whole starter rocket at tier 2 draws within 2 ms on the reference machine; the `crowd` scenario at tier 1 keeps 60 fps. Measured with the DEV panel's draw time.

## The parts (43 visible; the hidden engine-g, launch-clamp, light and fuel-cell are left as they are)

| Family | Parts | Today | Target (SFS style, our own design) |
|---|---|---|---|
| **A. Command and nose** | capsule, probe-core, nose-cone, fairing, adapter | capsule and probe detailed today; cone, fairing and adapter plain | Capsule: panel seams, hatch with handle, two windows with glints, RCS ports, a thicker shield lip, docking ring at the top. Probe: foil with crinkle seams, top plate with antenna stub and status light. Nose cone: ogive with seam lines and a tip cap. Fairing: two halves with a split line, stringers and a base ring. Adapter: conical skirt with stringers and flanges top and bottom. |
| **B. Tanks and structure** | tank (all skins and sizes), decoupler, radial-decoupler, strut, docking-port, side-docking-port | tank and decoupler are PNGs; the rest plain | Tank: domed-cap lip rings, 2–3 seams depending on length, stringers, a small feed line and a skin stripe; same look at every size from vector. Decoupler: kept as approved (Q2). Radial decoupler: a clamp block with pyro bolts and a hazard stripe. Strut: tube with end clamps. Docking ports: a flanged collar, guide petals in profile and a soft-capture ring in `glass` teal. |
| **C. Engines** | engine-a, engine-v, engine-l, engine-h, engine-n, engine-ion, engine-rj, solid-motor | redrawn today in eight forms | Polish to the kit (Q2): mount plate with bolt ring, pump and pipes with elbows and valves at tier 2, bell stiffener rings, a copper hot lip. Solid motor: casing segments with bolt joints, a hazard band, nozzle with a throat ring. |
| **D. Recovery and landing** | parachute, drogue-chute, landing-leg, heat-shield, inflatable-shield | chutes are orange boxes; legs simple; shields detailed | Chute packs: a short drum with a canvas cover, strap lines and a cap (drogue smaller, striped). Open canopies: gored canopy with alternating `chuteRed` and `chuteWhite` panels and rigging lines. Leg: piston strut with a shiny rod, housing with bolts, a pad with a rim. Inflatable shield: folded ring when stowed, ribbed toroid profile when inflated. |
| **E. Control** | reaction-wheel, rcs-block | wheel detailed; RCS plain | Reaction wheel: polish. RCS block: a quad with four nozzle cones at their true angles, a base plate and a feed pipe; firing jets unchanged. |
| **F. Science** | thermometer, barometer, magnetometer, seismometer | each has its own drawing (today) | Polish to the kit: mounting foot, small housing with screws, a label band in the instrument's colour. |
| **G. Power** | battery-pack, battery-cell, solar-cells, solar-array, solar-array-large, rtg, reactor, radiator | most detailed today; radiator plain | Arrays: hinge blocks, frame, cell grid with bus lines at tier 1, a boom; folded state shows stacked panels with edge frames. Radiator: panels with coolant tubes and a manifold. Others: polish. |
| **H. Comms** | whip-antenna, long-antenna, dish-antenna, relay-dish, small-relay | redrawn today | Polish: feed horn and struts on the dishes, mast joints, cable runs at tier 2. |

## Steps

| # | Step | Done when |
|---|---|---|
| A0 | **Part gallery** (dev only): a page opened from the DEV panel that draws every visible part in every state on a neutral backdrop, side by side at 3, 10 and 80 px per metre, under the builder light and a flight sun; plus the starter rocket. Used for every review round below. | Every part appears; screenshots go to the user |
| A1 | **Style guide in code**: the palette tokens, `render/parts/kit.ts` (rule 4) with its LOD gate (rule 6), and a test that each kit feature leaves out what is under 1 px | Tests pass; the gallery shows a kit sheet of every feature at three zooms |
| A2 | **Split the drawing** into `render/parts/` (one file per family A to H, plus `kit.ts`), dispatched from `drawPart`; `drawOverlay`, the thumbnails, `parachute.ts`, `legs.ts` and the folding wings use the same functions. No visual change. | Gallery before and after match by eye; typecheck passes |
| A3 | **Sample round, for sign-off:** capsule, tank (three lengths, two skins) and Engine A redrawn to the rules, in flight and in the builder. The capsule's painted side shadow goes. | **The user approves the look**, or asks for changes, before the rest is drawn |
| A4 | Family A (command and nose) | Gallery checked; lit shapes test passes |
| A5 | Family B (tanks and structure); the tank and decoupler PNGs retired if Q1 says vector | Same |
| A6 | Family C (engines) | Same; gimbal swing still drawn |
| A7 | Family D (recovery and landing), with open canopies and leg deployment | Same; legs and chutes seen deploying in flight |
| A8 | Families E and F (control, science) | Same |
| A9 | Families G and H (power, comms), with folding and unfolding | Same; arrays, radiators and dish seen unfolding |
| A10 | **Whole-set pass:** heat tint, turned and sideways parts, docked pairs, debris, explosions' broken parts, palette thumbnails, a light and a dark backdrop; budget measured (rule 10) | Hand checks below done; draw times recorded here |

Each step is committed on its own after the user has seen its gallery screenshots.

## Tests

Drawing only, so no golden records and no full-suite runs (the user's rule of 2026-11-30). New, small tests only: the kit's LOD gate; a part's outline and its `LitShape` agree (rule 7); every visible part draws something at each tier and stays inside its part's box (a recording pen); `spriteData.test.ts` only while sprites remain. `npm run typecheck` and `npm run build` before each commit.

## Hand checks

1. The gallery at all three zooms, part by part, in both lights.
2. The starter rocket in the builder, on the pad, in ascent with smoke, and in orbit in sunlight and in shadow.
3. Side parts and boosters (`side-parts`), docked pairs (`docked-pair`), legs (`lumen-legs`), arrays and relays (`relay-pair`, `probe-sun`), re-entry heat tint (`reentry`).
4. Every part in the builder palette; tanks at the smallest and largest sizes and every skin.
5. Frame rate in `crowd` and draw time of the starter rocket (rule 10).

## Questions for the user

- **Q1. One way of drawing.** Recommended: **vector for everything**, retiring the four PNGs (tank top, middle and bottom; decoupler) after redrawing them in vector to the same look. Vector stays sharp at every zoom, handles skins, tapering, resizing, turned and sideways parts, and lets the LOD rule work. The alternative is PNGs for all parts, which needs a fallback drawing anyway for every non-upright case.
- **Q2. Parts redone today.** The decoupler and shroud were matched to your reference today; the engines, capsule, probe, instruments and machinery were redrawn today too. Recommended: **leave the decoupler and shroud as they are, and polish the others to the kit** (same forms, more detail, shared colours) rather than redesign them from scratch.
- **Q3. References.** Screenshots of the SFS parts whose feel you want (per family, if you have them) would help the sample round (A3). They guide the style; the parts stay our own designs.

## Status

All of A0 to A10 built 2026-11-30 in one pass (the user approved everything at once, so the A3 sign-off round was folded in). Code: `src/render/parts/` (kit, command, structure, engines, recovery, control, science, power, comms); dispatch in `render/flightView/vesselGraphic.ts`; lit profiles in `render/partLighting.ts` (engines from `ENGINE_BODIES`). Gallery: `/gallery.html` (dev only).

What differs from the plan:
- Engines were redesigned, not only polished (the user asked that every engine have its own form). Sim sizes did not change.
- The shroud was redrawn to the user's SFS reference (it was "leave as is" in Q2); the decoupler itself kept its approved look.
- The capsule is symmetric (the user's request).
- Rule 10 (draw budget) is not confirmed. Frame rate could not be measured: the browser pane was hidden (throttled to a few fps). The DEV panel's draw time read about 4.5 to 5.4 ms (side-parts, crowd, pad) against about 3.1 to 3.8 ms for side-parts before the change, taken under different conditions. Engines now add 5 to 7 lit shapes each (4 before) against the cap of 96. Check the frame rate on the reference machine.
- The three folding parts got distinct stowed housings after review (`WingHousing`): the solar array white with one window, the large array gold-banded with two windows and a truss, the radiator dark with copper manifolds and orange coolant pipes. Palette thumbnails draw at the tier of their own scale.

Seen: every part and state in the gallery at three scales and both lights; the pad and side-parts scenarios in flight. Seen as well: the builder's palette with the new thumbnails. Not seen: plumes on the new nozzle widths, a docked pair, the heat tint.
