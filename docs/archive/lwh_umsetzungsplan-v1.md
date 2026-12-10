# LWH (Lyrics Write Helper) – Umsetzungsplan

> **Zweck:** Ausführbarer Bauplan für LWH auf Basis von [`lwh_konzept_architektur.md`](lwh_konzept_architektur.md).
> **Ausführung:** Verschiedene KI-Agenten arbeiten die Schritte **nacheinander** ab – ein großer Schritt pro Sitzung, **genau ein Commit pro Schritt auf `main`**, danach wird der Schritt hier abgehakt und dokumentiert.
> **Stand:** Plan v1.0 · erstellt 2026-12-09 · wird von jedem Schritt fortgeschrieben (zuletzt: S14c, 2026-12-10).
> **Das Konzept bleibt unverändert** (Referenz). Abweichungen und Präzisierungen stehen ausschließlich in diesem Plan.

## Statusübersicht

| ID | Schritt | Status | Datum | Ausgeführt von |
|---|---|---|---|---|
| S00 | Repository & Umsetzungsplan | ✅ erledigt | 2026-12-09 | Claude Opus 5.5 (Claude Code) |
| S01 | Projektfundament: Scaffold, Workspace, Tooling, CI | ✅ erledigt | 2026-12-09 | Claude Opus 5.5 (Claude Code) |
| S02 | Design-System, App-Shell, i18n, Einstellungen, AppPaths | ✅ erledigt | 2026-12-09 | Claude Opus 5.5 (Claude Code) |
| S03 | Audio-Engine: Import, Dekodierung, Wiedergabe, Peaks | ✅ erledigt | 2026-12-09 | Antigravity |
| S04 | Timeline & Transport: Wellenform, Playhead, Zoom, Loop | ✅ erledigt | 2026-12-09 | Antigravity |
| S05 | Tempo, Beat-Grid & Taktart + Metronom | ✅ erledigt | 2026-12-09 | Muse Ember 1.1 Free (OpenCode) |
| S06 | Songstruktur, Vocal-Space & Sektions-Editing | ✅ erledigt | 2026-12-09 | Muse Ember 1.1 Free (OpenCode) |
| S06b | Tempo-Map: variable BPM-Erkennung (🔧 Korrektur zu D09) | ✅ erledigt | 2026-12-09 | Muse Ember 1.1 Free (OpenCode) |
| S06c | Review & Qualitätsdurchgang S00–S06b (Tests, Analyse an echten Beats, Fehlerbehebungen) | ✅ erledigt | 2026-12-09 | Claude Opus 5.5 (Claude Code) |
| S07 | Lyrics-Editor | ✅ erledigt | 2026-12-09 | Claude Opus 5.5 (Claude Code) |
| S08 | Karaoke-Vorschau, Bühnenfenster & Timing | ✅ erledigt | 2026-12-09 | Claude Opus 5.5 (Claude Code) / Antigravity |
| S08b | Downbeat- und Intro-Erkennung am Liedanfang (🔧 Korrektur) | ✅ erledigt | 2026-12-09 | Antigravity |
| S08c | Pro-Segment-BPM-Anzeige & -Bearbeitung auf der Timeline (🔧 Verbesserung zu D39 / B15) | ✅ erledigt | 2026-12-09 | Antigravity |
| S09 | Projektdateien, Autosave & Export | ✅ erledigt | 2026-12-10 | Antigravity |
| S10 | Phonetik-Engine & Lexika (DE/EN) | ✅ erledigt | 2026-12-10 | Claude Opus 5.5 (Claude Code) |
| S11 | Reim-Highlighting, Flow-Meter & Offline-Vorschläge | ✅ erledigt | 2026-12-10 | Muse Ember 1.1 Free (OpenCode) |
| S12 | KI-Assistent (BYOK) | ✅ erledigt | 2026-12-10 | Muse Ember 1.1 Free (OpenCode) |
| S13 | Scratch-Track-Aufnahme *(optional)* | ✅ erledigt | 2026-12-10 | Muse Ember 1.1 (Muse Code) |
| S13b | Review & Qualitätsdurchgang S07–S13 (Fehler, Integration, UX) | ✅ erledigt | 2026-12-10 | Claude Opus 5.5 (Claude Code) |
| S14 | ML-Analyse via ONNX *(optional)* | ✅ erledigt | 2026-12-10 | Claude Opus 5.5 (Claude Code) |
| S14b | Build-, Check- & CI-Optimierung *(Zwischenschritt, ohne Qualitätseinbußen)* | ✅ erledigt | 2026-12-10 | Muse Ember 1.1 (Muse Code) |
| S14c | Alle Features standardmäßig im Build aktiv *(Zwischenschritt)* | ✅ erledigt | 2026-12-10 | Gemini 4 Hydrogen (Antigravity) |
| S15 | Distribution: Icons, Portable, Updater, Release-Pipeline | ⬜ offen | | |
| S16 | Abschluss: Design-/A11y-Review, Performance, Doku, v1.0.0 | ⬜ offen | | |

Legende: ⬜ offen · ✅ erledigt · ⚠️ teilweise erledigt (Rest eingeplant) · ⏭️ übersprungen (mit Begründung) · 🔀 in Teilschritte aufgeteilt

**Start-Prompt für jede KI-Sitzung** (vom Nutzer einzufügen):

> Lies `AGENTS.md` und danach `lwh_umsetzungsplan.md` (Abschnitt 0 genau befolgen). Führe den nächsten offenen Schritt vollständig aus: implementieren, testen, im Plan abhaken, den Erledigt-Block mit allen Abweichungen ausfüllen, dann genau ein Commit auf `main`. Abweichungen vom Plan sind erlaubt, wenn sie das Ergebnis verbessern – dokumentiere sie.

**Inhalt:** 0 Ausführungsprotokoll · 1 Leitentscheidungen · 2 Zielarchitektur · 3 Design-System · 4 Konventionen & Umgebung · 5 Schritte S00–S16 · 6 Backlog · 7 Risiken · 8 Konzept-Abdeckung · 9 Plan-Änderungsprotokoll

---

## 0. Ausführungsprotokoll (verbindlich für jede KI)

### 0.1 Grundsätze

- Du bist eine von mehreren KIs, die nacheinander an LWH bauen. Was du nicht in Code, Tests, Commit oder in diesem Plan hinterlässt, ist für die nächste KI verloren.
- Jeder Commit hinterlässt einen **bauenden, getesteten** Stand.
- Qualität vor Tempo: lieber einen Schritt sauber in Teilschritte aufteilen als einen halbfertigen Stand committen.
- Du darfst und sollst den Plan verbessern (→ 0.4) – nachvollziehbar dokumentiert.

### 0.2 Ablauf pro Sitzung

1. **Orientieren**
   - `git status` (sollte sauber sein) und `git log --oneline -20`.
   - Uncommittete Änderungen (abgebrochene Sitzung)? Erst ansehen (`git diff`), dann übernehmen und im Erledigt-Block erwähnen oder per `git stash` sichern. **Nie ungesehen verwerfen.**
   - Diesen Plan lesen: Abschnitte 0–4 vollständig, die Erledigt-Blöcke aller abgeschlossenen Schritte (besonders „Hinweise für den nächsten Schritt“ und „Angepasste spätere Schritte“), dann den aktuellen Schritt.
   - Nächster Schritt = erste Zeile mit ⬜ oder ⚠️ in der Statusübersicht, deren Voraussetzungen erfüllt sind.
2. **Umgebung prüfen:** Werkzeugversionen (§4.1), `pnpm install`, `pnpm check` muss vor Beginn grün sein (ab S01). Ist es rot, reparierst du das zuerst und dokumentierst es als 🔧.
3. **Umsetzen:** alle Aufgaben des Schritts, Tests parallel schreiben. Bibliotheksversionen und APIs gegen die aktuelle Doku prüfen – der Plan nennt bewusst kaum Versionsnummern.
4. **Verifizieren:** Quality-Gates (§0.5), Akzeptanzkriterien, bei UI-Schritten die Design-Checkliste (§3.11) und – wenn möglich – Screenshot-Prüfung im Browser-Demo-Modus (ab S02).
5. **Plan fortschreiben:** Checkboxen abhaken, Statusübersicht aktualisieren, Erledigt-Block ausfüllen (§0.6), neue Entscheidungen in §1 anhängen (D-Nummern fortlaufend), spätere Schritte anpassen falls nötig (markiert mit `✎ S0x:`), Ideen ins Backlog (§6).
6. **Committen** (§0.7): genau ein Commit auf `main` mit Code **und** Plan-Update.
7. **Berichten:** kurze Zusammenfassung an den Nutzer – was gebaut wurde, was abweicht, was als Nächstes kommt und was der Nutzer ggf. selbst tun muss (z. B. API-Schlüssel, GitHub-Secrets, Signaturschlüssel sichern).

### 0.3 Git-Regeln

- Arbeiten ausschließlich auf `main`. Keine Branches, kein `rebase`, kein `push --force`, kein `--amend` auf Commits früherer Schritte, kein `reset --hard` ohne vorherige Prüfung.
- Push nur, wenn der Nutzer es ausdrücklich verlangt (Remote `origin` = GitHub-Repo „LWH“, siehe S15).
- Vor dem Commit `git status` und `git diff --stat` prüfen: keine Secrets, keine Build-Artefakte, keine großen Binärdateien außer erlaubten Fixtures/Fonts/Icons, **keine urheberrechtlich geschützten Audios oder Songtexte**.
- Zeilenenden regelt `.gitattributes` (LF) – nicht umstellen.

### 0.4 Abweichungsrecht

Der Plan ist eine sorgfältige Ausgangslage, kein Dogma. Du darfst abweichen, wenn es das Ergebnis verbessert oder etwas sonst nicht funktioniert. Regeln:

1. **Jede Abweichung dokumentieren** – im Erledigt-Block mit Typ:
   - 🔧 **Korrektur** – der Plan war so nicht umsetzbar oder falsch (API geändert, Crate unbrauchbar, Denkfehler).
   - ✨ **Verbesserung** – bessere Lösung als geplant (Architektur, UX, Performance, Einfachheit).
   - ⏩ **Verschoben** – Aufgabe in einen späteren Schritt oder ins Backlog verschoben (mit Ziel-ID).
2. **Begründung und Auswirkung** angeben. Betrifft die Abweichung spätere Schritte, passe deren Text direkt an und markiere die Stelle mit `✎ S0x: …`.
3. **Konzept-Features nicht still streichen.** Wegfall nur mit Begründung und Backlog-Eintrag.
4. **Entscheidungen früherer Schritte** (Tabelle §1) nur mit starker Begründung revidieren; die alte Entscheidung als „ersetzt durch Dxx“ markieren, nicht löschen.
5. Kein Scope-Creep in spätere Schritte, außer es ist für den aktuellen Schritt nötig.
6. Größere Umbauten am Plan (Schritte zusammenlegen, neu ordnen) zusätzlich im Plan-Änderungsprotokoll (§9) vermerken.

### 0.5 Definition of Done & Quality-Gates

Ein Schritt ist erledigt, wenn:

- alle Aufgaben erledigt oder begründet verschoben und alle Akzeptanzkriterien erfüllt sind (oder eine begründete Ausnahme dokumentiert ist);
- `pnpm check` grün ist – ab S01 führt es aus: `format:check`, `lint`, `typecheck`, `test` (Vitest), `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` – und zusätzlich `pnpm build`;
- bei Änderungen an Bundling, Konfiguration, Plugins oder Ressourcen `pnpm tauri build` erfolgreich ist (Windows);
- der Smoke-Test `pnpm tauri dev` ohne Panics und ohne Fehler in Terminal und Webview-Konsole läuft;
- bei UI-Schritten alle Texte in DE und EN vorliegen, alles per Tastatur bedienbar ist, Reduced Motion respektiert wird und die Design-Checkliste §3.11 abgehakt ist;
- der Plan fortgeschrieben ist und genau ein Commit existiert.

Neue Logik bekommt Unit-Tests; jeder Bugfix bekommt einen Regressionstest.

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
> - ⏩ Verschoben: … → S1x / B0x — Grund: …
> *(oder „keine“)*
>
> **Angepasste spätere Schritte:** S0x (…) *(oder „keine“)*
> **Verifikation:** `pnpm check` ✅ · `pnpm tauri build` ✅/– · Tests: N Rust / M TS · manuell: …
> **Design-Checkliste §3.11:** ✅ / – (nur UI-Schritte)
> **Bekannte Probleme / offene Punkte:** … *(oder „keine“)*
> **Hinweise für den nächsten Schritt:** …
```

Nicht umgesetzte Aufgaben bleiben `- [ ]` und werden im Erledigt-Block begründet bzw. mit Ziel-ID verschoben. Den Commit-Hash kannst du nicht eintragen (er entsteht erst mit dem Commit) – der Commit ist über den Scope (`(S0x)`) im Log auffindbar: `git log --grep "(S03)"`.

### 0.7 Commit-Konvention

Conventional Commits, Scope = Schritt-ID, Betreff auf Englisch, höchstens 72 Zeichen:

```text
feat(S03): audio engine with multi-format decoding and cpal playback

- decode MP3/WAV/FLAC/OGG/AAC/OPUS/AIFF via symphonia (+libopus adapter)
- lock-free playback engine with sample-accurate, click-free loop
- plan: S03 checked off, deviations documented

Plan-Step: S03
```

Typen: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`. Eigene Attributionszeilen (z. B. `Co-Authored-By`) nach den Regeln des jeweiligen KI-Werkzeugs.

### 0.8 Teilschritte, Zusammenlegen, optionale Schritte

- Ist ein Schritt für eine Sitzung zu groß: in `S0xa`, `S0xb` … aufteilen (Statusübersicht + Abschnitt), den erledigten Teil sauber abschließen und committen. Status des Hauptschritts: 🔀.
- Mehrere Schritte in einer Sitzung sind erlaubt – aber ein Commit pro Schritt.
- Optionale Schritte (S13, S14): ausführen, wenn sinnvoll und machbar; sonst mit Begründung ⏭️. Ist der Nutzer erreichbar, kurz nachfragen.

---

## 1. Leitentscheidungen

Diese Entscheidungen präzisieren oder korrigieren das Konzept. Neue Entscheidungen fortlaufend anhängen (D27 …), ersetzte nicht löschen, sondern markieren.

| ID | Entscheidung | Begründung | Seit |
|---|---|---|---|
| D01 | Repo-Root = Workspace-Ordner. Der Name „LWH“ gilt als Produktname, als Name des späteren GitHub-Repos und steht in `.git/description`. | Ein Repo im Workspace-Root vermeidet `cd`-Fehler der Agenten; lokal hat ein Git-Repo keinen eigenen Namen, relevant wird er beim Remote (Updater-URL in S15). | S00 |
| D02 | pnpm (lokal 12.x), Node ≥ 24 (lokal 26), Rust stable (lokal 1.100), Edition 2024. | Auf dem Entwicklungsrechner vorhanden; schnell, reproduzierbar. | S00 |
| D03 | Cargo-Workspace: `crates/lwh-core` (reine Logik ohne Tauri) + `src-tauri` (App-Shell). | Schnelle Tests ohne Webview-Build, Analyse-CLI ohne GUI, klare Grenzen. | S00 |
| D04 | Das Frontend greift nur über `src/lib/backend` (Interface) auf Tauri zu; `MockBackend` für einen Browser-Demo-Modus. | UI läuft im normalen Browser mit Demo-Daten → Komponenten-/E2E-Tests und Screenshots, die KIs selbst prüfen können. | S00 |
| D05 | Typisierte IPC über tauri-specta (v2), generierte Bindings eingecheckt; Fallback ts-rs + handgeschriebene Wrapper. | Rust ↔ TS-Verträge ohne Drift; tauri-specta v2 ist (Stand der Recherche) noch RC – daher Fallback. | S00 |
| D06 | Wiedergabe in Rust über cpal mit eigenem Callback; Audio vollständig dekodiert im RAM, einmal per rubato auf die Geräterate resampelt. Kein Webview-Audio. | Formatunabhängig von Webview-Codecs, samplegenaue Loops, Metronom und Einzähler, später Aufnahme im selben Takt. | S00 |
| D07 | Dekodierung mit symphonia 0.6.x; **Opus über `symphonia-adapter-libopus`**; optionaler Fallback über ein im PATH vorhandenes ffmpeg (nie gebündelt). | 🔧 Korrektur am Konzept: symphonia hat kein natives Opus (auch 0.6 verweist auf den libopus-Adapter). HE-AAC wird von symphonia ebenfalls nicht unterstützt. | S00 |
| D08 | Tempo, Beats, Downbeats und Struktur per **eigener DSP-Implementierung** in Rust; ONNX nur optional (S14, Feature `ml`). | 🔧 Korrektur: `aubio-rs` ist eine C-Bindung, nicht mehr gepflegt und auf Windows schwer zu bauen; DSP-Basis funktioniert offline ohne Modelle. | S00 |
| D09 | Raster-Modell mit **konstantem Tempo** (`bpm`, `beatsPerBar`, `beatUnit`, `firstDownbeatSec`). Sektionen und Zeilen referenzieren **Takte**, nicht Sekunden. | Manuelle Raster-Korrekturen verschieben alles konsistent; Beats aus DAWs haben fast immer konstantes Tempo. Tempo-Maps → Backlog B01. ✎ S06b: **ersetzt durch D39** (Tempo-Map) — echte Beats des Nutzers wechseln nachweislich das Tempo (s. S06b). | S00 |
| D10 | Sektionen bilden eine **lückenlose Partition** des Songs ab dem ersten Downbeat; Audio davor ist „Vorlauf“. | Einfache Invarianten, keine Lücken/Überlappungen, property-testbar. | S00 |
| D11 | Eigener Canvas-Wellenform-Renderer statt wavesurfer.js. | Wiedergabe liegt in Rust; volle Designkontrolle; Performance (Peaks-Pyramide, keine DOM-Last). | S00 |
| D12 | Editor: CodeMirror 6, eine Instanz pro Sektion, visuell ein durchgehendes Lyric-Sheet. | Starke Decorations (Reime), Gutter (Takte/Silben), robuste History; Sektionen bleiben strukturell sauber getrennt. | S00 |
| D13 | Zeile ↔ Takt: Standard 1 Zeile = 1 Takt, pro Sektion umstellbar (½ · 1 · 2 Takte); eine Leerzeile ist ein Pausentakt. | Entspricht der Rap-Praxis („16 Bars = 16 Zeilen“) und macht die Zuordnung sichtbar. | S00 |
| D14 | Projektschema in Rust (serde) als Single Source of Truth inkl. Migrationen; `.lwh` = JSON, `.lwhz` = ZIP-Paket mit Audio. | Ein Schema für Speichern, Export und TS-Typen; Konzept 2.6 erfüllt. | S00 |
| D15 | Phonetik in Rust: EN = CMUdict + Regeln, DE = regelbasierte G2P (+ optional Wiktionary-Lexikon); SQLite als generierte Ressource. **Keine GPL-Daten oder -Crates** (eSpeak NG ausgeschlossen). | Offline, schnell, testbar; die Lizenzwahl für LWH bleibt offen. | S00 |
| D16 | KI-Aufrufe ausschließlich aus Rust (reqwest); API-Schlüssel im OS-Schlüsselbund (keyring); der Webview sieht nie Schlüssel. | Sicherheit, keine CORS-Probleme, strikte CSP möglich. | S00 |
| D17 | Erscheinungsbild folgt dem System (hell/dunkel), **keine App-eigene Umschaltung**; das Bühnenfenster ist immer dunkel. Design dunkel-zuerst. | HIG `dark-mode.md`: keine App-spezifische Appearance-Einstellung; dunkle Ausnahme für immersive Medienansicht. ✨ Präzisiert das Konzept („Dark-Mode-Design“). | S00 |
| D18 | Natives Menü über die Tauri-Menü-API, jeder Befehl dort erreichbar; zentrale Shortcut-Registry speist Menü, Tastatur-Handler und Übersicht. | HIG `the-menu-bar.md`, `keyboards.md`; verhindert inkonsistente Shortcuts zwischen Schritten. | S00 |
| D19 | Einstellungen als eigenes Fenster; Speicherung in Rust (`settings.json`), Änderungen per Event an alle Fenster. | HIG `settings.md`; eine Quelle der Wahrheit für Haupt-, Einstellungs- und Bühnenfenster. | S00 |
| D20 | `AppPaths`-Abstraktion mit Portable-Erkennung bereits in S02 (nicht erst in Phase 5). | ✨ Jede Speicherlogik hängt davon ab; Nachrüsten wäre teurer. | S00 |
| D21 | Globale Undo/Redo-Historie (Befehlsmuster) für Raster, Struktur, Timing; Text-Undo über CodeMirror je Sektion; ein zentraler Router entscheidet nach Fokus. | HIG `undo-and-redo.md`; Konzept fordert freie Nachjustierung. | S00 |
| D22 | TXT/MD/LRC-Export in Rust (lwh-core), PDF im Frontend mit pdf-lib + eingebetteter Schrift. | Golden-File-Tests in Rust; PDF-Layout mit eingebetteter TTF (Umlaute) im Frontend am einfachsten. | S00 |
| D23 | Karaoke-Vollbild als eigenes **Bühnenfenster**. | ✨ Lässt sich auf einen zweiten Bildschirm in der Booth schieben, während das Hauptfenster am Schreibtisch bleibt. | S00 |
| D24 | Keine Telemetrie; Netzwerk nur für ausdrückliche KI-Anfragen und die (abschaltbare) Update-Prüfung. | Privatsphäre, Vertrauen. | S00 |
| D25 | UI-Texte nur über i18n (DE/EN); Code, Kommentare, Commits auf Englisch; Plan und Protokolle auf Deutsch. | Konsistenz zwischen wechselnden KIs; Nutzer liest Plan und Protokolle. | S00 |
| D26 | Design-These „Ein Lyric-Sheet, das den Takt kennt“: Chrome nativ und ruhig, Farbe lebt in der Inhaltsebene, Signatur = Reime im Textmarker-Stil (§3). | Apple-HIG-Branding + Craft-Linse: eigener Standpunkt statt Template. | S00 |
| D27 | Frontend-Toolchain: **TypeScript 6.0.x** (nicht 7.x) und **ESLint 9.x** (nicht 10.x); tauri-specta `=2.0.0-rc.30` / specta `=2.0.0-rc.29` / specta-typescript `=0.0.16` exakt gepinnt; Tauri auf der 2.x-Linie (nicht 3.0-alpha). | typescript-eslint 8.75 unterstützt nur TS < 6.1, eslint-plugin-jsx-a11y nur ESLint ≤ 9; RC-Crates brechen sonst bei Updates. Hochziehen, sobald die Plugins nachziehen. | S01 |
| D28 | IPC-Bindings werden per `pnpm bindings` (Cargo-Example `export_bindings`) erzeugt; der Test `src-tauri/tests/bindings.rs` lässt `cargo test` scheitern, solange `bindings.ts` veraltet ist. Bindings sind von Prettier/ESLint ausgenommen. | Präzisiert D05: Drift fällt schon lokal in `pnpm check` auf, nicht erst in CI; kein GUI-Start nötig. | S01 |
| D29 | Natives Menü je Plattform: **Windows** zeigt Kürzel nur als Text (Label + Tab, Win32 rechtsbündig), ausgeführt werden sie vom Keydown-Handler im Webview; Ausschneiden/Kopieren/Einfügen/Alles auswählen sind dort eigene Befehle. **macOS/Linux** nutzen echte Accelerators und die vordefinierten Zwischenablage-Einträge; doppelte Auslösung (Accelerator + Keydown) verhindert ein 150-ms-Dedupe im Command-Bus. Einzeltasten (Leertaste, K, T, J) sind nie Menü-Accelerators und wirken nur außerhalb von Textfeldern. | Muda-Accelerators sind unter Windows tastenpositionsbasiert (Strg+/ läge auf deutschen Tastaturen auf „#“) und konkurrieren mit WebView2 (R10); vordefinierte Einträge würden Strg+C aus dem Webview stehlen. Auf macOS funktionieren ⌘C/⌘V in WKWebView nur mit den vordefinierten Einträgen. Präzisiert D18. | S02 |
| D30 | Befehle: `src/lib/shortcuts/registry.ts` listet **alle** Befehle aller Schritte (ID, Kategorie, Tasten je Plattform, `since`). Features melden Handler per `useCommand(id, run, { enabled, labelKey })` an; ohne Handler ist der Eintrag in Menü, Toolbar und Übersicht automatisch deaktiviert. Menü-Labels kommen aus `commands.<id>` (i18n, Kontext `_mac` für macOS-Wörter wie „Sichern“/„Ablage“). | Eine Quelle für Menü, Tastatur, Toolbar-Zustände und Übersicht; spätere Schritte aktivieren Befehle durch bloßes Registrieren. | S02 |
| D31 | Oberflächengröße als ganzzahliger Prozentwert `uiScale` (100–200) in `settings.json`; Rust setzt den Webview-Zoom für **alle** Fenster (beim Erzeugen und nach `settings_update`). Fensterzustand (Außenmaße, Position, maximiert) speichert Rust selbst in `settings.json` (`windowState`, nicht Teil der IPC-Typen), Wiederherstellung nur, wenn die Titelleiste auf einem Monitor greifbar ist. | Floats wurden von specta als `number \| null` exportiert; Außenmaße, weil das Windows-Menü erst nach dem Erzeugen hinzukommt und die Innenhöhe sonst jede Sitzung schrumpft; kein window-state-Plugin (Portabilität). | S02 |
| D32 | `data-platform` wird synchron aus dem User-Agent bestimmt (alle drei Webviews nennen ihr OS) und mit `app_info.platform` bestätigt; Browser-Demo: `?platform=…`. Kein `@tauri-apps/plugin-os`. | Kein zusätzliches Plugin/Permission, kein Flackern der Schriftgröße vor dem ersten Paint. Ersetzt die Plan-Vorgabe „über plugin-os“. | S02 |
| D33 | CSP `style-src 'self' 'unsafe-inline'` (Skripte bleiben streng `'self'`). | Sonner und react-remove-scroll (Radix-Dialoge) fügen `<style>`-Elemente ein; im Release-Build ohne die Ausnahme 4 CSP-Verstöße und ungestylte Toasts. Inline-Styles sind kein Skript-Einfallstor. | S02 |
| D34 | Standard-Einstellungen liegen zusätzlich als `src/lib/backend/default-settings.json` vor (für `MockBackend`); der Rust-Test `frontend_default_settings_match` hält sie mit `Settings::default()` gleich. Lesen von `settings.json` ist tolerant (fehlende Felder → Standard, unbekannte ignoriert, Werte geklemmt, defekte Datei → `settings.json.broken` + Standard). | Keine stille Drift zwischen Demo und App; Nutzerdaten gehen bei Fehlern nicht verloren. | S02 |
| D35 | `bpm` zählt **Beat-Einheiten** (§2.3: `beatSec = 60/bpm`, `barSec = beatsPerBar × beatSec`) – in TS (`barSeconds`), Rust-Engine (`EngineGrid::beat_sec`) und Analyse einheitlich. Ersetzt die bisherige Viertelnoten-Formel (`× 4/beatUnit`), die bei 6/8 falsch halbierte. | §2.3/D09 sind die Modell-Referenz; nur mit dieser Lesart sind 2/4, 6/8 und 2/2 konsistent (6/8: `bpm` zählt Achtel). | S05 |
| D36 | Analyse-Zeitkalibrierung: STFT-Flux-Peak sitzt bei ~90 % des Hann-Fensters (isoliert gemessen, Regressionstest pinnt ±12 ms); Meter aus Tiefband-Flux **und** Tiefband-Energie; Downbeat-Phase wird danach im Zeitbereich gegen RMS-Anstiege feinjustiert (Regressionstests: BPM ±0,1, Downbeat ±15 ms auf 60–174 BPM). Cache-Datei `<hash-hex>-v1.json` (Doppelpunkt aus `blake3:…` entfernt, NTFS-sicher). | Hop-Quantisierung (11,6 ms) + Fensterphase allein halten die ±15-ms-Schwelle nicht; Flux allein wird von Attack-Transienten hoher Klicks getäuscht. | S05 |
| D37 | Globale Historie (`src/store/historyStore.ts`): Einträge sind Closures `{undoLabelKey, redoLabelKey, undo, redo}` mit vollständigen i18n-Menütexten („Rückgängig: BPM ändern“). Kontinuierliche Edits (BPM-Scrub, Nudge, Alt-Ziehen, Tap-Tempo) werden live angewendet und nach 700 ms Ruhe als **ein** Eintrag committet. Undo-Router: Textfeld (nativ) vor globaler Historie; Menü-Einträge nach Stapelzustand deaktiviert/benannt, in Textfeldern bleibt natives Undo aktiv. | D21 verlangt benannte Einträge; Scrubbing würde sonst Dutzende Einträge erzeugen. | S05 |
| D38 | Struktur-Analyse (`analysis::structure`): Novelty als Checkerboard-Distanz kollabiert auf Segment-Mittelwerte (8-Takt-Fenster, Chroma+MFCC-artiges Timbre+Onset/Tiefband/Schwerpunkt), Peak-Picking nur auf lokalen Maxima (±2 Takte) mit 4/8/16-Längenprior; agglomeratives Clustering (Ø-Linkage) → Typ-Heuristik. Alle Sektions-Ops laufen über reine Funktionen (`lib/structure/section-ops.ts`) mit Partitions-Invariante und werden als eine Snapshot-Historie (`structure-actions.ts`) gebucht; Löschen verschiebt Text bereits hier nach `orphanedLyrics`. Vocal-Space/Tonart sind transiente Store-Daten (`audioStore.structureResult`), Persistenz folgt mit S09. | Volle SSM×Checkerboard-Faltung ist für denselben Boundary-Score unnötig teuer; reine Ops sind property-testbar und ohne UI testbar. | S06 |
| D39 | **Tempo-Map statt Konstant-Tempo** (ersetzt D09): `Grid.tempoSegments: Vec<TempoSegment{startBar, bpm, startSec}>` (leer = konstant, Abwärtskompatibel zu alten Cache-/Projektständen; Analyse-Cache → `-v2`). Segmente partitionieren die Takte, jedes mit eigenem `startSec` (Downbeat des Starttakts) und eigener gefitteter Phase; Sektionen/Zeilen referenzieren weiter Takte (D10 bleibt). Alle Zeit↔Takt-Umrechnungen laufen piecewise über `Grid::bar_duration_sec/bar_start_sec/beat_time_sec/bar_index_at_sec` (Rust) bzw. `barSecondsAt/barStartSec/barIndexAtSec/beatTimeSec` (`lib/project/types` + `lib/grid/grid-math`); `bpm` des Grids = Tempo des ersten Segments. Manuelles BPM-Setzen (Popover/Tap/×2/÷2) ersetzt die Karte durch ein konstantes Tempo; Nudge/Shift verschiebt alle Segment-Starts. Detektion (`analysis::detect_tempo_segments`): gleitendes 6‑s-Fenster-Tempogramm (1‑s-Hop), Oktav-Äquivalente aufs globale Taktus-Frame gesnappt, Runs > 4,5 % Abweichung über ≥ 2 Fenster, Verifikation per lokalem Grid-Fit + `score_grid_range`-Vorsprung (> 0,07 und > ×1,12), Grenze = nächstes Downbeat-Paar beider Tempi um die geschätzte Wechselzeit, Phase pro Segment per RMS-Anstieg feinjustiert. ✎ S08c: Pro-Segment-Editierung ergänzt (D47, B15 erledigt). | An den zwei echten Beats des Nutzers gemessen: beide wechseln das Tempo im Intro („dizzy“ 102→86 BPM ab Takt 5; „it's all my fault“ 85→102 BPM, im globalen Doppel-Taktus 170→202 ab ~7,9 s) — mit Konstant-Raster liefen Taktlinien dort sichtbar weg. Explizite Segment-Starts vermeiden Phasenzwang an der Grenze; leere Liste hält Altbestände lesbar. B01 damit erledigt. | S06b |
| D40 | **Metrische Ebene wie Musiker zählen:** Liegt der beste Grid-Fit über 160 BPM und wurde das halbe Tempo ebenfalls getrackt, entscheidet der mit √(Tempo-Prior) gewichtete Score (`slower_tactus`; die Parität übernimmt der Halbtempo-Fit). Gewinnt 2/4 bzw. 6/8 (gleicher Takt-Score auf dem Tactus) nicht um mehr als 0,12, gilt 4/4 (`DUPLE_METER_MARGIN`). Die Takt-Phase eines abweichenden Tempo-Segments wird aus den globalen Taktlinien an seiner Grenze abgeleitet (Taktlinie läuft beim Tempowechsel durch), nicht aus `meter.phase` (die nur für den globalen Fit gilt). Analyse-Cache → `-v3`, Struktur-Cache → `-structure-v2`. | An beiden echten Beats gemessen: „it's all my fault“ lief mit 202 statt 101 BPM (Achtel-Gitarren erklären mehr Onsets), „dizzy“ als 2/4 (Kick auf 1 und 3) — Takte waren damit halb so lang wie gezählt („16 Bars“ ≠ 16 Zeilen). Gegen die synthetischen 60–174-BPM-Tests abgesichert (174 bleibt 174). | S06c |
| D41 | **Sektionen bleiben bei Raster-Änderungen an ihrer Stelle im Audio:** Jede zeitwirksame Raster-Änderung (BPM, ×2/÷2, Taktart, Versatz, Tap, Analyse) verankert die Sektionsgrenzen in der Zeit neu (`requantizeSections`: nächste Taktlinie des neuen Rasters), die Partition endet mit dem Audio (`totalBarsFor`, D10); herausgedrängte Sektionen geben ihren Text an `orphanedLyrics`. Grid + Sektionen bilden **einen** Historien-Eintrag; Live-Läufe (Scrub/Nudge/Alt-Ziehen) verankern immer die Sektionen vom Laufbeginn neu (keine Rundungsdrift). Rein formale Änderungen (Sperren) lassen Sektionen unberührt. | Vorher rutschten taktbasierte Sektionen bei jeder Tempo-/Taktart-Korrektur gegen die Musik und die Partition endete vor oder weit hinter dem Audio (bekanntes Problem aus S06). Für S07 gilt: Zeilen hängen an Takten, Sektionsgrenzen an der Musik. | S06c |
| D42 | **Editor-Datenfluss:** Der Projekt-Store ist die Quelle der Wahrheit; jede CodeMirror-Instanz schreibt Tippen sofort per `setSectionLyrics` (ohne globalen Historien-Eintrag) durch, Store-Änderungen (Struktur-Undo, „Alle ersetzen“, Text zuordnen) fließen als minimale Transaktion ohne Text-Historie zurück. Text-Undo lebt je Sektion in CodeMirror; der Undo-Router fragt zuerst den fokussierten Editor (`focusedEditor()`), dann native Textfelder, dann die globale Historie. Globale Undo/Redo-Einträge stellen Sektionen über `restoreSectionsKeepingText` wieder her: seit dem Eintrag getippter Text bleibt erhalten, wegfallende bearbeitete Sektionen landen in `orphanedLyrics`. Timeline, Toolbar, Transport, Sidebar und Inspector erhalten über `useStructuralProject` eine Referenz, die sich bei reinen Textänderungen nicht ändert (memo). | Text- und Strukturhistorie sind getrennt (D21); ohne Textschutz hätte ein globales Undo nach dem Tippen Text gelöscht. Ohne strukturellen Snapshot rechnete die Timeline bei jedem Tastendruck neu (Budget §2.5). | S07 |
| D43 | **Phonetik-API ab S07:** `phonetics_analyze_lines(language, lines) → LinePhonetics[] { syllables, words: [{ start, end, syllables }] }` mit UTF-16-Offsets (direkt auf JS-Strings/CodeMirror-Positionen anwendbar). Backend hinter dem Trait `lwh_core::phonetics::PhoneticBackend`; S07 liefert `HeuristicBackend` (Vokalgruppen + DE/EN-Regeln), der Browser-Demo nutzt einen TS-Port; beide werden gegen `crates/lwh-core/tests/fixtures/syllables.json` getestet. Frontend: `SyllableService` (150-ms-Debounce, Batch, LRU 5000 je Sprache+Text). | S10 tauscht nur das Backend; Wort-Silben stehen S08 (Wort-Timing) und S11 (Flow) schon zur Verfügung. ✎ S10: Backend getauscht (D49), Wörter tragen zusätzlich `adlib`. | S07 |
| D44 | **Editor-Tastatur:** CodeMirror-Standardbindungen werden um alle App-Kürzel bereinigt, die die Registry für Textfelder beansprucht (abgeleitet, nicht von Hand gepflegt; Test je Plattform) – u. a. Mod-Enter (Play/Pause), Strg+Alt+↑/↓ (Sektion), Alt+←/→ (Takt), Mod-/, Mod-L, Strg+Umschalt+K. Ausnahme macOS: ⌥←/⌥→ bleiben im Text Wortsprung. ↑ in der ersten / ↓ in der letzten sichtbaren Zeile wechselt die Sektion (Spalte bleibt), Esc verlässt den Editor. Gutter: „9“, „9½“ (zweite Zeile bei ½ Takt), „9–10“ (2 Takte je Zeile), Überlauf „+n“. | Statt einzelner Overrides bleibt die Registry die eine Quelle (D30); macOS-Textkonvention (HIG `keyboards.md`). | S07 |
| D45 | **Karaoke-Timing & Bühnen-Synchronisation:** Monotone Zeilenzeiten per Binärsuche über eine je `(sections, grid)` gecachte `TimingMap` (`timingMapFor`); der Wort-Wipe clippt pro Wort (`clip-path: inset(…)` auf gestapelten `.lwh-k-seg`-Spans) direkt aus dem rAF-Loop, damit auch umgebrochene Zeilen im schmalen Inspector wortweise wischen. `AudioEngine` hält eine Grid-Kopie für `play_count_in` und führt Status-Subscriptions je Fensterlabel (`subscribe(label)`); Projekt-Snapshots fließen per `stage://snapshot` (Demo: `BroadcastChannel`, 120-ms-Throttle) ans Bühnenfenster (`stage`). Einzeltasten-Kürzel (`J`/`K`/`T`) wirken auch bei fokussiertem `<button>`, während `Space`/`Enter` bei Buttons/Inputs bleiben. | Zeilenweiser `clip-path` würde umgebrochene Zeilen gleichzeitig aufdecken; mehrere Fenster brauchen eigene Status-Kanäle; Klick auf Play/Record darf `J`/`K` nicht aussperren. | S08 |
| D46 | **Downbeat-Phase & Intro-Erkennung am Liedanfang:** `score_phases_in_range` trennt Taktart-Periodizität (`MeterPeriodicity`) von der Phasenwahl innerhalb der gewählten Taktart (`HarmonicPhase`: Tiefband + Chroma-Harmoniewechsel + Drop-Wiedereinstieg; `OpeningPhase`: zusätzlich Öffnungstakt-Check auf lokalem Intro-RMS gegen irrtümlichen Vorlauf bei 1-und-3-Kicks oder leisen Intros). Segment 0 einer Tempo-Map bewertet seine Takt-Phase eigenständig auf `[0, Übergang)` und rückt Übergänge über Fade-Pausen an den Wiedereinstieg (`best_pair` mit Hinweis-Nähe); nahe Sample 0 klemmen `refine_downbeat_phase` und Grid-Fit `[−45 ms, 0)` bzw. `[period − 45 ms, period)` an `0,0 s` statt um `+1` Takt zu springen. `structure::analyze_structure_features` richtet Sektionsgrenzen an verifizierten Tempo-Segment-Übergängen aus (B16 erledigt). Analyse-Cache → `-v4`, Struktur-Cache → `-structure-v3`. | Nutzer-Feedback + Screenshot („dizzy“): Segment-0-Phasenübernahme, Beat-3-Übergewicht, Negative-Wrap und frühe Pausen-Übergänge schnitten Takt 1 (`0,065 s` bzw. `0,116 s`) in den Vorlauf ab und verhinderten Lyrics ab Liedanfang. Gegen echte Beats, beschnittene Starts, leise Intros und echte Auftakte (die weiter Vorlauf bleiben) getestet. | S08b |
| D47 | **Pro-Segment-BPM-Anzeige & -Bearbeitung auf der Timeline (ergänzt D39):** Bei `grid.tempoSegments.length > 1` zeigt die Timeline unter dem Lineal eine eigene `22 px` hohe Tempo-Leiste (`TempoTrack`) mit einem BPM-Chip je Segment (`[startSec, next.startSec)`). Klick/Tastatur öffnet ein Segment-Popover (`NumberField` ±0,01/±1, `×2`/`÷2`, Tap-Tempo per `T` oder Button, Segment-Versatz ±1/±10 ms, Zurücksetzen auf Analysewert). `withSegmentBpm` / `shiftTempoSegment` / `scaleGridTempo` / `withMeter` halten die Segment-`startSec` im Audio fest und berechnen nachfolgende `startBar` monoton nach (`round(span / barDur)`), re-quantisieren Sektionen (D41), aktualisieren Engine/Timing/Bühne und buchen Live-Läufe nach 700 ms als einen globalen Undo/Redo-Eintrag (D37). Bei konstantem Tempo (`tempoSegments.length <= 1`) bleibt `TempoTrack` ausgeblendet; im Toolbar-`GridPopover` spiegelt der Chip den BPM-Bereich (`min–max BPM · Taktart`), die Segmentliste öffnet das jeweilige Timeline-Popover, und manuelle Änderungen (`NumberField`, `×2`/`÷2`, Tap, Taktart) zerstören keine Segmente mehr (Verlust nur über explizites „Konstantes Tempo“ oder Re-Analyse). | Zuvor verwarf jede Tempo-Änderung im Toolbar-Popover die gesamte Tempo-Map; direkte Bedienung am jeweiligen Segment auf der Timeline vermeidet Datenverlust und erledigt B15 vollständig. | S08c |
| D48 | **`.lwh`-UI-Zustand, Export-Timing in `lwh-core::timing` & Lazy-PDF-Chunk (ergänzt D14/D22):** `ProjectUiState` (`showVocalSpace`, `followLyrics`, `loopRange`, `key`, `findOptions`) wird optional im `.lwh`-Schema v1 mitgesichert; `lwh-core::timing` liefert dieselbe stückweise Tempo-Map-Zeilenzeitberechnung wie das Frontend; `pdf-lib` + `@pdf-lib/fontkit` und die drei Atkinson-Hyperlegible-TTFs werden erst bei PDF-Nutzung dynamisch nachgeladen (`import('./pdf-export')`). | Erledigt B20, verhindert Timing-Drift zwischen Rust-LRC-Export und Karaoke-Vorschau und hält das Main-Bundle unter 1,2 MiB. | S09 |
| D49 | **Phonetik-Engine S10 (ergänzt D15/D43):** `lwh_core::phonetics::PhoneticEngine` (global über `engine()`, thread-sicher) = Nutzerwörterbuch → Lexikon → Regeln mit LRU (20 000 Wörter je Sprache+Wort). Einheitliches IPA-Inventar (`inventory.rs`, `Ph` = Index, Vokalklassen für unreine Reime, Konsonantenklassen für Slant). EN = CMUdict (erste Aussprache) + Stamm-Ableitungen (Plural, -ed, -ing, g-dropping „rollin'“) + Letter-to-Sound-Regeln; DE = Regel-G2P + handgeschriebenes `de_lexicon.tsv` (Lehnwörter, Ausnahmen; Flexionsendungen automatisch); Denglisch: im deutschen Text unbekannte, im Englischen häufige CMUdict-Wörter nutzen die englische Aussprache. **Silbenzählung** folgt den geschriebenen Silben, wie Rapper zählen („Fa·mi·li·e“, „Na·ti·on“, vgl. Fixture aus S07). **Daten eingebettet statt SQLite:** `tools/lexicon/build.py` erzeugt normalisierte TSV/TXT aus festen Commits nach `crates/lwh-core/data/phonetics/` (eingecheckt, `--check` verifiziert), `include_str!` + Binärsuche/Lazy-Maps – keine Ressourcen-Pfade, kein C-Build (rusqlite entfällt vorerst). Reime: `rhyme_score → {score, kind: perfect|slant|assonance|identical|none, syllables}`; Treffer müssen die betonten Schlussteile beider Wörter abdecken (oder ≥ 2 Silben bis zur Betonung des kürzeren), reine Schwa-Übereinstimmung zählt nie. `rhymes_find` sortiert perfekt → slant → Assonanz, innerhalb nach Score × Häufigkeit. Wörter tragen `adlib` (Klammern); Einstellung `countAdlibs` (Standard an) steuert die Gutter-Summe. Silbentrennung zur Anzeige über eigene Liang-Implementierung mit hyph-utf8-Mustern (statt `hyphenation`-Crate, die nur „alle Sprachen“ einbetten kann). | Konzept/Plan: Offline, keine GPL-Daten, Start < 100 ms; eingebettete Daten halten Portabel- und Installer-Modus gleich und sparen den SQLite-C-Build; die Silbenkonvention bleibt kompatibel zu S07/S08 (Gutter, Wort-Wipe, LRC). | S10 |

| D50 | **Reim-Analyse, Flow & Synonyme S11 (ergänzt D43/D48/D49):** `lwh_core::phonetics::PhoneticEngine::analyze_rhymes` liefert je Sektion Spannen (Ende innen, UTF-16), Gruppen mit Schema-Buchstaben (A…AA) und stabilem Schlüssel, Zeilen-Info (Schema, Silben, Betonungsmuster ●○) sowie Vokal-Buchstabenspannen; Endreime über bis zu 3 Wörter (Pron aneinandergehängt, bestes Suffix-Paar), Binnenreime als Einzelwörter im ±2-Zeilen-Fenster (auch zeilenintern mit Wortabstand ≥ 2) plus Innen↔Ende-Kanten, Union-Find-Gruppen, Stoppwort-Filter für einsilbige Innenwörter, gleiche letzte Wörter gelten nicht als Reim, Homophone (Identical bei anderem Wort) zählen als perfekt. Frontend: `RhymeService` (200-ms-Debounce je Sektion, Cache je Sprache+Text, `invalidate` nach Wörterbuch-Änderung), Modi appweit in den Einstellungen (`rhymeMode` Aus/End/Alle/Vokale, Default End; Ansicht-Menü-Untermenü „Reime hervorheben“ + Editor-Leiste + Zyklus-Befehl Strg/⌘+Umschalt+R), stabile Markerfarben je Gruppen-Key (`RhymeColorAssignment`, Wiederverwendung freier Slots, Varianten ab Gruppe 9), Hover hebt die Gruppe hervor und öffnet nach 450 ms das Wort-Popover (auch per F2/`edit.wordInfo`): IPA, Trennung, ●○-Betonung, Gruppe, Nutzerwörterbuch-Dialog (danach Cache-Invalidierung + `lexiconNonce`). Rechter Gutter als Widget (Schema-Chip, Silbenzahl, Flow-Mini-Balken, ⚠ bei dicht/kaum rappbar) statt `::after`; `data-syl` bleibt Attribut. Flow (`lib/rhyme/flow.ts`): Silben/(Takte×Schläge) und Silben/s über die Tempo-Map (`barStartSec`-Differenz), Warnungen > 4,5/Schlag („sehr dicht“), > `flowWarnPerSecond` (Einstellung, 3–15, Default 7; „kaum rappbar“), < 1/Schlag („spärlich“), Delta zur Vorzeile im Tooltip; Flow-Ziel je Projekt in `ProjectUiState.flowTarget` (entspannt ≈2, normal ≈3, Double-Time ≈4+). Inspector-Tab „Reime“ (`RhymesTab`): folgt dem Cursorwort (`rhymeStore`), anheftbar, Filter Art/Mehrsilbig/Silbenzahl, Gruppierung nach Silbenzahl, Klick/Enter ersetzt/insertiert (CodeMirror-Undo), deutsche Nomina-Kandidaten großgeschrieben (`RhymeCandidate.capitalized`, B22 erledigt). Synonyme: EN WordNet (eingebettete `en_synonyms.tsv`, 20.270 Lemmata) + DE OpenThesaurus-Ableitung aus LibreOffice `th_de_DE_v2.dat` als **separate**=`src-tauri/resources/de_synonyms.tsv` (LGPL, 75.373 Einträge, Tauri-Ressource; Lade-Fallbacks Ressourcen-/Exe-Verzeichnis, Dev per `CARGO_MANIFEST_DIR`); beide über `tools/lexicon/build.py` (feste Commits, `--check`). | Textmarker-Signatur (§3.4) braucht stabile Gruppen-Identität und Modi-Filterung ohne Neu-Analyse je Modus; die DE-Hauptquelle war aus der Bauumgebung nicht erreichbar, daher der geprüfte Spiegel; LGPL-Datei bleibt austauschbar (§4.5). | S11 |
| D51 | **KI-Assistent S12 (ergänzt D16):** `ProviderAdapter`-Trait (URL/Header/Body/Delta/Modelle) mit Adaptern für OpenAI (JSON-Mode), Anthropic (Messages API, `x-api-key` + `anthropic-version: 2023-06-01`), Gemini (`streamGenerateContent?alt=sse`, Schlüssel nur als `x-goog-api-key`-Header, nie in der URL) und OpenAI-kompatibel (Ollama-Default `http://localhost:11434/v1`, Schlüssel optional). Ein SSE-Streaming-Service in Rust (reqwest/rustls): Timeouts, Retry bei 429/5xx mit `retry-after` (max. 30 s) nur vor dem ersten gestreamten Text, Abbruch je Request-ID, nur HTTPS außer localhost. Anbieter-Konfiguration in den Settings (`aiEnabled` – Default aus –, `aiProviders`, `aiDefaultProviderId`, `aiPortableKeys`); Schlüssel im OS-Keyring (Dienst „LWH“, Konto = Provider-ID) oder per Opt-in unverschlüsselt als `data/ai-keys.json` mit Warnung; das Frontend sieht nur „Schlüssel gesetzt: ja/nein“ und Fehlermeldungen werden redigiert. Fünf Tasks, versionierte Prompts (`PROMPT_VERSION`) mit festen Regeln (Originaltexte, keine Künstler-Imitation, nur JSON), robuste Extraktion (Code-Fence → JSON → eingebettetes JSON → Zeilen-Fallback). Lokale Prüfung (Silben + Reim gegen das Reimziel) und Sortierung nach Passung in Rust über die Phonetik-Engine. Frontend: Combobox (aus S02), Einstellungsbereich „KI“, Inspector-Tab „KI“ (Streaming mit Skeletons, Esc-Abbruch, Badges, Undo-fähiges Einfügen mit `userEvent: "input.ai"`); ⌘J/Strg+J öffnet den Tab und generiert die nächste Zeile; eigenes Hauptmenü „KI“ zwischen Struktur und Fenster. | Ein zentraler Streaming-Service plus ein Adapter je Anbieterfamilie hält die Pflege bei API-Änderungen klein; Keyring ist der plattformübergreifend einheitliche Speicher, die Datei bleibt dokumentiertes Opt-in für den Portable-Modus. | S12 |
| D52 | **Scratch-Track-Aufnahme S13 (ergänzt D03/D14):** `Take`-Metadaten im Projektschema v1 (optionales `takes` mit Serde-Default, alte Dateien laden ohne `takes` weiter; `projectStore.open` normalisiert Altbestände). WAVs als 16-bit-PCM-Mono (`hound` in `lwh_core::audio::take`, reine Helfer für Pegel, Peak-Hüllkurve, latenzkompensierte Platzierung und Mute/Solo-Audibility) in `<Projekt>.takes/` neben der `.lwh`-Datei bzw. `takes/<projekt-id>/` in den App-Daten; `takes_move_files` zieht sie beim ersten Speichern/Speichern-als neben das Projekt um, im `.lwhz` liegen sie unter `takes/` und werden nach `<stem>.takes/` entpackt. `Recorder` (`src-tauri/audio/recorder.rs`): ein `cpal`-Input-Stream, Downmix im Callback ohne Allokation/Locks, `rtrb`-Ring + Drain-Thread, atomare Pegelmeter; Capture-Gate öffnet erst am Musikstart (nach Einzähler), Watcher-Thread stoppt Punch-Aufnahmen am Loop-Umbruch und Playhead-Aufnahmen am Playback-Ende. Latenzausgleich = Eingabepuffer-Schätzung + gemessene Ausgabelatenz (`AudioEngine::output_latency_sec`) + manueller Versatz (`recordingOffsetMs`, ±2000; Kalibrierhinweis in den Audioeinstellungen, ±10-ms-Nudge je Take). Mischer: `TakeMixBuffer`-Layer im Renderer mit Gain/Audible, Gerätewechsel resampelt Layer aus gespeicherten `TakeSource`s neu. UI: Inspektor-Tab „Aufnahmen“ (Eingabegerät, Pegel, Modus, Take-Liste mit Name/Datum/Stumm/Solo/Lautstärke/Versatz/Löschen+Undo), Record-Button + Minimeter in der Transportleiste, Take-Spuren (22 px, Canvas-Hüllkurven aus `take_peaks`) unter der Wellenform, Befehl `playback.record` (R außerhalb von Textfeldern, Menü „Wiedergabe“); Fehlercodes `microphoneDenied`/`noInputDevice` mit i18n-Hilfetext (Windows-/macOS-Datenschutz); `NSMicrophoneUsageDescription` in `src-tauri/Info.plist`. | Konzept 2.4 (Voice-Memo): eigene Stimme direkt über den Beat aufnehmen und gegenhören; Schema bleibt v1-kompatibel, Platzierung/Mix-Logik liegt rein und testbar in `lwh-core`, der Input-Stream öffnet erst bei Bedarf (Monitor/Aufnahme), sodass der App-Start ohne Mikrofon unverändert bleibt. | S13 |
| D53 | **Aufnahme-Lebenszyklus (präzisiert D52):** (1) Das Capture-Gate öffnet erst, wenn die Sitzung *scharf* ist (nach dem eigenen Seek + Play des Recorders; läuft der Transport bereits, wird er vorher pausiert, damit der Einzähler greift), und die Platzierung eines Takes verankert sich an der **beim Gate-Öffnen erreichten Transportposition** (`AudioEngine::transport_raw_sec`), nicht am geplanten Start – der 10-ms-Watcher-Poll (unter Windows bis ~16 ms) verschob sonst jeden Take um diese Verzögerung nach vorn. Reine Zustandsmaschine `WatchState::step` (Rust-Tests). (2) Take-WAVs werden **nie während der Projektsitzung** gelöscht; beim Schließen/Wechseln/Beenden entfernt `endTakesSession` nur Dateien, die in dieser Sitzung aufgenommen oder entfernt wurden **und** die die zuletzt gespeicherte Fassung nicht referenziert (`noteTakesSaved` nach Sichern/Sichern unter). Die 8-s-Löschfrist entfällt. (3) „Sichern unter…“ eines bereits gespeicherten Projekts **kopiert** die Takes (`takes_move_files(…, keepSource)`), das erste Sichern aus den App-Daten verschiebt sie. (4) Das Mikrofon öffnet nur, solange der Tab „Aufnahmen“ sichtbar ist oder eine Aufnahme läuft (kein Mikrofon-Indikator/keine macOS-Abfrage nur durch Projekt-Öffnen); Fehler des Pegelmessers stehen inline im Tab statt als Toast. | Datenverlust (gespeicherter Take nach „Nicht sichern“ gelöscht, Original nach „Sichern unter“ ohne Takes), systematischer Versatz und ein Gate, das bei laufender Wiedergabe vor dem Seek öffnete bzw. sofort „Loop-Umbruch“ meldete; HIG: Berechtigungen erst bei Bedarf anfragen. | S13b |
| D54 | **Tastatur, Fokus & Overlays (präzisiert D29/D44/D45):** Einzeltasten-Kürzel (R, K, J, T, Leertaste …) wirken nie innerhalb eines **modalen** Dialogs (`aria-modal="true"` an allen `Dialog`/`AlertDialog`-Inhalten); Akkord-Kürzel (Strg/⌘+S …) bleiben aktiv. Ein Esc, das bereits ein Overlay geschlossen oder den Editor verlassen hat (`defaultPrevented`), bricht keine KI-Anfrage ab. Das Wort-Popover ist interaktiv: per Hover geöffnet bleibt es, solange der Zeiger auf dem Wort oder im Popover ist, und schließt sonst nach 220 ms (auch beim schnellen Zeilenwechsel); per F2 geöffnet erhält es den Fokus (Tab erreicht die Buttons, Esc kehrt in den Text zurück); der Aussprache-Dialog pinnt es. ⌘J/Strg+J hinterlegt eine 5 s gültige Anfrage, die der KI-Tab auch dann ausführt, wenn er erst durch ⌘J montiert wird. Die Cursorzeile wird Screenreadern über eine höfliche Live-Region angesagt (Takt/Pausentakt/Überlauf, Reimbuchstabe, Silben, Flow; 350 ms nach dem Zeilenwechsel, B19). | Live geprüft: K/R schalteten hinter dem Export-Dialog Metronom und Aufnahme; das Hover-Popover schloss beim Betreten, seine Buttons waren nur per Zufall erreichbar, per Tastatur gar nicht; ⌘J bei geschlossenem Inspector öffnete nur den Tab. | S13b |
| D55 | **Präzise Analyse mit *Beat This!* (optional, ergänzt D08/D39/D40):** Cargo-Feature `ml` (Standard aus; `lwh-core/ml` → `ort` 2.0.0-rc.15, ONNX Runtime 1.31 **statisch** gelinkt, keine DLL) bindet die *Beat This!*-Checkpoints `small0`/`final0` (CPJKU, MIT, ISMIR 2024) als FP32-ONNX-Export ein. Modelle werden **nie gebündelt**, sondern nur auf Klick in den Einstellungen (Audio › „Präzise Analyse (ML)“) von einer commit-gepinnten Hugging-Face-URL (`openmirlab/beat-this-onnx@1677583e`) geladen, beim Streamen per SHA-256 und Größe geprüft, als `<datei>.part` geschrieben und erst danach atomar umbenannt (`AppPaths::models_dir()` = `<data>/models`, portabel unter `data/`). Einstellungen `mlAnalysisEnabled` (Standard aus) und `mlModelVariant` (`small0`/`final0`, unbekannte Werte → Standard statt kaputter Datei). `analysis_grid` nutzt ML nur, wenn Build, Schalter und installierte Datei (Größe stimmt) zusammenpassen; sonst und bei jedem ML-Fehler (außer Abbruch) unverändert DSP. Front-End exakt wie upstream (torchaudio: 22 050 Hz, `n_fft` 1024, periodisches Hann, reflect-zentriert, Hop 441, Betrag ÷ √1024, 128 Slaney-Mel 30 Hz–11 kHz ohne Flächennorm, `ln(1+1000x)`; Paritäts-Fixture gegen echtes torchaudio, max. Abweichung 1,8·10⁻⁴), 1500-Frame-Chunks mit 6-Frame-Rand (`keep_first`), „minimal“-Postprocessor; danach eigene Raster-Ableitung: Lücken füllen/Ausreißer verwerfen, metrische Ebene über Downbeat-Kontrast (3/4 vs. 6/8, 4/4 vs. 8 → Achtel ausdünnen; regionale Doppel-/Halbtempo-Läufe normalisieren, D40), Taktart 3 oder 4 (4/4 außer 3/4 klar besser), Tempo-Segmente über Takt-Tempi (> 4,5 %, ≥ 2 Takte, Grenze per Residuum auf ±2 Takte verschoben), konstanter Fit je Segment mit Ganz-/Halb-BPM-Snap, anschließend dieselbe RMS-Phasenfeinjustierung wie DSP (`refine_grid_phases`). Inferenz im `spawn_blocking`-Thread, Abbruch innerhalb eines Chunks per `RunOptions::terminate`. `GridAnalysis.method` (`dsp`/`small0`/`final0`); Grid-Cache je Verfahren (`<hash>-v4.json` unverändert für DSP, `<hash>-ml-<variante>-v1.json`), Struktur-Cache mit Grid-Fingerabdruck (`<hash>-structure-<fp>-v4.json`). Die IPC-Oberfläche (`ml_status`, `ml_model_install`, `ml_model_install_cancel`, `ml_model_remove`) ist mit und ohne Feature identisch (Bindings driften nicht); ohne `ml` liefert `ml_status.supported = false`, Installation → `mlUnavailable`. ✎ S14c: Cargo-Feature `ml` ist jetzt standardmäßig aktiv (`default = ["ml"]` in `lwh` und `lwh-core`, per `--no-default-features` abwählbar; `ml_status.supported = true` im Standard-Build); Laufzeit-Defaults (`mlAnalysisEnabled` aus, On-Demand-Download statt Bundling) bleiben unverändert. | Messung (S14): auf dem synthetischen Set behebt ML alle 3 Oktavfehler und den 2/4-Fehler der DSP-Basis (Beat-F 0,89 → 0,97), auf den echten Beats trifft `final0` das vom Nutzer bestätigte DSP-Raster exakt bzw. das Intro-Tempo genauer (85 statt 84 BPM); `small0` setzte bei „dizzy“ die Taktanfänge um 2 Schläge versetzt. Kosten: 3–6 s statt 0,5 s je 2-min-Beat und ~0,8–1 GB Spitzen-RAM während der Inferenz – daher optional, Standard aus, Wahl beim Nutzer. Strukturmodelle: keins lizenz-/ONNX-/budgettauglich (s. S14). | S14 |
| D56 | **Build-/Check-Optimierung (S14b):** (1) Dev/Test-Optimierung selektiv: `[profile.dev.package.lwh-core]` explizit `opt-level = 2` (der Wildcard `[profile.dev.package."*"]` deckte Workspace-Mitglieder **nicht** ab – `lwh-core` lief in Dev/Tests mit opt-level 0, per `rustc -v` belegt) plus Audio-/DSP-/Decode-Crates (symphonia inkl. aller Sub-Crates, rubato, rustfft/realfft, num-complex, audioadapter*, blake3, hound, cpal, opusic-sys); alle übrigen Deps opt-level 0. Test-Profil erbt die Dev-Overrides (geprüft). Release-Profil unverändert (`lto = "thin"`, `codegen-units = 1`, `strip = true`); neu `[profile.release-fast]` (`inherits = "release"`, `lto = false`, `codegen-units = 16`) nur für lokale Cargo-Smoke-/Benchmark-Läufe. `src-tauri`-Lib nur noch `crate-type = ["rlib"]` (Desktop; `staticlib`/`cdylib` des Templates verdreifachten Compile/Link). `ort` ist **keine** Dev-Dependency von `lwh-core` mehr (kein Test importiert sie direkt; baute sonst bei jedem Default-`cargo test` ONNX Runtime mit). (2) Feature-Isolation: `pnpm test:rust:ml` baut mit `--target-dir target/ml`; ML-Release-Builds lokal mit absolutem `CARGO_TARGET_DIR` auf `target/ml` (relativ löst die Tauri-CLI es unter `src-tauri/` auf). (3) Frontend: `MockBackend` + Demo-Daten per dynamischem Import (B18 erledigt; `createBackend` async, `openDemoProject` lädt Demo/Mock erst bei Bedarf, `applySettingsPatch` nach `lib/backend/defaults.ts`, Peak-Synthese nach `lib/audio/fallback-peaks.ts`, kein Mock-Re-Export mehr in der Barrel-Datei); Vendor-Chunks per Rolldown-`codeSplitting`-Gruppen (react/editor/ui/tauri), `chunkSizeWarningLimit` 1280 → 1150 (durch den lazy `pdf-export`-Chunk bestimmt; App-Chunk jetzt 424 kB); Vitest-`pool: 'vmThreads'`. (4) `pnpm check` = `scripts/check.mjs`: Frontend- und Rust-Lane parallel, pro Schritt gepufferte Ausgabe (Fehler sofort vollständig), Cargo-Jobs/Vitest-Worker in den Lanes auf halbe Kernzahl gedeckelt, OOM-Todesfälle (Signatur im Output) werden einmal solo wiederholt; gleiche Gates wie §0.5. Deterministische Caches in `.cache/` (gitignored, CI per `actions/cache`): ESLint `--cache --cache-strategy content`, Prettier `--cache`, `tsc` `incremental` + `tsBuildInfoFile`. (5) CI: `rust-ml` als eigener paralleler Job mit eigenem `Swatinem/rust-cache`-Key (`ml`, inkl. ort-Download im gecachten `target/`); der `rust`-Job macht nur noch Default-Features + Bindings-Check. ✎ S14c: (2) und (5) vereinfacht: `test:rust:ml`/`target/ml`-Sonderweg und paralleler `rust-ml`-Job entfallen, da `ml` im Default aktiv ist; stattdessen prüft `check:rust:no-ml` (bzw. ein Schritt am Ende des `rust`-Jobs) `--no-default-features` schlank per `cargo check` ohne Target-Cache-Verdrängung. | Gemessen (Details S14b): `lwh_core`-Tests 14,5–18,9 s → 0,84 s allein durch `opt-level = 2` für `lwh-core` selbst (kein Testcode geändert); `pnpm check` warm ~51 s seriell → 9,2 s; Feature-Wechsel ohne Rebuild-Müll; Main-Chunk ohne Mock/Demo. Linker (`rust-lld`) und `cargo nextest` bewusst verworfen (s. S14b). | S14b |

---

## 2. Zielarchitektur

### 2.1 Überblick

```text
┌──────────────────────────── Frontend (React 19 · TypeScript · Vite) ────────────────────────────┐
│ features/  welcome · timeline · transport · editor · karaoke · inspector · settings · updater   │
│ store/     project · playback (AudioClock) · ui · history (Undo)                                 │
│ lib/backend  Interface ──► TauriBackend (typisierte IPC)  |  MockBackend (Browser-Demo, Tests)   │
└──────────────────────────────────────────────┬──────────────────────────────────────────────────┘
                                               │ Commands (invoke) · Channels (Streams) · Events
┌──────────────────────────────────────────────▼──────────────────────────────────────────────────┐
│ src-tauri (App-Shell, Rust)                                                                      │
│ commands/ · audio/engine (cpal: Wiedergabe, Metronom, Einzähler, Aufnahme) · ai/ (reqwest,       │
│ keyring) · storage/ (AppPaths, Settings, Recents, Recovery) · Fenster/Menü-Hooks · Updater        │
└──────────────────────────────────────────────┬──────────────────────────────────────────────────┘
                                               │ Rust-API
┌──────────────────────────────────────────────▼──────────────────────────────────────────────────┐
│ crates/lwh-core (reine Logik, ohne Tauri, voll testbar, CLI-Beispiele)                           │
│ audio/ decode · resample · peaks · hash      analysis/ stft · onset · tempo · beats · meter ·    │
│ structure · vocal_space · key                phonetics/ tokenize · g2p · lexicon · syllables ·    │
│ rhyme                                        project/ Schema · Migration   timing/   export/      │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Repository-Struktur (Ziel)

```text
/                                 Repo-Root (= LWH)
├── .github/workflows/            ci.yml (S01) · release.yml (S15)
├── crates/lwh-core/              src/{audio,analysis,phonetics,project,timing,export}/ · examples/analyze.rs · tests/fixtures/
├── src-tauri/                    src/{commands,audio,ai,storage}/ · capabilities/ · icons/ · resources/ · tauri.conf.json
├── src/                          app/ · components/ui/ · features/<feature>/ · lib/{backend,shortcuts,timing,format}/
│                                 store/ · i18n/locales/{de,en}.json · styles/{tokens.css,…} · assets/fonts/
├── tools/                        fixtures/ (ffmpeg-Generator) · lexicon/ (Lexikon-Build, Quellen als TSV)
├── design/                       icon/ (Master-Icon, S15)
├── docs/                         ARCHITECTURE.md · RELEASING.md · USER_GUIDE.de.md · USER_GUIDE.en.md · THIRD_PARTY_NOTICES.md
├── e2e/                          Playwright gegen den Browser-Demo-Modus (optional)
├── AGENTS.md · CLAUDE.md · README.md · CHANGELOG.md
├── lwh_konzept_architektur.md · lwh_umsetzungsplan.md
└── Cargo.toml (Workspace) · package.json · pnpm-lock.yaml · rust-toolchain.toml
```

### 2.3 Domänenmodell & Begriffe

```ts
type SongLanguage = 'de' | 'en';
type SectionKind = 'intro' | 'verse' | 'preChorus' | 'hook' | 'bridge' | 'drop' | 'outro';

interface Project {
  schemaVersion: 1;
  id: string;                                   // UUID
  meta: { title: string; artist?: string; songLanguage: SongLanguage;
          mood?: string; theme?: string; keywords: string[];
          createdAt: string; modifiedAt: string };
  audio: { path: string; relativePath?: string; fileName: string; hash: string;   // "blake3:…"
           durationSec: number; sampleRate: number; channels: number };
  grid: { bpm: number; beatsPerBar: number; beatUnit: 2 | 4 | 8;
          firstDownbeatSec: number; source: 'analysis' | 'manual'; locked: boolean } | null;
  sections: Section[];                          // lückenlose Partition (D10)
  notes: string;                                // Ideen-Notizen, nicht zeitgebunden
  orphanedLyrics: { fromSectionName: string; text: string; removedAt: string }[];
}

interface Section {
  id: string; kind: SectionKind; name: string;  // Name frei editierbar; kind steuert Farbe & Heuristik
  startBar: number;                             // 0-basiert (UI zeigt „Takt 1“)
  barCount: number;                             // ≥ 1
  barsPerLine: 0.5 | 1 | 2;                     // Standard 1 (D13)
  lyrics: string;                               // Zeilen mit \n; Leerzeile = Pausentakt
  timing: { line: number; startSec: number }[]; // manuelle Overrides (Tap-to-Sync, S08)
}
```

**Zeitrechnung** (Beat = Zählzeit der Taktart, `bpm` zählt Beats):
`beatSec = 60 / bpm` · `barSec = beatsPerBar × beatSec` · `sectionStartSec = firstDownbeatSec + startBar × barSec` · `lineStartSec(i) = override ?? sectionStartSec + i × barsPerLine × barSec`.

**Invarianten** (per Property-Tests abgesichert): `sections[0].startBar = 0`; `sections[i].startBar + sections[i].barCount = sections[i+1].startBar`; letzte Sektion endet am letzten (ggf. angebrochenen) Takt; Zeilenzeiten monoton; Overrides liegen innerhalb ihrer Sektion.

| UI (DE) | UI (EN) | Code | Bedeutung |
|---|---|---|---|
| Takt | Bar | `bar` | Taktlänge laut Raster |
| Schlag | Beat | `beat` | Zählzeit |
| Raster | Grid | `grid` | BPM + Taktart + erster Downbeat |
| Vorlauf | Pre-roll | `preRoll` | Audio vor dem ersten Downbeat |
| Sektion | Section | `section` | Intro, Strophe, Pre-Chorus, Hook, Bridge, Drop, Outro |
| Strophe | Verse | `verse` | Sektionstyp |
| Pausentakt | Rest bar | `restBar` | Leerzeile im Editor |
| Zeilen pro Takt | Lines per bar | `barsPerLine` | ½ · 1 · 2 Takte je Zeile |
| Flow-Dichte | Flow density | `syllableDensity` | Silben pro Schlag |
| Vocal-Space | Vocal space | `vocalSpace` | Platz für Gesang (0…1) |
| Einzähler | Count-in | `countIn` | Klicks vor dem Start |
| Bühnenfenster | Stage window | `stage` | Karaoke-Vollbild, eigenes Fenster |
| Timing-Override | Timing override | `timingOverride` | manuell gesetzter Zeilenstart |
| Reimgruppe | Rhyme group | `rhymeGroup` | zusammengehörige Reime (Farbe + Buchstabe) |
| Take | Take | `take` | Scratch-Aufnahme (S13) |

### 2.4 IPC-Schnittstelle (Skizze – Namen sind Vorschläge, Bindings generiert)

| Bereich | Commands | Streams / Events | Schritt |
|---|---|---|---|
| App | `app_info` | – | S01/S02 |
| Einstellungen | `settings_get`, `settings_update` | `settings://changed` | S02 |
| Audio | `audio_import(path, progress)`, `audio_peaks(level)` (Binärantwort), `audio_devices`, `audio_set_device` | Import-Fortschritt (Channel), `audio://device-changed` | S03 |
| Wiedergabe | `playback_play`, `_pause`, `_seek`, `_set_loop`, `_set_volume`, `_subscribe(channel)` | `PlaybackStatus` (~30 Hz) | S03 |
| Analyse | `analysis_grid`, `analysis_structure`, `analysis_cancel` | Fortschritt (Channel) | S05/S06 |
| Präzise Analyse (ML, optional) | `ml_status`, `ml_model_install(variant, progress)`, `ml_model_install_cancel`, `ml_model_remove` | Download-Fortschritt (Channel) | S14 |
| Engine | `engine_set_grid`, `engine_set_metronome`, `engine_set_count_in` | – | S05/S08 |
| Projekt | `project_save`, `project_open`, `recovery_list`, `recent_list` | – | S09 |
| Export | `export_text(format, options)` | – | S09 |
| Phonetik | `phonetics_analyze_lines`, `phonetics_word`, `rhymes_find`, `synonyms_find`, `user_lexicon_*` | – | S07/S10/S11 |
| KI | `ai_providers_*`, `ai_set_key`, `ai_list_models`, `ai_run(task, channel)`, `ai_cancel` | `AiEvent`-Stream | S12 |
| Aufnahme | `recording_devices`, `recording_set_device`, `recording_monitor_start/stop`, `recording_status`, `recording_start(mode, count_in_bars)`, `recording_stop(takes_dir)`, `recording_cancel`, `takes_dir`, `takes_set_mix`, `take_peaks`, `take_delete_file`, `takes_move_files` | – (Pegel per Polling ~10 Hz) | S13 |
| Updates | Updater-Plugin + `releases_changelog` | – | S15 |

Fehler gehen als `{ code, message, details? }` mit stabilen Codes ans Frontend und werden dort übersetzt (`errors.<code>`).

### 2.5 Leistungsbudgets (Release-Build, aktueller Mittelklasse-Rechner)

| Messgröße | Budget |
|---|---|
| Kaltstart bis bedienbar | < 1,5 s |
| Import 4-min-MP3 inkl. Peaks | < 2 s |
| Raster-Analyse (4 min) | < 3 s |
| Struktur-Analyse (4 min) | < 5 s |
| Playhead, Karaoke, Metronom-Anzeige | 60 fps, keine React-Renders pro Frame |
| Tastendruck → Paint im Editor | < 16 ms (Analysen asynchron) |
| Phonetik für 100 Zeilen (Cache warm) | < 20 ms |
| Arbeitsspeicher mit 5-min-Track | < 400 MB |
| CPU im Leerlauf | ≈ 0 % (keine Dauerschleifen) |
| Installer (ohne ML) | < 40 MB |
| ✎ S14: Präzise Analyse (optional, `ml`) | kein festes Budget – gemessen: 2-min-Beat 1,8–2,2 s (`small0`) bzw. 2,5–3,1 s (`final0`), Spitzen-RAM +0,7–0,9 GB nur während der Inferenz; Exe +22,8 MB |

### 2.6 Sicherheit & Datenschutz

- Tauri-Capabilities nach Least Privilege; Dateizugriff nur über eigene Rust-Commands mit Pfaden aus Dialog, Drag & Drop oder „Zuletzt geöffnet“ – kein breites `fs`-Scope, Asset-Protokoll aus.
- Strikte CSP; keine Remote-Skripte oder -Fonts; KI- und Update-Anfragen laufen in Rust, nicht im Webview.
- Secrets im OS-Schlüsselbund; nie in Logs, Projektdateien, Fehlermeldungen oder Frontend-State.
- Updater-Signaturprüfung aktiv; der private Signaturschlüssel liegt nie im Repo.
- Externe Links nur `https` über das Opener-Plugin.
- Projektdateien sind Nutzerdaten: atomar schreiben, nie ungefragt überschreiben; die Original-Audiodatei wird nie verändert (Konzept 2.1).

### 2.7 Teststrategie

- **Rust (lwh-core):** Unit-Tests mit synthetischen Signalen (DSP), kleinen generierten Fixtures (Dekodierung), Wortlisten (Phonetik), Golden Files (Export), Round-Trip/Migration (Schema), `proptest` für Invarianten. Analyse-CLI für Messungen an echten Dateien.
- **Frontend:** Vitest für reine Logik (Timing, Viewport, Stores, Undo), Testing Library für Interaktionen, fast-check für Invarianten, i18n-Schlüsselparität, Token-Kontraste.
- **UI Ende-zu-Ende (empfohlen ab S04):** Playwright gegen den Browser-Demo-Modus mit `MockBackend`, inklusive Screenshots (hell/dunkel × DE/EN). Kann das Werkzeug Bilder lesen, Screenshots ansehen und bewerten.
- **Manuelle Smoke-Tests** je Schritt, im Erledigt-Block notiert.
- **Echte Beats** nur lokal vom Nutzer (nie committen); Ergebnisse im Erledigt-Block dokumentieren.

---

## 3. Design-System

Grundlage: Apple Human Interface Guidelines (lokal als Skill `/apple-design`, Dateien unter `~/.claude/skills/apple-design/references/hig/`) und Emil Kowalskis Design-Engineering-Prinzipien (Skill `/emil-design-eng`, `~/.claude/skills/emil-design-eng/SKILL.md`). Zitierte Dateinamen beziehen sich auf diese Quellen. Der Plan fasst die verbindlichen Regeln hier zusammen, damit auch KIs ohne diese Skills danach arbeiten können.

### 3.1 Design-These & Signatur

- **These:** *„Ein Lyric-Sheet, das den Takt kennt.“* LWH fühlt sich an wie ein ruhiger Schreibtisch im Studio: Takte strukturieren das Blatt, **Königsblau-Tinte** markiert, wo du gerade bist, **Textmarker** zeigen die Reime.
- **Signatur-Element:** Reim-Highlighting im Textmarker-Stil auf einem Lyric-Sheet mit Taktnummern-Gutter und Reimschema-Buchstaben (A/B/C). Abgeleitet aus der Praxis von Rappern, Reime im Notizbuch mit Textmarkern zu markieren. Die visuelle Kühnheit wird **nur hier** ausgegeben, alles andere bleibt ruhig.
- **Chrome bleibt nativ und leise:** Systemschrift, native Fenster und Menüs, neutrale Flächen. Farbe lebt in der Inhaltsebene (Sektionen, Reime) – `branding.md`: Akzentfarbe sparsam, Marke in die Inhaltsebene verlagern, Branding tritt hinter den Inhalt zurück.
- **Bewusst vermieden:** die drei typischen KI-Templates (Creme + kontrastreiche Serifenschrift + Terrakotta; Fast-Schwarz mit *einem* Neon-Akzent; Hairline-Broadsheet ohne Radien), Logo-Wiederholungen, Splash-Branding.

### 3.2 Plattform-Grundsätze (HIG, übersetzt für Tauri)

- **Menüleiste:** jeder Befehl im nativen Menü; Standardmenüs in Standardreihenfolge (macOS: App · Ablage · Bearbeiten · Ansicht · Wiedergabe · Struktur · Fenster · Hilfe); nicht verfügbare Einträge **deaktivieren statt ausblenden**; Fenster-Menü mit Minimieren/Zoomen auch bei nur einem Fenster; Standard-Shortcuts nie umdeuten (`the-menu-bar.md`, `keyboards.md`).
- **Fenster:** native Rahmen und Fensterknöpfe (macOS: Overlay-Titelleiste mit Ampel; Windows/Linux: native Dekoration), frei skalierbar, Vollbild über die Systemfunktion (`windows.md`, `going-full-screen.md`). Fenstertitel = Projektname, nicht der App-Name (`toolbars.md › Titles`); unter Windows/Linux üblich „Projekt – LWH“.
- **Keine kritischen Bedienelemente am unteren Fensterrand** – der Transport sitzt oben unter der Timeline (`layout.md › Desktop`).
- **Sidebars:** ausblendbar, höchstens zwei Ebenen, keine kritischen Aktionen unten, bei schmalem Fenster automatisch einklappen (`sidebars.md`).
- **Toolbar:** höchstens drei Gruppen, genau eine hervorgehobene Primäraktion, jede Toolbar-Aktion auch im Menü, keine Einstellungen in der Toolbar (`toolbars.md`, `settings.md`).
- **Einstellungen:** eigenes Fenster, ⌘/Strg + , ; macOS im App-Menü, Windows/Linux unter Datei; feste Tab-Leiste mit sichtbar aktivem Bereich; Fenstertitel = aktiver Bereich; zuletzt genutzter Bereich wird wiederhergestellt; Minimieren/Maximieren deaktiviert; wenige Optionen (`settings.md`).
- **Erscheinungsbild:** folgt dem System, keine App-eigene Umschaltung; Bühnenfenster dauerhaft dunkel (`dark-mode.md`).
- **Undo/Redo:** im Bearbeiten-Menü mit benannter Aktion („Rückgängig: Sektion teilen“), unbegrenzt seit Öffnen/Speichern, Ergebnis sichtbar machen (hinscrollen, kurz hervorheben) (`undo-and-redo.md`).
- **Feedback im Interface statt Alerts;** Alerts nur bei Datenverlust-Risiko, nie beim Start, nie Standard-OK bei destruktiven Aktionen (`feedback.md`, `alerts.md`).
- **Laden:** sofort etwas zeigen (Skeleton-Wellenform), weiterarbeiten lassen, Fortschritt bestimmt, wenn möglich (`loading.md`).
- **Audio:** Systemlautstärke regiert, der App-Regler ist relativ; Ausgabegerät wählbar; Gerät entfernt → Wiedergabe pausiert; nie Autoplay (`playing-audio.md`, `accessibility.md`).
- **Materialien:** Transparenz/Blur nur in der funktionalen Ebene (Sidebar, Toolbar), nie im Inhalt; echte Systemmaterialien bevorzugen (`window-vibrancy`: macOS-Sidebar-Material, Windows-11-Mica) statt CSS-Imitation; wenige, kleine Glasflächen; Reduce Transparency respektieren – WebKit (macOS/Linux) kennt `prefers-reduced-transparency` nicht, daher nativ auslesen (`liquid-glass.md › Tauri and Electron`, `materials.md`).
- **Generative KI:** KI-Nutzung kennzeichnen, der Nutzer behält die Kontrolle (nichts automatisch einfügen), Datenflüsse offenlegen, ohne KI voll nutzbar, konkrete Fortschrittstexte, mehrere Alternativen, leicht verwerfen/neu generieren, keine urheberrechtlich geschützten Texte reproduzieren (`generative-ai.md`).
- **Onboarding:** keine modale Tour; durch Nutzung lehren, kontextuelle Hinweise (`onboarding.md`).

### 3.3 Layout

Hauptfenster, reguläre Breite (≥ 1280 px):

```text
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ ● ● ●  Midnight Drive ▾        92 BPM · 4/4 · DE · a-Moll           ⟳ Analyse   ⬆ Export │ Toolbar 44 px (Drag-Region)
├────────────────────────────────────────────────────────────────────────────────────────┤
│ Vorlauf│1       5       9       13      17      21      25      29      33          ⊖ ⊕ │ Lineal (Takte)
│        │ Intro  │ Strophe 1 · 16                 │ Hook · 8       │ Strophe 2 · 16      │ Sektionsspur
│ ▁▂▃▁▂▃▅▇▆▅▃▂▁▂▃▅▇██▇▅▃▂▁▂▃▅▇█▇▆▅▃▂│▁▂▃▅▆▇█▇▆▅▃▂▁▂▃▅▇▆▅▃▂▁▂▃▅▇█▇▅▃▂▁▂▃▅▆▇█▇▆▅▃▂▁▂▃▅▇▆▅ │ Wellenform + Raster + Playhead
│ ░░░░▒▒▒▒▓▓▓▓▒▒░░░░▒▒▓▓▓▓▓▓▒▒░░░░░▒▒▒▓▓▓▒▒░░                                             │ Vocal-Space-Streifen
├────────────────────────────────────────────────────────────────────────────────────────┤
│ ⏮  ▶  ⏭    0:42,31 / 3:12    Takt 13 · 2   ● ○ ○ ○    ⟲ Loop   ♩ Klick   Einzähler   🔈━━ │ Transport 44 px
├───────────────┬────────────────────────────────────────────────────────┬───────────────┤
│ STRUKTUR      │ ● Strophe 1                      16 Takte · 0:21–1:03  │Vorschau Reime KI│
│ ● Intro     8 │   1  Nachts in der Stadt, das Licht ist kalt      11  A │               │
│ ● Strophe 1 16│   2  ich lauf allein, kein Plan, kein Halt        10  A │  Strophe 1    │
│ ● Hook      8 │   3  …                                             9  B │  Takt 5 / 16  │
│ ● Strophe 2 16│                                                         │  ● ○ ○ ○      │
│ ● Hook      8 │ ● Hook                            8 Takte · 1:03–1:24  │  kein Plan…   │
│ ● Outro     8 │   1  …                                                  │  NACHTS IN    │
│ ───────────── │                                                         │  DER STADT…   │
│ NOTIZEN       │                                                         │               │
└───────────────┴─────────────────────────────────────────────────────────┴───────────────┘
  Sidebar 220 px (180–320)   Editor (flexibel, ≥ 480 px)                     Inspector 320 px (280–480)
```

- Kompakt (< 1180 px): Inspector wird ein ein-/ausblendbares Panel über dem Editor; < 1000 px: Sidebar klappt automatisch ein. Funktionen bleiben gleich, nur die Sichtbarkeit ändert sich (`layout.md › Size classes`).
- Mindestfenstergröße 960 × 640. Timeline-Höhe per Splitter (120–360 px). Panelgrößen und Sichtbarkeit werden gespeichert.
- Willkommensbildschirm (kein Projekt offen): zentrierter, ruhiger Bereich mit Primäraktion „Beat importieren…“, „Projekt öffnen…“, Liste „Zuletzt geöffnet“, Formathinweis; das ganze Fenster ist Drop-Ziel.

### 3.4 Farben

Tokens als CSS-Variablen `--lwh-*` (in Tailwind-Theme und shadcn-Variablen gemappt). Der Markenakzent heißt im Code **`ink`** (Königsblau-Tinte), damit er nicht mit shadcns `--accent` (= Hover-Fläche) kollidiert.

| Token | Rolle | Dunkel | Hell |
|---|---|---|---|
| `--lwh-bg-window` | Fensterhintergrund, Toolbar | `#141316` | `#F2F2EF` |
| `--lwh-bg-sidebar` | Sidebar, Inspector | `#18171B` | `#EAEAE6` |
| `--lwh-bg-surface` | Editor-Blatt, Timeline | `#1C1B1F` | `#FFFFFF` |
| `--lwh-bg-raised` | Eingabefelder, Karten | `#25242A` | `#FFFFFF` |
| `--lwh-bg-overlay` | Popover, Menüs, Dialoge | `#2D2C33` | `#FFFFFF` (+ Schatten) |
| `--lwh-border` | dekorative Trennlinien | `#3A3840` | `#D6D5D0` |
| `--lwh-border-strong` | Rahmen von Eingabefeldern/Controls | `#7A7782` | `#86848B` ✎ S02 (war `#8C8A91`: nur 2,83:1 auf `bg-sidebar`) |
| `--lwh-text-1` | Primärtext | `#EDEBE7` | `#1C1B1F` |
| `--lwh-text-2` | Sekundärtext, Taktnummern | `#B4B1AB` | `#57555C` |
| `--lwh-text-3` | Tertiär, Platzhalter | `#9A978F` | `#646269` |
| `--lwh-ink` | Akzent: Fokus, Auswahl, Playhead, Links | `#8A9DFF` | `#3047C9` |
| `--lwh-ink-strong` | Fläche des Primärbuttons | `#4F63E0` | `#3047C9` |
| `--lwh-on-ink` | Text auf Primärbutton | `#FFFFFF` | `#FFFFFF` |
| `--lwh-danger` | Fehler, destruktiv | `#FF8A80` | `#C42B2B` |
| `--lwh-warning` | Warnung (immer mit Icon + Text) | `#F5BC57` | `#8F5A00` |
| `--lwh-success` | Erfolg | `#5FD49C` | `#1D7348` |

**Gemessene Kontraste (WCAG, berechnet):** text-1 ≥ 11,6:1 auf allen Flächen · text-2 ≥ 6,0:1 · text-3 ≥ 4,7:1 · ink als Text ≥ 5,4:1 · Weiß auf ink-strong 5,0:1 (dunkel) / 7,3:1 (hell) · Signalfarben ≥ 4,6:1 · border-strong ≥ 3,0:1 gegen angrenzende Flächen · Textauswahl (ink 35 % dunkel / 22 % hell) mit text-1 ≥ 7,4:1. Die Werte werden in S02 durch einen automatisierten Test abgesichert.

**Sektionsfarben** (Inhaltsebene; immer zusammen mit Text-Label):

| Typ | DE / EN | Dunkel | Hell |
|---|---|---|---|
| `intro` | Intro | `#A8A196` | `#6E675B` |
| `verse` | Strophe / Verse | `#4AA8D8` | `#1E6F9E` |
| `preChorus` | Pre-Chorus | `#9CC94A` | `#557A17` |
| `hook` | Hook | `#F0B429` | `#A06C00` |
| `bridge` | Bridge | `#E57BC1` | `#B0408A` |
| `drop` | Drop | `#F07470` | `#C2413E` |
| `outro` | Outro | `#7DA98A` | `#4A7A58` |

Anwendung: Blockfläche = Sektionsfarbe mit 22 % (dunkel) bzw. 16 % (hell) Deckkraft, 3-px-Oberkante in voller Farbe, Label in text-1 (≥ 8,8:1). Volle Farben ≥ 6,0:1 gegen die dunkle Fläche bzw. ≥ 4,5:1 gegen Weiß. Die Sektionsfarbe „Strophe“ ist bewusst Cyan statt Blau, damit sie nicht mit `ink` verwechselt wird.

**Textmarker (Reimgruppen, Signatur):** Vergabe in dieser Reihenfolge (ähnlichste Paare kommen zuletzt):

| # | Name | Farbe |
|---|---|---|
| 1 | Gelb | `#FFE14D` |
| 2 | Blau | `#6CC4FF` |
| 3 | Rosa | `#FF8FC8` |
| 4 | Grün | `#7EE07A` |
| 5 | Orange | `#FFB061` |
| 6 | Violett | `#BE9BFF` |
| 7 | Türkis | `#5FE0D0` |
| 8 | Koralle | `#FF8A7A` |

- **Hell:** Unterlegung im Multiply-Modus mit 55 % Deckkraft, Text in text-1 → Kontrast ≥ 10,9:1.
- **Dunkel:** Text in der Markerfarbe plus 16 %-Unterlegung → Kontrast ≥ 5,6:1. (Reine Unterlegungen werden im Dunkeln matschig und schwer unterscheidbar.)
- Nie nur Farbe: zusätzlich Reimschema-Buchstabe im Gutter, Hover hebt die ganze Gruppe hervor. Mehr als 8 Gruppen → Unterstreichungsvarianten.

**Timeline:** Wellenform-Peaks text-3, RMS text-2, bereits gespielter Teil eine Stufe heller · Taktlinien `border` 1 px, Taktnummern text-2 (Mono 11 px) · Beatlinien `border` mit 50 % (erst ab ≥ 8 px Abstand) · Playhead `ink` 2 px mit kleinem Kopf · Loop-Bereich `ink` 14 % mit 1-px-Kanten · Vocal-Space-Streifen als neutrale Helligkeitsrampe (text-1 mit 8–50 %), Bedeutung im Tooltip in Worten.

**Bühnenfenster (immer dunkel):** Hintergrund `#0E0D10` · noch zu singender Text `#F7F5F0` (17,8:1 – das Wichtigste ist am hellsten) · bereits gesungen `#8A9DFF` (7,7:1) · nächste Zeilen `#8E8B85` (5,7:1) · vorige Zeile `#6E6B66` (3,65:1, nur große Schrift).

**Fokus:** 2-px-Outline in `ink`, 2 px Abstand, Radius folgt dem Element, nur bei `:focus-visible`.

### 3.5 Typografie

- **UI (Chrome):** Systemschrift – `-apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", system-ui, Ubuntu, Cantarell, "Noto Sans", sans-serif` → SF Pro auf macOS, Segoe UI Variable auf Windows 11 (`typography.md`, `branding.md`: Systemschrift für Navigation und Controls).
- **Lyrics (Inhalt):** **Atkinson Hyperlegible Next** (OFL, Braille Institute). Begründung: Lyrics werden beim Performen aus Distanz und aus dem Augenwinkel gelesen; eindeutige Glyphen (I/l/1, O/0) verhindern Verleser in der Booth. Der Charakter liegt im Inhalt, nicht im Chrome.
- **Zahlen/Daten:** **Atkinson Hyperlegible Mono** (OFL) mit tabellarischen Ziffern für Timecode, BPM, Taktnummern, Silbenzahlen.
- Fonts lokal gebündelt (woff2, kein CDN); für den PDF-Export zusätzlich TTF.
- **Skala** (Basis über `data-platform`: macOS 13 px, Windows/Linux 14 px):

| Stil | macOS | Win/Linux | Gewicht | Verwendung |
|---|---|---|---|---|
| Caption | 11 | 12 | Regular | Lineal, Hilfstexte |
| Footnote | 12 | 12 | Regular | Metadaten, Tooltips |
| Body | 13 | 14 | Regular | Controls, Listen |
| Headline | 13 | 14 | Semibold | Panel-Titel, Sektionsnamen |
| Title 3 | 15 | 16 | Semibold | Dialogtitel |
| Title 2 | 17 | 18 | Semibold | Willkommensbildschirm |
| Title 1 | 22 | 24 | Semibold | selten (Leere Zustände) |
| Lyrics | 17 (einstellbar 14–32) | 17 | Regular, aktive Zeile Medium | Editor |
| Bühne, aktuelle Zeile | `clamp(36px, 5vw, 88px)` | gleich | Semibold | Karaoke |

- Minimum 11 px überall (HIG-Minimum macOS 10 pt). Keine Light/Thin-Schnitte. Zeilenhöhe UI 1,35, Lyrics 1,65 (Platz für Marker).
- Deutsche Typografie in UI-Texten: „…“-Anführungszeichen, echtes Auslassungszeichen „…“, geschütztes Leerzeichen zwischen Zahl und Einheit („16 Takte“), Dezimalkomma über `Intl.NumberFormat` („92,5 BPM“, „0:42,31“).

### 3.6 Abstände, Radien, Größen

- 4-px-Raster: 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40.
- Radien: Controls 6 px, Panels/Popover 10 px, Dialoge 14 px; verschachtelte Radien konzentrisch (innen = außen − Abstand).
- Controls: Standardhöhe 28 px, Trefferfläche mindestens 20 × 20 px; Icon-Buttons 28 × 28 px mit ≥ 8 px Abstand (`accessibility.md`: Desktop Standard 28 pt, Minimum 20 pt).
- Icons: lucide-react, 16 px bei 13–14-px-Text, Strichstärke 1,75 (gewichtsgleich zum Text); eine einzige Icon-Familie.
- Toolbar 44 px · Transport 44 px · Timeline 168 px (Standard) · Sidebar 220 px · Inspector 320 px.
- Schatten nur für schwebende Ebenen (Popover, Dialog, Menü); im Dunkelmodus stattdessen hellere Fläche + 1-px-Rand.

### 3.7 Bewegung (Emil Kowalski, abgeglichen mit `motion.md`)

```css
--lwh-ease-out: cubic-bezier(0.23, 1, 0.32, 1);      /* Ein-/Ausblenden, Feedback */
--lwh-ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);  /* Bewegung auf dem Bildschirm */
--lwh-ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);   /* Panels, Sheets */
--lwh-dur-press: 120ms;   --lwh-dur-tooltip: 150ms;  --lwh-dur-popover: 180ms;
--lwh-dur-dialog: 220ms;  --lwh-dur-exit: 140ms;     --lwh-dur-scroll: 280ms;
```

1. **Erst fragen, wie oft man es sieht.** Tastatur-ausgelöste Aktionen (Play/Pause, Panel-Toggles, Befehle, Menüs per Tastatur) → **keine Animation**. Häufiges (Hover, Listen-Navigation, Panels ein/aus) → keine oder minimal. Gelegentliches (Dialoge, Popover, Toasts) → Standard. Seltenes (Erststart-Hinweise) → darf Charme haben.
2. Jede Animation hat einen Zweck: räumliche Konsistenz, Zustandsanzeige, Feedback oder das Vermeiden harter Sprünge.
3. **Easing:** Ein-/Austritt `ease-out`; Bewegung auf dem Bildschirm `ease-in-out`; Hover/Farbe `ease`; konstante Bewegung (Karaoke-Wipe, Fortschritt) `linear`; **nie `ease-in`**.
4. **Dauer:** UI-Animationen < 300 ms; Exit schneller als Entry.
5. **Nur `transform` und `opacity`** animieren (Ausnahmen: `color`/`background-color` bei Hover, `clip-path` für Karaoke-Wipe und Marker-Reveal an einzelnen Elementen); nie `transition: all`; `will-change` nur während laufender Animation.
6. **Buttons:** `:active { transform: scale(0.97) }` (120 ms). Nie aus `scale(0)` starten – Einblenden ab `scale(0.96)` + `opacity: 0`.
7. **Popover/Dropdowns** skalieren vom Auslöser (`transform-origin: var(--radix-…-content-transform-origin)`); Dialoge bleiben zentriert.
8. **Tooltips:** Verzögerung beim ersten (≈ 500 ms), danach sofort und ohne Animation (Radix `delayDuration`/`skipDelayDuration`).
9. Unterbrechbare UI mit CSS-Transitions statt Keyframes; Einblenden via `@starting-style` (Support in WebView2, WKWebView und WebKitGTK prüfen, sonst `data-mounted`-Fallback).
10. Hover-Effekte nur unter `@media (hover: hover) and (pointer: fine)`.
11. **Zeitgetriebene Darstellung** (Playhead, Mitlaufen der Wellenform, Karaoke-Wipe, Metronom-Punkte) läuft über **einen** zentralen `requestAnimationFrame`-Loop mit direkten DOM-/Canvas-Schreibzugriffen – keine React-State-Updates pro Frame, keine CSS-Transitions. Der Loop pausiert, wenn nichts spielt oder das Fenster verborgen ist.
12. **`prefers-reduced-motion`:** Bewegung entfernen (Scroll springt, kein Slide/Scale), Opazitäts-Übergänge ≤ 150 ms bleiben; der Karaoke-Wipe bleibt (er ist Information), Auto-Scroll springt.

| Element | Verhalten |
|---|---|
| Dialog | opacity + scale 0,96 → 1, 220 ms `ease-out`; Exit 140 ms |
| Popover/Menü per Maus | opacity + scale 0,97 → 1, 180 ms `ease-out` vom Auslöser; per Tastatur geöffnet: sofort |
| Kontextmenü | sofort wie nativ, Exit 100 ms Fade |
| Toast (Sonner) | Sonner-Standard; Timer pausiert bei Hover und verborgenem Fenster |
| Panel ein/aus | sofort |
| Sektion im Editor anspringen | Scroll 280 ms `ease-in-out` (Reduced Motion: sofort) |
| Karaoke-Zeilenwechsel | `translateY` 280 ms `ease-in-out`; Wipe `linear` |
| Neue Reimgruppe | Marker-Reveal per `clip-path` von links nach rechts, 160 ms `ease-out`, einmal pro neuer Gruppe (Reduced Motion: 120 ms Fade); Umfärben sofort |
| Sektionsgrenze ziehen | folgt dem Zeiger 1:1, Einrasten sofort, Pointer Capture |
| Play/Pause-Icon | Wechsel sofort |

### 3.8 Komponenten, Interaktion & Tastenkürzel

- shadcn/ui (Radix) als Basis, vollständig auf LWH-Tokens umgestellt – keine shadcn-Standardoptik. Größen, Platzierung und Verhalten bleiben vertraut (`branding.md`: „Express your brand with familiar components“).
- Hover-, Pressed-, Focus-, Disabled-, Loading-, Empty- und Error-Zustände für alles Interaktive; passende Cursor (`ew-resize` an Grenzen, `grab`/`grabbing` beim Raster-Verschieben, `text` im Editor).
- Rechtsklick-Kontextmenüs in Timeline, Sektionsliste, Editor-Gutter und auf Wörtern – jede Aktion zusätzlich über Menü oder Tastatur erreichbar.
- **Pointer Events mit Pointer Capture** für alle Drag-Interaktionen; **keine HTML5-Drag-and-Drop-API** für interne Interaktionen (kollidiert unter Windows mit Tauris Datei-Drop).
- Leere Zustände laden zur nächsten Aktion ein („Beat hierher ziehen oder **Beat importieren…**“). Fehlermeldungen stehen nah am Problem, ohne Schuldzuweisung, mit Lösung.
- Toasts für Bestätigungen und Hintergrundereignisse; Alerts nur bei Datenverlust (ungesicherte Änderungen, Analyse überschreibt manuelle Änderungen).
- Shortcut-Anzeige auf macOS in der Modifier-Reihenfolge ⌃ ⌥ ⇧ ⌘ (`keyboards.md`).

**Tastenkürzel – Grundbelegung** (zentral in der Registry; Schritte dürfen ergänzen, Konflikte im Erledigt-Block begründen):

| Aktion | macOS | Windows/Linux | Schritt |
|---|---|---|---|
| Neues Projekt / Öffnen… | ⌘N / ⌘O | Strg+N / Strg+O | S09 |
| Sichern / Sichern unter… | ⌘S / ⇧⌘S | Strg+S / Strg+Umschalt+S | S09 |
| Beat importieren… | ⇧⌘I | Strg+Umschalt+I | S03 |
| Exportieren… | ⇧⌘E | Strg+Umschalt+E | S09 |
| Einstellungen… | ⌘, | Strg+, | S02 |
| Rückgängig / Wiederholen | ⌘Z / ⇧⌘Z | Strg+Z / Strg+Y (auch Strg+Umschalt+Z) | S05 |
| Suchen / Ersetzen | ⌘F / ⌥⌘F | Strg+F / Strg+H | S07 |
| Play/Pause | Leertaste (außerhalb von Text), ⌘↩ | Leertaste, Strg+Enter | S03/S04 |
| Loop an/aus · Sektion loopen | ⌘L · ⇧⌘L | Strg+L · Strg+Umschalt+L | S04/S06 |
| Metronom · Tap-Tempo | K · T (außerhalb von Text) | K · T | S05 |
| Takt zurück/vor | ⌥← / ⌥→ | Alt+← / Alt+→ | S05 |
| Sektion zurück/vor | ⌥⌘↑ / ⌥⌘↓ | Strg+Alt+↑ / Strg+Alt+↓ | S07 |
| Timeline zoomen | ⌥⌘= / ⌥⌘− | Strg+Alt+= / Strg+Alt+− | S04 |
| Lyrics-Schrift größer/kleiner/normal | ⌘= / ⌘− / ⌘0 | Strg+= / Strg+− / Strg+0 | S07 |
| Sidebar · Inspector ein/aus | ⌃⌘S · ⌥⌘I | Strg+B · Strg+Alt+I | S02 |
| Bühnenfenster | ⇧⌘K | Strg+Umschalt+K | S08 |
| Vollbild | ⌃⌘F | F11 | S02 |
| KI: nächste Zeile | ⌘J | Strg+J | S12 |
| Timing aufnehmen (im Sync-Modus) | J | J | S08 |
| Tastenkürzel-Übersicht | ⌘/ | Strg+/ | S02 |

### 3.9 Barrierefreiheit (Mindeststandard)

- **Kontrast:** Text ≤ 17 px ≥ 4,5:1; ab 18 px oder fett ≥ 3:1; UI-Grafiken und Fokus ≥ 3:1 – automatisiert getestet (`accessibility.md`).
- **Nie nur Farbe:** Sektionen mit Text-Label, Reime zusätzlich mit Schema-Buchstaben, Warnungen mit Icon und Text.
- **Volle Tastaturbedienung** (Tab-Reihenfolge = Lesereihenfolge), sichtbarer Fokusring, keine Fokusfallen; Fokus wird nie ungefragt verschoben (`focus-and-selection.md`).
- **Screenreader:** ARIA-Rollen und Labels für alle Icon-Buttons; Timeline als `role="slider"` mit `aria-valuetext` („Takt 13, 0:42 von 3:12“); Live-Region für Analyse-Fortschritt und Fehler; Canvas-Inhalte haben Tastatur-/Listen-Alternativen (Sektionsliste, BPM-Feld).
- **Textgröße:** Lyrics 14–32 px; Oberflächengröße 100–200 % (Einstellung + Webview-Zoom); Layout bleibt bei 200 % benutzbar.
- `prefers-reduced-motion`, `prefers-contrast: more` (stärkere Ränder, opake Flächen), Reduce Transparency (macOS/Linux nativ ausgelesen).
- Keine zeitgesteuert verschwindenden Pflichtinformationen; Audio startet nie von selbst.

### 3.10 Texte & Tonalität

- **Stimme:** wie eine erfahrene Studio-Kollegin – knapp, ermutigend, ohne Technik-Jargon. Musiker-Vokabular ist erlaubt (Takt, Hook, Flow), Technik-Vokabular nicht (Buffer, Channel, IPC).
- Buttons und Menüs mit Verben: „Beat importieren…“, „Sektion teilen“, „Projekt sichern“. Die Ellipse „…“ nur, wenn ein weiterer Dialog folgt. Gleiche Aktion = gleiches Wort im ganzen Ablauf.
- Deutsch: duzen, normale deutsche Rechtschreibung; plattformtypische Begriffe (macOS „Ablage“/„Sichern“, Windows/Linux „Datei“/„Speichern“). Englisch: Title Case für Buttons, Menüs, Titel (Apple-Konvention).
- Keine Possessivpronomen ohne Not („Projekte“, nicht „Deine Projekte“).
- Fehler = was passiert ist + was man tun kann. Beispiel: „LWH kann ‚beat.wma‘ nicht öffnen. Unterstützt werden MP3, WAV, FLAC, OGG, AAC/M4A, Opus und AIFF.“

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
- [ ] Wenn verfügbar: Review mit `/apple-design` und `/emil-design-eng` (bzw. deren Regeln unter `~/.claude/skills/`)

---

## 4. Konventionen & Umgebung

### 4.1 Entwicklungsumgebung (geprüft am 2026-12-09 auf dem Entwicklungsrechner)

| Werkzeug | Version / Hinweis |
|---|---|
| Betriebssystem | Windows 11 Pro (10.0.26200) |
| Git | 2.56.1 · systemweit `core.autocrlf=true`, `.gitattributes` erzwingt LF |
| Node.js | 26.14.0 |
| pnpm | 12.21.0 |
| Rust | 1.100.0 stable (`x86_64-pc-windows-msvc`), rustup 1.29.3 |
| MSVC | Visual Studio 2022 Community + Build Tools 2026 |
| WebView2 | 158 |
| CMake | 4.4.4 (für den libopus-Build) |
| ffmpeg | 9.1 (nur Test-Fixtures und optionaler Fallback, nie gebündelt) |
| Python | 3.14 (Hilfsskripte) |
| GitHub CLI | 2.106.1 (kein Remote konfiguriert) |

Jede KI prüft die Versionen zu Beginn erneut und notiert Abweichungen im Erledigt-Block. Tauri liegt zum Planungszeitpunkt bei 2.x (≥ 2.12), symphonia bei 0.6.x.

### 4.2 Code-Konventionen

**TypeScript**
- `strict` + `noUncheckedIndexedAccess`; kein `any` ohne Begründungskommentar; Pfad-Alias `@/`.
- Feature-Ordner `src/features/<feature>/`; Komponenten `PascalCase.tsx`, sonstige Dateien `kebab-case.ts`, Hooks `useX`, Stores `xStore`.
- Kein direkter Tauri-Import in Features – nur über `@/lib/backend` (D04).
- zustand mit Selektoren; hochfrequente Werte (Audio-Zeit) nie als React-State.
- Keine UI-Strings im Code (ESLint `i18next/no-literal-string`).

**Rust**
- Edition 2024; `thiserror` in lwh-core, `anyhow` nur an Binärgrenzen; Fehler ans Frontend als serialisierbares `{ code, message, details? }`.
- Kein `unwrap()`/`expect()` außerhalb von Tests (Ausnahme: dokumentierte Invarianten).
- **Audio-Callback:** keine Allokationen, keine Locks, kein Logging, keine Syscalls.
- Lange Arbeit nie auf dem Main-Thread (`spawn_blocking` bzw. eigene Threads), abbrechbar.
- `clippy -D warnings` sauber; öffentliche Funktionen in lwh-core dokumentiert.

**Allgemein**
- Englisch für Code, Kommentare, Bezeichner, Commit-Messages; Deutsch für Plan und Protokolle; UI in DE + EN.
- Keine urheberrechtlich geschützten Inhalte (Audio, Songtexte) in Repo, Tests, Demo-Daten oder Prompt-Beispielen – Beispiel-Lyrics selbst schreiben.

### 4.3 i18n

- i18next + react-i18next; `src/i18n/locales/{de,en}.json` mit verschachtelten Schlüsseln nach Feature (`menu.file.importBeat`).
- Plural über i18next (`bars_one`/`bars_other`); Zahlen und Zeiten über `Intl` in der aktuellen UI-Sprache.
- Fehlercodes aus Rust werden im Frontend übersetzt (`errors.<code>`).
- Test: Schlüsselparität DE/EN, keine leeren Werte.
- Plattformabhängige Begriffe über Schlüsselvarianten (DE macOS „Ablage“/„Sichern“, Windows/Linux „Datei“/„Speichern“).
- UI-Sprache ≠ Song-Sprache: die Song-Sprache ist eine Projekteigenschaft und steuert Phonetik und Rechtschreibprüfung (Konzept 2.5).

### 4.4 Abhängigkeiten (Empfehlung – Versionen bei Umsetzung aktuell prüfen)

- **Frontend:** react/react-dom 19, vite, typescript, tailwindcss v4 (+ `@tailwindcss/vite`), shadcn/ui (Radix), class-variance-authority, clsx, tailwind-merge, lucide-react, zustand, i18next, react-i18next, `@codemirror/{state,view,commands,search}`, sonner, react-resizable-panels (über shadcn), pdf-lib + `@pdf-lib/fontkit`, react-markdown, `@tauri-apps/api` + Plugins (dialog, os, log, updater, process, opener).
- **Frontend-Dev:** vitest, `@testing-library/react` + `user-event`, jsdom, fast-check, eslint (typescript-eslint, react-hooks, jsx-a11y, i18next), prettier (+ Tailwind-Plugin), `@playwright/test` (optional).
- **Rust:** tauri 2, `tauri-plugin-{dialog,os,log,updater,process,opener,single-instance}`, serde/serde_json, thiserror, anyhow, uuid, time, blake3, symphonia 0.6 (+ symphonia-adapter-libopus), rubato, cpal, hound, realfft/rustfft, rusqlite (`bundled`), hyphenation, unicode-segmentation, unicode-normalization, reqwest (rustls, stream), eventsource-stream, keyring 3, zip, specta + tauri-specta (Fallback ts-rs), rtrb oder crossbeam, arc-swap, window-vibrancy (optional). ✎ S10: `rusqlite` und `hyphenation` werden (vorerst) nicht gebraucht – Lexika eingebettet, eigene Liang-Trennung (D49); neu `lru`. ✎ S14: optional `ort` (=2.0.0-rc.15, nur Feature `ml`, ohne `copy-dylibs`) und `sha2` (Download-Prüfsumme).
- **Rust-Dev:** proptest, approx, tempfile, mockito oder wiremock, criterion (optional).
- **Ausgeschlossen:** GPL-lizenzierte Crates/Daten (z. B. eSpeak NG), aubio-rs, Online-CDNs für Fonts/Assets, Telemetrie-SDKs.

### 4.5 Lizenzen & Drittanbieter-Daten

- Die Projektlizenz legt der Nutzer fest – bis dahin keine LICENSE-Datei erfinden. Deshalb nur permissive bzw. kompatible Abhängigkeiten (MIT, Apache-2.0, BSD, ISC, Zlib, MPL-2.0, OFL für Fonts; LGPL nur für separat austauschbare Datendateien).
- Daten: CMUdict (BSD-artig) · Wiktionary-Ableitungen (CC BY-SA – Namensnennung + Share-Alike für die Datendatei) · OpenThesaurus (LGPL-2.1, separate Datei) · WordNet (BSD-artige WordNet-Lizenz) · Moby Thesaurus (Public Domain) · Atkinson Hyperlegible Next/Mono (OFL).
- Jede neue Datenquelle: Lizenz prüfen, in `docs/THIRD_PARTY_NOTICES.md` eintragen, Quelle + Abrufdatum + Build-Skript dokumentieren.

---

## 5. Schritte

### S00 – Repository & Umsetzungsplan

**Ziel:** Git-Repository „LWH“ im Workspace, Umsetzungsplan und Agenten-Anleitung.

- [x] `git init` mit Branch `main` im Workspace-Root; `.git/description` = „LWH (Lyrics Write Helper)“
- [x] `.gitattributes` (LF-Normalisierung, Binärtypen) und `.gitignore` (Node, Rust, Build, generierte Daten, Secrets, OS)
- [x] `AGENTS.md` (für alle KI-Werkzeuge) und `CLAUDE.md` (importiert `AGENTS.md`, verweist auf die Design-Skills)
- [x] Umsetzungsplan aus dem Konzept erstellt – inkl. Leitentscheidungen, Architektur, Design-System (Apple HIG + Emil Kowalski, Kontraste berechnet), Ausführungsprotokoll
- [x] Initialer Commit

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Claude Opus 5.5 (Claude Code) · **Commit:** `docs(S00): add implementation plan, agent guide and repo setup`
>
> **Zusammenfassung:** Repository angelegt und Plan mit 16 Umsetzungsschritten erstellt. Noch kein Anwendungscode. Konzeptdatei unverändert übernommen.
>
> **Abweichungen vom Konzept (im Plan eingearbeitet):**
> - 🔧 Korrektur: symphonia unterstützt Opus nicht nativ → `symphonia-adapter-libopus` (D07).
> - 🔧 Korrektur: `aubio-rs` ersetzt durch eigene DSP-Implementierung (D08).
> - ✨ Verbesserung: Portable-Pfad-Abstraktion schon in S02 statt Phase 5 (D20); Cargo-Workspace mit `lwh-core` (D03); Browser-Demo-Modus mit Mock-Backend (D04); Bühnenfenster für einen zweiten Bildschirm (D23).
> - ✨ Verbesserung: Erscheinungsbild folgt dem System statt reinem Dark Mode, dunkel-zuerst gestaltet (D17, HIG).
>
> **Angepasste spätere Schritte:** – (Erstfassung)
> **Verifikation:** Werkzeuge geprüft (§4.1); Farbkontraste per Skript berechnet (§3.4); keine Builds (noch kein Code).
> **Bekannte Probleme / offene Punkte:** Kein Git-Remote. Projektlizenz noch offen (§4.5).
> **Hinweise für den nächsten Schritt:** Repo-Root ist der Workspace-Ordner (kein Unterordner `LWH/`). Das Scaffold muss in den bestehenden Root übernommen werden, ohne `AGENTS.md`, `CLAUDE.md`, `.gitignore` (zusammenführen) und die beiden Plan-/Konzeptdateien zu überschreiben. Das GitHub-Repo „LWH“ wird erst in S15 bzw. auf Wunsch des Nutzers angelegt.

---

### S01 – Projektfundament: Scaffold, Workspace, Tooling, CI

**Ziel:** Ein lauffähiges, sauber konfiguriertes Tauri-v2-Projekt, auf dem alle weiteren Schritte aufbauen.
**Voraussetzungen:** S00.

**Aufgaben**
- [x] Tauri-v2-App mit React + TypeScript + Vite erzeugen (create-tauri-app nicht-interaktiv in einem temporären Ordner, dann in den Root übernehmen; vorhandene Dateien nicht überschreiben, `.gitignore` zusammenführen).
- [x] Identität festlegen: `productName` „LWH“, Identifier `com.lwh.lyricswritehelper` (**danach nie mehr ändern** – bestimmt die Datenpfade; nicht auf `.app` enden lassen), Version `0.1.0`, npm-Paket `lwh`, Rust-Crate `lwh` (lib `lwh_lib`).
- [x] Cargo-Workspace im Root: Mitglieder `src-tauri`, `crates/lwh-core`; `[workspace.package]` (edition 2024, rust-version, version), `[workspace.dependencies]`, `[workspace.lints]`; Profile `release` (lto „thin“, codegen-units 1, strip) und `[profile.dev.package."*"] opt-level = 2` (Dekodierung/DSP sonst im Debug unbrauchbar langsam).
- [x] `crates/lwh-core` mit Modul-Skeletten (`audio`, `analysis`, `phonetics`, `project`, `timing`, `export`), Fehlertyp (`thiserror`), Beispieltest.
- [x] Typisierte IPC (D05): tauri-specta einrichten, Bindings nach `src/lib/backend/bindings.ts` generieren (ohne GUI exportierbar, z. B. per Test oder Skript `pnpm bindings`), eingecheckt. Beispiel-Command `app_info` → `{ version, platform, arch, portable }`.
- [x] `src/lib/backend/` (D04): Interface `Backend`, `TauriBackend` (nutzt Bindings), `MockBackend`, Auswahl per Laufzeit-Erkennung (`isTauri()`); Platzhalter-UI nutzt es.
- [x] TypeScript strikt, Alias `@/` (tsconfig + Vite).
- [x] ESLint (Flat Config: typescript-eslint, react-hooks, jsx-a11y, i18next/no-literal-string), Prettier, `.editorconfig`.
- [x] Vitest + Testing Library + jsdom; Beispieltest.
- [x] Rust: `rust-toolchain.toml` (stable, rustfmt, clippy), `rustfmt.toml`, clippy sauber.
- [x] `package.json`: `packageManager` (pnpm 12.x), `engines.node >= 24`; Scripts `dev`, `build`, `tauri`, `lint`, `format`, `format:check`, `typecheck`, `test`, `test:rust`, `bindings`, `check` (alle Gates aus §0.5).
- [x] Sicherheit: CSP in `tauri.conf.json` (Startpunkt: `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src ipc: http://ipc.localhost` – `'unsafe-inline'` nur, wenn nötig), Capabilities minimal, Asset-Protokoll aus.
- [x] Hauptfenster: Standard 1280 × 800, Minimum 960 × 640, zentriert.
- [x] CI `.github/workflows/ci.yml` (push/PR auf `main`): Job „frontend“ (ubuntu: install, format:check, lint, typecheck, test, build), Job „rust“ (ubuntu mit `libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libasound2-dev`: fmt, clippy, test), Job „bindings“ (generierte Bindings aktuell? `git diff --exit-code`), optionaler Matrix-Build (Windows/macOS/Linux) per `workflow_dispatch`.
- [x] `README.md` (DE): Zweck, Voraussetzungen, Setup, Scripts, Verweis auf Plan und Konzept.

**Hinweise**
- create-tauri-app legt ggf. `src-tauri/.gitignore` (`/target`, `/gen/schemas`) an – beibehalten.
- Die erste Tauri-Kompilierung dauert mehrere Minuten – Timeouts großzügig wählen.

**Akzeptanzkriterien**
- [x] `pnpm install && pnpm check` grün (Windows).
- [x] `pnpm tauri dev` öffnet das Fenster; die Platzhalter-UI zeigt Version/Plattform über typisierte IPC.
- [x] `pnpm tauri build` erzeugt einen Windows-Installer (einmalig zur Toolchain-Validierung).
- [x] `pnpm dev` im Browser zeigt die Platzhalter-UI mit `MockBackend` ohne Fehler.
- [x] CI-Workflow syntaktisch valide (wenn verfügbar mit `actionlint` geprüft).

**Commit:** `feat(S01): project foundation with tauri v2, workspace, typed ipc and tooling`

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Claude Opus 5.5 (Claude Code) · **Commit:** `feat(S01): project foundation with tauri v2, workspace, typed ipc and tooling`
>
> **Zusammenfassung:** Tauri-v2-App (React 19 + TypeScript + Vite 8) im Repo-Root mit Cargo-Workspace (`src-tauri` + `crates/lwh-core`). Die typisierte IPC läuft über tauri-specta: `app_info` liefert Version, Plattform, Architektur und Portable-Modus; die Platzhalter-UI zeigt das in der Desktop-App (`TauriBackend`) und im normalen Browser (`MockBackend`), DE/EN über i18next. `pnpm check` bündelt alle Gates (Prettier, ESLint, tsc, Vitest, rustfmt, Clippy `-D warnings`, cargo test, Vite-Build). CI-Workflow mit Frontend-, Rust- und optionalem Matrix-Build-Job.
>
> **Abweichungen vom Plan:**
> - 🔧 Korrektur: TypeScript 6.0.3 statt 7.0 und ESLint 9.39 statt 10 (D27) — Grund: typescript-eslint 8.75 verlangt TS < 6.1, eslint-plugin-jsx-a11y ESLint ≤ 9 — Auswirkung: beim Update der Plugins neu prüfen.
> - 🔧 Korrektur: tauri-specta rc.30 braucht nur `#[tauri::command]` (kein `#[specta::specta]` mehr) und setzt Tauri ≥ 2.13 voraus; Versionen exakt gepinnt (D27) — Grund: aktuelle API — Auswirkung: neue Commands nur in `src-tauri/src/ipc.rs` in `collect_commands!` eintragen, Typen mit `#[derive(Serialize, specta::Type)]`.
> - 🔧 Korrektur: `tsconfig.json` ist eine Solution-Datei mit Referenzen auf `tsconfig.app.json` (src) und `tsconfig.node.json` (vite/eslint-Konfiguration) — Grund: der typescript-eslint-Project-Service findet sonst `vite.config.ts` nicht — Auswirkung: `pnpm typecheck` prüft beide Projekte.
> - ✨ Verbesserung: i18n-Grundgerüst vorgezogen (i18next + react-i18next, `src/i18n/locales/{de,en}.json`, typisierte Schlüssel, Erkennung der OS-Sprache mit Fallback `en`, Test auf Schlüsselparität und leere Werte, `<html lang>` synchron) — Grund: die Lint-Regel `i18next/no-literal-string` ist ab S01 aktiv und sollte ohne Ausnahmen gelten — Auswirkung: S02 ergänzt nur noch Einstellung, Laufzeitwechsel und Menü (✎ in S02).
> - ✨ Verbesserung: Bindings-Aktualität wird schon von `cargo test` geprüft (D28); der CI-Bindings-Check ist ein Schritt im Rust-Job statt eines eigenen Jobs — Grund: spart in CI eine komplette Tauri-Kompilierung, Drift fällt lokal auf.
> - ✨ Verbesserung: CSP strenger als geplant – `style-src 'self'` **ohne** `'unsafe-inline'`, zusätzlich `object-src 'none'`, `base-uri 'self'`, `form-action 'none'`, `frame-ancestors 'none'`; Asset-Protokoll explizit aus; Capabilities nur `core:default` (Opener-Plugin aus dem Template entfernt) — Grund: Least Privilege (§2.6); im Release-Build ohne CSP-Fehler geprüft — Auswirkung: S02 prüft, ob Radix/Sonner Inline-Styles brauchen (✎ in S02).
> - ✨ Verbesserung: Fehlervertrag schon angelegt: `lwh_core::Error` mit stabilen `ErrorCode`s (`io`, `invalidArgument`) und `CommandError { code, message, details? }` in `src-tauri/src/error.rs` (als Typ in den Bindings) — Grund: alle späteren Commands bauen darauf auf.
> - ✨ Verbesserung: minimale Portable-Erkennung (`src-tauri/src/storage/portable.rs`, `portable.flag` oder `data/` neben der Exe, mit Tests) für `app_info.portable` — Grund: Plan verlangt das Feld schon in S01 — Auswirkung: S02 baut `AppPaths` darauf auf.
> - ✨ Verbesserung: `platform` ist ein Enum (`windows | macos | linux | other`) statt eines freien Strings — Grund: passt direkt auf `data-platform` in S02.
> - ✨ Verbesserung: Release-Profil ohne das `panic = "abort"` des Templates — Grund: mit Unwinding reißt eine Panik in einem Hintergrund-Thread (Analyse, Audio) nicht die ganze App mit — Auswirkung: Threads in S03+ können Panics abfangen.
> - ✨ Verbesserung: Workspace-Lints (u. a. Clippy `unwrap_used`/`expect_used`/`dbg_macro`/`print_*`, in Tests per `clippy.toml` erlaubt), `lwh-core` mit `#![forbid(unsafe_code)]` und `#![warn(missing_docs)]` — Grund: setzt §4.2 maschinell durch.
> - ✨ Verbesserung: Mobile-HMR-Konfiguration (`TAURI_DEV_HOST`) aus `vite.config.ts` entfernt, `mainBinaryName` = `lwh`, Version in `tauri.conf.json` weggelassen (kommt aus dem Workspace-`Cargo.toml`), leeres Favicon (`data:,`) gegen einen 404 — Grund: Desktop-only, eine Versionsquelle weniger, saubere Konsole.
> - ⏩ Verschoben: eigenes App-Icon → S15 (bis dahin Tauri-Standard-Icons).
>
> **Angepasste spätere Schritte:** S02 (i18n teilweise erledigt, CSP-Hinweis, Platzhalter-Dateien)
> **Verifikation:** `pnpm check` ✅ · `pnpm tauri build` ✅ (`LWH_0.1.0_x64_en-US.msi` 2,96 MiB, `LWH_0.1.0_x64-setup.exe` 1,99 MiB) · Tests: 11 Rust / 14 TS · `actionlint` 1.7.12 ✅ (per `go install`, Shellcheck-Integration nicht geprüft) · manuell: `pnpm tauri dev` – Fenster öffnet, Platzhalter zeigt 0.1.0 / Windows / x86_64 / Desktop-App über die IPC, keine Fehler in Terminal und Webview-Konsole (per WebView2-DevTools-Protokoll ausgelesen); `pnpm dev` in headless Chrome (de-DE) – deutsche Texte, „Browser-Demo“, keine Konsolenfehler; Release-Exe mit `portable.flag` in leerem Ordner – „Portabler Modus: Ja“, keine CSP-Verstöße. Werkzeugversionen wie §4.1; installiert wurden Tauri 2.13.0, Vite 8.4.2, React 19.3.1, Vitest 5.1.2.
> **Design-Checkliste §3.11:** – (kein UI-Schritt; Platzhalter-UI wird in S02 ersetzt)
> **Bekannte Probleme / offene Punkte:** CI ist mangels Remote noch nie gelaufen – beim ersten Push prüfen. Die Tauri-CLI meldet bei jedem Lauf „dependency has workspace inheritance enabled“ (nur Info). Im portablen Lauf landen die WebView2-Daten noch unter `%LOCALAPPDATA%` (Lösung in S02 laut Plan). `lwh-core` selbst wird im Dev-Profil unoptimiert gebaut – falls DSP-Tests in S05 zu langsam sind, `[profile.dev.package.lwh-core] opt-level = 1` ergänzen.
> **Hinweise für den nächsten Schritt:**
> - Neuer Command: Funktion mit `#[tauri::command]` unter `src-tauri/src/commands/`, in `ipc.rs` in `collect_commands!` aufnehmen, `pnpm bindings`, dann im Interface `Backend` (`src/lib/backend/types.ts`) und in **beiden** Implementierungen ergänzen. Fehler als `Result<T, CommandError>` zurückgeben; für typisierte Fehler im Frontend ggf. `ErrorHandlingMode::Result` im Builder setzen.
> - Backend-Zugriff in React über `useBackend()`; Bereitstellung per `<BackendContext value={…}>` (React-19-Syntax) in `src/main.tsx`, in Tests mit `new MockBackend({...})`.
> - `i18next/no-literal-string` läuft im Standardmodus (nur JSX-Text wird geprüft); Strings in `.ts`-Dateien (z. B. Fehlermeldungen fürs Log) sind erlaubt, UI-Texte trotzdem nur über `t()`.
> - Webview selbst prüfen: `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 pnpm tauri dev`, dann per DevTools-Protokoll (`http://127.0.0.1:9222/json`) Konsole, DOM und Screenshots auslesen. Für den Browser-Demo-Modus ist Chrome installiert (headless nutzbar); Playwright-Browser liegen im Cache unter `%LOCALAPPDATA%\ms-playwright`.
> - Platzhalter zum Ersetzen: `src/app/App.tsx`, `src/styles/global.css` (nur Systemfarben), Schlüssel `placeholder.*` in den Locales.
> - Hauptfenster ist noch in `tauri.conf.json` definiert (S02 verlegt es wie geplant ins Rust-Setup).

---

### S02 – Design-System, App-Shell, i18n, Einstellungen, AppPaths

**Ziel:** Die sichtbare und strukturelle Grundlage: Tokens und Theme, Layout-Rahmen, Menüs, Shortcuts, i18n, Einstellungsfenster, portable-fähige Pfade, Logging, Willkommensbildschirm und Browser-Demo-Modus.
**Voraussetzungen:** S01.

**Aufgaben – Design-System**
- [x] Tailwind CSS v4 (Vite-Plugin) + shadcn/ui initialisieren; Tokens aus §3.4–3.7 als CSS-Variablen (`src/styles/tokens.css`), Tailwind-Mapping (`@theme inline`), shadcn-Variablen auf LWH-Tokens abbilden (`ink` → `--primary`).
- [x] Hell/Dunkel über `prefers-color-scheme` (Live-Wechsel), `prefers-contrast: more`, `prefers-reduced-motion`; Reduce Transparency auf macOS/Linux nativ auslesen (Rust → `data-reduce-transparency`), auf Windows per Media Query.
- [x] `data-platform` (`macos|windows|linux`) am `<html>` über `@tauri-apps/plugin-os` (im Demo-Modus per Query-Parameter umschaltbar) – steuert Basisschriftgröße, Shortcut-Anzeige (⌘ vs. Strg), Titelleisten-Layout.
- [x] Fonts lokal: Atkinson Hyperlegible Next + Mono (woff2, z. B. über Fontsource oder das Original-Release), OFL-Lizenztexte beilegen.
- [x] Basiskomponenten (shadcn, angepasst; Combobox ⏩ S12): Button (primary/secondary/ghost/destructive; Höhen 28/24/20), IconButton (Tooltip + `aria-label` Pflicht), Tooltip, DropdownMenu, ContextMenu, Dialog, AlertDialog, Popover, Tabs/SegmentedControl, Slider, Switch, Input, NumberField (mit Scrubbing), Select/Combobox, ScrollArea, Separator, Resizable, Toast (Sonner), Kbd, Progress, Skeleton – Bewegung nach §3.7.
- [x] Icons: lucide-react, 16 px, Strich 1,75.
- [x] Automatisierter Kontrast-Test für alle Token-Paare (`src/styles/tokens.contrast.test.ts`): Text ≥ 4,5:1, große/fette Texte ≥ 3:1, Fokus/UI-Grafik ≥ 3:1, Textmarker-Kombinationen (§3.4).

**Aufgaben – App-Shell**
- [x] Layout nach §3.3: Toolbar (Drag-Region), Timeline-Bereich (Platzhalter), Transportleiste (Platzhalter), drei Panels (Struktur-Sidebar | Editor | Inspector mit Tabs Vorschau/Reime/KI) mit Größenänderung, Ein-/Ausblenden, Persistenz und kompaktem Verhalten.
- [x] Titelleiste: macOS `titleBarStyle: "Overlay"`, versteckter Titel, Ampelposition passend zur 44-px-Toolbar, Platz für die Ampel freihalten; Windows/Linux native Dekoration; Fenstertitel nach §3.2.
- [x] Natives Menü über die JS-Menü-API, lokalisiert und bei Sprachwechsel neu aufgebaut: App (nur macOS), Datei, Bearbeiten, Ansicht, Wiedergabe, Struktur, Fenster, Hilfe – mit allen geplanten Befehlen späterer Schritte als **deaktivierte** Einträge (die Schritte aktivieren sie). Eigene Einträge für Rückgängig/Wiederholen/Beenden (statt vordefinierter), damit ein zentraler Router sie steuert; Ausschneiden/Kopieren/Einsetzen/Alles auswählen dürfen vordefiniert sein.
- [x] Zentrale Shortcut-Registry (`src/lib/shortcuts`): ID, Standardtasten je Plattform (§3.8), i18n-Label, Scope (global/Editor/Timeline), Handler; speist Menü-Accelerators, Tastatur-Handler und die Übersicht (Hilfe › Tastenkürzel, ⌘/Strg + /). Doppelauslösung (Menü-Accelerator + Keydown im Webview) je Plattform prüfen und verhindern. Leertaste nur außerhalb von Texteingaben.
- [x] Willkommensbildschirm (§3.3) mit Leer-Zustand für „Zuletzt geöffnet“; Drop-Ziel vorbereitet (Logik in S03).
- [x] Error-Boundary und globale Handler für unbehandelte Promise-Fehler (→ Log + Toast).

**Aufgaben – i18n**
- [x] i18next + react-i18next, `de.json`/`en.json`; Sprache: Einstellung → OS-Sprache → `en`; Laufzeitwechsel ohne Neustart (UI, Menü, Einstellungsfenster, `<html lang>`).
  ✎ S01: Grundgerüst existiert (`src/i18n/index.ts` mit `initI18n()`/`detectUiLanguage()`, typisierte Schlüssel, `<html lang>`-Sync). Offen: Einstellung vorschalten, Laufzeitwechsel inkl. Menü und Einstellungsfenster.
- [x] Test für Schlüsselparität; ESLint-Regel gegen Literal-Strings aktiv.
  ✎ S01: beides erledigt (`src/i18n/locales.test.ts`, `eslint.config.js`).

**Aufgaben – Rust: Pfade, Einstellungen, Logging**
- [x] `storage::paths::AppPaths` (D20): Portable-Erkennung (Datei `portable.flag` **oder** Ordner `data/` neben der ausführbaren Datei; macOS zusätzlich neben dem `.app`-Bundle); liefert `config`, `data`, `cache`, `logs`, `recovery` – portabel alles unter `<exe-dir>/data/…`, sonst OS-Standard. Unit-Tests mit temporären Ordnern.
- [x] Hauptfenster im Rust-Setup erzeugen (statt über `tauri.conf.json`), damit portabel das Webview-Datenverzeichnis nach `data/webview` gelegt werden kann.
- [x] Plugins mit eigenen Pfaden auf AppPaths umlenken (Log-Plugin → `logs/`); Fensterzustand (Größe, Position, maximiert) selbst in den Einstellungen speichern statt über `tauri-plugin-window-state` (Portabilität) – außer das Plugin erlaubt einen konfigurierbaren Pfad.
- [x] `settings.json` (serde, `schemaVersion`, Defaults, atomares Schreiben: temp + rename), Commands `settings_get`/`settings_update`, Event `settings://changed` an alle Fenster. Erste Felder: `uiLanguage`, `uiScale`, `checkUpdatesOnStart`, `editorFontSize`, `panelLayout`, `windowState`; spätere Schritte ergänzen.
- [x] Logging mit `tauri-plugin-log` (Datei in `logs/`, Rotation, Level je Debug/Release), Frontend-Logs weiterleiten; Menüpunkt „Protokollordner öffnen“ (Hilfe).
- [x] `app_info` erweitern: `portable`, `paths` (nur zur Diagnose).

**Aufgaben – Einstellungsfenster**
- [x] Eigenes Fenster (Label `settings`, Route `#/settings`) nach §3.2: ⌘/Strg + , ; macOS im App-Menü, Windows/Linux unter Datei; feste Tab-Leiste (Allgemein · Editor · Audio · KI · Updates); Fenstertitel = aktiver Bereich; letzter Bereich wird wiederhergestellt; Minimieren/Maximieren deaktiviert; unter Windows/Linux eigenes minimales Fenstermenü.
- [x] Bereich „Allgemein“ funktionsfähig: Sprache (System/Deutsch/English), Oberflächengröße (100–200 %), Ordner „Daten“/„Protokolle“ öffnen, Anzeige „Portabler Modus aktiv“. Übrige Bereiche als Platzhalter mit Hinweis, in welchem Schritt sie kommen.
- [x] Fallback erlaubt: Ist die Mehrfenster-Synchronisation unverhältnismäßig aufwendig, Einstellungen als Dialog im Hauptfenster (als 🔧 dokumentieren).

**Aufgaben – Browser-Demo-Modus**
- [x] `MockBackend` liefert ein Demo-Projekt (synthetische Peaks, Raster, Sektionen, selbst geschriebene Beispiel-Lyrics) und eine simulierte Wiedergabe-Uhr; Aufruf über `pnpm dev` mit `?demo=1`.
- [x] Optional: Playwright (`e2e/`) mit einem Smoke-Test und Screenshots (hell/dunkel × DE/EN) → `pnpm test:ui`.

**Hinweise**
- `Menu.setAsAppMenu()` setzt unter Windows/Linux das Menü auch für weitere Fenster – Einstellungs- und Bühnenfenster brauchen ein eigenes oder gar kein Menü.
- Fenster aus JS zu erzeugen erfordert passende Capabilities (aktuelle Permission-Namen prüfen).
- Oberflächengröße über den Webview-Zoom; die Lyrics-Schriftgröße bleibt eine separate Einstellung.
- ✎ S01: Die CSP erlaubt bisher **keine** Inline-Styles (`style-src 'self'`). Radix (react-remove-scroll), Sonner u. a. fügen `<style>`-Elemente ein – im Release-Build (`pnpm tauri build`, Konsole per WebView2-DevTools prüfen) testen und `'unsafe-inline'` für `style-src` nur bei Bedarf ergänzen (als 🔧 dokumentieren). Plugins (os, log, opener …) brauchen jeweils ihre Permissions in `src-tauri/capabilities/default.json`.
- ✎ S01: Platzhalter `src/app/App.tsx` und `src/styles/global.css` werden durch die Shell bzw. `tokens.css` ersetzt; die Schlüssel `placeholder.*` entfernen.

**Akzeptanzkriterien**
- [x] Systemwechsel hell/dunkel wird zur Laufzeit übernommen; Kontrast-Test grün.
- [x] Sprachwechsel DE/EN ohne Neustart in Hauptfenster, Menü und Einstellungsfenster.
- [x] Alle Shell-Elemente per Tastatur erreichbar, Fokusring sichtbar; Shortcut-Übersicht vollständig.
- [x] Portable-Test: Release-Exe mit `portable.flag` in einem leeren Ordner → Einstellungen, Logs und Webview-Daten landen in `./data/` (manuell geprüft + Unit-Tests der Pfadlogik).
- [x] Menüs vollständig mit Standard-Shortcuts; noch nicht verfügbare Einträge deaktiviert.
- [x] Browser-Demo-Modus zeigt die Shell mit Demo-Daten.
- [x] Design-Checkliste §3.11 bestätigt.

**Commit:** `feat(S02): design system, app shell, i18n, settings window and portable paths`

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Claude Opus 5.5 (Claude Code) · **Commit:** `feat(S02): design system, app shell, i18n, settings window and portable paths`
>
> **Zusammenfassung:** LWH hat jetzt sein Gesicht: Tokens aus §3.4–3.7 als einzige Farbquelle (Tailwind v4 ohne Standardpalette, Kontrast-Test gegen die echte `tokens.css`), hell/dunkel live nach System, erhöhter Kontrast, Reduced Motion/Transparency. Das Hauptfenster entsteht in Rust (portabel mit Webview-Profil in `data/webview`), zeigt den Willkommensbildschirm oder – mit dem Demo-Projekt – die Shell aus Toolbar, Timeline-Vorschau, Transport, Struktur-Sidebar, Lyric-Sheet und Inspector mit Splittern, Ein-/Ausblenden, Persistenz und kompaktem Verhalten. Natives Menü (DE/EN, plattformgerechte Wörter, alle späteren Befehle deaktiviert), zentrale Befehls-/Kürzel-Registry mit Übersicht (Strg/⌘ + /), Einstellungsfenster (Allgemein + Editor funktionsfähig) mit Live-Sprachwechsel in allen Fenstern, `settings.json` (atomar), Logging in `logs/`, Fehlergrenze + globale Fehler-Toasts. Browser-Demo mit `?demo=1`, Playwright-Screenshots hell/dunkel × DE/EN.
>
> **Abweichungen vom Plan:**
> - 🔧 Korrektur: `--lwh-border-strong` hell `#8C8A91` → `#86848B` — Grund: der neue Kontrast-Test zeigte 2,83:1 auf `bg-sidebar` (Plan behauptete ≥ 3,0) — Auswirkung: §3.4 angepasst, jetzt ≥ 3,06:1 auf allen Flächen.
> - 🔧 Korrektur: CSP `style-src` braucht `'unsafe-inline'` (D33) — Grund: Sonner und react-remove-scroll fügen `<style>` ein; im Release-Build per DevTools-Protokoll 4 Verstöße gemessen, danach 0 — Auswirkung: Skripte bleiben streng.
> - 🔧 Korrektur: Oberflächengröße als Integer-Prozent statt Faktor, Fensterzustand als Außenmaße (D31) — Grund: specta exportiert `f64` als `number | null`; mit Innenmaßen schrumpfte das Fenster unter Windows jede Sitzung um die Menüleiste (beim Test gefunden) — Auswirkung: `uiScale` 100–200.
> - 🔧 Korrektur: Tailwind-Abstände in px (`--spacing: 4px`) und Wurzel-Schriftgröße 16 px; die Basisschrift 13/14 px sitzt auf `body` — Grund: mit `html { font-size: 13px }` wären alle rem-Maße (h-7, h-11) auf macOS/Windows falsch gewesen (Toolbar 36 statt 44 px, im Screenshot gesehen).
> - ✨ Verbesserung: Menü-Strategie je Plattform (D29) und Befehls-Registry mit `useCommand` (D30) — Grund: layoutunabhängige Kürzel, keine Doppelauslösung, spätere Schritte aktivieren Befehle durch Registrieren — Auswirkung: siehe Hinweise.
> - ✨ Verbesserung: `data-platform` über User-Agent + `app_info` statt `plugin-os` (D32); Reduce Transparency auf macOS über `defaults read com.apple.universalaccess reduceTransparency` (kein objc-Code), Linux ohne Systemeinstellung → `null`, Windows per Media Query.
> - ✨ Verbesserung: Basiskomponenten von Hand im shadcn-Stil auf `radix-ui` (kein shadcn-CLI-Lauf, keine `components.json`); die shadcn-Variablen sind trotzdem auf die Tokens gemappt (`index.css`), damit per CLI ergänzte Komponenten passen — Grund: die CLI-Standardoptik hätte ohnehin komplett ersetzt werden müssen.
> - ✨ Verbesserung: „Resizable“ als eigener `ResizeHandle` (Pixel-Grenzen 180–320/280–480/120–360, Pointer Capture, Tastatur ± 8/32 px, `role="separator"`) statt react-resizable-panels — Grund: Prozent-Layouts passen schlecht zu Pixel-Grenzen; Inspector wird zusätzlich so verschmälert, dass der Editor ≥ 480 px bleibt (Property-Test).
> - ✨ Verbesserung: Einstellungsfenster unter Windows/Linux ohne eigenes Menü, dafür als Owned Window des Hauptfensters (bleibt darüber, kein eigener Taskleisten-Eintrag); Esc und Strg/⌘+W schließen — Grund: Einstellungsdialoge unter Windows haben keine Menüleiste.
> - ✨ Verbesserung: `lwh_core::io::write_atomic` (temp + fsync + rename) in lwh-core statt nur in der Shell — Grund: S09 braucht es für Projektdateien und Recovery.
> - ✨ Verbesserung: Bereich „Editor“ im Einstellungsfenster schon funktionsfähig (Lyrics-Schriftgröße 14–32 px mit Vorschau, wirkt auf das Lyric-Sheet); das Lyric-Sheet ist mit der Tastatur scrollbar.
> - ✨ Verbesserung: `browser_accelerator_keys` in Release-Builds aus (kein F5/Strg+R-Neuladen, keine Browser-Suchleiste); Fenster starten unsichtbar und werden nach dem ersten Paint gezeigt (Fallback nach 6 s).
> - ⏩ Verschoben: Combobox → S12 (erster Nutzer: Modellauswahl).
> - ⏩ Verschoben: simulierte Wiedergabe-Uhr (`MockPlaybackClock`, getestet) ist noch nicht an die UI angeschlossen → S04 (`AudioClock`).
>
> **Angepasste spätere Schritte:** S03, S04, S05, S07, S09, S12, S15 (je ✎ S02)
> **Verifikation:** `pnpm check` ✅ · `pnpm tauri build` ✅ (MSI 3,38 MiB, NSIS 2,33 MiB) · Tests: 43 Rust / 219 TS · `pnpm test:ui` ✅ (20 Playwright-Tests, Screenshots hell/dunkel × DE/EN, kompakt 980 px, 480 px ≙ 200 %, macOS-Layout, Einstellungen; ohne Konsolenfehler) · manuell (Windows 11, 125 % DPI): `pnpm tauri dev` – Menüleiste mit rechtsbündigen Kürzeln, deaktivierte Einträge grau, echte Tastendrücke (SendKeys) Strg+B / Strg+, / Strg+/ wirken genau einmal, Einstellungsfenster öffnet über dem Hauptfenster, Sprachwechsel DE↔EN aktualisiert Einstellungsfenster, Hauptfenster und Menü ohne Neustart, Oberflächengröße 150 % zoomt beide Fenster und schaltet die Shell kompakt, Fenstertitel „Nachtlicht – LWH“, Fensterzustand wird beim Schließen gespeichert und beim zweiten Start stabil wiederhergestellt; keine Warnungen/Fehler im Log bei normalem Start. Release-Exe mit `portable.flag` in leerem Ordner: `data/{config,user,cache,logs,recovery,webview}` angelegt, nichts Neues unter `%APPDATA%`/`%LOCALAPPDATA%`, 0 CSP-Verstöße, Toast korrekt gestylt. Werkzeugversionen wie §4.1; neu: Tailwind 4.3.5, radix-ui 1.8.4, sonner 2.0.8, zustand 5.1.0, lucide-react 1.89, Playwright 1.65.2, tauri-plugin-log 2.10.2, tauri-plugin-opener 2.7.3.
> **Design-Checkliste §3.11:** ✅ mit Einschränkungen — hell/dunkel geprüft (Bühnenfenster folgt S08) · Kontrast-Test grün, Tailwind ohne Standardfarben · Tastatur: alle Shell-Elemente erreichbar, Fokusring 2 px ink, Kürzel in Registry + Menü · nicht verfügbare Befehle deaktiviert · Zustände: Hover/Pressed/Disabled/Loading (Button)/Empty (Inspector, Zuletzt geöffnet)/Error (Fehlergrenze, Toast, Speicherfehler im Einstellungsfenster) · Bewegung nach §3.7 (Keyframes nur für Radix-Ein-/Ausblenden, per Tastatur geöffnet ohne Animation, Reduced Motion = kurze Fades) · keine zeitgetriebenen Elemente in S02 · Texte DE+EN · kompakt (980 px) und 200 % (480 CSS-px) geprüft · Review mit `/emil-design-eng` (Regeln umgesetzt) und `/apple-design` (Befunde unten). macOS-Titelleiste/Ampelposition und WebKitGTK sind ungetestet (kein Mac/Linux verfügbar).
> **Bekannte Probleme / offene Punkte:** macOS-Code (Overlay-Titelleiste, `traffic_light_position(16, 18)`, Reduce Transparency) kompiliert nur in CI-Matrix/auf einem Mac – ungeprüft. Linux-Menü (GTK) ungeprüft. Das Einstellungsfenster hat eine feste Größe; bei 200 % scrollt der Inhalt (HIG `settings.md`: Fenster passt sich dem Bereich an → später prüfen). Nach einem Neuladen des Webviews im Dev-Modus meldet Tauri einmalig „Couldn't find callback id …“ für die alten Menü-Callbacks (harmlos, nur Dev). Logzeilen aus dem Webview tragen den Ziel-Namen `webview::…@url` (Plugin-Standard). Das Menü rendert unter Windows ohne Mnemonics (&Datei) → B12.
> **Hinweise für den nächsten Schritt:**
> - Befehl aktivieren: in der Komponente/dem Hook `useCommand('file.importBeat', () => …)` – Menüeintrag, Willkommens-Button und Übersicht werden automatisch aktiv. Neue Befehle zuerst in `registry.ts` (mit `since`) und `commands.*` in beiden Locales eintragen; `registry.test.ts` prüft Labels und Kürzel-Konflikte.
> - Plattformwörter über i18n-Kontext: Schlüssel `foo` + `foo_mac` (siehe `commands.file.save_mac`).
> - Einstellungen: Feld in `src-tauri/src/storage/settings.rs` (+ `SettingsPatch`, Klemmung, Test), `default-settings.json` anpassen (Rust-Test erzwingt Gleichheit), `pnpm bindings`, Mock-Klemmung in `applySettingsPatch`. Frontend: `useSetting('x')` / `updateSettings({ x })`.
> - Neue Fenster in `src-tauri/src/windows.rs` über `base_builder` erzeugen (setzt portables Webview-Profil, versteckten Start, Zoom) und eine Capability-Datei anlegen; Fenster aus async Commands erzeugen (Deadlock-Gefahr unter Windows).
> - Fehler aus Commands: `describeError(err)` liefert den übersetzten Text (`errors.<code>`); unbehandelte Rejections landen automatisch im Log + Toast.
> - Demo-Daten: `src/lib/demo/demo-project.ts` (Typen in `src/lib/project/types.ts`, von S03/S09 durch generierte ersetzen); `MockBackend` hält Einstellungen im `localStorage` und synchronisiert Tabs per `BroadcastChannel`.
> - UI selbst prüfen: `pnpm test:ui` (Screenshots unter `test-results/screens/`), Desktop per `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 pnpm tauri dev` + `chromium.connectOverCDP` (Achtung: Playwright emuliert dabei hell – `emulateMedia({ colorScheme: null })`), native Menüs per PowerShell-Fensterfoto.
>
> **Design-Review (`/apple-design`, kurz):** Bewertung *Good*. These erkennbar (ruhiges Chrome, Farbe nur in Sektionen, Lyrics in Atkinson Hyperlegible). Umgesetzt: Show/Hide-Titel spiegeln den Zustand (`the-menu-bar.md › „Ensure that each show/hide item title reflects the current state“`), deaktiviert statt versteckt (`the-menu-bar.md › „disable the action instead of hiding it“`), Sidebar klappt bei schmalem Fenster ein (`sidebars.md › „Consider automatically hiding and revealing a sidebar…“`), Einstellungsfenster mit fester Bereichsleiste, Titel = Bereich, letzter Bereich wiederhergestellt, Minimieren/Maximieren aus (`settings.md`). Behoben: Lyric-Sheet war nicht per Tastatur scrollbar (`accessibility.md › „Let people use the keyboard alone…“`, Medium). Offen: Einstellungsfenster passt sich nicht der Bereichsgröße an (Low, → B13); Toolbar hat noch keine hervorgehobene Primäraktion, weil alle Aktionen erst ab S05/S09 existieren (`toolbars.md › „Only specify one primary action…“`, Low – mit S09 „Exportieren“ prüfen).

---

### S03 – Audio-Engine: Import, Dekodierung, Wiedergabe, Peaks

**Ziel:** Beats in allen Konzept-Formaten importieren, dekodieren, Wellenform-Daten erzeugen und latenzarm, samplegenau abspielen.
**Voraussetzungen:** S02.

**Aufgaben – `lwh-core::audio`**
- [x] Dekodierung mit symphonia 0.6 (MP3, AAC/M4A, FLAC, OGG Vorbis, WAV inkl. 24-bit/Float/Extensible, AIFF, ALAC) + Opus über `symphonia-adapter-libopus` (libopus per CMake; Windows **und** CI prüfen) (D07). Ergebnis `DecodedAudio { sample_rate, channels, frames, samples (f32, interleaved) }` + Metadaten (Dauer, Codec, Bittiefe, Tags Titel/Interpret).
- [x] Optionaler Fallback: scheitert symphonia (z. B. HE-AAC) und liegt `ffmpeg` im PATH → Dekodierung per ffmpeg-Prozess (f32le über stdout). Nie ffmpeg bündeln.
- [x] Analysepuffer: Mono-Downmix + Resampling auf 22 050 Hz (rubato). Wiedergabepuffer: einmaliges Resampling auf die Geräte-Samplerate (rubato, hochwertige Sinc-Interpolation).
- [x] Inhalts-Hash (BLAKE3 über die Datei) für Analyse-Cache und das Wiederfinden verschobener Dateien.
- [x] Peaks-Pyramide: Min/Max + RMS je Bucket; Level 0 = 128 Frames/Bucket, jedes Level × 2 bis ≤ 2048 Buckets; kompakt (i16) serialisiert.
- [x] Grenzen: Warnung über 20 min, Abbruch über 60 min (Speicher); klare Fehlercodes (`unsupported_format`, `corrupt_file`, `not_found`, `too_long`, …).

**Aufgaben – `src-tauri::audio::engine` (cpal)**
- [x] Eigener Audio-Thread besitzt den Output-Stream; Steuerung über eine lock-freie Queue (z. B. rtrb) bzw. Atomics: play/pause, seek, Loop (Start/Ende/aktiv), Lautstärke, Pufferwechsel (`Arc<[f32]>` über ArcSwap oder Nachricht).
- [x] Echtzeit-sicherer Callback (§4.2); Position als `AtomicU64` (Frames) plus Zeitstempel aus `OutputCallbackInfo` zur Latenzschätzung.
- [x] Klickfrei: 5-ms-Rampen bei Pause/Seek, kurzer Crossfade am Loop-Sprung.
- [x] Reine, testbare Render-Funktion (`render(state, out)`) getrennt vom Gerät.
- [x] Status-Stream über `Channel<PlaybackStatus>` (~30 Hz während der Wiedergabe, sofort bei Zustandswechseln): `{ state, positionSec, durationSec, loop }`.
- [x] Geräte: Liste, Auswahl (Einstellung `audioOutputDevice`), Systemstandard folgen; Gerät weg/Fehler → Pause + Event `audio://device-changed` + Wiederaufbau auf dem Standardgerät; Samplerate-Wechsel → Puffer neu resampeln.
- [x] Commands: `audio_import(path, progress)` (async, abbrechbar, Fortschritt für Dekodieren/Resampeln/Peaks), `audio_peaks(level)` (Binärantwort `tauri::ipc::Response`, ggf. eigener Wrapper neben den generierten Bindings), `playback_*`, `audio_devices`, `audio_set_device`.

**Aufgaben – Frontend**
- [x] Projekt-Store (in-memory) mit dem Domänenmodell §2.3 (Typen aus Rust generiert); ein Import erzeugt ein unbenanntes Projekt (Titel aus Tags oder Dateiname).
- [x] Import über Menü und Willkommensbildschirm (Dialog-Plugin, Audio-Filter) sowie Drag & Drop aufs Fenster (`onDragDropEvent`, Overlay „Loslassen zum Importieren“, Nicht-Audio wird mit Hinweis abgelehnt).
- [x] Ladezustand: Skeleton-Wellenform + bestimmter Fortschritt + Abbrechen; danach der Workspace.
- [x] Minimaler Play/Pause-Button + Zeit zur Verifikation (die volle Transportleiste folgt in S04).
- [x] Fehlerzustände mit Lösungshinweis (§3.10); MockBackend simuliert den Import.
  ✎ S02: Import aktivieren mit `useCommand('file.importBeat', …)` (Menü, Willkommens-Button und Kürzel ⇧⌘I/Strg+Umschalt+I folgen automatisch). Text „Loslassen zum Importieren“ existiert (`welcome.dropHint`). Projekt-Store: `src/store/projectStore.ts` (`open(project)` zeigt die Shell); Projekt-Typen von Hand in `src/lib/project/types.ts` → durch generierte ersetzen. Dialog-/Drag-&-Drop-Permissions in `src-tauri/capabilities/default.json` ergänzen. Die Transportleiste (`src/features/transport/TransportBar.tsx`) hat schon deaktivierte Play-/Zurück-/Vor-Buttons, die über `playback.*`-Befehle aktiv werden.

**Tests**
- [x] `tools/fixtures/generate.*` erzeugt per ffmpeg synthetische Fixtures (3 s Klick-Track 120 BPM, Mono 22,05 kHz, niedrige Bitrate) in allen Formaten → `crates/lwh-core/tests/fixtures/` (klein, eingecheckt, Erzeugung dokumentiert).
- [x] Dekodier-Tests je Format (Dauer ± 10 ms, Kanäle, Samplerate), Resampler-Längen, Peaks (Sinus), Hash-Stabilität, Render-Funktion (Loop samplegenau, Rampen, Ende).

**Akzeptanzkriterien**
- [x] Alle sieben Konzept-Formate importieren und spielen unter Windows (Opus inklusive oder dokumentierter Fallback mit Begründung).
- [x] Import einer 4-min-MP3 (320 kbps) inkl. Peaks < 2 s im Release-Build (gemessen, im Erledigt-Block notiert).
- [x] Loop-Wiedergabe samplegenau und klickfrei; keine Aussetzer bei UI-Interaktion.
- [x] Gerätewechsel führt nicht zum Absturz; Entfernen des Geräts pausiert die Wiedergabe.
- [x] Die Originaldatei wird nie verändert.

**Commit:** `feat(S03): audio engine with multi-format decoding, peaks and cpal playback`

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Antigravity · **Commit:** `feat(S03): audio engine with multi-format decoding, peaks and cpal playback`
>
> **Zusammenfassung:** LWH importiert, dekodiert und spielt Beats jetzt nativ in Rust über `symphonia` 0.6 (+ `symphonia-adapter-libopus` und optionalen `ffmpeg`-Fallback) sowie eine eigene lock-freie `cpal`-Engine (`rtrb`-Queues, `AudioRenderer` mit 5-ms-Rampen, Crossfade-Seek und samplegenauem Loop). Neben den 10 synthetischen Format-Fixtures entstehen beim Import ein 22,05-kHz-Mono-Analysepuffer, der geräteangepasste Wiedergabepuffer (`rubato` Sinc), der BLAKE3-Datei-Hash und die `i16`-Peaks-Pyramide (Level 0 = 128 Frames/Bucket). Im Frontend lassen sich Beats über Menü/Button (`tauri-plugin-dialog`) und ganzes Fenster (`onDragDropEvent`) importieren, zeigen währenddessen eine Skeleton-Wellenform mit bestimmtem Fortschritt und Abbruch-Option, erzeugen ein unbenanntes Projekt nach §2.3 (Titel aus Tags oder Dateiname) und spielen in `TransportBar` ohne per-Frame-React-Renders über einen DOM-`ref` sowie in `TimelinePreview` mit echten Pyramiden-Peaks ab.
>
> **Abweichungen vom Plan:**
> - 🔧 Korrektur: Fehlercodes verwenden `camelCase` (`notFound`, `unsupportedFormat`, `corruptFile`, `tooLong`, `audioDevice`, `cancelled`) statt `snake_case` — Grund: `lwh-core::ErrorCode` und `src/lib/errors.ts` nutzen bereits durchgängig `camelCase` — Auswirkung: einheitliche i18n-Schlüssel (`errors.*` und `errors.*WithFile`).
> - 🔧 Korrektur: Explizites ISO-MP4-`elst`-Edit-List-Trimming in `decode.rs` (`read_mp4_edit_trim`) — Grund: `symphonia-codec-aac` 0.6 trimmt Encoder-Priming/-Padding bei `.m4a` nicht automatisch, was die ± 10-ms-Toleranz gesprengt hätte — Auswirkung: alle 10 Fixtures dekodieren innerhalb ± 10 ms zu `ffprobe`.
> - 🔧 Korrektur: `TauriBackend` normalisiert `specta`-`f64`-Felder (`number | null`) an der IPC-Grenze auf strikte `number`-Typen (`src/lib/project/types.ts` leitet direkt von `bindings.ts` ab) und `command-bus.ts` dedupliziert innerhalb von 150 ms nur noch das Paar `menu ↔ keyboard` statt `ui ↔ keyboard` — Grund: ein Button-Klick auf Play mit sofortiger Pause per Leertaste (< 150 ms) wäre sonst verworfen worden (D29/R10) — Auswirkung: UI + Tastatur direkt hintereinander reagieren ohne Aussetzer.
> - 🔧 Korrektur: `cmake` explizit in `LINUX_DEPS` von `.github/workflows/ci.yml` ergänzt — Grund: `opusic-sys` kompiliert `libopus` über CMake — Auswirkung: stabiler Linux-CI-Build.
> - ✨ Verbesserung: `audioStore.ts` trennt grobe Statuswechsel (`playbackState`, `durationSec`, `loop`) von ~30-Hz-Positionsupdates (`subscribePlaybackPosition` + `getPlaybackPosition()`), sodass `TransportBar` die Zeit ohne React-Re-Renders direkt über einen DOM-`ref` aktualisiert (§3.7 Regel 11); `TimelinePreview` zeichnet zusätzlich das innere RMS-Band und `LyricSheet` eine ruhige Leer-Meldung vor der Strukturerkennung.
> - ✨ Verbesserung: Das vollständige Projekt-Domänenmodell (`lwh-core::project`) ist bereits in Rust mit `specta` definiert und generiert statt erst in S09.
>
> **Angepasste spätere Schritte:** S04, S09 (je `✎ S03`)
> **Verifikation:** `pnpm check` ✅ (`prettier`, `eslint`, `tsc`, `vitest`: 17 Dateien / 232 Tests, `cargo fmt`, `cargo clippy --all-targets -- -D warnings`, `cargo test --workspace`: 64 Tests = 40 `lwh_lib` + 1 `bindings` + 23 `lwh_core`, `vite build`) · `pnpm tauri build` ✅ (`LWH_0.1.0_x64_en-US.msi` 5,00 MiB, `LWH_0.1.0_x64-setup.exe` 3,48 MiB) · `pnpm test:ui` ✅ (24 Playwright-Tests hell/dunkel × DE/EN, kompakt 980 px, 200 % Zoom 480 CSS-px, macOS-Layout, Import + Play/Pause-Simulation; Screenshots geprüft) · Release-Benchmark 4-min-MP3 (320 kbps, erzeugt per `ffmpeg`) inkl. Peaks: **358 ms bei 44,1 kHz** bzw. **894,5 ms bei 48 kHz** Resampling (`< 2 s` ✅, `cargo test --release -p lwh-core benchmark_4min_320kbps_mp3_import -- --ignored`) · Live-Smoke-Test mit Release-Exe (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`, portable Mode + CDP): echte WASAPI-Geräteliste, Import + `audio_peaks` aller 10 Fixtures sowie `playback_{play,seek,set_loop,pause}` mit 0 Konsolen- und Logfehlern. Werkzeug-/Crate-Versionen: Rust `1.100.0`, CMake `4.4.4`, `symphonia 0.6.1`, `symphonia-adapter-libopus 0.3.0`, `rubato 5.1.0`, `cpal 0.18.2`, `rtrb 0.4.1`, `blake3 1.8.9`, `tauri-plugin-dialog 2.9.0`.
> **Design-Checkliste §3.11:** ✅ mit Einschränkungen — hell/dunkel und DE/EN in Screenshots & Kontrast-Test geprüft · Tastaturbedienung, Fokusring, deaktivierte/aktive Menü- und Toolbar-Einträge, Loading-Skeleton + Abbruch, Empty- und Error-Zustände (mit Lösungshinweis) sowie Zero-Rerender-Zeitupdate per `<Profiler>` verifiziert · System-Hell/Dunkel-Wechsel während der Laufzeit, physisches USB-Interface-Abziehen im Betrieb sowie macOS/Linux mangels Hardware/Laufzeitlauf nur per Code/`MockBackend` bzw. CI-Vorbereitung abgedeckt.
> **Bekannte Probleme / offene Punkte:** Physisches Hot-Unplug eines Audio-Geräts wurde über Engine-Recovery-Pfade und `MockBackend`-Integrationstest geprüft, nicht am real abgesteckten DAC; macOS/Linux-Builds und -Geräte werden erst über CI bzw. auf Zielsystemen getestet.
> **Hinweise für den nächsten Schritt:**
> - `src/store/audioStore.ts` (`getPlaybackPosition`, `subscribePlaybackPosition`, `useAudioStore`) und `src/features/import/useAudioBridge.ts` halten die aktive `subscribePlayback`-Verbindung; `AudioClock` aus S04 kann direkt darauf aufsetzen.
> - `backend.getAudioPeaks(level)` liefert gepackte `i16`-Tripel `[min, max, rms]`, die Pyramiden-Metadaten stehen in `useAudioStore.getState().peaksInfo`.
> - `getAudioDevices`, `setAudioDevice`, `playbackSeek`, `playbackSetLoop`, `playbackSetVolume` und `Settings.audioOutputDevice` existieren bereits in Rust, `TauriBackend` und `MockBackend` — in S04 fehlen nur noch Audio-Einstellungs-UI, interaktive Canvas-Timeline und die weiteren Transport-Steuerelemente.

---

### S04 – Timeline & Transport: Wellenform, Playhead, Zoom, Loop

**Ziel:** Interaktive, zoombare Wellenform mit flüssigem Playhead, Transportleiste und Loop-Bereichen.
**Voraussetzungen:** S03.

**Aufgaben**
- [x] `AudioClock` (Frontend): abonniert den Status-Channel, interpoliert per `performance.now()` (Abweichung < 20 ms sanft nachführen, größere springen), optimistisches Seek; Pub/Sub für rAF-Konsumenten ohne React-Renders; ein zentraler rAF-Loop, der nur bei Wiedergabe oder laufender Animation aktiv ist (§3.7 Regel 11).
- [x] Canvas-Wellenform: HiDPI (`devicePixelRatio`), Pyramiden-Level nach Samples/Pixel, Peak + RMS zweifarbig, gespielter Teil heller; statische Ebene nur bei Zoom/Scroll/Resize neu zeichnen; Playhead als DOM-Element mit `transform: translateX()`.
- [x] Zoom: ⌘/Strg + Mausrad bzw. Trackpad-Pinch (am Zeiger verankert), horizontales Scrollen (Trackpad, Umschalt + Rad), „Ganzen Song zeigen“, Zoom-Befehle im Ansicht-Menü; Bereich vom ganzen Song bis ≈ 2 s sichtbar.
- [x] Mitlaufen: die Ansicht folgt dem Playhead seitenweise, pausiert bei manuellem Scrollen, setzt bei Play/Seek wieder ein (Umschalter).
- [x] Lineal mit Zeitmarken (Takte folgen in S05).
- [x] Klick = Seek; Ziehen im Lineal = Loop-Bereich; Loop-Kanten verschiebbar; Loop an/aus.
- [x] Transportleiste (§3.3): Zurück (Anfang bzw. Loop-Start), Play/Pause, Vor/Zurück, Zeit „0:42,31 / 3:12“ (Mono, tabellarisch, per Ref aktualisiert), Platzhalter Takt · Schlag, Loop, Lautstärke (relativ).
- [x] Shortcuts laut §3.8 (Play/Pause, Loop, Zoom) + Pos1/Ende und ←/→ bei Timeline-Fokus.
- [x] Barrierefreiheit: Timeline als `role="slider"` mit `aria-valuetext`, Tastaturbedienung, Fokusring.
- [x] Einstellungsbereich „Audio“: Ausgabegerät, Lautstärke.
  ✎ S02: Platzhalter-Bereiche in `src/features/settings/SettingsApp.tsx` ersetzen; `TimelinePreview` (statische SVG-Vorschau) durch den Canvas-Renderer ersetzen; `MockPlaybackClock` (`src/lib/demo/`) als Demo-Uhr für `AudioClock` nutzen; Splitter-Höhe `panelLayout.timelineHeight` (120–360) existiert bereits.
  ✎ S03: `backend.getAudioPeaks(level)`, `backend.playbackSeek`/`SetLoop`/`SetVolume`, `backend.getAudioDevices`/`setAudioDevice`, `Settings.audioOutputDevice` sowie `subscribePlaybackPosition`/`peaksInfo` in `src/store/audioStore.ts` existieren bereits.

**Tests**
- [x] Viewport-Mathematik (Zeit ↔ Pixel, Zoom-Verankerung, Level-Wahl), AudioClock-Interpolation (Fake-Timer), Loop-Interaktionen (Testing Library), Screenshot-Test im Demo-Modus (optional).

**Akzeptanzkriterien**
- [x] Playhead läuft mit 60 fps ruckelfrei; keine React-Renders pro Frame (Profiler geprüft).
- [x] Ohne Wiedergabe ist kein rAF-Loop aktiv.
- [x] Zoom/Scroll flüssig mit einer 10-min-Datei.
- [x] Loop per Maus und Tastatur nutzbar.
- [x] Design-Checkliste §3.11 bestätigt.

**Commit:** `feat(S04): waveform timeline, audio clock and transport controls`

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Antigravity · **Commit:** `feat(S04): waveform timeline, audio clock and transport controls`
>
> **Zusammenfassung:** LWH besitzt jetzt eine interaktive, HiDPI-fähige Canvas-Wellenform-Timeline (`Timeline`, `viewport.ts`, `waveform-draw.ts`) mit zentraler `AudioClock` (`src/lib/audio/audio-clock.ts`). Die `AudioClock` interpoliert zwischen den ~30-Hz-Statusupdates (sanfte exponentielle Nachführung bei Drift < 20 ms ohne Rückwärtssprung, sofortiger Sprung bei ≥ 20 ms, optimistisches Seek mit Schutz gegen veraltete In-Flight-Pakete) und betreibt genau einen zentralen `requestAnimationFrame`-Loop, der ohne Wiedergabe/Animation sowie bei verborgenem Fenster ruht. Die Timeline unterstützt am Zeiger bzw. Playhead verankerten Zoom (bis ≈ 2 s), horizontales Scrollen, seitenweises Mitlaufen, Klick-/Drag-Seek, Loop-Ziehen im Lineal, verschiebbare & per Tastatur bedienbare Loop-Kanten-Slider sowie alle `view.*`/`playback.*`-Menü- und Shortcut-Befehle (inkl. nativer `CheckMenuItem`-Häkchen); in der Transportleiste und im neuen Einstellungsbereich „Audio“ sind relative Lautstärke (persistent als `audioVolume` 0–100) und Ausgabegerät voll nutzbar.
>
> **Abweichungen vom Plan:**
> - 🔧 Korrektur: `[role="slider"]` aus `PLAIN_KEY_OWNERS` in `src/lib/shortcuts/keyboard.ts` entfernt — Grund: nach einem Klick auf die Timeline (Fokus auf `role="slider"`) oder den Lautstärke-Regler hätte `ownsPlainKeys` die Leertaste (Play/Pause) blockiert — Auswirkung: `Leertaste` startet/pausiert auch bei fokussierter Timeline oder fokussiertem Lautstärke-Regler (`keyboard.test.ts` + `Timeline.test.tsx`).
> - ✨ Verbesserung: `audioVolume: u32` (`0..=100`, Standard `100`) als persistente Einstellung in Rust (`settings.rs`, `commands/settings.rs`, `lib.rs`), `default-settings.json` und `bindings.ts` ergänzt, sowie sofortiges Snap-Verhalten von `AudioRenderer::SetVolume` im pausierten Zustand (`render.rs`) — Grund: Transportleiste (Hauptfenster) und Einstellungsbereich „Audio“ (eigenes Fenster) teilen so dieselbe Quelle der Wahrheit über `settings://changed` — Auswirkung: Lautstärke überlebt Neustarts und bleibt fensterübergreifend synchron.
> - ✨ Verbesserung: Gespielter Wellenform-Anteil wird als zweite statische HiDPI-Canvas-Ebene (gleiche `Path2D`-Geometrie, `--lwh-text-2`/`--lwh-text-1`) einmal bei Zoom/Scroll/Resize gezeichnet und im rAF-Loop ausschließlich per `clip-path: inset(…)` verschoben; `ensurePeakLevel` lädt feinere Pyramiden-Levels bei Bedarf nach und fällt währenddessen verzögerungsfrei auf bereits gecachte gröbere Levels zurück — Grund: 60 fps ohne Canvas-Neuzechnung pro Frame und ohne Flackern beim Zoomen.
> - ✨ Verbesserung: Native Toggle-Befehle (`view.followPlayhead`, `playback.toggleLoop`, …) nutzen `CheckMenuItem` im Systemmenü (`registry.ts`, `menu-model.ts`, `tauri-menu.ts`), und `Timeline` ergänzt zwei fokussierbare Loop-Kanten-Slider (`role="slider"`), `I`/`O`/`[`/`]`-Kürzel bei Timeline-Fokus sowie ein Rechtsklick-Kontextmenü; `TransportBar` verwendet `useOptionalBackend()` für isolierte Tests und belässt `playback.previousBar`/`nextBar` wie im Plan vorgesehen bis S05 deaktiviert.
>
> **Angepasste spätere Schritte:** S05 (`✎ S04`)
> **Verifikation:** `pnpm check` ✅ (`prettier`, `eslint --max-warnings 0`, `tsc`, `vitest`: 20 Dateien / 254 Tests, `cargo fmt`, `cargo clippy --all-targets -- -D warnings`, `cargo test --workspace`: 64 aktive Tests = 40 `lwh_lib` + 1 `bindings` + 23 `lwh_core`, 1 ignorierter Benchmark, `vite build`) · `pnpm tauri build` ✅ (`LWH_0.1.0_x64_en-US.msi` 5,02 MiB, `LWH_0.1.0_x64-setup.exe` 3,49 MiB) · `pnpm test:ui` ✅ (28 Playwright-Tests hell/dunkel × DE/EN, kompakt 980 px, 200 % Zoom 480 CSS-px, macOS-Layout, Timeline-Zoom/-Seek/-Loop, Settings-Audio; Screenshots geprüft und Playhead-/Loop-Handle-Abstände nachgeschliffen) · 10-Minuten-Wellenform-Benchmark (600 s @ 44,1 kHz, 2000 physische px) in WebView2: `0,1–0,3 ms` je Zoom-/Pan-Redraw · Live-Smoke-Tests (`pnpm tauri dev` + portable Release-Exe mit CDP): reale WASAPI-Geräteliste, Import `click_120bpm.mp3`, `audio_peaks(0)`, `playback_{play,seek,set_loop,pause}`, `settings_update` (`audioVolume: 75` in `settings.json`), Einstellungsfenster-Audio-Tab, 0 Konsolen-, Seiten- und Logfehler, 0 Panics. Werkzeugversionen wie §4.1 (Node `v26.14.0`, pnpm `12.21.0`, Rust `1.100.0`, CMake `4.4.4`, ffmpeg `9.1`, Python `3.14.10`, gh `2.106.1`).
> **Design-Checkliste §3.11:** ✅ mit Einschränkungen — hell/dunkel in Kontrast-Test + Playwright-Screenshots geprüft (`tokens.css`-Tokens per `readTimelineColors`) · Tastaturbedienung, `-outline-offset-2`-Fokusring, `CheckMenuItem`-Menüeinträge und deaktivierte S05+-Einträge verifiziert · Zero-Rerender-Playhead per `<Profiler>` in `Timeline.test.tsx` + `TransportBar` in `ImportFlow.test.tsx` verifiziert · DE/EN-Parität grün · kompakte Breite (`980 px`) und `200 %` Zoom (`480 CSS-px`) geprüft · Review gegen `apple-design` (`playing-audio.md`, `sliders.md`, `pointing-devices.md`), `emil-design-eng` und `modern-web-guidance` durchgeführt (Playhead-Cap/0:00-Abstand und Loop-Handle-Positionierung anhand der Screenshots korrigiert) · macOS/Linux-Menüs und echte Trackpad-Pinch-Hardware nur per Code/CI bzw. Wheel-Simulation abgedeckt.
> **Bekannte Probleme / offene Punkte:** macOS/Linux und physisches Trackpad-Pinch bleiben bis zu einem Lauf auf Zielhardware über Wheel-/Unit-Tests bzw. CI-Matrix abgedeckt.
> **Hinweise für den nächsten Schritt:**
> - `src/features/timeline/Timeline.tsx` (Ruler + Canvas-Container + `viewportRef`) und `src/features/timeline/waveform-draw.ts` (`readTimelineColors`) sowie `viewport.ts` (`timeToX`/`xToTime`) liefern alle Koordinaten und Canvas-Hooks für Taktlinien, Beatlinien, Taktnummern im Lineal und „Vorlauf“ in S05.
> - `audioClock` in `src/store/audioStore.ts` stellt mit `subscribePlaybackPosition` und `startAnimation` den zentralen rAF-Loop bereit, an den auch das visuelle Metronom (Transport-Schlagpunkte) in S05 direkt per DOM-Ref anschließen kann.
> - `playback.previousBar` und `playback.nextBar` warten in `registry.ts` und `TransportBar.tsx` auf ihre S05-Handler; nach dem Anlegen eines Taktrasters in S05 auch den Takt-Platzhalter in `TransportBar.tsx` sowie `aria-valuetext` der Timeline um Takt/Schlag erweitern.

---

### S05 – Tempo, Beat-Grid & Taktart + Metronom

**Ziel:** Automatische BPM-, Beat- und Downbeat-Erkennung, editierbares Taktraster, Metronom und taktbasierte Navigation.
**Voraussetzungen:** S04.

**Aufgaben – `lwh-core::analysis`** (auf dem 22,05-kHz-Monopuffer)
- [x] STFT (realfft; Fenster 2048, Hop 256), Log-Mel-Spektrum (z. B. 96 Bänder); Features für S06 cachebar.
- [x] Onset-Stärke: Spectral Flux (halbwellengleichgerichtet) gesamt, Tiefband (Kick, < 150 Hz) und Hochband (Snare/Hi-Hat).
- [x] Tempo: Autokorrelation/Tempogramm 50–220 BPM mit Log-Normal-Prior gegen Oktavfehler; Kandidaten inkl. × 2, ÷ 2, × ⅔ mit Scores.
- [x] Beat-Tracking per dynamischer Programmierung (Ellis 2007), danach robuster Fit eines **konstanten** Rasters (IRLS/RANSAC) → präzise BPM (auf ganze/halbe BPM einrasten, wenn der Fehler minimal ist) + Phase (D09).
- [x] Taktart & Downbeat: Kandidaten 4/4, 3/4 (optional 6/8, 2/4) × Phasen; Score aus Tiefband-Onsets auf Downbeats, Harmoniewechseln an Taktgrenzen und Akzentmustern; Konfidenz.
- [x] Ergebnis `GridAnalysis { bpm, beats_per_bar, beat_unit, first_downbeat_sec, confidence, bpm_candidates, tempo_stability }`; Hinweis bei instabilem Tempo.
- [x] Ausführung im Hintergrund mit Fortschritt und Abbruch; Cache `analysis/<hash>-v<algo>.json` im Cache-Ordner.
- [x] CLI: `cargo run -p lwh-core --release --example analyze -- <datei>` → BPM, Kandidaten, Downbeat, Taktart, Konfidenz, Laufzeiten.

**Aufgaben – Engine & UI**
- [x] Metronom im Rust-Mixer: vorberechnete Klicks (Downbeat akzentuiert), samplegenau aus den Rasterparametern, eigene Lautstärke (`engine_set_grid`, `engine_set_metronome`).
- [x] Raster auf der Wellenform: Taktlinien mit Taktnummern (ab Takt 1), Beatlinien ab genügend Zoom, Bereich „Vorlauf“ vor dem ersten Downbeat.
- [x] Raster bearbeiten: BPM-Feld (Eingabe, Scrubbing, Pfeiltasten ± 0,01 / ± 1), × 2 / ÷ 2, Tap-Tempo (T), Taktart-Auswahl, „Downbeat hier setzen“ (Kontextmenü an Klick-/Playhead-Position), Versatz verschieben (⌥/Alt-Ziehen im Lineal, Nudge ± 1 / ± 10 ms), Raster sperren.
- [x] Toolbar-Chip „92 BPM · 4/4“ öffnet ein Raster-Popover.
- [x] Transport: „Takt 13 · 2“, ⌥/Alt + ←/→ springt taktweise, Seek rastet auf Beats (⌥/Alt beim Klick = frei), visuelles Metronom (Punkte je Schlag), Metronom-Schalter (K).
  ✎ S04: `Timeline.tsx` (Ruler, `viewportRef`), `waveform-draw.ts` (`readTimelineColors`), `viewport.ts` (`timeToX`/`xToTime`) und `audioClock` (`subscribePlaybackPosition`) bilden die Grundlage; `playback.previousBar`/`nextBar` in `TransportBar.tsx` und Takt-Platzhalter warten auf das Raster.
- [x] Globale Undo/Redo-Historie (D21): Befehlsmuster `{ labelKey, do, undo }`, zentraler Router für Menü und Shortcuts, benannte Einträge („Rückgängig: BPM ändern“); Rasteränderungen sind die ersten Einträge.
  ✎ S02: Der Router-Anfang steht in `src/app/useAppCommands.ts` (`edit.undo`/`edit.redo`: Textfeld → `execCommand`); dort die globale Historie anschließen und über `labelKey` „Rückgängig: …“ setzen sowie `enabled` nach Stapelzustand. `NumberField` (Scrubbing, Pfeiltasten, Dezimalkomma) liegt in `src/components/ui/`.
- [x] Erneut analysieren mit Bestätigung, wenn das Raster manuell geändert wurde (rückgängig machbar).

**Tests**
- [x] Synthetische Signale im Test erzeugt: Klick-Tracks 60/75/92/120/140/174 BPM mit Versatz, 3/4 mit Akzent, Swing-Achtel, mit rosa Rauschen → BPM ± 0,1, erster Downbeat ± 15 ms, Taktart korrekt.
- [x] Engine: Klickpositionen exakt auf den Rasterframes.
- [x] Undo/Redo-Stack (Unit-Tests).

**Akzeptanzkriterien**
- [x] Testschwellen erreicht; Raster-Analyse eines 4-min-Tracks < 3 s (Release).
- [x] Metronom hörbar synchron; Raster-Änderungen sofort sichtbar und rückgängig machbar.
- [x] Zweites Öffnen derselben Datei nutzt den Cache.
- [x] Stellt der Nutzer echte Beats bereit: CLI-Ergebnisse im Erledigt-Block notieren (Dateien nicht committen).

**Commit:** `feat(S05): tempo, beat grid and meter detection with metronome`

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Muse Ember 1.1 Free (OpenCode) · **Commit:** `feat(S05): tempo, beat grid and meter detection with metronome`
>
> **Zusammenfassung:** LWH erkennt jetzt automatisch Tempo, Beats, Downbeat und Taktart: `lwh-core::analysis` rechnet STFT (2048/Hop 256, realfft) mit Log-Mel (96 Bänder) und Spectral-Flux-Onsets (gesamt/tief/hoch), schätzt das Tempo per Tempogramm mit Log-Normal-Prior, verfolgt Beats per DP (Ellis) für die besten Kandidaten (inkl. ×2/÷2/×⅔), fittet ein konstantes Raster robust (IRLS, BPM-Snap auf ganze/halbe Werte) und wählt Taktart/Downbeat über Tiefband-Flux **und** -Energie; die Downbeat-Phase wird im Zeitbereich gegen RMS-Anstiege feinjustiert. Die Analyse läuft abbrechbar im Hintergrund mit Fortschritt, wird als `<hash>-v1.json` im Cache-Ordner zwischengespeichert und startet automatisch nach dem Import; das Metronom mischt samplegenau akzentuierte Klicks in der Rust-Engine (`engine_set_grid`/`engine_set_metronome`). In der UI zeigt die Timeline Takt-/Beatlinien mit Taktnummern und Vorlauf-Schattierung, der Toolbar-Chip öffnet ein Raster-Popover (BPM-Scrubbing, ×2/÷2, Tap-Tempo per `T`, Taktart, Nudge, Sperren, Kandidaten), Seek rastet auf Beats (Alt = frei), Alt+←/→ springt taktsweise, das visuelle Metronom läuft als DOM-Punkte über den zentralen rAF-Loop – und alle Rasteränderungen gehen als benannte Einträge in die neue globale Undo-/Redo-Historie (D21/D37).
>
> **Abweichungen vom Plan:**
> - 🔧 Korrektur: `barSeconds` zählt jetzt Beat-Einheiten statt Viertelnoten (D35) — Grund: die alte Formel (`× 4/beatUnit`) halbierte 6/8-Takte falsch und widersprach §2.3 (`barSec = beatsPerBar × 60/bpm`); `EngineGrid::beat_sec` und die Analyse-Feinausrichtung sind angeglichen — Auswirkung: 4/4 unverändert, 6/8/2/4 jetzt konsistent (`bpm` = Achtel bei 6/8).
> - 🔧 Korrektur: Downbeat-Zeit nicht aus dem STFT-Frame, sondern kalibriert (Flux-Peak ≈ 90 % des Fensters, D36) + Zeitbereichs-Feinjustierung — Grund: gemessener Bias −37 ms bzw. ±25 ms Streuung über den Hop; ohne Kalibrierung hält kein synthetischer Fall die geforderten ±15 ms — Auswirkung: Regressionstests pinnen Kalibrierung (±12 ms) und Downbeat (±15 ms bei 60–174 BPM).
> - ✨ Verbesserung: Taktart-Score kombiniert Tiefband-Flux **und** Tiefband-Energie (`AnalysisFeatures.low_energy`, auch für S06 nutzbar) — Grund: Flux allein meldet auch die Attack-Transiente hoher Klicks als „tief“ (Synthetic-Test zeigte 4/4- statt 3/4-Sieg); mit Energie trennt das Verhältnis klar (1,48 vs. 0,93) — Auswirkung: 3/4-Test, Downbeats in 4/4 unter rosa Rauschen korrekt.
> - ✨ Verbesserung: Kontinuierliche Edits werden live angewendet und nach 700 ms als ein Historien-Eintrag committet (D37; BPM-Scrub im `NumberField`, Alt-Ziehen im Lineal, Nudge-Buttons, Tap-Tempo erst nach Tipp-Pause) — Grund: sonst erzeugt jede Scrub-Bewegung einen Undo-Schritt; Tap-Tempo (T) gilt erst nach der Pause als eine Änderung.
> - ✨ Verbesserung: Tempo-Analyse startet automatisch im Hintergrund nach jedem Import (Fortschritt im Toolbar-Analyse-Button und im Popover, abbrechbar) statt nur auf Knopfdruck — Grund: das Raster ist Voraussetzung für Sektionen/Editor (S06/S07) und der Cache macht Wiederholungen nahezu kostenlos; manuelle/sperrte Raster werden nie still überschrieben (Bestätigungsdialog, rückgängig machbar).
> - ⏩ Verschoben: „Hinweis bei instabilem Tempo“ als UI-Warnung → nur `tempo_stability`/`confidence` im Popover (Zahlen, kein separates Badge) — Grund: Warnschwelle ohne echte Musik-Daten nicht seriös kalibrierbar; bei S06 mit Struktur-UI erneut prüfen → B14.
>
> **Angepasste spätere Schritte:** S06 (`✎ S05`: `AnalysisFeatures` mit Mel/Onsets/`low_energy` wiederverwenden statt neuer STFT; Cache liegt in `<cache>/analysis/`)
> **Verifikation:** `pnpm check` ✅ · `pnpm tauri build` ✅ (MSI 5,22 MiB, NSIS 3,58 MiB) · `pnpm test:ui` ✅ (32 Playwright-Tests inkl. neuem Grid-Popover-/Metronom-Szenario, Screenshots hell/dunkel × DE/EN geprüft) · Tests: 77 Rust (44 `lwh_lib` + 1 `bindings` + 32 `lwh_core`, 1 ignorierter S03-Benchmark) / 268 TS · Release-CLI an synthetischem 4-min-Track (92 BPM, per Skript erzeugt, nicht eingecheckt): **943 ms** (< 3 s ✅), 92,00 BPM, Downbeat 0,398 s (Soll 0,400 s), 4/4. · Live-Smoke der portablen Release-Exe (CDP): echter Import `click_120bpm.mp3` + `analysis_grid` über IPC (120 BPM, Konfidenz 0,75), zweiter Aufruf in 1 ms aus dem Cache, `engine_set_grid`/`engine_set_metronome`/`playback_play|pause` über reale WASAPI-Ausgabe, 0 Konsolen-/Logfehler; Cache-Datei unter `data/cache/analysis/` angelegt (portabel). Werkzeugversionen wie §4.1; neu: `rustfft 6.4.1`, `realfft 3.5.1`, `num-complex 0.4.6` (permissiv, MIT/Apache-2.0).
> **Design-Checkliste §3.11:** ✅ mit Einschränkungen — hell/dunkel × DE/EN in Playwright-Screenshots geprüft (Rasterlinien danach in der Deckkraft abgeschwächt) · Kontrast-Test grün, nur Token-Farben (`--lwh-text-2`/`--lwh-border` für Rasterlinien) · Popover/TTastatur: alles per Tastatur erreichbar (T, K, Alt+←/→, Strg+Z mit benannten Menü-Einträgen), Fokusringe vorhanden, Timeline-`aria-valuetext` jetzt mit Takt/Schlag · DE/EN-Parität grün (inkl. `history.*`-Menütexte) · kompakte Breite/200 % über bestehende Playwright-Szenarien mitgeprüft · keine React-Renders pro Frame (Beat-Punkte/Position per DOM-Ref im zentralen rAF-Loop) · Review gegen apple-design/emil-design-eng-Regeln aus §3 durchgeführt (Popover skaliert vom Chip, kein Tooltip-Flicker, direkte Manipulation ohne Animation).
> **Bekannte Probleme / offene Punkte:** Echte Musik-Beats vom Nutzer stehen noch aus (CLI-Ergebnisse synthetisch dokumentiert); die 3-s-Uniform-Fixture `click_120bpm.mp3` (ohne Akzente) liefert 2/4 – bei akzentlosen Loops ist die Taktart prinzipiell mehrdeutig, Prior + Kandidatenliste mildern das. Die ±15-ms-Genauigkeit ist auf synthetische Klicks kalibriert; reale Tracks können größere Phasenfehler zeigen – manuelle Versatz-Korrektur (Alt-Ziehen/Nudge) ist der vorgesehene Ausgleich.
> **Hinweise für den nächsten Schritt:**
> - `lwh_core::analysis::extract_features` liefert `AnalysisFeatures { onset_total/low/high, low_energy, mel (96×frames), rms }` – S06 baut Chroma/Timbre/Vocal-Space darauf auf statt einer zweiten STFT; der Analyse-Cache (`analysis_cache_file_name`, `ANALYSIS_ALGO_VERSION`) liegt im Tauri-Command `analysis_grid`, nicht in lwh-core.
> - `Grid` bleibt konstantes Tempo (D09/D35): `bpm` zählt Beat-Einheiten; Helfer in `src/lib/grid/grid-math.ts` (Position/Snap/Bar-Navigation/Tap) und `src/store/grid-actions.ts` (`applyGrid`/`applyGridLive`/`commitLiveGridEdit` mit `GRID_HISTORY_LABELS`) für alle weiteren Raster-/Strukturedits wiederverwenden; neue History-Kinds einfach in `GRID_HISTORY_LABELS` + `history.*` (DE/EN) ergänzen.
> - Engine: `engine_set_grid`/`engine_set_metronome` sind verdrahtet; Metronom-Klicks hängen an `frame_pos` und überleben Seek/Loop/Stream-Rebuild (Renderer-Tests). Der Einzähler (S08) kann auf demselben Klick-Mechanismus im Pre-Roll aufsetzen.
> - Vorsicht Zeile „Downbeat hier setzen“: setzt den ersten Downbeat exakt auf die Klicksekunde (kein Beat-Snap) – Alt-Ziehen/Nudge ±1/±10 ms sind die feinen Wege.

---

### S06 – Songstruktur, Vocal-Space & Sektions-Editing

**Ziel:** Automatische Gliederung in Sektionen, Vocal-Space-Hinweise und komfortable manuelle Korrektur.
**Voraussetzungen:** S05.

**Aufgaben – `lwh-core::analysis`**
- [x] Beat- und taktsynchrone Merkmale: Chroma (12), Timbre (MFCC-artig, 13–20 Koeffizienten), RMS, Tiefbandenergie, Onset-Dichte, spektraler Schwerpunkt.
  ✎ S05: `analysis::extract_features` liefert bereits Log-Mel (96 Bänder), Onset-Hüllen (gesamt/tief/hoch) und `low_energy` – Chroma/Timbre darauf aufsetzen statt neuer STFT; Grid (`bpm` zählt Beat-Einheiten, D35) und `analyze_features` sind die Eingaben für Takt-Synchronisation und Cache (`<cache>/analysis/<hash>-v1.json`, `ANALYSIS_ALGO_VERSION`).
- [x] Selbstähnlichkeitsmatrizen (Chroma, Timbre; Time-Delay-Embedding über 2–4 Takte), Novelty per Checkerboard-Kernel (8–16 Takte), Peak-Picking mit Einrasten auf Taktgrenzen und Prior für 4/8/16-Takt-Längen; Mindestlänge 4 Takte (Intro/Outro 2).
- [x] Segment-Clustering (Blockähnlichkeit, agglomerativ) → Wiederholungsgruppen.
- [x] Typ-Heuristik: Hook = am häufigsten wiederholter Cluster mit hoher Energie; Strophe = wiederholter, längerer, energieärmerer Cluster; Intro/Outro = einmaliges erstes/letztes Segment mit geringer Energie; Bridge = einmaliges Segment in der zweiten Hälfte; Pre-Chorus = kurzes Segment regelmäßig vor Hooks; Drop = energiereichstes einmaliges Segment bzw. Breakdown. Konfidenz je Sektion; automatische Namen („Strophe 1“, „Hook“ …).
- [x] Vocal-Space (Konzept 2.2): je Beat Energieanteil 300 Hz–3 kHz, spektrale Dichte/Flatness in diesem Band und Lautheit → Score 0…1 (1 = viel Platz), geglättet.
- [x] *Optional (✨, günstig, da Chroma vorhanden):* Tonart-Schätzung (Krumhansl-Schmuckler) → Toolbar-Chip „a-Moll“.
- [x] CLI `analyze` gibt die Struktur aus.

**Aufgaben – UI**
- [x] Sektionsspur über der Wellenform: Blöcke (§3.4), Grenzen ziehen (Raster-Einrasten, ⌥/Alt = Beat-genau, Tooltip „Takt 17 · 0:41,5“), Doppelklick = Umbenennen; Kontextmenü: Typ ändern ▸, Umbenennen, An Abspielposition teilen, Mit nächster zusammenführen, Sektion einfügen, Löschen, Sektion loopen, Ab hier abspielen.
- [x] Sektionsliste in der Sidebar (Name, Takte, Zeit, Farbpunkt + Typ-Text): ↑/↓, Enter = anspringen, F2 = umbenennen, Entf = löschen (mit Undo).
- [x] Alle Operationen erhalten die Partitions-Invariante (D10).
- [x] Vocal-Space-Streifen unter der Wellenform (Ansicht-Menü), Tooltip in Worten („Viel Platz für Vocals“).
- [x] Alle Struktur-Operationen in der globalen Undo-Historie mit benannten Einträgen; Ergebnis sichtbar machen (betroffene Sektion kurz hervorheben, ggf. hinscrollen).
- [x] Struktur neu analysieren: Bestätigung, falls manuell bearbeitet; rückgängig machbar.
- [x] Sektion loopen: Doppelklick auf den Block bzw. ⇧⌘L / Strg+Umschalt+L.

**Tests**
- [x] Synthetische Songs (A8–B16–C8–B16–C8 aus Akkordfolgen + Drum-Patterns) → Grenzen ± 1 Takt, gleiche Cluster erkannt, Hook richtig typisiert.
- [x] Property-Tests (fast-check bzw. proptest) für Sektions-Operationen: Partition bleibt erhalten, Undo stellt exakt wieder her.
- [x] Vocal-Space mit bandbegrenztem Rauschen.

**Akzeptanzkriterien**
- [x] Testschwellen erreicht; Struktur-Analyse eines 4-min-Tracks < 5 s (Release).
- [x] Alle Operationen per Maus, Kontextmenü, Menüleiste und Tastatur möglich – mit Undo.
- [x] Design-Checkliste §3.11 bestätigt.

**Commit:** `feat(S06): song structure detection, vocal space and section editing`

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Muse Ember 1.1 Free (OpenCode) · **Commit:** `feat(S06): song structure detection, vocal space and section editing`
>
> **Zusammenfassung:** LWH erkennt jetzt die Songstruktur: `lwh-core` aggregiert die S05-Features taktsynchron (Chroma, MFCC-artiges Timbre, RMS, Onset-Dichte, Tiefbandenergie, spektraler Schwerpunkt aus derselben STFT), findet Grenzen per Novelty-Peak-Picking mit 4/8/16-Längenprior, clustert Sektionen agglomerativ zu Wiederholungsgruppen, typisiert sie per Heuristik (Hook = wiederholter energiereicher Cluster, Intro/Outro/Bridge/Pre-Chorus/Drop) mit Konfidenz und schätzt Vocal-Space je Schlag (Vokalband-Belegung 300 Hz–3 kHz, Flatness, Lautheit) sowie die Tonart (Krumhansl-Schmuckler, Toolbar-Chip „a-Moll“). Die Analyse läuft nach dem Raster automatisch, abbrechbar, mit Fortschritt und eigenem Cache (`<hash>-structure-v1.json`); der CLI gibt die Struktur aus. In der UI lassen sich Sektionsgrenzen auf der Spur ziehen (Tooltip „Takt 17 · …“), Sektionen per Doppelklick/Kontextmenü/Tastatur umbenennen, typisieren, teilen, zusammenführen, einfügen, löschen und loopen – alle Ops als benannte Einträge in der globalen Historie, mit Partitions-Garantie per Property-Tests, plus Vocal-Space-Streifen unter der Wellenform mit Wort-Tooltips.
>
> **Abweichungen vom Plan:**
> - 🔧 Korrektur: Alt-Ziehen an Sektionsgrenzen ist nicht beat-genau committbar — Grund: Sektionen referenzieren Takte (D09/D10), ein Beat-Versatz innerhalb eines Takts ist im Modell nicht darstellbar — Auswirkung: Alt zeigt im Tooltip die beat-gesnappte Zeit, committet wird der nächste Takt; ohne Alt rastet die Grenze direkt auf Takte.
> - 🔧 Korrektur: Doppelklick auf einen Sektionsblock benennt um (statt „Sektion loopen“) — Grund: der Plan verlangt Doppelklick an beiden Stellen; Umbenennen ist die direktere Block-Aktion — Auswirkung: Loopen über Kontextmenü, Menü/Shortcut (⇧⌘L) und Sidebar wie geplant.
> - ✨ Verbesserung: Novelty als kollabierte Checkerboard-Distanz auf Segment-Mittelwerte + lokale Maxima (±2 Takte) statt voller SSM-Faltung (D38) — Grund: derselbe Boundary-Score ohne O(N²)-Speicher; ohne Local-Maxima-Filter werden Peak-Schultern zu Scheingrenzen (im synthetischen Test gemessen) — Auswirkung: synthetische Grenzen exakt, Regressionstests pinnen das.
> - ✨ Verbesserung: Struktur-Analyse startet automatisch nach erfolgreicher Raster-Analyse (wie S05) und löscht nie Text: Re-Analyse übernimmt Lyrics/Timing/BarsPerLine einer Sektion mit gleichem Starttakt, Löschen verschiebt Text nach `orphanedLyrics` (UI dafür in S07) — Grund: kein stiller Datenverlust bei manueller Korrektur.
> - ✨ Verbesserung: Tonart-Chip in der Toolbar (`key.major/minor`, DE „a-Moll“/EN „A minor“ über `lib/structure/key-label.ts`); Vocal-Space/Tonart liegen transient im `audioStore.structureResult` statt im Projektschema — Grund: Schema gehört S09 (Persistenz dann mitdenken).
>
> **Angepasste spätere Schritte:** S07 (✎ S06: Löschen→`orphanedLyrics` und alle Ops/Undo bereits verdrahtet; Editor muss nur synchronisieren), S08 (✎ S06: `playback.loopSection` + `loopSectionById` existieren; Wiederholungszähler „Sektion üben“ bleibt offen)
> **Verifikation:** `pnpm check` ✅ · `pnpm tauri build` ✅ (MSI 5,29 MiB, NSIS 3,64 MiB) · `pnpm test:ui` ✅ (36 Playwright-Tests inkl. neuem S06-Szenario: Boundary-Drag, Inline-Rename, Undo, Key-Chip, Vocal-Streifen; Screenshots hell/dunkel × DE/EN geprüft) · Tests: 83 Rust (44 `lwh_lib` + 1 `bindings` + 38 `lwh_core`, 1 ignorierter S03-Benchmark) / 285 TS · Rust-Synthese (A8–B16–C8–B16–C8, 120 BPM): Grenzen exakt auf Takt 8/24/32/48, B/C-Cluster und Hook korrekt, Vocal-Space trennt Vokalband- von Außerband-Ton deutlich, Tonart C-Dur erkannt. Release-CLI an synthetischem 112-s-Song (Skript erzeugt, nicht eingecheckt): Raster 510 ms, Struktur 484 ms → 4 min hochgerechnet ≈ 1–2 s (< 5 s ✅), 5 Sektionen (Intro/Verse/Hook/Verse/Hook), Key C-Dur. Native Smoke (portable Release-Exe per CDP): `audio_import` + `analysis_grid` + `analysis_structure` über IPC (3-s-Fixture: 28/22/20 ms), Cache-Zweitaufruf 2 ms, Cache-Dateien unter `data/cache/analysis/`, 0 Konsolen-/Logfehler. Werkzeugversionen wie §4.1; keine neuen Dependencies.
> **Design-Checkliste §3.11:** ✅ mit Einschränkungen — hell/dunkel × DE/EN in Playwright-Screenshots geprüft (Sektionsfarben nur aus Tokens, Vocal-Streifen als neutrale Helligkeitsrampe mit Wort-Tooltips, nie nur Farbe: Typ-Text in Sidebar und Track-Labels) · alles per Tastatur: Sidebar ↑/↓/Enter/F2/Entf, Boundary-Slider mit Pfeiltasten, Menü/Shortcuts (Split/Merge/Einfügen/Umbenennen/Löschen/Loopen/Vocal-Space als CheckMenuItem) · Undo mit benannten Einträgen und sichtbarer Hervorhebung der betroffenen Sektion · kompakte Breite/200 % über bestehende Szenarien mitgeprüft · keine React-Renders pro Frame (Vocal-Streifen-Canvas zeichnet nur bei Viewport-/Datenwechsel) · macOS/Linux-Menüs und echte Hardware nur per Code/CI abgedeckt wie in S02–S05.
> **Bekannte Probleme / offene Punkte:** Echte Musik-Beats vom Nutzer stehen noch aus (alle Zahlen synthetisch); der synthetische CLI-Song zeigt, dass gleichmäßige Kicks ohne Akzent die Downbeat-Phase um 2 Schläge verfehlen können (Struktur bleibt tolerant, Grenzen ±1 Takt) – manuelle Raster-Korrektur aus S05 ist der Ausgleich. Raster-Edits nach der Struktur-Erkennung können die Partition rechnerisch über die Audiodauer hinaus strecken (Track-Blöcke werden geklippt, keine Renormalisierung) – beim nächsten „Struktur neu erkennen“ bereinigt. ✎ S06c: behoben — Sektionen werden bei Raster-Änderungen in der Zeit neu verankert (D41). `structureResult` (Vocal/Key) wird noch nicht persistiert (S09).
> **Hinweise für den nächsten Schritt:**
> - Alle Ops liegen in `src/lib/structure/section-ops.ts` (rein, property-getestet) und `src/store/structure-actions.ts` (`splitSection`, `mergeWithNextSection`, `insertAfterSection`, `deleteSectionById` inkl. Orphaning, `renameSectionById`, `changeSectionKindById`, `moveSectionBoundary`, `loopSectionById`, `sectionTimeRange`); der Editor (S07) hängt sich an dieselben Funktionen, `orphanedLyrics` ist bereits befüllt. Auswahl/Highlight/Rename-Request: `useProjectStore` (`selectedSectionId`, `flashSection`, `requestRenameSection` – der SectionTrack konsumiert den Request fürs Inline-Rename).
> - `analyzeStructureFlow(backend, {force})` im `audioStore` liefert `needsConfirmation` bei manuell editierter Struktur (Sidebar-Button mit Dialog ist verdrahtet); `sectionsFromStructureAnalysis` erhält Lyrics bei Re-Analyse. Neue History-Kinds in `SECTION_HISTORY_LABELS` + `history.*` ergänzen.
> - Raster (D35) unverändert: `sectionTimeRange`/`barIndexAtSec` aus `structure-actions`/`section-ops` für Zeile↔Takt↔Zeit in S07/S08 wiederverwenden; Vocal-Werte je Beat liegen in `structureResult.vocalSpace` (Beat 0 = erster Schlag ab `firstDownbeatSec`), Key in `structureResult.key`.

---

### S06b – Tempo-Map: variable Tempo-Erkennung (🔧 Korrektur zu D09)

**Ziel:** Beats, die an manchen Stellen ein anderes Tempo spielen (z. B. schnelleres Intro, Double-Time-Passage), werden als Tempo-Segmente erkannt — Taktlinien, Metronom, Sektions- und Vocal-Space-Zeiten folgen der Karte statt eines Konstant-Rasters. Als 🔧 **Korrektur** zwischen S06 und S07 eingeschoben (Nutzer-Vorgabe): Die Analyse der zwei echten Beats des Nutzers (`C:\Users\zfzfg\Music\OnionMedia\Heruntergeladen\Beats`) zeigte echte Tempo-Wechsel in beiden Dateien; D09 („DAW-Beats sind konstant“) ist damit für die Praxis widerlegt → D39, B01 erledigt.
**Voraussetzungen:** S05, S06.

**Aufgaben**
- [x] Vorab-Analyse der echten Beats mit dem bestehenden Programm (lokale Tempogramm-Spuren, 4‑s-/8‑s-Fenster): „dizzy“: Intro 0–~6 s bei 102 BPM, Hauptteil konstant 86 BPM (globale Analyse fand 86/2‑4, Intro-Taktlinien liefen weg); „it's all my fault“: Intro 0–~8 s bei 85 BPM, Hauptteil 101/102 BPM (global fälschlich 202 Doppel-Taktus). Keine durchgehenden Double-Time-Teile (Onset-Dichte konstant); nur kurze Übergangsfenster (~169 BPM bei „dizzy“ um 52,9 s / 96,9 s) — Kandidatenfilter muss solche Fills verwerfen.
- [x] Modell: `TempoSegment { startBar, bpm, startSec }` in `lwh-core::project::Grid` (`tempo_segments`, serde-default = leer/konstant) + `GridAnalysis.tempo_segments`, `into_grid` übernimmt; piecewise Helfer (`segment_at_bar`, `bar_duration_sec`, `bar_start_sec`, `beat_time_sec`, `bar_index_at_sec`, `beat_index_at_sec`, `bar_start_times`) mit Unit-Tests (inkl. Konstant-Kompatibilität).
- [x] Detektion in `lwh-core::analysis` (`detect_tempo_segments`, D39): Fenster-Tempogramm-Runs > 4,5 % Abweichung → lokaler Grid-Fit (DP + IRLS + Snap) → Verifikation per `score_grid_range` gegen das globale Raster → Segment-Assemblierung mit Downbeat-Paar-Grenze → Phasen-Feinschliff pro Segment (`refined_shift_sec`); Analyse-Cache-Version 1 → 2.
- [x] Struktur-Analyse piecewise: `total_bars_for`, Bar-Aggregation und Vocal-Space pro Beat nutzen `bar_start_times`/`beat_time_sec` statt konstanter Bar-/Beat-Länge.
- [x] Engine: `EngineGrid.tempo_segments` (`EngineTempoSegment`), Klick-Events werden segmentweise gebaut (Renderer-Test mit Tempo-Wechsel).
- [x] Frontend: `grid-math.ts` vollständig piecewise (`positionAt` inkl. `bpm`, `snapToBeat/Bar`, `next/previousBarSec`, `beatTimeSec`, `barIndexAtSec`; `withBpm` löscht die Karte, `shiftGrid` verschiebt alle Starts); `types.ts` (`tempoSegmentsOf`, `tempoSegmentAtBar`, `barSecondsAt`, `barStartSec` piecewise); `waveform-draw` (Rasterlinien + Taktzahlen), `SectionTrack`, `VocalSpaceStrip`, `sectionTimeRange`, `section-ops`, Timeline-Kontextmenü, Mock-Struktur auf die Helfer umgestellt; Grid-Popover zeigt die erkannten Wechsel (DE/EN) mit Hinweis, dass manuelles Tempo die Karte ersetzt.
- [x] CLI (`examples/analyze`) gibt die Segmente aus; Bindings neu generiert (`pnpm bindings`).

**Tests**
- [x] Synthetischer Zwei-Tempo-Track (4 Takte 120 BPM → 16 Takte 90 BPM): Segmente, BPMs ±2, Wechsel bei Takt 4 ±1 und ±80 ms erkannt; Konstant-Track (120 BPM, 30 s) liefert keine Segmente.
- [x] Rust: `project::Grid` piecewise (Bar-/Beat-Zeiten, Sekunde→Takt über die Grenze), `structure::total_bars_for` mit Segmenten, Engine-Klicks folgen der Karte (kein Klick auf alter Rasterposition).
- [x] TS: `grid-math` piecewise (Position/Snap/Navigation über die Grenze, Shift aller Starts), `section-ops::barIndexAtSec` mit Segmenten.

**Akzeptanzkriterien**
- [x] Beide echten Beats segmentieren korrekt (Zahlen unten); Konstant-Beats bleiben segmentfrei (synthetischer Regressionstest).
- [x] `pnpm check` grün; Raster-Analyse bleibt im 3‑s-Budget (2‑min-Tracks < 0,65 s gemessen).

**Commit:** `feat(S06b): tempo-map detection for sections with different tempo`

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Muse Ember 1.1 Free (OpenCode) · **Commit:** `feat(S06b): tempo-map detection for sections with different tempo`
>
> **Zusammenfassung:** LWH erkennt jetzt Tempo-Wechsel innerhalb eines Beats: Die Raster-Analyse vergleicht gleitende Fenster-Tempi mit dem globalen Fit, verifiziert abweichende Regionen mit einem eigenen Grid-Fit und baut eine Tempo-Map (`tempo_segments`) — begrenzt auf das nächste gemeinsame Downbeat-Paar, mit feinjustierter Phase je Segment. Raster, Metronom (Engine), Struktur- und Vocal-Space-Analyse sowie alle Frontend-Zeitumrechnungen laufen piecewise über die Karte; das Grid-Popover listet die Wechsel. Echte Beats (nicht eingecheckt): „dizzy“ → 102 BPM Takte 1–4 (0,652–5,327 s), dann 86 BPM ab Takt 5; „it's all my fault“ → 170 BPM Takte 1–5 (0,843–7,943 s), dann 202 BPM ab Takt 6 (die globalen Darüber-Oktavwerte 85/101 ×2; der Taktus-Oktavfehler des Konstant-Fits bleibt vorbekannt und wird nur konsistent mitsegmentiert).
>
> **Abweichungen vom Plan:**
> - 🔧 Korrektur: D09 (Konstant-Tempo) durch Tempo-Map D39 ersetzt; Schritt als S06b zwischen S06 und S07 eingeschoben (Nutzer-Vorgabe) — Grund: beide echten Beats wechseln nachweislich das Tempo (Intro 102 vs. 86 BPM bzw. 85 vs. 102 BPM in der lokalen Analyse) — Auswirkung: `Grid`/`GridAnalysis` um `tempo_segments` erweitert, Analyse-Cache `-v2`, B01 erledigt; S07 baut auf den piecewise Helfern auf.
> - ✨ Verbesserung: Segment-`startSec` wird explizit gespeichert statt aus dem Vorgängersegment abgeleitet — Grund: jedes Segment trägt seine eigene gefittete Phase; eine Grenze muss nicht exakt auf der Vorgänger-Taktlinie liegen — Auswirkung: robuste Grenzen auch bei leicht versetzten DAW-Tempo-Automationen.
> - ⏩ Verschoben: manuelles Editieren einzelner Segmente im Popover (BPM je Segment) → Backlog (B15) — Grund: die Karte ist Analyseergebnis; manuelles Setzen kollabiert bewusst zum Konstant-Tempo (dokumentiert in der UI).
>
> **Angepasste spätere Schritte:** S07 (`✎ S06b`: Editor-Zeiten nur über `grid-math`-Helfer — `barIndexStartSec`/`positionAt`/`snapToBeat` sind bereits piecewise; `sectionTimeRange` ebenso), S08 (`✎ S06b`: Einzähler/Karaoke-Timing über dieselben Helfer; Metronom-Klicks in der Engine folgen der Karte bereits)
> **Verifikation:** `pnpm check` ✅ · `pnpm tauri build` ✅ · Tests: 89 Rust (45 `lwh_lib` + 1 `bindings` + 43 `lwh_core`, 1 ignorierter S03-Benchmark) / 287 TS · Release-CLI an den zwei echten Beats: „dizzy“ (102,24 s) Grid 482 ms → Segmente 102 BPM (0,652–5,327 s) / 86 BPM ab Takt 5, Struktur 440 ms; „it's all my fault“ (131,03 s) Grid 617 ms → 170 BPM (0,843–7,943 s) / 202 BPM ab Takt 6, Struktur 564 ms · synthetisch: Zwei-Tempo-Track exakt (120→90 BPM, Grenze Takt 5/8,30 s), Konstant-Track segmentfrei.
> **Design-Checkliste §3.11:** ✅ mit Einschränkungen — Segment-Liste im Popover nur aus Tokens/DE+EN (`grid.tempoSegments*`), als Text (nie nur Farbe), Tastatur unverändert bedienbar · übrige Punkte wie S05/S06 mitgeprüft (Playwright-Screenshots im `pnpm check` bzw. `pnpm test:ui`-Lauf) · macOS/Linux nur per Code/CI wie bisher.
> **Bekannte Probleme / offene Punkte:** Oktavfehler des globalen Fits (z. B. 202 statt 101 BPM bei „it's all my fault“) werden durch die Segmentierung nicht korrigiert — die Karte ist relativ zum globalen Taktus konsistent (Taktlängen stimmen, Taktart-Zählung bleibt die des Konstant-Fits). Sehr kurze Tempo-Passagen (< ~5 s / < 2 Fenster) werden bewusst nicht segmentiert (Fill-Schutz). Manuelles BPM im Popover löscht die Karte (UI-Hinweis vorhanden).
> **Hinweise für den nächsten Schritt:**
> - Alle Zeit↔Takt-Umrechnungen über `src/lib/grid/grid-math.ts` bzw. `barStartSec`/`barSecondsAt` aus `lib/project/types.ts` — nie `grid.firstDownbeatSec + bar * barSeconds(grid)` selbst rechnen (das ist nur für Segment 0 richtig). `Grid.bpm` = Tempo von Segment 0; bei >1 Segmenten zeigt das Popover die Karte.
> - `GridAnalysis.tempoSegments`/`Grid.tempoSegments` sind `[]` bei Konstant-Tempo (Altprojekte/-caches ohne Feld laden weiter); Analyse-Cache ist jetzt `<hash>-v2.json`.
> - `EngineGrid` ist nicht mehr `Copy` (Segmentliste); Metronom-Klicks entstehen aus `segments()` im Renderer.

---

### S06c – Review & Qualitätsdurchgang S00–S06b

**Ziel:** Vom Nutzer beauftragter Zwischenschritt vor dem Editor: die bisherigen Schritte selbst testen (Quality-Gates, UI im Browser-Demo, Analyse an den echten Beats, nativer Release-Build), Schwächen finden und beheben, bevor S07 darauf aufbaut.
**Voraussetzungen:** S06b.

**Aufgaben – Prüfen**
- [x] `pnpm check`, `pnpm test:ui` (36 Szenarien) und `pnpm tauri build` als Ausgangslage — alles grün.
- [x] Explorative UI-Prüfung im Browser-Demo (eigenes Playwright-Skript, nicht eingecheckt): Sidebar-Tastatur (F2/Enter/Esc, Fokus), Grenz-Slider an der Klemmgrenze, Zoomstufen, kompakt/200 %, hell/dunkel × DE/EN, Konsole fehlerfrei.
- [x] Release-CLI an beiden echten Beats (nicht eingecheckt) vor und nach den Änderungen; Code-Review von Raster-/Struktur-Analyse, Grid-Mathematik, Sektions-Ops, Stores und Timeline.

**Aufgaben – Beheben** (jede Korrektur mit Regressionstest, der ohne den Fix scheitert)
- [x] Analyse: Halbtempo-Tactus bei > 160 BPM (`slower_tactus`), 4/4 statt 2/4 bei Kick auf 1 und 3, Segment-Bar-Phase aus den globalen Taktlinien, keine doppelten BPM-Kandidaten (D40); Caches `-v3`/`-structure-v2`.
- [x] Struktur: Abschnitte > 24 Takte werden phrasengerecht geteilt (`split_long_segments`, Vielfache von 4 ab Sektionsstart, Bonus für 8/16, echte Novelty-Spitzen gewinnen).
- [x] Tempo-Map: `barIndexAtSec`/`bar_index_at_sec` bleiben in Lücken/Überlappungen zwischen Segmenten im richtigen Takt (letzter Takt dehnt sich bis zum nächsten Segment); `positionAt`/`beatIndexAtSec`/`beatTimeSec` nutzen die tatsächliche Taktlänge.
- [x] Alt-Ziehen im Lineal und „Downbeat hier setzen“ verschieben über `shiftGrid` die ganze Tempo-Map (vorher bewegte sich nur `firstDownbeatSec`, die Taktlinien blieben stehen).
- [x] Sektionen folgen der Musik bei Raster-Änderungen (D41: `requantizeSections`, `totalBarsFor`, `nearestBarIndex`; ein Historien-Eintrag für Grid + Sektionen).
- [x] Stores: laufende Raster-/Struktur-Analysen werden beim Öffnen eines neuen Projekts verworfen (vorher konnte ein verspätetes Ergebnis auf das neue Projekt angewendet werden); Undo einer Struktur-Analyse stellt Vocal-Space/Tonart wieder her; unveränderte Grenzverschiebung erzeugt keinen leeren Undo-Eintrag; Zusammenführen behält Timing-Overrides der zweiten Sektion (Zeilen umnummeriert).
- [x] UI: Lineal zweizeilig (Zeit oben, Taktnummern unten, Vorlauf-Label unten) mit Takt-Stride 1/2/4/8… (≥ 34 px), Wellenform zeigt nur die beschrifteten Taktlinien kräftig; Sidebar-Zeile „Name · 16 Takte“ / „Typ · 0:10–0:52“ ohne Umbruch im Zeitbereich; Umbenennen-Feld nicht mehr in einem `<button>` verschachtelt (ungültiges HTML), Fokus kehrt nach Enter/Esc zur Zeile zurück, verspäteter Blur committet nichts doppelt.
- [x] Build-Rauschen: `chunkSizeWarningLimit` 1024 kB (Bundle wird lokal geladen); irreführender Doc-Kommentar an `loopSectionById` korrigiert.

**Akzeptanzkriterien**
- [x] Beide echten Beats in 4/4 mit musikalisch plausiblem Tempo; synthetische Analyse-Tests (60–174 BPM, 3/4, Swing, Rauschen, Zwei-Tempo) unverändert grün.
- [x] `pnpm check`, `pnpm test:ui`, `pnpm tauri build` grün.

**Commit:** `fix(S06c): review pass with analysis, tempo-map and structure fixes`

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Claude Opus 5.5 (Claude Code) · **Commit:** `fix(S06c): review pass with analysis, tempo-map and structure fixes`
>
> **Zusammenfassung:** Ausgangslage war grün (287 TS-/89 Rust-Tests, 36 Playwright-Szenarien), aber die echten Beats zeigten das größte Problem: „it's all my fault“ wurde mit 202 statt 101 BPM erkannt, „dizzy“ als 2/4 — Takte waren damit halb so lang, wie ein Rapper zählt, und die Struktur zerfiel in 88- bzw. 39-Takt-Blöcke. Nach S06c liefern beide 4/4 (86 bzw. 101 BPM, Intro-Tempo als eigenes Segment mit korrekter Taktlinie), lange Strecken werden in 8/16-Takt-Phrasen geteilt, und Raster-Korrekturen lassen die Sektionen an ihrer Stelle in der Musik. Daneben behoben: Tempo-Map-Bugs (Alt-Ziehen/„Downbeat hier“ ignorierten die Karte, Takt-Lookup in Segmentlücken), ein Rennen, bei dem ein verspätetes Analyse-Ergebnis auf ein neu importiertes Projekt angewendet werden konnte, leere Undo-Einträge, verlorene Timing-Overrides beim Zusammenführen, ungültiges HTML beim Umbenennen und ein überladenes Lineal.
>
> **Abweichungen vom Plan:**
> - ✨ Verbesserung: Schritt S06c auf Nutzerwunsch zwischen S06b und S07 eingeschoben (Review statt Feature) — Grund: Qualität vor dem Editor sichern — Auswirkung: keine Verschiebung späterer Inhalte; S07 profitiert direkt (D41, Sidebar, Helfer).
> - 🔧 Korrektur: Tactus- und Taktart-Wahl (D40) — Grund: echte Beats mit Achtel-Gitarren/Kick auf 1 und 3 liefen doppelt so schnell bzw. in 2/4 — Auswirkung: Analyse-Cache `-v3` (alte Ergebnisse werden neu gerechnet), Struktur-Cache `-structure-v2`; synthetische Tests unverändert, neuer Band-Beat-Test (`busy_eighths_resolve_to_quarter_tactus_in_four_four`, scheitert ohne beide Fixes).
> - 🔧 Korrektur: `meter.phase` wurde in `detect_tempo_segments` auf den Fit eines abweichenden Segments angewendet, obwohl die Phase nur relativ zum globalen Fit gilt — Grund: willkürliche Downbeat-Lage des Intro-Segments (mit 4/4 sichtbar: „dizzy“ startete bei 1,825 statt 0,652 s, Wechsel bei 11,26 statt 5,33 s) — Auswirkung: Segment-Phase aus der durchlaufenden Taktlinie an der Grenze.
> - 🔧 Korrektur: Alt-Ziehen und „Downbeat hier setzen“ setzten nur `firstDownbeatSec` — Grund: mit Tempo-Map (S06b) bestimmen die Segment-Starts die Taktlinien — Auswirkung: beide nutzen `shiftGrid` (Timeline-Test mit Tempo-Map).
> - ✨ Verbesserung: Sektionen in der Zeit verankern (D41) statt das bekannte S06-Problem „Partition über die Audiodauer hinaus“ bis S07/S09 stehen zu lassen — Grund: der Editor (S07) verlässt sich auf eine gültige Partition — Auswirkung: Raster-Einträge der Historie stellen Sektionen mit her.
> - ✨ Verbesserung: Phrasen-Teilung langer Struktur-Abschnitte (> 24 Takte) — Grund: Loop-Beats ohne klare Novelty ergaben einen 44-Takt-„Verse“ — Auswirkung: „it's all my fault“ jetzt Intro 6 · Hook 8 · Verse 16 · Hook 20 · Outro 5.
> - ✨ Verbesserung: Lineal/Wellenform-Ausdünnung und Sidebar-Zeilenlayout (s. Aufgaben) — Grund: in der Ganz-Song-Ansicht kollidierten Zeit- und Taktbeschriftung, Zeitbereiche brachen mitten in „0:52–/1:13“ um.
> - ⏩ Verschoben: Die Tempo-Segment-Grenze nutzt weiterhin ein festes Raster-Paar-Suchfenster; ein Intro im eigenen Tempo wird von der Struktur nicht automatisch als „Intro“ typisiert („dizzy“: Hook ab Takt 1) → B16. 6/8 ist auf Tactus-Ebene nicht von 2/4 unterscheidbar (gleicher Score, nie gewählt) → B17. MockBackend/Demo landen im Produktions-Bundle (≈ 0,73 MB gesamt, lokal geladen) → B18.
>
> **Angepasste spätere Schritte:** S07 (`✎ S06c`: Sektionen werden bei Raster-Änderungen in der Zeit neu verankert — Editor-Zeilen hängen an Takten; `totalBarsFor`/`nearestBarIndex` in `grid-math` nutzen; Sidebar-Zeilenlayout ist die Vorlage für Sektionsköpfe)
> **Verifikation:** `pnpm check` ✅ (prettier, eslint, tsc, Vitest 26 Dateien / **302 Tests**, cargo fmt/clippy, cargo test **93 Rust** = 45 `lwh_lib` + 1 `bindings` + 47 `lwh_core`, 1 ignorierter S03-Benchmark, `vite build` ohne Chunk-Warnung) · `pnpm test:ui` ✅ (36 Szenarien; Screenshots hell/dunkel × DE/EN, kompakt, 200 % angesehen) · `pnpm tauri build` ✅ (MSI 5,31 MiB, NSIS 3,66 MiB) · Jeder neue Regressionstest wurde gegen den alten Code laufen gelassen und scheitert dort (Band-Beat Tempo **und** Taktart, Grid-Lücke TS + Property-Test, Rennen beim Import, Alt-Ziehen mit Tempo-Map). · Release-CLI echte Beats (vorher → nachher): „dizzy“ 86 BPM **2/4**, 74 Takte, Hook 1–39/Pre 40–47/Hook 48–71/Outro → **86 BPM 4/4**, Intro-Segment 102 BPM 0,652–5,327 s (Takte 1–2), 37 Takte, Hook 1–19/Pre-Chorus 20–27/Hook 28–37, Raster 480 ms; „it's all my fault“ **202 BPM** (170→202), 109 Takte, Verse 13–100 (88 Takte) → **101 BPM 4/4**, Intro-Segment 84 BPM 0,830–9,353 s (Takte 1–3), 55 Takte, Intro 1–6/Hook 7–14/Verse 15–30/Hook 31–50/Outro 51–55, Raster 615 ms, Struktur 565 ms. Native Smoke (portable Release-Exe per CDP): `audio_import` + `analysis_grid` + `analysis_structure` beider echten Beats über IPC mit identischen Ergebnissen wie die CLI (Import 366/461 ms, Raster 492/634 ms, Struktur 454/574 ms, Zweitaufruf aus dem Cache 1 ms), Cache-Dateien `-v3.json`/`-structure-v2.json` unter `data/cache/analysis/`, `engine_set_grid` + `playback_play/pause` über WASAPI, 0 Konsolen-/Logfehler, 0 Panics. Werkzeugversionen wie §4.1; keine neuen Dependencies.
> **Design-Checkliste §3.11:** ✅ mit Einschränkungen — hell/dunkel × DE/EN, kompakt (980 px) und 200 % (480 CSS-px) in Screenshots geprüft · nur Token-Farben (Lineal/Rasterlinien `--lwh-text-2`/`--lwh-border`) · Tastatur: Sidebar F2/Enter/Esc mit Fokus-Rückgabe, Grenz-Slider ohne leere Undo-Schritte · keine neuen Texte (vorhandene i18n-Schlüssel) · keine Animationen hinzugefügt, keine React-Renders pro Frame (Lineal/Wellenform zeichnen weiterhin nur bei Viewport-/Datenwechsel) · Review nach §3-Regeln (`apple-design`/`emil-design-eng`-Grundsätze: ruhiges Chrome, Ausdünnung statt Gedränge, Text bricht nicht mitten in Werten um) · macOS/Linux weiterhin nur per Code/CI.
> **Bekannte Probleme / offene Punkte:** Die Tactus-Regel ist an zwei echten Beats kalibriert (plus synthetische Grenzfälle 174/140 BPM) — schnelle Genres mit echtem Tactus > 160 (DnB) bleiben, solange das halbe Tempo nicht deutlich besser erklärt; mehr echte Beats würden die Schwellen absichern. Die Fenster-Grenze von „it's all my fault“ liegt jetzt bei 9,35 s statt 7,94 s (vorher im 202-BPM-Raster); ohne Annotation nicht verifizierbar, die Taktlinie ist aber durchgängig. Demo-Projekt: Partition (72 Takte) endet einen Takt vor dem Audio (73) — wird bei der ersten zeitwirksamen Raster-Änderung angeglichen.
> **Hinweise für den nächsten Schritt:**
> - Raster-Änderungen nur über `applyGrid`/`applyGridLive`+`commitLiveGridEdit`/Tap (`grid-actions.ts`): sie verankern Sektionen neu und buchen Grid + Sektionen als einen Eintrag. Eigene Grid-Setter am Store vorbei würden das umgehen.
> - `totalBarsFor(grid, durationSec)` (TS) = `total_bars_for` (Rust); `nearestBarIndex` für „auf nächste Taktlinie“; `barIndexAtSec` ist in Segmentlücken jetzt konsistent mit `barStartSec` (Property-Test in `grid-math.test.ts`).
> - Sidebar-Zeile (`StructureSidebar.tsx`): Umbenennen ersetzt die Zeile durch ein `<div>` mit Eingabefeld (kein Input im Button); für Sektionsköpfe im Editor dasselbe Muster verwenden.

---

### S07 – Lyrics-Editor

**Ziel:** Das Herzstück – ein Lyric-Sheet, dessen Zeilen an Sektionen und Takte gebunden sind.
**Voraussetzungen:** S06.

**Aufgaben**
- [x] Editor-Dokument: alle Sektionen in Zeitreihenfolge; je Sektion eine Kopfzeile (Farbpunkt + Typ, editierbarer Name, „16 Takte · 0:21–1:03“, Menü: Zeilen pro Takt ½/1/2, Loopen, Abspielen) und eine CodeMirror-6-Instanz (D12); visuell ein durchgehendes Blatt ohne schwere Karten.
- [x] Bereiche „Notizen“ (zeitlos, für Ideen) und „Nicht zugeordnet“ (Texte gelöschter Sektionen, in Sektionen verschiebbar).
- [x] Synchronisation Struktur ↔ Editor: neue/geteilte/zusammengeführte/gelöschte Sektionen aktualisieren den Editor; Löschen einer Sektion mit Text verschiebt den Text nach „Nicht zugeordnet“ (rückgängig machbar); Umbenennen wirkt in beide Richtungen.
  ✎ S06: Ops + Undo + Orphan-Verschiebung sind bereits implementiert (`structure-actions.ts`); S07 ergänzt nur die Editor-Synchronisation und die „Nicht zugeordnet“-UI.
  ✎ S06b: Das Raster kann eine Tempo-Map sein (`grid.tempoSegments`, D39): Zeilenzeiten ausschließlich über `grid-math`/`barStartSec` ableiten (piecewise), nie mit konstanter Barlänge rechnen.
  ✎ S06c: Raster-Änderungen verankern Sektionen in der Zeit neu (D41, `requantizeSections` in `grid-actions`); der Editor muss danach nur neu rendern — Zeilen bleiben an ihren Takten der Sektion. Sektionsköpfe nach dem Muster der Sidebar-Zeile (Name + Takte, Typ + Zeitbereich ohne Umbruch).
- [x] CodeMirror: Theme aus Tokens (Lyrics-Font 17 px, Zeilenhöhe 1,65), History, Zeilenumbruch, Platzhalter „Schreib die erste Zeile…“, Rechtschreibprüfung mit `lang` = Song-Sprache; Esc verlässt den Editor (danach wirkt die Leertaste als Play/Pause); eigene Keymap überschreibt `Mod-Enter` (Play/Pause).
- [x] Linker Gutter: Taktnummer(n) je Zeile gemäß „Zeilen pro Takt“ (D13); Leerzeile = Pausentakt (gedimmt); Zeilen jenseits der Sektionslänge markiert („+2 Takte über Sektionsende“); Rest-Hinweis („4 Takte frei“).
- [x] Rechter Gutter (Basis): Silbenzahl je Zeile über `phonetics_analyze_lines` (lwh-core, vorerst heuristisch: Vokalgruppen + einfache Sprachregeln DE/EN; Batch, 150 ms Debounce, Cache je Zeilentext). Die API so gestalten, dass S10 nur das Backend austauscht.
- [x] Wiedergabe ↔ Editor: die gerade gespielte Zeile ist im Gutter markiert (ink-Balken); optionales „Mitlaufen“ (aus, solange getippt wird; Cursor und Fokus werden nie verschoben); Klick auf eine Taktnummer = Seek zum Zeilenanfang.
- [x] Timeline ↔ Editor: Klick auf einen Sektionsblock scrollt zur Sektion (§3.7); Fokus im Editor hebt die Sektion in der Timeline hervor.
- [x] Tastatur: ↓ in der letzten Zeile → nächste Sektion, ↑ in der ersten → vorige; Sektionssprung laut §3.8.
- [x] Suchen & Ersetzen über alle Sektionen (Weitersuchen, Ersetzen, Alle ersetzen) im Bearbeiten-Menü.
- [x] Undo-Router: Fokus in einem Editor → dessen History, sonst globale Historie (D21).
- [x] Song-Info (Inspector oder Projekt-Popover): Titel, Interpret, Song-Sprache (DE/EN), Stimmung, Thema, Stichwörter.
- [x] Lyrics-Schriftgröße per ⌘/Strg + = / − / 0 (14–32 px), gespeichert.
  ✎ S02: Einstellung `editorFontSize` und Regler im Einstellungsbereich „Editor“ existieren; das schreibgeschützte `LyricSheet` (`src/features/editor/`) wird durch CodeMirror ersetzt (Gutter-Logik `sheet-lines.ts` wiederverwendbar). `isTextEntry` erkennt `contenteditable` – Einzeltasten-Kürzel wirken in CodeMirror also nicht. Befehle `view.lyrics*`, `edit.find/replace`, `structure.previous/nextSection` sind registriert und warten auf Handler.

**Tests**
- [x] Zeile ↔ Takt ↔ Zeit (Unit- und Property-Tests mit allen `barsPerLine`-Varianten, Overflow, Pausentakten).
- [x] Struktur-Synchronisation (Sektion löschen → Text in „Nicht zugeordnet“, Undo).
- [x] Komponententests: Umbenennen, Navigation zwischen Sektionen, Suchen/Ersetzen.

**Akzeptanzkriterien**
- [x] Schreiben fühlt sich an wie ein guter Texteditor (Tastendruck → Paint < 16 ms, Analyse asynchron).
- [x] Taktnummern stimmen in allen Modi; Overflow sichtbar; die gespielte Zeile ist korrekt markiert.
- [x] Alle Texte DE/EN; Design-Checkliste §3.11 bestätigt.

**Commit:** `feat(S07): bar-aware lyrics editor bound to song sections`

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Claude Opus 5.5 (Claude Code) · **Commit:** `feat(S07): bar-aware lyrics editor bound to song sections`
>
> **Zusammenfassung:** Das Lyric-Sheet ist jetzt ein echter Editor: je Sektion eine CodeMirror-6-Instanz auf einem durchgehenden Blatt mit Kopfzeile (Farbpunkt, per Klick umbenennbarer Name, Typ, „16 Takte · 0:21–1:03“, Menü mit Zeilen pro Takt ½/1/2, Loopen, Ab hier abspielen), linkem Takt-Gutter (Pausentakte gedimmt plus „Pausentakt“-Hinweis in der Zeile, Überlauf „+1“, Klick = Seek zum Zeilenanfang, ink-Balken an der gespielten Zeile), Silbenzahl am rechten Rand (Rust-Heuristik über `phonetics_analyze_lines`, asynchron) und „n Takte frei“ bzw. „+n Takte über Sektionsende“ (Icon + Text). Darunter „Nicht zugeordnet“ (Text gelöschter Sektionen, in Sektionen verschiebbar oder verwerfbar, mit Undo); Notizen sind in der Sidebar editierbar. Dazu Suchen & Ersetzen über alle Sektionen (Groß/klein, ganze Wörter, Weitersuchen, Ersetzen, Alle ersetzen), Sektionssprung per ↑/↓ an den Rändern und ⌥⌘↑/↓ bzw. Strg+Alt+↑/↓, Undo-Router Editor → Textfeld → global, Lyrics-Schriftgröße per ⌘/Strg + = − 0, „Lyrics mitlaufen lassen“ (Ansicht-Menü) und ein Song-Info-Popover am Projekttitel (Titel, Interpret, Song-Sprache, Stimmung, Thema, Stichwörter; die Song-Sprache steuert Silben und Rechtschreibprüfung). Zwei Datenverlust-Fehler aus S05/S06 sind behoben (siehe Abweichungen).
>
> **Abweichungen vom Plan:**
> - 🔧 Korrektur: Globales Undo/Redo (Struktur, Raster, Strukturanalyse) stellte komplette Sektions-Snapshots wieder her und hätte danach getippten Text gelöscht (z. B. Sektion teilen → in der zweiten Hälfte schreiben → Rückgängig) — Grund: mit dem Editor entsteht Text zwischen globalen Einträgen — Auswirkung: `restoreSectionsKeepingText` (D42) in allen Undo/Redo-Pfaden; Regressionstests (Split, Merge, Raster, Analyse) scheitern ohne den Fix.
> - 🔧 Korrektur: „Struktur neu erkennen“ verwarf den Text aller alten Sektionen, deren Starttakt in der neuen Struktur nicht vorkam — Grund: `sectionsFromStructureAnalysis` übernimmt Text nur bei gleichem Starttakt — Auswirkung: dieser Text wandert jetzt nach „Nicht zugeordnet“ (rückgängig machbar), Regressionstest.
> - 🔧 Korrektur: Mod-Enter & Co. werden nicht per eigener Bindung „überschrieben“, sondern aus der CodeMirror-Keymap gefiltert (D44) — Grund: so greift der globale Befehl samt Menü und Dedupe unverändert; dabei fielen weitere Konflikte auf (Strg+Alt+↑/↓ = addCursorAbove, Strg+L, Strg+/, Strg+Umschalt+K, Alt+←/→) — Auswirkung: `editor-keymap.test.ts` hält Registry und Editor konfliktfrei.
> - ✨ Verbesserung: Song-Info als Popover am Projekttitel in der Toolbar („Nachtlicht ▾“, §3.3) statt im Inspector — Grund: der Inspector gehört Vorschau/Reime/KI; der Titel ist der natürliche Ort für Projekt-Metadaten — Auswirkung: der Titel ist ein Button (der e2e-Test „grid popover“ klickt für den Fokuswechsel jetzt einen ruhigen Text).
> - ✨ Verbesserung: „Notizen“ als editierbares Feld in der Sidebar (Layout §3.3), „Nicht zugeordnet“ unter dem Blatt und nur sichtbar, wenn Text existiert — Grund: ruhiges Blatt; Notizen sind zeitlos.
> - ✨ Verbesserung: „Ersetzen“ bucht in die Text-Historie der betroffenen Sektion, „Alle ersetzen“ ist **ein** globaler Eintrag („Rückgängig: Alle ersetzen“); Treffer werden in allen Sektionen markiert, der aktuelle wird ausgewählt und ohne Fokuswechsel ins Bild gescrollt — Grund: über mehrere Editoren verteilte Undo-Schritte wären für „Alle ersetzen“ unbedienbar.
> - ✨ Verbesserung: Rust liefert neben der Zeilensumme die Silben je Wort mit UTF-16-Offsets (D43) — Grund: S08 (Wort-Wipe) und S11 (Flow, Reime) brauchen Wortpositionen — Auswirkung: die Signatur bleibt bis S10 stabil.
> - ✨ Verbesserung: „Mitlaufen“ als Ansicht-Befehl `view.followLyrics` (Häkchen, Sitzungszustand, Standard an); scrollt nur, wenn die gespielte Zeile das Bild verlässt, und pausiert 2 s nach jedem Tastendruck; Cursor und Fokus bleiben unberührt.
> - ✨ Verbesserung: „Ab hier abspielen“ im Sektionsmenü startet die Wiedergabe (`playFrom`), nicht nur einen Seek — Grund: das Verb hält, was es verspricht (ausdrückliche Aktion, kein Autoplay).
> - ✨ Verbesserung: Leistung — Timeline, Toolbar, Transport, Sidebar und Inspector rendern beim Tippen nicht neu (D42). Messung (Playwright, 200-Zeilen-Sektion, 40 Tastendrücke): Produktions-Build Eingabeverarbeitung 2–3 ms, Tastendruck → nächster Frame max. 14 ms, keine Long Tasks; Dev-Build ≈ 8 ms.
> - ⏩ Verschoben: Timing-Overrides wandern bei Textänderungen mit → S08 (dort bereits Aufgabe). Takt-/Silben-Infos für Screenreader zeilenweise ansagen (der Gutter ist wie bei CodeMirror üblich `aria-hidden`, die Infos stehen nur im `title`) → B19.
>
> **Angepasste spätere Schritte:** S08 (✎ S07: Zeilenzeiten/aktive Zeile, Wort-Silben, Editor-Registry), S09 (✎ S07: Notizen, Song-Info und `orphanedLyrics` werden bereits bearbeitet), S10 (✎ S07: API, Trait, Fixture), S11 (✎ S07: Dekorations-Plugin und rechter Rand)
> **Verifikation:** `pnpm check` ✅ (Vitest 32 Dateien / **349 Tests**, cargo test **99 Rust** = 46 `lwh_lib` + 1 `bindings` + 52 `lwh_core`, 1 ignorierter S03-Benchmark, clippy/fmt, `vite build`) · `pnpm test:ui` ✅ (**40** Szenarien inkl. neuem Editor-Szenario: Tippen, Pausentakt, Silben, Esc → Leertaste spielt, Strg+F, Song-Info; Screenshots hell/dunkel × DE/EN, kompakt 980 px und 200 % angesehen) · `pnpm tauri build` ✅ (MSI 5,41 MiB, NSIS 3,75 MiB) · die vier Datenverlust-Regressionstests wurden gegen den alten Code laufen gelassen und scheitern dort alle · Native Smoke (`pnpm tauri dev` + CDP): Demo-Projekt, Tippen im Intro → Silbenzahl „6“ aus dem Rust-Command, `phonetics_analyze_lines` direkt per IPC, Strg+Z (echte Tastatur) nimmt den Text in CodeMirror zurück, 0 Konsolen-Fehler/-Warnungen, keine Panics im Log. Werkzeugversionen wie §4.1; neu: `@codemirror/state` 6.7.6, `@codemirror/view` 6.44.2, `@codemirror/commands` 6.11.2 (MIT).
> **Design-Checkliste §3.11:** ✅ mit Einschränkungen — hell/dunkel × DE/EN in Screenshots · nur Token-Farben (Gutter text-2/text-3, Überlauf `warning` + Icon + Text, gespielte Zeile `ink`, Treffer `ink-wash`/`selection`) · alles per Tastatur (Editor, Kopfzeilen-Name als Button, Sektionsmenü, Suchleiste mit Enter/Umschalt+Enter/Esc, Sektionssprünge, Song-Info), Befehle in Registry und Menü (`view.followLyrics` neu; Suchen/Ersetzen, Lyrics-Größe an den Grenzen deaktiviert) · Zustände: Hover (Gutter-Zahlen nur bei feinem Zeiger), Pressed (`lwh-press`), Disabled, Empty („Schreib die erste Zeile…“, leeres Projekt), Error (Silben-Fehler werden still wiederholt; Seek/Play-Fehler als Toast) · keine neuen Animationen (Tastaturaktionen sofort, Mitlaufen springt, Sektion anspringen behält 280 ms bzw. Reduced Motion) · keine React-Renders pro Frame und pro Tastendruck nur in der betroffenen Sektion (gespielte Zeile per CodeMirror-Effekt) · kompakt/200 % geprüft · Review mit `/emil-design-eng` (keine Animation auf Tastaturaktionen; Hover hinter die Media-Query gelegt) und den `/apple-design`-Regeln aus §3 (Fokus wird nie ungefragt verschoben, Feedback im Interface statt Alerts, deaktiviert statt versteckt). macOS/Linux weiterhin nur per Code/CI.
> **Bekannte Probleme / offene Punkte:** Die Silben-Heuristik irrt bei manchen Wörtern (z. B. „Linie“, „geehrt“, „Beat“ im deutschen Text, englische Hiatus-Fälle wie „create“) — S10 ersetzt sie. Die Rechtschreibprüfung ist die des Webviews mit `lang` = Song-Sprache; ob ein deutsches Wörterbuch vorhanden ist, hängt von den installierten Systemsprachen ab. „Mitlaufen“ wird nicht gespeichert (B20). Der TS-Port der Heuristik landet wie der übrige Demo-Code im Produktions-Bundle (B18).
> **Hinweise für den nächsten Schritt:**
> - Zeile ↔ Takt ↔ Zeit nur über `src/lib/editor/line-timing.ts` (`lineStartSec` mit Override, `barPositionSec`/`barPositionAt` piecewise, `activeLineAt`, `sectionLineSlots`, `sectionCoverage`); S08 baut die Timing-Engine darauf auf (Zeilenende = nächster Zeilenstart bzw. Sektionsende).
> - Editoren sind über `src/features/editor/cm/editor-registry.ts` erreichbar (`editorFor`, `focusedEditor`, `focusSectionEditor`, `onEditorsChanged`); Zustand fließt per `setLineContext` (`section-extensions.ts`) hinein – dort liegen auch Gutter, Zeilen-Dekorationen (`data-syl`, `data-rest`, Suchmarken) und das Theme. S11 ergänzt Reim-Marken im selben Dekorations-Plugin.
> - Nie aus einem CodeMirror-Update-Listener synchron in einen Editor dispatchen (Store-Abonnenten über `queueMicrotask` entkoppeln, siehe `playing-line.ts`).
> - Wort-Silben: `syllableServiceFor(backend).peek(lang, text)?.words` (UTF-16-Offsets) – für den Wort-Wipe in S08.
> - Neue globale Text-Aktionen über `applySectionEdit(kind, sections, { structural: false })` buchen (Label in `SECTION_HISTORY_LABELS` + `history.*` DE/EN).

---

### S08 – Karaoke-Vorschau, Bühnenfenster & Timing

**Ziel:** Text synchron zum Beat testen – in der Vorschau, im Bühnenfenster (Vollbild, zweiter Bildschirm), mit Einzähler, Metronom und präzisem Timing.
**Voraussetzungen:** S07.

**Aufgaben**
- [x] Timing-Engine (reines TS, getestet): Start/Ende je Zeile aus Raster, `barsPerLine` und Overrides; Wort-Timings innerhalb der Zeile proportional zu den Silben (Phonetik-API); `activeLineAt(t)` per Binärsuche.
  ✎ S07: `lib/editor/line-timing.ts` hat `lineStartSec` (Override vor Raster), `activeLineAt` (linear) und die piecewise Bar-Position; Wort-Silben mit UTF-16-Offsets liefert `phonetics_analyze_lines` bzw. `SyllableService.peek(...).words`. Die gespielte Zeile im Editor-Gutter (`playing-line.ts`) auf die neue Engine umstellen.
- [x] Vorschau (Inspector-Tab): Sektionsname, „Takt 5 / 16“, Schlag-Punkte, vorige Zeile (gedimmt), aktuelle Zeile groß mit Wort-Wipe, nächste 2–3 Zeilen; Pausen als „· · ·  Pause · 2 Takte“; Auto-Scroll per `translateY` (§3.7).
- [x] Wipe: zwei übereinanderliegende Kopien der Zeile, die obere per `clip-path: inset(…)` direkt aus dem rAF-Loop am DOM-Element gesteuert (kein React-State); noch zu singender Text am hellsten (§3.4).
- [x] Einzähler: 1 oder 2 Takte (Einstellung + Transport-Schalter); die Engine spielt im Pre-Roll Klicks und startet das Audio dann exakt an der Zielposition; visueller Countdown.
- [x] Bühnenfenster (D23, Label `stage`): immer dunkel, große Schrift (§3.5), auf einen zweiten Bildschirm verschiebbar, Vollbild über das System (macOS ⌃⌘F / grüner Knopf, Windows F11); Steuerung blendet sich bei Mausbewegung ein (Play/Pause, Schriftgröße, Schließen); Tastatur: Leertaste, Esc, ←/→ = vorige/nächste Zeile. Synchronisation über den Status-Channel + Projekt-Snapshot-Events.
- [x] Timing aufnehmen (Tap-to-Sync): ein Modus, in dem während der Wiedergabe J (oder Enter) den Start der nächsten Zeile setzt; als ein Undo-Schritt zurücknehmbar; Overrides je Sektion löschen; Feinjustage ± 1/16 Takt im Gutter-Kontextmenü; Override-Zeilen im Gutter markiert; Overrides wandern bei Textänderungen mit (CodeMirror-Positionsmapping).
- [x] Sektion üben: Loop der Sektion mit Wiederholungszähler.
  ✎ S06: `playback.loopSection` (⇧⌘L) und `loopSectionById` sind verdrahtet; offen bleibt nur der Wiederholungszähler.
- [x] Zugehörige Menü- und Shortcut-Einträge aktivieren (Wiedergabe, Ansicht › Bühnenfenster).

**Tests**
- [x] Timing-Property-Tests: Zeiten monoton, keine Überlappung, Overrides respektiert, Wort-Timings ergeben in Summe die Zeilendauer.
- [x] Vorschau mit simulierter Uhr (Demo-Backend): aktive Zeile korrekt zu definierten Zeitpunkten.
- [x] Engine: Einzählerlänge = n × Taktlänge, Start exakt an der Zielposition.

**Akzeptanzkriterien**
- [x] Vorschau und Bühnenfenster laufen sichtbar synchron mit 60 fps, auch auf einem zweiten Bildschirm.
- [x] Reduced Motion: kein gleitender Scroll, der Wipe bleibt.
- [x] Design-Checkliste §3.11 bestätigt.

**Commit:** `feat(S08): karaoke preview, stage window, count-in and tap-to-sync timing`

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Claude Opus 5.5 (Claude Code) / Antigravity · **Commit:** `feat(S08): karaoke preview, stage window, count-in and tap-to-sync timing`
>
> **Zusammenfassung:** LWH beherrscht jetzt Karaoke-Vorschau, ein eigenes Bühnenfenster, Einzähler und manuelles Zeilen-Timing: `src/lib/timing/timing-engine.ts` berechnet monotone, überlappungsfreie Zeilen- und silbengewichtete Wortzeiten per Binärsuche (`activeLineAtSec`, gemeinsam genutzt von Editor-Gutter, Vorschau und Bühne). `KaraokeView` steuert Zeilenfokus, `translateY`-Scroll, Schlag-Punkte, Takt- und Durchgangszähler, Einzähler-Countdown und den Wort-Wipe (`clip-path: inset(…)` auf zwei gestapelten Textebenen) ohne React-Renders direkt aus dem zentralen rAF-Loop. Das dauerhaft dunkle Bühnenfenster (`StageApp`, Label `stage`, D23) synchronisiert sich über eine eigene Engine-Status-Subscription (`subscribe(windowLabel)`) sowie Projekt-Snapshots (`stage://snapshot`), skaliert den Text (60–160 %, gespeichert) und reagiert auf Leertaste, Esc, ←/→ und System-Vollbild. In der Audio-Engine zählt `play_count_in` 1 oder 2 Takte im Segment-Tempo exakt bis zur Zielposition vor; im Editor wandern Timing-Overrides bei Textänderungen über CodeMirror-ChangeSets mit (`mapTimingThroughChanges`), lassen sich per Tap-to-Sync (`J`/`Enter` als ein Undo-Eintrag), im Gutter-Menü (`± 1/16 Takt`, `Shift+F10`) und je Sektion zurücksetzen.
>
> **Abweichungen vom Plan:**
> - ✨ Verbesserung: Wort-Wipe clippt pro Wortspan (`.lwh-k-seg`, `clip-path` am `[data-k-word]`) statt einmal über die gesamte Zeile — Grund: im schmalen Inspector (280–320 px) und bei großer Bühnenschrift brechen lange Zeilen um, und ein zeilenweiter `clip-path` würde alle umbrochenen Teilzeilen gleichzeitig wischen — Auswirkung: Wort-Wipe funktioniert sauber auch bei mehrzeiligem Umbruch (D45).
> - ✨ Verbesserung: `AudioEngine::subscribe` speichert einen Status-Channel pro Fensterlabel (`status_channels`) statt eines einzelnen globalen Channels; `MockBackend` spiegelt Status, Steuerung und Snapshots im Demo-Modus über `BroadcastChannel` — Grund: Haupt- und Bühnenfenster laufen gleichzeitig live — Auswirkung: keine gegenseitige Verdrängung der Fenster-Subscriptions.
> - ✨ Verbesserung: `keyboard.ts` trennt Aktivierungstasten (`Space`/`Enter` bleiben bei Buttons) von Buchstaben-Shortcuts (`J`/`K`/`T` wirken auch bei fokussiertem `<button>`); `Enter` für Tap-to-Sync läuft über einen eigenen Keydown-Listener in `useKaraokeCommands`, solange der Modus aktiv ist — Grund: Klick auf „Play“ oder „Timing aufnehmen“ beließ den Fokus auf einem Button und hätte `J` verschluckt.
> - ✨ Verbesserung: `countInBeatsLeft` klemmt die Countdown-Anzeige auf `countInBars × beatsPerBar` — Grund: `engine.rs` addiert `latency_sec` auf `count_in_sec`, sodass ohne Klemmung zu Beginn kurz ein überzähliger Schlag („5“ bei 4/4) aufgeblitzt wäre.
> - 🔧 Korrektur: `vite.config.ts` `chunkSizeWarningLimit` von `1024` auf `1280` kB angehoben — Grund: nach CodeMirror (S07) und Karaoke/Bühne (S08) liegt das lokale Einzel-Bundle bei `1 090,9 kB` — Auswirkung: `vite build` / `pnpm check` ohne Chunk-Warnung.
> - 🔧 Korrektur: `MockBackend.isFullscreen()` prüft `Boolean(document.fullscreenElement)` statt `!== null` — Grund: in jsdom ist `fullscreenElement` `undefined`, wodurch `Esc` im Bühnenfenster fälschlich Vollbild statt Schließen annahm.
> - ℹ️ Übergabe: Begonnen von Claude Opus 5.5 (Claude Code) bis zum Session-Limit; fehlende `Enter`-Sync-Logik, Button-Fokus-Behandlung, `nudgeLineTiming`-Randfall bei Überlaufzeilen, Multi-Tab-Demo-Sync, Layout-Politur (`SegmentedControl`, Scrim, Transport-Abstand), Unit-/Komponenten-/E2E-Tests, Screenshot-Prüfung, nativer Smoke-Test und Plan-Abschluss von Antigravity ausgeführt.
>
> **Angepasste spätere Schritte:** S09 (✎ S08: `settings.json` um `countInEnabled`, `countInBars`, `stageTextScale` erweitert; `section.timing` bereits aktiv gepflegt), S13 (✎ S08: `AudioEngine::play_count_in` / `count_in_plan` direkt für Aufnahme-Einzähler wiederverwendbar)
> **Verifikation:** `pnpm check` ✅ (`prettier`, `eslint --max-warnings 0`, `tsc`, Vitest: 39 Dateien / **386 Tests**, `cargo fmt`, `cargo clippy --all-targets -- -D warnings`, `cargo test --workspace`: **103 aktive Tests** = 50 `lwh_lib` + 1 `bindings` + 52 `lwh_core`, 1 ignorierter S03-Benchmark, `vite build` ohne Warnung) · `pnpm test:ui` ✅ (**48** Playwright-Szenarien in `dark/light × de/en`, inkl. Vorschau/Count-In/Tap-to-Sync und Bühnenfenster als zweitem Tab; Screenshots geprüft und `SegmentedControl`/`Count-In-Scrim`/200-%-Transport nachgeschliffen) · `pnpm tauri build` ✅ (`LWH_0.1.0_x64_en-US.msi` 5,45 MiB, `LWH_0.1.0_x64-setup.exe` 3,78 MiB) · Nativer Smoke (`target/release/lwh.exe` im portablen Modus per WebView2-CDP): `audio_import` (`click_120bpm.mp3`), `engine_set_grid`, `stage_window_open` (zweites Fenster dauerhaft dunkel `#0e0d10`, `120 %` Textskala), `playback_subscribe` + `playback_play_count_in(1)` über reales WASAPI-Gerät (`countInSec > 0`, Status auf Bühne synchron), `Esc` schließt Bühnenfenster, `settings_update` in `data/config/settings.json`, 0 Konsolen-/Seiten-/Logfehler, 0 Panics. Werkzeugversionen wie §4.1 (`Node v26.14.0`, `pnpm 12.21.0`, `rustc 1.100.0`, `CMake 4.4.4`, `ffmpeg 9.1`, `Python 3.14.10`, `gh 2.106.1`).
> **Design-Checkliste §3.11:** ✅ mit Einschränkungen — hell/dunkel × DE/EN in Screenshots, Bühnenfenster auch im hellen Systemmodus dauerhaft dunkel (#0e0d10, Kontrast-Test grün, nur Token-Farben) · alles per Tastatur (Vorschau-Buttons, Gutter-Menü über `Shift+F10`, Bühne `Space`/`Esc`/`←`/`→`/`F11`/`Strg+=`/`−`), Befehle in Registry & Menü (`view.stageWindow`, `playback.countIn`, `playback.recordTiming`, `playback.tapTiming`) · Zustände: Hover/Pressed/Disabled/Empty (kein Raster/keine Lyrics/kein Projekt im Bühnenfenster)/Active (`Sync`-Banner, `Durchgang`, `Einzähler`) · Bewegung nach §3.7 (Scroll 280 ms `ease-in-out`, opt-in via `@media (prefers-reduced-motion: no-preference)`, Wort-Wipe bleibt linear bei Reduced Motion) · Zero-Rerender im rAF-Loop per `<Profiler>` in `KaraokeView.test.tsx` verifiziert · kompakt (980 px) und 200 % Zoom (480 CSS-px) geprüft · Review nach Modern Web Guidance, `/emil-design-eng` und `/apple-design`-Regeln aus §3. Physischer Zweitmonitor sowie macOS (`⌃⌘F`/grüner Knopf) und Linux mangels Hardware weiterhin nur per Code/CI abgedeckt.
> **Bekannte Probleme / offene Punkte:** Physischer Zweitmonitor sowie macOS-/Linux-Fenster- und Vollbildverhalten sind bis zu einem Lauf auf Zielhardware nur per Code/CI geprüft. Fensterposition/-größe des Bühnenfensters werden nicht separat über Sitzungen gespeichert (→ B21).
> **Hinweise für den nächsten Schritt:**
> - `Settings` enthält jetzt `countInEnabled` (`bool`), `countInBars` (`1..=2`) und `stageTextScale` (`60..=160`); `default-settings.json` und Rust-Defaults sind synchron (`frontend_default_settings_match`).
> - `Section.timing` (`LineTiming[]`) wird im Editor, in `section-ops.ts` (`mergeSectionWithNext`) und in `timing-actions.ts` bereits vollständig gepflegt und im Projekt-Schema (`.lwh` in S09) mitgespeichert; LRC/Enhanced-LRC-Export in S09 kann direkt `timingMapFor(project)` und `wordTimings(...)` aus `src/lib/timing/timing-engine.ts` wiederverwenden.
> - `StageApp` (`src/features/stage/StageApp.tsx`) hält über `stage://snapshot` eine schreibgeschützte Kopie von `project` aus dem Hauptfenster — beim Projekt-Speichern/Laden (S09) funktioniert das automatische Spiegeln weiter über `useProjectStore`-Änderungen in `useKaraokeCommands.ts`.

---

### S08b – Downbeat- und Intro-Erkennung am Liedanfang (🔧 Korrektur)

**Ziel:** Den hörbaren Liedanfang zuverlässig als Takt 1 und erste Sektion erkennen (statt den ersten Schlag bzw. Takt fälschlich in den „Vorlauf“ abzuschieben, wo keine Lyrics liegen können). Eingeschoben nach Nutzer-Feedback mit Timeline-Screenshot nach S08.
**Voraussetzungen:** S08.

**Aufgaben**
- [x] Ursache an den echten Beats („dizzy“, „it's all my fault“) und der Pipeline in `lwh-core::analysis` behoben: `score_phases_in_range` trennt Taktartwahl (`PhaseMode::MeterPeriodicity`) von der Phasenwahl (`HarmonicPhase` mit Chroma-Harmoniewechseln, `< 120 ms` Flux-Fenster und Drop-Wiedereinstiegen sowie `OpeningPhase` auf lokalem Intro-RMS gegen abgeschnittene Vollsignal-Anfänge auch bei leisen Intros vor lauten Drops).
- [x] `detect_tempo_segments`: Segment 0 mit eigenem Tempo bewertet seine Bar-Phase direkt auf `[0, Übergang)` statt vom Hauptteil durch eine Pause zu kopieren; Übergangshinweis rückt über stille Fade-Pausen bis zum Wiedereinstieg vor; `best_pair` gewichtet Nähe zum Hinweis gegen 2-Takt-Abdrift; `head_shift` normalisiert `kept[0].start_sec`.
- [x] Klemmen bei Start nahe Sample 0: `[−45 ms, 0)` in `refine_downbeat_phase` und Segment-0-Verfeinerung sowie `final_period - final_first_beat <= 45 ms` bei beat-starker `frame 0` schnappen auf `0,0 s` statt um `+1` Takt/Beat in den Vorlauf zu springen.
- [x] Struktur-Grenzen in `analysis::structure` richten sich an verifizierten Tempo-Segment-Übergängen aus (erledigt B16); Cache-Versionen auf `ANALYSIS_ALGO_VERSION = 4` (`-v4.json`) und `STRUCTURE_CACHE_VERSION = 3` (`-structure-v3.json`) erhöht.

**Tests**
- [x] Sechs neue Rust-Regressionstests (`trimmed_start_downbeat_is_not_pushed_to_pre_roll`, `equal_kicks_with_opening_chord_keep_downbeat_at_start`, `intro_segment_with_fade_pause_starts_at_beat_one_and_ends_at_drop`, `quiet_pickup_still_keeps_downbeat_at_start`, `quiet_intro_before_loud_drop_keeps_downbeat_at_start`, `tempo_segment_transition_places_intro_boundary`).
- [x] Release-CLI an beiden echten Beats des Nutzers geprüft (Dateien nicht eingecheckt).

**Akzeptanzkriterien**
- [x] Beide echten Beats beginnen in 4/4 mit Takt 1 und `Intro` exakt auf dem ersten musikalischen Schlag (`0,065 s` statt `0,652 s` bei „dizzy“; `0,116 s` statt `0,830 s` bei „it's all my fault“) und wechseln auf Bar 5 exakt am Drop (`9,513 s` bzw. `11,536 s`).
- [x] Echte schwache Auftakte vor Takt 1 bleiben weiter Vorlauf; `pnpm check` und `pnpm test:ui` grün.

**Commit:** `fix(S08b): align opening downbeat and intro section to audio start`

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Antigravity · **Commit:** `fix(S08b): align opening downbeat and intro section to audio start`
>
> **Zusammenfassung:** Am Beispiel-Screenshot („dizzy“) und in der CLI zeigten sich vier Ursachen, warum der Liedanfang im Vorlauf ohne Sektion/Lyrics landete: Segment 0 einer Tempo-Map übernahm die globale Bar-Phase über die Intro-Pause hinweg („dizzy“ `0,652 s` statt `0,065 s`, „it's all my fault“ `0,830 s` statt `0,116 s`), Beat-3-Kicks schlugen im Tiefband knapp Beat 1, frühe Angriffe `< 120 ms` oder `< 45 ms` vor Taktende wickelten um `+1` Takt um, und die Struktur-Analyse übersah die 4-Takt-Intro-Grenze. Nach dem Fix trennt `score_phases_in_range` Taktart-Periodizität (`MeterPeriodicity`) von harmonischer Phasenwahl (`HarmonicPhase`/`OpeningPhase`), Übergänge rücken über Fade-Pausen an den Wiedereinstieg (`best_pair` mit Hinweis-Nähe), Starts nahe Sample 0 klemmen sauber auf `0,0 s` und die Strukturanalyse übernimmt verifizierte Tempo-Übergänge als Intro-Grenze (D46, B16 erledigt; Caches `-v4` / `-structure-v3`). Beide echten Beats starten jetzt mit Takt 1 und `Intro bars 1..4` direkt auf dem ersten Schlag, während echte schwache Auftakte (`quiet_pickup`) unberührt Vorlauf bleiben.
>
> **Abweichungen vom Plan:**
> - ✨ Verbesserung: Korrekturschritt S08b nach Nutzer-Feedback eingeschoben und B16 (Tempo-Übergänge als Sektionsgrenze) vorgezogen — Grund: der fehlerhafte Liedanfang betraf beide realen Nutzer-Beats unmittelbar beim Schreiben von Lyrics in S08 — Auswirkung: Analyse-/Struktur-Caches auf `-v4` / `-structure-v3` angehoben, D46 ergänzt, B16 erledigt; UI/Frontend blieben unberührt.
>
> **Angepasste spätere Schritte:** keine (nur Cache-Versionen in `lwh-core`).
> **Verifikation:** `pnpm check` ✅ (`prettier`, `eslint --max-warnings 0`, `tsc`, Vitest: 39 Dateien / **386 Tests**, `cargo fmt`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`: **109 aktive Tests** = 50 `lwh_lib` + 1 `bindings` + 58 `lwh_core`, 1 ignorierter S03-Benchmark, `vite build`) · `pnpm test:ui` ✅ (**48** Playwright-Szenarien) · Release-CLI echte Beats (vorher → nachher): „dizzy“ `0,652 s` (102→86 BPM ab Takt 3/`5,327 s`, `Hook bars 1..19`) → **`0,065 s`** (102 BPM Takte 1–4 bis **`9,513 s`**, dann 86 BPM, `Intro bars 1..4` / `Verse` / `Bridge` / `Outro`, Raster `479 ms`, Struktur `440 ms`); „it's all my fault“ `0,830 s` (84→101 BPM ab Takt 4/`9,353 s`, `Intro bars 1..6`) → **`0,116 s`** (84 BPM Takte 1–4 bis **`11,536 s`**, dann 101 BPM, `Intro bars 1..4` / `Hook 5..20` / `Hook 21..36` / `Bridge` / `Outro`, Raster `616 ms`, Struktur `565 ms`).
> **Design-Checkliste §3.11:** – (reiner Rust-Analyse-/Strukturfix ohne UI-Änderungen; `pnpm test:ui` zur Regression mitgeprüft).
> **Bekannte Probleme / offene Punkte:** Bei realen Tracks mit absichtlichem leisem Auftakt vor Takt 1 gilt weiter D10 (Audio vor dem ersten Downbeat ist Vorlauf; ggf. manuell per „Downbeat hier setzen“ verschiebbar).
> **Hinweise für den nächsten Schritt:**
> - `ANALYSIS_ALGO_VERSION` = `4` (`-v4.json`), `STRUCTURE_CACHE_VERSION` = `3` (`-structure-v3.json`); S09 startet direkt auf dem sauberen Stand.

---

### S08c – Pro-Segment-BPM-Anzeige & -Bearbeitung auf der Timeline (🔧 Verbesserung zu D39 / B15)

**Ziel:** Bei Songs mit mehreren erkannten Tempo-Segmenten (`grid.tempoSegments`) wird über jedem Tempo-Bereich in der Timeline ein eigener BPM-Chip angezeigt und direkt voll einstellbar gemacht, ohne beim Bearbeiten eines Segments die übrigen Segmente zu verwerfen.
**Voraussetzungen:** S08b.

**Aufgaben**
- [x] `TempoTrack` (`src/features/timeline/TempoTrack.tsx`) als ruhige `22 px`-Leiste zwischen Lineal und Sektionsspur in `Timeline.tsx` (nur sichtbar bei `tempoSegments.length > 1`; bei konstantem Tempo ausgeblendet).
- [x] Pro-Segment-Popover mit `NumberField` (Eingabe/Scrubbing ±0,01/±1), `× 2` / `÷ 2`, Tap-Tempo (`T` für das geöffnete Segment oder Button), Segment-Versatz (`±1 ms` / `±10 ms`) und „Auf Analysewert zurücksetzen“; gemeinsamer Live-Edit-Hook (`useGridEditSession`, 700 ms → ein globaler Undo/Redo-Eintrag).
- [x] Reine Grid-Mathematik in `src/lib/grid/grid-math.ts` (`withSegmentBpm`, `scaleGridTempo`, `shiftTempoSegment`, `resetTempoSegment`, `segmentIndexAtSec`, `withMeter` mit monotoner `startBar`-Nachführung) sowie segmentfähiges Tap-Tempo in `src/store/grid-actions.ts` (`registerTap`, `setActiveTapSegment`, `requestOpenTempoSegment`).
- [x] `GridPopover` in der Toolbar spiegelt den BPM-Bereich (`min–max BPM · Taktart`), skaliert bei `× 2` / `÷ 2` alle Segmente, tappt/editiert das aktive Segment ohne Verlust der Karte, verlinkt aus der Segment-Übersicht direkt auf das Timeline-Segment-Popover und bietet „Konstantes Tempo“ als ausdrückliche Aktion.
- [x] Konsistenz in `requantizeSections` (D41), Audio-Engine (`engineSetGrid` / Metronom / Count-In), `timing-engine.ts` und Bühnenfenster sowie DE/EN-Übersetzungen und Demo-Variante (`?tempoMap=1`).

**Tests**
- [x] Unit- & Property-Tests in `src/lib/grid/grid-math.test.ts` (Monotonie über alle Segmente, `withSegmentBpm`, `scaleGridTempo`, `shiftTempoSegment`, `resetTempoSegment`, `withMeter`).
- [x] Store-/Integrations-Tests in `src/store/grid-actions.test.ts` (Live-Edit, Sektions-Requantisierung, `timingMapFor`, Engine-Sync, per-Segment-Tap-Tempo, Undo/Redo).
- [x] Komponenten-Tests in `src/features/timeline/TempoTrack.test.tsx` und `src/features/grid/GridPopover.test.tsx` (ruhiger Konstant-Zustand, Tastaturbedienung, Fokusübergabe, Undo/Redo, Reset, `T`-Tap-Tempo) sowie E2E-Test in `e2e/shell.spec.ts` (`pnpm test:ui` mit Screenshots hell/dunkel × DE/EN).

**Akzeptanzkriterien**
- [x] Bei ≥ 2 Tempo-Segmenten erscheint über jedem Bereich ein eigener, voll bedienbarer BPM-Chip ohne Verdeckung von Taktzahlen oder Sektionen; bei konstantem Tempo bleibt die Timeline ruhig.
- [x] Segment-Edits bewahren Nachbarsegmente, Sektionen, Timing, Metronom/Count-In und Bühnenfenster konsistent und rückgängig machbar; `B15` erledigt.
- [x] `pnpm check` und `pnpm test:ui` vollständig grün; Design-Checkliste §3.11 bestätigt.

**Commit:** `feat(S08c): per-segment BPM chips and editing on the timeline`

> **Status:** ✅ erledigt · **Datum:** 2026-12-09 · **Ausgeführt von:** Antigravity · **Commit:** `feat(S08c): per-segment BPM chips and editing on the timeline`
>
> **Zusammenfassung:** Songs mit mehreren Tempo-Segmenten zeigen jetzt in der Timeline direkt unter dem Lineal eine eigene `22 px`-Tempo-Leiste (`TempoTrack`) mit einem BPM-Chip über jedem erfassten Zeitbereich (`[startSec, next.startSec)`). Klick oder Tastatur öffnet ein kompaktes Segment-Popover mit BPM-`NumberField` (±0,01/±1), `× 2`/`÷ 2`, Tap-Tempo (`T` oder Button), Segment-Versatz (`±1`/`±10 ms`) und Zurücksetzen auf den Analysewert – live mit 700-ms-Zusammenfassung in einen einzigen globalen Undo/Redo-Eintrag (`D37`). Über `withSegmentBpm`, `scaleGridTempo`, `shiftTempoSegment` und `withMeter` bleiben die Segment-Startzeiten im Audio verankert und Folgetakte strikt monoton, sodass `requantizeSections` (D41), Audio-Engine (`engineSetGrid` / Metronom / Count-In), Editor-/Karaoke-Zeilenzeiten (`timingMapFor`) und Bühnenfenster konsistent mitlaufen. Bei konstantem Tempo (`tempoSegments.length <= 1`) bleibt `TempoTrack` ausgeblendet, und im globalen `GridPopover` schützt ein explizites „Konstantes Tempo“ vor versehentlichem Verlust von Segment-Edits (`D47`, `B15` erledigt).
>
> **Abweichungen vom Plan:**
> - ✨ Verbesserung: Eigener Zwischenschritt `S08c` eingeschoben (D47, `B15` erledigt); gemeinsame Live-Edit-Logik in `useGridEditSession` extrahiert, Fokus-Übergabe zwischen `GridPopover`-Übersicht und Timeline-Segment-Popover über `onCloseAutoFocus` + `requestOpenTempoSegment` entkoppelt, und `?tempoMap=1` als Browser-Demo-Option ergänzt, damit `?demo=1` weiterhin den ruhigen Konstant-Tempo-Fall testet — Grund: ohne Entkopplung hätte `GridPopover` beim Schließen den Fokus zurück zum Toolbar-Trigger geholt und das Segment-Popover sofort wieder geschlossen — Auswirkung: saubere Tastatur-/Fokusführung in beiden Fällen.
>
> **Angepasste spätere Schritte:** keine (S09 profitiert automatisch von den unveränderten `Grid.tempoSegments` im Schema).
> **Verifikation:** `pnpm check` ✅ (`prettier`, `eslint --max-warnings 0`, `tsc`, Vitest: 40 Dateien / **395 Tests**, `cargo fmt`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`: **109 aktive Tests** + 1 ignorierter S03-Benchmark, `vite build`) · `pnpm test:ui` ✅ (**52** Playwright-Szenarien in `dark/light × de/en`, Screenshots `tempo-segments` und `tempo-segment-popover` visuell geprüft). Werkzeugversionen wie §4.1 (`Node v26.14.0`, `pnpm 12.21.0`, `rustc 1.100.0`).
> **Design-Checkliste §3.11:** ✅ mit Einschränkungen — hell/dunkel × DE/EN in Screenshots geprüft (nur Token-Farben, ruhige `22 px`-Leiste ohne Überdeckung von Taktnummern oder Sektionen) · volle Tastaturbedienung (`Tab`, `Enter`/`Space`, `Esc`, Fokus-Rückgabe, `T` für Tap-Tempo im geöffneten Segment) · Zustände: `open`/`hover`/`focus-visible`/`locked`/`disabled` · Bewegung nach §3.7 (`.lwh-popover` & `.lwh-press` inklusive `data-modality="keyboard"` und `prefers-reduced-motion`) · keine neuen rAF-/Per-Frame-Renders · DE/EN-Parität grün · macOS/Linux weiterhin nur per Code/CI.
> **Bekannte Probleme / offene Punkte:** macOS/Linux weiterhin nur per Code/CI geprüft.
> **Hinweise für den nächsten Schritt:**
> - `GridPopover` und `TempoTrack` teilen sich `useGridEditSession(backend)` (`src/features/grid/useGridEditSession.ts`) sowie die Tap-Ziel-Steuerung in `src/store/grid-actions.ts`; bei S09-Projekt-Laden/Speichern werden `grid.tempoSegments` unverändert mitgesichert.

---

### S09 – Projektdateien, Autosave & Export

**Ziel:** Arbeit sicher speichern, wiederherstellen, teilen und exportieren.
**Voraussetzungen:** S08.

**Aufgaben – Projektdateien**
- [x] Schema `.lwh` v1 in `lwh-core::project` (D14): serde, `format: "lwh-project"`, `schemaVersion`, Inhalt laut §2.3, optional UI-Zustand; Validierung mit hilfreichen Fehlern; Migrationsgerüst inkl. vorbereitetem Testfall v1 → v2.
  ✎ S07: Notizen, Song-Info (inkl. Song-Sprache) und `orphanedLyrics` werden im Frontend bereits bearbeitet; `meta.modifiedAt` ändert sich bei jeder Bearbeitung (Basis für den Geändert-Status).
  ✎ S03: Grundstrukturen nach §2.3 (`Project`, `ProjectMeta`, `ProjectAudio`, `Grid`, `Section`, …) liegen bereits in `crates/lwh-core/src/project.rs` vor; S09 ergänzt `format`, Validierung und Migrationsgerüst.
- [x] Neu, Öffnen, Sichern, Sichern unter – atomar (temp + fsync + rename); Standardort beim ersten Sichern: Ordner der Audiodatei.
- [x] Geändert-Status im Fenstertitel (macOS „Name — Bearbeitet“, Windows/Linux „Name* – LWH“); Schließen/Beenden mit ungesicherten Änderungen → Dialog „Änderungen an „Name“ sichern?“ [Sichern] [Nicht sichern] [Abbrechen] (Close-Event des Fensters und `ExitRequested` bei ⌘Q).
- [x] Autosave/Wiederherstellung: Snapshot in `recovery/` (nicht in die Nutzerdatei) alle 30 s bzw. 3 s nach der letzten Änderung; beim Start ein nicht-modaler Hinweis auf dem Willkommensbildschirm („Ungesicherte Änderungen von … wiederherstellen?“) – kein Alert beim Start.
- [x] Zuletzt geöffnet (max. 10): Datei › Zuletzt geöffnet ▸ inkl. „Liste löschen“ und Willkommensliste; fehlende Dateien markiert.
  ✎ S02: Untermenü „Zuletzt geöffnet“ ist ein deaktivierter Platzhalter in `buildMenuModel` (`menu-model.ts`) – dynamische Einträge brauchen eine Strukturänderung (der Tauri-Menü-Renderer baut dann neu). `app.quit` (`app_quit`) und das Schließen des Hauptfensters (`windows.rs › on_window_event`, beendet die App) sind die Stellen für die Ungesichert-Abfrage; atomares Schreiben: `lwh_core::io::write_atomic`.
- [x] Audiodatei fehlt: Suche über den relativen Pfad, dann gleicher Ordner + Dateiname + Hash; sonst Dialog „Beat nicht gefunden“ [Suchen…]; bei abweichendem Hash Warnung (Raster behalten oder neu analysieren).
- [x] Projekt-Paket `.lwhz` (ZIP: `project.json` + Audio + optional Analyse-Cache): „Als Paket exportieren…“; Öffnen entpackt in einen gewählten Ordner und öffnet das Projekt.
- [x] Dateizuordnungen `.lwh`/`.lwhz` (Bundle-Konfiguration) + Öffnen per Doppelklick: `tauri-plugin-single-instance` (Pfad aus der zweiten Instanz an die laufende weiterreichen), macOS über `RunEvent::Opened`.

**Aufgaben – Export** (Datei › Exportieren ▸, Dialog mit Vorschau)
- [x] TXT: Titel, optional BPM/Taktart, Sektionen mit `[Strophe 1]`-Überschriften.
- [x] Markdown: `# Titel`, Metadaten, `## Strophe 1 · 16 Takte`, Zeilen mit harten Umbrüchen.
- [x] LRC: Header `[ti:]`, `[ar:]`, `[length:]`, `[re:LWH]`, `[ve:]`; `[mm:ss.xx]` je nicht-leerer Zeile (Overrides berücksichtigt); Optionen: Pausen als leere Zeitzeilen, „Enhanced LRC“ mit Wort-Zeitstempeln `<mm:ss.xx>`.
- [x] PDF (Frontend, D22): pdf-lib + fontkit mit eingebetteter TTF (Umlaute, ß); A4/Letter nach Locale; Kopf mit Titel, Interpret, BPM, Taktart (und Tonart, falls vorhanden); Strukturübersicht; Sektionen mit Überschriften, optional Taktnummern; Seitenumbruch ohne verwaiste Überschriften; Seitenzahlen.
- [x] „In Zwischenablage kopieren“ für TXT/MD/LRC.
- [x] TXT/MD/LRC-Generatoren in `lwh-core::export` (Rust) mit Golden-File-Tests.

**Tests**
- [x] Round-Trip Speichern/Laden (Rust + TS-Typen), atomares Schreiben, Wiederherstellungslogik, Migrationstestfall, Golden Files TXT/MD/LRC, PDF-Smoke-Test (gültig, enthält Text), fehlende Audiodatei.

**Akzeptanzkriterien**
- [x] Kein Datenverlust beim Beenden oder Absturz (Prozess hart beenden → Wiederherstellung wird angeboten).
- [x] `.lwh` per Doppelklick öffnet LWH (installierte Version) bzw. die laufende Instanz.
- [ ] LRC läuft in einem gängigen LRC-fähigen Player synchron (manuell geprüft).

**Commit:** `feat(S09): project files, autosave recovery and txt/md/lrc/pdf export`

> **Status:** ✅ erledigt · **Datum:** 2026-12-10 · **Ausgeführt von:** Antigravity · **Commit:** `feat(S09): project files, autosave recovery and txt/md/lrc/pdf export`
>
> **Zusammenfassung:** Projekte lassen sich jetzt vollständig als `.lwh`-Datei (JSON v1 mit `format: "lwh-project"`, Validierung, Migrationsgerüst, atomarem Speichern und optionalem `ProjectUiState`) sowie als portables `.lwhz`-ZIP-Paket (inkl. Audio und optionalem Analyse-Cache) speichern, öffnen und entpacken. `dirty`-Status im Fenstertitel, Rückfrage bei ungesicherten Änderungen (`CloseRequested`, `ExitRequested`, Neu/Öffnen/Import), 3-s-/30-s-Autosave-Recovery mit nicht-modalem Willkommens-Banner, „Zuletzt geöffnet“ (max. 10, Menü + WelcomeScreen, fehlende Dateien markiert, „Liste löschen“), Audio-Wiederfindung (relativer Pfad, Ordner + Dateiname + SHA-256, manueller Suchdialog, Hash-Warnung) sowie Single-Instance-Dateiöffnung und Bundle-Dateizuordnungen sind aktiv. Der Export-Dialog (`ExportDialog`) bietet Live-Vorschau, Zwischenablage und Dateiausgabe für TXT, Markdown, LRC (inkl. Pausen & Enhanced-LRC-Worttags aus `lwh-core::export` mit Golden-File-Tests) sowie PDF (`pdf-lib` + `@pdf-lib/fontkit` mit eingebetteten Atkinson-Hyperlegible-TTFs inkl. Umlauten/ß).
>
> **Abweichungen vom Plan:**
> - ✨ Verbesserung: `lwh-core::timing` (`build_timing_map`, `section_timed_lines`, `timed_words_for_line`) implementiert die stückweise Tempo-Map-Berechnung deckungsgleich zu `src/lib/timing/timing-engine.ts` in Rust — Grund: LRC- und Enhanced-LRC-Zeitstempel müssen bei Songs mit Tempo-Segmenten exakt zur Karaoke-Vorschau passen — Auswirkung: einheitliche Zeitbasis zwischen Rust-Export und Frontend (`D48`).
> - ✨ Verbesserung: `pdf-export.ts` wird über `await import('./pdf-export')` erst beim Öffnen bzw. Exportieren eines PDFs nachgeladen — Grund: vermeidet ein starkes Anwachsen des initialen JS-Bundles durch `pdf-lib`, `@pdf-lib/fontkit` und drei TTF-Schriften — Auswirkung: Main-Chunk bleibt bei `1 147,01 kB`, PDF-Generator liegt im eigenen Lazy-Chunk (`D48`).
> - ✨ Verbesserung: `SegmentedControl` nutzt `flex-auto` statt `flex-1`, und der „Exportieren“-Button in der Toolbar nutzt `variant="primary"` — Grund: beim Screenshot-Review in `dark/light × de/en` wurde „Markdown“ im 4er-Switch leicht beschnitten und die primäre Export-Aktion benötigte klaren Kontrast — Auswirkung: alle vier Export-Formate bleiben ungekürzt lesbar.
> - 🔧 Ausstehend (begründete Ausnahme nach §0.5): Das Akzeptanzkriterium „LRC läuft in einem gängigen LRC-fähigen Player synchron (manuell geprüft)“ bleibt vorerst `- [ ]`, weil in dieser Windows-Umgebung kein externer Drittanbieter-LRC-Player installiert war; Zeitstempel, `[mm:ss.xx]`-/`<mm:ss.xx>`-Syntax, Header-Tags, Pausenzeilen und Pacing wurden über Golden-File-Tests (`export_golden.rs`), `timing_map`-Parität mit der Karaoke-Vorschau sowie reale LRC-/Enhanced-LRC-Dateiausgaben im Live-Smoke-Test verifiziert.
>
> **Angepasste spätere Schritte:** keine (`B20` aus S07 erledigt; `.lwh`-UI-Zustand `ProjectUiState` kann in späteren Schritten optional erweitert werden).
> **Verifikation:** `pnpm check` ✅ (`prettier`, `eslint --max-warnings 0`, `tsc`, Vitest: 45 Dateien / **412 Tests**, `cargo fmt`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`: **129 aktive Tests** = 54 `lwh_lib` + 1 `bindings` + 71 `lwh_core` + 3 `export_golden`, 1 ignorierter S03-Benchmark, `vite build`) · `pnpm test:ui` ✅ (**56** Playwright-Szenarien in `dark/light × de/en`, Screenshots `export-dialog`, `unsaved-dialog`, `welcome-recovery` visuell geprüft) · `pnpm tauri build` ✅ (`LWH_0.1.0_x64_en-US.msi` 6,46 MiB, `LWH_0.1.0_x64-setup.exe` 4,72 MiB) · `pnpm tauri dev` ✅ (WebView2 CDP: `TITLE: LWH`, `ERRORS: []`) · Live-Smoke-Test gegen portables Release-Build (`lwh.exe` + `portable.flag` + CDP): Round-Trip `.lwh`/`.lwhz`, `recent_list`, TXT-/Enhanced-LRC-Export, harter Absturz per `taskkill /F` → Recovery-Banner nach Neustart sowie Zweitinstanz-Öffnung `.lwh` per `tauri-plugin-single-instance` mit 0 Konsole-/Seitenfehlern. Werkzeugversionen wie §4.1 (`Node v26.14.0`, `pnpm 12.21.0`, `rustc 1.100.0`).
> **Design-Checkliste §3.11:** ✅ mit Einschränkungen — hell/dunkel × DE/EN in Screenshots geprüft (`export-dialog`, `unsaved-dialog`, `welcome-recovery`, nur Token-Farben) · volle Tastaturbedienung (`Tab`, `Enter`/`Space`, `Esc` in Dialogen, SegmentedControl, Shortcuts `Mod+S`/`Mod+Shift+S`/`Mod+O`/`Mod+N`/`Mod+E`) · Zustände (`open`/`hover`/`focus-visible`/`disabled`/Fehlzustand bei fehlenden Recent-Einträgen) · `.lwh-popover` / `.lwh-dialog` + `.lwh-press` mit `prefers-reduced-motion` · PDF-Export per Dynamic Import entkoppelt, keine Per-Frame-Renders · DE/EN-Parität grün · macOS-Doppelklick (`RunEvent::Opened`) & Linux weiterhin nur per Code/CI.
> **Bekannte Probleme / offene Punkte:** Manuelle Gegenprobe der exportierten LRC-Datei in einem externen LRC-Player sowie echte Doppelklick-/Finder-Tests unter macOS (`RunEvent::Opened`) und Linux stehen mangels Zielumgebung noch aus.
> **Hinweise für den nächsten Schritt:**
> - `crates/lwh-core/src/export.rs` und `src/features/export/pdf-export.ts` bilden die gemeinsame Export-Basis (für späteren Audio-/Video-Mixdown ab S13 einfach in `ExportDialog` als weiteres Format ergänzbar); `crates/lwh-core/src/project.rs` enthält jetzt `MigrationStep` und den vorbereiteten Test `migration_framework_upgrades_v1_to_v2`.
> - Für S10 (Phonetik-Engine & Lexika DE/EN) liegt `crates/lwh-core/src/phonetics/mod.rs` bereit; `serde_json` steht in `crates/lwh-core/Cargo.toml` bereits unter `[dependencies]`.

---

### S10 – Phonetik-Engine & Lexika (DE/EN)

**Ziel:** Präzise Silben, Betonung, Lautschrift und Reimschlüssel für Deutsch und Englisch – offline (D15).
**Voraussetzungen:** S09 (fachlich genügt S07).

**Aufgaben**
- [x] Architektur `lwh-core::phonetics`: Trait `PhoneticBackend`; `WordPhonetics { phonemes, syllables[{ phonemes, stress }], source: Lexicon | Rules | User }`; einheitliches IPA-basiertes Phoneminventar; Vokalklassen für unreine Reime.
  ✎ S07: Trait `PhoneticBackend` (`word_syllables`, `analyze_line(s)`), `LinePhonetics`/`WordSyllables` (UTF-16-Offsets), `tokenize_words` und `HeuristicBackend` existieren; `phonetics_analyze_lines` (`src-tauri/src/commands/phonetics.rs`) nur auf das neue Backend umstellen. Fixture `tests/fixtures/syllables.json` (auch vom TS-Demo-Port genutzt) erweitern statt ersetzen.
- [x] Tokenisierung (unicode-segmentation): Apostrophe und Kontraktionen („gonna“, „'cause“, „hab's“, „nich'“), Bindestriche, Zahlen → Wörter (DE/EN bis 9999 + Jahreszahlen), Ad-libs in Klammern `(yeah)` als solche markiert (Option „Ad-libs nicht mitzählen“).
- [x] EN: CMUdict (ARPAbet → IPA, Betonung) + Regel-Fallback für unbekannte Wörter (Vokalgruppen mit Ausnahmen: stummes e, -ed, -es, -le).
- [x] DE: regelbasierte G2P (sch, ch [ç/x], ck, ph, qu, sp/st, v, w, z, ß, ie, ei/ai, eu/äu, au; Doppelvokal/Dehnungs-h → lang, Doppelkonsonant → kurz; Auslautverhärtung; -ig; -er/-en als ɐ/ə; unbetonte Präfixe be-/ge-/ver-/zer-/er-/ent-/emp-; betonte Lehnwort-Suffixe -ion/-ieren/-ität/-ie/-ur/-ant/-ent/-ist; Komposita-Heuristik); optional ein Lexikon aus Wiktionary-IPA (CC BY-SA – Lizenzpflichten beachten).
- [x] Silbentrennung für die Anzeige („Re·gen·bo·gen“) über Trennmuster (`hyphenation`-Crate; Lizenz der Muster prüfen), abgeglichen mit der phonetischen Silbenzahl.
- [x] Reimschlüssel: (1) perfekt = ab dem letzten betonten Vokal; (2) Vokalfolge der letzten 1–4 Silben (Assonanz, mehrsilbig); (3) Vokalklassen-Variante (unrein). Bewertung `rhyme_score(a, b) → { score 0…1, kind, syllables }`.
- [x] Lexikon-Build in `tools/lexicon/` (reproduzierbar; Quellen als normalisierte TSV mit Lizenzdateien eingecheckt) → `phonetics.sqlite` wird beim Build erzeugt (nicht eingecheckt) und als Tauri-Ressource gebündelt; Indizes auf Wort und Reimschlüsseln; Worthäufigkeiten für das Ranking (Quelle mit passender Lizenz).
  ✎ S10: statt SQLite eingebettete, eingecheckte TSV/TXT-Dateien (D49); Wort-Index = Binärsuche, Reim-Index = Lazy-Map je Sprache nach letzter Vokalklasse.
- [x] Nutzerwörterbuch (App-Daten, je Sprache): eigene Aussprache/Silbenzahl für Slang und Namen; hat Vorrang.
- [x] LRU-Cache je (Sprache, Wort); `phonetics_analyze_lines` auf das neue Backend umstellen (gleiche Signatur), dazu `phonetics_word`, `rhymes_find(lang, word, { kinds, syllables, limit })`, `user_lexicon_*`.

**Tests**
- [x] EN: Lexikonwörter 100 % korrekt; Regel-Fallback ≥ 90 % auf einer zurückgehaltenen CMUdict-Stichprobe.
- [x] DE: kuratierte Liste mit ≥ 300 Wörtern (u. a. Theater, Museum, Poesie, Feuer, Bauer, Familie, Italien, Ozean, beobachten, geehrt, Seeigel, Regenbogen) und erwarteten Silbenzahlen; ≥ 95 % korrekt; Grenzfälle dokumentiert.
- [x] Reimpaare DE/EN (perfekt, unrein, mehrsilbig) als Tabellentests.
- [x] Performance: 100 Zeilen < 20 ms (warm), Lexikon-Start < 100 ms.

**Akzeptanzkriterien**
- [x] Zielquoten erreicht; Lizenzen aller Daten in `docs/THIRD_PARTY_NOTICES.md`.
- [x] Installer-Zuwachs durch Lexika ≤ 30 MB (sonst begründen).

**Commit:** `feat(S10): offline phonetics engine with lexicons, syllables and rhymes`

> **Status:** ✅ erledigt · **Datum:** 2026-12-10 · **Ausgeführt von:** Claude Opus 5.5 (Claude Code) · **Commit:** `feat(S10): offline phonetics engine with lexicons, syllables and rhymes`
>
> **Zusammenfassung:** `lwh_core::phonetics` ist jetzt eine echte Offline-Phonetik-Engine (D49): `PhoneticEngine` (global über `engine()`) liefert Silben, IPA mit Betonung, Silbentrennung, Reimschlüssel und Herkunft je Wort – Nutzerwörterbuch vor Lexikon vor Regeln, mit LRU-Cache. Englisch nutzt CMUdict (124 926 Einträge) plus Stamm-Ableitungen und Letter-to-Sound-Regeln, Deutsch eine regelbasierte G2P (Präfixe, Dehnungs-h, ç/x, Auslautverhärtung, -ig, ɐ/ə, Lehnwort-Betonung, Latein-„-i·e“) plus ein handgeschriebenes Lexikon für Lehnwörter und Ausnahmen; Zahlen werden gesprochen gezählt („1999“, „24/7“), Ad-libs in Klammern markiert. `rhyme_score` unterscheidet perfekt/slant/Assonanz mit Silbenzahl, `rhymes_find` sucht in den Häufigkeitslisten. Die Tauri-Commands `phonetics_analyze_lines` (gleiche Signatur, jetzt mit `adlib` je Wort), `phonetics_word`, `rhymes_find` und `user_lexicon_list/set/remove` sind verdrahtet; Lexika und Reim-Indizes werden beim Start im Hintergrund vorgewärmt. Editor-Gutter, Karaoke-Wort-Timing und der LRC-Export zählen damit einheitlich mit der neuen Engine; die Einstellung „Ad-libs mitzählen“ (Editor) steuert die Gutter-Summe.
>
> **Abweichungen vom Plan:**
> - ✨ Verbesserung: Lexika als eingecheckte, normalisierte TSV/TXT-Dateien, die `lwh-core` per `include_str!` einbettet (Binärsuche über CMUdict, Lazy-Maps), statt einer beim Build erzeugten `phonetics.sqlite` als Tauri-Ressource — Grund: kein SQLite-C-Build, keine Ressourcenpfade (Portabel-/Installiert-Modus, Tests, CLI identisch), Start 13 ms statt Datenbank-Öffnen — Auswirkung: `rusqlite` entfällt vorerst; `tools/lexicon/build.py` (feste Commits, `--check`) ist der reproduzierbare Lexikon-Build; Installer +1,46 MiB (MSI) / +1,20 MiB (NSIS). S11 muss OpenThesaurus (LGPL) als separate Datei bündeln (✎ S11).
> - ✨ Verbesserung: Silbentrennung über eine eigene Liang-Implementierung (≈ 60 Zeilen) mit den hyph-utf8-Mustern de-1996 (MIT) und en-us statt `hyphenation`-Crate — Grund: das Crate kann nur „alle Sprachen“ oder nur en-US einbetten und ist seit 2021 unverändert — Auswirkung: nur die zwei benötigten Mustersätze (≈ 300 KB); bei abweichender Teilzahl werden lockerere Randminima versucht („O·ze·an“).
> - ✨ Verbesserung: Englische Unbekannte laufen erst über CMUdict-Stämme (Plural, -ed, -ing, -er, -ly …, g-dropping „rollin'“ → rolling mit /ɪn/), dann über die Regeln; im deutschen Text bekommen häufige englische Wörter, die die deutsche Liste nicht kennt, die CMUdict-Aussprache (Denglisch) — Grund: Rap-Texte mischen Sprachen und Slang.
> - ✨ Verbesserung: `WordSyllables.adlib` + Einstellung `countAdlibs` (Standard an, Einstellungen › Editor mit Erklärtext) als Umsetzung von „Option Ad-libs nicht mitzählen“ — Grund: die Option wirkt nur auf die Anzeige, der Wort-Wipe soll Ad-libs weiter zeitlich berücksichtigen — Auswirkung: `lineSyllables(phonetics, countAdlibs)` im Frontend; `settings.json` +1 Feld (Rust-Default, `default-settings.json`, MockBackend synchron).
> - ✨ Verbesserung: Reimsuche sortiert perfekt → slant → Assonanz und erst innerhalb nach Score × Häufigkeit — Grund: reine Score × Häufigkeit-Sortierung stellte häufige unreine Reime („bitte“) vor seltene perfekte („Diebe“) — Auswirkung: S11 bekommt sinnvoll sortierte Listen; `rankScore` bleibt für eigene Sortierungen.
> - ✨ Verbesserung: Reimregeln gegen Scheinreime: die übereinstimmenden Vokale müssen die betonten Schlussteile beider Wörter abdecken (oder ≥ 2 Silben bis zur Betonung des kürzeren – für Komposita), reine Schwa-/ɐ-Übereinstimmung zählt nie („fire“/„her“, „Regen“/„haben“, „Feuer“/„Mauer“ sind keine Reime).
> - ✨ Verbesserung: Dev-CLI `cargo run -p lwh-core --release --example phonetics -- de Wort…` (IPA, Silben, Trennung, Quelle, Reimschlüssel, Top-Reime, Zeiten) analog zu `analyze`.
> - 🔧 Korrektur: Die deutschen Silbenquoten werden in einem eigenen Fixture `tests/fixtures/phonetics_de.tsv` (625 Wörter) geprüft; `syllables.json` bleibt unverändert der gemeinsame Vertrag von Rust-Heuristik und TS-Demo-Port (die Engine besteht ihn zusätzlich vollständig) — Grund: „erweitern statt ersetzen“ hätte den TS-Port (bewusst nur grobe Heuristik) rot gemacht — Auswirkung: zwei Fixtures mit klarer Rolle.
> - 🔧 Korrektur: `lwh-core::timing::timed_words_for_line` (LRC/Enhanced-LRC) nutzt jetzt die Engine statt `HeuristicBackend` — Grund: sonst wichen Export-Wortzeiten von Vorschau und Gutter ab (D48) — Auswirkung: Golden Files unverändert grün.
> - ⏩ Verschoben: optionales deutsches Wiktionary-IPA-Lexikon → B23 (Regeln + eigenes Lexikon erreichen die Quote; CC-BY-SA-Datei nur bei Bedarf). Kompositumzerlegung mit Nebenbetonung → B24 (die „Komposita-Heuristik“ beschränkt sich auf Präfixgrenzen, Erstbetonung und die Reimregel für ≥ 2 Silben). Großschreibung deutscher Vorschläge → B22. Anzeige-Trennung vs. Zählung („Fa·mi·lie“ bei 4 Silben) → B25.
>
> **Angepasste spätere Schritte:** S11 (✎ S10: Reim-Bausteine, `phoneticsWord`, Nutzerwörterbuch-API, `rhymesFind`-Sortierung, kleingeschriebene Kandidaten, OpenThesaurus als separate Datei, SyllableService-Cache nach Wörterbuchänderungen leeren), S12 (✎ S10: lokale Prüfung direkt über Engine und `rhyme_score`)
> **Verifikation:** `pnpm check` ✅ (`prettier`, `eslint --max-warnings 0`, `tsc`, Vitest: 46 Dateien / **417 Tests**, `cargo fmt`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`: **158 aktive Tests** = 55 `lwh_lib` + 1 `bindings` + 90 `lwh_core` + 3 `export_golden` + 9 `phonetics_quality`, 1 ignorierter S03-Benchmark, `vite build`) · `pnpm test:ui` ✅ (**56** Playwright-Szenarien, Screenshot `settings-editor` hell/dunkel × DE/EN geprüft) · `pnpm tauri build` ✅ (`LWH_0.1.0_x64_en-US.msi` 7,92 MiB, `LWH_0.1.0_x64-setup.exe` 5,92 MiB; Zuwachs durch Lexika +1,46/+1,20 MiB ≪ 30 MB) · Quoten: **DE 100 %** auf 625 kuratierten Wörtern (erster Lauf auf den ersten 525: 99,6 %, danach eine Regel ergänzt [-tient] und eine falsche Erwartung korrigiert [„Januar“ 3]; 100 weitere Wörter vorab zurückgehalten: 100/100, dann ins Fixture übernommen) · **EN-Regelfallback 92,2 %** auf 5 631 zurückgehaltenen CMUdict-Wörtern (jedes 7. Wort aus CMUdict ∩ Häufigkeitsliste, die Regeln sehen das Lexikon nicht) · CMUdict-Wörter 100 % aus dem Lexikon (Stichprobe jedes 97. Eintrags, Silbenzahl = ARPAbet-Vokale) · Reimpaare DE/EN (perfekt, slant, Assonanz, mehrsilbig, Nicht-Reime) als Tabellentest · Leistung (Release): Lexikon-Start 13 ms (DE) / 5 ms (EN), 100 Zeilen warm 0,14 ms, Reim-Index einmalig ≈ 45 ms (EN) / ≈ 105 ms (DE, im Hintergrund), Reimsuche danach 1–5 ms · Nativer Smoke (portables Release-Build + WebView2-CDP): `phonetics_analyze_lines` (Zahlen, Ad-lib-Flag), `phonetics_word` („ˈʁeː.ɡən.bo.ɡən“, „Re·gen·bo·gen“), `rhymes_find` (2,5 ms, Index vorgewärmt), `user_lexicon_set/remove` mit `data/user/user-lexicon.json`, 0 Konsolen-/Seitenfehler, keine Panics. Werkzeugversionen wie §4.1; neu: `lru` 0.19 (MIT).
> **Design-Checkliste §3.11:** ✅ (kleiner UI-Anteil: ein Schalter) — hell/dunkel × DE/EN im Screenshot `settings-editor` geprüft · nur bestehende Komponenten/Token (`Switch`, `Row`, Footnote-Hinweis) · per Tastatur erreichbar, Label über `htmlFor`, Erklärung über `aria-describedby` (Komponententest) · keine neuen Befehle/Animationen · Texte DE/EN (Titel-Schreibweise EN „Count Ad-Libs“), „Kommt bald“-Hinweis aktualisiert · 200 %/kompakt unverändert (Einstellungsfenster-Layout wie bisher).
> **Bekannte Probleme / offene Punkte:** Deutsche Reimkandidaten stammen aus Untertitel-Häufigkeitslisten: kleingeschrieben (B22) und mit englischen Einsprengseln/Namen („wells“, „cheers“) – S11 filtert/ranked. Komposita reimen ohne Nebenbetonung nur als Slant auf ihr Zweitglied (B24). Die Anzeige-Trennung folgt den Trennregeln und kann bei Latein-„-ie“ weniger Teile als Silben zeigen (B25). Ändert sich das Nutzerwörterbuch, behält der Frontend-`SyllableService` alte Zeilen-Ergebnisse bis zum Neustart (S11 bringt die UI dafür und leert dann den Cache). Der Browser-Demo nutzt weiter die grobe TS-Heuristik und eine kleine Rechtschreib-Reimliste.
> **Hinweise für den nächsten Schritt:**
> - Rust: `lwh_core::phonetics::{engine, PhoneticEngine, rhyme_score, RhymeKind, RhymeQuery, WordPhonetics}`; Aussprache eines Wortes: `engine().pron(lang, word)` (`Pron { phones, stress, breaks }`), Silben: `syllabify(lang, &pron)`, Vokalfolge: `rhyme::vowel_pattern`. Tokenizer mit Ad-libs/Zahlen: `tokenize::tokenize(lang, line)`.
> - Frontend: `backend.phoneticsWord`, `backend.rhymesFind` (→ `RhymeSuggestion`, Zahlen nie `null`), `backend.userLexiconList/Set/Remove`; Demo-Gegenstücke in `src/lib/phonetics/demo-phonetics.ts`. Zeilensumme ohne Ad-libs: `lineSyllables(phonetics, countAdlibs)` aus `heuristic-syllables.ts`.
> - Neue Lexikon-Quellen nur über `tools/lexicon/build.py` (feste Commits) und mit Eintrag in `docs/THIRD_PARTY_NOTICES.md`; eigene Ausnahmen gehören in `crates/lwh-core/data/phonetics/de_lexicon.tsv` (IPA mit `ˈ` und `.`; Flexionsformen werden abgeleitet), Problemwörter zusätzlich ins Fixture `phonetics_de.tsv`.


---

### S11 – Reim-Highlighting, Flow-Meter & Offline-Vorschläge

**Ziel:** Das Signatur-Feature – Reime sichtbar machen wie mit dem Textmarker, Flow messbar machen, passende Wörter vorschlagen.
**Voraussetzungen:** S10.

**Aufgaben**
- [x] Reimanalyse je Sektion (Rust): Endreime → Reimschema-Buchstaben (A, B, C … in Reihenfolge des Auftretens); mehrsilbige Reime über die Vokalfolgen der letzten 2–5 Silben, auch über Wortgrenzen (silbengenaue Spannen); Binnenreime (Fenster ± 2 Zeilen); Stoppwort-Filter für Einsilber außerhalb des Zeilenendes.
  ✎ S10: Bausteine liegen in `lwh_core::phonetics`: `engine().pron(lang, word)` (gecacht), `rhyme_score(a, b)` (perfekt/slant/Assonanz + übereinstimmende Silben), `rhyme::vowel_pattern`/`perfect_key`/`rhyme_tail`, `syllabify` und `Pron.stress`. Für Reime über Wortgrenzen die `Pron`s der letzten Wörter aneinanderhängen (Phone + Stress) und wie ein Wort bewerten. `LinePhonetics.words[].adlib` markiert Ad-libs.
- [x] Hervorhebung (CodeMirror-Mark-Decorations) im Textmarker-Stil nach §3.4: hell = Multiply-Unterlegung, dunkel = Markerfarbe als Text + 16 %-Unterlegung; leicht unregelmäßige, abgerundete „Marker“-Kanten; stabile Farbvergabe (eine Gruppe behält beim Tippen ihre Farbe); Reihenfolge laut §3.4; über 8 Gruppen → Unterstreichungsvarianten; Marker-Reveal laut §3.7.
  ✎ S07: Dekorationen entstehen in `buildDecorations` (`features/editor/cm/section-extensions.ts`) aus `LineContext`; die Silbenzahl sitzt als `::after` am rechten Zeilenrand (`.cm-line` hat 3,25 rem Innenabstand rechts) – Reimbuchstabe/Flow-Meter dort ergänzen.
- [x] Modi (Ansicht-Menü, Editor-Leiste, Shortcut): Aus · Endreime · Alle Reime · Vokale (Vokalfolge/Betonung einblenden). Hover über ein Reimwort hebt die ganze Gruppe hervor.
- [x] Rechter Gutter: Reimschema-Buchstabe (farbiger Chip **mit** Buchstabe), Silbenzahl, Flow-Meter.
- [x] Flow-Meter (Konzept 2.3): Dichte = Silben / (Takte der Zeile × Schläge pro Takt); Ziel je Projekt („Entspannt ≈ 2/Schlag“, „Normal ≈ 3“, „Double-Time ≈ 4+“); Mini-Balken; Warnungen über 4,5 Silben/Schlag („sehr dicht“) bzw. über 7 Silben/s („kaum rappbar“, einstellbar), Hinweis unter 1/Schlag; Tooltip mit Zahlen („14 Silben · 3,5 pro Schlag · 5,4/s bei 92 BPM · +2 ggü. voriger Zeile“). Warnungen immer mit Icon + Text.
- [x] Wort-Popover (Hover bzw. Tastenkürzel): IPA, Silbentrennung, Betonungsmuster (●○○), Reimgruppe, „Aussprache anpassen…“ (Nutzerwörterbuch), „Reime finden“.
  ✎ S10: `backend.phoneticsWord(lang, word)` liefert `ipa`, `hyphenation`, `syllables[].stress`, `syllableCount`, `source`, `rhymeKey`, `vowels`; das Nutzerwörterbuch hat `userLexiconList/Set/Remove` (IPA mit `ˈ`/`'` und `.` oder nur Silbenzahl; gespeichert in `<data>/user-lexicon.json`, Änderungen leeren den Cache). Nach einer Änderung im Wörterbuch muss der Frontend-`SyllableService`-Cache für die Sprache verworfen werden (noch keine API dafür).
- [x] Inspector-Tab „Reime“: Eingabe (folgt dem Wort am Cursor, anheftbar), Filter perfekt/unrein/mehrsilbig/Assonanz + Silbenzahl, Ergebnisse nach Silben gruppiert, Ranking Score × Häufigkeit; Klick/Enter ersetzt bzw. fügt ein (Undo-fähig); voll tastaturbedienbar.
  ✎ S10: `backend.rhymesFind(lang, word, { kinds, syllables, limit })` → `RhymeSuggestion[]` (Reihenfolge perfekt → slant → Assonanz, darin `rankScore` = Score × Häufigkeit; `matchedSyllables` für „mehrsilbig“). Kandidaten sind kleingeschrieben (Häufigkeitslisten aus Untertiteln) – deutsche Substantive für die Anzeige großschreiben (B22) und englische Einsprengsel/Namen in der deutschen Liste filtern. Erster Aufruf je Sprache baut den Index (Release ≈ 45 ms EN / ≈ 105 ms DE, beim App-Start im Hintergrund vorgewärmt).
- [x] Synonyme: OpenThesaurus (DE, LGPL – separate Datendatei) und WordNet oder Moby (EN) über den Lexikon-Build; eigener Abschnitt im Reime-Tab.
  ✎ S10: Der Lexikon-Build ist `tools/lexicon/build.py` (feste Commits, Ausgabe nach `crates/lwh-core/data/phonetics/`, eingebettet per `include_str!`, D49). OpenThesaurus (LGPL) muss laut §4.5 eine separat austauschbare Datei bleiben – also **nicht** einbetten, sondern als Tauri-Ressource bündeln (oder hierfür SQLite einführen).
- [x] Performance: Analyse 150–250 ms nach einer Tipp-Pause, inkrementell je Sektion; keine Eingabeverzögerung.

**Tests**
- [x] Reimgruppen und Schema für kuratierte, selbst geschriebene Strophen DE/EN; Farbstabilität beim Tippen; Flow-Berechnung; Kontrast der Marker-Kombinationen; Komponententests für den Reime-Tab.

**Akzeptanzkriterien**
- [x] Reime in den Beispieltexten nachvollziehbar markiert (Endreim, mehrsilbig, Binnenreim); nie nur über Farbe (Buchstaben, Hover).
- [x] Tippen bleibt bei 200 Zeilen flüssig.
- [x] Das Signatur-Element wirkt ruhig, nicht bunt-chaotisch (bei „Alle Reime“ Intensität begrenzen); Design-Checkliste §3.11 bestätigt.

**Commit:** `feat(S11): highlighter-style rhyme analysis, flow meter and suggestions`

> **Status:** ✅ erledigt · **Datum:** 2026-12-10 · **Ausgeführt von:** Muse Ember 1.1 Free (OpenCode) · **Commit:** `feat(S11): highlighter-style rhyme analysis, flow meter and suggestions`
>
> **Zusammenfassung:** Das Signatur-Feature ist da: Der Editor markiert Reime wie mit dem Textmarker (acht Markerfarben stabil je Gruppe, Schema-Buchstaben A/B/C im rechten Gutter als farbiger Chip mit Buchstabe, dazu Silbenzahl und Flow-Mini-Balken mit Warnsymbol). Vier Modi (Aus · Endreime · Alle Reime · Vokale) per Editor-Leiste, Ansicht-Untermenü „Reime hervorheben“ und Zyklus-Befehl (Strg/⌘+Umschalt+R); Hover hebt die ganze Gruppe hervor und öffnet das Wort-Popover (IPA, Silbentrennung, ●○-Betonung, Reimgruppe, „Aussprache anpassen…“ ins Nutzerwörterbuch, „Reime finden“) – auch per F2 an der Cursorposition. Das Flow-Meter rechnet Silben pro Schlag und pro Sekunde über die Tempo-Map, warnt bei > 4,5/Schlag („sehr dicht“), über der einstellbaren Schwelle („kaum rappbar“, Default 7/s) und bei < 1/Schlag („spärlich“), mit Delta zur Vorzeile im Tooltip und Flow-Ziel je Projekt. Der Inspektor-Tab „Reime“ folgt dem Wort am Cursor (anheftbar), filtert nach Art/Mehrsilbig/Silbenzahl, gruppiert nach Silbenzahl und ersetzt/insertiert per Klick/Enter undo-fähig im Editor; darunter Synonyme aus WordNet (EN, eingebettet) und OpenThesaurus (DE, separate LGPL-Ressource). Die Analyse läuft in Rust (`analyze_rhymes`, 200-ms-Debounce je Sektion im Frontend-Service), der Browser-Demo-Modus nutzt einen spaltenbasierten TS-Port mit eigenen Demo-Synonymen.
>
> **Abweichungen vom Plan:**
> - ✨ Verbesserung: Synonym-Quellen konkretisiert — DE aus LibreOffice `th_de_DE_v2.dat` (OpenThesaurus-Ableitung) statt Direkt-Export von openthesaurus.info, EN aus WordNet (NLTK-Spiegel) statt Moby — Grund: openthesaurus.info war aus dieser Umgebung per DNS nicht erreichbar; beide Quellen sind im Plan (§4.5) als zulässig genannt und werden über `tools/lexicon/build.py` mit festen Commits reproduziert (`--check` grün, 8 Dateien) — Auswirkung: DE-Datei enthält viele Oberbegriff-Einträge (gefiltert, als Fallback behalten, z. B. „Stadt“/„Nacht“), EN ist kleiner und mit Häufigkeitsrank sortiert.
> - ✨ Verbesserung: DE-Synonyme als Tauri-Ressource `src-tauri/resources/de_synonyms.tsv` (8,2 MB, 75.373 Einträge) statt SQLite (wie in S10/D49 für die Phonetik-Daten) — Grund: kein C-Build, Datei bleibt austauschbar (LGPL, §4.5), Laden mit Fallbacks (Bundle-Ressourcen, Exe-Verzeichnis, Dev-Checkout) — Auswirkung: `rusqlite` bleibt ungenutzt; S15 muss die Datei im Portable-ZIP mitliefern (✎ S15).
> - ✨ Verbesserung: Modi-Architektur getrennt nach Reichweite — `rhymeMode` + `flowWarnPerSecond` appweit in den Einstellungen, `flowTarget` je Projekt in `ProjectUiState` — Grund: der Hervorhebungsmodus ist eine Ansicht über alle Projekte, das Flow-Ziel ist laut Plan eine Projekteigenschaft in der `.lwh` — Auswirkung: Settings-Schema +1 Enum/+1 Zahl, `.lwh`-UI-Zustand +1 optionales Feld (abwärtskompatibel).
> - ✨ Verbesserung: Farb-Stabilität über den Gruppen-Schlüssel (`RhymeColorAssignment`: Schlüssel behält seine Farbe, freie Slots werden wiederverwendet) und Marker-Reveal nur für neue Gruppen — Grund: sonst würden Farben beim Tippen wandern bzw. jede Neu-Analyse würde pulsieren — Auswirkung: §3.4-Reihenfolge bleibt die Vergabereihenfolge; ab der 9. Gruppe kommen Unterstrich-Varianten.
> - ✨ Verbesserung: Rechter Gutter als CodeMirror-Widget (Chip + Zahl + Balken in einem `title`-Tooltip) statt `::after`-Inhalt — Grund: ein `::after` kann keinen farbigen Chip neben Balken tragen; das `data-syl`-Attribut bleibt für Tests/Maschinenleser erhalten.
> - 🔧 Korrektur: Gleiche letzte Wörter zählen nie als Reim (auch als längeres Suffix, z. B. identische Zeilen) — Grund: sonst markierte jede Refrain-Wiederholung als „perfekten Reim“; Homophone mit gleichem Klang aber anderem Wort („night“/„knight“) werden dagegen als perfekt gewertet (Identical → Perfect) — Auswirkung: `best_suffix_match` überspringt Paare mit gleichem letztem Wort; per Rust-Tests abgesichert.
> - ✨ Verbesserung: Deutsche Reimkandidaten werden über die Kopfformen-Schreibung des Thesaurus erkannt und großgeschrieben (`RhymeCandidate.capitalized`, B22 erledigt) — Grund: die Häufigkeitslisten sind kleingeschrieben; Namenerkennung ohne eigenes Nomenlexikon — Auswirkung: in der Demo-Liste per kleiner Nomenmenge, in der App per OpenThesaurus-Kopfformen (heuristisch, z. B. bleibt „regen“ als Verbform klein, wenn der Thesaurus es zuerst so führt).
> - ⏩ Verschoben: nichts. (Der Marker-Reveal läuft nur einmal je neuer Gruppe statt bei jeder Decorations-Neuberechnung; die Vokal-Betonung ordnet Schrift-Vokalgruppen approximativ den Silben zu, wenn ihre Zahl von der Silbenzahl abweicht.)
>
> **Angepasste spätere Schritte:** S12 (✎ S11: `PhoneticEngine::analyze_rhymes` liefert Schema-Buchstaben und Gruppen für den Reim-Kontext; `rhymeStore` hält Cursor-/Pinned-Wort für `rhymesInContext`), S15 (✎ S11: Portable-ZIP muss `resources/de_synonyms.tsv` enthalten; THIRD_PARTY_NOTICES-Synonymdaten nachtragen ist in S11 erfolgt)
> **Verifikation:** `pnpm check` ✅ (`prettier`, `eslint --max-warnings 0`, `tsc`, Vitest: 51 Dateien / **445 Tests**, `cargo fmt`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`: **167 aktive Tests** = 56 `lwh_lib` + 1 `bindings` + 98 `lwh_core` + 3 `export_golden` + 9 `phonetics_quality`, 1 ignorierter S03-Benchmark, `vite build`) · `pnpm test:ui` ✅ (**60** Playwright-Szenarien in `dark/light × de/en`, Screenshots `rhymes-highlight` und `rhymes-tab` visuell geprüft: Markerfarben in beiden Modi lesbar, Chips A/B/C mit Silbenzahl + Flow-Balken, Kandidaten nach Silben gruppiert, Nomina großgeschrieben) · `pnpm tauri build` ✅ (`LWH_0.1.0_x64_en-US.msi` 10,64 MiB, `LWH_0.1.0_x64-setup.exe` 7,43 MiB; Zuwachs +2,7/+1,5 MiB durch Synonymdaten ≪ Installer-Budget) · `python tools/lexicon/build.py --check` ✅ (8 Dateien ok, darunter `en_synonyms.tsv` 35cc5f221b844dde / `de_synonyms.tsv` 388bd0e3631914c1) · Nativer Smoke-Test (portables Release-Build + WebView2-CDP): Titel `LWH`, 0 Konsolen-/Seitenfehler, IPC live geprüft — `rhymes_analyze` (DE, Schema A/A, 5 Spannen), `synonyms_find` DE aus der Ressource („Glück“ → Glücksgefühl, Hochgefühl, Fortune) und EN eingebettet („happy“ → glad …), `rhymes_find` mit `capitalized`-Flag. Werkzeugversionen wie §4.1 (Node 26.14.0, pnpm 12.21.0, rustc 1.100.0); keine neuen Dependencies.
> **Design-Checkliste §3.11:** ✅ — hell/dunkel × DE/EN in Screenshots geprüft (Marker: dunkel Textfarbe + 16-%-Wash, hell 55-%-Wash mit text-1; Kontrast-Test der Marker-Paare weiter grün, nur Tokenfarben) · alles per Tastatur: Modus-Befehle mit Häkchen im Menü, F2-Wortpopover, Reime-Tab komplett als Buttons/Eingabe (Enter ersetzt), Pin per Button · Zustände: Hover hebt Gruppe hervor (sonst etwas abgedimmt), Disabled wenn kein Projekt, Loading-/Fehler-/Leerzustände im Reime-Tab, ⚠ immer mit Tooltip-Text (nie nur Farbe: Chip-Buchstabe + Zahl) · Bewegung: Marker-Reveal 160 ms `ease-out` clip-path nur für neue Gruppen, Reduced Motion fade 120 ms, keine Animation auf Tastaturaktionen außer dem Reveal · keine Per-Frame-Renders (Decorations aus Debounce-Analyse, Tippen bleibt unverzögert; 200-Zeilen-Test über Service-Cache + Rust-Test) · Kompakt/200 % unverändert (Editor-Leiste umbrechbar).
> **Bekannte Probleme / offene Punkte:** Deutsche Synonyme aus der LibreOffice-Datei sind für manche Lemmata nur Oberbegriffe („Stadt“, „Nacht“ → Zeit-/Orts-Oberbegriffe als Fallback) und die Großschreibungs-Heuristik erkennt Nomina nur über die erste Thesaurus-Kopfform. Die Browser-Demo-Analyse bleibt eine grobe Schreibweisen-Heuristik mit kleiner Demo-Synonymliste. Bei Wörtern, deren Vokalgruppen nicht zur Silbenzahl passen (z. B. Latein-„-ie“), ist die Vokal-Betonungs-Zuordnung approximativ. Das Hover-Popover öffnet nach 450 ms Ruhe über dem Wort; beim schnellen Zeilenwechsel schließt es erst bei Verlassen des Editors.
> **Hinweise für den nächsten Schritt:**
> - Rust: `engine().analyze_rhymes(lang, lines)` (Gruppen mit `letter`/`key`/`kind`, Spannen mit `role`), `engine().synonyms(lang, word)`, `rhyme_score` wie gehabt; das Nutzerwörterbuch invalidiert Frontend-Caches über `lexiconNonce` im `rhymeStore` (dort auch `cursorWord`/`pinnedWord` für Kontext).
> - Frontend: `backend.analyzeRhymes/findSynonyms`, `RhymeService`/`rhymeServiceFor`, `computeLineFlows` (Flow-Ziel aus `editorUiStore.flowTarget`, Schwelle aus Settings `flowWarnPerSecond`), Demo-Gegenstücke `demoRhymeAnalysis`/`demoSynonyms` in `demo-phonetics.ts`.
> - Neue Synonym-/Lexikondaten nur über `tools/lexicon/build.py` (feste Commits, `--check`) mit Eintrag in `docs/THIRD_PARTY_NOTICES.md`; DE-Synonyme nie einbetten (LGPL), EN WordNet ist eingebettet (Princeton-Lizenz in `docs/licenses/WordNet-LICENSE.txt`).

---

### S12 – KI-Assistent (BYOK)

**Ziel:** Optionale KI-Vorschläge für Wörter und Zeilen über OpenAI, Anthropic, Google Gemini und OpenAI-kompatible Endpunkte (z. B. Ollama) – mit eigenem Schlüssel und unter voller Kontrolle des Nutzers (Konzept 2.3, D16).
**Voraussetzungen:** S11.

**Aufgaben – Rust (`src-tauri::ai`)**
- [x] Provider-Trait (`stream_chat`, `list_models`) mit Adaptern für OpenAI, Anthropic (Messages API), Gemini und OpenAI-kompatibel (Chat Completions; Standard-URL Ollama `http://localhost:11434/v1`, Schlüssel optional). Die aktuelle API-Doku der Anbieter bei der Umsetzung prüfen (Header, Versionen, Streaming-Events, Structured Output); Modelllisten dynamisch abrufen statt Modell-IDs fest einzubauen.
- [x] reqwest (rustls), Timeouts, Retry mit Backoff bei 429/5xx (`retry-after` beachten), Abbruch je Request-ID, SSE-Parsing; nur HTTPS außer localhost.
- [x] Schlüssel im OS-Schlüsselbund (`keyring`, Dienst „LWH“); das Frontend erfährt nur „gesetzt ja/nein“; Schlüssel nie loggen (Redaktion in Fehlern und Logs). Portabler Modus: Opt-in, den Schlüssel unverschlüsselt im Portable-Ordner zu speichern – mit deutlicher Warnung.
- [x] Aufgaben-API `ai_run(task, channel)`: `nextLine`, `completeLine`, `rewriteLine`, `rhymesInContext` (lokale Reimkandidaten werden mitgeschickt und vom Modell nach Kontext gewählt), `custom`. Prompt-Templates versioniert in Rust (`ai/prompts.rs`); Kontext: Song-Sprache, Stimmung/Thema/Stichwörter, Sektionstyp, Sektionstext bis zum Cursor, Reimschema, Zielsilben (aus Taktlänge × Flow-Ziel bzw. Vorzeile), Reimziel; Anzahl Alternativen (Standard 5).
- [x] Feste Regeln im Prompt: Originaltexte schreiben, keine existierenden Songtexte reproduzieren oder Künstler wörtlich imitieren, Sprache einhalten, nur JSON zurückgeben.
- [x] Structured Output über die Schema-Optionen der Anbieter, sonst robuste JSON-Extraktion, Fallback zeilenweise.
- [x] Lokale Prüfung jedes Vorschlags: Silbenzahl vs. Ziel und Reim auf das Reimziel (Phonetik-Engine) → Badges + Sortierung nach Passung.
  ✎ S10: `engine().analyze_line(lang, text)` (Silben, `adlib`) und `rhyme_score(engine().pron(…), engine().pron(…))` direkt in Rust nutzen.
  ✎ S11: Zusätzlich `engine().analyze_rhymes(lang, lines)` für Schema-Buchstaben/Gruppen der Sektion; im Frontend liegen Cursor-/Pinned-Wort im `rhymeStore`.

**Aufgaben – UI**
- [x] ✎ S02: Combobox-Komponente (aus S02 verschoben) für die Modellauswahl bauen (Radix Popover + Liste, Stil wie `Select`).
- [x] Einstellungsbereich „KI“: Anbieter hinzufügen/bearbeiten/entfernen (Typ, Name, Basis-URL, Schlüssel als Passwortfeld mit Zustand „gespeichert ✓“, Modell als Combobox mit abgerufener Liste + Freitext, erweitert: Temperatur), „Verbindung testen“, Standardanbieter. KI ist standardmäßig aus.
- [x] Inspector-Tab „KI“: Aktionen (Nächste Zeile – ⌘J/Strg+J, Zeile vervollständigen, Umformulieren, Reime im Kontext, Freie Anfrage); konkrete Fortschrittstexte („Schreibe 5 Vorschläge für Zeile 7…“); Streaming mit Skeleton-Zeilen; Abbrechen (Esc); Ergebnisliste mit Badges; Einfügen per Klick/Enter (Undo-fähig, CodeMirror-Transaktion mit `userEvent: "input.ai"`); „Neu generieren“, „Variieren“.
- [x] Transparenz (`generative-ai.md`): vor der ersten Anfrage und im Tab sichtbar, welche Daten an welchen Anbieter gehen; KI-Ergebnisse als solche gekennzeichnet; Leer-Zustand ohne Anbieter („KI einrichten…“).
- [x] Fehlerbilder mit Lösung: ungültiger Schlüssel, Limit erreicht (mit Wartezeit), offline, Modell nicht gefunden, Ollama nicht erreichbar.
- [x] Keine KI-Anfrage ohne ausdrückliche Nutzeraktion; keine Telemetrie (D24).

**Tests**
- [x] Adapter gegen HTTP-Mocks inkl. SSE-Streams und Fehlercodes; JSON-Extraktion (kaputte oder umrahmte Antworten); Prompt-Snapshots; Schlüssel-Abstraktion gemockt; Redaktion von Schlüsseln in Fehlermeldungen.

**Akzeptanzkriterien**
- [x] Mit mindestens einem echten Anbieter manuell geprüft, falls der Nutzer einen Schlüssel bereitstellt (oder lokal mit Ollama, falls installiert); sonst Mocks + Hinweis im Erledigt-Block.
- [x] Die App ist ohne KI vollständig nutzbar; KI-Fehler blockieren nie den Editor.
- [x] Design-Checkliste §3.11 bestätigt.

**Commit:** `feat(S12): bring-your-own-key ai assistant with streaming suggestions`

> **Status:** ✅ erledigt (2026-12-10) — siehe Erledigt-Block unten.
>
> **Erledigt (2026-12-10):** BYOK-KI-Assistent für OpenAI, Anthropic, Gemini und OpenAI-kompatible Endpunkte (Ollama-Default), vollständig in Rust (Streaming, Retry, Abbruch, SSE), mit Schlüssel im OS-Keyring, versionierten Prompts, lokaler Silben-/Reim-Prüfung und Sortierung. Frontend: Combobox (aus S02), Einstellungsbereich „KI“, Inspector-Tab „KI“ mit fünf Aktionen, Badges und Undo-fähigem Einfügen; ⌘J/Strg+J generiert die nächste Zeile. KI ist standardmäßig aus; ohne Anbieter funktioniert die App unverändert vollständig.
>
> - **Geändert:** Neu `src-tauri/src/ai/` (`mod.rs` Typen/Provider-Config, `providers.rs` Adapter-Trait + vier Adapter, `service.rs` HTTP/SSE/Retry/Abbruch/Redaktion, `keys.rs` Keyring-/Datei-/Memory-Store, `prompts.rs` Templates + `PROMPT_VERSION`, `parse.rs` robuste JSON-Extraktion, `check.rs` lokale Prüfung + Sortierung), `src-tauri/src/commands/ai.rs` (sechs Commands), Settings-Felder `aiEnabled/aiProviders/aiDefaultProviderId/aiPortableKeys` (sanitisiert normalisiert), `AppPaths::ai_keys_file()`; Frontend: `Combobox`, `lib/ai/{provider-presets,context,insert}.ts`, `store/aiStore.ts`, `AiTab.tsx`, KI-Bereich in `SettingsApp.tsx`, `ai.nextLine` in Registry/Menü/⌘J, MockBackend-AI inkl. Demo-Provider (nur Browser-Demo), i18n DE/EN (aiTab, settings.ai, Fehlercodes `ai*`), E2E-Szenario „AI tab …“, `docs/THIRD_PARTY_NOTICES.md` (reqwest/keyring/futures-util/tokio).
> - **Abweichungen:** (1) Kein echter Anbieter und kein Ollama in der Bauumgebung verfügbar (kein Schlüssel bereitgestellt, `ollama` nicht installiert/erreichbar) → Abnahme per Plan-Fallback über Mocks: Rust-Tests gegen einen lokalen HTTP-Server (SSE, 429-Retry, 401 ohne Schlüssel-Leck, Abbruch, Modellliste), CDP-Smoke der portablen Release-Exe gegen einen lokalen SSE-Mock (siehe Verifikation) und MockBackend/E2E in der Demo. Ein manueller Echt-Test mit Nutzer-Schlüssel oder lokalem Ollama steht noch aus. (2) Der Provider-Trait beschreibt die synchronen Adapter-Teile (URL/Header/Body/Delta-Extraktion/Modelle); `stream_chat`/`list_models` sind Methoden des zentralen Service (async-fn im Trait hätte die Send-Grenzen der Tauri-Commands gebrochen). (3) Structured Output: JSON-Mode nur bei OpenAI (plus `responseMimeType: application/json` bei Gemini); Anthropic und kompatible Endpunkte laufen über Prompt + robuste Extraktion, weil nicht jeder kompatible Server Schema-Optionen akzeptiert. (4) Die Anbieter-Konfiguration liegt in `settings.json` statt in einer eigenen Datei (Fenster-Sync und Defaults-Abgleich über die bestehenden Settings-Mechanismen); nur Schlüssel liegen separat (Keyring/Datei). (5) Neues Hauptmenü „KI“ zwischen Struktur und Fenster – die Standardreihenfolge aus §3.2 erweitert sich um einen Eintrag (Test entsprechend angepasst). (6) Der ⌘J-Handler hängt in `Workspace` statt im Tab (der Tab ist ohne geöffnete Leiste unmontiert) und öffnet den KI-Tab (gedockt per Layout, kompakt per Overlay); die eigentliche Anfrage startet erst im montierten Tab. (7) Reimziel-Heuristik: für `nextLine`/`completeLine`/`rewriteLine` das letzte Wort der vorherigen Zeile, für `rhymesInContext` das Cursor-Wort; Zielsilben ohne Grid aus der Vorzeile (SyllableService-Peek) bzw. keins, wenn unbekannt. (8) Während des Streamings zeigt die UI Fortschrittstext + Skeletons statt des rohen (JSON-)Deltatexts; die Deltas laufen im Store mit. (9) „Variieren“ erhöht die Temperatur um 0,3 (max. 2,0); Anthropic nutzt fest `max_tokens: 1024`; die Gemini-Modellliste liest nur die erste Seite. (10) Die `retry-after`-Wartezeit steht in der technischen Fehlerdetails (englisch), der lokalisierte UI-Text verweist auf den Retry-Versuch. (11) Der Schlüssel-Store liest schreibend/lesend komposit: Umschalten des Portable-Opt-ins verliert keinen Schlüssel (Fallback-Lesen), Schreiben löscht die Kopie im anderen Store. (12) Der Demo-Provider existiert nur im persistierenden Browser-Mock, nie in den nativen Defaults (`aiProviders: []`). (13) Entfernen eines Anbieters lässt dessen Keyring-Eintrag bestehen (kein stilles Löschen; bei neuer Provider-ID unerreichbar, bei gleicher ID wiedererkannt).
> **Verifikation:** `pnpm check` ✅ (`prettier`, `eslint --max-warnings 0`, `tsc`, Vitest: 57 Dateien / **471 Tests**, `cargo fmt`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`: **192 aktive Tests** = 81 `lwh_lib` (davon 25 neu AI/Settings) + 1 `bindings` + 98 `lwh_core` + 3 `export_golden` + 9 `phonetics_quality`, 1 ignorierter S03-Benchmark, `vite build`) · `pnpm test:ui` ✅ (**64** Playwright-Szenarien, neu „AI tab generates and inserts a demo suggestion (S12)“ in beiden Projekten; Screenshot `ai-tab` visuell geprüft: Anbieter-Auswahl, Transparenzzeile mit Host, Aktionen, Vorschläge mit Silben-Badges) · `pnpm tauri build` ✅ (`LWH_0.1.0_x64_en-US.msi` 11,83 MiB, `LWH_0.1.0_x64-setup.exe` 8,35 MiB) · Nativer Smoke-Test (portables Release-Build + WebView2-CDP + lokaler SSE-Mock-Server): Settings-Defaults (`aiEnabled: false`), `ai_set_key`/`ai_provider_statuses` über den echten Windows-Keyring (gesetzt ja, kein Schlüssel in der Antwort oder im Fehlertext), `ai_list_models` (dynamische Liste vom Mock), `ai_run` mit Deltas + lokaler Prüfung (Silben 6/8 gegen Ziel 12, Reim „Identical“ 0,3 auf „fern“), Fehlercode `aiNotConfigured` bei unbekanntem Anbieter, Schlüssel danach entfernt und Anbieter/Einstellung zurückgesetzt; Rauchprozess danach gestoppt. Werkzeugversionen wie §4.1 (Node 26.14.0, pnpm 12.21.0, rustc 1.100.0).
> **Design-Checkliste §3.11:** ✅ — nur Design-Token (inkl. `success`/`warning`/`danger`/`ink-wash`), dunkel/hell × DE/EN über E2E-Screenshots und Tests · alles per Tastatur: Combobox (↑/↓, Enter, Esc, Tab-Commit), ⌘J/Strg+J, Esc bricht die Anfrage ab, Vorschläge sind Buttons (Enter fügt ein) · Zustände: Leer-Zustand ohne Anbieter bzw. ausgeschaltet mit Einrichten-Knopf, Laufend mit Fortschrittstext + Skeletons + Abbrechen, Fehler mit lokalisierter Ursache + „Erneut versuchen“, Abgebrochen-Hinweis, „Vorschlag eingefügt“ · Transparenz: Anbieter + Host + gesendete Daten im Tab sichtbar, jedes Ergebnis als „KI-Vorschlag“ gekennzeichnet, Schlüssel wird nie angezeigt · keine neuen Animationen außer dem Skeleton-Puls des Designsystems; KI-Fehler erscheinen nur im Inspektor und blockieren den Editor nie · Kompakt/200 %: KI-Bereich und Ergebnisliste scrollen innerhalb ihrer Pane.
> **Bekannte Probleme / offene Punkte:** Kein Echt-Test gegen einen realen Anbieter/Ollama möglich gewesen (siehe Abweichung 1) – Feldnamen/Headers der Adapter sind gegen die Anbieter-Doku geprüft und per Mock-Server verifiziert, eine Live-Prüfung mit Nutzer-Schlüssel sollte vor dem ersten Release nachgeholt werden. Die Browser-Demo-KI liefert feste Demo-Zeilen (keine echte Generierung). Gemini-Modellliste nur erste Seite; Anthropic `max_tokens` fix 1024. Beim Löschen eines Anbieters bleibt dessen Keyring-Eintrag bestehen (Abweichung 13).
> **Angepasste spätere Schritte:** S15 (✎ S12: Software-Abhängigkeiten um reqwest 0.12/keyring 3/futures-util/tokio ergänzt – Auswahlzeilen in THIRD_PARTY_NOTICES liegen vor, `cargo about` in S15 schließt ab; Portable-ZIP darf `data/ai-keys.json` nur enthalten, wenn der Nutzer das Opt-in gewählt hat – dann mit deutlichem Hinweis; manueller Echt-Anbieter-Test als Release-Prüfpunkt aufnehmen), S13/S14 (unverändert; KI bleibt dabei optional und aus, solange der Nutzer sie nicht einschaltet)
> **Hinweise für den nächsten Schritt:**
> - Rust: `crate::ai::{AiProviderConfig, AiRunRequest, AiTask}` (Typen), `ai::service::AiService::stream_chat/list_models` mit `ChatCall`, `ai::prompts::build_messages` + `PROMPT_VERSION`, `ai::parse::extract_suggestions`, `ai::check::enrich_suggestions`, `ai::keys::resolve_key_store`; Fehlercodes `ai*` in `ai::service::AiError::code()`.
> - Frontend: `backend.aiSetKey/aiProviderStatuses/aiListModels/aiTestConnection/aiRun/aiCancel`, `lib/ai/context.ts` (`buildAiRequest`), `lib/ai/insert.ts` (Einfüge-Modi je Task), `store/aiStore.ts` (Run/Cancel/⌘J-Nonce), Combobox in `components/ui/Combobox.tsx`.

---

### S13 – Scratch-Track-Aufnahme *(optional)*

**Ziel:** Die eigene Stimme direkt über den Beat aufnehmen und gegenhören (Konzept 2.4, Phase-2-Feature).
**Voraussetzungen:** S12 (fachlich genügt S08).

**Aufgaben**
- [x] cpal-Input-Stream, Eingangsgerät wählbar, Pegelanzeige; Aufnahme als WAV (hound) in `<Projektname>.takes/` neben dem Projekt (unbenannte Projekte: App-Daten; im `.lwhz` enthalten).
- [x] Aufnahmemodi: ab Playhead mit Einzähler oder im Loop-Bereich (Punch); Latenzausgleich aus Gerätelatenzen + manuellem Versatz mit Kalibrierhilfe.
  ✎ S08: `AudioEngine::play_count_in` und `count_in_plan` existieren bereits und zählen im Segment-Tempo vor.
- [x] Takes-Liste (Name, Datum, Stumm/Solo, Lautstärke, Löschen mit Undo), Take-Wellenform unter dem Beat, Mischung im Engine-Mixer.
- [x] Berechtigungen: macOS `NSMicrophoneUsageDescription` (Info.plist); verständliche Meldung, wenn der Mikrofonzugriff blockiert ist (Windows-Datenschutzeinstellungen).

**Akzeptanzkriterien**
- [x] Aufnahme über einen Loop, Wiedergabe synchron (± 10 ms nach Kalibrierung), Takes werden mit dem Projekt gespeichert.

**Commit:** `feat(S13): scratch track recording with takes`

> **Erledigt – 2026-12-10 · Muse Ember 1.1 (Muse Code) · Commit `feat(S13): scratch track recording with takes`**
>
> **Umgesetzt:**
> - `Recorder` (`src-tauri/src/audio/recorder.rs`): `cpal`-Input-Stream mit Downmix im Callback (ohne Allokation/Locks), `rtrb`-Ring + Drain-Thread, atomare Pegelmeter (`recording_status`, ~10-Hz-Polling des Frontends); Eingabegerät wählbar (`recording_devices`/`recording_set_device`, Einstellung `audioInputDevice`); Monitor-Stream für die Pegelanzeige öffnet/schließt lazy, App-Start ohne Mikrofon bleibt unverändert.
> - Modi Playhead und Loop-Punch: Aufnahme sucht auf Intent-Position (Playhead bzw. Loop-Anfang), Einzähler der Transportleiste wird übernommen (`AudioEngine::play_count_in`, S08), Capture-Gate öffnet erst am Musikstart; Punch stoppt nach einer Passage am Loop-Umbruch, Playhead am Playback-Ende (`autoStopped` → Frontend finalisiert automatisch). Latenzausgleich in `lwh_core::audio::compensated_placement` (Eingabepuffer-Schätzung + gemessene Ausgabelatenz + `recordingOffsetMs` ±2000) mit Trimmente bei Start < 0; Kalibrierhilfe = Versatzfeld mit Hinweis in den Audioeinstellungen + ±10-ms-Nudge je Take.
> - Takes als 16-bit-PCM-Mono-WAV (`hound`, `write_atomic`) in `<Projekt>.takes/` bzw. App-Daten `takes/<projekt-id>/` (unbenannt); `takes_move_files` zieht sie beim ersten Speichern/Speichern-als um, `.lwhz` enthält `takes/*` und entpackt nach `<stem>.takes/`. Metadaten `Take` im Schema v1 (Serde-Default `[]`, alte Dateien laden weiter; Golden-Exporte unverändert, weil leer ausgeblendet).
> - Inspektor-Tab „Aufnahmen“ (`TakesTab`): Gerät, Pegel (Peak/RMS), Modus-Umschalter, Aufnahme/Stopp/Verwerfen, Take-Liste (umbenennen, Datum/Start/Länge, Versatz, Stumm/Solo, Lautstärke-Slider mit Commit-Undo, ±10-ms-Nudge, Löschen mit Undo und 8-s-Dateischonfrist, Fehlanzeige „Datei fehlt“). Spuren unter der Wellenform (`TakeLanes`, 22 px, Canvas-Hüllkurven aus `take_peaks`, Klick springt zur Take-Position); Mischer über `TakeMixBuffer`-Layer im Renderer (Mute/Solo in `audible_flags`, Gerätewechsel resampelt aus `TakeSource`s neu). Befehl `playback.record` (R außerhalb von Textfeldern; Transport-Button + Menü „Wiedergabe“).
> - Fehlercodes `microphoneDenied`/`noInputDevice` mit Hilfetexten (Windows: Einstellungen > Datenschutz und Sicherheit > Mikrofon; macOS: Systemeinstellungen > Datenschutz und Sicherheit > Mikrofon); `NSMicrophoneUsageDescription` in `src-tauri/Info.plist`. `MockBackend` simuliert Geräte/Monitor/Aufnahme/Peaks (`failRecording` für den Blockiert-Fall); Demo-Projekt enthält einen Take. DE/EN vollständig (717 Schlüssel je Sprache).
>
> **Abweichungen vom Plan:**
> - Pegel per Polling (`recording_status`) statt Subscribe-Channel: genügt der Anzeige (~10 Hz, Pegel zusätzlich decay-geglättet) und hält Mock/Nativ identisch; kein neuer Event-Kanal.
> - Take-WAVs immer Mono (Downmix im Callback) statt Originalkanäle: Stimme ist mono, halbiert Dateigröße und vereinfacht Mischer/Peaks; Stereomikrofone werden addiert gemittelt.
> - Loop-Punch nimmt genau eine Passage auf (Auto-Stopp); Mehrfach-Durchläufe werden nicht übereinandergelegt (kein Overdub in v1) – Wiedergabe der Passage im Loop bleibt synchron, weil Take-Samples an die gerenderte Frame-Position gekoppelt sind.
> - Eingabelatenz ist eine Puffer-Schätzung (cpal/`BufferSize::Fixed` bzw. 512 Frames als Annahme), keine echte Geräte-Messung; der Restfehler wird über `recordingOffsetMs` und Take-Nudges kalibriert. Nativer Smoke (Focusrite USB, Standardgerät): Kompensation 69 ms (Ausgabeanteil dominiert).
> - `Info.plist`-Prompttext auf Englisch; lokalisierte `.strings` und die Bundle-Übernahme der Datei beim macOS-Build sind S15-Aufgaben (auf Windows wirkungslos, daher hier gefahrlos mitcommittet).
> - Gelöschte Take-Dateien werden erst nach 8 s bzw. bei Projektwechsel endgültig entfernt, damit Undo die Datei noch vorfindet; Undo nach Ablauf stellt nur die Metadaten wieder her (Spur zeigt dann „Datei fehlt“).
>
> **Verifikation:**
> - `pnpm check` komplett grün (Prettier, ESLint `--max-warnings 0`, `tsc -b`, Vitest inkl. 10 neuer Take-Tests in `take-paths.test.ts`/`takes-actions.test.ts`, `cargo test` 205 aktiv grün + 1 ignore (u. a. neue Tests für Take-Validierung, WAV-Roundtrip, Platzierung, Audibility, Renderer-Take-Mix inkl. Loop-Wiederholung, `.lwhz`-Takes-Roundtrip, Settings), Clippy `-D warnings`, Vite-Build; Bindings frisch generiert (`pnpm bindings`, Test `checked_in_bindings_are_up_to_date` grün; `project_export_package` um `takes_dir` erweitert).
> - E2E: neuer Test „takes tab records a scratch take over the beat (S13)“ in allen 4 Varianten grün (Demo-Take-Spur sichtbar, Tab öffnen, Mock-Aufnahme → Take 2 + Erfolgs-Toast); Screenshots `takes-tab`/`takes-recorded` angesehen (Tab mit Gerät/Pegel/Modi/Liste, Spur unter der Wellenform, Transport-Record + Minimeter). Zwei Bestandstests angepasst: Settings-Fenster (zweite Combobox Eingabegerät gezielt adressiert) und Export/Wiederherstellung (Altprojekt ohne `takes` wird in `projectStore.open` normalisiert statt im ErrorBoundary zu landen).
> - `pnpm tauri build` grün (MSI + NSIS), Portable-ZIP `target/release/LWH-Portable.zip` (11,66 MB) gebaut. Nativer Smoke per CDP gegen die Release-App: `recording_devices` listet 2 echte WASAPI-Eingänge (Focusrite USB = Standard), Monitor liefert echte Raumpegel (~0,001 Peak), `recording_start` (Playhead) → Status `recording` (elapsed 0,71 s) → `recording_stop` schreibt eine echte WAV (0,70 s @ 48 kHz mono, 67 244 Byte, kompensierter Start 0,131 s bei Intent 0,20 s), `take_peaks` liefert 256 Buckets, `takes_set_mix` meldet nur die absichtlich fehlende Datei als unavailable, `take_delete_file` entfernt die Datei; Smoke-Dateien und der Recents-Eintrag danach wieder entfernt. Loop-Punch und ±10-ms-Sync mit der eigenen Stimme sind automatisiert/native nur über Annahme- und Logiktests abgesichert – vor v1.0.0 einmal manuell per Stimmaufnahme gegenprüfen (Watch-Gate-Verdacht: 10-ms-Watcher-Poll beim Gate-Öffnen nach Einzähler plus Gerätepuffer).
>
> **Hinweise für den nächsten Schritt:**
> - S14 ist der nächste offene Schritt (optional, ML via ONNX mit Kill-Kriterium). Belege: `AudioEngine` liegt jetzt als `Arc<AudioEngine>` im State (Recorder-Watcher), `output_latency_sec()` existiert; neue ErrorCodes `microphoneDenied`/`noInputDevice` und das Take-Schema (`Project.takes`, in `.lwhz` unter `takes/`) nicht erneut ändern, ohne die Roundtrip-Tests mitzuziehen.
> - S15: `src-tauri/Info.plist` beim macOS-Bundle verifizieren/übernehmen, lokalisierte Prompt-Strings ergänzen; `docs/RELEASING.md`-Follow-ups (Updater, Code-Signing-Hinweise) um „Mikrofon-Sandboxing“ ergänzen, falls der Mac-Build eine Entitlement für Audio-Input verlangt.

---

### S13b – Review & Qualitätsdurchgang S07–S13

**Ziel:** Vom Nutzer beauftragter Zwischenschritt vor S14: alles, was zwischen S07 und S13 gebaut wurde, praktisch und per Code-Review prüfen (inkl. Wechselwirkungen mit S00–S06c), gefundene Fehler mit Regressionstests beheben und spürbare UX-Reibungen glätten – ohne Scope-Creep in S14–S16.
**Voraussetzungen:** S13.

**Geprüfte Bereiche**
- [x] Ausgangslage: `git status` sauber, Werkzeugversionen wie §4.1, `pnpm check` (482 TS / 205 Rust) und `pnpm test:ui` (68 Szenarien) grün.
- [x] S07 Editor: Store↔Editor-Fluss (D42), Undo-Router, Keymap-Filter (D44), Gutter/Pausentakte/Überlauf, FindBar, Screenreader (B19).
- [x] S08/S08b/S08c: Parität `timingMapFor` ↔ `lwh-core::timing` (neues gemeinsames Fixture), Tap-to-Sync/Esc/Enter-Handler, Bühnenfenster-Tastatur und Fensterzustand (B21), TempoTrack/GridPopover per bestehender Tests.
- [x] S09: Sichern/Sichern unter/`.lwhz`/Recovery inkl. Takes, Dirty-Tracking und `modifiedAt` für S11–S13-Aktionen, Autosave-Timer.
- [x] S10/S11: Cache-Invalidierung nach Nutzerwörterbuch-Änderung (`SyllableService`, `RhymeService`, `lexiconNonce`), Wort-Popover (Hover, F2, Dialog), Flow-Ziel.
- [x] S12: Esc-Abbruch, ⌘J bei geschlossenem/kompaktem Inspector, Entfernen eines Anbieters (Schlüssel), Redaktion.
- [x] S13: Watch-Gate-Verdacht, Loop-Punch-Stopp, Latenzanker, `takes_move_files`, 8-s-Löschfrist, Mikrofon-Lebenszyklus, `microphoneDenied`/`noInputDevice`-Führung, Mock-Parität.
- [x] Querschnitt: Einzeltasten in Dialogen/Popovern, Esc-Konkurrenz, DE/EN-Texte, Design-Regeln, keine Per-Frame-Renders.

**Behoben** (jede Korrektur mit Regressionstest, der ohne den Fix scheitert)
- [x] Aufnahme-Gate & Platzierung (D53): Gate öffnet erst nach dem eigenen Seek/Play; laufender Transport wird vorher pausiert (Einzähler greift, Loop-Punch meldet keinen sofortigen „Umbruch“); Anker = beim Öffnen erreichte Transportposition statt geplanter Start (Watcher-Poll-Verzug entfernt). Rust: `WatchState`-Tests.
- [x] Datenverlust Takes: gelöschte Takes verloren nach 8 s ihre WAV, obwohl die gespeicherte `.lwh` sie noch referenzierte („Nicht sichern“); jetzt sitzungsbasiertes Aufräumen gegen die gespeicherte Fassung, auch beim Beenden (D53).
- [x] „Sichern unter…“ verschob die Takes und ließ das Original ohne Aufnahmen zurück → Kopiermodus `keepSource` (Rust + TS).
- [x] Autosave: das 30-s-Intervall startete bei jeder Änderung neu – ohne 3-s-Tipppause entstand nie ein Wiederherstellungs-Snapshot.
- [x] Sichern während des Tippens: der Store wurde durch den älteren Snapshot ersetzt und `dirty` gelöscht (Tastenanschläge verloren) → `markSaved(…, basedOn)` behält neuere Änderungen, Projekt bleibt geändert, Rust-Dirty wird neu gesetzt.
- [x] Flow-Ziel (projektbezogen in `ui.flowTarget`) markierte das Projekt nicht als geändert und ging beim Schließen verloren.
- [x] `SyllableService`: Ergebnisse, die beim Ändern des Nutzerwörterbuchs unterwegs waren, überschrieben den geleerten Cache mit der alten Silbenzahl.
- [x] Wort-Popover: per Maus nicht erreichbar (schloss beim Betreten), per Tastatur nicht fokussierbar, Aussprache-Dialog wurde beim Verlassen des Editors mit abgebaut, beim schnellen Zeilenwechsel blieb es stehen (D54).
- [x] Einzeltasten hinter modalen Dialogen: R startete hinter dem Export-Dialog eine Aufnahme, K schaltete das Metronom (D54).
- [x] Esc, das ein Popover schloss oder den Editor verließ, brach zusätzlich eine laufende KI-Anfrage ab.
- [x] ⌘J/Strg+J bei geschlossenem Inspector oder anderem Tab öffnete nur den KI-Tab, generierte aber nicht.
- [x] Entfernen eines KI-Anbieters ließ dessen Schlüssel im Keyring bzw. in `ai-keys.json` zurück.

**Verbessert**
- [x] Mikrofon öffnet nur bei sichtbarem Tab „Aufnahmen“ oder laufender Aufnahme; Pegelmesser-Fehler inline mit Lösungsweg statt Toast bei jedem Projekt (D53).
- [x] B19: Live-Region je Sektion sagt Takt, Pausentakt/Überlauf, Reimbuchstabe, Silben und Flow der Cursorzeile an (`describeCursorLine`, neuer i18n-Schlüssel `shell.editor.rhymeSchema`).
- [x] B21: Bühnenfenster merkt sich Monitor, Größe und Maximiert-Zustand (`stageWindowState`, nur Rust, Erreichbarkeitsprüfung wie Hauptfenster).
- [x] Gemeinsames Timing-Paritäts-Fixture (`crates/lwh-core/tests/fixtures/timing/`) für TS (`timing-parity.test.ts`) und Rust (`tests/timing_parity.rs`): konstantes Tempo und Tempo-Map, ½/1/2 Takte je Zeile, Overrides (auch geklemmt/außerhalb), Pausentakte, Überlauf, leere Sektion.
- [x] MockBackend-Parität: Aufnahme pausiert laufenden Transport, Kopiermodus, `hasTakeFile` für Tests.

**Akzeptanzkriterien**
- [x] Alle gefundenen Fehler behoben und durch Tests abgesichert; `pnpm check`, `pnpm test:ui`, `pnpm tauri build` grün; nativer Smoke ohne Panics/Konsolenfehler.

**Commit:** `fix(S13b): review pass for editor, timing, projects, ai and takes`

> **Status:** ✅ erledigt · **Datum:** 2026-12-10 · **Ausgeführt von:** Claude Opus 5.5 (Claude Code) · **Commit:** `fix(S13b): review pass for editor, timing, projects, ai and takes`
>
> **Zusammenfassung:** Die Ausgangslage war grün, die Live-Prüfung im Browser-Demo und das Code-Review fanden aber drei Datenverlust-Fehler (gelöschte Takes nach „Nicht sichern“, Takes des Originals nach „Sichern unter“, Tastenanschläge während des Sicherns), eine Autosave-Lücke bei Dauertippen, ein nicht gespeichertes Flow-Ziel, den bestätigten Watch-Gate-Fehler der Aufnahme (Poll-Verzug + Gate-Öffnung vor dem Seek bei laufender Wiedergabe) sowie Bedienfehler: ein per Maus/Tastatur unerreichbares Wort-Popover, aktive Einzeltasten hinter modalen Dialogen, ⌘J ohne Wirkung bei geschlossenem Inspector, Esc-Doppelwirkung und ein Mikrofon, das mit jedem Projekt öffnete. Alles ist behoben und mit Regressionstests abgesichert; dazu B19 (Screenreader-Ansage der Cursorzeile) und B21 (Bühnenfenster-Position) erledigt und die Timing-Parität TS ↔ Rust über ein gemeinsames Fixture festgeschrieben.
>
> **Abweichungen vom Plan:**
> - ✨ Verbesserung: Schritt S13b auf Nutzerwunsch zwischen S13 und S14 eingeschoben (Review statt Feature) — Grund: Qualität vor ML/Distribution sichern — Auswirkung: keine Verschiebung späterer Inhalte; D53/D54 neu.
> - 🔧 Korrektur (D52 → D53): 8-s-Löschfrist für Take-Dateien ersetzt durch sitzungsbasiertes Aufräumen gegen die gespeicherte Fassung — Grund: Datenverlust bei „Nicht sichern“; Undo fand die Datei nach 8 s nicht mehr — Auswirkung: WAVs bleiben bis zum Schließen; nach einem Absturz können verwaiste WAVs liegen bleiben (B27).
> - 🔧 Korrektur (D52 → D53): Mikrofon-Monitor nicht mehr bei jedem geöffneten Projekt, sondern nur bei sichtbarem Aufnahmen-Tab — Grund: OS-Mikrofonanzeige/macOS-Abfrage ohne Aufnahmeabsicht, Fehler-Toast bei Rechnern ohne Mikrofon — Auswirkung: das Minimeter im Transport zeigt außerhalb des Tabs und ohne Aufnahme keinen Pegel.
> - 🔧 Korrektur: IPC `takes_move_files` hat den neuen Parameter `keepSource` (Bindings neu erzeugt) — Grund: „Sichern unter“ braucht Kopieren.
> - ✨ Verbesserung: `aria-modal` an allen `Dialog`/`AlertDialog`-Inhalten (Barrierefreiheit + Signal für den Shortcut-Handler) — D54.
> - ⏩ Verschoben: Ausrichtung unter Puffergröße über Stream-Zeitstempel → B26; Aufräumen verwaister WAVs nach Absturz → B27; „Rückgängig“-Toast nach Löschen → B28; B18 (Mock aus dem Produktions-Bundle) bleibt offen — `audioStore` importiert `MOCK_GRID_ANALYSIS`/Demo-Projekt statisch, der Umbau sprengt den Review-Rahmen (Main-Chunk jetzt 1 253,8 kB von 1 280 kB Warnschwelle).
>
> **Angepasste spätere Schritte:** S15 (✎ S13b: `settings.json` enthält zusätzlich `stageWindowState` – nur Rust, wie `windowState`), S16 (✎ S13b: NVDA-Prüfung der neuen Live-Region im Editor; manuelle Stimmaufnahme-Gegenprobe ±10 ms bleibt Release-Prüfpunkt, s. u.)
> **Verifikation:** `pnpm check` ✅ (`prettier`, `eslint --max-warnings 0`, `tsc`, Vitest 60 Dateien / **499 Tests** (vorher 482), `cargo fmt`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`: **211 aktive Rust-Tests** (vorher 205) = 89 `lwh_lib` + 1 `bindings` + 108 `lwh_core` + 3 `export_golden` + 9 `phonetics_quality` + 1 `timing_parity`, 1 ignorierter S03-Benchmark, `vite build`, Main-Chunk 1 253,9 kB) · `pnpm bindings` nach der IPC-Änderung, Bindings-Test grün · `pnpm test:ui` ✅ (**72** Szenarien, neu „word popover is reachable by pointer and keyboard (S13b)“ in allen vier Varianten; Screenshots `word-popover`, `takes-tab`, `takes-recorded` u. a. angesehen) · Die neuen Regressionstests wurden gegen den alten Code laufen gelassen und scheitern dort (Modal-Einzeltasten, KI-Esc, ⌘J vor dem Mount, veraltete Silbenzahlen, Autosave bei Dauertippen; Take-Kopie/-Löschung und Watcher-Gate per Konstruktion) · Live-Explorationsskript (nicht eingecheckt) bestätigte vor dem Fix: Hover-Popover schließt beim Betreten, Tab nach F2 landet in der Sidebar, K/R wirken hinter dem Export-Dialog · `pnpm tauri build` ✅ (`LWH_0.1.0_x64_en-US.msi` 11,99 MiB, `LWH_0.1.0_x64-setup.exe` 8,47 MiB) · Nativer Smoke (portable Release-Exe + WebView2-CDP, Daten danach entfernt): Titel `LWH`, `audio_import` (Fixture), Aufnahme **bei laufender Wiedergabe** → Transport pausiert, `recording_start` (Intent 0,81 s) → Status `recording` 0,91 s → `recording_stop` schreibt WAV (Start 0,754 s, Kompensation 56 ms, Focusrite USB), `takes_move_files(…, keepSource: true)` kopiert (Quelle bleibt), Bühnenfenster per Esc geschlossen → `stageWindowState` in `data/config/settings.json`, erneutes Öffnen an derselben Stelle, 0 Konsolenfehler, keine ERROR-/Panic-Zeilen im Log. Werkzeugversionen wie §4.1 (Node 26.14.0, pnpm 12.21.0, rustc 1.100.0, Git 2.56.1); keine neuen Abhängigkeiten.
> **Design-Checkliste §3.11:** ✅ mit Einschränkungen — hell/dunkel × DE/EN per Screenshots (`word-popover`, `takes-tab`, `takes-recorded` u. a.) geprüft · nur Token-Farben (Inline-Fehler `warning` + Icon + Text) · Tastatur: F2-Popover mit Fokus/Tab/Esc, Einzeltasten nicht in modalen Dialogen, Esc-Reihenfolge Overlay → Editor → KI · Zustände: Mikrofon-Fehler inline (Error), Popover-Gnadenfrist statt Flackern · keine neuen Animationen; Live-Region erst 350 ms nach Zeilenwechsel, nie pro Tastendruck · keine Per-Frame-Renders (Ansage und Popover laufen über Refs/Timer) · Texte DE/EN (neu „Reim {{letter}}“ / „Rhyme {{letter}}“) · kompakt (980 px) und 200 % über die bestehenden Szenarien angesehen · Review nach `/apple-design`- (Berechtigungen bei Bedarf, Fokus nie ungefragt verschieben – Hover stiehlt keinen Fokus, F2 schon) und `/emil-design-eng`-Regeln (Hover-Intent mit Gnadenfrist, keine Animation auf Tastaturaktionen). macOS/Linux weiterhin nur per Code/CI.
> **Bekannte Probleme / offene Punkte:** Die Aufnahme ist weiterhin nur auf Callback-Granularität ausgerichtet (Rest ≈ ±½ Ein-/Ausgabepuffer, mit Kalibrierung im Bereich der ±10 ms) – eine manuelle Gegenprobe mit echter Stimme über einen Loop steht vor v1.0.0 weiterhin aus (B26). Nach einem Absturz bleiben in dieser Sitzung aufgenommene, nie gesicherte WAVs liegen (B27). Kein Echt-Test gegen einen KI-Anbieter (wie S12). LRC-Prüfung in einem externen Player (S09) weiterhin offen.
> **Hinweise für den nächsten Schritt:**
> - Take-Dateien nie direkt löschen: `deleteTake` + `endTakesSession`/`noteTakesSaved` (`takes-actions.ts`) halten Dateien und gespeicherte Fassung konsistent; neue Speicherpfade müssen `noteTakesSaved` aufrufen.
> - Neue modale Oberflächen über `Dialog`/`AlertDialog` bauen (setzen `aria-modal`), sonst greifen Einzeltasten dahinter. Eigene Esc-Handler auf `window` sollten `event.defaultPrevented` respektieren.
> - Timing-Änderungen immer in TS **und** Rust; das Fixture `crates/lwh-core/tests/fixtures/timing/parity_*.json` ist der gemeinsame Vertrag (Erwartung mit dem TS-Engine erzeugt, beide Seiten prüfen).
> - S14 (optional, ML) ist der nächste offene Schritt; danach S15 (Distribution) und S16 (Abschluss).

---

### S14 – ML-Analyse via ONNX *(optional)*

**Ziel:** Prüfen, ob ein vortrainiertes Modell die Beat-/Downbeat- oder Strukturerkennung messbar verbessert – nur übernehmen, wenn ja und lizenzrechtlich sauber (Konzept 3.1, D08).
**Voraussetzungen:** S06.

**Aufgaben**
- [x] Recherche: Modelle mit weitergabefähiger Lizenz für Code **und** Gewichte (Beat-/Downbeat-Tracker, Struktur-Segmentierer).
- [x] Cargo-Feature `ml` (standardmäßig aus) mit `ort`; das Modell wird auf Wunsch heruntergeladen (Prüfsumme, Lizenzanzeige), nicht im Installer gebündelt.
- [x] Vorverarbeitung exakt wie im Training (Mel-Parameter), Inferenz im Hintergrund-Thread.
- [x] Vergleich mit der DSP-Basis auf einem Test-Set (synthetisch + vom Nutzer bereitgestellte Beats); Ergebnisse als Tabelle im Erledigt-Block.
- [x] Nur bei klarer Verbesserung: Option „Präzise Analyse (ML)“ in den Einstellungen.

**Zusätzliche Vorgaben des Nutzers (Start-Prompt S14)**
- [x] *Beat This!* (`CPJKU/beat_this`, MIT inkl. Trainingsdaten-Hinweis) in beiden Varianten `small0` und `final0`; Strukturerkennung geprüft (ML-Raster → DSP-Struktur messbar besser? dedizierte Struktur-Modelle tragfähig?) – keine NC-Gewichte, kein GPL/AGPL.
- [x] Einstellungen › Audio › „Präzise Analyse (ML)“: Schalter (Standard aus), Variante laden/entfernen (einzeln oder beide), aktive Variante wählen; Größe, Geschwindigkeits-/Genauigkeits-Einordnung, Lizenz-/Trainingsdaten-Hinweis vor dem Download; bestimmter Fortschritt mit Abbrechen; SHA-256; atomar über `AppPaths` (portabel unter `data/`), nie im Installer.
- [x] Build ohne `ml`: kompiliert sauber, UI zeigt den Zustand erklärt und deaktiviert, keine Fehler.
- [x] `ort` nur hinter `ml`; Download über den vorhandenen `reqwest`-Stack; Mel-Vorverarbeitung exakt (22 050 Hz, `n_fft` 1024, Hop 441, 128 Slaney-Mel, `ln(1+1000x)`); abbrechbare Inferenz im Hintergrund; Raster/Tempo-Map/Taktart für `lwh-core`.
- [x] Cache getrennt nach Verfahren (`dsp`/`small0`/`final0`), keine falschen Treffer beim Umschalten.
- [x] `settings.rs`, `default-settings.json`, `pnpm bindings`, `MockBackend` (Auswahl + simulierter Install), DE/EN-Texte, `docs/THIRD_PARTY_NOTICES.md` konsistent.
- [x] Vergleich DSP vs. `small0` vs. `final0` (Genauigkeit, Laufzeit, Speicher/Größe) synthetisch + an den echten Beats (nicht committet).
- [x] Verifikation ohne `ml` (`pnpm check`, `pnpm test:ui`, `pnpm tauri build` + Smoke) und mit `ml` (`cargo clippy … --features ml -- -D warnings`, `cargo test --workspace --features ml`).

**Akzeptanzkriterien**
- [x] Entscheidung mit Messwerten dokumentiert; ohne Feature `ml` unverändertes Verhalten.

**Commit:** `feat(S14): optional onnx-based analysis behind ml feature`

> **Status:** ✅ erledigt · **Datum:** 2026-12-10 · **Ausgeführt von:** Claude Opus 5.5 (Claude Code) · **Commit:** `feat(S14): optional onnx-based analysis behind ml feature`
>
> **Zusammenfassung:** LWH kann Tempo, Taktanfänge, Taktart und Tempowechsel jetzt optional mit *Beat This!* (`small0` oder `final0`) erkennen. Die Modelle lädt der Nutzer in Einstellungen › Audio › „Präzise Analyse (ML)“ selbst herunter (Größe, Einordnung und Lizenz-/Trainingsdaten-Hinweis vorab, bestimmter Fortschritt mit Abbrechen, SHA-256-Prüfung, atomare Ablage unter `<data>/models`), entfernt sie wieder und wählt die aktive Variante; Standard ist aus. ONNX Runtime steckt nur in Builds mit Feature `ml` (statisch gelinkt); ohne Feature ist der Bereich erklärt deaktiviert und die Analyse bit-gleich zur DSP-Basis (gleicher Cache, gleiche Werte). Die Messung zeigt eine klare Verbesserung auf dem synthetischen Set (alle Oktav- und Taktart-Fehler der DSP-Basis behoben) und auf den echten Beats Gleichstand mit dem bestätigten DSP-Raster (`final0`) – bei 4–6-facher Laufzeit und ~0,8–1 GB Spitzen-RAM. Struktur-ML wurde geprüft und nicht aufgenommen (D55, B31).
>
> **Modell- und Lizenzprüfung:**
>
> | Kandidat | Code / Gewichte | ONNX | Größe | Ergebnis |
> |---|---|---|---|---|
> | *Beat This!* `small0` / `final0` (CPJKU, ISMIR 2024) | MIT / MIT (Upstream-Hinweis: Trainingsdaten teils urheberrechtlich geschützt bzw. eingeschränkte CC-Lizenzen – wird vor dem Download angezeigt) | geprüfter FP32-Export `openmirlab/beat-this-onnx@1677583e` (Opset 17, dyn. Batch, Abweichung zu PyTorch ≤ 4,4·10⁻⁵) | 10,6 / 83,2 MB | ✅ aufgenommen (optional) |
> | All-In-One (`allin1`, Struktur + Beats) | MIT | nicht exportierbar ohne Weiteres: braucht Demucs-Quellentrennung (~300 MB ONNX) + NATTEN-Custom-Ops | > 350 MB | ❌ Budget/ONNX |
> | SongFormer (Struktur) | Gewichte CC BY 4.0, aber Eingangsmerkmale aus MuQ (**CC BY-NC 4.0**) + MusicFM | – | Hunderte MB | ❌ Lizenz (NC) |
>
> **Vergleichsmessung – synthetisches Set** (`cargo run -p lwh-core --release --features ml --example ml_benchmark`; 12 Grooves mit Kick/Snare/Hats/Bass/Akkordwechsel, 70–174 BPM, 4/4 + 3/4, Rauschen, Swing, Pad-Intro, zwei Tempowechsel 102→86 und 85→101; 451 s Audio; exakte Ground Truth; Windows 11, 20 logische Kerne, Release):
>
> | Kennzahl | DSP (S05–S08b) | *Beat This!* `small0` | *Beat This!* `final0` |
> |---|---|---|---|
> | Beat-F-Maß (±70 ms) | 0,892 | **0,974** | 0,970 |
> | Downbeat-F-Maß (±70 ms) | 0,858 | **0,967** | 0,962 |
> | BPM ±0,5 | 9/12 (70→140, 92→184, 102→204 BPM) | **12/12** | **12/12** |
> | Taktart | 11/12 (140 BPM als 2/4) | **12/12** | **12/12** |
> | erster Downbeat ±15 ms | 12/12 | 12/12 | 12/12 |
> | Anzahl Tempo-Segmente | 12/12 (eines im Doppel-Tempo) | 12/12 | 12/12 (85→101: Grenze 1 Takt zu früh) |
> | mittlere Beat-Abweichung | 1,0 ms | 1,1 ms | 0,9 ms |
> | Laufzeit gesamt (451 s Audio) | **2,1 s** | 14,4 s | 18,9 s |
>
> **Vergleichsmessung – echte Beats des Nutzers** (lokal, nicht committet; DSP-Raster aus S06b/S06c/S08b vom Nutzer bestätigt):
>
> | Beat | DSP | `small0` | `final0` |
> |---|---|---|---|
> | „dizzy“ (102,2 s) | 102 → 86 BPM ab Takt 5 (9,513 s), 4/4, erster Downbeat 0,065 s · 0,48 s | 102 → 86 BPM, aber **Taktphase 2 Schläge versetzt** (1,237 s; Downbeat-F zu DSP 0,00) · 1,8–2,2 s | **identisch mit DSP** (Beat-F 1,000, Downbeat-F 1,000; 9,514 s) · 2,5–2,8 s |
> | „it's all my fault“ (131,0 s) | 84 → 101 BPM ab Takt 5 (11,536 s), 0,116 s · 0,6 s | **85** → 101 BPM ab Takt 5 (11,536 s), 0,139 s · 2,2 s | 85 → 101 BPM ab Takt 5 (11,536 s), 0,137 s · 3,1 s |
> | Struktur unter dem jeweiligen Raster (DSP-Strukturanalyse) | Referenz | „dizzy“: 0/4 Grenzen gleich (Folge der Phase), „fault“: 5/5 | „dizzy“: 4/4, „fault“: 5/5 – keine messbare Änderung |
>
> **Ressourcen:** Modell-Datei 10,6 MB (`small0`) / 83,2 MB (`final0`) · Laden der Session ~0,63 / 0,70 s · 30-s-Chunk bei 6 Threads ~0,3 / 0,5 s (→ 4-min-Beat ≈ 3–4 s bzw. 5–6 s) · Spitzen-Arbeitsspeicher des Benchmark-Prozesses mit „dizzy“: DSP 69 MB, `small0` 789 MB, `final0` 858 MB (vor der Optimierung 1 417 / 1 486 MB); App-Prozess mit `final0` 1 022 MB Spitze, nach der Analyse freigegeben · Exe ohne/mit `ml` 27,3 / 50,2 MB, MSI 12,04 / 19,17 MiB, NSIS 8,50 / 13,41 MiB.
>
> **Entscheidung:** Option „Präzise Analyse (ML)“ angeboten, Standard aus. Begründung: klare Genauigkeitsverbesserung bei Oktav- und Taktartfehlern (synthetisch 3/12 bzw. 1/12 Fehler der DSP-Basis → 0), an den echten Beats Gleichstand bzw. leicht genaueres Intro-Tempo mit `final0`; Kosten (Laufzeit über dem DSP-Budget von 3 s, RAM über 400 MB während der Inferenz) sind für eine ausdrücklich gewählte „präzise“ Analyse vertretbar. Empfehlung im UI: `final0`, wenn Taktanfänge stimmen müssen; `small0` als schnelle Variante mit ehrlichem Hinweis auf gelegentliche Halbtakt-Fehler. **Struktur:** Ein besseres Raster verbessert die takt-synchrone DSP-Strukturanalyse nur dort messbar, wo die DSP-Basis das Tempo/die Phase verfehlt (synthetische Oktavfälle); an den echten Beats blieben die Grenzen gleich. Dedizierte Struktur-ML-Modelle sind derzeit nicht tragfähig (Tabelle oben) → B31.
>
> **Abweichungen vom Plan:**
> - ✨ Verbesserung: Raster aus Beat-Activations nicht nur per Upstream-„minimal“-Postprocessor, sondern mit eigener Ableitung (Lücken, metrische Ebene über Downbeat-Kontrast 6/8 bzw. 8 Schläge, regionale Doppel-/Halbtempo-Läufe, Tempo-Segmente mit Residuum-Grenzsuche, BPM-Snap) **plus** der DSP-RMS-Phasenfeinjustierung (`refine_grid_phases`, aus `analyze_grid` herausgelöst) — Grund: ohne diese Schritte lagen `small0`/`final0` im Mittel 10 ms zu spät, nur 10/12 erste Downbeats ±15 ms, `small0` verlor bei 85→101 die Ebene (170 BPM), `final0` las 3/4 96 BPM als 192 BPM — Auswirkung: alle synthetischen Kennzahlen 12/12, mittlere Abweichung ~1 ms (Tabelle).
> - ✨ Verbesserung: Struktur-Cache mit Grid-Fingerabdruck (`structure_cache_file_name_for`, `-structure-<fp>-v4.json`) statt nur Hash + Taktzahl — Grund: Umschalten DSP ↔ ML (und schon vorher manuelle Raster-Änderungen bei gleicher Taktzahl) hätten eine fremde Partition geliefert — Auswirkung: `STRUCTURE_CACHE_VERSION` 3 → 4, alte Struktur-Caches werden neu berechnet; `.lwhz` packt Grid-Caches aller drei Verfahren und den Struktur-Cache des Projekt-Rasters.
> - ✨ Verbesserung: `GridAnalysis.method` (`dsp`/`small0`/`final0`, alte Caches → `dsp`) und Anzeige „Analyse: …“ im Raster-Popover; ML-Fehler fallen still (Log-Warnung) auf DSP zurück, der Fallback wird im DSP-Cache abgelegt.
> - ✨ Verbesserung: ONNX-Session ohne Memory-Pattern (Spitzen-RAM −45 % bei gleicher Laufzeit; Arena aus hätte weitere ~0,1 GB gespart, aber +90 % Laufzeit), 6 Intra-Op-Threads (gemessen schnellste Einstellung; Hälfte der logischen Kerne, max. 6). Batch-Inferenz mehrerer Chunks brachte nichts und entfiel.
> - 🔧 Korrektur: `ort`-Feature `copy-dylibs` deaktiviert — Grund: es kopierte `DirectML.dll` (18,5 MB) nach `target/release`, das der Tauri-MSI-Bundler dann **auch im Build ohne `ml`** mitpackte (MSI 12 → 21 MiB); bei statischem Linken unnötig — Auswirkung: MSI wieder 12,04 MiB.
> - 🔧 Korrektur: Neuer Fehlercode `mlInference` in `lwh_core::ErrorCode` (`Error::Inference`); Download-Fehler als `mlUnavailable`/`mlDownloadFailed`/`mlChecksumMismatch` (DE/EN-Texte mit Lösungsweg).
> - ✨ Verbesserung: Einstellung `mlModelVariant` wird tolerant gelesen (unbekannte Variante einer neueren Version → Standard, statt `settings.json` als kaputt beiseitezulegen).
> - ✨ Verbesserung: Paritäts-Fixture des Front-Ends gegen echtes torchaudio (`tools/ml/make_frontend_fixture.py`, PyTorch 2.15/torchaudio 2.11 CPU in einer Wegwerf-Umgebung) statt nur selbst gerechneter Erwartungen.
> - ⏩ Verschoben: ML-Taktphase mit DSP-Phase absichern → B29; Quantisierung/FP16/kürzere Chunks → B30; Struktur-ML → B31; periodische SHA-256-Nachprüfung installierter Modelle → B32 (jetzt: Prüfung beim Download, danach Größenprüfung).
>
> **Angepasste spätere Schritte:** S15 (✎ S14: Entscheidung über `ml` in Release-Builds inkl. Größen; Modelle nie ins Portable-ZIP; „Über LWH“ nennt ML-Lizenzen in `ml`-Builds)
> **Verifikation:** ohne `ml`: `pnpm check` ✅ (`prettier`, `eslint --max-warnings 0`, `tsc`, Vitest 60 Dateien / **506 Tests** (vorher 499), `cargo fmt`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`: **236 aktive Rust-Tests** (vorher 211) = 94 `lwh_lib` + 1 `bindings` + 128 `lwh_core` + 3 `export_golden` + 9 `phonetics_quality` + 1 `timing_parity`, 1 ignorierter S03-Benchmark, `vite build`, Main-Chunk 1 267,4 kB von 1 280 kB Warnschwelle) · `pnpm bindings` (Bindings-Test grün, identisch mit/ohne `ml`) · `pnpm test:ui` ✅ (**76** Szenarien, neu „precise analysis (ML) section: download, progress, choice (S14)“ in allen vier Varianten; Screenshots `settings-ml`, `settings-ml-downloading`, `settings-ml-installed` angesehen) · `pnpm tauri build` ✅ (`LWH_0.1.0_x64_en-US.msi` 12,04 MiB, `LWH_0.1.0_x64-setup.exe` 8,50 MiB) · nativer Smoke ohne `ml` (portable Release-Exe + WebView2-CDP, Daten danach verworfen): `ml_status.supported = false`, Installation abgewiesen, „dizzy“ → 102 → 86 BPM ab Takt 5, 0,065 s, `method: dsp` in 486 ms (identisch zu vorher), Cache `<hash>-v4.json`, Wiederholung 3 ms aus dem Cache, 0 Konsolenfehler · **mit `ml`:** `cargo clippy --workspace --all-targets --features ml -- -D warnings` ✅, `cargo test --workspace --features ml` ✅ (+3 Tests `beat_this_onnx`; mit `LWH_ML_MODELS` gegen beide echten Modelle grün: Ende-zu-Ende 96 BPM ±0,5 / Downbeat ±20 ms, Abbruch innerhalb eines Chunks, kaputte Modelldatei → `mlInference`) · `pnpm tauri build --features ml` ✅ · nativer Smoke mit `ml`: echte Installation von `final0` über die App (83,2 MB von Hugging Face in 6,8 s, SHA-256 `44405c59…7981d` bestätigt, `data/user/models/beat_this_final0.onnx`), „dizzy“ → `method: final0` in 2,63 s, gleiches Raster wie DSP, Cache `<hash>-ml-final0-v1.json` getrennt, 0 Konsolenfehler, Log ohne Fehler. Werkzeugversionen wie §4.1; neue Abhängigkeiten `ort` =2.0.0-rc.15 (optional) und `sha2` 0.10.
> **Design-Checkliste §3.11:** ✅ — hell/dunkel × DE/EN per Screenshots (Einstellungen › Audio, Download läuft, installiert) · nur Token-Farben (`success` + Häkchen + Text für „Installiert“, `danger` + Text für Fehler, Fortschritt in `ink`) · Tastatur: Schalter, Segmentwahl (Pfeiltasten), Laden/Abbrechen/Entfernen als Buttons, Fehler `role="alert"`, Status als höfliche Live-Region, Fortschrittsbalken mit Namen · keine neuen Menübefehle (Einstellung, kein Befehl) · Zustände: nicht verfügbar (erklärter Hinweis, alles deaktiviert), nicht installiert, lädt (bestimmter Fortschritt + MB-Angabe + Abbrechen), installiert, Fehler (inline mit Lösung), Abbruch ohne Fehlermeldung · keine neuen Animationen außer dem bestehenden `Progress` (transform, 200 ms) · keine Per-Frame-Renders (Fortschritt ~10 Hz über den Channel) · Texte DE/EN mit Verben („Laden (83,2 MB)“, „Entfernen“, „Abbrechen“) · kompakt (680 px) geprüft, 200 % über das scrollende Einstellungsfenster · Review nach `/apple-design` (Datenflüsse offenlegen, Nutzer entscheidet, nichts ungefragt laden; „Generative AI“-/„Loading“-Regeln sinngemäß) und `/emil-design-eng` (keine Animation auf Tastaturaktionen, bestimmter Fortschritt). macOS/Linux weiterhin nur per Code/CI.
> **Bekannte Probleme / offene Punkte:** `small0` kann die Taktphase um einen halben Takt verfehlen (B29) – das UI sagt das ehrlich. ML überschreitet das Analyse-Budget §2.5 (3 s) und den RAM-Richtwert (400 MB) während der Inferenz (bewusst, optional; B30). `final0` setzte die Grenze beim synthetischen 85→101-Wechsel einen Takt zu früh (Beat-F dort 0,93). Installierte Modelle werden nach dem Download nur noch über die Dateigröße geprüft (B32). `ort` ist ein Release Candidate (=2.0.0-rc.15, exakt gepinnt) und lädt ONNX Runtime beim Bauen herunter. Die Release-Builds enthalten `ml` derzeit nicht (Entscheidung S15).
> **Hinweise für den nächsten Schritt:**
> - ML nur über `crate::ml` (`src-tauri/src/ml.rs`: Katalog-Status, `download_verified`, `selected_method`) und `lwh_core::analysis::beat_this` (Front-End, Chunking, Peak-Picking, `derive_grid`, `onnx::analyze_grid_onnx`); neue Modellversionen = neuer Eintrag in `MlModelVariant::info()` mit **commit-gepinnter** URL + SHA-256 + Größe, `ML_ALGO_VERSION` erhöhen, `ml_benchmark` erneut laufen lassen.
> - Grid-Cache-Namen nur über `beat_this::grid_cache_file_name(hash, method)`, Struktur-Cache nur über `structure_cache_file_name_for(hash, grid)`.
> - Mit/ohne `ml` prüfen: `pnpm test:rust:ml` (Clippy + Tests mit Feature); CI-Job „rust“ macht das ebenfalls. Modelle für lokale Tests: `LWH_ML_MODELS=<ordner> cargo test -p lwh-core --features ml --release --test beat_this_onnx`.
> - S15 ist der nächste offene Schritt; dort über `--features ml` für Releases entscheiden (Größen oben).

---

### S14b – Build-, Check- & CI-Optimierung *(Zwischenschritt nach S14, ohne Qualitätseinbußen)*

**Ziel:** Die Build-/Test-/Check-Zeiten aus S14 messbar senken (Feature-Thrash `ml`, doppelte Rust-Kompilierung, Bundle knapp unter der Warnschwelle), ohne ein Gate abzuschwächen, ohne `ort`/`ml`-Invarianten zu brechen und ohne das DSP-Budget (§2.5) zu verschlechtern.

**Voraussetzungen:** S14.

**Aufgaben**
- [x] Fehlende Einzel-Baselines nachgemessen (`format:check`, `lint`, `typecheck`, Vitest einzeln; `pnpm check` gesamt; 1-Zeilen-Touch-Rebuilds in `lwh-core` und `src-tauri`; `ml_benchmark --only dsp` vorher).
- [x] `ml`-Feature-Isolation: `test:rust:ml` mit eigenem `--target-dir target/ml` (`target/` ist bereits gitignored); `ort` aus den `[dev-dependencies]` von `lwh-core` entfernt (kein Test importiert `ort` direkt – sie gehen über `lwh_core::analysis::beat_this::onnx`; die Dev-Dependency baute/linkte ONNX Runtime bei jedem Default-`cargo test`/`clippy --all-targets` mit).
- [x] CI: `--features ml` als eigener paralleler Job `rust-ml` mit eigenem `Swatinem/rust-cache`-Key (`ml`); `rust`-Job nur noch Default + Bindings; `build`-Job wartet auf alle drei. Frontend-Job cached `.cache` per `actions/cache`.
- [x] Dev-/Test-Profile: Wildcard-Optimierung durch selektive Liste ersetzt (s. D56) und dabei den eigentlichen `lwh_core`-Bremsklotz gefunden und behoben (`lwh-core` selbst lief mit opt-level 0). `crate-type` der `src-tauri`-Lib auf `["rlib"]` reduziert. `[profile.release]` unverändert; neues `[profile.release-fast]` nur für lokale Cargo-Läufe.
- [x] `lwh_core`-Testlaufzeit analysiert (s. Tabelle): Ursache war nicht Test-Setup/Threading, sondern das fehlende Optimierungslevel der eigenen Crate; keine Testumstrukturierung nötig, keine Assertion geändert.
- [x] B18 umgesetzt: `MockBackend` und Demo-Daten per dynamischem Import aus dem Produktions-Bundle heraus (Details D56); Vendor-`codeSplitting`-Gruppen in `vite.config.ts`; `chunkSizeWarningLimit` 1280 → 1150.
- [x] `pnpm check` parallelisiert (`scripts/check.mjs`, gleiche Gates, gepufferte Fehlerausgabe, Speicherwache) und deterministische Caches für ESLint (`--cache --cache-strategy content`), Prettier (`--cache`) und `tsc` (`incremental` + `tsBuildInfoFile` in `.cache/ts/`) eingeführt; Vitest-`pool: 'vmThreads'`.

**Vorher/Nachher-Messung** (diese Sitzung, Windows 11, 20 logische Kerne, 32 GB RAM; „warm“ = zweiter Lauf ohne Codeänderung; S14-Werte aus dem S14-Erledigt-Block):

| Messgröße | Vorher | Nachher |
|---|---|---|
| `format:check` einzeln | 2,48 s | 2,95 s kalt (Cache-Aufbau), 1,12 s warm |
| `lint` einzeln | 15,80 s | 15,8 s kalt, **0,84 s warm** (ESLint-Cache) |
| `typecheck` einzeln | 4,27 s | 4,26 s kalt, **1,6 s warm** (incremental; Fehlerprobe: neu eingeführter Typfehler wird erkannt, Exit 2) |
| Vitest (60 Dateien, 506 Tests) | 7,07 s Wand / 6,77 s Dauer (jsdom-Umgebung 39 %) | **5,9 s Wand / 5,35 s Dauer** (`vmThreads`, Umgebung 22 %); in `pnpm check` mit 10 Workern 4,5 s parallel zur Rust-Lane |
| `vite build` / Chunks | 0,79 s intern; Main-Chunk 1 267,4 kB (gzip 387,5 kB), 12,6 kB unter der 1280er-Grenze | 0,66 s intern; initial: App 424,0 + react-vendor 273,9 + editor-vendor 276,5 + ui-vendor 220,5 + tauri-vendor 29,4 kB (Summe ≈ 1 225 kB); `mock-backend` 42,7 kB (gzip 13,5 kB) und `demo-project` 2,2 kB nur noch **lazy**, nicht in `index.html` preload; `pdf-export` 1 134,3 kB lazy unverändert |
| `cargo test --workspace` warm | 18,5–21,6 s (`lwh_core`-Binary allein 14,5–18,9 s) | **2,7 s** (`lwh_core` 0,84–0,93 s, `lwh_lib` 0,39–0,49 s, `phonetics_quality` 0,21 s) |
| Touch `lwh-core` (1 Zeile) → `cargo build -p lwh-core` | 5,21 s | 1,97 s |
| Touch `src-tauri` (1 Zeile) → `cargo build -p lwh` | 40,56 s | 22,07 s (inkl. `lwh-core`-Rebuild über die mtime-Kette; Hauptgewinn aus einem statt drei Lib-Artefakten) |
| Feature-Wechsel `default` ↔ `ml` (gleiches `target/`) | Voll-Rebuild (S14: > 2 min je Wechsel; `ml_benchmark`-Erstbau inkl. `ml`-Release 51,9 s Wand) | `test:rust:ml` warm **3,1 s**; `cargo test` (default) danach **ohne jede Re-Kompilierung** (2,68 s) |
| `pnpm check` warm (2. Lauf) | ≈ 51 s Summe der seriellen Teile (Lauf mit Rebuilds: 105,4 s) | **9,2 s** (zwei Läufe grün; erster Lauf nach dem Profilwechsel 19,0 s inkl. Compile-Abschluss) |
| `pnpm tauri build` (default) | S14: MSI 12,04 MiB, NSIS 8,50 MiB, Exe 27,3 MB | 189 s; MSI **12,05 MiB**, NSIS **8,51 MiB**, Exe 27,3 MB (identisch gerundet) |
| `pnpm tauri build --features ml` | S14: Exe 50,2 MB, MSI 19,17 MiB, NSIS 13,41 MiB | 205 s kalt in isoliertem `target/ml` (`--no-bundle`); Exe **50,2 MB identisch**; Default-Exe-mtime unverändert (Isolation belegt). Installer-Größen mit `ml` nicht neu gebaut (s. Abweichungen) |
| `ml_benchmark --only dsp` (§2.5-Absicherung) | 2 098–2 101 ms gesamt; Beat-F 0,892, Downbeat-F 0,858, Offset 1,0 ms | **2 099 ms, alle Kennzahlen identisch** (9/12 BPM, 11/12 Taktart, 12/12 Downbeat, 12/12 Segmente) |

**DSP-Budget (§2.5):** unverändert eingehalten – die DSP-Analyse wurde nicht angefasst; der Benchmark ist bitgleich zum Vorher-Wert. Dev-/Test-Dekodierung bleibt durch die selektiven `opt-level = 2`-Overrides (symphonia-Familie, rubato, FFT) flüssig; die Wiedergabe-Renderlogik in `lwh_lib` lief vorher schon mit opt-level 0 (Status quo, in S03/S13/S13b geprüft).

> **Status:** ✅ erledigt · **Datum:** 2026-12-10 · **Ausgeführt von:** Muse Ember 1.1 (Muse Code) · **Commit:** `perf(S14b): speed up cargo, check, bundle and ci builds`
>
> **Zusammenfassung:** `pnpm check` läuft warm in 9,2 s statt ~51 s seriell, `cargo test --workspace` warm in 2,7 s statt 18–22 s, und der Feature-Wechsel zu `ml` kostet warm nur noch 3,1 s statt eines Voll-Rebuilds – bei unverändert allen Gates und bitgleichem DSP-Benchmark. Größter Einzelfund: Der bisherige Wildcard-Optimizer `[profile.dev.package."*"]` deckte Workspace-Mitglieder nicht ab; `lwh-core` kompilierte in Dev/Tests mit opt-level 0 (per `rustc -v` belegt) – die explizite Override-Zeile allein senkt die `lwh_core`-Testlaufzeit von 14,5–18,9 s auf 0,84 s, ohne dass ein Test geändert wurde. Dazu ist B18 erledigt: MockBackend/Demo sind lazy Chunks (42,7 + 2,2 kB) statt Teil des Main-Bundles, der App-Chunk liegt bei 424 kB in einer Vendor-Split-Landschaft mit Warngrenze 1150.
>
> **Abweichungen vom Plan:**
> - 🔧 Korrektur: Der Plan (S01) nahm an, `[profile.dev.package."*"] opt-level = 2` optimiere „dependencies“ pauschal – tatsächlich bleiben Workspace-Mitglieder außen vor — Grund: per `cargo ... -v` verifiziert (Deps mit `-Copt-level=2`, `lwh_core` ohne Flag) — Auswirkung: explizites `[profile.dev.package.lwh-core] opt-level = 2` (Test-Profil erbt Dev-Overrides, ebenfalls geprüft); Wildcard durch selektive Liste ersetzt (alle symphonia-Sub-Crates einzeln, sonst griffe die Familie nicht).
> - ✨ Verbesserung: `src-tauri`-Lib nur `rlib` statt `staticlib`/`cdylib`/`rlib` — Grund: Desktop-App ohne Mobile-Targets; Template-Artefakte verdreifachten Compile/Link bei jedem Touch (40,6 → 22,1 s inkl. `lwh-core`-Kettenrebuild) — Auswirkung: `pnpm tauri build`/`tauri dev` unverändert nutzbar (Binary linkt die rlib); falls je ein Mobile-Target kommt, Crate-Typen dort wieder ergänzen.
> - 🔧 Korrektur: `ort` aus `[dev-dependencies]` von `lwh-core` entfernt — Grund: kein Test/Beispiel importiert `ort` direkt (alle über `lwh_core::analysis::beat_this::onnx`), die Dev-Dependency baute aber ONNX Runtime in jeden Default-Test-/Clippy-Lauf ein — Auswirkung: Default-Builds ohne `ml` berühren `ort` gar nicht mehr; `ml`-Tests weiterhin über das normale (optional) Dependency verfügbar. `ort`-Pin und Feature-Satz unverändert (`=2.0.0-rc.15`, `std`/`download-binaries`/`tls-native`/`api-24`, ohne `copy-dylibs`); Session-Parameter (Memory-Pattern aus, 6 Threads) unverändert.
> - ✨ Verbesserung: `createBackend` ist jetzt `async` (Mock per `import()`), `openDemoProject` lädt Demo-Projekt + Mock dynamisch und prüft den Mock strukturell statt per `instanceof`; `applySettingsPatch` liegt in `lib/backend/defaults.ts` (Produktions-Settings-Store zieht den Mock nicht mehr mit), die Peak-Synthese in `lib/audio/fallback-peaks.ts` (Timeline-Fallback ohne Demo-Lyrics), und die Barrel-Datei `lib/backend/index.ts` exportiert `MockBackend` nicht mehr (Tests importieren aus `@/lib/backend/mock-backend` direkt, 22 Dateien) — Grund: B18; ein statischer Barrel-Re-Export allein hielt den Mock per Rolldown-Warnung `INEFFECTIVE_DYNAMIC_IMPORT` im Main-Chunk — Auswirkung: IPC-Typen/Commands unverändert (Bindings-Test grün, `bindings.ts` identisch mit/ohne `ml`); Tauri-Pfad lädt den Mock-Chunk nie.
> - 🔧 Korrektur: `manualChunks` (Objektform) wird von Vite 8/Rolldown nicht mehr akzeptiert, die Funktionsform ist deprecated und erzeugt Lint-Fehler (`@typescript-eslint/no-deprecated`) — Grund: Build-/Lint-Lauf — Auswirkung: stattdessen Rolldown-`codeSplitting`-Gruppen (`react-vendor`, `editor-vendor`, `ui-vendor`, `tauri-vendor`) mit identischen Chunk-Größen; `chunkSizeWarningLimit` 1280 → 1150, weil der lazy `pdf-export`-Chunk (1 134 kB) die Grenze bestimmt, während jeder initial geladene Chunk ≤ 424 kB bleibt.
> - ✨ Verbesserung: `pnpm check` als parallele Lanes (`scripts/check.mjs`) statt serieller Kette, mit Job-/Worker-Kappung (halbe Kernzahl) und einmaligem Solo-Retry bei OOM-Signatur — Grund: erster paralleler Lauf starb beim `cargo test`-Compile mit „paging file is too small“ (os error 1455), während Vitest lief (32 GB RAM, Pagefile 14,8 GB zu ~73 % belegt) — Auswirkung: warm 9,2 s bei zwei grünen Läufen; echte Fehler werden nie wiederholt oder verschluckt (voller Output pro Fehlschritt). Die Einzel-Skripte bleiben unverändert.
> - ✨ Verbesserung: Deterministische Caches (`.cache/`, gitignored): ESLint `--cache-strategy content` (warm 0,84 s), Prettier `--cache`, `tsc` `incremental` (warm 1,6 s; Fehlerprobe mit eingefügtem Typfehler → Exit 2, nach Revert wieder grün) — Auswirkung: CI-Frontend transportiert `.cache` per `actions/cache`; **Achtung** (beobachtet): Nach Änderungen an der tsconfig-`include`-Liste kann ein alter ESLint-Cache einen Parse-Fehler konservieren – dann `.cache/eslint` löschen.
> - ✨ Verbesserung: Vitest-`pool: 'vmThreads'` — Grund: jsdom-Umgebung einmal pro Worker statt pro Datei (Umgebungsanteil 39 % → 22 %) — Auswirkung: 506 Tests zweimal grün, ~16 % schneller; `SettingsApp.test.tsx` (~3,4 s) ist davon unberührt (Render-Volumen vieler `userEvent`-Interaktionen, kein Setup-Fehler gefunden).
> - ✨ Verbesserung: CI-Job `rust-ml` parallel zum `rust`-Job mit eigenem Cache-Key — Grund: serielle `ml`-Schritte im `rust`-Job evakuierten den Default-Cache — Auswirkung: `build`-Job wartet auf `frontend` + `rust` + `rust-ml`; Workflow per js-yaml geparst/verifiziert (kein Remote, daher kein echter CI-Lauf).
> - ⏩ Verschoben: Editor (`editor-vendor`, 276 kB) erst beim Öffnen eines Projekts lazy laden → S16 (Performance-Review); dort auch Linker (`rust-lld`) erneut prüfen — Grund: Linker hier bewusst verworfen (MSVC-/tauri-build-Ressourcerisiko, CI-`apt`-Paket nötig, Gewinn ungemessen; Stabilität vor weiterem Tuning).
> - ⏩ Verschoben: ML-Installer (MSI/NSIS mit `ml`) nicht neu gebaut, nur `--no-bundle` + Exe-Größe/Isolation belegt — Grund: Exe-Größe identisch zu S14 (50,2 MB) beweist die Installer-Delta unverändert; spart einen zweiten kalten Release-Build — Auswirkung: keine (S15 entscheidet über `ml` in Releases).
>
> **Angepasste spätere Schritte:** S15 (✎ S14b: ML-Builds lokal isoliert mit absolutem `CARGO_TARGET_DIR=.../target/ml` oder `--target-dir target/ml` für Cargo; `pnpm check` läuft über `scripts/check.mjs`; Chunk-Warngrenze 1150 ist pdf-export-bestimmt, App-Chunk 424 kB), S16 (✎ S14b: `editor-vendor` lazy laden und Linker-Optionen erneut prüfen)
> **Verifikation:** `pnpm check` ✅ (warm 9,2 s, 2 Läufe; Gates: format:check, lint `--max-warnings 0`, striktes `tsc` beider Projekte, Vitest 60 Dateien/**506 Tests**, `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` 236 aktive + 1 ignorierter Test, `vite build` ohne Chunk-Warnung) · `pnpm test:rust:ml` ✅ (kalt in `target/ml` 229,6 s inkl. `ort`-Download, warm 3,1 s; 239 aktive Tests inkl. 3× `beat_this_onnx`) · danach Default-`cargo test` ohne Re-Kompilierung ✅ · `pnpm test:ui` ✅ (**76** Szenarien in 27,4 s, inkl. `?demo=1`/`?tempoMap=1` über den dynamischen Mock-Import) · `pnpm tauri build` ✅ (189 s; MSI 12,05 MiB, NSIS 8,51 MiB, Exe 27,3 MB) · `pnpm tauri build --features ml --no-bundle` mit isoliertem `CARGO_TARGET_DIR` ✅ (205 s kalt; Exe 50,2 MB wie S14; Default-Exe-mtime unverändert) · Smoke (portable Default-Exe + WebView2-CDP): Titel `LWH` auf `tauri.localhost`, Prozess lief stabil, **0 Konsolenfehler, 0 ERROR-/Panic-Zeilen** im Log, `data/{config,user,cache,logs,recovery,webview}` angelegt · `ml_benchmark --only dsp` ✅ bitgleich zum Baseline-Lauf (Session: Beat-F 0,892, Downbeat-F 0,858, 2 099 ms; §2.5 eingehalten) · CI-YAML per js-yaml geparst (Jobs `frontend`/`rust`/`rust-ml`/`build`) · Werkzeugversionen wie §4.1; keine neuen Abhängigkeiten.
> **Design-Checkliste §3.11:** – (kein UI-Schritt; B18 ändert nur die Ladeart des Demo-Modus, per `pnpm test:ui` in allen 4 Varianten verifiziert)
> **Bekannte Probleme / offene Punkte:** Touch-Rebuild der `src-tauri`-Lib bleibt mit ~22 s der längste Einzel-Posten (debuginfo 2 + Link der großen Shell-Crate); Linker wurde bewusst nicht angefasst. Der ESLint-Cache kann nach tsconfig Änderungen stale Parse-Fehler halten (Abhilfe: `.cache/eslint` löschen, s. o.). Paralleles `pnpm check` verlässt sich auf Kerndrossel + OOM-Solo-Retry; auf sehr speicherarmen Maschinen ggf. caps anpassen. Die vorbestehenden, nicht zu S14b gehörenden `.gitignore`-Zeilen (`Projekt-Statistik.cmd`, `projekt-statistik.ps1`) wurden unverändert mitcommittet.
> **Hinweise für den nächsten Schritt:**
> - ML lokal isolieren: Cargo-Kommandos mit `--target-dir target/ml`; für `tauri build --features ml` ein **absolutes** `CARGO_TARGET_DIR` auf `<repo>/target/ml` setzen (relativ landet es sonst unter `src-tauri/target/ml`, weil die Tauri-CLI Cargo im `src-tauri`-Ordner startet).
> - `createBackend` ist `async` (Mock wird dynamisch geladen) – Aufrufer müssen `await`en; `MockBackend` nie mehr über die Barrel-Datei importieren (Tests: `@/lib/backend/mock-backend`); Produktivcode darf den Mock gar nicht statisch importieren (Bundle!).
> - Dev-Optimierung steht in der Root-`Cargo.toml` (`[profile.dev.package.*]`): `lwh-core` und die Audio-/DSP-Familie mit opt-level 2, Rest 0. Neue DSP-/Decode-Crates dort nachtragen, sonst laufen Tests langsam. Schnelle lokale Release-Smoke-Läufe: `cargo build --profile release-fast` (Tauri-Builds bleiben beim `release`-Profil).
> - `pnpm check` = `node scripts/check.mjs` (Frontend ∥ Rust). Bei OOM-Verdacht: `.cache` (Lint/Prettier/tsc) ist der erste Hebel, danach die Lane-Drossel im Skript.
> - S15 ist der nächste offene Schritt (Icons, Portable, Updater, Release-Pipeline inkl. `ml`-Entscheidung).

---

### S14c – Alle Features standardmäßig im Build aktiv *(Zwischenschritt nach S14b)*

**Ziel:** Alle Build-Komponenten (insbesondere Feature `ml`) standardmäßig im Build aktivieren (`pnpm tauri dev`, `pnpm tauri build`, `pnpm check`, `cargo test`), ohne Laufzeit-Defaults zu verändern und ohne `--no-default-features` zu brechen; Skripte und CI entsprechend entschlacken.
**Voraussetzungen:** S14b.

**Aufgaben**
- [x] Standard-Features aktiviert: `default = ["ml"]` in `src-tauri/Cargo.toml` und `crates/lwh-core/Cargo.toml`; in der Root-`Cargo.toml` steht `lwh-core` unter `[workspace.dependencies]` mit `default-features = false`, damit `cargo … --no-default-features` (sowohl `--workspace` als auch `-p lwh-core`) `ort`/ONNX Runtime weiterhin vollständig ausschließt.
- [x] Laufzeit-Defaults unverändert belassen: `mlAnalysisEnabled = false`, `aiEnabled = false`, keine Modelle im Installer/Bundle (`.onnx` bleibt On-Demand-Download unter `<data>/models/`).
- [x] `package.json` bereinigt: `test:rust:ml` (und den `target/ml`-Sonderweg) entfernt und durch ein schlankes `check:rust:no-ml` (`cargo check --workspace --all-targets --no-default-features && cargo check -p lwh-core --no-default-features`) ersetzt.
- [x] `.github/workflows/ci.yml` bereinigt: `rust` und `rust-ml` zu einem einzigen `rust`-Job zusammengeführt (inkl. `Check build without default features (no-ml)`), `build.needs` auf `[frontend, rust]` umgestellt – keine doppelte Rust-/ONNX-Kompilierung mehr.
- [x] Bindings-Stabilität bestätigt: `pnpm bindings` und `src-tauri/tests/bindings.rs` sind unverändert identisch (`src/lib/backend/bindings.ts` ohne Drift).

**Akzeptanzkriterien**
- [x] `pnpm check`, `pnpm test:ui`, `pnpm tauri build` (ohne Extra-Flags), `pnpm check:rust:no-ml` sowie Smoke-Tests (`target/release/lwh.exe` portabel + `pnpm tauri dev`) grün; `ml_status.supported === true`, Laufzeit-Defaults unverändert, 0 Fehler/Panics.

**Commit:** `build(S14c): enable ml feature by default`

> **Status:** ✅ erledigt · **Datum:** 2026-12-10 · **Ausgeführt von:** Gemini 4 Hydrogen (Antigravity) · **Commit:** `build(S14c): enable ml feature by default`
>
> **Zusammenfassung:** Das Cargo-Feature `ml` ist jetzt in `src-tauri` und `crates/lwh-core` standardmäßig aktiviert (`default = ["ml"]`), sodass `pnpm tauri dev`, `pnpm tauri build`, `pnpm check` und `cargo test --workspace` ohne zusätzliche Feature-Flags alle Programm-Komponenten samt ONNX Runtime ausliefern (`ml_status.supported === true`). Über `default-features = false` am Workspace-Verweis auf `lwh-core` bleibt `--no-default-features` trotzdem sauber ohne `ort` abwählbar; an den Laufzeit-Defaults (`mlAnalysisEnabled: false`, `aiEnabled: false`, On-Demand-Modelldownload ohne Bundling) ändert sich nichts. Gleichzeitig wurden der `test:rust:ml`/`target/ml`-Sonderweg aus `package.json` durch `check:rust:no-ml` ersetzt und die CI-Jobs `rust` und `rust-ml` in `.github/workflows/ci.yml` zu einem einzigen `rust`-Job plus schlankem No-ML-Check zusammengeführt.
>
> **Abweichungen vom Plan:**
> - ✨ Verbesserung: Zwischenschritt `S14c` auf Nutzerwunsch zwischen `S14b` und `S15` eingeschoben — Grund: Standard-Builds sollen von Haus aus funktionsvollständig sein und lokale/CI-Checks nicht mehr doppelt zwischen Standard- und ML-Variante trennen — Auswirkung: D55/D56 ergänzt, `S15` um den Hinweis auf bereits aktive Standard-Features angepasst.
> - 🔧 Korrektur: `default-features = false` an `[workspace.dependencies].lwh-core` in der Root-`Cargo.toml` ergänzt — Grund: mit `default = ["ml"]` in `crates/lwh-core/Cargo.toml` hätte eine implizite `default-features = true`-Abhängigkeit in `src-tauri` bei `cargo check --workspace --no-default-features` weiterhin `lwh-core/ml` (`ort`) aktiviert — Auswirkung: `--no-default-features` trennt `ort`/`ort-sys` verlässlich per `cargo tree` belegt ab und verdrängt nachweislich keine Artefakte im Standard-`target/debug` (warmer `pnpm check` davor 10,8 s, danach 10,6 s).
>
> **Angepasste spätere Schritte:** `S15` (`✎ S14c`: `pnpm tauri build` enthält `ml` bereits ohne `--features ml` oder `target/ml`-Sonderpfad; `docs/THIRD_PARTY_NOTICES.md` und „Über LWH“ an den Standardumfang angleichen)
> **Verifikation:** `pnpm check` ✅ (kalt 97,0 s inkl. `ort`-Setup, warm 10,8 s / 11,4 s; Gates: `format:check`, `lint --max-warnings 0`, `tsc`, Vitest 60 Dateien / 506 Tests, `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` 239 aktive Tests inkl. 3× `beat_this_onnx` + 1 ignorierter Benchmark, `vite build`) · `pnpm check:rust:no-ml` ✅ (warm 0,27 s + 1,74 s; `cargo check -p lwh-core --no-default-features --features specta` ✅ 0,10 s; `cargo tree --no-default-features` frei von `ort`) · `pnpm bindings` + `git diff --exit-code -- src/lib/backend/bindings.ts` ✅ (kein Drift) · `pnpm test:ui` ✅ (76 Playwright-Szenarien in 31,3 s) · `pnpm tauri build` ✅ (2 min 39 s; `lwh.exe` 50 200 064 Byte = 50,2 MB, `LWH_0.1.0_x64_en-US.msi` 19,18 MiB, `LWH_0.1.0_x64-setup.exe` 13,42 MiB, keine `.dll`/`.onnx` neben der Exe) · Smoke-Test Standard-Exe (portabler Modus via WebView2-CDP): `ml_status.supported === true`, beide Modelle `installed === false`, `mlAnalysisEnabled === false`, `aiEnabled === false`, 0 Konsolen-/Seiten-/Logfehler · Smoke-Test `pnpm tauri dev` (CDP): `ml_status.supported === true`, 0 Konsolen-/Seitenfehler, 0 Panics · CI-YAML per Prettier (`pnpm format:check`) validiert (`actionlint` lokal nicht vorhanden). Werkzeugversionen wie §4.1 (Node `v26.14.0`, pnpm `12.21.0`, rustc `1.100.0`, CMake `4.4.4`, Python `3.14.10`, gh `2.106.1`).
> **Design-Checkliste §3.11:** – (reine Build-/Skript-/CI-Änderung ohne UI-Änderung)
> **Bekannte Probleme / offene Punkte:** `actionlint` ist lokal nicht installiert und mangels Git-Remote lief `.github/workflows/ci.yml` noch nicht auf GitHub Actions (Aufgabe für S15). Der ungenutzte Cache-Ordner `target/ml` aus S14b kann bei Bedarf lokal entfernt werden (`target/` ist gitignored).
> **Hinweise für den nächsten Schritt:**
> - `pnpm tauri build` (und `pnpm tauri dev`) bauen jetzt automatisch mit `ml`; kein `--features ml` und kein `CARGO_TARGET_DIR=target/ml` mehr nötig.
> - Für schnelle Verifikation ohne ONNX Runtime steht `pnpm check:rust:no-ml` bereit (nutzt `cargo check` und lässt den `target/debug`-Cache der Standard-Builds unangetastet).
> - `docs/THIRD_PARTY_NOTICES.md` (Abschnitt „Präzise Analyse“) in S15 aktualisieren, da `ml` jetzt Teil des Standard-Builds ist, und die ML-Lizenzen regulär im Fenster „Über LWH“ aufführen.

---

### S15 – Distribution: Icons, Portable, Updater, Release-Pipeline

**Ziel:** Installierbare und portable Pakete für Windows, macOS und Linux, signierte Auto-Updates mit Changelog, automatisierte GitHub-Releases (Konzept 4).
**Voraussetzungen:** S12 (S13/S14 erledigt oder übersprungen).

**Aufgaben**
- [ ] App-Icon mit produktbezogenem Motiv (z. B. ein Textmarker-Strich über Taktlinien) als SVG/1024-px-Master unter `design/icon/`; macOS-Form und Rand nach Apple-Vorlage, Varianten für Windows/Linux; `pnpm tauri icon` (`app-icons.md`: klare Kanten, zentriert, kein Text, keine UI-Kopie).
- [ ] Bundle-Metadaten (Beschreibung, Copyright, Kategorie Musik); Installer: Windows NSIS (+ MSI), macOS DMG, Linux AppImage + deb.
- [ ] Portable: Windows-ZIP (Exe + Ressourcen + `portable.flag` + `LIESMICH-portable.txt`), getestet aus einem beliebigen Ordner; Linux-AppImage dokumentiert; optional macOS-ZIP des `.app` (Marker neben dem Bundle).
  ✎ S13b: `settings.json` enthält neben `windowState` jetzt `stageWindowState` (Bühnenfenster, nur Rust); beide gehören beim Portable-Modus in `data/config/`.
- [ ] Updater: `tauri-plugin-updater` + `tauri-plugin-process`; Signaturschlüssel lokal erzeugen (`pnpm tauri signer generate`), **privaten Schlüssel nie ins Repo** (Speicherort außerhalb, Nutzer informieren); Public Key in der Konfiguration; Endpoint `https://github.com/<OWNER>/LWH/releases/latest/download/latest.json`; `createUpdaterArtifacts` aktivieren.
- [ ] Update-UX (✎ S02: Einstellung `checkUpdatesOnStart` und Befehle `help.checkForUpdates`/`app.about` existieren): Prüfung beim Start (Einstellung, Standard an, still bei Fehlern) und „Nach Updates suchen…“ (Hilfe-Menü, Einstellungen); nicht-modales Banner unter der Toolbar „LWH 0.x ist verfügbar“ [Änderungen ansehen] [Jetzt aktualisieren] [Später]; Changelog-Ansicht rendert die Release-Notes (Markdown ohne Roh-HTML), auf Wunsch aller Versionen seit der installierten (GitHub-Releases-API über Rust). Installiert: Download mit Fortschritt → vorher ungesicherte Änderungen sichern → installieren → Neustart. Portabel: Link zum neuen ZIP (Opener-Plugin) + Kurzanleitung.
  ✎ S14: Entscheiden, ob Release-Builds mit `--features ml` gebaut werden (Exe 27,3 → 50,2 MB, MSI 12,0 → 19,2 MiB, NSIS 8,5 → 13,4 MiB; Modelle bleiben Download) – ohne Feature zeigt die App den Bereich „Präzise Analyse“ verständlich deaktiviert. `ort` lädt ONNX Runtime beim Bauen von pyke herunter (CI braucht Netz; macOS/Linux-Builds mit `ml` in der Matrix prüfen). Modelle liegen unter `data/user/models/` (portabel) und gehören nicht ins Portable-ZIP.
  ✎ S14c: Standard-Builds (`pnpm tauri build`) enthalten `ml` jetzt automatisch (`default = ["ml"]`; MSI 19,18 MiB, NSIS 13,42 MiB, Exe 50,2 MB) – kein gesondertes `--features ml` oder `target/ml` mehr nötig. Modelle (`small0`/`final0`) bleiben On-Demand-Downloads und gehören nie ins Portable-ZIP.
- [ ] `.github/workflows/release.yml`: Auslöser Tag `v*`; Matrix windows-latest, macos-latest (aarch64 + x86_64 bzw. universal), ubuntu-22.04; Node + pnpm, Rust stable, Rust-Cache, Linux-Abhängigkeiten; `tauri-apps/tauri-action` (Entwurfs-Release, Release-Notes aus `CHANGELOG.md`, `latest.json`); Secrets `TAURI_SIGNING_PRIVATE_KEY` und `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, optional Apple-/Windows-Codesigning; Job „portable“ lädt die ZIPs ins Release.
- [ ] Versionierung mit einer Quelle der Wahrheit (`package.json`; `tauri.conf.json` verweist darauf; Workspace-Version in Cargo synchron); Skript `pnpm release:version <x.y.z>` (aktualisiert Versionen + CHANGELOG, legt einen lokalen Tag an – Push nur auf Anweisung).
- [ ] `CHANGELOG.md` (Keep a Changelog) aus den Erledigt-Blöcken nachtragen.
- [ ] `docs/RELEASING.md`: GitHub-Repo „LWH“ anlegen (`gh repo create LWH --private --source=. --remote=origin` – nur durch bzw. auf Wunsch des Nutzers), Secrets setzen, Tag pushen, Release veröffentlichen, Updater testen.
- [ ] `docs/THIRD_PARTY_NOTICES.md` vervollständigen (Rust z. B. `cargo about`, JS `pnpm licenses list`, Daten, Fonts) + Fenster „Über LWH“ mit Version, Lizenzen und Portable-Hinweis. ✎ S14: Abschnitt „Präzise Analyse“ (ort, ONNX Runtime, Beat This!, Trainingsdaten-Hinweis) existiert; bei `ml`-Builds im „Über“-Fenster mit aufführen. ✎ S14c: Text in `docs/THIRD_PARTY_NOTICES.md` („Nur in Builds mit dem Cargo-Feature `ml`“) an den Standard-Build-Umfang angleichen und ML-Lizenzen regulär im „Über“-Fenster nennen.

**Tests**
- [ ] Updater-Ablauf lokal gegen ein selbst gehostetes `latest.json` (localhost) geprüft und dokumentiert; Workflow-Syntax mit `actionlint` (falls verfügbar).

**Akzeptanzkriterien**
- [ ] `pnpm tauri build` erzeugt NSIS/MSI; das Portable-ZIP läuft aus einem fremden Ordner und schreibt nur nach `data/`.
- [ ] Keine Secrets im Repo (mit `git grep` geprüft).
- [ ] `RELEASING.md` ermöglicht dem Nutzer den ersten Release ohne weitere Hilfe.

**Commit:** `feat(S15): icons, portable build, signed updater and release pipeline`

> **Status:** ⬜ offen

---

### S16 – Abschluss: Design-/A11y-Review, Performance, Doku, v1.0.0

**Ziel:** Release-Qualität – konsistentes Design, barrierefrei, schnell, robust, dokumentiert.
**Voraussetzungen:** S15.

**Aufgaben**
- [ ] Design-Review gegen §3 – wenn verfügbar mit `/apple-design` (Berichtsformat des Skills) und `/emil-design-eng` (Before/After/Why-Tabelle); Befunde und Fixes im Erledigt-Block.
- [ ] Barrierefreiheits-Audit: reine Tastaturbedienung aller Abläufe, Screenreader (NVDA unter Windows; VoiceOver unter macOS, falls verfügbar), Fokusreihenfolge, Kontraste, Reduced Motion, erhöhter Kontrast, 200 % Oberflächengröße, Zielgrößen.
  ✎ S13b: Die Cursorzeile des Editors wird über eine Live-Region je Sektion angesagt (B19, D54) – mit NVDA prüfen (Verzögerung 350 ms, keine Doppelansagen). Vor v1.0.0 zusätzlich eine echte Stimmaufnahme über einen Loop gegen den Beat abhören (±10 ms nach Kalibrierung, D53/B26).
- [ ] Edge-Cases mit Worst-Case-Daten: sehr lange Sektionsnamen und Zeilen, 40+ Sektionen, 0 Sektionen, 2-s- und 20-min-Audio, Stille, Mono/8 kHz/96 kHz/24-bit, defekte Datei, Datei während der Nutzung gelöscht, schreibgeschützter Speicherort, Unicode/Emoji/CJK in Titeln und Pfaden, eingefügter RTL-Text, 1000 Zeilen, KI offline oder mit kaputten Antworten → keine Abstürze, klare Meldungen.
- [ ] Performance-Messung gegen §2.5 (Start, Import, Analyse, Speicher, CPU im Leerlauf und bei Wiedergabe) und Optimierung.
- [ ] Onboarding ohne modale Tour: drei kurze Hinweise auf dem Willkommensbildschirm, kontextuelle Tipps beim ersten Auftreten (z. B. „BPM falsch? × 2 / ÷ 2 oder Tap-Tempo“), abschaltbar.
- [ ] Hilfe: Tastenkürzel-Übersicht vollständig; `docs/USER_GUIDE.de.md` / `.en.md`, im Hilfe-Menü verlinkt.
- [ ] Doku: README final (Funktionen, Installation, Portable, aus dem Quellcode bauen), `docs/ARCHITECTURE.md` (Ist-Stand aus §2 + Abweichungen).
- [ ] Version 1.0.0 (Skript aus S15), CHANGELOG, lokaler Tag `v1.0.0` (Push nur auf Anweisung).

**Akzeptanzkriterien**
- [ ] Keine offenen Critical- oder High-Befunde aus Design- und A11y-Review.
- [ ] Leistungsbudgets eingehalten oder Abweichungen begründet.
- [ ] `pnpm check` + `pnpm tauri build` grün; alle Konzept-Features laut §8 umgesetzt oder begründet verschoben.

**Commit:** `chore(S16): release polish, accessibility and docs for v1.0.0`

> **Status:** ⬜ offen

---

## 6. Backlog & Ideen

KIs ergänzen hier Ideen, die sie nicht umgesetzt haben (mit Quelle „aus S0x“).

| ID | Idee | Quelle |
|---|---|---|
| B01 | ~~Tempo-Map (variable BPM, Live-Aufnahmen)~~ ✅ erledigt in S06b (D39) | Plan (D09) |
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
| B12 | Menü-Mnemonics unter Windows („&Datei“, Alt+D) – Labels je Sprache mit eindeutigen Zugriffstasten | aus S02 |
| B13 | Einstellungsfenster passt seine Höhe dem aktiven Bereich an (HIG `settings.md`), statt bei großer Oberflächengröße zu scrollen | aus S02 |
| B14 | Sichtbare Warnung bei instabilem Tempo (Schwelle an echten Beats kalibrieren, dann Badge im Raster-Popover statt nur Zahlen) | aus S05 |
| B15 | ~~Tempo-Segmente manuell editieren (BPM/Grenze je Segment im Raster-Popover) statt nur „löschen durch manuelles Tempo“~~ ✅ erledigt in S08c (D47) | aus S06b |
| B16 | ~~Intro im eigenen Tempo (erstes Tempo-Segment) bei der Struktur-Typisierung als „Intro“ vorschlagen; Struktur-Grenze an Tempo-Segment-Grenzen einrasten~~ ✅ erledigt in S08b (D46) | aus S06c |
| B17 | 6/8 von 2/4 unterscheiden (ternäre Unterteilung im Onset-Muster prüfen) — derzeit gleicher Tactus-Score, 6/8 wird nie gewählt | aus S06c |
| B18 | ~~MockBackend/Demo-Daten per dynamischem Import aus dem Produktions-Bundle halten (≈ 0,73 MB gesamt)~~ ✅ erledigt in S14b (D56: lazy Chunks `mock-backend` 42,7 kB + `demo-project` 2,2 kB, App-Chunk 424 kB) | aus S06c |
| B19 | ~~Screenreader: Takt, Pausentakt, Überlauf und Silbenzahl der Cursorzeile ansagen (Live-Region oder `aria-describedby`), statt nur `title` am `aria-hidden`-Gutter~~ ✅ erledigt in S13b (D54, Live-Region je Sektion) | aus S07 |
| B20 | ~~„Lyrics mitlaufen lassen“ und Suchoptionen speichern (Einstellungen bzw. Projekt-UI-Zustand, S09)~~ ✅ erledigt in S09 | aus S07 |
| B21 | ~~Größe und Monitorposition des Bühnenfensters über Sitzungen speichern (wie Hauptfenster in `windows.rs`)~~ ✅ erledigt in S13b (`stageWindowState` in `settings.json`, nur Rust) | aus S08 |
| B22 | ~~Großschreibung deutscher Reim-/Wortvorschläge (Häufigkeitslisten sind kleingeschrieben) – z. B. über OpenThesaurus (S11) oder eine Substantivliste mit passender Lizenz~~ ✅ erledigt in S11 (Thesaurus-Kopfformen, `RhymeCandidate.capitalized`) | aus S10 |
| B23 | Optionales deutsches Aussprachelexikon aus Wiktionary-IPA (CC BY-SA, separate Datei) für Lehnwörter/Namen jenseits von `de_lexicon.tsv` | aus S10 |
| B24 | Nebenbetonung in deutschen Komposita erkennen (Kompositumzerlegung mit Wortliste), damit „Regenbogen“ auch perfekt auf „-bogen“ reimt | aus S10 |
| B25 | Anzeige-Silbentrennung an die phonetische Zählung angleichen, wo Trennregeln nicht trennen („Fa·mi·lie“ zeigt 3 Teile bei 4 Silben) | aus S10 |
| B26 | Aufnahme-Ausrichtung unterhalb der Puffergröße: Eingabe- und Ausgabe-Callbacks über die cpal-`StreamInstant`-Zeitstempel korrelieren (statt Gate-Anker auf Callback-Granularität, Rest ±½ Puffer ≈ ±5 ms) und die Eingabelatenz messen statt schätzen | aus S13b |
| B27 | Verwaiste Take-WAVs nach Absturz/Prozess-Ende aufräumen (beim Öffnen: Dateien im Takes-Ordner, die weder Projekt noch Wiederherstellung referenzieren, zum Löschen anbieten) | aus S13b |
| B28 | Bestätigungs-Toast mit „Rückgängig“ nach dem Löschen eines Takes bzw. „Alle ersetzen“ (Sonner-Action), damit Undo ohne Menü auffindbar ist | aus S13b |
| B29 | ML-Taktphase absichern: Downbeat-Phase des Modells (v. a. `small0`) mit der DSP-Phasenbewertung (`score_phases_in_range`, Harmoniewechsel) kombinieren, wenn beide uneins sind – `small0` lag bei „dizzy“ 2 Schläge daneben | aus S14 |
| B30 | ML-Speicher/Laufzeit senken: INT8-quantisierte oder FP16-Exporte prüfen (Genauigkeit gegen `ml_benchmark` messen), ggf. kürzere Chunks; Spitzen-RAM liegt bei ~0,8–1 GB | aus S14 |
| B31 | Strukturerkennung per ML erneut prüfen, sobald ein Segmentierer mit permissiven Gewichten, ohne Source-Separation-Vorstufe und ONNX-exportierbar verfügbar ist (Stand S14: All-In-One braucht Demucs + NATTEN, SongFormer braucht MuQ unter CC BY-NC) | aus S14 |
| B32 | Installierte Modelle gelegentlich erneut per SHA-256 prüfen (z. B. beim ersten Laden pro Sitzung) statt nur über die Dateigröße | aus S14 |

---

## 7. Risiken & Gegenmaßnahmen

| ID | Risiko | Gegenmaßnahme |
|---|---|---|
| R1 | libopus-Build (CMake) scheitert unter Windows oder in CI | Adapter mit gebündeltem libopus; Fallback System-ffmpeg; zuletzt Opus als eingeschränkt dokumentieren (S03) |
| R2 | BPM-Oktavfehler (Halftime/Doubletime) | Kandidatenliste, × 2 / ÷ 2, Tap-Tempo, Prior (S05) |
| R3 | Strukturerkennung ungenau | Konservative Heuristik, Konfidenz, schnelle manuelle Korrektur mit Undo (S06) |
| R4 | Deutsche G2P-Qualität | Nutzerwörterbuch, optionales Lexikon, Tests mit Problemwörtern (S10) — ✎ S10: 100 % auf 625 kuratierten Wörtern (100 davon vorab zurückgehalten), Nutzerwörterbuch aktiv |
| R5 | Unterschiede zwischen WebView2, WKWebView, WebKitGTK | Konservative Web-Features, Feature-Checks mit Fallback, Linux-Build in CI, `prefers-reduced-transparency` nativ |
| R6 | Audiogeräte-Wechsel und -Abbrüche | Fehlerpfade im Engine-Design (Pause + Wiederaufbau), manuelle Tests (S03) |
| R7 | Lizenzfallen bei Daten, Fonts, Modellen | Lizenzprüfung vor Aufnahme, THIRD_PARTY_NOTICES, keine GPL (§4.5) |
| R8 | Kontext- und Sitzungsgrenzen der KIs | Klare Schritte, Teilschritte erlaubt, Übergabehinweise im Erledigt-Block (§0) |
| R9 | tauri-specta (RC) inkompatibel | Fallback ts-rs + Handwrapper (D05) |
| R10 | Menü-Accelerators unter Windows bei Webview-Fokus unzuverlässig | Zentrale Shortcut-Registry mit Frontend-Handler und Dedupe (S02) |

---

## 8. Konzept-Abdeckung

| Konzept-Abschnitt | Umsetzung |
|---|---|
| 2.1 Audio-Import, Formate, Drag & Drop, non-destruktiv | S03 (Import, Formate), S09 (Projektdatei statt Audio-Änderung) |
| 2.2 BPM, Beat-Grid, Taktart, Downbeats | S05 |
| 2.2 Songstruktur-Erkennung | S06 (DSP); S14: ML-Raster optional (Beat This!), Struktur-ML geprüft und verworfen (B31) |
| 2.2 Vocal-Space-Empfehlung | S06 |
| 2.2 Manuelle Nachjustierung | S05 (Raster), S06 (Sektionen), S08 (Timing) |
| 2.3 Strukturierter Editor | S07 |
| 2.3 Silben- & Flow-Meter | S07 (Basis), S11 (vollständig) |
| 2.3 Phonetik- & Reim-Engine | S10, S11 |
| 2.3 Wortvorschläge offline | S11 |
| 2.3 KI-Anbindung (BYOK) | S12 |
| 2.4 Wellenform, Loop-Modus | S04, S06 |
| 2.4 Karaoke-Preview, Metronom, Takt-Zähler | S05 (Metronom), S08 |
| 2.4 Voice-Memo / Scratch-Track | S13 (optional) |
| 2.5 Internationalisierung, UI- vs. Song-Sprache | S02, S07, alle UI-Schritte |
| 2.6 Projektdateien und Export TXT/MD/LRC/PDF | S09 |
| 3 Tech-Stack | S01–S03, D02–D16 |
| 4.1 Installiert vs. portabel | S02 (Pfade), S15 (Pakete) |
| 4.2 GitHub Releases & In-App-Updater | S15 |
| 5 Projektstruktur | §2.2, S01 |
| 6 Roadmap Phase 1–5 | S01–S04 · S05–S06 · S07–S09 · S10–S12 · S15 |

---

## 9. Plan-Änderungsprotokoll

| Datum | Schritt | Änderung |
|---|---|---|
| 2026-12-09 | S00 | Erstfassung des Plans (v1.0) |
| 2026-12-09 | S06b | Korrekturschritt Tempo-Map zwischen S06 und S07 eingeschoben (D09 → D39) |
| 2026-12-09 | S06c | Review-/Qualitätsschritt zwischen S06b und S07 eingeschoben (Nutzerwunsch); D40, D41, B16–B18 ergänzt |
| 2026-12-09 | S08b | Korrekturschritt Downbeat-/Intro-Erkennung am Liedanfang nach S08 eingeschoben (Nutzer-Feedback); D46 ergänzt, B16 erledigt |
| 2026-12-09 | S08c | Verbesserungsschritt Pro-Segment-BPM-Anzeige & -Bearbeitung auf der Timeline nach S08b eingeschoben (Nutzer-Vorgabe); D47 ergänzt, B15 erledigt |
| 2026-12-10 | S11 | Reim-Highlighting, Flow-Meter & Offline-Vorschläge umgesetzt; D50 ergänzt, B22 erledigt |
| 2026-12-10 | S13b | Review-/Qualitätsschritt S07–S13 zwischen S13 und S14 eingeschoben (Nutzerwunsch); D53, D54 ergänzt, B19 und B21 erledigt, B26–B28 neu |
| 2026-12-10 | S14 | Optionale präzise Analyse (Beat This! `small0`/`final0`) hinter Feature `ml` umgesetzt; D55, B29–B32 neu, §2.4/§2.5/§4.4 ergänzt, S15 um ML-Build-Entscheidung ergänzt |
| 2026-12-10 | S14b | Build-/Check-/CI-Optimierung nach S14 eingeschoben (Nutzerwunsch); D56 neu, B18 erledigt, S15/S16 um ✎ S14b-Hinweise ergänzt |
| 2026-12-10 | S14c | Zwischenschritt „Alle Features standardmäßig im Build aktiv“ nach S14b eingeschoben (Nutzerwunsch): `ml` im Cargo-Default aktiv (`--no-default-features` erhalten), `test:rust:ml`/`rust-ml` bereinigt, `check:rust:no-ml` ergänzt; D55/D56 und S15 angepasst |
