# Gemini job waves

Each wave is a batch of Gemini jobs. A job is named `wave-number`, with `a`/`b` when it is split in two (`3-1`, `1-6a`, `1-6b`).
Its file is `gemini-bundle/wave-W/job-W-N.md`, made by `npm run bundle -- --job W-N`.

| Wave | Jobs | Job list |
|---|---|---|
| 1 | Fusion polish: 1-1a … 1-9 | `docs/fusion-gemini-jobs.md` (job 1-1a is its "Job 1", 1-1b its "Job 1" second half, and so on) |
| 2 | Polish: 2-1 … 2-6b | `docs/polish-gemini-jobs.md` (2-1 is its "Job p1", 2-6a "Job p6", 2-6b "Job p6b") |
| 3 | Effects and part art: 3-1, 3-2 | `docs/gemini-wave-3.md` |

All three waves are done; their files are kept for reference and because `npm run bundle` reads them. On 2026-12-21 the user asked Claude to finish the 3D look without Gemini, so no Gemini job is open.

## How to run a job
1. Make its file: `npm run bundle -- --job 3-1` (every wave's files are already in `gemini-bundle/` after `npm run bundle -- --waves`).
2. New chat in the Gem, attach that one file, and paste: "Do the job under "Your job" in the attached file. Answer with one unified diff (git format, paths starting with a/ and b/), all files in a single code block. New files must appear in the diff too. Then a "Wiring for Claude" section."
3. Paste Gemini's answer into the Claude session that applies diffs (Sonnet), with the job name above it.
4. If its tests fail: `npm run bundle -- --job 3-1 --fix` writes `job-3-1-fix.md` (the job plus every file changed since the last checkpoint); attach it in a new chat with the failing test output and ask for a fixing diff.

Gemini reads only about 80 KB of attachments per message and forgets them after that message, so each job is one file under 60 KB, sent with its prompt.
