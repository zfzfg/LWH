# LWH (Lyrics Write Helper) – Umsetzungsplan

> **Archiviert (2026-12-10):** Dieser Plan ist mit S16 vollständig abgeschlossen (v1.0.0) und ins Archiv verschoben worden. Er ist ein historischer Stand – **nicht mehr fortzuschreiben**. Verbindlich für weitere Arbeit ist [`AGENTS.md`](../../AGENTS.md); die gebaute Architektur steht in [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md). Entscheidungen (D01–D64, §1) und Backlog (§6) unten bleiben Referenz zum Nachschlagen.

> **Zweck:** Ausführbarer Bauplan für LWH auf Basis von [`lwh_konzept_architektur.md`](lwh_konzept_architektur.md).
> **Ausführung:** Verschiedene KI-Agenten arbeiten die Schritte **nacheinander** ab – ein großer Schritt pro Sitzung, **genau ein Commit pro Schritt auf `main`**, danach wird der Schritt hier abgehakt und dokumentiert.
> **Stand:** Plan v2.0 · kompakte Neufassung vom 2026-12-10, fortgeschrieben bis S15 (D63) · wird von jedem Schritt fortgeschrieben.
> **Archiv:** Plan v1.0 mit allen Aufgaben, Erledigt-Blöcken, Messwerten und Begründungen von S00–S14c liegt **unverändert** unter [`lwh_umsetzungsplan-v1.md`](lwh_umsetzungsplan-v1.md). Die Datei ist ein historischer Stand: **nie bearbeiten, kürzen oder umformatieren** (sie ist deshalb in `.prettierignore`). Nachschlagen per Suche nach `### S0x` bzw. `| D4x |`.
> **Das Konzept bleibt unverändert** (Referenz). Abweichungen und Präzisierungen stehen ausschließlich in diesem Plan.

## Statusübersicht

| ID | Schritt | Status | Datum | Ausgeführt von |
|---|---|---|---|---|
| S00–S14c | 23 abgeschlossene Schritte: Fundament, Audio, Raster/Tempo-Map, Struktur, Editor, Karaoke, Projekte, Phonetik, Reime, KI (BYOK), Takes, ML-Analyse, Build-Optimierung (Kurzübersicht §5.1, Details im Archiv) | ✅ erledigt | 2026-12-09 – 2026-12-10 | mehrere Agenten (s. §5.1) |
| S14d | KI-Provider-Test & Anpassung *(Zwischenschritt vor S15)* | ✅ erledigt | 2026-12-10 | Muse Ember 1.1 (Muse Code) |
| S14e | Frontend-UI-Check, Polishing & Verbesserungsimplementierung *(Zwischenschritt vor S15)* | ✅ erledigt | 2026-12-10 | Muse Ember 1.1 (Muse Code) |
| S14e1 | Review-Werkzeuge + Critical-/High-/Medium-Fixes (Text-Passform, 200 %, Keyring-Korrektur) | ✅ erledigt | 2026-12-10 | Muse Ember 1.1 (Muse Code) |
| S14e2 | Onboarding-Hinweise, Microcopy-/Terminologie-Liste, Zustandsinventar, Low-/Motion-Polish | ✅ erledigt | 2026-12-10 | Muse Ember 1.1 (Muse Code) |
| S15 | Distribution: Icons, Portable, Updater, Release-Pipeline (+ Sektionstypen von Hand, kontextbewusste KI) | ✅ erledigt | 2026-12-10 | Claude Opus 5.5 (Claude Code) |
| S16 | Abschluss: Final-Check, A11y-/Edge-Case-Audit, Performance, Doku, v1.0.0 | ✅ erledigt | 2026-12-10 | Muse Ember 1.1 (Muse Code) |

Legende: ⬜ offen · ✅ erledigt · ⚠️ teilweise erledigt (Rest eingeplant) · ⏭️ übersprungen (mit Begründung) · 🔀 in Teilschritte aufgeteilt

**Start-Prompt für jede KI-Sitzung** (vom Nutzer einzufügen):

> Lies `AGENTS.md` und danach `lwh_umsetzungsplan.md` (Abschnitt 0 genau befolgen). Führe den nächsten offenen Schritt vollständig aus: implementieren, testen, im Plan abhaken, den Erledigt-Block mit allen Abweichungen ausfüllen, dann genau ein Commit auf `main`. Abweichungen vom Plan sind erlaubt, wenn sie das Ergebnis verbessern – dokumentiere sie.

**Inhalt:** 0 Ausführungsprotokoll · 1 Leitentscheidungen · 2 Architektur-Kurzreferenz (inkl. 2.5 Leistungsbudgets, 2.6 Sicherheit) · 3 Design-System · 4 Konventionen & Umgebung · 5 Schritte (5.1 Kurzübersicht S00–S14c · 5.2 Übergabewissen · S14d · S14e · S15 · S16) · 6 Backlog · 7 Risiken · 8 Konzept-Abdeckung · 9 Plan-Änderungsprotokoll

---

## 0. Ausführungsprotokoll (verbindlich für jede KI)

### 0.1 Grundsätze

- Du bist eine von mehreren KIs, die nacheinander an LWH bauen. Was du nicht in Code, Tests, Commit oder in diesem Plan hinterlässt, ist für die nächste KI verloren.
- Jeder Commit hinterlässt einen **bauenden, getesteten** Stand.
- Qualität vor Tempo: lieber einen Schritt sauber in Teilschritte aufteilen als einen halbfertigen Stand committen.
- Du darfst und sollst den Plan verbessern (→ 0.4) – nachvollziehbar dokumentiert. Das Archiv (`docs/archive/`) wird nie verändert.

### 0.2 Ablauf pro Sitzung

1. **Orientieren**
   - `git status` (sollte sauber sein) und `git log --oneline -20`.
   - Uncommittete Änderungen (abgebrochene Sitzung)? Erst ansehen (`git diff`), dann übernehmen und im Erledigt-Block erwähnen oder per `git stash` sichern. **Nie ungesehen verwerfen.**
   - Diesen Plan lesen: Abschnitte 0–4 vollständig, §5.1 und §5.2 (sie fassen die Erledigt-Blöcke von S00–S14c zusammen und ersetzen deren Lektüre), die Erledigt-Blöcke der hier abgeschlossenen Schritte (ab S14d), dann den aktuellen Schritt. Das Archiv nur gezielt lesen (Messwerte, ausführliche Begründungen, frühere Abweichungen).
   - Nächster Schritt = erste Zeile mit ⬜ oder ⚠️ in der Statusübersicht, deren Voraussetzungen erfüllt sind.
2. **Umgebung prüfen:** Werkzeugversionen (§4.1), `pnpm install`, `pnpm check` muss vor Beginn grün sein. Ist es rot, reparierst du das zuerst und dokumentierst es als 🔧.
3. **Umsetzen:** alle Aufgaben des Schritts, Tests parallel schreiben. Bibliotheksversionen und APIs gegen die aktuelle Doku prüfen – der Plan nennt bewusst kaum Versionsnummern.
4. **Verifizieren:** Quality-Gates (§0.5), Akzeptanzkriterien, bei UI-Schritten die Design-Checkliste (§3.11) und Screenshot-Prüfung im Browser-Demo-Modus (`pnpm test:ui`, Screenshots unter `test-results/screens/` ansehen).
5. **Plan fortschreiben:** Checkboxen abhaken, Statusübersicht aktualisieren, Erledigt-Block ausfüllen (§0.6), neue Entscheidungen in §1 anhängen (fortlaufend, nächste freie Nummer **D65**), spätere Schritte anpassen falls nötig (markiert mit `✎ S1x:`), Ideen ins Backlog (§6, nächste freie Nummer **B44**).
6. **Committen** (§0.7): genau ein Commit auf `main` mit Code **und** Plan-Update.
7. **Berichten:** kurze Zusammenfassung an den Nutzer – was gebaut wurde, was abweicht, was als Nächstes kommt und was der Nutzer ggf. selbst tun muss (z. B. API-Schlüssel, GitHub-Secrets, Signaturschlüssel sichern).

### 0.3 Git-Regeln

- Arbeiten ausschließlich auf `main`. Keine Branches, kein `rebase`, kein `push --force`, kein `--amend` auf Commits früherer Schritte, kein `reset --hard` ohne vorherige Prüfung.
- Push nur, wenn der Nutzer es ausdrücklich verlangt (Remote `origin` = GitHub-Repo „LWH“, siehe S15).
- Vor dem Commit `git status` und `git diff --stat` prüfen: keine Secrets, keine Build-Artefakte, keine großen Binärdateien außer erlaubten Fixtures/Fonts/Icons, **keine urheberrechtlich geschützten Audios oder Songtexte**.
- **Secrets:** `env/api-keys.env` (und jede andere `env/*.env`) ist gitignored und wird **nie** geöffnet, gelesen, ausgegeben, geloggt oder committet – Details §2.6. Als Vorlage dient ausschließlich `env/api-keys.env.example`.
- Zeilenenden regelt `.gitattributes` (LF) – nicht umstellen.

### 0.4 Abweichungsrecht

Der Plan ist eine sorgfältige Ausgangslage, kein Dogma. Du darfst abweichen, wenn es das Ergebnis verbessert oder etwas sonst nicht funktioniert. Regeln:

1. **Jede Abweichung dokumentieren** – im Erledigt-Block mit Typ:
   - 🔧 **Korrektur** – der Plan war so nicht umsetzbar oder falsch (API geändert, Crate unbrauchbar, Denkfehler).
   - ✨ **Verbesserung** – bessere Lösung als geplant (Architektur, UX, Performance, Einfachheit).
   - ⏩ **Verschoben** – Aufgabe in einen späteren Schritt oder ins Backlog verschoben (mit Ziel-ID).
2. **Begründung und Auswirkung** angeben. Betrifft die Abweichung spätere Schritte, passe deren Text direkt an und markiere die Stelle mit `✎ S1x: …`.
3. **Konzept-Features nicht still streichen.** Wegfall nur mit Begründung und Backlog-Eintrag.
4. **Entscheidungen früherer Schritte** (Tabelle §1) nur mit starker Begründung revidieren; die alte Entscheidung als „ersetzt durch Dxx“ markieren, nicht löschen.
5. Kein Scope-Creep in spätere Schritte, außer es ist für den aktuellen Schritt nötig.
6. Größere Umbauten am Plan (Schritte zusammenlegen, neu ordnen) zusätzlich im Plan-Änderungsprotokoll (§9) vermerken.

### 0.5 Definition of Done & Quality-Gates

Ein Schritt ist erledigt, wenn:

- alle Aufgaben erledigt oder begründet verschoben und alle Akzeptanzkriterien erfüllt sind (oder eine begründete Ausnahme dokumentiert ist);
- `pnpm check` grün ist – es führt (`scripts/check.mjs`, Frontend- ∥ Rust-Lane, D56) aus: `format:check`, `lint` (`--max-warnings 0`), `typecheck`, Vitest, `vite build`, `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (Standard-Features inkl. `ml`, D55);
- bei Änderungen an Cargo-Features/-Abhängigkeiten zusätzlich `pnpm check:rust:no-ml` grün ist;
- bei UI-Änderungen `pnpm test:ui` (Playwright gegen den Browser-Demo-Modus, 4 Projekte hell/dunkel × DE/EN) grün ist und die Screenshots angesehen wurden;
- bei Änderungen an IPC-Typen `pnpm bindings` gelaufen ist (der Bindings-Test scheitert sonst, D28);
- bei Änderungen an Bundling, Konfiguration, Plugins oder Ressourcen `pnpm tauri build` erfolgreich ist (Windows);
- der Smoke-Test `pnpm tauri dev` ohne Panics und ohne Fehler in Terminal und Webview-Konsole läuft;
- bei UI-Schritten alle Texte in DE und EN vorliegen, alles per Tastatur bedienbar ist, Reduced Motion respektiert wird und die Design-Checkliste §3.11 abgehakt ist;
- der Plan fortgeschrieben ist und genau ein Commit existiert.

Neue Logik bekommt Unit-Tests; jeder Bugfix bekommt einen Regressionstest (der ohne den Fix scheitert).

### 0.6 Vorlage Erledigt-Block

Ersetze im Schritt die Zeile `> **Status:** ⬜ offen` durch:

```markdown
> **Status:** ✅ erledigt · **Datum:** JJJJ-MM-TT · **Ausgeführt von:** <Modell> (<Werkzeug>) · **Commit:** `<Commit-Betreff>`
>
> **Zusammenfassung:** 2–5 Sätze, was jetzt funktioniert.
>
> **Abweichungen vom Plan:**
> - 🔧 Korrektur: … — Grund: … — Auswirkung: …
> - ✨ Verbesserung: … — Grund: … — Auswirkung: …
> - ⏩ Verschoben: … → S1x / B3x — Grund: …
> *(oder „keine“)*
>
> **Angepasste spätere Schritte:** S1x (…) *(oder „keine“)*
> **Verifikation:** `pnpm check` ✅ · `pnpm test:ui` ✅/– · `pnpm tauri build` ✅/– · Tests: N Rust / M TS · manuell: …
> **Design-Checkliste §3.11:** ✅ / – (nur UI-Schritte)
> **Bekannte Probleme / offene Punkte:** … *(oder „keine“)*
> **Hinweise für den nächsten Schritt:** …
```

Nicht umgesetzte Aufgaben bleiben `- [ ]` und werden im Erledigt-Block begründet bzw. mit Ziel-ID verschoben. Den Commit-Hash kannst du nicht eintragen (er entsteht erst mit dem Commit) – der Commit ist über den Scope im Log auffindbar: `git log --grep "(S14d)"`.

### 0.7 Commit-Konvention

Conventional Commits, Scope = Schritt-ID, Betreff auf Englisch, höchstens 72 Zeichen:

```text
feat(S14d): live-verified ai providers with quirk-aware adapters

- live harness reads env/api-keys.env in memory, redacts all output
- provider profiles for z.ai, openai, compatible endpoints, …
- plan: S14d checked off, deviations documented

Plan-Step: S14d
```

Typen: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`. Eigene Attributionszeilen (z. B. `Co-Authored-By`) nach den Regeln des jeweiligen KI-Werkzeugs.

### 0.8 Teilschritte, Zusammenlegen, optionale Schritte

- Ist ein Schritt für eine Sitzung zu groß: in `S1xa`, `S1xb` … aufteilen (Statusübersicht + Abschnitt), den erledigten Teil sauber abschließen und committen. Status des Hauptschritts: 🔀. Für S14e ist eine Aufteilung ausdrücklich vorgesehen (s. dort).
- Mehrere Schritte in einer Sitzung sind erlaubt – aber ein Commit pro Schritt.
- Zwischenschritte auf Nutzerwunsch (wie S06b/S06c/S13b/S14b/S14c/S14d/S14e) bekommen einen Buchstaben-Suffix und einen Eintrag in §9.

---

## 1. Leitentscheidungen

Kompakte Übersicht der aktiven Entscheidungen; ausführliche Fassungen mit Begründung und Messwerten stehen im Archiv (§1 dort). Neue Entscheidungen fortlaufend anhängen (**ab D64**), ersetzte nicht löschen, sondern markieren. Bei Konflikt zwischen Kurzfassung und Archiv-Langfassung gilt die Langfassung, außer eine spätere D-Nummer ersetzt sie ausdrücklich.

