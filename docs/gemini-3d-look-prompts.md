# Delta Horizon: Gemini prompts for the 3D look

> **Not needed now:** Claude built the 3D look (L0 to L6, 2026-12-20 and 12-21) at the user's request.

Use one new Gemini chat for each prompt. Ask for changes in that same chat. Paste the final HTML file into the Delta Horizon channel.

## G1: 3D part models

```text
Write ONE self-contained HTML file, no build step. Load Three.js and OrbitControls from a CDN with an import map. Show a gallery of rocket parts for a space game.

Every part is a solid of revolution around its vertical axis. Build each one with THREE.LatheGeometry from a 2D profile: a list of [radius, height] points in meters, bottom to top. Put the profiles in one object PROFILES at the top of the file, and write a function makePartMesh(id) that returns a THREE.Group. I will reuse PROFILES in my game, so keep the sizes exact.

Parts (diameter x height, meters):
- capsule: 1.0 x 1.0, a cone frustum with a top diameter of about 0.45, a small hatch ring near the top.
- tank: 1.0 x 1.5, a cylinder with small bevels at both ends and two thin weld bands.
- engine-a: 1.0 x 1.25, a short mount, then a bell nozzle about 0.8 wide at the exit.
- engine-v (vacuum engine): 1.25 x 1.5, a small mount and a large thin bell.
- engine-l (lander engine): 0.75 x 0.75, squat, short bell.
- engine-h (heavy engine): 2.0 x 1.75, a wide mount with four small bells under it (not a lathe; use four lathe bells).
- solid-motor: 1.0 x 2.0, a cylinder with a pointed top cap and a short fixed nozzle.
- decoupler: 1.0 x 0.25, a thin ring with a dark groove in the middle.
- nose-cone: 1.0 x 0.75, an ogive.
- adapter: 2.0 at the bottom to 1.0 at the top, height 0.75.
- heat-shield: 1.0 x 0.25, a shallow dish, dark brown.
- sphere-tank: 3.0 x 3.0, a sphere with a thin belt at the equator.
- landing-leg: 0.375 x 1.5, not a lathe: a thin strut with a round foot pad.

Look: MeshStandardMaterial, no textures. Tanks white with grey bands. Engines dark metal (metalness 0.8, roughness 0.35). Capsule light grey. One strong white directional light from the upper left like the sun, a weak blue fill light from below, no shadows needed. Dark blue-black background. Put the parts in a row, each with a small text label under it. Use OrbitControls so I can turn the view with the mouse.

At the bottom add a control: a slider "detail" that changes the number of lathe segments (8, 16, 32, 64) so I can see how few segments still look round.

Keep the file under 400 lines. Give the whole file in one code block and nothing else after it.
```

## V1: flight scene with a tilted camera

```text
Write ONE self-contained HTML file, no build step. Load Three.js and OrbitControls from a CDN with an import map. Make a mockup of a flight scene for a 2D rocket game that is drawn in 3D.

The important rule: the game's physics is 2D. Everything moves only in the x-y plane (z = 0). The rocket turns only about the z axis. The camera looks at that plane from a small angle, so the player sees depth, but nothing may move out of the plane.

Scene, units in meters:
- A rocket stack, bottom to top, each part a solid of revolution made with LatheGeometry around the rocket's axis: Engine A (1.0 m wide, 1.25 m tall, mount plus bell), two Propellant Tanks (1.0 x 1.5, white with grey bands), a Decoupler (1.0 x 0.25), a Capsule (1.0 x 1.0, frustum, top 0.45 wide). Two side boosters (Solid Rocket Motor, 1.0 x 2.0) sit on the LEFT and RIGHT of the lower tank, in the plane only.
- The ground: a planet of radius 640 km below. Near the rocket, draw the ground as a wide strip of the sphere around the plane (about 2 km deep into the screen and 2 km out), with gentle hills from smooth noise. Along z = 0 the height must come only from a function height(x), so the rocket can stand exactly on it. Away from z = 0 the hills can blend into other noise.
- Sky color from #7ab6e6 near the ground to #1f4f9c high up. A far horizon line where the sphere curves away.
- A sun as a directional light (warm white), with soft shadows: the boosters must cast shadows on the core and on the ground.
- A simple engine flame (additive cone, flickering) and a point light at the nozzle that lights the lower parts orange.

Camera: default tilt 15 degrees down from the plane's normal, a little to the side. Mouse drag turns it, but never more than 60 degrees to either side or 40 degrees up or down. The wheel zooms from 5 m to 5 km. A slider "rocket angle" turns the rocket about the z axis, and a slider "altitude" lifts it from standing on the ground to 3 km up.

Add sliders for camera tilt, sun angle and shadow softness so I can choose the look. Give the whole file in one code block and nothing else after it.
```

