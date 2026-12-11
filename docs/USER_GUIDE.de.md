# LWH – Benutzeranleitung

LWH hilft dir, Songtexte auf einen Beat zu schreiben: Tempo, Takt-Raster und
Struktur werden automatisch erkannt, du schreibst Zeile für Zeile im Takt,
siehst Reime und Silben, hörst dir alles im Karaoke-Modus an und nimmst deine
Stimme als Referenz auf. Diese Anleitung führt durch alle Bereiche.

## Erste Schritte

1. **Beat importieren…** – Klicke auf „Beat importieren…“ auf dem
   Willkommensbildschirm oder ziehe eine Audiodatei in das Fenster.
   Unterstützt werden u. a. MP3, WAV, FLAC, AAC/M4A, OGG und Opus. Die
   Originaldatei wird nie verändert.
2. LWH analysiert den Beat (Tempo, Taktart, Songstruktur) und zeigt danach die
   Arbeitsfläche: Wellenform oben, links die Struktur, in der Mitte dein
   Textblatt, rechts der Inspektor.
3. **Schreibe in die Sektionen.** Im Editor ist jede Zeile ein Takt,
   standardmäßig. Beginne in der ersten Strophe oder springe in eine Hook.

Tipp: LWH braucht keine Internetverbindung. Tempo- und Struktur-Erkennung,
Reime, Silben und Export laufen vollständig auf deinem Rechner.

## Tempo und Takt-Raster korrigieren

Manchmal liegt die Erkennung daneben (z. B. doppelte oder halbe BPM). So
korrigierst du das Raster:

- **BPM verdoppeln/halieren:** Öffne den Raster-Chip in der Werkzeugleiste
  („92 BPM · 4/4“) und wähle ×2 oder ÷2, oder tippe das Tempo mit
  **Tap-Tempo** (Taste **T**) im Takt mit.
- **Phase verschieben:** Im Raster-Popover kannst du den ersten Schlag
  vor- oder zurückschieben, bis die Taktlinien auf den Beats sitzen.
- **Taktart ändern:** 2/4, 3/4, 4/4, 6/8 u. a. wählst du im selben Popover.
- **Tempo-Wechsel (Tempo-Map):** Wenn der Song unterwegs das Tempo wechselt,
  erkennt LWH Segmente mit eigenem BPM. Segment anklicken, um es zu bearbeiten.
- **Sperren:** Das Schloss im Raster-Popover schützt ein gutes Raster vor
  versehentlichem Überschreiben.
- **Erneut analysieren:** „Erneut analysieren…“ erkennt Raster und Struktur
  neu – nur nach Bestätigung, damit nichts verloren geht.

Alles ist mit Rückgängig (Strg+Z) wiederherstellbar. Das Metronom (Taste
**K**) und der Einzähler helfen dir beim Prüfen: Aktiviere sie in der
Transportleiste und höre, ob Klick und Beat zusammenpassen.

## Songstruktur

Die linke Seitenleiste zeigt die Sektionen (Intro, Strophe, Pre-Chorus, Hook,
Bridge, Drop, Outro) als lückenlose Abfolge. Die Timeline oben färbt dieselben
Abschnitte ein.

- **Umbenennen:** Doppelklick auf eine Sektion oder Taste **F2** in der
  Seitenleiste bzw. im Editor-Kopf. Enter bestätigt, Esc bricht ab.
- **Teilen / Zusammenführen / Einfügen / Löschen:** Rechtsklick auf eine
  Sektion oder die Sektionsaktionen im Menü „Struktur“. Gelöschter Text wandert
  zu den verwaisten Texten unter der Seitenleiste – von dort kannst du ihn
  zurückverschieben oder verwerfen.
- **Vorige/Nächste Sektion:** Strg+Alt+Pfeil hoch/runter (macOS: ⌘⌥Pfeil).
- **Sektionstypen anpassen:** In Einstellungen → Editor kannst du Namen, Farbe
  und Takte pro Zeile für jeden Typ ändern (z. B. „Refrain“ statt „Hook“).
  Das gilt für neue Sektionen; bestehende Projekte behalten ihre Namen.

Die Struktur lasse sich jederzeit neu erkennen („Erneut analysieren…“ im
Struktur-Menü). Die Erkennung ist eine Empfehlung – passe sie von Hand an.

## Schreiben: Editor, Silben, Flow und Reime

Der Editor ist ein Lyric-Sheet: Eine Zeile entspricht einem Takt (½, 1 oder 2
Takte je Zeile stellst du pro Sektion im Sektionsmenü ein). Eine Leerzeile ist
ein Pausentakt – also einfach Enter drücken und weiteratmen.

