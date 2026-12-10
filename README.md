# LWH – Lyrics Write Helper

Desktop-App zum Schreiben von Songtexten auf einem Beat: Beat importieren, Tempo, Takt-Raster und Songstruktur erkennen, Lyrics taktgenau schreiben, Reime und Silben sehen, Karaoke-Vorschau zum laufenden Beat, eigene Stimme als Scratch-Take über den Beat aufnehmen. Offline nutzbar, KI optional mit eigenem Schlüssel.

> **Stand:** Design-System, App-Shell, Einstellungen und portable Pfade (Schritt S02). Audio-Import folgt in S03 – siehe [Umsetzungsplan](lwh_umsetzungsplan.md).

## Aufbau

| Ordner                                     | Inhalt                                                                                  |
| ------------------------------------------ | --------------------------------------------------------------------------------------- |
| [`src/`](src/)                             | Frontend: React 19, TypeScript, Vite, Tailwind CSS v4                                   |
| [`src/features/`](src/features/)           | Shell, Willkommensbildschirm, Einstellungsfenster, Tastenkürzel-Übersicht …             |
| [`src/components/ui/`](src/components/ui/) | Basiskomponenten (Radix/shadcn-Stil) auf den LWH-Tokens                                 |
| [`src/styles/`](src/styles/)               | Design-Tokens (`tokens.css`), Bewegung, Tailwind-Theme                                  |
| [`src/lib/shortcuts/`](src/lib/shortcuts/) | Befehls- und Tastenkürzel-Registry, natives Menü                                        |
| [`src/lib/backend/`](src/lib/backend/)     | einzige Verbindung zur nativen Seite (`TauriBackend`) bzw. Browser-Demo (`MockBackend`) |
| [`src-tauri/`](src-tauri/)                 | Tauri-v2-App-Shell in Rust (Commands, Fenster, Plugins)                                 |
| [`crates/lwh-core/`](crates/lwh-core/)     | reine Logik ohne Tauri: Audio, Analyse, Phonetik, Projektschema, Timing, Export         |
| [`.github/workflows/`](.github/workflows/) | CI                                                                                      |

Konzept: [`lwh_konzept_architektur.md`](lwh_konzept_architektur.md) · Bauplan, Entscheidungen und Fortschritt: [`lwh_umsetzungsplan.md`](lwh_umsetzungsplan.md) · Hinweise für KI-Agenten: [`AGENTS.md`](AGENTS.md).

## Voraussetzungen

- Node.js ≥ 24 und pnpm 12 (`corepack enable` oder eigene Installation)
- Rust stable (über `rustup`; `rust-toolchain.toml` wählt die Toolchain samt `rustfmt` und `clippy`)
- Tauri-Systemvoraussetzungen je Betriebssystem: <https://v2.tauri.app/start/prerequisites/>
  - Windows: Microsoft C++ Build Tools, WebView2 (unter Windows 11 vorinstalliert)
  - Linux: u. a. `libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libasound2-dev`

## Einrichten

```sh
pnpm install
pnpm tauri dev   # Desktop-App mit Hot Reload
```

Die erste Rust-Kompilierung dauert einige Minuten.

`pnpm dev` startet nur das Frontend unter <http://localhost:1420>. Im normalen Browser läuft es mit dem `MockBackend` (Demo-Daten, keine nativen Funktionen) – praktisch für UI-Arbeit, Tests und Screenshots:

- <http://localhost:1420/?demo=1> öffnet direkt das Demo-Projekt,
- `?platform=macos|windows|linux` simuliert die Plattform (Schriftgrößen, Kürzel-Anzeige, Titelleiste),
- `#/settings` zeigt das Einstellungsfenster (öffnet sich im Demo-Modus als zweiter Tab).

## Portabler Modus

Liegt neben der ausführbaren Datei eine Datei `portable.flag` oder ein Ordner `data/`, speichert LWH Einstellungen, Protokolle, Cache und Webview-Daten ausschließlich in `data/` (macOS: auch neben dem `.app`-Bundle). Sonst nutzt LWH die Standardordner des Betriebssystems.

## Scripts

| Script                              | Zweck                                                                         |
| ----------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm dev`                          | Vite-Dev-Server (Browser-Demo)                                                |
| `pnpm tauri dev`                    | Desktop-App im Entwicklungsmodus                                              |
| `pnpm tauri build`                  | Release-Build mit Installern (`target/release/bundle/`)                       |
| `pnpm build`                        | Typprüfung + Frontend-Build nach `dist/`                                      |
| `pnpm check`                        | **alle Quality-Gates**: Format, Lint, Typen, Tests (TS + Rust), Clippy, Build |
| `pnpm lint` / `pnpm typecheck`      | ESLint / TypeScript                                                           |
| `pnpm format` / `pnpm format:check` | Prettier + `cargo fmt` / nur prüfen                                           |
| `pnpm test` / `pnpm test:watch`     | Vitest                                                                        |
| `pnpm test:rust`                    | `cargo fmt --check`, `clippy -D warnings`, `cargo test` für den Workspace     |
| `pnpm bindings`                     | TypeScript-Bindings für die IPC aus Rust neu erzeugen                         |
| `pnpm test:ui`                      | Playwright gegen den Browser-Demo-Modus (Screenshots hell/dunkel × DE/EN)     |
| `pnpm release:version <x.y.z>`      | Version setzen (package.json → Cargo, CHANGELOG), lokaler Commit + Tag        |
| `pnpm release:portable`             | portable Windows-ZIP aus dem Release-Build packen                             |
| `pnpm notices`                      | Drittanbieter-Inventar in `docs/THIRD_PARTY_NOTICES.md` neu erzeugen          |

## Typisierte IPC

Commands werden in Rust mit `#[tauri::command]` geschrieben und in [`src-tauri/src/ipc.rs`](src-tauri/src/ipc.rs) registriert. [tauri-specta](https://github.com/specta-rs/tauri-specta) erzeugt daraus [`src/lib/backend/bindings.ts`](src/lib/backend/bindings.ts) (eingecheckt, nicht von Hand bearbeiten). Nach jeder Änderung an Commands oder IPC-Typen `pnpm bindings` ausführen – `cargo test` schlägt fehl, solange die Datei veraltet ist.

## Lizenz

[MIT](LICENSE) © 2026 Collin Lerche (zfzfg). Schriften, Daten und Bibliotheken anderer: [THIRD_PARTY_NOTICES](docs/THIRD_PARTY_NOTICES.md).

## Releases

Installer (Windows, macOS, Linux), portable Windows-ZIP und signierte Updates entstehen über GitHub Actions aus einem Tag – Ablauf in [docs/RELEASING.md](docs/RELEASING.md), Änderungen in [CHANGELOG.md](CHANGELOG.md).
