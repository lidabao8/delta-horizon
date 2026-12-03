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

## Job recipes

Each recipe is one Gemini chat started from the Delta Horizon Gem. Do one job at a time, and commit after each one works, so a bad patch never mixes with a good one. Every recipe uses the loop in section 3: apply, type-check, test, look, commit.

Before each job, get a fresh bundle so Gemini sees today's code. If Gemini asks for a file the bundle doesn't have, bundle that file and attach it:

```bash
npm run bundle -- src/ui/tooltip.ts
```

### Recipe 1: interface text

1. Bundle the interface:
   ```bash
   npm run bundle -- src/ui src/app/game.ts
   ```
2. New chat from the Gem. Attach `gemini-bundle/custom.md`.
3. Paste:
   > Review every piece of text a player sees in these files: buttons, labels, messages, dialogs, empty states. Make it consistent (same word for the same thing everywhere, sentence case, American spelling) and clear to a player who has never played KSP. Keep it short. First give me a table: file, old text, new text, reason. Wait for my OK before writing the diff. Do not change identifiers, saved names or logic.
4. Read the table and cross out anything you don't like. Reply "OK, except rows …".
5. Apply the diff, then run these and fix with Gemini until both pass:
   ```bash
   npm run typecheck
   ```
   ```bash
   npx vitest run src/ui
   ```
   (`src/ui/spelling.test.ts` checks American spelling.)
6. Open the game and click through the main menu, a sandbox game, the builder and a launch. Then commit.

### Recipe 2: consistent look (CSS)

1. Bundle the stylesheets and the component helpers:
   ```bash
   npm run bundle -- src/ui/base.css src/ui/components.css src/ui/shell.css src/ui/overlay.css src/ui/hud.css src/ui/builder.css src/ui/guide.css src/ui/dom.ts src/ui/window.ts
   ```
2. Paste:
   > Audit these stylesheets for inconsistency: colors, font sizes, spacing, border radius, button styles, panel headers. List what differs and propose one set of CSS variables in base.css that everything uses. Show the list first and wait for my OK. Then give the diff. Keep the look (a KSP-style dark interface); this is cleanup, not a redesign.
3. Apply it, type-check, then look at every screen in the game: menu, space center, builder, flight HUD, map, pause menu and settings. CSS mistakes show only on screen, not in tests.
4. For anything that looks wrong, take a screenshot and paste it into the same chat: "this panel broke: fix it".

### Recipe 3: tooltips for the readouts

1. Bundle:
   ```bash
   npm run bundle -- src/ui/tooltip.ts src/ui/hud src/ui/engineerPanel.ts src/ui/builderPanel.ts src/ui/nodePanel.ts src/ui/bodyPanel.ts src/ui/format.ts
   ```
2. Paste:
   > Tooltips use `dataset.tip` (see tooltip.ts). List every number a player sees (Δv, TWR, Isp, apoapsis, periapsis, mass, burn time, heat, charge…) and whether it has a tooltip. For each one without, write a tooltip of one or two sentences for a new player: what it means and why it matters, no formulas. Show the list first, then the diff.
3. Apply it, type-check, then hover over the readouts in the builder and in flight.

### Recipe 4: tutorial and hints

1. Bundle:
   ```bash
   npm run bundle -- src/app/tutorial.ts src/app/hints.ts src/ui/guide.ts src/ui/milestoneGuide.ts
   ```
2. Paste:
   > Rewrite the tutorial steps and hint cards for a beginner who has never played a rocket game. Keep the same steps, triggers and ids. Change only the words. Short sentences, one idea per card, name the exact key or button. Give a table of old and new text first, then the diff.
3. Apply it and run the tests:
   ```bash
   npx vitest run src/app/hints.test.ts src/app/tutorial.test.ts
   ```
   Then start a sandbox game and take the tutorial.

### Recipe 5: sound

Do this only after you have listened and know what bothers you.

1. Bundle:
   ```bash
   npm run bundle -- src/audio
   ```
2. Paste, filling in what you heard:
   > I played the game and: the engine sounds [harsh / thin / too loud…], staging sounds [...], the music [...]. Sounds are synthesized in synth.ts and eventSounds.ts, mixed in mix.ts. Change the parameters to fix this. Explain each change in one line, then give the diff.
3. Apply it, run `npx vitest run src/audio`, then listen in the game. Click once in the page first to start the audio.

### Recipe 6: polishing the interface from screenshots

Gemini can't see the game, but it reads screenshots well. This recipe is the main way to polish.

1. Play for 15 minutes in a sandbox or science game. On anything that looks cluttered, ugly, confusing or misaligned, take a screenshot: **Cmd+Shift+4**, then drag around it. Screenshots land on your desktop.
2. New chat from the Gem. Paste up to about 5 screenshots and ask:
   > These are screenshots of the game. For each: what is confusing, cluttered, misaligned or hard to read? Rank the problems by how much they hurt a new player. Don't write code yet.
3. Pick the top 2 or 3. Find which files draw them: ask Gemini, or search `project.md`'s file list. The HUD is in `src/ui/hud/`, panels are in `src/ui/*.ts` and styles are in `src/ui/*.css`.
4. Bundle just those files, attach them to the same chat and say:
   > Fix problems 1 and 2. Show the plan first, then the diff.
5. Apply the diff, look again, then take a new screenshot and paste it with "better? anything still off?"
6. Commit, then repeat with the next problems.

The game itself (flight, parts, orbits) is drawn with PixiJS in `src/render/`, not with CSS. For how rockets and planets look, bring the screenshot to Claude instead, unless it's clearly only colors.

### Order: batch the switches

Run the recipes back to back in one Gemini block, after a Claude block, not in between Claude tasks. Write down whatever Gemini can't fix and bring the whole list to Claude in one session.

### What not to send Gemini

Physics, orbits, warp, the save format, career balance, and the math in the transfer planner. Those go to Claude, which reports a Flight impact for them (`CLAUDE.md`).
