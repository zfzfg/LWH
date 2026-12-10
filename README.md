# LWH – Lyrics Write Helper

Desktop-App zum Schreiben von Songtexten auf einem Beat: Beat importieren,
Tempo, Takt-Raster und Songstruktur erkennen, Lyrics taktgenau schreiben,
Reime und Silben sehen, Karaoke-Vorschau zum laufenden Beat, eigene Stimme
als Scratch-Take über den Beat aufnehmen. Offline nutzbar, KI optional mit
eigenem Schlüssel. Für Windows, macOS und Linux.

![Arbeitsfläche](docs/screenshots/workspace-dark-de.png)

> **Stand:** Version 1.0.0 – alle Funktionen (Audio, Analyse, Editor, Reime,
> Karaoke/Bühne, Takes, KI, Exporte, Updates, Portable) sind umgesetzt und
> getestet. Details zum Bauverlauf: [Umsetzungsplan](lwh_umsetzungsplan.md).

## Funktionen

- **Beat importieren:** MP3, WAV, FLAC, AAC/M4A, OGG/Opus u. a. per Dialog
  oder Drag & Drop; die Originaldatei bleibt unverändert; Wiedergabe mit
  Loop, Lautstärke und Geräteauswahl.
- **Tempo, Takt und Struktur:** automatische BPM-, Beat- und Taktart-
  Erkennung inklusive Tempowechseln (Tempo-Map), ×2/÷2 und Tap-Tempo,
  Metronom mit Einzähler; Songstruktur-Erkennung, Vocal-Space-Empfehlung
  und Tonart; alles von Hand korrigierbar mit Rückgängig. Optional
  präzisere Analyse mit _Beat This!_-Modellen (auf Klick herunterladen,
  Windows/macOS Apple Silicon/Linux; Intel-Mac ohne ML).
- **Lyric-Sheet, das den Takt kennt:** ein Editor je Sektion, Zeile = Takt
  (½ · 1 · 2 Takte je Zeile), Pausentakte, Silbenzähler und Flow-Meter,
  Suchen/Ersetzen, Song-Infos und Notizen. Sektionstypen (Name, Farbe,
  Takte pro Zeile) sind in den Einstellungen anpassbar.
- **Reime als Textmarker:** End- und Binnenreime farbig mit Schema-
  Buchstaben, Vokalmodus, Reime-Tab mit Vorschlägen und Synonymen (Deutsch
  und Englisch, offline), eigenes Aussprache-Wörterbuch.
- **Karaoke & Bühne:** Karaoke-Vorschau mit Wort-Wipe, Tap-to-Sync und
  Timing-Aufnahme für Zeilenzeiten, dunkles Bühnenfenster für den zweiten
  Bildschirm.
- **Scratch-Takes:** Stimme über den Beat aufnehmen (auch im Loop), Takes
  anhören, mischen, benennen und löschen; automatischer Latenzausgleich.
- **KI-Assistent (optional, eigener Schlüssel):** nächste Zeile,
  Vervollständigung, Umschreibung, Reime im Kontext und freie Anfragen –
  mit Kontext aus Takten, Silben, Betonung und Reimschema. Schlüssel im
  Schlüsselbund des Systems; nichts wird automatisch eingefügt; ohne KI
  voll nutzbar. Anbieter u. a. OpenAI, Anthropic, Google Gemini, Z.ai,
  Experiential Labs, Muse (Meta), Ollama lokal.
- **Projekte:** `.lwh` (Text) und `.lwhz` (Paket mit Audio und Takes),
  Autosave mit Wiederherstellung, „Zuletzt geöffnet“, Export als TXT,
  Markdown, LRC und PDF.
- **Updates:** signierte Updates mit Hinweis unter der Werkzeugleiste,
  Änderungsliste seit der installierten Version, Download mit Fortschritt;
  portable Versionen bekommen den Link zur neuen ZIP. Abschaltbar.
- **Bedienung:** Deutsch und Englisch, hell/dunkel nach System,
  Oberflächengröße 100–200 %, vollständig per Tastatur bedienbar,
  Screenreader-freundliche Statusansagen, natives Menü, Onboarding-Tipps
  ohne Tour. Die komplette Anleitung steht in der App unter Hilfe →
  „LWH-Hilfe“ ([DE](docs/USER_GUIDE.de.md) / [EN](docs/USER_GUIDE.en.md)).

## Installation