## G2: planet, atmosphere and clouds

```text
Write ONE self-contained HTML file, no build step. Load Three.js and OrbitControls from a CDN with an import map. Show one planet for a space game, seen from orbit.

Scale: 1 unit = 1 km. Planet "Cradle": radius 640, atmosphere top at 70 km, scale height 5.6 km. Colors: land #567f3f, soil and mountains #5a4632, sea #2a5f93, clouds #ffffff, sky near the ground #7ab6e6, sky high #1f4f9c.

Needs:
1. The ground: a sphere with a ShaderMaterial. Make land and sea from 3D value or simplex noise on the sphere (no texture files). Height bands: sea, land, soil on high ground. Smooth, not pixelated.
2. Clouds: a second sphere 2 km above the ground, from a different noise, slowly turning.
3. Atmosphere: a third sphere at radius 710 drawn from the inside faces, with a shader that makes a thin glowing rim. Blue on the day side, orange-red where the sun is at the edge (sunset), dark on the night side. A simple single-scattering look is fine; it does not need to be exact.
4. The sun: one direction, set by two sliders (angle around and angle up). The night side is dark, with a faint blue rim.
5. OrbitControls with zoom from 2,000 km away down to 100 km above the ground.

Put every color and size in one object PLANET at the top, so I can try other planets: Ember (radius 240, ground #7d6a5a, no atmosphere), Rust (radius 340, ground #b5532f, thin atmosphere). Add a dropdown that switches between Cradle, Ember and Rust.

Give the whole file in one code block and nothing else after it.
```

## G3: plume, Mach and reentry effects

```text
Write ONE self-contained HTML file, no build step. Load Three.js and OrbitControls from a CDN with an import map. Show a simple rocket (a white cylinder 1 m wide and 4 m tall with a dark bell nozzle at the bottom) and three effects drawn with ShaderMaterial and additive blending:

1. Engine plume. A slider "ambient pressure" from 0 (vacuum) to 1 (sea level). At sea level the plume is narrow, bright and about 6 m long, with shock diamonds. In vacuum it is wide, soft and fades out fast. A slider "throttle" 0 to 1 sets length and brightness. Add a soft flicker over time.
2. Mach effect. A slider "Mach" from 0 to 5 and a slider "air density" 0 to 1. Near Mach 1 show a faint white condensation cone around the rocket. Above Mach 1.2 show smooth curved shock lines from the nose. Everything fades smoothly to nothing as air density goes to 0. No hard edges, no box shapes, no stepped boundaries: every edge must fade.
3. Reentry glow. A slider "heat" 0 to 1. The side that faces the airflow glows orange, then white-yellow at high heat, with a soft trail of glowing gas behind. The airflow direction comes from a slider "angle of attack" from 0 to 180 degrees, so I can see the glow move when the rocket turns.

All effects must look right from any camera angle; use OrbitControls. Dark background with a few stars.

Give the whole file in one code block and nothing else after it.
```

## V2: map view

