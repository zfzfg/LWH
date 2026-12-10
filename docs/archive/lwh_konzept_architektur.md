# LWH (Lyrics Write Helper) – Softwarekonzept & Architektur

> **Version:** 1.0 (Konzeptphase)  
> **Ziel:** Blaupause für die KI-gestützte Entwicklung einer modernen, plattformübergreifenden Desktop-Anwendung zum Schreiben, Analysieren und Synchronisieren von Songtexten auf Basis von Audio-Beats.

---

## 1. Projektübersicht & Vision

**LWH (Lyrics Write Helper)** ist ein intelligenter Arbeitsbereich für Songwriter, Rapper und Musiker. Nutzer importieren einen beliebigen Beat als Audiodatei. Das Programm analysiert automatisch das Tempo (BPM), das Takt-Raster (Beat-Grid) sowie die Songstruktur (Intro, Verse, Hook/Chorus, Bridge, Outro) und visualisiert diese. 

Während des Schreibens unterstützt LWH durch Phonetik-Analyse (Silbenzählung, Reimerkennung, Betonungsmuster), lokale sowie KI-gestützte Wortvorschläge und eine synchrone Karaoke-Vorschau, mit der der geschriebene Text direkt zum laufenden Beat getestet werden kann.

---

## 2. Kernfunktionen (Features)

### 2.1 Audio-Import & Format-Unterstützung
* **Breite Format-Unterstützung:** `MP3`, `WAV`, `FLAC`, `OGG (Vorbis)`, `AAC / M4A`, `OPUS`, `AIFF`.
* **Drag & Drop:** Einfaches Hineinziehen von Audiodateien in die Anwendung.
* **Non-Destructive:** Die Original-Audiodatei wird nicht verändert; LWH speichert lediglich Metadaten, Analysen und Texte in einer eigenen Projektdatei (`.lwh`).

### 2.2 Intelligente Audio- & Strukturanalyse
* **BPM & Beat-Grid-Erkennung:** Automatische Ermittlung von Tempo (BPM), Taktart (z. B. 4/4, 3/4) und exakten Downbeats (Beginn jedes Taktes/Bars).
* **Songstruktur-Erkennung:** Automatische Segmentierung des Beats in Abschnitte:
  * *Intro, Verse (Strophe), Pre-Chorus, Chorus/Hook, Bridge, Drop/Instrumental, Outro*.
* **Vocal-Space-Empfehlung (Verbesserungsidee):** Analyse der Frequenzdichte im Gesangsbereich ($300\,\text{Hz} - 3\,\text{kHz}$) und der Lautstärkedynamik, um Stellen hervorzuheben, an denen Vocals/Lyrics besonders gut Platz finden (oder wo Pausen/Ad-Libs sinnvoll sind).
* **Manuelle Nachjustierung:** Da KI-Analysen nie zu 100 % unfehlbar sind, können Nutzer BPM, Beat-Offset und Sektions-Grenzen jederzeit per Drag & Drop in der Timeline anpassen.

### 2.3 Lyrics-Editor & Schreibhilfe
* **Strukturierter Editor:** Textblöcke sind direkt an die erkannten Song-Sektionen (z. B. *Verse 1 – 16 Bars*) und einzelne Takte gekoppelt.
* **Silben- & Flow-Meter (Verbesserungsidee):** Echtzeit-Anzeige der Silbenanzahl pro Zeile und pro Takt, inkl. visueller Warnung, wenn eine Zeile für das aktuelle Tempo (BPM) zu lang oder zu kurz wirkt.
* **Phonetik- & Reim-Engine:**
  * Automatische Bestimmung der Aussprache/Phonetik (IPA oder vereinfachte Lautschrift) für Deutsch und Englisch.
  * Farbliche Hervorhebung von Reimen (Endreime, Binnenreime, mehrsilbige/unreine Reime – besonders wichtig für Rap und modernen Pop).
* **Wort- & Zeilen-Vorschläge (Hybrid-Ansatz):**
  * **Offline / Lokal:** Schnelle Reim- und Synonym-Vorschläge über integrierte phonetische Wörterbücher.
  * **KI-Anbindung (Optional):** Unterstützung für externe APIs (OpenAI, Anthropic, Google Gemini oder beliebige OpenAI-kompatible Endpunkte wie *Ollama* für lokale LLMs) via *Bring Your Own Key (BYOK)*. Die KI kann basierend auf Stimmung, Reimschema, Silbenanzahl und Kontext nächste Wörter oder Zeilen vorschlagen.

