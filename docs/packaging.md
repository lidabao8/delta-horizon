# Packaging as a desktop app: a comparison (Milestone 18)

> Written 2026-11-24. `DESIGN.md` §11 leaves the desktop app "for later". **Nothing is built here**; this page is for the user's decision.

## What the game needs from its shell

A browser page with WebGL (PixiJS), Web Audio, IndexedDB for saves, and file download and upload for export and import. It is played with a keyboard and mouse on desktop. The reference machine is an M5 MacBook Air. The game does not touch the file system, the network or native APIs today.

## The three options

| | Stay in the browser | Tauri wrapper | Electron wrapper |
|---|---|---|---|
| What it is | `npm run build`, then host `dist/` as a static site (any static host, or `npm run preview` locally) | The same `dist/` inside a small native window that uses the system's web view (WebKit on macOS, WebView2 on Windows) | The same `dist/` inside a bundled copy of Chromium and Node |
| Download size | None | About 5–15 MB | About 90–150 MB |
| Rendering engine | Whatever browser the player uses | Safari's engine on macOS, Edge's on Windows: two engines to test | Chromium everywhere: one engine to test |
| Saves | IndexedDB, per browser; lost if site data is cleared (export and import already exist) | Can write real save files to disk (needs a small storage change in `src/app/storage/`) | Same as Tauri |
| Work to set it up | None | Rust toolchain, a `src-tauri/` folder, icons, code signing and notarization for macOS, an installer per platform | Node packaging (electron-builder), icons, code signing and notarization, an installer per platform |
| Updates | Instant (reload the page) | An updater to set up, or the player downloads a new version | Same as Tauri |
| Risks | Browser keyboard shortcuts (Cmd+W, Cmd+R) and tab hiding pause the game; full screen needs a click | WebKit differences in WebGL and Web Audio (the game has only been checked in Chromium-based panes) | Large download; Chromium security updates are the project's job |
| Feels like a "real game" | Least | Yes | Yes |

## Recommendation

**Stay in the browser for now, and pick Tauri later when the game is ready to hand to other people.**

- Nothing in the game needs native APIs today. Export and import already protect saves.
- The user is not a command-line expert. Tauri and Electron both add a toolchain, code signing and installers that must be kept working on every release.
- When a desktop app is wanted, Tauri gives a small download and a native window. Its one real cost is testing on WebKit (Safari's engine), which is worth doing anyway. Before choosing it, open the game in Safari: if WebGL and audio behave there, Tauri on macOS will too.
- Choose Electron instead only if Safari or WebKit shows rendering or audio problems that cannot be fixed. It trades a 100 MB download for one engine everywhere.

## If and when it is built (not now)

1. Check the game in Safari (WebKit) on the MacBook Air: frame rate, audio, keyboard capture.
2. Add `src-tauri/` with a window that captures Cmd+W and Cmd+R.
3. Optionally, write saves to files through Tauri's file system API behind the existing storage interface in `src/app/storage/`.
4. Signing and notarization for macOS (needs an Apple developer account: the user's decision and cost).
