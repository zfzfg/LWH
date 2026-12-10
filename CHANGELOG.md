# Changelog

Alle nennenswerten Änderungen an LWH (Lyrics Write Helper). Format nach
[Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionen nach
[Semantic Versioning](https://semver.org/lang/de/). Der Abschnitt einer Version
wird beim Release zu den Release-Notes auf GitHub und im Update-Hinweis der App
(`scripts/changelog-notes.mjs`). Neue Einträge kommen unter „Unreleased“;
`pnpm release:version <x.y.z>` macht daraus die Version.

## [Unreleased]

## [0.1.0] - 2026-12-10

Erste veröffentlichte Version – zusammengefasst aus den Bauschritten S00–S15
(Details: `lwh_umsetzungsplan.md`, `docs/archive/lwh_umsetzungsplan.md`).

### Neu

- **Beat importieren:** MP3, WAV, FLAC, AAC/M4A, OGG/Opus u. a. per Dialog oder Drag & Drop; die Originaldatei bleibt unverändert; Wiedergabe direkt in der App mit Loop, Lautstärke und Geräteauswahl.
- **Tempo, Takt und Struktur:** automatische BPM-, Beat- und Taktart-Erkennung inklusive Tempowechseln (Tempo-Map), ×2/÷2 und Tap-Tempo, Metronom mit Einzähler; Songstruktur-Erkennung (Intro, Strophe, Hook …), Vocal-Space-Empfehlung und Tonart; alles von Hand korrigierbar mit Rückgängig.
- **Präzise Analyse (optional):** _Beat This!_-Modelle auf Klick herunterladen (geprüft per SHA-256) für genauere Beats; ohne Modell bleibt die eingebaute Analyse.
- **Lyric-Sheet, das den Takt kennt:** ein Editor je Sektion, Zeile = Takt (½ · 1 · 2 Takte je Zeile), Pausentakte, Silbenzähler und Flow-Meter, Suchen/Ersetzen, Song-Infos und Notizen.
- **Reime als Textmarker:** End- und Binnenreime farbig mit Schema-Buchstaben, Vokalmodus, Reime-Tab mit Vorschlägen und Synonymen (Deutsch und Englisch, offline), eigenes Aussprache-Wörterbuch.
- **Karaoke & Bühne:** Karaoke-Vorschau mit Wort-Wipe, Tap-to-Sync für Zeilenzeiten und ein dunkles Bühnenfenster für den zweiten Bildschirm in der Booth.
- **Scratch-Takes:** Stimme über den Beat aufnehmen (auch im Loop), Takes anhören, mischen, benennen und löschen; Latenzausgleich.
- **KI-Assistent (optional, eigener Schlüssel):** nächste Zeile, Zeile vervollständigen oder umschreiben, Reime im Kontext und freie Anfragen mit OpenAI, Anthropic, Gemini, Z.ai, Experiential Labs, Muse (Meta) oder einem OpenAI-kompatiblen Dienst wie Ollama; Schlüssel im Schlüsselbund des Systems; nichts wird automatisch eingefügt.
- **KI mit Gespür für den Song:** die Vorschläge kennen Takte, Silben und Betonungen der Zeilen davor, Reimschema (der Reimpartner einer Zeile wird erkannt), Stilmittel und wiederkehrende Bilder – und zielen auf einen Silbenbereich statt einer starren Zahl.
- **Sektionstypen von Hand:** Name, Farbe und Takte pro Zeile für Intro, Strophe, Pre-Chorus, Hook, Bridge, Drop und Outro in den Einstellungen anpassen; Projekte bleiben kompatibel.
- **Projekte:** `.lwh` (Text) und `.lwhz` (Paket mit Audio und Takes), Autosave mit Wiederherstellung, „Zuletzt geöffnet“, Export als TXT, Markdown, LRC und PDF.
- **Updates:** signierte Updates mit Hinweis unter der Werkzeugleiste („Später“ schließt ihn), Änderungen aller Versionen seit der installierten, Download mit Fortschritt; portable Versionen bekommen den Link zur neuen ZIP. Abschaltbar in den Einstellungen.
- **Über LWH:** Version, System, Speicherort und alle Lizenzen von Drittanbietern.
- **Installation & Portable:** Installer für Windows (NSIS und MSI), macOS (DMG) und Linux (AppImage, deb); portable Windows-ZIP, die alles im Ordner `data` neben LWH speichert.
- **Bedienung:** Deutsch und Englisch, helles und dunkles Erscheinungsbild nach System, Oberflächengröße 100–200 %, vollständige Tastaturbedienung mit Kürzel-Übersicht, natives Menü, Onboarding-Tipps ohne Tour.

### Sicherheit

- KI-, Modell- und Update-Anfragen laufen ausschließlich im Rust-Teil; die Oberfläche sieht nie einen API-Schlüssel. Keine Telemetrie.
- Updates werden nur installiert, wenn ihre Signatur zum eingebauten öffentlichen Schlüssel passt.