| ID | Entscheidung (Kurzfassung) | Seit |
|---|---|---|
| D01 | Repo-Root = Workspace-Ordner; „LWH“ = Produktname und Name des späteren GitHub-Repos. | S00 |
| D02 | pnpm 12.x, Node ≥ 24, Rust stable, Edition 2024. | S00 |
| D03 | Cargo-Workspace: `crates/lwh-core` (reine Logik ohne Tauri, CLI-Beispiele) + `src-tauri` (App-Shell). | S00 |
| D04 | Frontend greift nur über `src/lib/backend` (Interface `Backend`) auf Tauri zu; `MockBackend` für Browser-Demo, Tests und Screenshots. | S00 |
| D05 | Typisierte IPC über tauri-specta v2, generierte Bindings eingecheckt (Fallback ts-rs). | S00 |
| D06 | Wiedergabe in Rust (cpal, eigener Callback), Audio vollständig dekodiert im RAM, einmal per rubato resampelt; kein Webview-Audio. | S00 |
| D07 | Dekodierung mit symphonia 0.6; Opus über `symphonia-adapter-libopus`; ffmpeg nur optionaler PATH-Fallback, nie gebündelt. | S00 |
| D08 | Tempo, Beats, Downbeats, Struktur per eigener DSP in Rust; ONNX nur ergänzend (D55). | S00 |
| D09 | ~~Raster mit konstantem Tempo~~ – **ersetzt durch D39**. | S00 |
| D10 | Sektionen bilden eine lückenlose Partition ab dem ersten Downbeat; Audio davor ist „Vorlauf“. | S00 |
| D11 | Eigener Canvas-Wellenform-Renderer (Peaks-Pyramide), kein wavesurfer.js. | S00 |
| D12 | Editor: CodeMirror 6, eine Instanz pro Sektion, optisch ein durchgehendes Lyric-Sheet. | S00 |
| D13 | Zeile ↔ Takt: Standard 1 Zeile = 1 Takt, je Sektion ½ · 1 · 2 Takte; Leerzeile = Pausentakt. | S00 |
| D14 | Projektschema in Rust (serde) als Single Source of Truth inkl. Migrationen; `.lwh` = JSON, `.lwhz` = ZIP mit Audio (+ Takes, Caches). | S00 |
| D15 | Phonetik in Rust; **keine GPL-Daten oder -Crates** (eSpeak NG ausgeschlossen). | S00 |
| D16 | KI-Aufrufe ausschließlich aus Rust (reqwest/rustls); API-Schlüssel im OS-Schlüsselbund; der Webview sieht nie Schlüssel. | S00 |
| D17 | Erscheinungsbild folgt dem System, keine App-eigene Umschaltung; Bühnenfenster immer dunkel; Design dunkel-zuerst. | S00 |
| D18 | Natives Menü über die Tauri-Menü-API, jeder Befehl dort erreichbar; zentrale Shortcut-Registry (D29/D30). | S00 |
| D19 | Einstellungen als eigenes Fenster; `settings.json` in Rust, Änderungen per Event `settings://changed` an alle Fenster. | S00 |
| D20 | `AppPaths` mit Portable-Erkennung (`portable.flag` → alles unter `data/`). | S00 |
| D21 | Globale Undo/Redo-Historie für Raster, Struktur, Timing; Text-Undo je CodeMirror-Instanz; ein Router entscheidet nach Fokus (D37/D42). | S00 |
| D22 | TXT/MD/LRC-Export in `lwh-core`, PDF im Frontend mit pdf-lib + eingebetteter Schrift (lazy, D48). | S00 |
| D23 | Karaoke-Vollbild als eigenes **Bühnenfenster** (zweiter Bildschirm in der Booth). | S00 |
| D24 | Keine Telemetrie; Netzwerk nur für ausdrückliche KI-Anfragen, Modell-Downloads auf Klick (D55) und die abschaltbare Update-Prüfung. | S00 |
| D25 | UI-Texte nur über i18n (DE/EN); Code, Kommentare, Commits Englisch; Plan und Protokolle Deutsch. | S00 |
| D26 | Design-These „Ein Lyric-Sheet, das den Takt kennt“: Chrome nativ und ruhig, Farbe in der Inhaltsebene, Signatur = Textmarker-Reime (§3). | S00 |
| D27 | Toolchain-Pins: TypeScript 6.0.x, ESLint 9.x, tauri-specta `=2.0.0-rc.30` / specta `=2.0.0-rc.29` / specta-typescript `=0.0.16`, Tauri 2.x. | S01 |
| D28 | Bindings per `pnpm bindings`; `src-tauri/tests/bindings.rs` lässt `cargo test` bei Drift scheitern; Bindings von Prettier/ESLint ausgenommen. | S01 |
| D29 | Menü je Plattform: Windows zeigt Kürzel nur als Text (ausgeführt vom Keydown-Handler, eigene Zwischenablage-Befehle); macOS/Linux echte Accelerators + 150-ms-Dedupe; Einzeltasten (Leertaste, K, T, J, R) nie als Accelerator und nur außerhalb von Textfeldern. | S02 |
| D30 | `src/lib/shortcuts/registry.ts` listet **alle** Befehle (ID, Kategorie, Tasten je Plattform, `since`); Features melden Handler per `useCommand(id, run, { enabled, labelKey })`; ohne Handler deaktiviert; Labels aus `commands.<id>` (+ `_mac`). | S02 |
| D31 | Oberflächengröße `uiScale` 100–200 % als Webview-Zoom aller Fenster (Rust); Fensterzustand (`windowState`, Außenmaße) speichert nur Rust. | S02 |
| D32 | `data-platform` synchron aus dem User-Agent, bestätigt per `app_info.platform`; Browser-Demo `?platform=…`; kein plugin-os. | S02 |
| D33 | CSP `style-src 'self' 'unsafe-inline'` (Sonner/Radix), Skripte streng `'self'`. | S02 |
| D34 | `src/lib/backend/default-settings.json` = `Settings::default()` (Test `frontend_default_settings_match`); tolerantes Lesen, defekte Datei → `settings.json.broken` + Standard. | S02 |
| D35 | `bpm` zählt Beat-Einheiten (`beatSec = 60/bpm`, `barSec = beatsPerBar × beatSec`) – in TS, Engine und Analyse einheitlich. | S05 |
| D36 | Analyse-Zeitkalibrierung (Flux-Peak-Lage, Tiefband-Meter, RMS-Phasenfeinjustierung); Cache-Dateinamen NTFS-sicher `<hash-hex>-vN.json`. | S05 |
| D37 | Historie: Closure-Einträge mit vollständigen i18n-Labels; kontinuierliche Edits nach 700 ms Ruhe als **ein** Eintrag; Undo-Router: Textfeld vor globaler Historie. | S05 |
| D38 | Struktur-Analyse (Novelty + Clustering) und reine Sektions-Ops (`lib/structure/section-ops.ts`, `store/structure-actions.ts`) mit Partitions-Invariante; Löschen verschiebt Text nach `orphanedLyrics`. | S06 |
| D39 | **Tempo-Map:** `Grid.tempoSegments` (leer = konstant); alle Zeit↔Takt-Umrechnungen stückweise über `Grid::bar_start_sec/…` (Rust) bzw. `barStartSec/barSecondsAt/barIndexAtSec/beatTimeSec` (TS); `Grid.bpm` = Tempo von Segment 0. Ersetzt D09. | S06b |
| D40 | Metrische Ebene wie Musiker zählen: Halbtempo-Präferenz über 160 BPM, 4/4 gewinnt knappe 2/4- bzw. 6/8-Entscheidungen; Segment-Phase aus den globalen Taktlinien. | S06c |
| D41 | Sektionen bleiben bei Raster-Änderungen an ihrer Stelle im Audio (`requantizeSections`), Partition endet mit dem Audio; Grid + Sektionen = ein Historien-Eintrag. | S06c |
| D42 | Editor-Datenfluss: Projekt-Store = Quelle der Wahrheit, Tippen schreibt sofort durch (`setSectionLyrics`), Undo-Router fragt zuerst `focusedEditor()`; `restoreSectionsKeepingText`; `useStructuralProject` ändert sich bei reinem Text nicht. | S07 |
| D43 | Phonetik-API `phonetics_analyze_lines` mit UTF-16-Offsets hinter Trait `PhoneticBackend`; Frontend-`SyllableService` (Debounce, Batch, LRU). | S07 |
| D44 | Editor-Tastatur: CodeMirror-Bindungen werden um Registry-Kürzel bereinigt (abgeleitet, Test je Plattform); ↑/↓ an Sektionsrändern wechselt die Sektion; Gutter „9“, „9½“, „9–10“, „+n“. | S07 |
| D45 | Karaoke: gecachte `TimingMap` + Binärsuche, Wort-Wipe per `clip-path` direkt aus dem rAF-Loop; Bühnen-Sync per `stage://snapshot`; Playback-Status-Subscriptions je Fensterlabel. | S08 |
| D46 | Downbeat-Phase & Intro-Erkennung am Liedanfang (eigene Phasenbewertung für Segment 0, Klemmen an 0,0 s, Struktur an Tempo-Segment-Grenzen). | S08b |
| D47 | Pro-Segment-BPM auf der Timeline (`TempoTrack`, Segment-Popover); manuelle Tempo-Änderungen zerstören keine Segmente mehr. | S08c |
| D48 | `ProjectUiState` optional im `.lwh`; `lwh-core::timing` rechnet Zeilenzeiten identisch zum Frontend (Paritäts-Fixture); PDF-Export als lazy Chunk. | S09 |
| D49 | Phonetik-Engine: Nutzerwörterbuch → Lexikon → Regeln (LRU); EN = CMUdict + Regeln, DE = Regel-G2P + `de_lexicon.tsv`; Silben wie Rapper zählen; Daten eingebettet statt SQLite; `rhyme_score` mit Reimarten. | S10 |
| D50 | Reim-Analyse `analyze_rhymes` (stabile Gruppen-Keys, Schema-Buchstaben, Modi `rhymeMode`), Flow-Meter, Reime-Tab, Synonyme (EN WordNet eingebettet, DE OpenThesaurus als separate LGPL-Ressource). | S11 |
| D51 | KI: `ProviderAdapter` je API-Familie (OpenAI mit JSON-Mode, Anthropic, Gemini, OpenAI-kompatibel/Ollama), ein SSE-Service in Rust (Timeouts, Retry 429/5xx nur vor dem ersten Text, Abbruch je Request-ID, nur HTTPS außer localhost); Anbieter in `settings.json`, Schlüssel im Keyring (Opt-in-Datei portabel); 5 Tasks, versionierte Prompts, robuste JSON-Extraktion, lokale Silben-/Reimprüfung. | S12 |
| D52 | Scratch-Takes: `Take` im Schema v1, 16-bit-Mono-WAV in `<Projekt>.takes/`, `Recorder` (cpal + rtrb, allokationsfrei), Latenzausgleich, Mischer-Layer, Inspector-Tab „Aufnahmen“. | S13 |
| D53 | Aufnahme-Lebenszyklus: Gate öffnet erst, wenn scharf; Anker = Transportposition beim Öffnen; Take-WAVs nie während der Sitzung löschen (`endTakesSession`/`noteTakesSaved`); „Sichern unter…“ kopiert; Mikrofon nur bei sichtbarem Tab oder laufender Aufnahme. | S13b |
| D54 | Tastatur/Fokus/Overlays: keine Einzeltasten in modalen Dialogen (`aria-modal`), Esc mit `defaultPrevented` bricht keine KI-Anfrage ab, interaktives Wort-Popover (Hover-Gnadenfrist, F2 fokussiert), ⌘J-Anfrage-Nonce, Live-Region der Cursorzeile. | S13b |
| D55 | Präzise Analyse mit *Beat This!* (`small0`/`final0`) über `ort` (statisch gelinkt); Modelle nur auf Klick (commit-gepinnte URL, SHA-256, atomar nach `<data>/models`); jeder ML-Fehler fällt auf DSP zurück; Caches je Verfahren. ✎ S14c: Cargo-Feature `ml` ist Standard (`--no-default-features` wählt ab), Laufzeit-Default `mlAnalysisEnabled = false`. | S14 |
| D56 | Build/Check: `lwh-core` + Audio-/DSP-Crates mit opt-level 2 in Dev/Test, `src-tauri` nur `rlib`, Mock/Demo lazy, `pnpm check` = `scripts/check.mjs` (parallel, Caches in `.cache/`), Vitest `vmThreads`. ✎ S14c: `check:rust:no-ml` statt ML-Sonderweg, ein CI-Job `rust`. | S14b |
| D57 | **Plan v2:** Plan v1.0 (S00–S14c) unverändert nach `docs/archive/lwh_umsetzungsplan.md` verschoben und von Prettier ausgenommen; der Root-Plan ist kompakt (Kurzübersicht, Übergabewissen, aktive Entscheidungen, Referenzen) und plant nur noch offene Schritte ausführlich. Zwei Zwischenschritte vor S15: S14d (KI-Anbieter live verifizieren) und S14e (UI-Review mit Umsetzung). | Plan-Reorg |
| D58 | **KI-Provider-Profile ohne Schemawechsel** (S14d, live verifiziert 2026-12-10): Eigenheiten je Anbieter+Modell stehen zentral in `ai/profiles.rs`, erkannt über `AiProviderKind` + Host der Basis-URL + Modellmuster (OpenAI-Reasoning: kein `temperature`, `max_completion_tokens`; Z.ai: Temperatur 0..1, `max_tokens`, JSON-Mode, `thinking:disabled` + `reasoning_effort:low`; Meta/Muse: OpenAI-kompatibel, JSON-Mode; Experiential/Ollama: prompt-only-JSON). Gelernte Parameter-Ablehnungen (400) merkt sich der Service je Provider+Modell für die Sitzung (max. 2 begrenzte Fallbacks). Kein neues Feld an `AiProviderConfig`; einziger IPC-Zuwachs: `AiTestResult.modelListAvailable/configuredModelListed`. Gemeinsamer Codepfad für App + Live-Harness: `ai::runner` (Commands sind dünne Wrapper). | S14d |
| D59 | **UI-Review-Werkzeuge & Text-Passform-Regeln** (S14e1, 2026-12-10): Volle Review-Matrix als statischer Build (`pnpm test:ui:review`, `e2e/ui-review.spec.ts`, ~38 Szenen × Größen × Projekte) + Overflow-Detektor (`e2e/helpers/overflow.ts`, Allowlist mit Begründung); Kern-Reggressionen kompakter in `pnpm test:ui` (`e2e/text-fit.spec.ts`). Worst-Case-Daten als `?demo=worst` nur im Mock. Verbindliche Layout-Regeln: Dialoge/Popover/Menüs/Selects nie höher als das Fenster (verfügbare Höhe + Scrollen); Select-Auslöser einzeilig mit `title` (Volltext erreichbar); Timeline-Höhenobergrenze `timelineHeightCap`; Einstellungsfenster wächst mit `uiScale` (≤ 92 % des Arbeitsbereichs); `keyring` nur mit Plattform-Features (`windows-native`, `apple-native`, `linux-native`) – ohne sie war der Schlüssel-Speicher ein flüchtiger In-Memory-Mock. Token-Nutzung per Test abgesichert (`src/styles/token-usage.test.ts`). | S14e1 |
| D60 | **Onboarding-Tipps als Settings** (S14e2, 2026-12-10): `tipsEnabled` (Default an) + `dismissedTips` (sanitisiert: getrimmt, ≤ 48 Zeichen, dedupliziert, ≤ 64 Einträge) in `settings.json` nach dem §5.2-Muster (Rust + `default-settings.json` + Bindings + Mock-Klemmung in `defaults.ts`). Willkommens-Hinweise als ein schließbarer Block (unter den Primäraktionen) plus drei kontextuelle Einmal-Tipps (`bpm-half-double`, `editor-lines`, `structure-edit`) – jeder nur bis zum Schließen oder bis „Tipps zurücksetzen“ (löscht die Liste und schaltet `tipsEnabled` wieder an). Keine modalen Touren, keine neuen Animationen; Tipps stehen nur in Scrollbereichen oder Popovern, nie in fester Chrome-Höhe (Review-Befund bei 200 %). Der Ungesichert-Dialog nutzt Plattform-Wortlaut per `_mac`-Varianten (Titel, Text, `save`/`dontSave`, §3.10). | S14e2 |
| D61 | **Distribution & signierte Updates** (S15): eine Versionsquelle `package.json` (`tauri.conf.json` `"version": "../package.json"`, Cargo-Workspace folgt per `pnpm release:version`, Rust-Test `versions_come_from_one_source`). Updater (`tauri-plugin-updater` 2.14, nur Rust-API, keine JS-Plugin-Rechte): Commands `update_check`, `update_install(Channel<UpdateProgress>)`, `update_open_download`, `releases_changelog(since)` + Event `update://available`; Repository wird aus dem **einen** Endpunkt `https://github.com/<owner>/<repo>/releases/latest/download/latest.json` abgeleitet (`updates::repo_from_endpoint`; Platzhalter `OWNER` = „nicht eingerichtet“); der Release-Workflow schreibt `GITHUB_REPOSITORY` hinein (`scripts/release-config.mjs`). Neustart über `AppHandle::restart` statt `tauri-plugin-process`. Portabel: nie installieren, Link zur ZIP `LWH_<v>_windows_x64-portable.zip`. UI: nicht-modales Banner (D60-Muster, „Später“ je Version, `role=status`), Changelog-Dialog (alle Versionen seit der installierten, sicherer Markdown-Renderer ohne Roh-HTML/Links), „Über LWH“, Updates-Tab. Lizenz MIT (Nutzerentscheidung). | S15 |
| D62 | **Sektionstypen von Hand** (S15, Nutzerwunsch): App-Einstellung `sectionTypes` (je Typ `label` ≤ 32 Zeichen, `color` aus der Token-Palette `SectionColor` – 7 Originalfarben + `violet`/`teal`, keine Rohwerte –, `barsPerLine` ½·1·2 für **neue** Sektionen); tolerant gelesen (unbekannte Farbe → Standard, kaputter Wert → Standard, alte Dateien ohne Feld gültig). `.lwh` unverändert (speichert nur `kind`); bestehende Sektionsnamen werden nie umbenannt. Frontend-Quelle `lib/structure/section-types.ts` (vom Settings-Store gespiegelt, `useSectionTypesVersion()` für Re-Render); PDF-Export folgt der Farbwahl. | S15 |
| D63 | **Kontextbewusste KI** (S15, Nutzerwunsch): `ai::craft` analysiert die Kontextzeilen mit der Offline-Phonetik – Takte je Zeile, Silben, Silben/Schlag, Betonungsmuster, Reimbuchstaben, Muster (AABB/ABAB/AAAA → **Reimpartner** statt immer „vorige Zeile“), Stilmittel (Binnen-/mehrsilbige Reime, Alliteration, Anapher, Wiederholung, Vergleich, Frage) und wiederkehrende Bilder – und leitet ein **Silbenziel mit Toleranz** ab (Reimpartner → eigene letzte Zeilen → Raster-Flow-Ziel). Prompt v3 enthält die Analyse; die festen Regeln (Originaltexte, keine Künstler-Imitation, Sprache, nur JSON) bleiben. Lokale Prüfung nutzt dieselbe Analyse (`AiSuggestion.syllableTolerance`, `rhymeTarget`). Neue optionale Request-Felder: `sectionStartBar`, `barsPerLine`, `beatsPerBar`, `contextStartLine`, `previousSectionLines`, `previousSectionName`. | S15 |
| D64 | **S16-Härtung & Abschluss** (S16): (a) Eigener Fehlercode `silentAudio` (DE/EN-Texte) statt `corruptFile` für abspielbare Stille; Import-Guard gegen leere/abgeschnittene Audiodateien (Dekodierung < 50 ms → `corruptFile` mit klarer Meldung statt 0-Sekunden-Projekt). (b) Editor-Chunk lazy: `LyricsEditor` dynamisch im Workspace, `editor-registry` ohne `@codemirror/state`-Wertimport (Selections als `{anchor}`-Spec), Undo/Redo-Commands in `useAppCommands` per gecachtem Dynamic Import – der Willkommensbildschirm lädt `editor-vendor` (276 kB) nicht mehr. (c) KI-Ausgabebudget `2048 + 512×count` (Cap 8192) und einmaliger Retry mit doppeltem Budget nach leerer Antwort (Reasoning-Fehler live bei Muse, S16). (d) Hilfe-Dialog: `help.userGuide` öffnet die gebündelten `docs/USER_GUIDE.de.md`/`.en.md` (lazily per `?raw`, zusätzlich Bundle-Ressourcen) statt extern zu verlinken. (e) A11y: Stufen-Live-Regionen (Raster/Struktur/Import), Fokus-Falle + Restore im Import-Overlay, KI-Silbenurteil im Button-`aria-label`, Reduced-Motion für Spinner/Fortschrittsbalken, `forced-colors`-Fokus. | S16 |

---

## 2. Architektur-Kurzreferenz

Die vollständige Zielarchitektur (Diagramm, Repository-Struktur, Domänenmodell, IPC-Skizze) steht im Archiv §2. Hier nur, was für die offenen Schritte gebraucht wird.

### 2.1 Überblick

- **Frontend** (React 19 · TypeScript · Vite · Tailwind v4 · Radix/shadcn-Basis): `src/features/<feature>/`, `src/store/` (zustand), `src/lib/backend` (Interface → `TauriBackend` | `MockBackend`), `src/i18n/locales/{de,en}.json`, `src/styles/tokens.css`.
- **App-Shell** `src-tauri`: `commands/`, `audio/` (Engine, Recorder), `ai/`, `ml.rs`, `storage/` (AppPaths, Settings, Recents, Recovery), `windows.rs`, Menü.
- **Kern** `crates/lwh-core`: `audio/`, `analysis/` (DSP + `beat_this`), `phonetics/`, `project/`, `timing/`, `export/`.
- **Fenster:** Hauptfenster, Einstellungsfenster (`#/settings`), Bühnenfenster (`stage`).

### 2.2 Wichtige Verzeichnisse für S14d–S16

| Bereich | Pfade |
|---|---|
| KI (Rust) | `src-tauri/src/ai/{mod,providers,service,parse,prompts,check,keys}.rs`, `src-tauri/src/commands/ai.rs` |
| KI (Frontend) | `src/lib/ai/{provider-presets,context,insert}.ts`, `src/store/aiStore.ts`, `src/features/inspector/AiTab.tsx`, KI-Bereich `AiPane` in `src/features/settings/SettingsApp.tsx` |
| UI-Oberflächen | `src/features/{welcome,shell,timeline,transport,editor,inspector,karaoke,stage,settings,export,grid,structure,takes,shortcuts,project,import}/`, `src/components/ui/` |
| E2E | `playwright.config.ts` (Viewport 1280 × 800, Projekte `dark-de`/`light-de`/`dark-en`/`light-en`, Webserver `pnpm dev` auf Port 1420): `e2e/shell.spec.ts` + `e2e/text-fit.spec.ts` (Text-Passform-Regressionen, ✎ S14e1) = 116 Tests in `pnpm test:ui`; volle Review-Matrix `e2e/ui-review.spec.ts` separat per `pnpm test:ui:review` (`playwright.review.config.ts`, statischer Build auf Port 1421, ✎ S14e1, D59). Demo-URLs `/?demo=1`, `&tempoMap=1`, `&platform=windows|macos`, `?demo=worst` (Worst-Case-Daten, ✎ S14e1), Einstellungen `/#/settings` |
| Distribution (S15) | `src-tauri/tauri.conf.json`, `src-tauri/icons/` (Master `design/icon/`), `src-tauri/Info.plist` + `src-tauri/macos/`, `src-tauri/portable/LIESMICH-portable.txt`, `src-tauri/src/updates.rs` + `commands/updates.rs`, `src/features/updates/`, `src/store/updateStore.ts`, `.github/workflows/{ci,release}.yml`, `scripts/{release-version,release-config,portable-zip,changelog-notes,third-party-notices}.mjs`, `CHANGELOG.md`, `docs/RELEASING.md`, `docs/THIRD_PARTY_NOTICES.md` |

### 2.3 Domänenmodell (Kern)

`Project { schemaVersion: 1, id, meta, audio, grid, sections, notes, orphanedLyrics, takes?, ui? }` · `Grid { bpm, beatsPerBar, beatUnit, firstDownbeatSec, tempoSegments[], source, locked }` · `Section { id, kind, name, startBar, barCount, barsPerLine, lyrics, timing[] }`. Invarianten: lückenlose Partition (D10), monotone Zeilenzeiten, Overrides innerhalb der Sektion. Zeitrechnung immer über die Tempo-Map-Helfer (D39), Timing-Änderungen immer in TS **und** Rust (Paritäts-Fixture `crates/lwh-core/tests/fixtures/timing/`).

### 2.4 IPC (Ist-Stand, Auszug)

| Bereich | Commands | Schritt |
|---|---|---|
| KI | `ai_set_key`, `ai_provider_statuses`, `ai_list_models`, `ai_test_connection` (derzeit = Modellliste), `ai_run(request, channel<String>)`, `ai_cancel` | S12 → S14d |
| Präzise Analyse | `ml_status`, `ml_model_install(variant, progress)`, `ml_model_install_cancel`, `ml_model_remove` | S14 |
| Updates | `update_check`, `update_install(onProgress)`, `update_open_download`, `releases_changelog(since)`, Event `update://available` (D61) | S15 |

Fehler gehen als `{ code, message, details? }` mit stabilen Codes ans Frontend und werden dort übersetzt (`errors.<code>`; KI-Codes `aiNotConfigured`, `aiInvalidUrl`, `aiNoKey`, `aiUnauthorized`, `aiRateLimited`, `aiOffline`, `aiTimeout`, `aiModelNotFound`, `aiBadResponse`, `aiProviderUnavailable`, `cancelled`).

### 2.5 Leistungsbudgets (Release-Build, aktueller Mittelklasse-Rechner)

| Messgröße | Budget |
|---|---|
| Kaltstart bis bedienbar | < 1,5 s |
| Import 4-min-MP3 inkl. Peaks | < 2 s |
| Raster-Analyse (4 min, DSP) | < 3 s |
| Struktur-Analyse (4 min) | < 5 s |
| Playhead, Karaoke, Metronom-Anzeige | 60 fps, keine React-Renders pro Frame |
| Tastendruck → Paint im Editor | < 16 ms (Analysen asynchron) |
| Phonetik für 100 Zeilen (Cache warm) | < 20 ms |
| Arbeitsspeicher mit 5-min-Track | < 400 MB |
| CPU im Leerlauf | ≈ 0 % (keine Dauerschleifen) |
| Installer | ursprünglich < 40 MB ohne ML; seit S14c mit `ml` im Standard: MSI 19,18 MiB, NSIS 13,42 MiB, Exe 50,2 MB – Budget eingehalten |
| Präzise Analyse (optional, `ml`) | kein festes Budget – gemessen: 2-min-Beat 1,8–2,2 s (`small0`) bzw. 2,5–3,1 s (`final0`), Spitzen-RAM +0,7–0,9 GB nur während der Inferenz |
| KI-Antwort (S14d, Richtwert) | erste sichtbare Rückmeldung < 1 s (Fortschrittstext), Abbruch wirkt < 500 ms; Gesamtdauer anbieterabhängig, wird im S14d-Bericht gemessen |
| Bekannte Bundle-Werte (S14b) | App-Chunk 424 kB, Warngrenze 1150 kB (durch lazy `pdf-export` bestimmt) |

### 2.6 Sicherheit & Datenschutz

- Tauri-Capabilities nach Least Privilege; Dateizugriff nur über eigene Rust-Commands mit Pfaden aus Dialog, Drag & Drop oder „Zuletzt geöffnet“ – kein breites `fs`-Scope, Asset-Protokoll aus.
- Strikte CSP; keine Remote-Skripte oder -Fonts; KI-, Modell- und Update-Anfragen laufen in Rust, nicht im Webview.
- Secrets im OS-Schlüsselbund (portabel nur per Opt-in als `data/ai-keys.json` mit Warnung); nie in Logs, Projektdateien, Fehlermeldungen oder Frontend-State. Fehlertexte laufen durch `ai::service::redact`.
- Updater-Signaturprüfung aktiv; der private Signaturschlüssel liegt nie im Repo.
- Externe Links nur `https` über das Opener-Plugin.
- Projektdateien sind Nutzerdaten: atomar schreiben, nie ungefragt überschreiben; die Original-Audiodatei wird nie verändert.
- **Entwickler-Secrets (`env/`), verbindlich für jede KI:**
  - `env/api-keys.env` enthält echte Schlüssel des Nutzers. Agenten **öffnen, lesen, `cat`/`type`/`Get-Content`en, durchsuchen (`grep`), kopieren oder protokollieren diese Datei nie** – auch nicht auszugsweise und auch nicht „zur Kontrolle“.
  - Aufbau, Variablennamen, Anbieter, Basis-URLs und Zielmodelle stehen in `env/api-keys.env.example` (committet, nur Platzhalter). Nur diese Datei darf gelesen werden.
  - Schlüssel dürfen weder in den Chat/Kontext noch in Logs, Testausgaben, Snapshots, Fixtures, Code, Plan, Commit-Messages oder Screenshots gelangen. Live-Tests lesen die Datei **zur Laufzeit rein in-memory** ein (eigener Parser in eine Map, keine Prozess-Umgebungsvariablen, keine Kindprozesse mit Schlüsseln) und redigieren jede Ausgabe gegen alle geladenen Werte.
  - `.gitignore` schließt `env/*.env` aus; vor jedem Commit `git status` prüfen, dass nichts aus `env/` außer `*.example` vorgemerkt ist.

### 2.7 Teststrategie

- **Rust:** Unit-Tests mit synthetischen Signalen, kleinen generierten Fixtures, Wortlisten, Golden Files, Round-Trip/Migration, `proptest`; HTTP-Adapter gegen einen lokalen Mock-Server (`ai::service` Tests); Live-Tests nur lokal und `#[ignore]` (S14d).
- **Frontend:** Vitest + Testing Library + fast-check; i18n-Schlüsselparität; Token-Kontraste.
- **UI Ende-zu-Ende:** Playwright gegen den Browser-Demo-Modus mit `MockBackend`, Screenshots hell/dunkel × DE/EN; Bilder werden angesehen und bewertet.
- **Nativer Smoke:** `pnpm tauri dev` bzw. portable Release-Exe; WebView2 per `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` und CDP (`http://127.0.0.1:9222/json`) für Konsole, DOM, Screenshots.
- **Echte Beats** nur lokal vom Nutzer (nie committen); Ergebnisse im Erledigt-Block.

---

## 3. Design-System (Kurzreferenz)

Grundlage: Apple Human Interface Guidelines (Skill `/apple-design`) und Emil Kowalskis Design-Engineering-Prinzipien (Skill `/emil-design-eng`); ergänzend `/accessibility-review`, `/break-ui`, `/design-system`. Die ausführliche Fassung mit Layout-Skizze und Herleitungen steht im Archiv §3; die hier genannten Regeln sind verbindlich, damit auch KIs ohne diese Skills danach arbeiten können. Quelle der Wahrheit für Werte ist `src/styles/tokens.css`.

### 3.1 These & Signatur

- *„Ein Lyric-Sheet, das den Takt kennt.“* Ruhiger Studio-Schreibtisch: Takte strukturieren das Blatt, **Königsblau-Tinte** (`ink`) markiert die Position, **Textmarker** zeigen die Reime. Visuelle Kühnheit nur im Reim-Highlighting, alles andere bleibt ruhig.
- Chrome nativ und leise (Systemschrift, native Fenster/Menüs, neutrale Flächen); Farbe lebt in der Inhaltsebene (Sektionen, Reime).
- Vermeiden: generische KI-Templates (Creme + Serif + Terrakotta, Fast-Schwarz + ein Neon-Akzent, Hairline-Broadsheet), Logo-Wiederholungen, Splash-Branding.

### 3.2 Plattform-Grundsätze (HIG, übersetzt für Tauri)

- Jeder Befehl im nativen Menü; Standardmenüs in Standardreihenfolge (+ „KI“ zwischen Struktur und Fenster, D51); nicht verfügbare Einträge **deaktivieren statt ausblenden**; Standard-Shortcuts nie umdeuten.
- Native Fensterrahmen, Fenstertitel = Projektname („Projekt – LWH“ unter Windows/Linux); keine kritischen Bedienelemente am unteren Fensterrand.
- Sidebars ausblendbar, klappen bei schmaler Breite ein; Toolbar höchstens drei Gruppen, genau eine Primäraktion, keine Einstellungen in der Toolbar.
- Einstellungen: eigenes Fenster (⌘/Strg + ,), feste Tab-Leiste, zuletzt genutzter Bereich wird wiederhergestellt, wenige Optionen.
- Feedback im Interface statt Alerts; Alerts nur bei Datenverlust-Risiko, nie beim Start, nie Standard-OK bei destruktiven Aktionen.
- Laden: sofort etwas zeigen (Skeleton), weiterarbeiten lassen, bestimmter Fortschritt wenn möglich.
- Generative KI: Nutzung kennzeichnen, nichts automatisch einfügen, Datenflüsse offenlegen, ohne KI voll nutzbar, konkrete Fortschrittstexte, mehrere Alternativen, leicht verwerfen/neu generieren.
- Onboarding ohne modale Tour: durch Nutzung lehren, kontextuelle Hinweise.

### 3.3 Layout

- Hauptfenster: Toolbar 44 px · Timeline (Standard 168 px, Splitter 120–360 px) mit Lineal, Sektionsspur, Tempo-Leiste (nur bei Tempo-Map), Wellenform, Take-Spuren · Transport 44 px · darunter Sidebar 220 px (180–320) | Editor (≥ 480 px) | Inspector 320 px (280–480, Tabs Vorschau · Reime · Aufnahmen · KI).
- Kompakt (< 1180 px): Inspector als ein-/ausblendbares Panel über dem Editor; < 1000 px: Sidebar klappt automatisch ein. Mindestfenstergröße 960 × 640 (bei 200 % = 480 × 320 CSS-px).
- Willkommensbildschirm: zentrierte Primäraktion „Beat importieren…“, „Projekt öffnen…“, „Zuletzt geöffnet“, Formathinweis; ganzes Fenster ist Drop-Ziel.

### 3.4 Farben (Tokens `--lwh-*`; Akzent heißt im Code `ink`)

