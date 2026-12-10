# AGENTS.md – LWH (Lyrics Write Helper)

Dieses Repository enthält LWH v1.0.0 – fertig gebaut und getestet. Repo: <https://github.com/zfzfg/LWH> (öffentlich, MIT).

Der Umsetzungsplan ist **abgeschlossen und archiviert**: Alle Schritte S00–S16 sind erledigt, es gibt keinen „nächsten offenen Schritt“ mehr. Weiterarbeit kommt aus konkreten Aufträgen des Nutzers, aus Issues oder aus dem archivierten Backlog – nicht aus einem Plan.

## Ablage und Archiv

- `docs/archive/lwh_umsetzungsplan-v2.md` – abgeschlossener Plan v2 (S00–S16; Entscheidungen D01–D64 in §1, Übergabewissen §5.2, Backlog §6). Nur gezielt lesen und **nie ändern** – einzige Ausnahme: Link-Reparaturen nach Umzügen, dann im CHANGELOG vermerken.
- `docs/archive/lwh_umsetzungsplan-v1.md` – Plan v1 (S00–S14c, ausführlich mit allen Erledigt-Blöcken). Gleicher Umgang.
- `docs/archive/lwh_konzept_architektur.md` – ursprüngliches Softwarekonzept. Referenz zum Nachschlagen, nicht die Quelle der Wahrheit – maßgeblich sind Code und Tests.
- Aktuelle Wahrheit: Code + Tests, [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) (Ist-Stand), Benutzeranleitungen `docs/USER_GUIDE.de.md` / `docs/USER_GUIDE.en.md`.

## Ablauf (verbindlich)

1. **Orientieren:** `git status` (sollte sauber sein) und `git log --oneline -20`. Uncommittete Änderungen abgebrochener Sitzungen erst ansehen (`git diff`), dann übernehmen oder per `git stash` sichern – **nie ungesehen verwerfen**. Diese Datei lesen, dazu die vom Auftrag betroffenen Code- und Doc-Bereiche; das Archiv nur gezielt (Messwerte, Begründungen, alte Entscheidungen per Suche nach `| D4x |`).
2. **Umsetzen:** den erbetenen Auftrag vollständig erledigen, inklusive Tests und Quality-Gates (unten). Bibliotheksversionen und APIs gegen die aktuelle Doku prüfen – hier stehen bewusst kaum Versionsnummern. Größere Vorhaben, die der Auftrag nicht klar deckt, erst mit dem Nutzer abstimmen statt still Scope zu erweitern.
3. **Dokumentieren:** Verhaltensänderungen als Eintrag unter `[Unreleased]` in der `CHANGELOG.md`. Architekturrelevante Änderungen und Entscheidungen in `docs/ARCHITECTURE.md` nachziehen; die D-Nummerierung des Plans wird **nicht** fortgeführt, alte Entscheidungen bei Bedarf mit ihrer D-Nummer aus dem Archiv zitieren. Offene Ideen aus dem archivierten Backlog (Plan v2, §6) nur aufgreifen, wenn der Auftrag sie nennt.
4. **Committen:** direkt auf `main`, Conventional Commits mit englischem Betreff (≤ 72 Zeichen), Scope = betroffener Bereich (z. B. `editor`, `ai`, `audio`, `docs`), ein logischer Change pro Commit inklusive Tests und Doku. Keine Branches, kein Force-Push, kein Amend/Rebase fremder Commits, kein `reset --hard` ohne Not.

## Was nur der Nutzer auslöst

- **Push, Tags, Releases:** nur auf ausdrückliche Anweisung. Ein Push auf `main` startet die CI; ein Tag `v*` startet den Release-Workflow; veröffentlicht wird ein Release erst durch „Publish“.
- Versionen nur über `pnpm release:version x.y.z [--no-git]` (eine Quelle: `package.json`). Ablauf und Plattform-Grenzen: [`docs/RELEASING.md`](docs/RELEASING.md).
- Laufen GitHub-Jobs schief: Log und Annotations lesen (`gh run view <id> --json jobs`, `gh api …/check-runs/<job>/annotations`), Ursache beheben und **nur die betroffenen Jobs** neu starten (`gh run rerun --job <id>`) – nicht ganze Workflows. Für Build-Experimente den Probelauf nutzen (Actions › Release › „Run workflow“), keinen Release.

## Secrets (strikt)

