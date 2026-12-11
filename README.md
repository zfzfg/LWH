# LWH – Lyrics Write Helper

[![Release](https://img.shields.io/github/v/release/zfzfg/LWH)](https://github.com/zfzfg/LWH/releases)
[![License: MIT](https://img.shields.io/github/license/zfzfg/LWH)](LICENSE)
![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)

A desktop app for writing song lyrics on top of a beat: import a beat, let
LWH detect tempo, bar grid and song structure, write lyrics bar by bar, see
rhymes and syllables, preview everything in karaoke mode to the running
beat, and record your own voice as a scratch take over the beat. Works
offline; AI assistance is optional and uses your own API key. For Windows,
macOS and Linux.

![LWH workspace](docs/screenshots/workspace-dark-de.png)

> **Status:** v1.1.0 – all features (audio, analysis, editor, rhymes,
> karaoke/stage, takes, AI, export, updates, portable mode) are implemented
> and tested.

[Features](#features) · [Download and installation](#download-and-installation) ·
[Build from source](#build-from-source) · [Repository structure](#repository-structure) ·
[Scripts](#scripts) · [Documentation](#documentation) · [Privacy](#privacy)

## Features

- **Import a beat:** MP3, WAV, FLAC, AAC/M4A, OGG/Opus and more, via file
  dialog or drag & drop. Your original file is never modified. Playback with
  loop, volume and output-device selection.
- **Tempo, meter and structure:** automatic BPM, beat and meter detection,
  including tempo changes (tempo map), ×2/÷2 correction and tap tempo,
  metronome with count-in; song-structure detection, vocal-space
  recommendation and key detection – everything correctable by hand, with
  undo. Optional, more precise analysis with _Beat This!_ models (downloaded
  on click, verified by SHA-256; Windows, macOS Apple Silicon and Linux –
  Intel Macs use the built-in analysis).
- **A lyric sheet that knows the meter:** one editor per section, one line
  per bar (½ · 1 · 2 bars per line), rest bars, syllable counter and flow
  meter, find & replace, song info and notes. Section types (name, color,
  bars per line) are customizable in the settings.
- **Rhymes as text highlights:** end rhymes and internal rhymes in color
  with scheme letters, vowel mode, a Rhymes tab with suggestions and
  synonyms (German and English, fully offline), and your own pronunciation
  dictionary.
- **Karaoke & stage:** karaoke preview with word-by-word wipe, tap-to-sync
  and timing recording for line times, plus a dark stage window for the
  second screen.
- **Scratch takes:** record your voice over the beat (in a loop, too),
  listen back, mix, name and delete takes – with automatic latency
  compensation.
- **AI assistant (optional, bring your own key):** next line, completion,
  rewrite, rhymes in context and free-form requests – with context from
  bars, syllables, stress and rhyme scheme. Keys stay in your operating
  system's keychain, nothing is ever inserted automatically, and LWH is
  fully usable without AI. Providers include OpenAI, Anthropic, Google
  Gemini, Z.ai, Experiential Labs, Muse (Meta) and local Ollama.
- **Projects:** `.lwh` (text) and `.lwhz` (bundle with audio and takes),
  autosave with recovery, recent projects, export as TXT, Markdown, LRC
  and PDF.
- **Updates:** signed updates with a notice in the toolbar, changelog since
  your installed version, download with progress; portable installs get the
  link to the new ZIP. Can be turned off.
- **Accessible by default:** German and English UI, light/dark following
  the system, UI size 100–200 %, fully keyboard-operable, screen-reader
  friendly status announcements, native menu, onboarding tips without a
  modal tour. The complete manual is available in the app under Help →
  “LWH Help”
  ([EN](docs/USER_GUIDE.en.md) / [DE](docs/USER_GUIDE.de.md)).

## Download and installation

From the [releases page](https://github.com/zfzfg/LWH/releases):

| Platform | Downloads                                                                |
| -------- | ------------------------------------------------------------------------ |
| Windows  | NSIS installer, MSI installer, portable ZIP (no installation)            |
| macOS    | DMG for Apple Silicon and Intel (Intel builds use the built-in analysis) |
| Linux    | AppImage, .deb                                                           |

The **portable Windows ZIP** needs no installation: unzip it, start
`lwh.exe`, done. It stores everything in a `data/` folder next to the
executable (settings, cache, models) and also works from a USB stick – see
the user guide for details. Without a code-signing certificate,
SmartScreen/Gatekeeper may warn on first launch (“More info” → “Run
anyway” / “Open”).

## Build from source

Prerequisites: Node.js ≥ 24 + pnpm 12, Rust stable (see
`rust-toolchain.toml`), and the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your
operating system (Windows: C++ Build Tools + WebView2; Linux includes
`libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev
librsvg2-dev libasound2-dev`).

```sh
pnpm install
pnpm tauri dev   # desktop app with hot reload (first Rust build takes minutes)
```

Signed update artifacts need `TAURI_SIGNING_PRIVATE_KEY` (key content or
path) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` in the release build. Without
a private key, just build locally without updater artifacts for development
and smoke tests – details in [`docs/RELEASING.md`](docs/RELEASING.md).

`pnpm dev` starts only the frontend at <http://localhost:1420> in browser
demo mode (`MockBackend`, no native features) – handy for UI work, tests and
screenshots:

- <http://localhost:1420/?demo=1> opens the demo project,
- `?demo=worst` shows worst-case data (long names, emoji/CJK/RTL text),
- `?platform=macos|windows|linux` simulates the platform,
- `?update=available|none|error|notConfigured` and `&portable=1` simulate
  update states,
- `#/settings` shows the settings window as a second tab.

## Repository structure

| Path                                       | Contents                                                                                    |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| [`src/`](src/)                             | Frontend: React 19, TypeScript, Vite, Tailwind CSS v4                                       |
| [`src/features/`](src/features/)           | Shell, editor, timeline, inspector, karaoke, settings, updates, help …                      |
| [`src/components/ui/`](src/components/ui/) | Base components (Radix/shadcn style) built on the LWH tokens                                |
| [`src/lib/backend/`](src/lib/backend/)     | The only connection to the native side (`TauriBackend`) or the browser demo (`MockBackend`) |
| [`src/lib/shortcuts/`](src/lib/shortcuts/) | Command and shortcut registry, native menu                                                  |
| [`src-tauri/`](src-tauri/)                 | Tauri v2 app shell in Rust (commands, audio engine, AI, updater)                            |
| [`crates/lwh-core/`](crates/lwh-core/)     | Pure logic without Tauri: audio, analysis, phonetics, project schema, timing, export        |
| [`docs/`](docs/)                           | User guides, architecture, releasing, third-party notices                                   |
| [`docs/archive/`](docs/archive/)           | Historical record: original concept and the completed implementation plan (S00–S16)         |
| [`.github/workflows/`](.github/workflows/) | CI and release pipeline                                                                     |

## Scripts

| Script                          | Purpose                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------ |
| `pnpm dev`                      | Vite dev server (browser demo)                                                 |
| `pnpm tauri dev`                | Desktop app in development mode                                                |
| `pnpm tauri build`              | Release build with installers and updater artifacts (`target/release/bundle/`) |
| `pnpm build`                    | Type check + frontend build to `dist/`                                         |
| `pnpm check`                    | **All quality gates**: format, lint, types, tests (TS + Rust), Clippy, build   |
| `pnpm check:rust:no-ml`         | Rust checks without the ML feature                                             |
| `pnpm test` / `pnpm test:watch` | Vitest                                                                         |
| `pnpm test:ui`                  | Playwright against the browser demo (screenshots light/dark × DE/EN)           |
| `pnpm test:ui:review`           | Full UI review matrix with overflow detector                                   |
| `pnpm test:ai:live`             | Live AI test against real providers (local only, keys in memory only)          |
| `pnpm bindings`                 | Regenerate the TypeScript bindings for the IPC from Rust                       |
| `pnpm release:version <x.y.z>`  | Set the version (`package.json` → Cargo, CHANGELOG), local commit + tag        |
| `pnpm release:portable`         | Pack the portable Windows ZIP from the release build                           |
| `pnpm notices`                  | Regenerate the third-party inventory in `docs/THIRD_PARTY_NOTICES.md`          |

## Typed IPC

Commands are written in Rust with `#[tauri::command]` and registered in
[`src-tauri/src/ipc.rs`](src-tauri/src/ipc.rs). tauri-specta generates
[`src/lib/backend/bindings.ts`](src/lib/backend/bindings.ts) from them
(checked in – do not edit by hand). Run `pnpm bindings` after every change
to commands or IPC types – `cargo test` fails while the file is stale.

## Documentation

- User guide: [English](docs/USER_GUIDE.en.md) · [Deutsch](docs/USER_GUIDE.de.md)
  (also bundled in the app under Help → “LWH Help”)
- Architecture (as built): [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- Releasing: [`docs/RELEASING.md`](docs/RELEASING.md)
- Third-party licenses: [`docs/THIRD_PARTY_NOTICES.md`](docs/THIRD_PARTY_NOTICES.md)
- Agent guide: [`AGENTS.md`](AGENTS.md)
- History: the original concept
  [`docs/archive/lwh_konzept_architektur.md`](docs/archive/lwh_konzept_architektur.md)
  and the completed implementation plan (steps S00–S16,
  [v2](docs/archive/lwh_umsetzungsplan-v2.md) /
  [v1](docs/archive/lwh_umsetzungsplan-v1.md)) are archived under
  [`docs/archive/`](docs/archive/) as a historical record. They are no
  longer maintained; the code and the documents above are the source of
  truth.

## Privacy

No telemetry. The network is used only for explicit AI requests, model
downloads on click and the (opt-out) update check – always from the Rust
side, never from the UI. AI keys are stored in the operating system's
keychain (in portable mode only via explicit opt-in next to LWH). Details:
user guide, “AI Assistant” section.

## License

[MIT](LICENSE) © 2026 Collin Lerche (zfzfg). Fonts, data and libraries by
others: [THIRD_PARTY_NOTICES](docs/THIRD_PARTY_NOTICES.md).
