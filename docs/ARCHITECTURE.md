# LWH – Architecture (Ist-Stand)

This document describes the architecture as built (v1.1.0, steps S00–S16
all completed). The design intent lives in the archived concept
[`lwh_konzept_architektur.md`](archive/lwh_konzept_architektur.md); the
step-by-step build record with measurements lives in the archived
implementation plans under [`docs/archive/`](archive/).
Decisions are numbered D01–D64 there; this file summarizes the resulting
system, it does not re-decide anything.

## Overview

LWH is a Tauri 2 desktop app (Rust shell + React 19 frontend) for writing
lyrics on top of a beat. Audio decoding, playback, analysis, phonetics and
AI calls run in Rust; the webview renders UI and the lyrics editor and never
sees API keys, file-system paths beyond dialog results, or audio samples.

```text
┌──────────────────────────── Webview (React/TypeScript) ────────────────────────────┐
│ features/* (welcome, shell, timeline, editor, inspector, karaoke, stage,          │
│           settings, updates, takes, export, shortcuts)                            │
│ store/* (zustand: project, audio, settings, history, editorUi, rhyme, ai, …)      │
│ lib/backend  Backend interface ── TauriBackend (typed IPC) / MockBackend (demo)    │
└──────────────────────────────▲──────────────────────────────────┬──────────────────┘
              specta bindings  │  Channel<T> for progress/streams │  invoke(command)
                               │                                  ▼
┌──────────────────────────────┴──────────────────────────────────────────────────────┐
│ src-tauri (Rust shell): commands/*, audio engine (cpal), ai/*, ml.rs,              │
│ storage/* (paths, settings, recents, recovery), windows.rs, updates.rs            │
└──────────────────────────────▲──────────────────────────────────┬──────────────────┘
                               │                                  │
                crates/lwh-core: audio (decode/peaks), analysis (DSP + Beat This!),
                phonetics (DE/EN), project schema, timing, export text
```

## Workspace layout

