# Milestone S: Part sprites (graphics stage 2)

> **Approved 2026-11-14; image source settled 2026-11-20 (the user): option (a), a script generates each sprite into PNG files that are checked in** (the user owns them, no licence issue, same lit look as Milestone 6). Drawing only: nothing under `src/sim/` reads a sprite; no golden changes.

**Goal:** parts can be drawn from bitmaps instead of vector shapes. A part's JSON may carry a `sprite`; a part without one is drawn exactly as before (the generated drawing is the fallback), so sprites can arrive part by part.

## Rules and starting values

- **Data.** Optional `sprite` on a part: `{ "image": "sprites/<file>.png", "pixelsPerM": 80 }` for a fixed-size part, whose image is fitted to the part's metres (the metres stay the truth). A resizable tank adds `"top"` and `"bottom"` cap images; its `image` is the repeating middle. Zod validates it (`partSchema.ts`); paths are relative to the site root, files live in `public/sprites/`.
- **Check (a test over the data):** every referenced file exists, is a PNG, and its size matches the part at `pixelsPerM` within 1 px (fixed parts: width = round(diameter × ppm), height = round(height × ppm); tank pieces share that width and the caps must fit inside the shortest tank).
- **Drawing.** A sprite is a texture fill on the part's rectangle with a matrix that fits the image to the part and flips it (the drawing's y is up). Used only for an upright part (not turned end for end, not lying on its side: those fall back). The hull tint (heat) multiplies it as before. Tanks: top cap, then the middle repeated (a repeat-addressed texture), then the bottom cap, all at the width scale of the diameter.
- **Loading.** All sprites load once at start-up (`render/sprites.ts`); until a texture has loaded, a part is drawn by the generated drawing. A loading note is shown only if loading takes more than 400 ms. Texture memory: the whole set must stay under 2 MB of pixels at 80 px per metre (checked by a test of the generated file sizes).
- **Generator.** `scripts/generate-sprites.mjs` (`npm run sprites`) writes the PNGs from `data/parts.json`: the same shapes as Milestone 6's drawing (bell profiles, ogive, capsule taper) shaded as true cylinders and cones with a smooth light (lit upper-left, one light) plus a little rivet and panel detail. Every part added later without a sprite looks like the Milestone 6 vector drawing, which is lit the same way, so neighbours stay compatible.

## First set (recommended order: capsule, tank (three pieces), engines, decoupler, then the rest)

capsule, tank (top, middle, bottom), engine-a, engine-g, engine-v, engine-l, solid-motor, decoupler. The other 24 parts keep the generated drawing until the user says to add them.

## Steps

| # | Step | Done when |
|---|---|---|
| S1 | Schema, `public/sprites/`, the data check | Tests pass |
| S2 | The generator and the first set of PNGs | Files exist, sizes right |
| S3 | Loader and the sprite drawing path with fallback | Seen in the builder and in flight beside a generated part |

## Hand checks (from 92)

92. Tanks at the smallest and largest sizes (top cap, repeated middle, bottom cap with no seam). 93. Sprite parts beside generated parts (probe core, solar array) look like one set. 94. Every part in the builder palette and in flight.

## Built

All of S1 to S3 built 2026-11-20.

- **First set:** capsule, tank (top, middle, bottom), Engine A, Vacuum, Lander, Solid motor, decoupler (images in `public/sprites/`, 80 px per metre, about 60 KB in all, 6 KB of pixels per part on average; a test keeps the whole set under 2 MB of pixels). **Not given a sprite:** the Gimbal engine (its nozzle swings as a separate drawing in flight, so the vector drawing stays), and the other 24 parts (probe core, solar, antennas, batteries, parachutes, legs, ports, RCS, heat shield, fairing, strut, nose cone and the rest). They keep the Milestone 6 vector drawing, lit the same way.
- **Script:** `npm run sprites` regenerates the PNGs from `data/parts.json` sizes (`scripts/generate-sprites.mjs`, no dependencies; it must be re-run if a part's size changes, and the data test fails until it is).
- **Loading:** `loadSprites` runs once before the game builds its scenes (small local files; no loading note was needed, `onSlow` exists for one). A part whose image fails to load keeps the generated drawing.
- **Fallback rules:** a sprite is used only for an upright part drawn with a real pen; a part turned end for end or lying on its side (docked partners, side-mounted engines on their side) is drawn by the shapes. A tank shorter than its two caps plus 2 cm is also drawn by the shapes.
- **PixiJS detail worth knowing:** a texture fill's matrix maps the texture's *pixels* into the shape's space (not the unit square), and the drawing's y is up, so the y scale is negative.
- **Seen in the browser:** the Gimbal-rocket scenario (capsule, tanks, lander engine, decoupler as sprites beside the vector Gimbal engine). **Not looked at:** the builder palette thumbnails and the builder view with sprites, tanks at extreme sizes, the solid motor and Engine A and Vacuum sprites in flight, sprites under the heat tint, docked partners.