### 2.4 Timeline, Playback & Karaoke-Preview
* **Interaktive Wellenform (Waveform):** Zoombare Darstellung des Beats mit farblich markierten Sektionen und Taktlinien.
* **Loop-Modus:** Einzelne Sektionen (z. B. nur die Hook oder 4 Takte einer Strophe) können in Dauerschleife abgespielt werden, um den Flow zu üben.
* **Karaoke-Preview:** Ein dedizierter Vorschau-Bereich (oder Vollbild-Modus), der beim Abspielen die aktuelle Zeile hervorhebt, automatisch mitscrollt und optional ein visuelles Metronom / einen Takt-Zähler einblendet.
* **Voice-Memo / Scratch-Track (Optionales Feature für Phase 2):** Schnelle Mikrofon-Aufnahme direkt über den Beat, um den eigenen Flow sofort gegenzuhören.

### 2.5 Internationalisierung (i18n)
* Vollständige Unterstützung für **Deutsch (`de`)** und **Englisch (`en`)** in der gesamten Benutzeroberfläche.
* Umschaltbar zur Laufzeit ohne Neustart.
* Trennung von UI-Sprache und **Song-Sprache** (z. B. deutsche Oberfläche, aber englische Phonetik-Analyse für einen englischen Songtext).

### 2.6 Export & Projektmanagement
* **Projektdateien (`.lwh`):** JSON-basiertes Format (optional als ZIP inkl. Audio-Cache).
* **Export-Formate:**
  * `.txt` / `.md` (Reiner Text mit Sektions-Überschriften)
  * `.lrc` (Standard-Karaoke-Format mit Timestamps)
  * `.pdf` (Druckfertiges Lyric-Sheet mit BPM-Angabe und Struktur)

---

## 3. Empfohlener Tech-Stack

Um die Anforderungen nach **Rust**, **TypeScript**, hoher Performance, geringem Ressourcenverbrauch und einfacher Portabilität optimal zu erfüllen, ist **Tauri v2** die ideale Architektur.