| Path                   | Contents                                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/`                 | Frontend: features, stores, backend abstraction, i18n (DE/EN), design tokens                                                                            |
| `src/components/ui/`   | Radix-based primitives styled exclusively with `--lwh-*` tokens                                                                                         |
| `src/lib/backend/`     | `Backend` interface, `TauriBackend`, `MockBackend`, generated `bindings.ts`, `defaults.ts` (mirrors Rust `Settings::default()`)                         |
| `src/lib/shortcuts/`   | Command registry (single source for menu, keys, overview), accelerator/keyboard handling                                                                |
| `src/features/editor/` | CodeMirror 6 lyric sheet (one instance per section), editor registry, keymaps, playing-line marker                                                      |
| `crates/lwh-core/`     | Pure logic without Tauri: audio decode/resample/peaks, DSP + ML analysis, phonetics/rhymes, project schema + migrations, timing math, TXT/MD/LRC export |
| `src-tauri/`           | App shell: commands, cpal playback/recording, AI providers/service, updater, windows/menu, storage                                                      |
| `tools/`, `scripts/`   | Lexicon builders (pinned upstream commits), check pipeline, release/portable/notices tooling                                                            |
| `e2e/`                 | Playwright: `pnpm test:ui` (smoke + text-fit regressions) and `pnpm test:ui:review` (full matrix, D59)                                                  |
| `design/icon/`         | App-icon masters (SVG) for all platforms                                                                                                                |

## Frontend

- **State:** zustand stores with selectors. High-frequency values (playback
  position, meters) live outside React state: one `requestAnimationFrame`
  loop writes playhead/marker DOM + canvas directly; components subscribe to
  coarse status only (D45, §3.7).
- **Backend abstraction (D04):** features only talk to the `Backend`
  interface. `createBackend()` picks `TauriBackend` in the webview and
  lazily imports `MockBackend` in the browser demo, so demo data never ships
  in the production bundle (D56/S14b). The mock mirrors Rust behavior for
  tests and screenshots, including worst-case data (`?demo=worst`, D59).
- **Editor (D12/D42):** one CodeMirror instance per section, visually one
  sheet. The project store is the source of truth; typing writes through
  immediately. Editors register in `editor-registry.ts` (deliberately free
  of `@codemirror/state` value imports, S16) so the undo router, find bar
  and AI insertion can reach views without React renders. The whole editor
  feature (including the ≈276 kB CodeMirror vendor chunk) loads lazily when
  a project opens (S16).
- **i18n (D25):** every UI string via i18next (DE + EN, parity-tested);
  platform wording via `_mac` key variants. Song language (phonetics) is a
  project property, independent of UI language.
- **Karaoke video export:** the preview renders the whole song offline onto
  a canvas (`features/karaoke/video-render.ts`, stage look incl. word wipe
  and progress) and encodes it in the webview with WebCodecs (H.264 +
  AAC-LC at the best rate the platform encoder supports, 320 kbit/s target;
  the Windows Media Foundation encoder behind WebView2 caps at 192 kbit/s,
  probed live at runtime) muxed by `mp4-muxer` to a standard MP4 – no
  bundled ffmpeg. Rust supplies the beat as cached stereo 48 kHz PCM chunks
  (`audio_export_prepare`/`audio_export_chunk`, resampled once from the
  decoded source) and writes the file in chunks via a temp sibling that
  is renamed on finish (`export_file_*`), so cancelled exports never
  leave half-written videos. Resolution (360p–1080p), fps (24–60) and the
  default export folder persist in settings (`videoExport*`).
- **Design system (§3):** dark-first token palette in `src/styles/tokens.css`
  (light overrides via `prefers-color-scheme`, stage window always dark,
  `prefers-contrast`/`prefers-reduced-motion`/`forced-colors` honored).
  A token-usage test forbids Tailwind default classes that the token reset
  would silently disable (D59).

## Rust shell (`src-tauri`)

- **IPC (D05/D28):** commands are `#[tauri::command]` functions registered
  in `ipc.rs`; tauri-specta generates committed `bindings.ts`. A cargo test
  fails on binding drift. Errors cross the boundary as
  `{ code, message, details? }` with stable codes translated in the
  frontend (`errors.<code>`); new code `silentAudio` added in S16.
- **Audio (D06/D07):** cpal output with a custom callback (no allocations,
  locks or logging in the callback). Files are fully decoded into RAM once
  (symphonia; Opus via libopus adapter; ffmpeg only as optional PATH
  fallback), resampled once per output device (rubato). The original file
  is never modified. Import rejects empty/truncated audio with no usable
  samples (S16).
- **Recording (D52/D53):** cpal input → lock-free rtrb ring → WAV writes on
  a worker thread. Takes live beside the project (`<name>.takes/`), never
  inside the `.lwh`. The gate opens only when armed; latency compensation
  aligns takes to the playhead.
- **AI (D16/D51/D58/D63):** requests run only in Rust (reqwest/rustls,
  SSE streaming, timeouts, bounded retries). Provider quirks live in
  `ai/profiles.rs` (verified live in S14d); `ai::craft` analyzes context
  lines with the offline phonetics engine (bars, syllables, stress, rhyme
  scheme incl. partner detection, devices) and derives a syllable target
  range. Keys sit in the OS keychain (portable file only on explicit opt-in);
  all error output passes a redactor.
- **ML analysis (D55):** optional _Beat This!_ models via `ort` (statically
  linked, Cargo feature `ml`, on by default). Models download only on
  click (pinned URL + SHA-256 + size), land under `<data>/user/models`, and
  every ML failure falls back to the built-in DSP analysis.
- **Updates (D61):** `tauri-plugin-updater` used from Rust only. One
  endpoint derives the GitHub repo (changelog API, portable ZIP link);
  signatures are mandatory. The release workflow treats Intel macOS as
  no-ML (no ONNX Runtime binaries exist for that target, S15 follow-up).

## Core (`crates/lwh-core`)

