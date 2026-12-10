# AGENTS.md – LWH (Lyrics Write Helper)

Dieses Repository wird schrittweise von wechselnden KI-Agenten nach einem gemeinsamen Plan gebaut. Repo: <https://github.com/zfzfg/LWH> (öffentlich, MIT).

## Ablauf (verbindlich)

1. Lies vor jeder Arbeit **`lwh_umsetzungsplan.md`**: Abschnitte 0–4 vollständig, §5.1/§5.2 (Übergabewissen), die Erledigt-Blöcke der abgeschlossenen Schritte ab S14d und dann den aktuellen Schritt. Das Archiv `docs/archive/` nur gezielt lesen und **nie ändern**.
2. Bearbeite den **nächsten offenen Schritt** (erste Zeile mit ⬜ oder ⚠️ in der Statusübersicht) vollständig, inklusive Tests und Quality-Gates (§0.5).
3. Hake erledigte Aufgaben im Plan ab und fülle den Erledigt-Block aus (§0.6): Abweichungen mit Grund und Auswirkung, Verifikation mit Zahlen, Hinweise für den nächsten Schritt. Neue Entscheidungen (D-Nummern) und Backlog-Ideen (B-Nummern) fortlaufend; die nächsten freien Nummern stehen in §0.2.
4. **Ein Commit pro Schritt, direkt auf `main`** (§0.7: Conventional Commit, Scope = Schritt-ID, Betreff Englisch ≤ 72 Zeichen, Body mit `Plan-Step: S1x`). Keine Branches, kein Force-Push, kein Umschreiben der Historie. Folge-Fixes nach einem fehlgeschlagenen GitHub-Lauf als eigene `fix(S1x): …`-Commits mit Nachtrag im Erledigt-Block.
5. Du darfst vom Plan abweichen, wenn es das Ergebnis verbessert – dokumentiere jede Abweichung im Plan (§0.4). Das Konzept `lwh_konzept_architektur.md` bleibt unverändert.

## Was nur der Nutzer auslöst

- **Push, Tags, Releases:** nur auf ausdrückliche Anweisung. Ein Push auf `main` startet die CI; ein Tag `v*` startet den Release-Workflow; veröffentlicht wird ein Release erst durch „Publish“.
- Versionen nur über `pnpm release:version x.y.z [--no-git]` (eine Quelle: `package.json`). Ablauf und Plattform-Grenzen: `docs/RELEASING.md`.
- Laufen GitHub-Jobs schief: Log und Annotations lesen (`gh run view <id> --json jobs`, `gh api …/check-runs/<job>/annotations`), Ursache beheben und **nur die betroffenen Jobs** neu starten (`gh run rerun --job <id>`) – nicht ganze Workflows. Für Build-Experimente den Probelauf nutzen (Actions › Release › „Run workflow“), keinen Release.

## Secrets (strikt)

- `env/api-keys.env` (und jede `env/*.env`) **nie** öffnen, lesen, durchsuchen, kopieren oder loggen – nur `env/api-keys.env.example`. Details §2.6.
- Der private Updater-Signaturschlüssel liegt unter `%USERPROFILE%\.tauri\lwh-updater.key`, ist GitHub-Secret `TAURI_SIGNING_PRIVATE_KEY` und kommt **nie** ins Repo, in Logs oder in den Chat. Lokale `pnpm tauri build` brauchen `TAURI_SIGNING_PRIVATE_KEY=<Pfad>` und `TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""`.
- Vor jedem Commit: `git status`, `git diff --cached --stat`, `git grep` auf Schlüsselpräfixe; keine Build-Artefakte (`target/`, `test-results/`, `dist/`).

## Verifikation (Kurzfassung von §0.5)

- Immer `pnpm check`; bei Cargo-Feature-/Dependency-Änderungen zusätzlich `pnpm check:rust:no-ml`; bei IPC-Typen `pnpm bindings`; bei UI `pnpm test:ui` **und** `pnpm test:ui:review` mit angesehenen Screenshots; bei Bundling/Config/Ressourcen `pnpm tauri build` (Windows); neue Abhängigkeiten → `pnpm notices`.
- Neue Logik bekommt Unit-Tests, jeder Bugfix einen Regressionstest, der ohne den Fix scheitert.
- macOS/Linux sind lokal nicht ausführbar: ehrlich als „CI-verifiziert“ bzw. „nicht geprüft“ kennzeichnen.
- Release-Builds dauern lokal mehrere Minuten (Thin-LTO, statisch gelinkte ONNX Runtime) – im Hintergrund starten und parallel weiterarbeiten.

## Fallen aus früheren Schritten

- **Zeilenenden:** Dateien immer mit LF schreiben (`.gitattributes`, `rustfmt` mit `newline_style = "Unix"`). Python auf Windows schreibt ohne `newline='\n'` CRLF; `open()` ohne `encoding='utf-8'` schreibt cp1252.
- **Tailwind-Reset:** nur Theme-Klassen aus `--lwh-*`-Tokens; `src/styles/token-usage.test.ts` verbietet Default-Klassen.
- **UI-Texte** nur über i18n (DE + EN, Schlüsselparität), Plattformvarianten per `_mac`.
- **Sektionsnamen/-farben** nie über `t('sections.<kind>')` oder feste Tokens, sondern über `lib/structure/section-types.ts` (D62).
- **KI-Prompts:** Änderungen erhöhen `PROMPT_VERSION`; Regeln „Originaltexte, keine Künstler-Imitation“ bleiben.
- **Bundle-Ressourcen** müssen schon bei `cargo test` existieren (`tauri-build` prüft sie) – generierte Ressourcen brauchen einen Platzhalter in `src-tauri/build.rs`.
- **Git-Bash vs. Windows:** `tar` in Git-Bash ist GNU-tar (kein ZIP) – Windows-`tar.exe` per absolutem Pfad; Vordergrund-`sleep` im Agenten-Werkzeug ist gesperrt, auf lange Läufe per Hintergrundbefehl warten.

Werkzeug-Hinweise für Claude Code stehen in `CLAUDE.md`.