### 3.1 Architektur-Übersicht
* **Framework:** [Tauri v2](https://v2.tauri.app/) (Rust-Backend + Webview-Frontend). Wesentlich kleiner und schneller als Electron.
* **Backend (Rust – neueste Stable-Version):**
  * **Audio-Dekodierung:** `symphonia` (reines Rust, unterstützt MP3, WAV, FLAC, OGG, AAC, AIFF usw. ohne externe FFmpeg-Abhängigkeit).
  * **Audio-Playback:** `cpal` oder `rodio` für latenzarme Wiedergabe, Seeking und Looping.
  * **Audio-Analyse / DSP:** `rustfft` (Spektralanalyse), `aubio-rs` oder eigene Onset-/BPM-Detection-Algorithmen.
  * **Lokale ML-Inferenz (Strukturanalyse):** `ort` (ONNX Runtime für Rust) zum Ausführen kompakter, vortrainierter Musik-Analyse-Modelle direkt lokal ohne Python-Installation.
  * **Phonetik & Wörterbücher:** Lokale SQLite-Datenbank (`rusqlite`) mit phonetischen Lexika (z. B. CMUdict für Englisch, Wiktionary-IPA / eSpeak-NG-Daten für Deutsch).
  * **HTTP / KI-APIs:** `reqwest` für sichere API-Anfragen an KI-Anbieter (API-Keys werden sicher im OS-Keychain via `keyring` gespeichert).
* **Frontend (TypeScript – neueste Version):**
  * **UI-Framework:** React 19+ mit Vite (sehr gute Unterstützung durch KI-Coding-Assistenten).
  * **Styling:** Tailwind CSS + `shadcn/ui` (modernes, sauberes Dark-Mode-Design, ideal für Audio-Software).
  * **State Management:** Zustand (`zustand`) für performante Synchronisation zwischen Audio-Zeitstempel und Editor.
  * **i18n:** `i18next` & `react-i18next` mit JSON-Sprachdateien (`de.json`, `en.json`).
  * **Waveform-Rendering:** HTML5 Canvas / WebGL (oder `wavesurfer.js` mit benutzerdefinierten Regionen für Hook/Verse/Bridge).

---

## 4. Distribution, Portabilität & Auto-Updates

### 4.1 Fest installierte vs. Portable Version
* **Installierte Version:**
  * Windows: `.msi` / `.exe` (NSIS Installer)
  * macOS: `.dmg`
  * Linux: `.AppImage`, `.deb`
  * Speichert Einstellungen und Datenbanken im Standard-AppData-Verzeichnis des Betriebssystems.
* **Portable Version:**
  * Auslieferung als `.zip`-Archiv.
  * **Portable-Mode-Erkennung:** Beim Start prüft das Rust-Backend, ob eine Marker-Datei (z. B. `portable.flag` oder ein `data/`-Ordner) direkt neben der ausführbaren Datei existiert. Falls ja, werden alle Einstellungen, Projekt-Caches und API-Konfigurationen ausschließlich lokal in diesem Ordner gespeichert.

### 4.2 GitHub Releases & In-App-Updater
* **CI/CD Pipeline:** GitHub Actions (`tauri-action`) baut bei jedem neuen Git-Tag (z. B. `v0.1.0`) automatisch die Installer und portablen Archive für Windows, macOS und Linux und veröffentlicht sie als GitHub Release.
* **Auto-Updater:** Nutzung des offiziellen `tauri-plugin-updater`.
  * Prüft beim Start (oder manuell in den Einstellungen) gegen die GitHub Releases API (`latest.json`).
  * Zeigt ein Benachrichtigungs-Banner in der UI inkl. **Changelog** (Release Notes direkt von GitHub).
  * Ermöglicht Ein-Klick-Update (bei installierter Version) bzw. direkten Download-Link zum neuen ZIP-Archiv (bei portabler Version).

---

## 5. Vorgeschlagene Projektstruktur (Repository)

```text
LWH/
├── .github/
│   └── workflows/
│       └── release.yml          # Automatisierter Build & GitHub Release
├── src/                         # TypeScript / React Frontend
│   ├── components/
│   │   ├── AudioPlayer/         # Transport-Controls, Waveform, Loop
│   │   ├── Editor/              # Lyrics-Editor, Silbenzähler, Reim-Highlighter
│   │   ├── KaraokePreview/      # Synchronisierte Vorschau
│   │   ├── AiAssistant/         # KI-Vorschläge & API-Einstellungen
│   │   └── Updater/             # Update-Dialog & Changelog
│   ├── i18n/
│   │   ├── de.json              # Deutsche Übersetzungen
│   │   └── en.json              # Englische Übersetzungen
│   ├── store/                   # State Management (Projekt, Playback, UI)
│   └── App.tsx
├── src-tauri/                   # Rust Backend
│   ├── src/
│   │   ├── audio/               # Symphonia Dekodierung & Playback
│   │   ├── analysis/            # BPM, Beat-Grid, Struktur-Erkennung (ONNX/DSP)
│   │   ├── phonetics/           # Silbenzählung, Reim-Engine, Wörterbuch
│   │   ├── ai/                  # API-Client (OpenAI, Gemini, Ollama)
│   │   ├── storage/             # Projektdateien (.lwh) & Portable-Mode-Logik
│   │   └── main.rs
│   ├── Cargo.toml
│   └── tauri.conf.json
└── README.md
```

---

## 6. Entwicklungs-Roadmap (Anleitung für die KI-Umsetzung)

Damit eine KI dieses Projekt sauber, wartbar und fehlerfrei erstellen kann, sollte die Entwicklung in **klare, abgeschlossene Meilensteine** unterteilt werden:

### Phase 1: Grundgerüst & Audio-Playback (MVP)
1. Tauri v2 Projekt mit React, TypeScript, Tailwind CSS und `i18next` (DE/EN) aufsetzen.
2. Rust-Backend mit `symphonia` und `rodio`/`cpal` implementieren: Audiodateien laden, Wellenform-Peaks ans Frontend senden, Play/Pause/Seek ermöglichen.
3. Grundlegende UI mit Dark-Mode-Layout (Waveform oben, Editor links, Vorschau rechts).

### Phase 2: Audio-Analyse & Timeline
1. BPM- und Beat-Grid-Erkennung in Rust integrieren.
2. Sektions-Erkennung (Energie-/Spektralanalyse oder ONNX-Modell) implementieren.
3. Interaktive Marker auf der Waveform erstellen (Hinzufügen, Verschieben, Umbenennen von Intro, Verse, Hook, Bridge).

### Phase 3: Lyrics-Editor & Karaoke-Preview
1. Editor mit Sektions-Zuordnung und Zeitstempel-Verknüpfung bauen.
2. Echtzeit-Karaoke-Preview implementieren, die synchron zum Audio-Timestamp mitläuft.
3. Speichern/Laden von `.lwh`-Projekten und `.lrc`/`.txt`-Export hinzufügen.

### Phase 4: Phonetik, Reime & KI-Integration
1. Lokale Silbenzählung und Phonetik-Datenbank (DE/EN) einbinden.
2. Reim-Highlighting im Editor umsetzen.
3. Modulare KI-Schnittstelle (API-Key-Verwaltung + Prompt-Templates für Wort-/Zeilenvorschläge) integrieren.

### Phase 5: Packaging, Portable Mode & GitHub Releases
1. Portable-Mode-Erkennung im Rust-Backend einbauen.
2. `tauri-plugin-updater` konfigurieren und Update-UI inkl. Changelog bauen.
3. GitHub Actions Workflow für automatische Multi-Plattform-Releases einrichten.