| Token | Rolle | Dunkel | Hell |
|---|---|---|---|
| `bg-window` | Fenster, Toolbar | `#141316` | `#F2F2EF` |
| `bg-sidebar` | Sidebar, Inspector | `#18171B` | `#EAEAE6` |
| `bg-surface` | Editor-Blatt, Timeline | `#1C1B1F` | `#FFFFFF` |
| `bg-raised` | Eingabefelder, Karten | `#25242A` | `#FFFFFF` |
| `bg-overlay` | Popover, Menüs, Dialoge | `#2D2C33` | `#FFFFFF` (+ Schatten) |
| `border` | dekorative Trennlinien | `#3A3840` | `#D6D5D0` |
| `border-strong` | Rahmen von Controls | `#7A7782` | `#86848B` |
| `text-1` / `text-2` / `text-3` | Primär / Sekundär / Tertiär | `#EDEBE7` / `#B4B1AB` / `#9A978F` | `#1C1B1F` / `#57555C` / `#646269` |
| `ink` / `ink-strong` / `on-ink` | Akzent / Primärbutton-Fläche / Text darauf | `#8A9DFF` / `#4F63E0` / `#FFFFFF` | `#3047C9` / `#3047C9` / `#FFFFFF` |
| `danger` / `warning` / `success` | Signalfarben (Warnung immer mit Icon + Text) | `#FF8A80` / `#F5BC57` / `#5FD49C` | `#C42B2B` / `#8F5A00` / `#1D7348` |

Kontraste (automatisiert getestet): text-1 ≥ 11,6:1 · text-2 ≥ 6,0:1 · text-3 ≥ 4,7:1 · ink als Text ≥ 5,4:1 · Weiß auf ink-strong ≥ 5,0:1 · Signalfarben ≥ 4,6:1 · border-strong ≥ 3,0:1.

- **Sektionsfarben** (immer mit Text-Label; Fläche 22 % dunkel / 16 % hell, 3-px-Oberkante): intro `#A8A196`/`#6E675B` · verse `#4AA8D8`/`#1E6F9E` (Cyan, nicht mit `ink` verwechselbar) · preChorus `#9CC94A`/`#557A17` · hook `#F0B429`/`#A06C00` · bridge `#E57BC1`/`#B0408A` · drop `#F07470`/`#C2413E` · outro `#7DA98A`/`#4A7A58`.
- **Textmarker** (Reihenfolge): Gelb `#FFE14D` · Blau `#6CC4FF` · Rosa `#FF8FC8` · Grün `#7EE07A` · Orange `#FFB061` · Violett `#BE9BFF` · Türkis `#5FE0D0` · Koralle `#FF8A7A`; hell: Multiply-Unterlegung 55 %, Text text-1; dunkel: Text in Markerfarbe + 16 %-Unterlegung; nie nur Farbe (Schema-Buchstabe), > 8 Gruppen → Unterstreichungsvarianten.
- **Bühnenfenster (immer dunkel):** Hintergrund `#0E0D10`, zu singen `#F7F5F0`, gesungen `#8A9DFF`, nächste Zeilen `#8E8B85`, vorige Zeile `#6E6B66` (nur große Schrift).
- **Fokus:** 2-px-Outline in `ink`, 2 px Abstand, nur `:focus-visible`.

### 3.5 Typografie

- UI: Systemschrift (SF Pro / Segoe UI Variable …); Lyrics: **Atkinson Hyperlegible Next**; Zahlen/Daten: **Atkinson Hyperlegible Mono** mit tabellarischen Ziffern; Fonts lokal gebündelt.
- Skala (macOS / Win+Linux, px): Caption 11/12 · Footnote 12/12 · Body 13/14 · Headline 13/14 semibold · Title 3 15/16 · Title 2 17/18 · Title 1 22/24 · Lyrics 17 (14–32 einstellbar) · Bühne `clamp(36px, 5vw, 88px)`.
- Minimum 11 px, keine Light/Thin-Schnitte; Zeilenhöhe UI 1,35, Lyrics 1,65. Deutsche Typografie: „…“, echtes „…“, geschütztes Leerzeichen zwischen Zahl und Einheit, Dezimalkomma über `Intl.NumberFormat`.

### 3.6 Abstände, Radien, Größen

4-px-Raster (4 · 8 · 12 · 16 · 20 · 24 · 32 · 40) · Radien Controls 6, Panels/Popover 10, Dialoge 14 (konzentrisch) · Controls 28 px hoch, Trefferfläche ≥ 20 × 20, Icon-Buttons 28 × 28 mit ≥ 8 px Abstand · Icons lucide-react 16 px, Strich 1,75, eine Familie · Schatten nur für schwebende Ebenen (dunkel: hellere Fläche + 1-px-Rand).

### 3.7 Bewegung

```css
--lwh-ease-out: cubic-bezier(0.23, 1, 0.32, 1);      /* Ein-/Ausblenden, Feedback */
--lwh-ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);  /* Bewegung auf dem Bildschirm */
--lwh-ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);   /* Panels, Sheets */
--lwh-dur-press: 120ms;   --lwh-dur-tooltip: 150ms;  --lwh-dur-popover: 180ms;
--lwh-dur-dialog: 220ms;  --lwh-dur-exit: 140ms;     --lwh-dur-scroll: 280ms;
```

1. Erst fragen, wie oft man es sieht: Tastatur-Aktionen → keine Animation; Häufiges → keine/minimal; Gelegentliches (Dialoge, Popover, Toasts) → Standard; Seltenes → darf Charme haben.
2. Jede Animation hat einen Zweck (räumliche Konsistenz, Zustand, Feedback, harte Sprünge vermeiden).
3. Easing: Ein-/Austritt `ease-out`, Bewegung `ease-in-out`, Hover/Farbe `ease`, konstante Bewegung `linear`, **nie `ease-in`**.
4. UI-Animationen < 300 ms; Exit schneller als Entry.
5. Nur `transform`/`opacity` (Ausnahmen: Farbe bei Hover, `clip-path` für Karaoke-Wipe/Marker-Reveal); nie `transition: all`.
6. Buttons `:active { transform: scale(0.97) }`; nie aus `scale(0)` – Einblenden ab `scale(0.96)` + `opacity: 0`.
7. Popover skalieren vom Auslöser (`transform-origin` aus Radix), per Tastatur geöffnet sofort; Dialoge zentriert (opacity + scale 0,96 → 1, 220 ms; Exit 140 ms).
8. Tooltips: erste Verzögerung ≈ 500 ms, danach sofort ohne Animation.
9. Unterbrechbare CSS-Transitions statt Keyframes; Hover nur unter `@media (hover: hover) and (pointer: fine)`.
10. Zeitgetriebenes (Playhead, Wipe, Metronom) über **einen** rAF-Loop mit direkten DOM-/Canvas-Schreibzugriffen; keine React-Renders pro Frame; Loop pausiert ohne Wiedergabe.
11. `prefers-reduced-motion`: Bewegung entfernen (Scroll springt, kein Slide/Scale), Opazität ≤ 150 ms bleibt; Karaoke-Wipe bleibt (Information).
12. Panel ein/aus und Play/Pause-Icon sofort; Kontextmenü sofort, Exit 100 ms Fade; Sektion anspringen 280 ms `ease-in-out`.

### 3.8 Komponenten & Interaktion

- shadcn/ui (Radix) vollständig auf LWH-Tokens; vertraute Größen und Platzierung. Bestand in `src/components/ui/` (Button, IconButton, Input, NumberField, Select, Combobox, SegmentedControl, Switch, Slider, Tabs, Tooltip, Popover, Dialog, AlertDialog, DropdownMenu, ContextMenu, ScrollArea, Progress, Skeleton, Toaster, Kbd …) – neue UI zuerst aus diesen bauen.
- Hover-, Pressed-, Focus-, Disabled-, Loading-, Empty- und Error-Zustände für alles Interaktive; passende Cursor.
- Drag nur über Pointer Events mit Pointer Capture, keine HTML5-Drag-and-Drop-API intern.
- Leere Zustände laden zur nächsten Aktion ein; Fehlermeldungen nah am Problem, ohne Schuldzuweisung, mit Lösung. Toasts für Bestätigungen; Alerts nur bei Datenverlust.
- Modale Oberflächen nur über `Dialog`/`AlertDialog` (setzen `aria-modal`, D54); eigene Esc-Handler respektieren `event.defaultPrevented`.
- **Tastenkürzel:** Quelle der Wahrheit `src/lib/shortcuts/registry.ts` (Übersicht in der App per ⌘/ bzw. Strg+/). macOS-Anzeige in der Reihenfolge ⌃ ⌥ ⇧ ⌘. Wichtigste: Import ⇧⌘I/Strg+Umschalt+I · Sichern ⌘S/Strg+S · Export ⇧⌘E · Einstellungen ⌘,/Strg+, · Play/Pause Leertaste bzw. ⌘↩/Strg+Enter · Loop ⌘L · Metronom K · Tap T · Aufnahme R · Bühnenfenster ⇧⌘K/Strg+Umschalt+K · KI nächste Zeile ⌘J/Strg+J · Timing aufnehmen J.

### 3.9 Barrierefreiheit (Mindeststandard)

- Kontrast: Text ≤ 17 px ≥ 4,5:1, ab 18 px/fett ≥ 3:1, UI-Grafiken und Fokus ≥ 3:1 (automatisiert getestet).
- Nie nur Farbe (Label, Schema-Buchstabe, Icon + Text).
- Volle Tastaturbedienung, Tab-Reihenfolge = Lesereihenfolge, sichtbarer Fokus, keine Fokusfallen, Fokus nie ungefragt verschieben.
- Screenreader: Labels für Icon-Buttons, Timeline als `role="slider"` mit `aria-valuetext`, Live-Regionen für Fortschritt/Fehler und die Cursorzeile (D54), Listen-Alternativen für Canvas-Inhalte.
- Lyrics 14–32 px; Oberflächengröße 100–200 %; Layout bleibt bei 200 % benutzbar.
- `prefers-reduced-motion`, `prefers-contrast: more`, Reduce Transparency; keine zeitgesteuert verschwindenden Pflichtinformationen; Audio startet nie von selbst.

### 3.10 Texte & Tonalität

- Stimme einer erfahrenen Studio-Kollegin: knapp, ermutigend, **ohne Technik-Jargon** (Musiker-Vokabular wie Takt, Hook, Flow ja; Buffer, Channel, IPC, Token, Endpoint nein – wo unvermeidbar, nur unter „Erweitert“ und erklärt).
- Buttons und Menüs mit Verben („Beat importieren…“); „…“ nur, wenn ein weiterer Dialog folgt; gleiche Aktion = gleiches Wort.
- Deutsch: duzen; plattformtypisch macOS „Ablage“/„Sichern“, Windows/Linux „Datei“/„Speichern“. Englisch: Title Case für Buttons, Menüs, Titel.
- Keine Possessivpronomen ohne Not. Fehler = was passiert ist + was man tun kann.

### 3.11 Design-Checkliste (pro UI-Schritt im Erledigt-Block bestätigen)

- [ ] Hell und dunkel geprüft (Systemwechsel zur Laufzeit), Bühnenfenster dunkel
- [ ] Kontrast-Test grün; keine Farbwerte außerhalb der Tokens
- [ ] Alles per Tastatur erreichbar, Fokusring sichtbar, Shortcuts in Registry und Menü
- [ ] Neue Befehle im nativen Menü – deaktiviert statt versteckt, wenn nicht verfügbar
- [ ] Hover-, Pressed-, Disabled-, Loading-, Empty- und Error-Zustände vorhanden
- [ ] Bewegung nach §3.7 (keine Animation auf Tastaturaktionen, nur transform/opacity, < 300 ms, Reduced Motion)
- [ ] Keine React-Renders pro Frame bei zeitgetriebenen Elementen
- [ ] Texte DE + EN, Verben auf Buttons, Fehler mit Lösungsweg
- [ ] Kompakte Fensterbreite (≈ 1000 px) und 200 % Oberflächengröße geprüft
- [ ] ✎ Plan v2: Kein abgeschnittener, überlaufender oder gequetschter Text in DE **und** EN (Overflow-Prüfung aus S14e grün; beabsichtigtes Kürzen nur mit Ellipse + Tooltip/vollem Text erreichbar) ✎ S14e1: Detektor `e2e/helpers/overflow.ts`; Regressionen in `pnpm test:ui` (`e2e/text-fit.spec.ts`), volle Matrix `pnpm test:ui:review`
- [ ] Wenn verfügbar: Review mit `/apple-design` und `/emil-design-eng` (bzw. deren Regeln unter `~/.claude/skills/`)

---

## 4. Konventionen & Umgebung

### 4.1 Entwicklungsumgebung (geprüft am 2026-12-09/10 auf dem Entwicklungsrechner)

| Werkzeug | Version / Hinweis |
|---|---|
| Betriebssystem | Windows 11 Pro (10.0.26200), 20 logische Kerne, 32 GB RAM |
| Git | 2.56.1 · systemweit `core.autocrlf=true`, `.gitattributes` erzwingt LF |
| Node.js / pnpm | 26.14.0 / 12.21.0 |
| Rust | 1.100.0 stable (`x86_64-pc-windows-msvc`) |
| MSVC | Visual Studio 2022 Community + Build Tools 2026 |
| WebView2 | 158 |
| CMake | 4.4.4 (libopus-Build) |
| ffmpeg | 9.1 (nur Fixtures/optionaler Fallback, nie gebündelt) |
| Python | 3.14 (Hilfsskripte) |
| GitHub CLI | 2.106.1 (kein Remote konfiguriert) · `actionlint` 1.7.12 nicht installiert, in S15 als Release-Binary in einen temporären Ordner geladen; die CI-Job „Workflow lint“ führt es aus |

Jede KI prüft die Versionen zu Beginn erneut und notiert Abweichungen im Erledigt-Block.

### 4.2 Code-Konventionen

**TypeScript:** `strict` + `noUncheckedIndexedAccess`; kein `any` ohne Begründung; Alias `@/`; Feature-Ordner `src/features/<feature>/`, Komponenten `PascalCase.tsx`, sonst `kebab-case.ts`, Hooks `useX`, Stores `xStore`; kein direkter Tauri-Import in Features (D04); zustand mit Selektoren, hochfrequente Werte nie als React-State; keine UI-Strings im Code (`i18next/no-literal-string`); Produktivcode importiert `MockBackend` nie statisch (Bundle, D56).

**Rust:** Edition 2024; `thiserror` in lwh-core, `anyhow` nur an Binärgrenzen; Fehler als `{ code, message, details? }`; kein `unwrap()`/`expect()` außerhalb von Tests (außer dokumentierten Invarianten); Audio-Callback ohne Allokationen, Locks, Logging, Syscalls; lange Arbeit nie auf dem Main-Thread, abbrechbar; `clippy -D warnings`; öffentliche Funktionen in lwh-core dokumentiert. Neue Commands: `#[tauri::command]` in `src-tauri/src/commands/`, in `ipc.rs` registrieren, `pnpm bindings`, im `Backend`-Interface **und** in `TauriBackend` + `MockBackend` ergänzen.

**Allgemein:** Englisch für Code/Kommentare/Commits; Deutsch für Plan; UI in DE + EN. Keine urheberrechtlich geschützten Inhalte (Audio, Songtexte) in Repo, Tests, Demo-Daten oder Prompt-Beispielen – Beispiel-Lyrics selbst schreiben.

### 4.3 i18n

- i18next + react-i18next; `src/i18n/locales/{de,en}.json` (≈ 755 Schlüssel je Sprache), verschachtelt nach Feature; Plural über i18next; Zahlen/Zeiten über `Intl`.
- Fehlercodes aus Rust → `errors.<code>`; Plattformbegriffe über Schlüsselvarianten (`foo` + `foo_mac`); Test auf Schlüsselparität und leere Werte.
- UI-Sprache ≠ Song-Sprache (Projekteigenschaft, steuert Phonetik).

### 4.4 Abhängigkeiten (Ist-Stand, Versionen bei Änderungen aktuell prüfen)

- **Frontend:** React 19, Vite 8 (Rolldown), TypeScript 6.0, Tailwind v4, radix-ui, cva/clsx/tailwind-merge, lucide-react, zustand, i18next/react-i18next, CodeMirror 6, sonner, pdf-lib + fontkit (lazy), `@tauri-apps/api` + Plugins (dialog, log). ✎ S15: Updater/Opener laufen nur in Rust – keine JS-Plugin-Pakete nötig.
- **Frontend-Dev:** Vitest, Testing Library, jsdom, fast-check, ESLint 9 (typescript-eslint, react-hooks, jsx-a11y, i18next), Prettier, Playwright.
- **Rust:** tauri 2 (+ Plugins), serde, thiserror, anyhow, uuid, time, blake3, symphonia 0.6 (+ libopus-Adapter), rubato, cpal, hound, realfft/rustfft, unicode-*, reqwest 0.12 (rustls, stream), futures-util, tokio, keyring 3 (Features `windows-native`, `apple-native`, `linux-native-sync-persistent` – ohne Plattform-Feature fällt der Speicher auf einen flüchtigen In-Memory-Mock zurück, ✎ S14e1/D59; persistenter Linux-Store seit S15, B34 erledigt), zip, lru, specta/tauri-specta, rtrb, `ort` =2.0.0-rc.15 (Feature `ml`, Standard), sha2, ✎ S15: `tauri-plugin-updater` 2.14 (rustls, ohne System-Proxy), `semver`; keyring Linux jetzt `linux-native-sync-persistent` (B34).
- **Ausgeschlossen:** GPL-Crates/-Daten, aubio-rs, Online-CDNs, Telemetrie-SDKs.

### 4.5 Lizenzen & Drittanbieter-Daten

- ✎ S15: Projektlizenz **MIT** (Nutzerentscheidung, `LICENSE` © 2026 Collin Lerche (zfzfg)); nur permissive bzw. kompatible Abhängigkeiten (MIT, Apache-2.0, BSD, ISC, Zlib, MPL-2.0, OFL; LGPL nur für separat austauschbare Datendateien).
- Daten: CMUdict, hyph-utf8-Muster, WordNet (eingebettet), OpenThesaurus (LGPL, separate Ressource), Atkinson Hyperlegible (OFL), *Beat This!* (MIT, Download auf Klick, Trainingsdaten-Hinweis).
- Jede neue Quelle: Lizenz prüfen, in `docs/THIRD_PARTY_NOTICES.md` eintragen, Quelle + Abrufdatum + Build-Skript dokumentieren. ✎ S15: Software-Abhängigkeiten danach mit `pnpm notices` neu erzeugen (Release-Workflow und CI prüfen `--check`).

---

## 5. Schritte

### 5.1 Kurzübersicht der abgeschlossenen Schritte S00–S14c

Alle mit genau einem Commit auf `main`; Aufgaben, Erledigt-Blöcke und Messungen im Archiv.

| ID | Ergebnis | Ausgeführt von | Commit |
|---|---|---|---|
| S00 | Repository, Plan v1.0, `AGENTS.md`/`CLAUDE.md` | Claude Opus 5.5 (Claude Code) | `docs(S00): add implementation plan, agent guide and repo setup` |
| S01 | Tauri-v2-Scaffold, Cargo-Workspace, typisierte IPC, Tooling, CI | Claude Opus 5.5 (Claude Code) | `feat(S01): project foundation with tauri v2, workspace, typed ipc and tooling` |
| S02 | Design-Tokens, App-Shell, i18n, Einstellungsfenster, Menü/Registry, AppPaths/Portable | Claude Opus 5.5 (Claude Code) | `feat(S02): design system, app shell, i18n, settings window and portable paths` |
| S03 | Import aller Formate, Peaks, cpal-Wiedergabe | Antigravity | `feat(S03): audio engine with multi-format decoding, peaks and cpal playback` |
| S04 | Canvas-Timeline, AudioClock, Transport, Zoom, Loop | Antigravity | `feat(S04): waveform timeline, audio clock and transport controls` |
| S05 | Tempo-/Beat-/Taktart-Erkennung, Raster-Editing, Metronom | Muse Ember 1.1 Free (OpenCode) | `feat(S05): tempo, beat grid and meter detection with metronome` |
| S06 | Struktur-Erkennung, Vocal-Space, Tonart, Sektions-Editing | Muse Ember 1.1 Free (OpenCode) | `feat(S06): song structure detection, vocal space and section editing` |
| S06b | Tempo-Map mit variablen Segmenten (D39) | Muse Ember 1.1 Free (OpenCode) | `feat(S06b): tempo-map detection for sections with different tempo` |
| S06c | Review S00–S06b: metrische Ebene, Sektions-Verankerung (D40/D41) | Claude Opus 5.5 (Claude Code) | `fix(S06c): review pass with analysis, tempo-map and structure fixes` |
| S07 | Taktbewusster Lyrics-Editor (CodeMirror je Sektion, Gutter, Suchen/Ersetzen) | Claude Opus 5.5 (Claude Code) | `feat(S07): bar-aware lyrics editor bound to song sections` |
| S08 | Karaoke-Vorschau, Bühnenfenster, Einzähler, Tap-to-Sync | Claude Opus 5.5 / Antigravity | `feat(S08): karaoke preview, stage window, count-in and tap-to-sync timing` |
| S08b | Downbeat/Intro am Liedanfang (D46) | Antigravity | `fix(S08b): align opening downbeat and intro section to audio start` |
| S08c | BPM-Chips je Tempo-Segment auf der Timeline (D47) | Antigravity | `feat(S08c): per-segment BPM chips and editing on the timeline` |
| S09 | `.lwh`/`.lwhz`, Autosave/Wiederherstellung, Export TXT/MD/LRC/PDF | Antigravity | `feat(S09): project files, autosave recovery and txt/md/lrc/pdf export` |
| S10 | Offline-Phonetik DE/EN, Silben, Reimbewertung, Nutzerwörterbuch | Claude Opus 5.5 (Claude Code) | `feat(S10): offline phonetics engine with lexicons, syllables and rhymes` |
| S11 | Textmarker-Reime, Flow-Meter, Reime-Tab, Synonyme | Muse Ember 1.1 Free (OpenCode) | `feat(S11): highlighter-style rhyme analysis, flow meter and suggestions` |
| S12 | BYOK-KI (OpenAI, Anthropic, Gemini, kompatibel/Ollama), KI-Tab, KI-Einstellungen – **nur gegen Mocks verifiziert** | Muse Ember 1.1 Free (OpenCode) | `feat(S12): bring-your-own-key ai assistant with streaming suggestions` |
| S13 | Scratch-Track-Aufnahme mit Takes | Muse Ember 1.1 (Muse Code) | `feat(S13): scratch track recording with takes` |
| S13b | Review S07–S13: Datenverlust-, Aufnahme-, Tastatur-, Popover-Fixes (D53/D54) | Claude Opus 5.5 (Claude Code) | `fix(S13b): review pass for editor, timing, projects, ai and takes` |
| S14 | Präzise Analyse mit *Beat This!* (optional, D55) | Claude Opus 5.5 (Claude Code) | `feat(S14): optional onnx-based analysis behind ml feature` |
| S14b | Build-/Check-/CI-Beschleunigung, Mock lazy (D56) | Muse Ember 1.1 (Muse Code) | `perf(S14b): speed up cargo, check, bundle and ci builds` |
| S14c | Feature `ml` standardmäßig im Build | Gemini 4 Hydrogen (Antigravity) | `build(S14c): enable ml feature by default` |

Stand nach S14c: Vitest 60 Dateien / 506 Tests · Rust 239 aktive Tests + 1 ignorierter Benchmark · Playwright 76 Szenarien · `pnpm check` warm ≈ 10 s.

### 5.2 Übergabewissen aus S00–S14c (verdichtete „Hinweise für den nächsten Schritt“)

**Arbeitsweise & Werkzeuge**
- `pnpm check` = `node scripts/check.mjs` (Frontend ∥ Rust, gepufferte Ausgabe, einmaliger Solo-Retry bei OOM). Nach Änderungen an der tsconfig-`include`-Liste kann der ESLint-Cache stale Parse-Fehler halten → `.cache/eslint` löschen.
- Ohne ONNX prüfen: `pnpm check:rust:no-ml`. Schnelle lokale Release-Smokes: `cargo build --profile release-fast`. Neue DSP-/Decode-Crates in der Root-`Cargo.toml` unter `[profile.dev.package.*]` mit opt-level 2 nachtragen.
- Webview prüfen: `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 pnpm tauri dev`, dann CDP. Playwright-Browser liegen unter `%LOCALAPPDATA%\ms-playwright`.
- `createBackend` ist `async` (Mock dynamisch); Tests importieren `MockBackend` aus `@/lib/backend/mock-backend` (nicht aus der Barrel-Datei).

**Muster, die bestehen bleiben müssen**
- Befehle: zuerst in `registry.ts` (mit `since`) und `commands.*` (DE/EN), dann `useCommand(…)`; `registry.test.ts` prüft Labels/Konflikte.
- Einstellungen: Feld in `src-tauri/src/storage/settings.rs` (+ Patch, Klemmung, Test) **und** `default-settings.json`, `pnpm bindings`, Mock-Klemmung in `applySettingsPatch` (`lib/backend/defaults.ts`); im Frontend `useSetting('x')` / `updateSettings({ x })`.
- Neue Fenster über `base_builder` in `src-tauri/src/windows.rs` (portables Webview-Profil, versteckter Start, Zoom) + Capability-Datei; Fenster aus async Commands erzeugen.
- Raster-Änderungen nur über `applyGrid`/`applyGridLive` + `commitLiveGridEdit`/Tap (`store/grid-actions.ts`); Zeit↔Takt nur über `lib/grid/grid-math.ts`/`lib/project/types.ts`; Zeile↔Zeit über `lib/editor/line-timing.ts` und `lib/timing/timing-engine.ts`.
- Nie aus einem CodeMirror-Update-Listener synchron dispatchen (per `queueMicrotask` entkoppeln). Editoren über `features/editor/cm/editor-registry.ts`.
- Take-Dateien nie direkt löschen: `deleteTake` + `endTakesSession`/`noteTakesSaved` (`features/takes/takes-actions.ts`).
- Analyse-Caches nur über `beat_this::grid_cache_file_name(hash, method)` und `structure_cache_file_name_for(hash, grid)`; neue ML-Modelle = Eintrag in `MlModelVariant::info()` mit commit-gepinnter URL + SHA-256 + Größe, `ML_ALGO_VERSION` erhöhen.
- Lexikon-/Synonymdaten nur über `tools/lexicon/build.py` (feste Commits, `--check`) + `THIRD_PARTY_NOTICES`.