- `audio/` – decode (progress + cancellation), hash, resample, peak pyramid.
- `analysis/` – DSP grid/structure/key detection with tempo maps (D39):
  all time↔bar math goes through `Grid` segment helpers, mirrored in
  TypeScript (`lib/grid/grid-math.ts`) with a parity fixture. `beat_this/`
  holds the ONNX integration behind the `ml` feature.
- `phonetics/` – DE/EN pronunciation, syllables, rhyme keys/scores without
  GPL data (D49): embedded CMUdict + German rule G2P/lexicon, user
  dictionary first. WordNet (EN) and OpenThesaurus (DE, separate LGPL file)
  power offline synonyms.
- `project/` – serde schema (single source of truth) with migrations;
  `.lwh` is JSON, `.lwhz` a ZIP with audio/takes/caches.
- `timing/` – line-time computation identical to the frontend.
- `export/` – TXT/Markdown/LRC (PDF is frontend-side via pdf-lib, lazy).

## Windows, menu, shortcuts

Three windows (main, settings `#/settings`, stage) created in `windows.rs`
with portable webview profiles and persisted sizes. The native menu and the
keyboard layer read one registry (`src/lib/shortcuts/registry.ts`, D18/D29/
D30): Windows shows accelerators as text (handled by the webview keydown
layer), macOS/Linux use real accelerators with de-duplication. Settings are
a Rust-owned `settings.json` broadcast to all windows (D19); `uiScale`
(100–200 %) is applied as webview zoom by Rust (D31).

## Storage & portable mode (D20)

`AppPaths` resolves either OS-standard locations or, when `portable.flag`
(or a `data/` folder) sits next to the executable, a self-contained `data/`
tree (config, user, cache, logs, recovery). Writes are atomic
(temp file + sync + rename, original preserved on failure). The portable
ZIP ships exe + resources + flag + `LIESMICH-portable.txt`, never `data/`.

## Build, check and release

- `pnpm check` (`scripts/check.mjs`) runs format, lint, typecheck, Vitest,
  vite build, `cargo fmt/clippy/test` in parallel lanes (D56).
  `pnpm check:rust:no-ml` covers the no-ML feature set.
- One version source: `package.json`; `pnpm release:version x.y.z [--no-git]`
  propagates to Cargo workspace, `Cargo.lock` and `CHANGELOG.md` (D61).
- Tag `v*` triggers the release workflow (Windows/macOS/Linux matrix,
  signed updater artifacts, portable ZIP job); see `docs/RELEASING.md`.
- Third-party inventory is generated by `pnpm notices` (no extra tooling)
  and checked in CI.

## Security posture (§2.6)

Least-privilege Tauri capabilities (no broad `fs` scope, no asset protocol,
strict CSP, no remote scripts/fonts). Network only in Rust: explicit AI
requests, on-click model downloads, opt-out update checks. Secrets never
enter the webview, logs or repo; developer keys in `env/*.env` are handled
in-memory only by the live harness (S14d). Updates require a valid signature
from the embedded public key.

## Known limitations (honest list)

- macOS Intel builds ship without precise (ML) analysis – ONNX Runtime
  provides no suitable binaries (S15); DSP analysis applies.
- No code-signing certificates yet: SmartScreen/Gatekeeper warn on first
  launch (B39). macOS microphone permission and Linux secret service are
  CI-verified, not locally exercised on those platforms.
- Windows forced-colors mode: the timeline canvases (waveform, ruler, take
  lanes) switch to system colors (CanvasText, GrayText, Highlight) and redraw
  when the mode toggles, and the playhead/loop markers stay visible in
  Highlight; the karaoke export canvas keeps its authored stage palette
  instead of adapting.
- The karaoke video export needs platform H.264/AAC encoders via WebCodecs;
  environments without them (notably some Linux WebKitGTK builds) get an
  explanation in the dialog instead of a file. Windows (WebView2) and macOS
  are the supported targets.
- Screen-reader verification in S16 was structural (live regions, labels,
  keyboard walkthrough in the demo); NVDA is not installed on the
  development machine, so spoken output remains to be confirmed by ear.