- `env/api-keys.env` (und jede `env/*.env`) **nie** öffnen, lesen, durchsuchen, kopieren oder loggen – nur `env/api-keys.env.example`. Details: Sicherheitsabschnitt in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) und Plan v2 §2.6 im Archiv.
- Der private Updater-Signaturschlüssel liegt unter `%USERPROFILE%\.tauri\lwh-updater.key`, ist GitHub-Secret `TAURI_SIGNING_PRIVATE_KEY` und kommt **nie** ins Repo, in Logs oder in den Chat. Lokale `pnpm tauri build` brauchen `TAURI_SIGNING_PRIVATE_KEY=<Pfad>` und `TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""`.
- Vor jedem Commit: `git status`, `git diff --cached --stat`, `git grep` auf Schlüsselpräfixe; keine Build-Artefakte (`target/`, `test-results/`, `dist/`), keine urheberrechtlich geschützten Audios oder Songtexte.

## Verifikation

- Immer `pnpm check`; bei Cargo-Feature-/Dependency-Änderungen zusätzlich `pnpm check:rust:no-ml`; bei IPC-Typen `pnpm bindings`; bei UI `pnpm test:ui` **und** `pnpm test:ui:review` mit angesehenen Screenshots; bei Bundling/Config/Ressourcen `pnpm tauri build` (Windows); neue Abhängigkeiten → `pnpm notices`. Bei reinen Doku-Änderungen genügen Format-Check und ein Link-Check der angefassten Dateien.
- Neue Logik bekommt Unit-Tests, jeder Bugfix einen Regressionstest, der ohne den Fix scheitert.
- macOS/Linux sind lokal nicht ausführbar: ehrlich als „CI-verifiziert“ bzw. „nicht geprüft“ kennzeichnen.
- Release-Builds dauern lokal mehrere Minuten (Thin-LTO, statisch gelinkte ONNX Runtime) – im Hintergrund starten und parallel weiterarbeiten.

## Fallen aus der Bauphase

- **Zeilenenden:** Dateien immer mit LF schreiben (`.gitattributes`, `rustfmt` mit `newline_style = "Unix"`). Python auf Windows schreibt ohne `newline='\n'` CRLF; `open()` ohne `encoding='utf-8'` schreibt cp1252.
- **Tailwind-Reset:** nur Theme-Klassen aus `--lwh-*`-Tokens; `src/styles/token-usage.test.ts` verbietet Default-Klassen.
- **UI-Texte** nur über i18n (DE + EN, Schlüsselparität), Plattformvarianten per `_mac`.
- **Sektionsnamen/-farben** nie über `t('sections.<kind>')` oder feste Tokens, sondern über `lib/structure/section-types.ts` (Entscheidung D62 im archivierten Plan).
- **KI-Prompts:** Änderungen erhöhen `PROMPT_VERSION`; Regeln „Originaltexte, keine Künstler-Imitation“ bleiben.
- **Bundle-Ressourcen** müssen schon bei `cargo test` existieren (`tauri-build` prüft sie) – generierte Ressourcen brauchen einen Platzhalter in `src-tauri/build.rs`.
- **Git-Bash vs. Windows:** `tar` in Git-Bash ist GNU-tar (kein ZIP) – Windows-`tar.exe` per absolutem Pfad; Vordergrund-`sleep` im Agenten-Werkzeug ist gesperrt, auf lange Läufe per Hintergrundbefehl warten.

## Doku-Landkarte

- [`README.md`](README.md) – GitHub-Übersicht (Englisch): Funktionen, Installation, Build, Scripts.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) – Architektur-Ist-Stand, Sicherheitsmodell, bekannte Grenzen.
- `docs/USER_GUIDE.en.md` / `docs/USER_GUIDE.de.md` – vollständige Benutzeranleitung (auch als Hilfe in der App gebündelt).
- [`docs/RELEASING.md`](docs/RELEASING.md) – Release-Ablauf und Plattform-Grenzen.
- `docs/THIRD_PARTY_NOTICES.md` – generiertes Drittanbieter-Inventar (`pnpm notices`), nicht von Hand pflegen.
- [`docs/archive/`](docs/archive/) – historisch (Plan v1+v2, Konzept), siehe „Ablage und Archiv“ oben.

Werkzeug-Hinweise für Claude Code stehen in [`CLAUDE.md`](CLAUDE.md).