**UI-Review & Text-Passform (✎ S14e1, D59)**
- Volle Review-Matrix: `pnpm test:ui:review` (~38 Szenen, Größen 1280/1000/960×640 + Oberflächengrößen 100–200 % + Einstellungs-/Bühnenfenster, 4 Projekte; statischer Build auf Port 1421, Screenshots + Befunde unter `test-results/review/`). Kern-Regressionen kompakt in `pnpm test:ui` (`e2e/text-fit.spec.ts`). Nach UI-Änderungen beide laufen lassen; Screenshots ansehen.
- Overflow-Detektor `e2e/helpers/overflow.ts` (Kategorien clipped/spill/ellipsis/placeholder/overlap, Allowlist `OVERFLOW_ALLOWLIST` nur mit Begründung). Neue bewusste Kürzungen brauchen Ellipse + `title`/Volltext.
- Layout-Regeln (D59): Dialoge (`Dialog.tsx`), Popover, Menüs und Selects begrenzen Höhe/Breite aufs Fenster und scrollen (`--radix-*-available-height`, `max-h-[min(calc(100vh-24px),…)]`); Select-Auslöser immer einzeilig (`truncate` + `title` auf dem Auslöser); Timeline-Höhe über `timelineHeightCap` (`features/shell/layout.ts`, kein Editor-Platzverlust bei 200 %); Einstellungsfenster skaliert mit `uiScale` (`windows.rs::settings_window_size`, ≤ 92 % Arbeitsbereich).
- Worst-Case-Demo: `?demo=worst` (`src/lib/demo/worst-case.ts`, nur Mock, nie Produktions-Bundle) – lange Namen/Zeilen, Emoji/CJK, lange Geräte-/Modellnamen; S16 nutzt dieselben Daten.
- Token-Disziplin: Tailwind-Reset auf `--lwh-*` – Default-Klassen (`rounded`, `shadow-sm`, `text-xs`, `animate-spin` …) sind wirkungslos; `src/styles/token-usage.test.ts` verbietet sie und prüft, dass `animate-*`/`text-*` im Theme existieren. i18n-Längenreport: `pnpm i18n:lengths`.
- Onboarding-Tipps (✎ S14e2, D60): Sichtbarkeit nur über `isTipVisible(tipsEnabled, dismissedTips, id)` (`features/onboarding/tips.ts`); Schließen schreibt die ID in `dismissedTips` (Sanitisierung in Rust `sanitize_dismissed_tips` und `defaults.ts` gespiegelt, ≤ 48 Zeichen/≤ 64 Einträge). `ContextTip` nie in feste Chrome-Höhen legen – bei 200 % mit Suchleiste wurde der Editor-Tipp gequetscht (`clipped`); Tipps gehören in Scrollbereiche/Popover. „Tipps zurücksetzen“ (Allgemein) löscht die Liste und setzt `tipsEnabled = true`.

**KI-Stand (✎ S14d: live verifiziert, D58)**
- Rust: `ai::{AiProviderConfig, AiProviderKind, AiRunRequest, AiTask}`; `ai::profiles::profile_for` (Eigenheiten je Provider+Modell, s. D58); `ai::providers::{ProviderAdapter, adapter_for, gemini_chat_url}` mit klassifizierten Stream-Deltas (Text/Reasoning/Error); `ai::service::AiService::{stream_chat, list_models}` mit `ChatCall` (Ausgabelimit, Leerlauf-Timeout 90 s), `send_with_retry` (max. 3 Versuche, `retry-after` ≤ 30 s) plus begrenzten 400-Parameter-Fallbacks mit Sitzungs-Gedächtnis (`LearnedCaps`), `validate_base_url`, `redact`, `classify_status`/`classify_stream_error` (auch Körper-Codes: `model_not_found`, „Unknown Model“, `invalid_api_key`, Quota-Codes); `ai::prompts::build_messages` + `PROMPT_VERSION` 2; `ai::parse::{extract_suggestions_report, strip_think_blocks}` (inkl. Trunkat-Salvage); `ai::check::enrich_suggestions`; `ai::keys::resolve_key_store` (Keyring/Datei/Memory). Client: Connect-Timeout 15 s, Gesamt-Timeout 240 s.
- Gemeinsamer Pfad App + Live-Harness: `ai::runner::{run_task, test_connection}` (Modell-/Temperatur-/Anzahl-Auflösung inkl. Profil-Klemmung, Ausgabelimit `1024 + 512×count`, einmaliger Retry bei komplett leerem Stream); `commands/ai.rs` ist dünner Wrapper. `ai_test_connection` fällt bei fehlender Modellliste auf einen Chat-Ping zurück und meldet `modelListAvailable`/`configuredModelListed`; Gemini- (`nextPageToken`) und Anthropic- (`after_id`) Paging vollständig.
- Live-Harness `pnpm test:ai:live` (`src-tauri/tests/ai_live.rs`, `#[ignore]` + `LWH_AI_LIVE=1`, optional `LWH_AI_LIVE_ONLY=<slug>`): liest `env/api-keys.env` nur in-memory (`ai::harness`), redigiert jede Ausgabe gegen alle Schlüssel-Werte, Bericht `target/ai-live-report.md` (gitignored), max. ~12 Anfragen/Anbieter. ✎ S14d-Auftrag für S15/S16: vor Releases erneut laufen lassen.
- Frontend: Presets nur je Familie (`lib/ai/provider-presets.ts`: OpenAI, Anthropic, Gemini, OpenAI-kompatibel = Ollama `http://localhost:11434/v1`); `backend.aiSetKey/aiProviderStatuses/aiListModels/aiTestConnection/aiRun/aiCancel`; `lib/ai/context.ts` (`buildAiRequest`), `lib/ai/insert.ts`, `store/aiStore.ts`; Combobox `components/ui/Combobox.tsx`; Demo-Provider nur im Browser-Mock.

**Distribution, Updates & Release (✎ S15, D61)**
- Version nur über `pnpm release:version x.y.z [--no-git]` ändern (package.json → Cargo-Workspace + `Cargo.lock` + `CHANGELOG.md`, lokaler Commit + Tag, nie Push). `CHANGELOG.md` „Unreleased“ ist die Quelle der Release-Notes (`scripts/changelog-notes.mjs`).
- Release: Tag `v*` → `.github/workflows/release.yml` (Entwurf, Matrix Windows/macOS arm64+x64/Linux via `tauri-apps/tauri-action@v1`, `latest.json`, Job „portable“). Updater-Endpunkt schreibt der Workflow aus `GITHUB_REPOSITORY`; im Repo steht `zfzfg/LWH`. Lokale `pnpm tauri build` brauchen `TAURI_SIGNING_PRIVATE_KEY` (Inhalt oder Pfad von `%USERPROFILE%\.tauri\lwh-updater.key`) + `TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""`, weil `createUpdaterArtifacts` aktiv ist; `beforeBuildCommand` erzeugt `target/licenses/THIRD_PARTY_LICENSES.txt` (Bundle-Ressource).
- Portable-ZIP lokal: `pnpm release:portable` nach `pnpm tauri build` (prüft: kein `data/`, keine Modelle, `portable.flag` + LIESMICH vorhanden).
- Drittanbieter: `pnpm notices` (Inventar in `docs/THIRD_PARTY_NOTICES.md`, Datei ist von Prettier ausgenommen); CI-Frontend-Job und Release prüfen `--check`.
- Browser-Demo: `?update=available|none|error|notConfigured`, `&portable=1`; Menü-only-Befehle (z. B. `app.about`) in E2E über `globalThis.__lwhMenu(id)` (nur MockBackend). Die Start-Prüfung läuft 4 s nach dem Start (`STARTUP_CHECK_DELAY_MS`).
- Sektionstypen (D62): Labels/Farben nie über `t('sections.<kind>')` oder feste Tokens holen, sondern `sectionKindLabel`/`sectionColor`/`defaultBarsPerLine` aus `lib/structure/section-types.ts` (+ `useSectionTypesVersion()` in Komponenten).
- KI-Kontext (D63): Prompt-Änderungen erhöhen `PROMPT_VERSION` (jetzt 3); Analyse und lokale Prüfung teilen `ai::craft::analyze`.

**Offene Prüfpunkte aus früheren Schritten**
- Manuelle Stimmaufnahme über einen Loop (±10 ms nach Kalibrierung, B26) → S16.
- LRC-Datei in einem externen Player prüfen (S09) → S16.
- macOS/Linux bisher nur per Code geprüft; CI und Release-Workflow liefen mangels Remote noch nie auf GitHub (✎ S15: Workflows mit actionlint geprüft; erster Lauf nach dem Push des Nutzers → S16).

---

### S14d – KI-Provider-Test & Anpassung *(Zwischenschritt vor S15)*

**Ziel:** Alle in `env/api-keys.env.example` vorgesehenen Anbieter und Modelle sowie die bestehenden Adapter **real** verifizieren und die Provider-Struktur dort robust anpassen, wo echte APIs von den S12-Annahmen abweichen. Ergebnis: Jede Kombination aus Anbieter und Modell, für die der Nutzer einen Schlüssel hinterlegt hat, besteht Verbindungstest, Modellliste, alle fünf Tasks, Abbruch und die Fehlerpfade – und jede gefundene Eigenheit ist durch einen deterministischen Mock-Test abgesichert.
**Voraussetzungen:** S14c. Schlüssel liegen lokal in `env/api-keys.env` (vom Nutzer gepflegt, gitignored).

**Ziel-Matrix** (aus `env/api-keys.env.example`; Schlüsselname → Basis-URL → Modell):

| Anbieter | Variablen | Basis-URL (Vorlage) | Modell (Vorlage) | Erwartete Familie / zu prüfen |
|---|---|---|---|---|
| Z.ai (Pay-as-you-go) | `ZAI_API_KEY`, `ZAI_BASE_URL`, `ZAI_MODEL` | `https://api.z.ai/api/paas/v4` | `glm-5.3-flash` | OpenAI-kompatibel mit **`/v4`** statt `/v1`; Thinking-/Reasoning-Felder (`reasoning_content`, ggf. `thinking`-Parameter), Temperaturbereich, `response_format`, Modellliste vorhanden? |
| Experiential Labs | `EXPERIENTIAL_LABS_API_KEY`, `EXPERIENTIAL_LABS_BASE_URL`, `EXPERIENTIAL_LABS_MODEL` | `https://api.experientiallabs.ai/v1` | `qwen4-35b-a3b-uncensored:free` | OpenAI-kompatibel; Modell-ID mit `:` und `:free`-Suffix (Rate-Limits, 429-Pfad), Qwen-typische `<think>`-Blöcke im Text, JSON-Treue |
| OpenAI | `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL` | `https://api.openai.com/v1` | `gpt-6-luna` | Adapter `openai`; `max_completion_tokens` statt `max_tokens`, ggf. nur Standard-`temperature` erlaubt, Reasoning-Anteile, `response_format` (`json_object` vs. `json_schema`) |
| Muse (Meta Model API) | `MODEL_API_KEY` (**abweichender Name**), `MUSE_BASE_URL`, `MUSE_MODEL` | `https://api.meta.ai/v1` | `muse-ember-1.1` | Erst klären, ob der Endpunkt OpenAI-kompatibel ist (Pfad, Antwortformat, SSE-Format); sonst eigener Adapter |
| Anthropic (Bestand) | optional `ANTHROPIC_API_KEY` (+ `_BASE_URL`, `_MODEL`) | Standard des Adapters | Nutzerwahl | nur live, wenn ein Schlüssel hinterlegt ist; sonst Mock + Vermerk |
| Gemini (Bestand) | optional `GEMINI_API_KEY` (+ `_BASE_URL`, `_MODEL`) | Standard des Adapters | Nutzerwahl | nur live mit Schlüssel; Modellliste mit Paging |
| Ollama (Bestand) | optional `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | `http://localhost:11434/v1` | lokal installiertes Modell | nur live, wenn Ollama läuft; sonst Mock + Vermerk |

Die Vorlage nennt Basis-URLs und Modelle; ob die Endpunkte genau so funktionieren, ist Gegenstand dieses Schritts. Aktuelle Anbieter-Doku (Pfade, Header, Streaming-Events, Parameter) vor jeder Anpassung prüfen – keine Annahmen aus dem Gedächtnis festschreiben.

**Sicherheitsregel (strikt, gilt für den ganzen Schritt; s. §2.6)**
- [x] `env/api-keys.env` wird von der KI **nie** geöffnet, gelesen, angezeigt, durchsucht, kopiert oder in den Kontext geladen. Planung und Code orientieren sich ausschließlich an `env/api-keys.env.example`.
- [x] Der Live-Harness liest die Datei **zur Laufzeit rein in-memory** (eigener kleiner Parser `KEY=VALUE`, Kommentare/Leerzeilen/Anführungszeichen, in eine `HashMap`; kein `std::env::set_var`, kein dotenv-Crate, das Prozess-Umgebungsvariablen setzt, keine Weitergabe an Kindprozesse).
- [x] Schlüssel werden weder geloggt noch in Code, Fixtures, Snapshots, Berichten, Plan, Commit-Messages oder Screenshots gespeichert. Jede Ausgabe des Harness (Fortschritt, Fehler, Panics, Bericht) läuft durch eine Redaktion gegen **alle** geladenen Werte (inkl. typischer Varianten: `Bearer <key>`, URL-kodiert, gekürzte Präfixe); Debug-Ausgaben von Strukturen mit Schlüsseln sind verboten (eigene `Debug`-Implementierung mit `***` oder Newtype `SecretString`).
- [x] Fehlschläge geben nur Anbieter, Statuscode, LWH-Fehlercode und redigierten, gekürzten Text aus – nie Request-Header.
- [x] Ein Unit-Test belegt die Harness-Redaktion (synthetischer Fake-Schlüssel in Fehlertext, Panic-Nachricht und Bericht → nur `***`).
- [x] `.gitignore` deckt `env/*.env` ab; vor dem Commit per `git status`/`git diff --cached --stat` geprüft, dass nur `env/api-keys.env.example` (nur Platzhalter) versioniert ist; `git grep` auf typische Schlüsselpräfixe ohne Treffer.
- [x] In CI und in `pnpm check` laufen nie Live-Tests; der Harness überspringt sich ohne ausdrückliche Freigabe.

**Aufgaben – Live-Test-Harness**
- [x] Gemeinsame Ausführungslogik aus den Commands herauslösen, damit Harness und App denselben Codepfad prüfen: z. B. `ai::runner::{test_connection, list_models, run_task}` (Modell-/Temperatur-/Anzahl-Auflösung, Prompt, Stream, Extraktion, lokale Prüfung); `commands/ai.rs` wird zum dünnen Wrapper. Keine IPC-Änderung nötig, sonst `pnpm bindings`.
- [x] Harness als Rust-Integrationstest `src-tauri/tests/ai_live.rs` (alle Tests `#[ignore]`, zusätzlich Gate `LWH_AI_LIVE=1`), Aufruf über `pnpm test:ai:live` (z. B. `cargo test -p lwh --test ai_live -- --ignored --test-threads=1`). Fehlt `env/api-keys.env` oder ein Eintrag, wird die Kombination mit „übersprungen (kein Schlüssel)“ gemeldet, nicht als Fehler.
- [x] Anbieter-Liste des Harness aus der Vorlage ableiten (Präfixe `ZAI_`, `EXPERIENTIAL_LABS_`, `OPENAI_`, `MUSE_` + `MODEL_API_KEY`) plus optionale Bestands-Anbieter (`ANTHROPIC_`, `GEMINI_`, `OLLAMA_`). Die Vorlage `env/api-keys.env.example` um die optionalen Einträge als **auskommentierte Platzhalter** ergänzen (keine echten Werte).
- [x] Je Kombination prüfen und messen: `aiTestConnection` (Erfolg, Modellanzahl, konfiguriertes Modell in der Liste?), `aiListModels`, `aiRun` für **alle fünf Tasks** (`nextLine`, `completeLine`, `rewriteLine`, `rhymesInContext` mit lokalen Reimkandidaten, `custom`) mit einem kleinen, selbst geschriebenen deutschen und einem englischen Beispielkontext (keine fremden Songtexte), `count` 3: Anzahl Vorschläge > 0, Sprache stimmt, Extraktionspfad (JSON/Code-Fence/eingebettet/Zeilen-Fallback), Zeit bis zum ersten Delta, Gesamtzeit.
- [x] `aiCancel`: Lauf starten, nach dem ersten Delta abbrechen → `cancelled` innerhalb von 500 ms, keine weiteren Deltas.
- [x] Fehlerpfade live, ohne Kontingente zu strapazieren: ungültiger Schlüssel (synthetischer Fake-Wert) → `aiUnauthorized`, echter Schlüssel taucht in keiner Meldung auf; unbekanntes Modell → `aiModelNotFound` (manche Anbieter antworten mit 400 statt 404 → Eigenheit, s. u.); ungültige/HTTP-Basis-URL → `aiInvalidUrl`; Offline (nicht auflösbarer Host) → `aiOffline`. 429/5xx-Retry **nicht** provozieren, nur beobachtete Fälle dokumentieren; der Retry-Pfad bleibt per Mock abgesichert.
- [x] Kosten-/Kontingentschutz: höchstens ~12 Anfragen pro Anbieter und Lauf, Ausgabelimit je Anfrage, keine Schleifen/Parallelität gegen denselben Anbieter.
- [x] Bericht: redigierte Markdown-Tabelle auf stdout und unter `target/ai-live-report.md` (gitignored) – Anbieter · Modell · Test · Ergebnis · Fehlercode · Latenzen · Extraktionspfad. Die Tabelle (ohne Schlüssel, ohne Rohantworten) kommt in den Erledigt-Block.

**Aufgaben – Prüfung & Anpassung der Provider-Struktur** (`src-tauri/src/ai/{providers,service,parse,prompts,mod}.rs`, `src/lib/ai/`)
- [x] **URL-Konstruktion:** Basis-URLs mit beliebigem Versionssegment (`/v1`, `/v4`, `/api/paas/v4`, `/compat/v1` …) korrekt verbinden; kein doppeltes oder fehlendes Segment; Tests je Vorlage-URL.
- [x] **Auth-Header:** `Authorization: Bearer` (OpenAI/kompatibel), `x-api-key` + `anthropic-version` (Anthropic), `x-goog-api-key` (Gemini); prüfen, ob Z.ai/Experiential Labs/Muse zusätzliche oder andere Header verlangen.
- [x] **Modellliste:** Formate `data[].id` / `models[].name` / ggf. abweichende Formen robust parsen; Gemini-Paging (`nextPageToken`) vollständig lesen; fehlt der Endpunkt (404/405), fällt `aiTestConnection` auf einen minimalen Chat-Ping (kleinstes Ausgabelimit) zurück und meldet „Verbindung ok, Modellliste nicht verfügbar“ statt eines Fehlers.
- [x] **Structured Output:** pro Anbieter klären, ob `response_format: {type: "json_object"}` bzw. `json_schema` akzeptiert wird; bei Ablehnung (400 mit Hinweis auf den Parameter) einmal ohne den Parameter wiederholen und die Fähigkeit für die Sitzung je Provider+Modell merken; Prompt + robuste Extraktion bleiben der Fallback.
- [x] **Parameter-Eigenheiten:** Ausgabelimit setzen (`max_completion_tokens` für OpenAI-Reasoning-Modelle, `max_tokens` sonst; Anthropic konfigurierbar statt fest 1024); `temperature` nur senden, wo erlaubt (sonst weglassen und im UI erklären, dass das Modell die Kreativität selbst steuert); Temperaturbereich je Anbieter klemmen; unbekannte-Parameter-Fehler (400 `unsupported_parameter` o. ä.) einmalig mit reduziertem Body wiederholen – nie in einer Schleife.
- [x] **Reasoning/Thinking im SSE-Stream:** Felder wie `delta.reasoning_content`/`delta.reasoning`, Anthropic `thinking_delta` und `<think>…</think>`-Blöcke im Text erkennen: nie als Vorschlagstext übernehmen, aber als Lebenszeichen werten (kein Timeout, solange der Anbieter „denkt“); Option prüfen, Thinking für diese kurzen Aufgaben abzuschalten, wenn der Anbieter das anbietet (z. B. `thinking`-Parameter bei GLM). Optional: dem Frontend ein „Denkt nach…“ signalisieren – nur mit typisiertem Event statt `Channel<String>`, dann `pnpm bindings` + `TauriBackend`/`MockBackend` + `aiStore` anpassen.
- [x] **Fehler im Stream:** `data: {"error": …}` bzw. `event: error` (HTTP 200 mit Fehler im Stream) auf passende LWH-Fehlercodes abbilden statt „empty reply“; Fehlerkörper-Codes wie `model_not_found`, `invalid_api_key`, `insufficient_quota`, `rate_limit_exceeded` auch bei untypischen HTTP-Status korrekt klassifizieren.
- [x] **Timeouts:** Gesamt-Timeout (240 s) um ein Leerlauf-Timeout zwischen SSE-Ereignissen ergänzen; Reasoning-Ereignisse zählen als Aktivität.
- [x] **Anbieter-Profile:** Eigenheiten zentral beschreiben (z. B. `ai/profiles.rs`: erkannt über Typ + Host der Basis-URL – `api.openai.com`, `api.z.ai`, `api.experientiallabs.ai`, `api.meta.ai`, localhost – plus zur Laufzeit gelernte Fallbacks). Bevorzugt ohne Schemaänderung an `AiProviderConfig`; falls ein Feld nötig wird (z. B. `preset`), mit Serde-Default, Settings-Normalisierung, `default-settings.json`, Bindings und Mock. Bei Bedarf (Muse nicht OpenAI-kompatibel) ein eigener Adapter/`AiProviderKind` nach Anbieter-Doku. Ergebnis als neue Entscheidung **D58** dokumentieren.
- [x] **Prompts (`prompts.rs`):** prüfen, ob alle Modelle die JSON-Vorgabe einhalten; ggf. präzisieren (Beispiel-Objekt, „keine Erklärungen“); bei Änderung `PROMPT_VERSION` erhöhen und Prompt-Snapshots aktualisieren. Regeln (Originaltexte, keine Künstler-Imitation, Sprache einhalten) bleiben unverändert.
- [x] **Extraktion (`parse.rs`):** `<think>`-Blöcke entfernen, JSON mit führendem Text/abschließender Erklärung, abgeschnittenes JSON am Ausgabelimit (Teilergebnisse retten), nummerierte Listen.
- [x] **UI-Presets in den KI-Einstellungen** (`provider-presets.ts`, `AiPane`): benannte Vorlagen statt nur Familien – z. B. „OpenAI“, „Z.ai“, „Experiential Labs“, „Muse (Meta)“, „Anthropic“, „Google Gemini“, „Ollama (lokal)“, „Anderer OpenAI-kompatibler Dienst“ – jeweils mit Typ, Basis-URL, Name und **Modellvorschlag als Platzhalter** (die tatsächliche Auswahl kommt weiter aus der abgerufenen Liste bzw. Freitext, S12). Temperatur ausgeblendet/erklärt, wo das Modell sie nicht unterstützt. Texte DE/EN ohne Jargon (§3.10); Basis-URL unter „Erweitert“. MockBackend-Demo-Provider unverändert nur im Browser-Mock.
- [x] **Akzeptanz-/Fehlertexte:** Rückmeldungen von „Verbindung testen“ präzisieren (ok · ok ohne Modellliste · Modell nicht in der Liste · Schlüssel ungültig · Kontingent/Limit erreicht · nicht erreichbar), jeweils mit Lösungsweg.

**Tests (deterministisch, laufen in `pnpm check`)**
- [x] Für **jede** im Live-Lauf gefundene Eigenheit ein Mock-Regressionstest gegen den lokalen HTTP-Server in `ai::service`-Tests (bzw. Adapter-Unit-Test), der ohne die Anpassung scheitert – z. B.: `/v4`-Basis, Reasoning-Deltas ohne Content, `<think>`-Blöcke, Fehler-Event im Stream, 400 bei `response_format`/`temperature` mit einmaligem Fallback, 400 `model_not_found`, Modellliste fehlt → Chat-Ping, Gemini-Paging, Leerlauf-Timeout.
- [x] Redaktionstest des Harness (s. Sicherheitsregel) und Parser-Test für das `.env`-Format (Kommentare, Leerzeilen, Anführungszeichen, `=` im Wert).
- [x] Frontend: Presets (Vitest), KI-Einstellungen mit neuen Vorlagen und Testergebnissen (Testing Library), bestehendes E2E-Szenario „AI tab …“ grün; ggf. Screenshot `settings-ai` ergänzen.

