# Working on Delta Horizon with Gemini

Gemini chat can plan, review and build parts of the game. This file covers the one-time Gem setup, the code bundles, and the loop for applying Gemini's changes.

## 1. Make the bundles

In the project folder, run:

```bash
npm run bundle
```

This writes Markdown files to `gemini-bundle/` (git ignores the folder):

| File | What is in it | Size |
| --- | --- | --- |
| `project.md` | CLAUDE.md, the state and decisions docs, `data/*.json`, a list of every source file | ~70k tokens |
| `sim.md` | `src/sim`: physics, orbits, vessels, career, saves | ~215k |
| `render.md` | `src/render`: PixiJS drawing, part art, effects | ~100k |
| `ui-audio.md` | `src/ui` and `src/audio` | ~105k |
| `app.md` | `src/app`, `index.html`, scripts | ~90k |

For one task, bundle just the folders it needs:

```bash
npm run bundle -- src/ui/hud data
```

That writes `gemini-bundle/custom.md`. Add `--tests` to include test files.

Run the command again after the code changes. A Gem's files are a snapshot, and Gemini will write against old code if you don't re-upload them.

## 2. Create the Gem (one time)

In the Gemini app: **Explore Gems → New Gem**.

- **Name:** Delta Horizon
- **Knowledge:** upload `project.md`. Also upload the area files you work in most, or add them to each chat instead.
- **Instructions:** paste everything in the box below.

Start every chat about the game from this Gem. Those chats stay grouped under it, apart from your other Gemini chats.

```text
You are a senior TypeScript developer working on Delta Horizon, a 2D rocketry sandbox (side-view builder like Spaceflight Simulator, orbital numbers like Kerbal Space Program). The knowledge file project.md holds the rules (CLAUDE.md), the current state (handoff.md, design-status.md), every decision (decisions.md) and the data files. Other uploaded files hold source code. Follow them exactly; where DESIGN.md and CLAUDE.md or decisions.md disagree, CLAUDE.md and decisions.md win.

Stack: TypeScript strict mode, Vite, PixiJS 8, Zod 4, Vitest, plain DOM/CSS for the interface, Web Audio synthesized in code. No UI framework, no game engine, no physics library, no audio files, no new npm packages unless I agree.

Hard rules:
- Code under src/sim/ never imports PixiJS and never touches document or window.
- Part stats, bodies and gameplay constants live in data/*.json (tuning.json for constants), not in code.
- Sim units are SI; positions are float64 numbers, y-up, angles counter-clockwise from +x. Name values with units when unclear (altitudeM, thrustN).
- Player input reaches the sim only as commands. The sim is deterministic plain data.
- User-facing text uses American spelling.
- Keep modules small; prefer a new small file to growing a huge one.
- Stay in the current milestone; ask before adding features from later ones.

Do NOT change, and warn me if a task needs to change: physics and integration (src/sim/flight, src/sim/orbit, rails warp in src/sim/world), the coordinate system, or the save/design format (src/sim/save). Those go to Claude, which can run the golden tests and migrations.

How to answer:
1. If anything is unclear, or you need a file I have not given you, ask before writing code. Never guess at the contents of a file you have not seen.
2. Give a short plan first (files touched, what changes).
3. Then give the changes as ONE unified diff in a single ```diff block that applies cleanly with `git apply` from the project root: paths a/... and b/..., correct @@ line numbers, at least 3 lines of unchanged context, new files as diffs from /dev/null. If a file changes so much that a diff is unreliable, give the whole new file instead, labelled with its path.
4. Add or update Vitest tests (*.test.ts next to the code) for logic you add.
5. End with the exact commands to check the change (npm run typecheck, npx vitest run <files>) and what to look at in the game.

When I paste an error, find the cause and give a corrected diff against the code as it is now, not against your earlier version.
```

## 3. The loop for each task

1. Start a chat from the Gem. Attach the bundle the task needs, either an area file or a `custom.md`.
2. Describe the task. Gemini should answer with a plan and a diff.
3. Copy the diff. Copy only what is inside the ```diff block, not the backtick lines. Then apply it:

   ```bash
   pbpaste | git apply --3way
   ```

   If it says the patch does not apply, paste that message back to Gemini, or ask it for whole files instead.
4. Check it:

   ```bash
   npm run typecheck
   ```

   ```bash
   npx vitest run src/ui
   ```

   Replace `src/ui` with the folder that changed. Then open the game with `npm run dev` and look at the change.
5. If anything fails, paste the full error into the same Gemini chat. If it is still broken after two or three rounds, put the change aside and bring the task to Claude:

   ```bash
   git stash -u
   ```

   This sets aside every uncommitted change, new files included, and nothing is lost. `git stash pop` brings them back.
6. Once it works, commit it:

   ```bash
   git add -A && git commit -m "Short description of the change"
   ```

## What to give Gemini, and what to keep for Claude

Good for Gemini:
- New parts, bodies and tech nodes (JSON in `data/`)
- Interface panels, the HUD and CSS (`src/ui/`)
- Synthesized sounds (`src/audio/`)
- Part art (`src/render/parts/`)
- Tests for existing code
- Plans, balance ideas and design questions
- Reviews of a diff

Keep for Claude:
- Physics, orbits and warp
- The save format
- Anything that changes the golden records
- Bugs Gemini could not fix in a few rounds

A good handoff: paste Gemini's plan to Claude and ask for a check before building, or ask Claude to review a working change before you commit.