- **Silben und Flow:** Rechts neben jeder Zeile stehen Silbenzahl und ein
  Flow-Balken. Zeilen, die zu viele Silben pro Sekunde haben, werden markiert.
  Das Flow-Ziel (z. B. „Normal ≈ 3/Schlag“) wählst du über der Editorleiste;
  es dient als Orientierung, nicht als Zwang.
- **Suchen & Ersetzen:** Strg+F (Ersetzen: Strg+H). Pfeil hoch/runter am
  Sektionsrand wechselt in die Nachbarsektion.
- **Reime als Textmarker:** End- und Binnenreime leuchten farbig, mit
  Schema-Buchstaben (A, B, C …) am Zeilenrand. Über den Editor-Umschaltern
  stellst du ein: Aus, nur Endreime, alle Reime, nur Vokale. Taste
  **Strg+Umschalt+R** wechselt den Modus durch.
- **Reime-Tab:** Zeigt Gruppen deiner Zeilen und schlägt passende Wörter vor
  (offline, Deutsch und Englisch). Klicke ein Wort an, um es in die Zeile zu
  übernehmen. Angepinnte Zeilen bleiben oben sichtbar.
- **Wortdetails:** F2 auf einem Wort zeigt Aussprache (IPA), Silbentrennung
  und Reimschlüssel. Eigene Aussprachen pflegst du im Wörterbuch in den
  Einstellungen – sie gehen allen Regeln vor.
- **Song-Infos:** Titel, Künstler, Stimmung, Themen und Stichwörter hinter dem
  Projekttitel in der Werkzeugleiste. Sie helfen dir (und der KI) beim
  Schreiben, gehören aber nicht zum Export-Text.
- **Notizen:** Das Notizfeld in der Seitenleiste ist dein Ideenblocker. Am
  Zeilenanfang mit `[` markierte Stichpunkte werden nicht mitgezählt.

Die **Songsprache** (Deutsch oder Englisch) stellst du im Song-Info-Popover
ein. Sie steuert Silben, Reime und Synonyme – unabhängig von der
Oberflächensprache.

## Karaoke-Vorschau und Bühnenfenster

- **Vorschau-Tab:** Zeigt den Text groß zum laufenden Beat, mit Wort-Wipe
  (das gesungene Wort füllt sich). Ideal zum Singen und Prüfen des Flows.
  Ein Fortschrittsbalken zeigt die Position im Song; ein Klick auf eine
  Zeile springt zur Zeile.
- **Bühnenfenster:** Umschalt+Strg+K (macOS: ⇧⌘K) öffnet ein immer dunkles
  Fenster für den zweiten Bildschirm in der Booth. Es folgt der Wiedergabe
  und zeigt Einzähler und große Zeilen. Seine Steuerleiste hat „Zum
  Liedanfang“ (auch Taste **Pos1**), „Vorherige Zeile“ und „Nächste Zeile“
  (auch **←** / **→**) – so lässt sich die Anzeige vom Bühnenfenster aus
  steuern.
- **Karaoke-Video exportieren:** Der Video-Button in der Vorschau rendert
  den ganzen Song als MP4 (H.264-Bild, Ton als AAC mit bis zu 320 kbit/s –
  unter Windows ist der System-Encoder bei 192 kbit/s gedeckelt, was der
  Dialog anzeigt). Auflösung (360p–1080p) und Bildrate (24–60 fps) wählst du im
  Dialog; der Zielordner ist standardmäßig der in den Einstellungen
  hinterlegte Standardordner – ohne einen solchen der Ordner der
  Projektdatei – und lässt sich für jeden Export ändern (die Wahl wird
  zum neuen Standard). Dafür muss der Beat geladen sein; auf Systemen
  ohne H.264-Encoder (WebCodecs) erklärt der Dialog das.
- **Zeilenzeiten aufnehmen:** Aktiviere „Timing aufnehmen“ und tippe bei
  jeder Zeile **J** genau dann, wenn die Zeile beginnt. LWH setzt den
  Zeilenstart – danach kannst du im Karaoke-Modus prüfen und von Hand
  nachschieben.
- **Tap-to-Sync:** Im Vorschau-Tab kannst du Zeilenstarts auch von Hand
  verschieben. Die Zeiten sind monoton: Eine Zeile kann nicht vor die
  vorige rutschen.

## Stimme aufnehmen (Scratch-Takes)

Im Tab „Aufnahmen“ nimmst du deine Stimme über den Beat auf (Taste **R**,
außerhalb von Textfeldern):

1. Wähle das Mikrofon und warte, bis der Pegel ausschlägt.
2. Starte die Aufnahme – sie kann im Loop laufen. Der Take wird als WAV
   neben deinem Projekt gespeichert (`<Projekt>.takes/`), nie in der `.lwh`.