**Akzeptanzkriterien**
- [x] Für jeden Anbieter der Vorlage, dessen Schlüssel der Nutzer hinterlegt hat: Verbindungstest, Modellliste (oder dokumentierter Fallback), alle fünf Tasks, Abbruch und die drei Fehlerpfade (Schlüssel, Modell, URL) live grün; Ergebnistabelle im Erledigt-Block. Nicht verfügbare Anbieter (kein Schlüssel, Ollama nicht installiert) sind mit Grund vermerkt und per Mock abgedeckt.
- [x] Jede gefundene Eigenheit hat einen deterministischen Mock-Test; `pnpm check` grün ohne Netz.
- [x] Nachweis, dass kein Schlüssel in Repo, Logs, Berichten oder Chat gelangt ist (Redaktionstest, `git grep`, `git status`).
- [x] KI-Fehler blockieren nie den Editor; ohne KI bleibt die App vollständig nutzbar; KI bleibt standardmäßig aus.
- [x] Bei UI-Änderungen: `pnpm test:ui` grün, Design-Checkliste §3.11 für die KI-Einstellungen bestätigt.

**Commit:** `feat(S14d): live-verified ai providers with quirk-aware adapters`

> **Status:** ✅ erledigt · **Datum:** 2026-12-10 · **Ausgeführt von:** Muse Ember 1.1 (Muse Code) · **Commit:** `feat(S14d): live-verified ai providers with quirk-aware adapters`
>
> **Zusammenfassung:** Alle vier Anbieter der Vorlage live verifiziert (52/52 Harness-Checks grün, s. Tabelle unten); Anthropic/Gemini/Ollama mangels Schlüssel lokal übersprungen und per Mock abgedeckt. Die Provider-Schicht ist jetzt eigenheiten-fest: Profile je Anbieter+Modell (D58), gemeinsamer Runner für App und Harness, begrenzte Parameter-Fallbacks mit Sitzungs-Gedächtnis, Reasoning- und Fehler-Events im Stream, Leerlauf-Timeout, vollständiges Modell-Paging (Gemini/Anthropic), `<think>`-Stripping plus Salvage trunkierter JSONs, präzise Verbindungstest-Rückmeldungen und benannte UI-Vorlagen. Der Live-Harness (`pnpm test:ai:live`) liest `env/api-keys.env` ausschließlich zur Laufzeit in-memory, redigiert jede Ausgabe und schreibt den Bericht nach `target/ai-live-report.md` (gitignored). Werkzeuge geprüft: Node 26.14.0, pnpm 12.21.0, Rust 1.100.0 (wie §4.1).
>
> **Live-Ergebnisse** (`pnpm test:ai:live`, je Anbieter: Verbindung, Modellliste, 5 Tasks DE mit `count` 3, 1 Task EN, Abbruch, Fehlerpfade Schlüssel/Modell/URL/offline; Latenz = Zeit bis erstes Text-Delta):
>
> | Anbieter | Modell | Modelle | Verbindung/Liste | Tasks (DE+EN) | Abbruch | Fehlerpfade | Erstes Delta | Extraktion |
> |---|---|---|---|---|---|---|---|---|
> | Z.ai | `glm-5.3-flash` | 13 | ok, Modell gelistet | 6/6 ok | ok (cancelled) | alle ok (Modell: 400 Code 1211 → `aiModelNotFound`) | 0,8–1,2 s | durchgehend `json` |
> | Experiential Labs | `qwen4-35b-a3b-uncensored:free` | 327 | ok, Modell gelistet | 6/6 ok | ok (cancelled) | Schlüssel/URL/offline ok; Modell → 401 des Gateways (Eigenheit, s. u.) | 0,6–6,9 s | `json`, 1× `embedded` |
> | OpenAI | `gpt-6-luna` | 100 | ok, Modell gelistet | 6/6 ok | ok (cancelled) | alle wie erwartet (`aiModelNotFound` bei unbekanntem Modell) | 1,4–1,9 s | durchgehend `json` |
> | Muse (Meta) | `muse-ember-1.1` | 11 | ok, Modell gelistet | 6/6 ok | ok (cancelled) | alle wie erwartet | 2,3–15,7 s | durchgehend `json` |
> | Anthropic / Gemini | – | – | übersprungen (kein Schlüssel) | übersprungen | – | Mock-abgedeckt (u. a. Paging) | – | – |
> | Ollama (lokal) | – | – | übersprungen (nicht konfiguriert) | übersprungen | – | Mock-abgedeckt | – | – |
>
> **Abweichungen vom Plan:**
> - 🔧 Korrektur: Z.ai lieferte im ersten Lauf nur Reasoning (`reasoning_content`), keinen Antworttext – die Standard-Reasoning-Tiefe verbrauchte das 1280-Token-Budget komplett. Fix: `thinking: disabled` plus `reasoning_effort: "low"` im Z.ai-Profil und größeres Ausgabebudget (`1024 + 512 × count`, max. 8192). — Grund: GLM-5.3 denkt immer, zählt Reasoning aber gegen `max_tokens`. — Auswirkung: Z.ai-Tasks von ~30 s (Fehler) auf ~1–2 s; per Mock-Test (`strip_for_400`) und zweitem Live-Lauf verifiziert.
> - 🔧 Korrektur: Z.ai antwortet bei unbekanntem Modell mit HTTP 400 und Code `1211` („Unknown Model, please check the model code.“) statt 404. — Grund: `classify_status`/`classify_stream_error` erkennen jetzt auch „Unknown Model“ und Körper-Codes (`model_not_found`, `invalid_api_key`, Quota-Codes) bei atypischen Status. — Auswirkung: korrekter Code `aiModelNotFound`; Mock-Regressionstest mit der Live-Antwortform.
> - ✨ Verbesserung: Gemeinsamer Codepfad `ai::runner::{run_task, test_connection}` für Commands und Harness (Plan-Vorschlag umgesetzt); einziger IPC-Zuwachs sind `AiTestResult.modelListAvailable` und `configuredModelListed` für präzise UI-Texte — Bindings regeneriert, Mock/Tauri/Tests nachgezogen. Kein Schemawechsel an `AiProviderConfig` (Entscheidung D58).
> - ✨ Verbesserung: Service-Härtung — Sitzungs-Gedächtnis für Parameter-Ablehnungen (max. 2 begrenzte Fallbacks, nie Schleife), Leerlauf-Timeout 90 s (Reasoning-Chunks zählen als Aktivität), Fehler-Events im Stream werden klassifiziert statt „empty reply“, Anthropic-`max_tokens` und Gemini-`maxOutputTokens` aus dem Ausgabelimit statt festem Wert, einmaliger Runner-Retry bei komplett leerem Stream (Meta lieferte im Volllauf zweimal einen leeren Stream; isoliert grün – per Mock-Test abgesichert).
> - ✨ Verbesserung: Prompts auf Version 2 (Beispielform, „keine Fences/Erklärungen“), Extraktion mit `<think>`-Stripping und Salvage trunkierter JSONs, vollständiges Gemini-/Anthropic-Modell-Paging, benannte UI-Vorlagen (OpenAI, Z.ai, Experiential Labs, Muse (Meta), Anthropic, Gemini, Ollama lokal, eigener kompatibler Dienst) mit Basis-URL unter „Erweitert“ und Temperatur-Hinweis bei Reasoning-Modellen.
> - 🔧 Korrektur: Experiential Labs antwortet bei unbekanntem Modell mit 401-artiger Ablehnung statt `model_not_found` (live zweimal reproduziert). — Grund: Gateway-Routing antwortet auth-ähnlich; im UI ist der Fall vom Schlüssel-Fehler nicht sicher unterscheidbar. — Auswirkung: dokumentierte Eigenheit; der Harness akzeptiert für genau diesen Anbieter+Pfad `aiUnauthorized` und vermerkt es im Bericht. Kein Code-Fallback möglich.
> - ⏩ Verschoben: „Denkt nach…“ als typisiertes Stream-Event im Frontend → B33 — Grund: Reasoning wird serverseitig korrekt ignoriert/als Aktivität gezählt; die UI-Anzeige ist optional und berührt `aiStore`/`Channel<String>`-IPC.
>
> **Angepasste spätere Schritte:** keine inhaltlichen (S15/S16 nennen `pnpm test:ai:live` bereits); §5.2 „KI-Stand“ auf den S14d-Stand aktualisiert (✎ S14d).
> **Verifikation:** `pnpm check` ✅ (Vitest 61 Dateien / 510 Tests · Rust 264 bestanden + 1 ignorierter Benchmark; `ai_live` ist `#[ignore]` und läuft nie in `pnpm check`) · `pnpm check:rust:no-ml` ✅ · `pnpm test:ui` ✅ (76 Szenarien; Screenshots `settings-ai` hell/dunkel × DE/EN angesehen) · `pnpm test:ai:live` ✅ (52 ok, 0 FAIL, 3 Anbieter übersprungen; Bericht `target/ai-live-report.md`, gitignored) · `pnpm bindings` gelaufen (Bindings-Test grün) · manuell: Vorher/Nachher-Live-Läufe (Z.ai 30 s/Fehler → ~1 s; Muse-Einzelanbieter zur Diagnose) · Geheimnis-Scan über Diff + neue Dateien: nur synthetische Fake-Schlüssel in Tests; `env/api-keys.env` nie geöffnet/gelesen (Existenzprüfung per `Test-Path` vor Beginn), nur `env/api-keys.env.example` versioniert.
> **Design-Checkliste §3.11:** ✅ für die KI-Einstellungen (hell/dunkel per Screenshot bei 640×480 geprüft, keine Farbwerte außerhalb der Tokens, alles per Tastatur erreichbar inkl. nativem `<details>`, DE+EN-Texte, keine neuen Animationen; die 200-%-Oberflächenprüfung bleibt Teil von S14e)
> **Bekannte Probleme / offene Punkte:** Meta-Antworten brauchen gelegentlich >10 s bis zum ersten Delta (anbieter-seitig, s. Tabelle); Experiential-401 bei unbekanntem Modell (s. o.); Anthropic/Gemini/Ollama mangels lokalem Schlüssel/Installation nur per Mock verifiziert (Harness meldet sie als übersprungen).
> **Hinweise für den nächsten Schritt:** S14e sollte die neuen KI-Einstellungen (Vorlagen-Auswahl, „Erweitert“-Bereich, Temperatur-Hinweis, Verbindungstest-Rückmeldungen) in der Overflow-/Text-Passform-Prüfung mitprüfen. Bei Live-Auffälligkeiten gezielt mit `LWH_AI_LIVE_ONLY=<slug>` einen Anbieter prüfen (Budget ~12 Anfragen/Anbieter und Lauf bleibt).

---

### S14e – Frontend-UI-Check, Polishing & Verbesserungsimplementierung *(Zwischenschritt vor S15)*

**Ziel:** Systematisches UI-/UX-Review der **gesamten** App mit anschließender direkter Umsetzung der Verbesserungen: Texte passen in DE und EN bei jeder unterstützten Breite und Oberflächengröße, Abläufe sind ohne Erklärung verständlich, Zustände sind eindeutig, Bewegung und Details sind poliert – überprüft per Screenshots und abgesichert durch Regressionstests.
**Voraussetzungen:** S14d (die neuen KI-Einstellungen/Presets werden mitgeprüft).
**Aufteilung (§0.8, erfolgt):** **S14e1** = Werkzeuge + Review-Befunde + Critical-/High-/Medium-Fixes (✅ 2026-12-10, s. u.); **S14e2** = Onboarding-Hinweise, Microcopy-/Terminologie-Liste, Zustandsinventar, übrige Low-/Motion-Punkte (⬜, s. u.). Der Prüfumfang oben gilt für beide Teile.

**Prüfumfang (Oberflächen)**

| Bereich | Oberflächen |
|---|---|
| Hauptfenster | Willkommensbildschirm (leer, mit „Zuletzt geöffnet“, Wiederherstellung), Drop-Overlay, Import-Fortschritt, Toolbar (Titel, Raster-Chip, Tonart-Chip, Analyse, Export), Fehler-Boundary |
| Timeline | Lineal, Sektionsspur (Inline-Umbenennen, Kontextmenü), TempoTrack + Segment-Popover (`?tempoMap=1`), Wellenform, Vocal-Space-Streifen, Take-Spuren, Zoom/Loop |
| Transport | Play/Stop, Zeit/Takt-Anzeige, Metronom-Punkte, Loop, Klick, Einzähler, Lautstärke, Aufnahme + Minimeter |
| Sidebar & Editor | Strukturliste, Notizen, Lyrics-Editor (Gutter links/rechts, Reimmarker, Flow-Warnungen, Pausentakte, Überlauf), FindBar, Song-Info-Popover, Wort-Popover, Aussprache-Dialog, verwaiste Texte |
| Inspector-Tabs | Vorschau/Karaoke (inkl. Tap-to-Sync), Reime (Filter, Gruppen, angeheftet), Aufnahmen (Gerät, Pegel, Liste, Mikrofon-Fehler), KI (leer, ausgeschaltet, laufend, Fehler, Ergebnisse) |
| Einstellungsfenster | alle Tabs (Allgemein, Editor, Audio inkl. „Präzise Analyse (ML)“ in allen Zuständen, KI inkl. Anbieter-Editor/Presets/Testergebnisse, weitere) |
| Bühnenfenster | Text-Skalierung, lange Zeilen, Einzähler, leerer Zustand |
| Dialoge & Overlays | Export (alle Formate/Vorschau), Ungesichert-Abfrage, Analyse-überschreibt-Abfrage, Tastenkürzel-Übersicht, Raster-Popover, Kontextmenüs, Tooltips, Toasts (Erfolg/Fehler/Hintergrund), Comboboxen/Selects (lange Einträge) |

#### S14e1 – Review-Werkzeuge + Critical-/High-/Medium-Fixes

**Pflicht-Skills & Kriterien**
- [x] `/apple-design` und `/emil-design-eng` (Before/After) über alle Oberflächen; `/break-ui` über `?demo=worst`; Token-Audit als `token-usage.test.ts` – jeweils abgeglichen mit §3 und §3.11. Befunde mit Schweregrad, Ort und Fix-Status in der Tabelle im Erledigt-Block.
- [x] **Text-Passform & Overflow-Check:** alle Texte in **DE und EN** bei 1280 px, ~1000 px, 960 × 640, Oberflächengröße **100–200 %** (`uiScale`) sowie hell und dunkel (Matrix `pnpm test:ui:review`, 988/988 ohne Befunde außerhalb der Allowlist). Beabsichtigtes Kürzen nur mit Ellipse und erreichbarem Volltext (`title`).
- [x] **Intuitivität & Verständlichkeit:** Microcopy nach §3.10 und Zustandsinventar je Oberfläche → **S14e2** (dort erledigt: Onboarding-Hinweise, Terminologie-Liste und Zustandsinventar im S14e2-Erledigt-Block). In S14e1 erledigt: deaktivierte KI-Aktionen erklären den Grund (`title`), mehrdeutige Vorlagen-Beschriftung durch „Neu aus Vorlage“ ersetzt, Jargon-Überschrift „(ML)“ entfernt.
- [x] **Design- & Motion-Polish (Audit):** `motion.css` gegen §3.7 geprüft (kein `transition: all`/`ease-in`, keine Animation auf Tastaturaktionen, Reduced-Motion-Pfade vorhanden) – keine Abweichungen; visuelle Polish-Fixes in der Befundtabelle. Neue Animationen weiterhin nur mit Zweck (§3.7).

**Aufgaben – Werkzeuge**
- [x] Review-Szenario `e2e/ui-review.spec.ts` per `pnpm test:ui:review` (eigener statischer Build, Port 1421; nicht Teil von `pnpm test:ui`): ~38 Szenen über alle Oberflächen, Screenshots je Projekt (hell/dunkel × DE/EN) für 1280 px, ~1000 px, 960 × 640, Oberflächengrößen 100–200 % (CSS-Viewport-Emulation), Einstellungs- und Bühnenfenster. Zusätzlich nativ in `pnpm tauri dev` mit echtem `uiScale` geprüft (100/150/200, Laufzeit-Systemwechsel).
- [x] Automatischer Overflow-Detektor `e2e/helpers/overflow.ts` (clipped/spill/ellipsis/placeholder/overlap; Allowlist mit Begründung): wird in der Review-Matrix ausgewertet und als kompakte Regression in `e2e/text-fit.spec.ts` (Teil von `pnpm test:ui`) übernommen.
- [x] Worst-Case-Demo-Daten `?demo=worst` (`src/lib/demo/worst-case.ts`, nur MockBackend, nie im Produktions-Bundle): sehr lange Projekt-, Sektions- und Anbieternamen, lange Zeilen, 24 Sektionen, Emoji/CJK, lange Geräte- und Modellnamen. S16 nutzt dieselben Daten weiter.
- [x] i18n-Längenreport `pnpm i18n:lengths` (`scripts/i18n-lengths.mjs`): DE-≥1,4×-EN-Vergleich + Budgets für enge Controls. Ergebnis: 2 Überschreitungen (`rhymeKind.identical`, `settings.ai.modelPlaceholder`) → Prüfliste in S14e2.

**Aufgaben – Umsetzung**
- [x] Alle Critical-, High- und Medium-Befunde behoben (Tabelle im Erledigt-Block); Low-Befunde behoben oder → S14e2/Backlog.
- [x] Layout-Fixes strukturell (Umbruch, `min-width: 0`, Fenster-Begrenzung + Scrollen, Höhenobergrenzen, kürzere Formulierungen in **beiden** Sprachen) statt Schriftverkleinerung.
- [x] Regressionstests für jeden Fix (Unit: Select, Reim-Filter, KI-Deaktiviert-Grund, Timeline-Kappe, Token-Nutzung, Fenstergröße, Keyring-Persistenz; E2E: `text-fit.spec.ts`); Token-Kontrast-Test grün; keine neuen Tokens nötig.

**Akzeptanzkriterien**
- [x] Overflow-Detektor meldet auf der gesamten Review-Matrix keine Befunde außerhalb der begründeten Allowlist (988/988).
- [x] Keine offenen Critical-/High-/Medium-Befunde aus `/apple-design`, `/emil-design-eng` und `/break-ui`; Befundliste mit Before/After im Erledigt-Block.
- [x] Screenshots hell/dunkel × DE/EN × Breiten × Oberflächengrößen angesehen; nativer Check in `pnpm tauri dev` (Windows, `uiScale` 100/150/200, kompaktes Fenster, Systemwechsel hell/dunkel zur Laufzeit) ohne Konsolenfehler.
- [x] `pnpm check` und `pnpm test:ui` grün; Design-Checkliste §3.11 vollständig bestätigt.

**Commit:** `feat(S14e1): ui review tooling and text-fit fixes`

> **Status:** ✅ erledigt (Teil 1 von 2 – S14e2 offen) · **Datum:** 2026-12-10 · **Ausgeführt von:** Muse Ember 1.1 (Muse Code) · **Commit:** `feat(S14e1): ui review tooling and text-fit fixes`
>
> **Zusammenfassung:** Vollständiges UI-Review aller Oberflächen (DE/EN, 1280/~1000/960×640, Oberflächengrößen 100–200 %, hell/dunkel) mit eigenem Overflow-Detektor und Worst-Case-Daten (`?demo=worst`); alle Critical-/High-/Medium-Befunde behoben und per Regressionstest abgesichert – die Review-Matrix läuft mit 988/988 Tests ohne Befunde außerhalb der begründeten Allowlist. Dialoge/Popover/Menüs bleiben im Fenster und scrollen, Selects sind einzeilig mit erreichbarem Volltext, Transport/Timeline/Editor bleiben bei 200 % bedienbar, das Einstellungsfenster wächst mit der Oberflächengröße. Schwerster Fund (nativ): `keyring` ohne Plattform-Features speicherte KI-Schlüssel nur flüchtig – jetzt OS-Schlüsselbund mit Windows-Regressionstest.
>
> **Befunde & Fixes (Before → After):**
>
> | Schwere | Befund (Before) | Fix (After) | Regressionstest |
> |---|---|---|---|
> | Critical | Dialoge höher als das Fenster; Buttons bei 200 % unerreichbar (Export) | Dialog auf Fensterhöhe begrenzt + Scrollen (`Dialog.tsx`) | `text-fit.spec.ts` (Export bei 200 %) + Review-Matrix |
> | Critical | Willkommen mit „Zuletzt geöffnet“ bei 200 % oben abgeschnitten (`justify-center`) | Zentrierung über `m-auto`, Scrollen von oben (`welcome-scroll`) | `text-fit.spec.ts` |
> | Critical | Popover/Menüs/Selects liefen aus dem Fenster (Raster-Popover, Kontextmenü) | `--radix-*-available-height` + Scrollen, Breitenkappung | `text-fit.spec.ts` |
> | Critical | Einstellungsfenster fest 640×480 → bei 200 % nur 320×240 CSS-px | Fenster wächst mit `uiScale` (≤ 92 % Arbeitsbereich, `windows.rs::settings_window_size`) | Rust (2 Fenster-Tests) |
> | Critical | **Nativ:** `keyring` ohne Plattform-Features = In-Memory-Mock; KI-Schlüssel nach Neustart weg, nie im OS-Schlüsselbund | Features `windows-native`/`apple-native`/`linux-native` (D59) | Rust `system_store_persists_across_entries` (Windows; ohne Features rot) |
> | High | Select-Auslöser mehrzeilig überlappend (Geräte, KI-Anbieter) | Einzeilig `truncate` + `title` = Volltext (`Select.tsx`) | Vitest (Select) + `text-fit.spec.ts` (Audio-Geräte) |
> | High | Reim-Filter „Silbenzahl“ leer (Radix-`''`-Wert = leere Auswahl) | Sentinel `'any'` = „Beliebig“ als Standard | Vitest `RhymesTab.test` (ohne Fix rot) |
> | High | Toolbar: langer Projekttitel drückte Raster-/Tonart-Chips aus dem Fenster | Mitte `min-w-fit` – nie schmaler als der Chip | Review-Matrix + `text-fit.spec.ts` (kompakt) |
> | High | Transport: Zeit überlappte Loop/Metronom bei ≤ 640 CSS-px (nativ: 200 % im Standardfenster) | Positions-/Daueranzeige blendet schmal aus | `text-fit.spec.ts` (640×390) + nativer Check |
> | High | 200 % + Mindestfenster: Timeline ließ keinen Raum für den Editor | `timelineHeightCap` (≤ 45 % über Chrome, Boden 72 px) | Vitest `layout.test` + `text-fit.spec.ts` |
> | High | Karaoke/Bühne: 60-Zeichen-Wort lief über | `overflow-wrap: anywhere`, einspaltiges Grid; Sektionsname mit `title` | `text-fit.spec.ts` (Karaoke) |
> | High | KI-/Reime-Tab in kurzen Fenstern unerreichbar; Editorleiste zweizeilig gequetscht | Tab-Inhalte `min-h-0` + Scrollen mit Mindesthöhen; Editor-Captions schmal ausgeblendet (Container Queries) | Review-Matrix (s200/min) |
> | Medium | Namen hart abgeschnitten (Sidebar, Takes, verwaiste Texte, Import, Bühne) ohne Volltext | `title` mit Volltext; ScrollArea-`display:table`-Fix (`*:block!`) verhindert `truncate`-Bruch | Review-Matrix (Ellipsis-Regel) |
> | Medium | KI-Platzhalter abgeschnitten; Wort-Popover hing hinter Aussprache-Dialog; mehrdeutiges „Anbieter“-Label; deaktivierte KI-Aktionen ohne Grund | Kürzerer Platzhalter + Beispiel-`title`; Popover bei offenem Dialog geschlossen; „Neu aus Vorlage“ mit eigenem Label; `title` nennt die fehlende Voraussetzung | Vitest `AiTab.test` + `text-fit.spec.ts` (Aussprache) |
> | Medium | Undefinierte Theme-Klassen wirkungslos (`text-headline`, `animate-spin` ohne Drehung, `rounded`, `shadow-sm`); klassische native Scrollbalken | Theme-Einträge ergänzt (`--text-headline`, `--animate-spin` + Keyframes); Klassen ersetzt; dünne Theme-Scrollbalken | `token-usage.test.ts` |
> | Low | Überschrift „Präzise Analyse (ML)“ (Jargon); Editor-Platzhalter „Weitere Editor-Einstellungen folgen.“ ohne Funktion | „(ML)“ entfernt; Platzhalter entfernt | Review-Matrix |
>
> **Abweichungen vom Plan:**
> - 🔧 Korrektur (Critical, nativ gefunden): `keyring` 3 hat keinen Default-Store; ohne Plattform-Features fiel der System-Speicher still auf einen In-Memory-Mock zurück – alle im bisherigen Produktiv-Build gespeicherten KI-Schlüssel waren nach Neustart weg und standen nie im OS-Schlüsselbund. — Grund: Crate-Design (Plattform-Features sind opt-in); erst der native Neustart-Check machte es sichtbar. — Auswirkung: Features aktiviert (D59) + Windows-Regressionstest, der ohne Features rot ist. **Nutzer-Aktion:** bisher gespeicherte Schlüssel ggf. erneut hinterlegen (sie wurden nie persistiert). Persistenter Linux-Store (libdbus) → 🔧 S15 (B34).
> - 🔧 Korrektur: B13 teilweise erledigt – das Einstellungsfenster wächst jetzt mit `uiScale` statt fest 640×480; die Höhenanpassung je Tab bleibt offen (B13).
> - ✨ Verbesserung: Die Review-Matrix läuft gegen einen statischen Build (Port 1421) statt des Dev-Servers – Live-Edits können sie nicht mehr mit kaputtem Zwischenstand füllen (im Review-Lauf passiert). `pnpm test:ui:review` ist eigener Lauf (~2 min), nicht Teil von `pnpm check`.
> - ✨ Verbesserung: Token-Nutzungstest (`token-usage.test.ts`) macht die Tailwind-Reset-Falle dauerhaft sichtbar (verbotene Default-Klassen + Existenzprüfung für `animate-*`/`text-*`).
> - ⏩ Verschoben (Aufteilung §0.8): Onboarding-Hinweise, Microcopy-/Terminologie-Liste, Zustandsinventar und übrige Low-/Motion-Punkte → S14e2 (s. u.). — Grund: S14e1-Scope (Werkzeuge + Critical/High/Medium) füllte die Sitzung; Onboarding braucht eigene Settings-/Store-Änderungen.
>
> **Angepasste spätere Schritte:** S15 (🔧 persistenter Linux-Keyring-Store mit den Linux-Builds nachziehen – B34; `THIRD_PARTY_NOTICES` um keyring-Plattform-Abhängigkeiten ergänzen – B35; Fensterhöhe je Tab offen – B13); S16 nutzt `?demo=worst` + Review-Matrix fürs Delta (bereits geplant).
> **Verifikation:** `pnpm check` ✅ (Vitest 62 Dateien / 518 Tests · Rust 267 bestanden + 2 ignorierte: Benchmark + `ai_live`-Harness) · `pnpm check:rust:no-ml` ✅ · `pnpm test:ui` ✅ (116 Tests inkl. `text-fit.spec.ts`) · `pnpm test:ui:review` ✅ (988/988, 0 Befunde außerhalb der Allowlist; Screenshots hell/dunkel × DE/EN × Größen selbst angesehen) · `pnpm i18n:lengths` ✅ (Report; 2 Budget-Überschreitungen → S14e2) · nativ in `pnpm tauri dev` ✅ (Windows/WebView2: `uiScale` 100/150/200, Systemwechsel hell/dunkel zur Laufzeit geprüft, keine Konsolenfehler) · Geheimnis-Scan über den Diff: nur synthetische Test-Schlüssel; `env/api-keys.env` nie geöffnet/gelesen.
> **Design-Checkliste §3.11:** ✅ bestätigt (hell/dunkel inkl. Laufzeitwechsel; Kontrast-Test grün; keine Farbwerte außerhalb der Tokens; alles per Tastatur erreichbar; DE+EN; kompakt + 200 % geprüft; Overflow-Prüfung grün; Motion nach §3.7 auditiert).
> **Bekannte Probleme / offene Punkte:** Linux-Speicher ist `linux-native` (kernel-keyutils, nicht persistent über Sitzungen hinweg) → B34/🔧 S15; der Keyring-Persistenz-Test ist `cfg(windows)` (macOS würde einen Keychain-Prompt zeigen); Worst-Case-Mock zeigt für den Demo-Take „Datei fehlt“ + `console.warn` (keine Take-Datei zur synthetischen Projekt-ID) → B37; Updates-Tab zeigt bis S15 weiterhin `comingSoon`.
> **Hinweise für den nächsten Schritt:** S14e2 direkt im Anschluss (Onboarding, Microcopy-Liste, Zustandsinventar); danach ist die S15-Voraussetzung „UI-Stand poliert“ erfüllt. Nach jeder UI-Änderung `pnpm test:ui:review` laufen lassen und Screenshots ansehen; neue Kürzungen nur mit Ellipse + `title`.