Aus den [Releases](https://github.com/zfzfg/LWH/releases): Installer für
Windows (NSIS und MSI), macOS (DMG) und Linux (AppImage, deb) – oder die
**portable Windows-ZIP**: entpacken, `lwh.exe` starten, fertig. Die portable
Version speichert alles im Ordner `data/` neben der Exe (Einstellungen,
Cache, Modelle) und eignet sich auch für den USB-Stick; Details in der
Anleitung (Abschnitt „Portabel nutzen“). Ohne Codesignatur-Zertifikat
warnen SmartScreen/Gatekeeper ggf. beim ersten Start („Weitere Infos“ →
„Trotzdem ausführen“ / „Öffnen“).

## Aus dem Quellcode bauen

Voraussetzungen: Node.js ≥ 24 + pnpm 12, Rust stable (siehe
`rust-toolchain.toml`), je Betriebssystem die
[Tauri-Voraussetzungen](https://v2.tauri.app/start/prerequisites/)
(Windows: C++ Build Tools + WebView2; Linux u. a. `libwebkit2gtk-4.1-dev
libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
libasound2-dev`).

```sh
pnpm install
pnpm tauri dev   # Desktop-App mit Hot Reload (erste Rust-Kompilierung: Minuten)
```

Für signierte Update-Artefakte braucht der Release-Build
`TAURI_SIGNING_PRIVATE_KEY` (Inhalt oder Pfad zum Schlüssel) und
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` – ohne privaten Schlüssel einfach
lokal ohne Updater-Artefakte bauen und testen (Entwicklung, Smoke-Tests),
Details in
[docs/RELEASING.md](docs/RELEASING.md).

`pnpm dev` startet nur das Frontend unter <http://localhost:1420> im
Browser-Demo-Modus (`MockBackend`, keine nativen Funktionen) – praktisch
für UI-Arbeit, Tests und Screenshots:

- <http://localhost:1420/?demo=1> öffnet das Demo-Projekt,
- `?demo=worst` zeigt Worst-Case-Daten (lange Namen, Emoji/CJK/RTL),
- `?platform=macos|windows|linux` simuliert die Plattform,
- `?update=available|none|error|notConfigured` und `&portable=1`
  simulieren Update-Zustände,
- `#/settings` zeigt das Einstellungsfenster als zweiten Tab.

## Aufbau

| Ordner                                     | Inhalt                                                                                  |
| ------------------------------------------ | --------------------------------------------------------------------------------------- |
| [`src/`](src/)                             | Frontend: React 19, TypeScript, Vite, Tailwind CSS v4                                   |
| [`src/features/`](src/features/)           | Shell, Editor, Timeline, Inspektor, Karaoke, Einstellungen, Updates, Hilfe …            |
| [`src/components/ui/`](src/components/ui/) | Basiskomponenten (Radix/shadcn-Stil) auf den LWH-Tokens                                 |
| [`src/lib/backend/`](src/lib/backend/)     | einzige Verbindung zur nativen Seite (`TauriBackend`) bzw. Browser-Demo (`MockBackend`) |
| [`src/lib/shortcuts/`](src/lib/shortcuts/) | Befehls- und Tastenkürzel-Registry, natives Menü                                        |
| [`src-tauri/`](src-tauri/)                 | Tauri-v2-App-Shell in Rust (Commands, Audio-Engine, KI, Updater)                        |
| [`crates/lwh-core/`](crates/lwh-core/)     | reine Logik ohne Tauri: Audio, Analyse, Phonetik, Projektschema, Timing, Export         |
| [`docs/`](docs/)                           | Benutzeranleitungen, Architektur, Releasing, Drittanbieter                              |
| [`.github/workflows/`](.github/workflows/) | CI und Release-Pipeline                                                                 |

Konzept: [`lwh_konzept_architektur.md`](lwh_konzept_architektur.md) ·
Architektur-Ist-Stand: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) ·
Bauplan, Entscheidungen und Fortschritt: [`lwh_umsetzungsplan.md`](lwh_umsetzungsplan.md) ·
Hinweise für KI-Agenten: [`AGENTS.md`](AGENTS.md).

## Scripts

| Script                          | Zweck                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------ |
| `pnpm dev`                      | Vite-Dev-Server (Browser-Demo)                                                 |
| `pnpm tauri dev`                | Desktop-App im Entwicklungsmodus                                               |
| `pnpm tauri build`              | Release-Build mit Installern und Updater-Artefakten (`target/release/bundle/`) |
| `pnpm build`                    | Typprüfung + Frontend-Build nach `dist/`                                       |
| `pnpm check`                    | **alle Quality-Gates**: Format, Lint, Typen, Tests (TS + Rust), Clippy, Build  |
| `pnpm check:rust:no-ml`         | Rust-Checks ohne ML-Feature                                                    |
| `pnpm test` / `pnpm test:watch` | Vitest                                                                         |
| `pnpm test:ui`                  | Playwright gegen den Browser-Demo-Modus (Screenshots hell/dunkel × DE/EN)      |
| `pnpm test:ui:review`           | Volle UI-Review-Matrix mit Overflow-Detektor (S14e1/S16)                       |
| `pnpm test:ai:live`             | Live-KI-Test gegen echte Anbieter (nur lokal, Schlüssel nur in-memory)         |
| `pnpm bindings`                 | TypeScript-Bindings für die IPC aus Rust neu erzeugen                          |
| `pnpm release:version <x.y.z>`  | Version setzen (package.json → Cargo, CHANGELOG), lokaler Commit + Tag         |
| `pnpm release:portable`         | portable Windows-ZIP aus dem Release-Build packen                              |
| `pnpm notices`                  | Drittanbieter-Inventar in `docs/THIRD_PARTY_NOTICES.md` neu erzeugen           |

## Typisierte IPC

Commands werden in Rust mit `#[tauri::command]` geschrieben und in
[`src-tauri/src/ipc.rs`](src-tauri/src/ipc.rs) registriert. tauri-specta
erzeugt daraus [`src/lib/backend/bindings.ts`](src/lib/backend/bindings.ts)
(eingecheckt, nicht von Hand bearbeiten). Nach jeder Änderung an Commands
oder IPC-Typen `pnpm bindings` ausführen – `cargo test` schlägt fehl,
solange die Datei veraltet ist.

## Datenschutz

Keine Telemetrie. Das Netz wird nur für ausdrückliche KI-Anfragen,
Modell-Downloads auf Klick und die abschaltbare Update-Prüfung genutzt –
immer aus dem Rust-Teil, nie aus der Oberfläche. KI-Schlüssel liegen im
Schlüsselbund des Betriebssystems (portabel nur per Opt-in neben LWH).
Details: Benutzeranleitung, Abschnitt „KI-Assistent“.

## Lizenz

[MIT](LICENSE) © 2026 Collin Lerche (zfzfg). Schriften, Daten und
Bibliotheken anderer: [THIRD_PARTY_NOTICES](docs/THIRD_PARTY_NOTICES.md).