3. Im Mixer stellst du Lautstärke, Stummschalten und Solo ein; Takes lassen
   sich umbenennen und löschen. Die Timeline zeigt eine Spur je Take mit
   Wellenform.

LWH gleicht die Eingabelatenz automatisch aus. Prüfe die Ausrichtung beim
ersten Take mit dem Beat – ein paar Millisekunden daneben sind normal, ab
etwa 10 ms lohnt ein Blick in die Mikrofon-Einstellungen des Systems.

## KI-Assistent (optional, eigener Schlüssel)

Der KI-Tab schlägt nächste Zeilen, Vervollständigungen, Umschreibungen und
Reime im Kontext vor. Er ist **standardmäßig aus** und nur mit deinem eigenen
API-Schlüssel aktiv. Ohne KI ist LWH vollständig nutzbar.

**Einrichten:**

1. Öffne Einstellungen → KI, aktiviere die KI und lege einen Anbieter an
   (Vorlagen für OpenAI, Anthropic, Google Gemini, Z.ai, Experiential Labs,
   Muse (Meta), Ollama lokal oder einen anderen OpenAI-kompatiblen Dienst).
2. Trage deinen **API-Schlüssel** ein und prüfe die Verbindung. Der Schlüssel
   liegt im Schlüsselbund des Betriebssystems – die Oberfläche sieht ihn nie.
   In der portablen Version kannst du ihn stattdessen unverschlüsselt neben
   LWH speichern (Warnhinweis in den Einstellungen); er wandert dann mit dem
   Ordner mit.
3. Wähle ein Modell aus der Liste oder tippe es ein und bestimme den
   Standard-Anbieter.

**Datenschutz:** Beim Generieren werden ausschließlich Song-Kontext und deine
Anfrage an den gewählten Anbieter gesendet (Zeilen davor, Reimschema, Silben-
und Taktdaten). Es gibt keine Telemetrie und keine weiteren Netzverbindungen
für KI. Das steht auch im KI-Tab („Gesendet werden …“). Ohne deine Aktion
(Klick oder Strg+J) verlässt nichts den Rechner; Vorschläge werden nie
automatisch eingefügt – du nimmst sie per Klick oder Enter in den Text.

Die Vorschläge kennen den Kontext: Takte, Silben, Betonung und Reimschema der
Zeilen davor – der Reimpartner einer Zeile wird erkannt, und das Silbenziel
ist ein Bereich mit Toleranz, keine starre Zahl. Das Badge an jedem Vorschlag
zeigt, ob das Silbenziel getroffen wurde.

## Präzise Analyse (optional)

Die eingebaute DSP-Analyse ist gut – für manche Beats liefert das optionale
_Beat This!_-Modell (ein neuronales Netz) genauere Beats. In Einstellungen →
Audio kannst du es aktivieren und ein Modell herunterladen (Prüfsumme wird
geprüft, Internet nötig, nur auf Klick). Die Modelle liegen unter
`data/user/models` und können jederzeit entfernt werden. Ohne Modell oder bei
jedem Fehler fällt LWH automatisch auf die eingebaute Analyse zurück – es
geht nichts verloren. Das kleine Modell (small0) ist schneller, das große
(final0) genauer.

## Exportieren

Über „Exportieren…“ (Umschalt+Strg+E) in der Werkzeugleiste:

- **TXT / Markdown:** der reine Text, Sektionen mit Überschriften.
- **LRC:** synchronisierte Zeilen mit Zeitstempeln – in vielen Playern
  direkt abspielbar. Für LRC brauchst du ein Raster und gesetzte
  Zeilenzeiten (Timing aufnehmen oder Karaoke-Preview prüfen).
- **PDF:** ein sauber gesetztes Textblatt (lokal erzeugt, Schrift eingebettet).
- **Als Paket exportieren…:** eine `.lwhz`-Datei mit Audio und Takes zum
  Weitergeben. Die `.lwh` allein ist reiner Text (JSON) und reicht für Text
  plus Raster.

Speichern geht mit Strg+S; LWH sichert Entwürfe automatisch und bietet dir
die Wiederherstellung nach einem Absturz an, statt still zu überschreiben.

## Projekte speichern und öffnen

- **Speichern / Speichern unter…** (Strg+S / Umschalt+Strg+S) schreibt die
  `.lwh`-Datei; „Zuletzt geöffnet“ findest du auf dem Willkommensbildschirm.
- Fehlt die Audiodatei (z. B. nach dem Verschieben), fragt LWH, ob du sie an
  einem anderen Ort suchen willst – der Text bleibt erhalten.
- **Neues Projekt** (Strg+N) startet ohne Beat mit einem leeren Blatt.

## Portabel nutzen (ohne Installation)