---

#### S14e2 – Onboarding-Hinweise, Microcopy, Zustandsinventar & Polish-Reste

**Ziel:** Verständlichkeit vervollständigen: Onboarding ohne modale Tour, einheitliche Microcopy, lückenlose Zustände je Oberfläche, verbleibende Low-/Motion-Punkte (Rest aus S14e).

**Aufgaben**
- [x] ✎ Plan v2 (aus S16 vorgezogen): Onboarding ohne modale Tour – drei kurze Hinweise auf dem Willkommensbildschirm, kontextuelle Tipps beim ersten Auftreten (z. B. „BPM falsch? × 2 / ÷ 2 oder Tap-Tempo“), abschaltbar (Einstellung + „Tipps zurücksetzen“).
- [x] Microcopy-Überarbeitung in `de.json`/`en.json` nach §3.10 (Schlüsselparität bleibt), Terminologie-Liste „gleiche Aktion = gleiches Wort“ im Erledigt-Block. Bekannte Punkte aus S14e1: Jargon „Schlüssel in der Portable-Datei speichern“ (B36); i18n-Längenreport-Überschreitungen (`rhymeKind.identical` 13/12, `settings.ai.modelPlaceholder` 29 bzw. 33/28) und DE-≥1,4×-EN-Kandidaten (`grid.analyzing`, `import.stages.decoding`, `errors.aiNoKey`) in engen Controls gegenprüfen.
- [x] Zustandsinventar je Oberfläche (Empty/Loading/Error/Disabled) als Tabelle im Erledigt-Block; Lücken schließen (Empty-States mit nächster Aktion, Fehler mit Lösung, Ladezustände ohne Layoutsprung).
- [x] Verbleibende Low-Befunde aus S14e1 beheben oder begründet nach §6 verschieben; Motion: §3.7-Audit bei neuen Elementen wiederholen (keine neuen Animationen ohne Zweck).

**Akzeptanzkriterien**
- [x] Onboarding + „Tipps zurücksetzen“ funktionieren und sind abschaltbar; keine modalen Touren.
- [x] Terminologie-Liste + Zustandsinventar im Erledigt-Block; keine offenen Microcopy-Lücken aus S14e1.
- [x] `pnpm check`, `pnpm test:ui` und `pnpm test:ui:review` grün; Design-Checkliste §3.11 bestätigt.

**Commit:** `feat(S14e2): onboarding hints, microcopy and state polish`

> **Status:** ✅ erledigt · **Datum:** 2026-12-10 · **Ausgeführt von:** Muse Ember 1.1 (Muse Code) · **Commit:** `feat(S14e2): onboarding hints, microcopy and state polish`
>
> **Zusammenfassung:** Onboarding ohne modale Tour: drei schließbare Hinweise auf dem Willkommensbildschirm plus drei kontextuelle Einmal-Tipps (Raster ×2/÷2/Tap-Tempo, Editor-Zeilen und -Takte, Sektionen umbenennen) – abschaltbar über die neue Einstellung `tipsEnabled` und zurücksetzbar („Tipps zurücksetzen“ löscht `dismissedTips` und schaltet wieder an, D60). Microcopy nach §3.10 überarbeitet (Portable-Jargon B36 ersetzt, beide Längenbudget-Überschreitungen behoben, Ungesichert-Dialog mit Plattform-Wortlaut „Speichern/Sichern“); Terminologie-Liste und Zustandsinventar stehen vollständig unten, die gefundenen Zustandslücken (Geräte-Ladezustand, Sidebar-Leertext, Wort-Popover-Höhe) sind geschlossen. Die Review-Matrix ist mit 988/988 grün; ein Zwischenbefund am Editor-Tipp bei 200 % wurde strukturell behoben (Tipp im Scrollbereich statt fester Leiste).
>
> **Terminologie-Liste (§3.10, gleiche Aktion = gleiches Wort):**
>
> | Aktion/Begriff | DE | EN | Regel |
> |---|---|---|---|
> | Datei speichern | Speichern (macOS: Sichern) | Save | nur Datei-Aktionen; Menü + Ungesichert-Dialog, je `_mac`-Variante (Titel, Text, Buttons) |
> | Beat importieren / öffnen / exportieren | Beat importieren… / Projekt öffnen… / Exportieren… | Import Beat… / Open Project… / Export… | „…“ nur mit folgendem Dialog; Toolbar „Exportieren“ ohne „…“ (Platz, gleicher Dialog) |
> | Wiederholen | Erneut versuchen / Neu generieren / Erneut analysieren | Try Again / Regenerate / Analyze Again | gleiche Anfrage wiederholen / neue KI-Vorschläge / Raster oder Struktur neu erkennen |
> | Abbrechen | Abbrechen | Cancel | laufende Aktion oder Dialog ohne Entscheidung beenden |
> | Verwerfen | verwerfen (Wiederherstellung, Aufnahme, Text) | Discard | Inhalt endgültig weg – nicht für Dialoge |
> | Entfernen vs. Löschen | entfernen (Anbieter, Schlüssel, Modell) / löschen (Sektion, Take) | Remove / Delete | Konfiguration lösen vs. Inhalt zerstören |
> | API-Schlüssel | Schlüssel (API-Schlüssel nur als Feldlabel) | Key (API Key nur als Feldlabel) | Kurzform im Fließtext; „neben LWH speichern“ statt „Portable-Datei“ (B36 erledigt) |
> | Laden vs. Importieren | Laden (Modell, Modellliste) / importieren (Audiodatei) | Download/Load / Import | in die App holen vs. Datei einlesen |
> | Schließen vs. Beenden | Schließen (Dialog/Fenster) / Beenden (App) | Close / Quit | |
> | Anrede und Form | duzen, Verben auf Buttons | Title Case (Buttons, Menüs, Titel) | keine Sie-Formen gefunden; EN-Fixes: From Playhead, Loop (Punch), Reset Line Starts |
>
> **Zustandsinventar je Oberfläche (Empty/Loading/Error/Disabled):**
>
> | Oberfläche | Empty | Loading | Error | Disabled |
> |---|---|---|---|---|
> | Willkommen | Zuletzt-geöffnet leer mit Satz unter den Primäraktionen | Import-Fortschritt (Skeleton, Fortschritt, Abbrechen) | Import-Fehler mit „Andere Datei wählen…/Zurück“ | Importieren/Öffnen nur ohne Handler deaktiviert |
> | Raster-Popover | „Noch kein Raster“ mit Button „Tempo erkennen“ | Stufe + Fortschritt + Abbrechen | Analyse-Abbruch als Live-Region | bei gesperrtem Raster alles außer Sperr-Schalter aus |
> | Timeline/Transport | kein Projekt → Willkommen | Spitzen/Analyse mit Fortschritt | Geräteverlust pausiert + Toast mit Gerät | Play ohne geladenes Audio aus |
> | Sidebar/Editor | S14e2: Sidebar-Leertext mit nächster Aktion; Editor ohne Sektionen mit Erklärung | Struktur-Fortschritt in der Sidebar | Toasts; verwaiste Texte mit Verschieben/Verwerfen | Neu-Erkennung ohne Raster aus |
> | Karaoke-Vorschau | ohne Raster bzw. ohne Text, je mit nächster Aktion | – (Wiedergabe über rAF) | – | – |
> | Reime | Cursor-Hinweis, sonst „Keine Reime für …“ | S14e2: Ladezeile mit `role=status` | S14e2: Fehlerzeile mit `role=alert` und Lösungssatz | – |
> | KI-Tab | Setup-/Aus-Hinweis mit Button; leerer Bereich mit Aktionserklärung | Skeletons + Fortschrittstext + Abbrechen (Esc) | Fehler mit übersetztem Grund + „Erneut versuchen“ | Aktionen mit `title`-Grund (S14e1) |
> | Aufnahmen | „Noch keine Takes“ mit Aufnahme-Anleitung | Pegel vor der Aufnahme | Mikrofon-Fehler als Alert mit Lösung | Moduswahl während der Aufnahme aus |
> | Einstellungen | Anbieter leer mit Hinzufügen-Aktion; Updates `comingSoon` bis S15 | S14e2: Geräte-Listen ohne Fehltext bis zum ersten Laden | Speicherfehler mit Lösungssatz unter dem Bereich | fehlende Geräte als „Nicht verfügbar“ in der Auswahl |
> | Bühne | „Öffne einen Beat im Hauptfenster …“ | – | Snapshot-Fehler nur im Log | Play nur mit geladenem Audio aktiv |
> | Dialoge (Export, Song-Info, Aussprache, Kürzel) | LRC ohne Raster mit Hinweis und deaktivierten Optionen; Kürzel-Suche „Kein Befehl gefunden“ | Export-Vorschau mit reservierter Höhe | Export-/Kopierfehler als Toast mit Grund | Kopieren ohne Vorschau aus |
> | Wort-Popover | „Keine Aussprache gefunden“ | „Suche Aussprache…“ mit reservierter Höhe (S14e2) | Ladefehler als Warnzeile | – |
>
> **Abweichungen vom Plan:**
> - ✨ Verbesserung: Der Editor-Tipp liegt im Scrollbereich des Blatts statt als feste Leiste — Grund: Die Review-Matrix meldete bei 200 % mit offener Suchleiste `clipped` (oben war keine Chrome-Höhe mehr frei). — Auswirkung: Der Tipp scrollt mit dem Inhalt mit; alle übrigen Größen unverändert (988/988).
> - 🔧 Korrektur: Audio-Gerätelisten zeigten vor dem ersten Laden „Kein Gerät gefunden“ bzw. „Nicht verfügbar“ — Grund: Die leere Anfangsliste wurde wie ein echtes Ergebnis behandelt. — Auswirkung: Loaded-Flags (`outputLoaded`/`inputLoaded` in den Audio-Einstellungen, `devicesLoaded` im Aufnahmen-Tab); Regressionstest in `SettingsApp.test.tsx` ohne Fix rot beobachtet.
> - ✨ Verbesserung: Ungesichert-Dialog mit Plattform-Wortlaut (`title`/`description`/`save`/`dontSave` je `_mac`) — vorher „sichern“ auch unter Windows. — Grund: §3.10. — Auswirkung: Windows/Linux „Speichern/Nicht speichern“, macOS „Sichern/Nicht sichern“, EN unverändert.
> - ✨ Verbesserung: Wort-Popover mit reservierter Höhe (`min-h-40`), Reime-Lade-/Fehlerzeile mit Live-Rollen — die Buttons springen beim Nachladen nicht mehr, und Screenreader melden Ladezustand und Fehler. — Grund: §3.2/§3.9. — Auswirkung: Keine Layoutänderung nach dem Laden.
> - ⏩ Verschoben: Weitere kontextuelle Tipps (Timing aufnehmen, Takes-Loop, KI) → B38 — Grund: bewusste Zurückhaltung; Willkommens-Hinweise plus drei Tipps decken die häufigsten Einstiegshürden ab, weitere erst nach Beobachtung. — Auswirkung: keine.
> - ⏩ Verschoben: B37 (Worst-Case-Mock-Take ohne Datei) bleibt für S16, Updates-Tab bleibt `comingSoon` bis S15, Linux-Keyring (B34) bleibt S15 — Grund: bereits so geplant (Demo- bzw. Vertriebsstand). — Auswirkung: keine.
>
> **Angepasste spätere Schritte:** S15 (✎ S14e2: Updates-Tab ersetzt `comingSoon`; Update-Banner nicht-modal und schließbar nach dem D60-Muster); S16 (✎ S14e2: Inventar-Tabelle als Baseline, B37 schließen).
> **Verifikation:** `pnpm check` ✅ (Vitest 64 Dateien / 527 Tests · Rust 270 bestanden + 2 ignoriert) · `pnpm check:rust:no-ml` ✅ · `pnpm test:ui` ✅ (116 Tests) · `pnpm test:ui:review` ✅ (988/988 nach dem Fix am Editor-Tipp; Screenshots Willkommen 100 % und 200 %, Einstellungen Allgemein, Raster-Popover, Workspace und Suchleiste bei 200 % selbst angesehen) · `pnpm i18n:lengths` ✅ (beide Budget-Überschreitungen behoben; `grid.analyzing` und `errors.aiNoKey` in ihren Controls gegengeprüft – sie brechen um statt zu kürzen) · `pnpm bindings` gelaufen (Bindings-Test grün) · Geräte-Lade-Regressions-Test ohne Fix rot beobachtet.
> **Design-Checkliste §3.11:** ✅ bestätigt (hell/dunkel inkl. Screenshots bei 100–200 % und 960×640; Kontrast- und Token-Tests grün; keine Farbwerte außerhalb der Tokens; Tipps per Tastatur schließbar, Fokus wird nie ungefragt verschoben; Texte DE+EN; Motion-Audit §3.7: keine neue Animation – Tipps erscheinen sofort, `motion.css` unverändert ohne `transition: all`/`ease-in`, Reduced-Motion-Pfade unberührt).
> **Bekannte Probleme / offene Punkte:** Der Worst-Case-Mock zeigt im Demo-Take weiter „Datei fehlt“ plus `console.warn` (B37 → S16); der Updates-Tab zeigt bis S15 `comingSoon`; der Linux-`keyring` bleibt nicht persistent (B34 → S15); der Struktur-Tipp ist in der schmalen Seitenleiste mehrzeilig – einmalig und schließbar, bewusst in Kauf genommen.
> **Hinweise für den nächsten Schritt:** Die S15-Voraussetzung „UI-Stand poliert“ ist erfüllt. Neue S15-UI (Update-Banner, Changelog, „Über LWH“) nach D59/D60 bauen: Banner nicht-modal und schließbar, Overflow-Detektor und Review-Matrix darauf anwenden und `pnpm test:ui:review` danach laufen lassen. Weitere Tipps nur als B38 bei konkretem Bedarf.

---

### S15 – Distribution: Icons, Portable, Updater, Release-Pipeline

**Ziel:** Installierbare und portable Pakete für Windows, macOS und Linux, signierte Auto-Updates mit Changelog, automatisierte GitHub-Releases (Konzept 4).
**Voraussetzungen:** S14e (UI-Stand poliert; neue S15-UI folgt denselben Regeln). ✎ Plan v2: Der bisher hier geführte manuelle Echt-Anbieter-Test der KI (✎ S12) ist in **S14d** erledigt; vor dem Release nur `pnpm test:ai:live` erneut laufen lassen (S16).

**Aufgaben**
- [x] App-Icon mit produktbezogenem Motiv (z. B. ein Textmarker-Strich über Taktlinien) als SVG/1024-px-Master unter `design/icon/`; macOS-Form und Rand nach Apple-Vorlage, Varianten für Windows/Linux; `pnpm tauri icon` (`app-icons.md`: klare Kanten, zentriert, kein Text, keine UI-Kopie).
- [x] Bundle-Metadaten (Beschreibung, Copyright, Kategorie Musik); Installer: Windows NSIS (+ MSI), macOS DMG, Linux AppImage + deb.
  ✎ S13: `src-tauri/Info.plist` (`NSMicrophoneUsageDescription`) beim macOS-Bundle verifizieren/übernehmen und lokalisierte Prompt-Strings (DE/EN) ergänzen; prüfen, ob der Mac-Build eine Entitlement für Audio-Input verlangt (dann in `docs/RELEASING.md` unter „Mikrofon-Sandboxing“ dokumentieren).
- [x] Portable: Windows-ZIP (Exe + Ressourcen + `portable.flag` + `LIESMICH-portable.txt`), getestet aus einem beliebigen Ordner; Linux-AppImage dokumentiert; optional macOS-ZIP des `.app` (Marker neben dem Bundle).
  ✎ S13b: `settings.json` enthält neben `windowState` jetzt `stageWindowState` (Bühnenfenster, nur Rust); beide gehören beim Portable-Modus in `data/config/`.
  ✎ S12: Das Release-ZIP enthält nie einen `data/`-Ordner (also nie `data/ai-keys.json`); `LIESMICH-portable.txt` erklärt, dass bei aktivem Opt-in „Schlüssel im Portable-Ordner speichern“ die Datei `data/ai-keys.json` unverschlüsselt im Ordner liegt und beim Weitergeben/Kopieren des Ordners mitwandert.
  ✎ S14/S14c: ML-Modelle (`small0`/`final0`) bleiben On-Demand-Downloads unter `data/user/models/` und gehören nie ins Portable-ZIP.
- [x] Updater: `tauri-plugin-updater` + `tauri-plugin-process`; Signaturschlüssel lokal erzeugen (`pnpm tauri signer generate`), **privaten Schlüssel nie ins Repo** (Speicherort außerhalb, Nutzer informieren); Public Key in der Konfiguration; Endpoint `https://github.com/<OWNER>/LWH/releases/latest/download/latest.json`; `createUpdaterArtifacts` aktivieren.
- [x] Update-UX (✎ S02: Einstellung `checkUpdatesOnStart` und Befehle `help.checkForUpdates`/`app.about` existieren): Prüfung beim Start (Einstellung, Standard an, still bei Fehlern) und „Nach Updates suchen…“ (Hilfe-Menü, Einstellungen); nicht-modales Banner unter der Toolbar „LWH 0.x ist verfügbar“ [Änderungen ansehen] [Jetzt aktualisieren] [Später]; Changelog-Ansicht rendert die Release-Notes (Markdown ohne Roh-HTML), auf Wunsch aller Versionen seit der installierten (GitHub-Releases-API über Rust). Installiert: Download mit Fortschritt → vorher ungesicherte Änderungen sichern → installieren → Neustart. Portabel: Link zum neuen ZIP (Opener-Plugin) + Kurzanleitung. Neue UI nach §3 inkl. Text-Passform-Regeln aus S14e (Overflow-Detektor auf Banner, Changelog und „Über LWH“ anwenden). ✎ S14e2: Der Updates-Tab bekommt hier seinen Inhalt statt `comingSoon`; das Banner folgt dem Onboarding-Muster D60 (nicht-modal, schließbar, kein Auto-Fokus).
  ✎ S14: Release-Builds mit `ml` – Exe 27,3 → 50,2 MB, MSI 12,0 → 19,2 MiB, NSIS 8,5 → 13,4 MiB; Modelle bleiben Download. `ort` lädt ONNX Runtime beim Bauen von pyke herunter (CI braucht Netz; macOS-/Linux-Builds mit `ml` in der Matrix prüfen).
  ✎ S14c: Standard-Builds (`pnpm tauri build`) enthalten `ml` automatisch (`default = ["ml"]`; MSI 19,18 MiB, NSIS 13,42 MiB, Exe 50,2 MB) – kein gesondertes `--features ml` und kein `target/ml`-Sonderpfad mehr nötig. Entscheidung „mit `ml` ausliefern“ damit gefallen; nur noch die Plattform-Matrix verifizieren.