```text
Write ONE self-contained HTML file, no build step. Load Three.js and OrbitControls from a CDN with an import map. Make a solar-system map mockup for a 2D space game drawn in 3D. All orbits lie in ONE flat plane (z = 0). Nothing has inclination.

A star at the center (warm yellow, soft glow, lights the planets). Planets as lit spheres on ellipses from these elements (a in meters; scale by 1e-9, so 1 unit = 1 million km; all orbits go clockwise seen from above):
- Ember: a 5.85e9, e 0.10, argument of periapsis 0.5 rad, color #7d6a5a
- Vesper: a 10.8e9, e 0.01, arg 3.0, color #c9a64b
- Cradle (home): a 15.0e9, e 0.02, arg 0, color #567f3f
- Rust: a 22.8e9, e 0.09, arg 0, color #b5532f
- Tempest: a 40e9, e 0.03, arg 1.0, color #c99a6b

Show a ship's transfer orbit from Cradle to Rust (half an ellipse, dashed), and a maneuver node on it: a small marker with four handles (prograde, retrograde, radial in, radial out) that I can drag along the plane. Dragging a handle changes the dashed orbit in a simple way (it is only a mockup).

Camera: looks at the plane from a tilt I set with a slider (0 = straight down, up to 70 degrees). Mouse drag turns around the selected body; the wheel zooms smoothly across the whole range. Orbit lines keep the same width on screen at every zoom. Planets keep a minimum size on screen. Labels always face the camera and never overlap; a label fades when it would cover another.

Give the whole file in one code block and nothing else after it.
```

## V3: builder camera

```text
Write ONE self-contained HTML file, no build step. Load Three.js from a CDN with an import map. Make a mockup of a rocket builder for a 2D rocket game that is drawn in 3D. Parts can only go on top, on the bottom, or on the LEFT or RIGHT side of another part, in one flat plane, like a side-view builder.

In the center stands a rocket: Capsule (1.0 x 1.0 frustum), Propellant Tank (1.0 x 1.5 cylinder, white), Engine A (1.0 x 1.25, mount plus bell). On the left, a list: Propellant Tank, Solid Rocket Motor (1.0 x 2.0), Landing Leg (thin strut 1.5 m with a foot pad), Nose Cone (1.0 x 0.75 ogive).

Camera behavior, the point of this mockup:
- While idle, the camera shows the rocket at a slight 3D angle (about 25 degrees to the side). Right drag turns it around the rocket; the wheel zooms.
- When I start dragging a part from the list, the camera eases in 0.3 s to a straight side view (looking along z), so placing feels exactly like a 2D builder. When I drop the part or press Escape, it eases back to the angle I had.
- While dragging, a see-through ghost snaps to the nearest top, bottom, left or right attach point; on a side it slides along the parent's height. A key M places a mirrored copy on the other side.

Add a checkbox "turn back after placing" so I can try both behaviors. Give the whole file in one code block and nothing else after it.
```

## G8: black hole lensing

```text
Write ONE self-contained HTML file, no build step. Use WebGL through Three.js from a CDN with an import map, with one full-screen ShaderMaterial. Show a black hole named the Maw for a space game.

The background is a procedural starfield and a faint galaxy band, made in the shader (no texture files). In front of it, the black hole bends the light: use the simple thin-lens approximation, where a ray passing at screen distance b from the center is turned by an angle proportional to 1/b. Draw:
- the black shadow, radius set by a slider;
- a thin bright photon ring just outside the shadow;
- the Einstein ring effect on the stars behind it (stars near the ring smear into arcs, and a second faint image appears on the other side);
- an optional accretion disk (a checkbox): a thin glowing ring seen at an angle set by a slider, hotter and brighter on one side because of its motion, with the top of the far side bent up over the shadow.

The mouse moves the black hole across the starfield so I can see the stars bend as it passes. Keep it smooth on a laptop: under 4 ms a frame at 1920 x 1080.

Give the whole file in one code block and nothing else after it.
```