Die portable ZIP enthält LWH ohne Installer. Entpacke sie in einen beliebigen
Ordner (z. B. auf einen USB-Stick) und starte `lwh.exe`. Liegt neben der Exe
eine `portable.flag`, speichert LWH alles (Einstellungen, Cache, Modelle,
Wiederherstellungen) in `data/` im selben Ordner – sonst in den üblichen
Systemordnern. Wichtig: Wenn du die portable KI-Schlüsselspeicherung aktiv
hast, liegt `data/user/ai-keys.json` **unverschlüsselt** im Ordner. Gib den
Ordner dann nicht leichtfertig weiter.

## Updates

LWH prüft nach dem Start (einige Sekunden später) still, ob eine neue Version
vorliegt – abschaltbar in Einstellungen → Updates. Ist ein Update verfügbar,
erscheint ein Hinweis unter der Werkzeugleiste:

- **Änderungen ansehen** – alle Neuerungen seit deiner Version.
- **Jetzt aktualisieren** – lädt das Update herunter (mit Fortschritt),
  prüft die Signatur und installiert es nach dem Speichern deiner Arbeit.
  Ohne passende Signatur wird nichts installiert. Danach startet LWH neu.
- **Später** – schließt den Hinweis für diese Version.

In der portablen Version wird stattdessen die neue ZIP heruntergeladen
(Link öffnet sich im Browser). Manuell prüfst du jederzeit über
„Nach Updates suchen…“ im Hilfe-Menü oder in Einstellungen → Updates.
„Über LWH“ (App-Menü bzw. Hilfe) zeigt Version, Speicherort und alle
Lizenzen der Drittanbieter.

## Tastaturkürzel (Übersicht)

Die vollständige, durchsuchbare Liste steht in der App unter Hilfe →
Tastenkürzel (Strg+/; macOS: ⌘/). Die wichtigsten:

| Aktion                        | Windows/Linux             | macOS             |
| ----------------------------- | ------------------------- | ----------------- |
| Beat importieren              | Strg+Umschalt+I           | ⇧⌘I               |
| Speichern / Sichern           | Strg+S                    | ⌘S                |
| Exportieren                   | Strg+Umschalt+E           | ⇧⌘E               |
| Einstellungen                 | Strg+,                    | ⌘,                |
| Abspielen/Pause               | Leertaste oder Strg+Enter | Leertaste oder ⌘↩ |
| Loop                          | Strg+L                    | ⌘L                |
| Metronom                      | K                         | K                 |
| Tap-Tempo                     | T                         | T                 |
| Aufnahme                      | R                         | R                 |
| Bühnenfenster                 | Strg+Umschalt+K           | ⇧⌘K               |
| Nächste Zeile (KI)            | Strg+J                    | ⌘J                |
| Wortdetails                   | F2                        | F2                |
| Timing aufnehmen: Zeilenstart | J                         | J                 |

Außerdem: Pfeiltasten auf der Timeline (±1 s, mit Umschalt ±5 s),
Bild hoch/runter (±10 s), Pos1/Ende, I/O setzen Loop-Anfang/-Ende,
Alt+Pfeil links/rechts für Takt zurück/vor.

## Barrierefreiheit

LWH ist vollständig per Tastatur bedienbar; der Fokus ist immer sichtbar.
Fortschritt und Status werden per Live-Regionen angesagt (Import, Analysen,
KI-Status, Modell-Download, Update-Hinweis). Die Oberflächengröße stellst du
in Einstellungen → Allgemein auf 100–200 % – alles bleibt bedienbar.
Erscheinungsbild folgt dem System (hell/dunkel); „Bewegung reduzieren“ und
„höherer Kontrast“ des Systems werden respektiert. Die Textgröße der Lyrics
stellst du in Einstellungen → Editor ein (14–32 px).

## Fehlersuche

- **Kein Ton / falsches Gerät:** Einstellungen → Audio, Ausgabe- und
  Eingabegerät wählen. Bei Geräteverlust pausiert die Wiedergabe mit Hinweis.
- **Mikrofon blockiert:** Betriebssystem-Erlaubnis für LWH prüfen; der
  Aufnahmen-Tab zeigt die Meldung mit Lösungsweg.
- **Analyse daneben:** Raster von Hand korrigieren (oben) oder die präzise
  Analyse aktivieren.
- **KI schlägt fehl:** Verbindungstest in Einstellungen → KI. Häufige Gründe:
  ungültiger Schlüssel, unbekanntes Modell, kein Netz. Die Meldung nennt den
  Grund; die App bleibt ohne KI voll nutzbar.
- **Protokolle:** Hilfe → „Protokollordner öffnen“.

Viel Spaß beim Schreiben – und denk dran: Die beste Zeile ist die, die du
laut gesungen hast.