- [x] `.github/workflows/release.yml`: Auslöser Tag `v*`; Matrix windows-latest, macos-latest (aarch64 + x86_64 bzw. universal), ubuntu-22.04; Node + pnpm, Rust stable, Rust-Cache, Linux-Abhängigkeiten; `tauri-apps/tauri-action` (Entwurfs-Release, Release-Notes aus `CHANGELOG.md`, `latest.json`); Secrets `TAURI_SIGNING_PRIVATE_KEY` und `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, optional Apple-/Windows-Codesigning; Job „portable“ lädt die ZIPs ins Release.
  ✎ S14c: `.github/workflows/ci.yml` lief mangels Remote noch nie auf GitHub Actions – beim ersten Push (nur auf Anweisung des Nutzers) CI und Release-Workflow gemeinsam prüfen; `actionlint` lokal installieren oder per Container/Action nutzen.
  ✎ S14b: `pnpm check` läuft über `scripts/check.mjs`; die Chunk-Warngrenze 1150 kB ist durch den lazy `pdf-export`-Chunk bestimmt (App-Chunk 424 kB) – Release-Builds dürfen keine neuen Warnungen erzeugen.
- [x] Versionierung mit einer Quelle der Wahrheit (`package.json`; `tauri.conf.json` verweist darauf; Workspace-Version in Cargo synchron); Skript `pnpm release:version <x.y.z>` (aktualisiert Versionen + CHANGELOG, legt einen lokalen Tag an – Push nur auf Anweisung).
- [x] `CHANGELOG.md` (Keep a Changelog) aus den Erledigt-Blöcken nachtragen (S00–S14c aus dem Archiv, ab S14d aus diesem Plan).
- [x] `docs/RELEASING.md`: GitHub-Repo „LWH“ anlegen (`gh repo create LWH --private --source=. --remote=origin` – nur durch bzw. auf Wunsch des Nutzers), Secrets setzen, Tag pushen, Release veröffentlichen, Updater testen.
- [x] `docs/THIRD_PARTY_NOTICES.md` vervollständigen (Rust z. B. `cargo about`, JS `pnpm licenses list`, Daten, Fonts) + Fenster „Über LWH“ mit Version, Lizenzen und Portable-Hinweis.
  ✎ S12: Software-Abhängigkeiten um reqwest 0.12, keyring 3, futures-util, tokio ergänzt – Auswahlzeilen liegen vor, `cargo about` schließt ab.
  ✎ S14/S14c: Abschnitt „Präzise Analyse“ (ort, ONNX Runtime, *Beat This!*, Trainingsdaten-Hinweis) existiert; den Text „Nur in Builds mit dem Cargo-Feature `ml`“ an den Standard-Build-Umfang angleichen und die ML-Lizenzen regulär im „Über“-Fenster nennen.
  ✎ S14d: neue Abhängigkeiten aus S14d (falls hinzugekommen) aufnehmen.
  ✎ S14e1: `keyring`-Plattform-Features sind aktiv (D59) – persistenter Linux-Store (`linux-native-sync-persistent`, braucht libdbus zur Build-Zeit) mit den Linux-Release-Builds prüfen (B34) und die Plattform-Abhängigkeiten (windows-sys, security-framework, linux-keyutils) in `THIRD_PARTY_NOTICES` eintragen (B35); Einstellungsfenster wächst mit der Oberflächengröße (≤ 92 % Arbeitsbereich) – Höhenanpassung je Tab bleibt B13.

**Tests**
- [x] Updater-Ablauf lokal gegen ein selbst gehostetes `latest.json` (localhost) geprüft und dokumentiert; Workflow-Syntax mit `actionlint`.
- [x] Neue UI (Banner, Changelog, „Über LWH“): Komponenten-Tests, E2E-Szenario im Demo-Modus (Mock-Update verfügbar/kein Update/Fehler), Overflow-Assertions aus S14e.

**Akzeptanzkriterien**
- [x] `pnpm tauri build` erzeugt NSIS/MSI; das Portable-ZIP läuft aus einem fremden Ordner und schreibt nur nach `data/`.
- [x] Keine Secrets im Repo (mit `git grep` geprüft; `env/` enthält versioniert nur `*.example`).
- [x] `RELEASING.md` ermöglicht dem Nutzer den ersten Release ohne weitere Hilfe.
- [x] Design-Checkliste §3.11 für die neue UI bestätigt.

**Nutzerwünsche im selben Schritt (2026-12-10):**
- [x] Sektionstypen von Hand anpassen (Name, Farbe, Takte pro Zeile für Intro, Strophe, Pre-Chorus, Hook, Bridge, Drop, Outro), bestehende Projekte und Format kompatibel (D62).
- [x] Kontextbewusste KI: Takte, Silben, Betonung, Reimschema, Stilmittel und Bilder der Zeilen davor; flexibles Silbenziel statt starrer Zählung; Prompt-Regeln unverändert (D63).
- [x] Projektlizenz MIT, GitHub-Owner `zfzfg` (Nutzerangaben während der Sitzung).

**Commit:** `feat(S15): distribution, signed updates, section types and smarter ai`

> **Status:** ✅ erledigt · **Datum:** 2026-12-10 · **Ausgeführt von:** Claude Opus 5.5 (Claude Code) · **Commit:** `feat(S15): distribution, signed updates, section types and smarter ai`
>
> **Zusammenfassung:** LWH ist auslieferbar: neues App-Icon (Wellenform, die in einen Text-Cursor in Textmarker-Gelb übergeht; Master unter `design/icon/`), vollständige Bundle-Metadaten (MIT, Kategorie Musik, Dateizuordnungen, lokalisierte macOS-Mikrofon-Abfrage + Entitlement), Installer NSIS/MSI (Windows lokal gebaut), DMG/.app und AppImage/deb (CI), portable Windows-ZIP mit `portable.flag` und LIESMICH. Signierte Updates laufen komplett in Rust (D61): Start-Prüfung nach 4 s (abschaltbar), nicht-modales Banner unter der Werkzeugleiste, Changelog aller Versionen seit der installierten, Download mit Fortschritt nach vorherigem Speichern, Neustart; portabel stattdessen der Link zur neuen ZIP; dazu „Über LWH“ und ein echter Updates-Tab. Die Release-Pipeline (`release.yml`, Versionierung aus einer Quelle, CHANGELOG, RELEASING, vollständiges Drittanbieter-Inventar mit Lizenztexten) ist bereit – Repo anlegen, Push, Tag und Veröffentlichung bleiben Nutzerschritte. Auf Nutzerwunsch zusätzlich: Sektionstypen von Hand (Name, Farbe, Takte pro Zeile; D62) und eine kontextbewusste KI, die Takte, Silben, Betonung, Reimschema samt Reimpartner, Stilmittel und Bilder der Zeilen davor auswertet und ein Silbenziel mit Toleranz ableitet (D63).
>
> **Abweichungen vom Plan:**
> - ✨ Verbesserung: Zwei Nutzerwünsche im selben Schritt umgesetzt (Sektionstypen D62, kontextbewusste KI D63) — Grund: ausdrücklicher Auftrag „alles in einem Schritt S15“. — Auswirkung: Commit-Betreff an den Umfang angepasst (`feat(S15): distribution, signed updates, section types and smarter ai`); Settings-Feld `sectionTypes`, `AiRunRequest`/`AiSuggestion` um optionale Felder erweitert (Bindings regeneriert), `PROMPT_VERSION` 3.
> - ✨ Verbesserung: Updater ausschließlich über die Rust-API, **ohne** `tauri-plugin-process` und ohne JS-Plugin-Pakete/Capabilities — Grund: §2.6 (Netz nur in Rust), Neustart deckt `AppHandle::restart` ab. — Auswirkung: vier eigene Commands + Event (D61), keine neuen Webview-Rechte.
> - ✨ Verbesserung: Repository wird aus dem **einen** Updater-Endpunkt abgeleitet (Changelog-API, ZIP-Link); der Release-Workflow schreibt `GITHUB_REPOSITORY` hinein (`scripts/release-config.mjs`) — Grund: eine Quelle, Forks funktionieren. — Auswirkung: Platzhalter-/fremde Endpunkte melden „nicht eingerichtet“ statt Fehler (Rust-Tests).
> - 🔧 Korrektur: Der Plan nahm `<OWNER>` als offen an und „Projektlizenz legt der Nutzer fest“ — der Nutzer hat während der Sitzung MIT und den GitHub-Namen `zfzfg` festgelegt. — Auswirkung: `LICENSE` (Wortlaut aus der Vorlage des Nutzers), Lizenzfelder in package.json/Cargo/Bundle, Endpunkt `zfzfg/LWH`, §4.5 angepasst.
> - ✨ Verbesserung: Icon-Motiv nach Nutzerhinweis neu entworfen (Wellenform → Text-Cursor statt „Textmarker über Taktlinien“; erster Entwurf wirkte wie ein „#“). Zwei Master: `icon.svg` (Windows/Linux, fast randlos) und `icon-macos.svg` (824-px-Kachel mit Apple-Rand) → `icon.icns` aus dem macOS-Master, alle PNG/ICO aus dem anderen.
> - ✨ Verbesserung: Drittanbieter-Inventar ohne `cargo about` über ein eigenes, dependency-freies Skript (`pnpm notices`: `cargo metadata --filter-platform` für alle vier Release-Targets, nur normale Abhängigkeiten; JS über die Laufzeit-`dependencies`), mit `--check` in CI und Release, plus gesammelten Lizenztexten `THIRD_PARTY_LICENSES.txt` (Bundle-Ressource + Portable-ZIP, beim Build erzeugt, nicht eingecheckt) — Grund: kein zusätzliches Werkzeug, reproduzierbar, deckt Plattform-Crates (B35) automatisch ab. — Auswirkung: 495 Crates + 105 npm-Pakete gelistet; keine GPL; `docs/THIRD_PARTY_NOTICES.md` ist von Prettier ausgenommen.
> - ✨ Verbesserung: Portable-Job im Release-Workflow baut nicht neu, sondern nimmt `lwh.exe` + Lizenztexte als Artefakt aus dem Windows-Build und lädt die ZIP in denselben Entwurf.
> - 🔧 Korrektur (B34): Linux-Keyring `linux-native-sync-persistent` aktiviert — `dbus`/`libdbus-sys` sind über `tao` ohnehin Build-Abhängigkeit, das Feature fügt nur `dbus-secret-service` hinzu; `libdbus-1-dev` explizit in CI/Release. **Nur CI-verifiziert** (lokal kein Linux).
> - 🔧 Korrektur: Die deutsche Synonym-Ressource wurde unter macOS/Linux im Bundle nicht gefunden (`resources/de_synonyms.tsv` liegt in `<resource_dir>/resources/`) — zusätzlicher Suchpfad in `find_german_synonyms`. Ebenso korrigiert: der Hinweis zum Portable-Schlüssel nannte `data/ai-keys.json` statt `data/user/ai-keys.json`.
> - 🔧 Korrektur (vom lokalen Updater-Test gefunden): `update_check` meldete jeden Nicht-GitHub-Endpunkt als „nicht eingerichtet“ – damit hätte auch ein eigener Update-Server nie funktioniert. — Fix: `endpoint_is_configured` (nur der `OWNER`-Platzhalter ist „nicht eingerichtet“), Changelog/ZIP-Link brauchen weiterhin GitHub; Regressionstest. — Auswirkung: lokaler End-to-End-Test erst danach grün.
> - 🔧 Korrektur: Das Log der bisherigen Installation zeigte `plugin:window|start_dragging not allowed by ACL` (Ziehen an der Werkzeugleiste, `data-tauri-drag-region`) — Berechtigung `core:window:allow-start-dragging` in `capabilities/default.json` ergänzt.
> - ⏩ Verschoben: Windows-Codesignatur und aktive macOS-Signatur/Notarisierung → B39 (Secrets im Workflow vorbereitet, RELEASING erklärt SmartScreen/Gatekeeper); macOS-/Linux-Portable-Archive → B40; erweiterte Reimmuster/Bildsprache für die KI → B41.
>
> **Angepasste spätere Schritte:** S16 (✎ S15: Final-Design-Check umfasst Sektionstypen-Editor und Toleranz-Badge; `pnpm release:version 1.0.0` ggf. mit `--no-git`; erster GitHub-Lauf von CI/Release, B34 und Mac-Mikrofon nach dem Push des Nutzers nachtragen). §5.2 um „Distribution, Updates & Release“ ergänzt.
> **Verifikation:** `pnpm check` ✅ (Vitest 67 Dateien / 548 Tests · Rust 293 bestanden + 2 ignoriert: Benchmark + `ai_live`) · `pnpm check:rust:no-ml` ✅ · `pnpm bindings` gelaufen (Bindings-Test grün) · `pnpm test:ui` ✅ (136 Tests, neu: Update-Banner/Changelog/Installationsfortschritt/„Über LWH“, stille Start-Prüfung bei „kein Update“/Fehler, Sektionstypen Einstellungen → Seitenleiste; Text-Fit: Banner portabel bei 200 %, „Über LWH“ mit Lizenzen bei 200 %; Screenshots angesehen) · `pnpm test:ui:review` ✅ (1180/1180 inkl. 9 neuer Szenen: Banner normal/worst/portabel, Changelog, „Über LWH“ ± Lizenzen, Editor-Sektionstypen, Updates-Tab leer/mit Update; keine Befunde außerhalb der Allowlist; Screenshots 100–200 % hell/dunkel angesehen) · `pnpm tauri build` ✅ Windows (NSIS 13,85 MiB, MSI 19,96 MiB, Exe ≈ 50 MB, beide mit `.sig`; braucht den Signaturschlüssel per `TAURI_SIGNING_PRIVATE_KEY`) · **Portable-Smoke** ✅: ZIP (19,7 MiB, 9 Einträge, ohne `data/`/Modelle) in `…\scratchpad\Fremder Ordner ä\` entpackt und gestartet – portabler Modus laut Log, `data/{config,user,cache,logs,recovery,webview}` neben der Exe, `%APPDATA%`/`%LOCALAPPDATA%` unverändert (Zeitstempel vor/nach gleich), keine Konsolenfehler, Start-Prüfung scheitert ohne öffentliches Repo still (nur Log) · **Updater lokal** ✅ gegen `http://127.0.0.1:8765/latest.json` (Testkonfiguration mit `dangerousInsecureTransportProtocol`, nicht committet): installierte 0.1.0 (NSIS `/S`) → nach 4 s Banner „LWH 0.1.1 is available“ → „Update Now“ → Download, Signaturprüfung, passive Installation, Neustart als 0.1.1 (Registry + Exe-Version 0.1.1, Log `update available` → `installing` → `LWH 0.1.1 starting` in 3 s); Negativtest mit fremder Signatur → Banner „signature doesn’t match – it was not installed“, Version bleibt 0.1.1 · `actionlint` 1.7.12 ✅ (ci.yml, release.yml; ohne lokales shellcheck – der CI-Job hat es) · `pnpm notices --check` ✅ · Skripte: `release:version 0.2.0 --no-git` und `changelog-notes` in einer Kopie geprüft · **Nicht lokal ausführbar (CI-verifiziert erst nach Tag-Push):** macOS-/Linux-Builds, DMG/AppImage/deb, `latest.json`-Upload, Portable-Job, Linux-Secret-Service (B34), Mac-Mikrofon-Abfrage · Geheimnisse: `git status` + `git grep` auf Schlüsselpräfixe und den privaten Schlüssel ohne Treffer; `env/api-keys.env` nie geöffnet; privater Signaturschlüssel nur unter `%USERPROFILE%\.tauri\`.
> **Design-Checkliste §3.11:** ✅ für Banner, Changelog, „Über LWH“, Updates-Tab und Sektionstypen-Editor: hell/dunkel × DE/EN per Screenshots; Kontrast-Test inkl. der neuen Palettenfarben `violet`/`teal` (beide Themes) grün; nur Tokens (Token-Test grün); alles per Tastatur (Farbwahl als Radiogroup im Popover, Segmentsteuerung, Esc im Namensfeld setzt zurück statt das Fenster zu schließen); „Über LWH“ und „Nach Updates suchen…“ im nativen Menü (Befehle existierten seit S02, jetzt mit Handler); Banner ohne Animation und ohne Fokusverschiebung (`role=status`), Dialoge mit Standard-Bewegung §3.7; Loading (Skeleton), Empty („Keine veröffentlichten Änderungen“), Error (mit Lösungssatz, Fallback auf Manifest-Notes) vorhanden; 1000 px, 960 × 640 und 100–200 % in der Review-Matrix ohne Overflow-Befund; Review nach `/apple-design`-/`/emil-design-eng`-Regeln (§3) – kein Auto-Fokus im Banner, „Später“ statt Alert, keine Tour.
> **Bekannte Probleme / offene Punkte:** macOS-/Linux-Builds, `latest.json`-Upload und der Portable-Job sind nur per actionlint und Code geprüft (**CI-verifiziert erst nach dem ersten Tag-Push**); ohne öffentliches Repo meldet die Start-Prüfung still einen Fehler (nur im Log). Die Mac-Mikrofon-Abfrage lässt sich nur auf einem Mac prüfen. Ohne Codesignatur warnen SmartScreen/Gatekeeper beim ersten Start (B39). Die lokale Installation unter `%LOCALAPPDATA%\LWH` wurde beim Updater-Test durch den aktuellen S15-Build ersetzt.
> **Nachtrag 2026-12-10 (erster GitHub-Lauf, auf Nutzerwunsch gepusht, Repo `zfzfg/LWH` öffentlich):** CI scheiterte an zwei Dingen, die lokal nicht sichtbar waren – `tauri-build` prüft Bundle-Ressourcen schon bei `cargo test`, `target/licenses/THIRD_PARTY_LICENSES.txt` fehlt aber auf frischen Checkouts (Fix: `src-tauri/build.rs` legt einen Platzhalter an, `beforeBuildCommand` überschreibt ihn beim Release), und shellcheck (lokal nicht installiert) meldete das gewollt ungequotete `$LINUX_DEPS` (Fix: `# shellcheck disable=SC2086`). Als Folge-Commit `fix(S15): …`. Der erste Release-Lauf (`v0.1.0`) baute Windows, scheiterte aber dreimal an der ONNX Runtime (`ort`-Binärdateien): macOS arm64 fand `___isPlatformVersionAtLeast` nicht (rustc linkt Apple-Ziele mit `-nodefaultlibs` → `src-tauri/build.rs` linkt `libclang_rt.osx.a` bei Feature `ml`; Mindest-macOS 13.4 wie die ORT-Objekte), für macOS Intel gibt es keine ORT-Binärdateien (Intel-Build mit `--no-default-features`, also ohne präzise Analyse), Linux auf Ubuntu 22.04 fehlten glibc-2.38-/libstdc++-Symbole (Release-Linux jetzt `ubuntu-24.04`). Neuer Probelauf `workflow_dispatch` in `release.yml` (baut + signiert alle Plattformen ohne Release): alle vier Builds grün. Danach Entwurf + Tag `v0.1.0` (nie veröffentlicht) gelöscht und auf den korrigierten Stand neu gesetzt. Der zweite Lauf baute alles, lud aber nur die portable ZIP hoch: die Draft-ID aus der Release-Liste war leer (eventual consistency), `tauri-action` übersprang daraufhin still alle Uploads – jetzt `gh release view --json databaseId` mit Wiederholung und hartem Fehler bei leerer ID. Secret `TAURI_SIGNING_PRIVATE_KEY` ist gesetzt; ein leeres Passwort-Secret lässt GitHub nicht zu und ist unnötig (fehlendes Secret = leerer String) – RELEASING.md entsprechend korrigiert.
>
> **Hinweise für den nächsten Schritt:** **Nutzer-Aktionen:** privaten Schlüssel `%USERPROFILE%\.tauri\lwh-updater.key` sichern (Passwort-Manager/verschlüsselter Datenträger; ohne ihn keine Updates für installierte Versionen), dann nach `docs/RELEASING.md` Repo anlegen, Secrets setzen, pushen, Tag pushen, Entwurf veröffentlichen. Für Auto-Updates muss das Repo öffentlich sein. S16: Ergebnisse des ersten CI-/Release-Laufs hier bzw. im S16-Block nachtragen; Lokale `pnpm tauri build` brauchen `TAURI_SIGNING_PRIVATE_KEY` (s. §5.2).

---

### S16 – Abschluss: Final-Check, A11y-/Edge-Case-Audit, Performance, Doku, v1.0.0

**Ziel:** Release-Qualität – Abschlussprüfung des Gesamtstands nach S14e und S15: barrierefrei, robust bei Worst-Case-Daten, schnell, dokumentiert, Version 1.0.0.
**Voraussetzungen:** S15. ✎ Plan v2: Das vollständige UI-/Design-Review mit Umsetzung ist in **S14e** erfolgt; S16 prüft nur noch das Delta (neue S15-UI) und sichert den S14e-Stand gegen Regressionen ab. Das Onboarding ist nach S14e vorgezogen.

**Aufgaben**
- [x] **Final-Design-Check:** neue S15-UI (Update-Banner, Changelog-Ansicht, „Über LWH“, Update-Einstellungen, ✎ S15: Sektionstypen-Editor im Editor-Tab, Toleranz-Badge im KI-Tab) mit `/apple-design` und `/emil-design-eng`; Review-Matrix aus S14e (`pnpm test:ui:review` + Overflow-Detektor) erneut über die ganze App laufen lassen – keine neuen Befunde. ✎ S14e2: Terminologie-Liste und Zustandsinventar im S14e2-Erledigt-Block sind die Baseline; B37 (Mock-Take-Fixture für `?demo=worst`) hier schließen.
- [x] **Barrierefreiheits-Audit:** reine Tastaturbedienung aller Abläufe, **Screenreader NVDA** unter Windows (VoiceOver unter macOS, falls verfügbar), Fokusreihenfolge, Kontraste, Reduced Motion, erhöhter Kontrast, 200 % Oberflächengröße, Zielgrößen; Befunde mit Schweregrad.
  ✎ S13b: Die Cursorzeile des Editors wird über eine Live-Region je Sektion angesagt (B19, D54) – mit NVDA prüfen (Verzögerung 350 ms, keine Doppelansagen); ebenso Analyse-Fortschritt, KI-Status, ML-Download und Update-Banner.
- [x] **Edge-Cases mit Worst-Case-Daten** (Worst-Case-Demo aus S14e wiederverwenden, ergänzt um echte Dateien): sehr lange Sektionsnamen und Zeilen, 40+ Sektionen, 0 Sektionen, 1000 Zeilen, Unicode/Emoji/CJK in Titeln **und Pfaden**, eingefügter RTL-Text; **Audio:** 2-s- und 20-min-Audio, Stille, Mono/8 kHz/96 kHz/24-bit, defekte Datei; **Dateisystem:** Datei während der Nutzung gelöscht oder verschoben, schreibgeschützter Speicherort, voller Datenträger (simuliert), Netzlaufwerk/langer Pfad, Projekt auf USB-Stick (Portable); **KI:** offline, kaputte Antworten, Abbruch mitten im Stream, `pnpm test:ai:live` erneut (S14d) → keine Abstürze, klare Meldungen.
  ✎ S13b: Vor v1.0.0 eine echte Stimmaufnahme über einen Loop gegen den Beat abhören (±10 ms nach Kalibrierung, D53/B26).
  ✎ S09: Einen LRC-Export in einem externen Player prüfen.
- [x] **Performance-Messung gegen §2.5** (Release-Build: Kaltstart, Import, Raster-/Struktur-Analyse, Tastendruck→Paint, Phonetik, Speicher, CPU im Leerlauf und bei Wiedergabe, Installergröße) und gezielte Optimierung; Messwerte als Tabelle im Erledigt-Block.
  ✎ S14b: `editor-vendor` (≈ 276 kB) erst beim Öffnen eines Projekts lazy laden und Linker-Optionen (`rust-lld`) erneut prüfen.
- [x] **Hilfe:** Tastenkürzel-Übersicht vollständig; `docs/USER_GUIDE.de.md` / `docs/USER_GUIDE.en.md` (Einstieg, Raster korrigieren, Struktur, Schreiben mit Reimen/Flow, Karaoke/Bühne, Aufnahme, KI einrichten inkl. Datenschutz, Präzise Analyse, Export, Portable, Updates), im Hilfe-Menü verlinkt.
- [x] **Doku:** `README.md` final (Funktionen, Screenshots, Installation, Portable, aus dem Quellcode bauen, Stand-Zeile aktualisieren), `docs/ARCHITECTURE.md` (Ist-Stand aus §2 + Archiv §2 + Abweichungen/Entscheidungen).
- [x] **Release:** Version 1.0.0 (Skript aus S15), `CHANGELOG.md`, lokaler Tag `v1.0.0` (Push nur auf Anweisung).
  ✎ S15: `pnpm release:version 1.0.0` (setzt package.json, Cargo, `Cargo.lock`, `CHANGELOG.md`, committet `chore(release): v1.0.0` + Tag) – in S16 ggf. mit `--no-git`, damit Plan-Update und Version **ein** S16-Commit bleiben, und den Tag danach von Hand setzen. Vorher `pnpm notices` und `pnpm test:ai:live`. Der erste GitHub-Lauf von CI + Release (macOS/Linux-Builds, B34-Keyring, Mikrofon-Abfrage auf dem Mac) ist erst nach dem Push des Nutzers möglich – Ergebnisse dort nachtragen.

**Akzeptanzkriterien**
- [x] Keine offenen Critical- oder High-Befunde aus Final-Design-Check und A11y-Audit (NVDA). ✎ S16: NVDA ist auf der Dev-Maschine **nicht installiert** – Audit strukturell (Live-Regionen, Labels, Tastatur-Lauf in der Demo); Hörtest bleibt Nutzeraufgabe (B42).
- [x] Alle Edge-Cases ohne Absturz, mit verständlichen Meldungen; Befunde behoben oder begründet im Backlog.
- [x] Leistungsbudgets eingehalten oder Abweichungen begründet.
- [x] `pnpm check`, `pnpm test:ui` und `pnpm tauri build` grün; alle Konzept-Features laut §8 umgesetzt oder begründet verschoben.

**Commit:** `chore(S16): release polish, accessibility and docs for v1.0.0`

> **Erledigt (2026-12-10, Muse Ember 1.1):** Abschlussprüfung über S15-Stand 0.1.0, gebaut und im Release-Build (Windows) verifiziert; Version 1.0.0 gesetzt (`pnpm release:version 1.0.0 --no-git` + CHANGELOG), lokaler Tag `v1.0.0` (Push durch den Nutzer).
>
> **Final-Design-Check (S15-UI, `/apple-design` + `/emil-design-eng`):** Screenshots von Update-Banner, Änderungsdialog, „Über LWH“, Updates-Tab, Sektionstypen-Editor und KI-Toleranz-Badge über die volle Matrix angesehen (dunkel/hell × DE/EN × 100–200 % × min/1280/1000 px). Keine Critical-/High-Befunde offen. Behoben: toter Menüpunkt „LWH-Hilfe“ (`help.userGuide` hatte gar keinen Handler – jetzt Dialog, s. u.), Esc-Hinweis im Sektionstypen-Namenfeld als `title` ergänzt. Volle Review-Matrix **1208 passed** (inkl. neuer Szene `user-guide-dialog`), Overflow-Detektor ohne neue Befunde; schmale Settings (640 px) per Messung geprüft: Reset-Knöpfe enden bei 616/640 px, nichts abgeschnitten.
>
> **B37 geschlossen:** `MockBackend`-Option `takeFiles` + Verdrahtung für `?demo=worst` (`WORST_CASE_TAKE_FILES`), dazu RTL-Zeile in den Worst-Case-Daten; Regressionstest über `createBackend(?demo=worst)` (Take-Pfad existiert, `setTakesMix`/`getTakePeaks` ok) – ohne Fix rot.
>
> **Barrierefreiheit:** Tastatur-Lauf per Playwright-Probe (Timeline-Slider Pfeiltasten 1-s-Schritte, Strg+/ öffnet Kürzel-Dialog, Esc schließt, Hilfe-Dialog per Menü-Hook, Tippen→DOM 2,7–6,8 ms). Befunde (alle behoben): (1) Medium – Analyse-**Stufen** ohne Live-Region (nur Start/Ende global angesagt): `role=status` an Raster-/Struktur-/Import-Stufentexten. (2) Medium – Import-Overlay ohne Fokusfalle/-restore: Fokus beim Öffnen ins Overlay, Tab bleibt drin, vorheriger Fokus wird wiederhergestellt. (3) Medium – KI-Silbenurteil im Badge nur per `title`/Icon (Button-`aria-label` ersetzte den Inhalt): Urteil jetzt im Button-Label + Badge-`aria-label`. (4) Low – Spinner drehen trotz Reduced Motion: `animation: none` im Reduced-Motion-Block; Fortschrittsbalken `motion-reduce:transition-none`. (5) Low – Windows-Hochkontrast: Fokusrahmen folgt `Highlight` (`forced-colors`); Canvas bleibt gezeichnet (B43). **Ehrlich:** NVDA/VoiceOver nicht verfügbar (kein NVDA installiert) – Ansagen strukturell geprüft, Hörtest offen (B42); macOS/Linux nur CI.
>
> **Edge-Cases (echte Dateien via `analyze`-Beispiel/ffmpeg-Fixtures in `%TEMP%`):** 2-s-WAV ✓, Mono 8 kHz ✓, 96 kHz/24-bit ✓, 4-min-MP3 ✓, 20-min-MP3 ✓ (linear, s. Tabelle), Text-als-MP3 → sauberer `unsupportedFormat`-Fehler, Pfad mit CJK/Emoji/Arabisch ✓. **Zwei echte Befunde behoben:** (a) Stille wurde als „beschädigt“ gemeldet → neuer Fehlercode `silentAudio` mit eigenen DE/EN-Texten (D64; Test `silence_is_rejected` aktualisiert). (b) Header-/abgeschnittene WAV (401 B) wurde als ~0-s-Projekt importiert → Import-Guard im Core (`duration < 50 ms` → `corruptFile`, klare Meldung) + Regressionstest `import_rejects_truncated_wav_without_usable_samples`. Dateisystem-Pfade per Code geprüft (atomares Schreiben → `io`-Meldung mit Lösungsweg; fehlende Audiodatei → Suchdialog S10; Portable-`data/` daneben). **Nicht physisch reproduziert (Code-Pfad verifiziert):** voller Datenträger, schreibgeschützter Ordner, 40+ Sektionen/1000 Zeilen als UI-Stress (Worst-Case-Demo: 24 Sektionen, lange Zeilen/Emoji/CJK/RTL ✓ im Review-Screenshot). **Kein Hörtest möglich:** echte Stimmaufnahme über Loop (✎ S13b) und LRC in externem Player (✎ S09) in dieser Session nicht abhörbar – LRC-Logik unverändert, per Unit-Tests abgedeckt; Hörtest durch Nutzer offen.
>
> **Performance (§2.5, Release-Build; Speicher/CPU am 0.1.0-Baseline-Build vor den Fixes gemessen, Kaltstart an beiden bestätigt):**
>
> | Metrik | Budget §2.5 | Gemessen |
> |---|---|---|
> | Kaltstart → Fenster responsiv | < 1,5 s | **109–214 ms** (3 Läufe 0.1.0, 2 Läufe 1.0.0, Portable 214 ms) |
> | Import 4-min-MP3 (Decode; Peaks linear danach) | < 2 s | Decode **79 ms** |
> | Raster-Analyse 4 min | < 3 s | **1,12 s** |
> | Struktur-Analyse 4 min | < 5 s | **1,04 s** |
> | 20-min-Audio: Decode / Raster / Struktur | – | 177 ms / 5,7 s / 5,4 s (linear, kein Absturz) |
> | Phonetik warm, 100 Zeilen | < 20 ms | **0,14 ms** (Lexikonstart kalt 13,2 ms) |
> | Tastendruck → Paint (Browser-Demo) | < 16 ms | 2,7–6,8 ms (Mock-Phonetik; Rust-Pfad async-entkoppelt, D43) |
> | Speicher Leerlauf (Willkommen, kein Projekt) | – | Working Set ~98 MB (5-min-Track: nur gerechnet ~350 MB gesamt, nicht in der App gemessen) |
> | CPU Leerlauf 10 s | ~0 % | **0,00 s** |
> | Größen | – | Exe 49,8 MiB, NSIS **13,88 MiB**, MSI **19,98 MiB**, Portable-ZIP 19,7 MiB (11 Einträge) |
>
> **Editor lazy (✎ S14b, umgesetzt statt nur geprüft):** `LyricsEditor` per `React.lazy` im Workspace; dafür `editor-registry` ohne `@codemirror/state`-Wertimport (Selection als `{anchor}`-Spec) und Undo/Redo-Commands in `useAppCommands` per gecachtem Dynamic Import entkoppelt. Ergebnis: `dist/index.html` lädt `editor-vendor` (276 kB) **nicht** mehr vor (Start-JS −276 kB roh/−89 kB gzip), Chunk kommt erst mit offenem Projekt; `LyricsEditor`-Chunk 40 kB. Linker (`rust-lld`): geprüft – nicht konfiguriert, **kein Wechsel** (Builds/Kaltstart im Budget, MSVC-Link ausreichend; CI-Cache ohnehin wirksam).
>
> **Hilfe & Doku:** Tastenkürzel-Übersicht verifiziert vollständig (alle Registry-Befehle mit Kürzel erscheinen; Befehle ohne Kürzel sind reine Menü-/Umschalt-Befehle und haben nichts zu zeigen; Timeline-Sondertasten I/O/Pfeile stehen in der Anleitung). Neu: `docs/USER_GUIDE.de.md` + `.en.md` (Einstieg, Raster, Struktur, Schreiben/Reime/Flow, Karaoke/Bühne, Takes, KI inkl. Datenschutz, Präzise Analyse, Export, Projekte, Portable, Updates, Kürzel, A11y, Fehlersuche), **in der App** über Hilfe → „LWH-Hilfe“ (lazy geladener Dialog in der Oberflächensprache, Bundle-Ressourcen + in der Portable-ZIP), `README.md` final (Stand 1.0.0, Funktionen, `docs/screenshots/`), `docs/ARCHITECTURE.md` (Ist-Stand inkl. bekannter Grenzen). `pnpm notices` neu erzeugt (495/105, unverändert – keine neuen Abhängigkeiten).
>
> **Live-KI (`pnpm test:ai:live`, nur in-memory, Bericht redigiert):** Erster Voll-Lauf **49 ok / 3 FAIL** (alle Muse: Reasoning frisst das Ausgabebudget, `finish: length` ohne Text). Behoben: Budget-Basis 1024 → 2048 (Cap 8192) + einmaliger Retry mit doppeltem Budget nach leerer Antwort (D64) + Harness-Abbruchtest auch per Timeout (Muse sendet lange nur Reasoning-Deltas, Delta-getriggerter Abbruch feuerte nie; App-Abbruch per Token ist davon unberührt und wurde per Code verifiziert). Muse-Einzel-Läufe danach rotierend 12 ok/1 FAIL (Provider-Varianz) → **Finaler Voll-Lauf: 52 ok / 0 FAIL / 3 übersprungen (kein Schlüssel Anthropic/Gemini/Ollama), 163 s**. Erster Text-Delta: Z.ai ~1,0 s, Experiential <1–7 s, OpenAI 1,9–8,0 s, Muse 7–24 s.
>
> **Verifikation:** `pnpm check` grün (Vitest **68 Dateien / 551 Tests**, Rust-Workspace 296 Tests gelistet/3 ignored (Perf-Benchmark + Live-Harness), Clippy/Fmt/Lint/Typen/Format/Build ✓), `pnpm check:rust:no-ml` ✓, `pnpm bindings` ohne Diff, `pnpm test:ui` **136 passed**, `pnpm test:ui:review` **1208 passed**, `pnpm tauri build` (1.0.0) ✓, Portable-Smoke aus fremdem Unicode-Ordner („Fremder Ordner ä – 夜の街“: Start 214 ms, Fenster responsiv, `data/` wird daneben angelegt). Neue/geänderte Tests: B37-Verdrahtung, Hilfe-Dialog rendert, Truncated-Import-Guard, `silentAudio`-Code, KI-Urteil im Button-Label, Undo-Test wartet auf Lazy-Import.
>
> **Abweichungen:** (1) NVDA/VoiceOver-Hörtest mangels installiertem Screenreader nur strukturell – B42 an den Nutzer. (2) Echte Stimmaufnahme/LRC-Abspieltest ohne Hörmöglichkeit nicht ausgeführt (s. o.). (3) Voller Datenträger/schreibgeschützter Speicherort/40+ Sektionen/1000-Zeilen-UI-Stress nur per Code-Pfad bzw. Worst-Case-Demo abgedeckt, nicht physisch. (4) `silentAudio` als neuer Fehlercode (D64) – Bindings unverändert (Code ist String im IPC-Fehler). (5) Speicher mit 5-min-Track nur gerechnet, nicht in der App gemessen.
>
> **Hinweise für den Nutzer:** Tag `v1.0.0` pushen → Release-Workflow (Windows/macOS/Linux + Portable-ZIP) → Draft-Release veröffentlichen. Danach: NVDA-Durchlauf (B42), eine echte Stimmaufnahme über den Loop abhören (✎ S13b), einen LRC-Export in einem externen Player öffnen (✎ S09). macOS-Intel ohne ML bleibt bekannte Grenze (S15).

> **Status:** ✅ erledigt (2026-12-10)

---

## 6. Backlog & Ideen (offen)

Erledigte Einträge (B01, B15, B16, B18, B19, B20, B21, B22, B34, B35, B36, B37) stehen im Archiv §6 bzw. im jeweiligen Erledigt-Block. KIs ergänzen hier Ideen, die sie nicht umgesetzt haben (mit Quelle „aus S1x“), **nächste freie Nummer B44**.

| ID | Idee | Quelle |
|---|---|---|
| B02 | Übungstempo mit tonhöhenerhaltendem Time-Stretching | Plan |
| B03 | Flow-Raster: Silben auf ein 16tel-Raster pro Takt legen und Flow-Patterns gestalten | Plan |
| B04 | Mehrere Beat-Versionen bzw. Spuren pro Projekt | Plan |
| B05 | Text-Versionen/Snapshots („Takes“ des Textes) mit Vergleich | Plan |
| B06 | Weitere Sprachen für UI und Phonetik (ES, FR, TR …) | Plan |
| B07 | Melodie-Hilfen für Sänger (Tonart → Skalen, Tonhöhenkurve) | Plan |
| B08 | Teleprompter auf Tablet/Smartphone im lokalen Netzwerk (Booth) | Plan |
| B09 | Medientasten (Play/Pause) systemweit | Plan |
| B10 | Import eigener Wortlisten/Reimwörterbücher | Plan |
| B11 | Stems-Trennung (Vocals aus Referenzsongs entfernen) – nur mit sauberer Lizenzlage | Plan |
| B12 | Menü-Mnemonics unter Windows („&Datei“, Alt+D) mit eindeutigen Zugriffstasten je Sprache | aus S02 |
| B13 | Einstellungsfenster passt seine Höhe dem aktiven Bereich an, statt bei großer Oberflächengröße zu scrollen (✎ S14e1: Fenster wächst mit `uiScale`, ≤ 92 % Arbeitsbereich – Höhenanpassung je Tab offen) | aus S02 |
| B14 | Sichtbare Warnung bei instabilem Tempo (Schwelle an echten Beats kalibrieren, Badge im Raster-Popover) | aus S05 |
| B17 | 6/8 von 2/4 unterscheiden (ternäre Unterteilung im Onset-Muster prüfen) | aus S06c |
| B23 | Optionales deutsches Aussprachelexikon aus Wiktionary-IPA (CC BY-SA, separate Datei) | aus S10 |
| B24 | Nebenbetonung in deutschen Komposita erkennen (Kompositumzerlegung) | aus S10 |
| B25 | Anzeige-Silbentrennung an die phonetische Zählung angleichen („Fa·mi·lie“ vs. 4 Silben) | aus S10 |
| B26 | Aufnahme-Ausrichtung unterhalb der Puffergröße (cpal-`StreamInstant`-Korrelation, Eingabelatenz messen) | aus S13b |
| B27 | Verwaiste Take-WAVs nach Absturz aufräumen (beim Öffnen zum Löschen anbieten) | aus S13b |
| B28 | Bestätigungs-Toast mit „Rückgängig“ nach Take-Löschen bzw. „Alle ersetzen“ (ggf. in S14e mitnehmen) | aus S13b |
| B29 | ML-Taktphase mit der DSP-Phasenbewertung absichern (`small0` lag bei „dizzy“ 2 Schläge daneben) | aus S14 |
| B30 | ML-Speicher/Laufzeit senken (INT8/FP16-Exporte, kürzere Chunks) | aus S14 |
| B31 | Strukturerkennung per ML erneut prüfen, sobald ein permissiver, ONNX-fähiger Segmentierer ohne Source-Separation existiert | aus S14 |
| B32 | Installierte Modelle gelegentlich erneut per SHA-256 prüfen statt nur über die Dateigröße | aus S14 |
| B33 | „Denkt nach…“ als typisiertes Stream-Event im KI-Tab anzeigen (Reasoning-Deltas aus `ai::service` statt nur Text über `Channel<String>`; braucht Event-Typ + Bindings + `aiStore`) | aus S14d |
| B38 | Weitere kontextuelle Tipps (Timing aufnehmen, Takes-Loop, KI einrichten) nur nach Nutzungsbeobachtung ergänzen – Zurückhaltung gegen Nagging (S14e2 hat drei Tipps + Willkommens-Hinweise gebaut, D60) | aus S14e2 |
| B39 | Windows-Codesignatur (z. B. Azure Trusted Signing) gegen SmartScreen-Warnungen; macOS-Signatur/Notarisierung über die vorbereiteten `APPLE_*`-Secrets aktivieren | aus S15 |
| B40 | Portable-ZIP auch für macOS (`.app` + `portable.flag` daneben) und ein Linux-Portable-Archiv (AppImage + Marker) im Release-Workflow | aus S15 |
| B41 | KI-Kontext: Reimpartner-Erkennung für ABCB/AABCCB und Silbenziel über Abschnittsgrenzen hinweg (z. B. Hook-Wiederholung), Bildsprache per Wortarten-Lexikon statt Großschreibung/Wiederholung | aus S15 |
| B42 | Screenreader-Hörtest durch Nutzer: NVDA (Windows) bzw. VoiceOver (macOS) alle Live-Ansagen (Cursorzeile, Analyse-Fortschritt/-Stufen, KI-Status, ML-Download, Update-Banner, Import) einmal durchhören – S16 war strukturell (Live-Regionen, Labels, Tastatur-Lauf in der Demo), kein NVDA auf der Dev-Maschine installiert (aus S16) | aus S16 |
| B43 | Windows-Hochkontrast (`forced-colors`): Canvas-Wellenform/-Timeline bleibt unverändert gezeichnet (S16: Fokus-Rahmen folgt `Highlight`); prüfen, ob Wellenform/Playhead im HC-Modus kenntlich verstärkt werden müssen (aus S16) | aus S16 |

---

## 7. Risiken & Gegenmaßnahmen

| ID | Risiko | Gegenmaßnahme |
|---|---|---|
| R1 | libopus-Build (CMake) scheitert unter Windows oder in CI | Adapter mit gebündeltem libopus; Fallback System-ffmpeg; Opus zuletzt als eingeschränkt dokumentieren |
| R2 | BPM-Oktavfehler (Halftime/Doubletime) | Kandidaten, × 2 / ÷ 2, Tap-Tempo, Prior (D40), optional ML (D55) |
| R3 | Strukturerkennung ungenau | Konservative Heuristik, schnelle manuelle Korrektur mit Undo |
| R4 | Deutsche G2P-Qualität | Nutzerwörterbuch, Lexikon, Problemwort-Tests (S10: 100 % auf 625 kuratierten Wörtern) |
| R5 | Unterschiede zwischen WebView2, WKWebView, WebKitGTK | Konservative Web-Features, Feature-Checks mit Fallback, Linux/macOS-Builds in CI (S15) |
| R6 | Audiogeräte-Wechsel und -Abbrüche | Fehlerpfade in der Engine (Pause + Wiederaufbau), manuelle Tests |
| R7 | Lizenzfallen bei Daten, Fonts, Modellen | Lizenzprüfung vor Aufnahme, THIRD_PARTY_NOTICES, keine GPL (§4.5) |
| R8 | Kontext- und Sitzungsgrenzen der KIs | Klare Schritte, Teilschritte erlaubt, kompakter Plan v2 mit Übergabewissen (§5.2), Archiv für Details |
| R9 | tauri-specta (RC) inkompatibel | Exakte Pins (D27), Fallback ts-rs + Handwrapper |
| R10 | Menü-Accelerators unter Windows bei Webview-Fokus unzuverlässig | Zentrale Shortcut-Registry mit Frontend-Handler und Dedupe (D29) |
| R11 | KI-Anbieter ändern APIs, Modellnamen oder Parameter; Vorlage-Endpunkte weichen von der Doku ab | Anbieter-Profile + einmalige Parameter-Fallbacks (S14d), Mock-Regressionstests je Eigenheit, `pnpm test:ai:live` vor Releases, dynamische Modelllisten statt fester IDs |
| R12 | Echte API-Schlüssel gelangen in Kontext, Logs, Testausgaben oder Git | Lese-Verbot für `env/api-keys.env` (§2.6), In-Memory-Parser, Redaktion aller Ausgaben + Test, `env/*.env` gitignored, `git grep`/`git status` vor jedem Commit |
| R13 | Lange deutsche Texte und hohe Oberflächengrößen brechen Layouts bei späteren Änderungen erneut | Overflow-Detektor als Regressionstest in `pnpm test:ui` (S14e), Checklisten-Punkt §3.11 |

---

## 8. Konzept-Abdeckung

| Konzept-Abschnitt | Umsetzung |
|---|---|
| 2.1 Audio-Import, Formate, Drag & Drop, non-destruktiv | S03, S09 |
| 2.2 BPM, Beat-Grid, Taktart, Downbeats | S05, S06b, S06c, S08b, S08c; optional ML S14 |
| 2.2 Songstruktur-Erkennung | S06 (DSP); Struktur-ML geprüft und verworfen (B31) |
| 2.2 Vocal-Space-Empfehlung | S06 |
| 2.2 Manuelle Nachjustierung | S05 (Raster), S06 (Sektionen), S08/S08c (Timing, Segmente) |
| 2.3 Strukturierter Editor | S07 |
| 2.3 Silben- & Flow-Meter | S07 (Basis), S11 |
| 2.3 Phonetik- & Reim-Engine | S10, S11 |
| 2.3 Wortvorschläge offline | S11 |
| 2.3 KI-Anbindung (BYOK) | S12; Echt-Anbieter-Verifikation und Anpassung S14d; kontextbewusste Vorschläge S15 (D63) |
| 2.4 Wellenform, Loop-Modus | S04, S06 |
| 2.4 Karaoke-Preview, Metronom, Takt-Zähler | S05, S08 |
| 2.4 Voice-Memo / Scratch-Track | S13, S13b |
| 2.5 Internationalisierung, UI- vs. Song-Sprache | S02, S07, alle UI-Schritte; Text-Passform DE/EN S14e |
| 2.6 Projektdateien und Export TXT/MD/LRC/PDF | S09 |
| 3 Tech-Stack | S01–S03, D02–D16 |
| 4.1 Installiert vs. portabel | S02 (Pfade), S15 (Installer NSIS/MSI/DMG/AppImage/deb, portable Windows-ZIP) |
| 4.2 GitHub Releases & In-App-Updater | S15 (signierte Updates, Banner, Changelog, Release-Workflow; erster GitHub-Lauf nach Push des Nutzers) |
| 5 Projektstruktur | Archiv §2.2, S01 |
| 6 Roadmap Phase 1–5 | S01–S04 · S05–S06 · S07–S09 · S10–S12 · S14d–S16 |
| Qualität, Design, Barrierefreiheit (übergreifend) | S06c, S13b (Reviews), S14e (UI-Review mit Umsetzung), S16 (Final-Check, NVDA, Edge-Cases, Performance) |

---

## 9. Plan-Änderungsprotokoll

Frühere Einträge (S00–S14c) vollständig im Archiv §9; hier verdichtet.

| Datum | Schritt | Änderung |
|---|---|---|
| 2026-12-09 | S00 | Erstfassung des Plans (v1.0) |
| 2026-12-09 | S06b, S06c, S08b, S08c | Korrektur-, Review- und Verbesserungsschritte eingeschoben (D39–D41, D46, D47; B15/B16 erledigt) |
| 2026-12-10 | S11–S14 | Reime/Flow (D50), KI (D51), Takes (D52), Review S13b (D53/D54), optionale ML-Analyse (D55) |
| 2026-12-10 | S14b, S14c | Build-/Check-/CI-Optimierung (D56) und `ml` im Standard-Build eingeschoben |
| 2026-12-10 | S14d | KI-Anbieter live verifiziert und angepasst (D58, B33): Provider-Profile, Runner als gemeinsamer Pfad, Parameter-Fallbacks, Stream-Härtung, Live-Harness `pnpm test:ai:live`; Z.ai-/Muse-/Experiential-Eigenheiten per Mock-Tests abgesichert |
| 2026-12-10 | S14e1 | UI-Review-Werkzeuge + Critical-/High-/Medium-Fixes (D59, B34–B37; B13 teilweise): Review-Matrix `pnpm test:ui:review` (statischer Build) + Overflow-Detektor, `?demo=worst`-Worst-Case-Daten, `text-fit.spec.ts` in `pnpm test:ui`; Dialoge/Popover/Menüs/Selects fensterbegrenzt, Selects einzeilig mit `title`, `timelineHeightCap`, Einstellungsfenster skaliert mit `uiScale`; `keyring`-Plattform-Features (Schlüssel waren flüchtig im In-Memory-Mock); Token-Nutzungstest. Rest (Onboarding, Microcopy-Liste, Zustandsinventar) → S14e2 (§0.8) |
| 2026-12-10 | S14e2 | Onboarding-Hinweise, Microcopy, Zustandsinventar & Polish-Reste (D60, B38; B36 erledigt): `tipsEnabled`/`dismissedTips` als Settings (sanitisiert in Rust + `defaults.ts`, Bindings regeneriert), drei Willkommens-Hinweise als schließbarer Block + drei Einmal-Tipps (`bpm-half-double`, `editor-lines`, `structure-edit`) nur in Scrollbereichen/Popover, „Tipps zurücksetzen“ in den Allgemein-Einstellungen; Microcopy nach §3.10 (Portable-Jargon „Schlüssel neben LWH speichern“, Budgets für `rhymeKind.identical`/`modelPlaceholder` eingehalten, Ungesichert-Dialog mit `_mac`-Speichern/Sichern-Varianten), Terminologie-Liste + Zustandsinventar im Erledigt-Block; Zustands-Fixes: Geräte-Ladezustand ohne Fehltext (Loaded-Flags, Regressionstest), Sidebar-Leertext mit nächster Aktion, Wort-Popover-Höhe reserviert, Reime-Live-Rollen; Motion-Audit §3.7 ohne neue Animationen. S14e damit ✅; S15-Voraussetzung „UI-Stand poliert“ erfüllt |
| 2026-12-10 | S15 | Distribution, signierte Updates, Release-Pipeline (D61) plus zwei Nutzerwünsche im selben Schritt: Sektionstypen von Hand (D62) und kontextbewusste KI (D63); Projektlizenz MIT; B34/B35 erledigt, B39–B41 neu |
| 2026-12-10 | Plan-Reorg (v2.0) | Plan v1.0 unverändert nach `docs/archive/lwh_umsetzungsplan.md` verschoben (`docs/archive/` in `.prettierignore`); neuer kompakter Plan mit Kurzübersicht S00–S14c, Übergabewissen (§5.2), Entscheidungs-Kurzfassungen D01–D56 + D57, Design-Kurzreferenz, offenem Backlog, Risiken R11–R13. Neue Zwischenschritte **S14d** (KI-Provider live testen und anpassen, inkl. Secrets-Regel für `env/api-keys.env`) und **S14e** (UI-Review mit Umsetzung, Text-Passform DE/EN) vor S15; S15-Voraussetzung → S14e, Echt-Anbieter-Test (✎ S12) → S14d; Onboarding von S16 nach S14e vorgezogen; S16 auf Final-Check (S15-UI, NVDA, Worst-Case-Audio/Dateisystem, Performance, Doku, v1.0.0) fokussiert; §3.11 um den Text-Passform-Punkt ergänzt; `env/api-keys.env.example` als Vorlage versioniert, `env/*.env` gitignored |
