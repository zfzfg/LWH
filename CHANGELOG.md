# Changelog

Alle nennenswerten Änderungen an LWH (Lyrics Write Helper). Format nach
[Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionen nach
[Semantic Versioning](https://semver.org/lang/de/). Der Abschnitt einer Version
wird beim Release zu den Release-Notes auf GitHub und im Update-Hinweis der App
(`scripts/changelog-notes.mjs`). Neue Einträge kommen unter „Unreleased“;
`pnpm release:version <x.y.z>` macht daraus die Version.

## [Unreleased]

## [1.1.1] - 2026-12-11

### Behoben / Verbessert

- **Karaoke:** Die Bühnen-Tastaturkürzel werden an den Schaltflächen sichtbar
  gemacht und feuern bei gehaltener Taste nicht mehrfach, der Video-Export
  gibt den Fokus beim Schließen an den Auslöser zurück, und nicht
  unterstützte Encoder melden jetzt, was zu versuchen ist (niedrigere
  Auflösung oder ein Gerät mit H.264/AAC-Encoder).
- **Grid & Timing:** Beat-Zeiten folgen jetzt der tatsächlichen Taktlänge an
  Tempoübergängen (Rust wie TypeScript), exakte Taktlinien liefern stabile
  Roundtrips statt je nach BPM einen Takt zu wenig, und ungültige
  BPM-Werte (0, NaN, unendlich) werden in beiden Implementierungen sauber
  abgelehnt beziehungsweise als leere Timing-Karte behandelt.
- **Phonetik:** Die deutsche G2P hält die Betonung bei æ/ø-artigen Buchstaben
  auf dem richtigen Nukleus, NFD-Text (z. B. „résumé“) wird nicht mehr in
  Wortfragmente zerlegt (Rust und TS-Port), und die TS-Silbenzählung nutzt
  die Alphabetic-Eigenschaft wie Rust, damit Vokalzeichen arabischer,
  hebräischer und indischer Wörter nicht mehr Wörter zerreißen.
- **Grid (Rust):** Exakte Takt- und Schlaglinien runden jetzt auch im
  Rust-Core auf sich selbst (Float-Epsilon wie im Frontend); Bar- und
  Beat-Index sowie Sektions-Spannen sättigen bei extremen Eingaben
  (z. B. unendlich, taktnahe u32-Werte) statt im Debug-Build zu panicken.
- **KI-Tab:** Vorschläge, die nicht eingefügt werden konnten (z. B. weil
  der Editor noch nicht bereit war oder kein Cursor gesetzt ist), zeigen
  jetzt eine erklärende Meldung, statt still nichts zu tun.
- **Einstellungen:** Tastatur- und Screenreader-Bedienung verbessert
  (Fokus bleibt nach Eingaben im Feld, Esc verwirft Entwürfe statt das
  Fenster zu schließen, Modellliste und Farbwahl per Pfeiltasten,
  erklärende Hinweise für wartende und deaktivierte Bedienelemente).
- **Raster-Invarianten:** Tempo-Segmente verlangen jetzt monoton steigende
  Startzeiten (Rust-Validierung und TS-Spiegel mit denselben Meldungen), die
  TS-Taktdauern spiegeln die Rust-Schutzgrenzen, und Grenzfälle (unendliche
  Eingaben, Taktnummern über u32::MAX, Tempo ∞) sättigen sauber oder bleiben
  im gültigen Segment, statt zu panicken oder zu früh zu springen.
- **Timeline:** Wellenform, Lineal und Take-Spuren passen sich jetzt an den
  Windows-Modus „Hoher Kontrast“ an und werden beim Umschalten live neu
  gezeichnet; der Karaoke-Export behält seine Bühnenfarben.
- **Finden:** Ganzwort-Grenzen berücksichtigen jetzt Unterstriche und
  kombinierende Zeichen, und das Umschalten von Groß-/Kleinschreibung oder
  Ganzwort behält den aktuellen Treffer bei oder wählt den nächsten.
- **Karaoke-Videoexport:** Steuerungen nur vor dem Rendern änderbar; die
  Encoder-Probe fällt auf die höchste unterstützte Auflösung zurück, statt
  bei fehlendem 720p ganz auszusperren. Die Probe läuft jetzt mit der
  gewählten Bildrate statt fest mit 30 fps, sodass die Auflösungsgrenze zur
  Bildrate passt und der Export nicht erst spät scheitert.
- **TS-Timing:** Ungültige Tempi und nicht-endliche Eingaben (NaN, ±unendlich)
  sättigen jetzt wie die Rust-Referenz an den i64-Grenzen statt NaN oder
  Infinity zu liefern; endliche Eingaben bleiben unverändert.
- **Grid-Validierung:** Die TS-Grid-Prüfung ist in alle Lade- und
  Konstruktionspfade verdrahtet — ungültige Grids beim Öffnen fallen auf
  „kein Grid“ zurück (mit Warnung im Log), ungültige Analyse-Ergebnisse
  werden abgelehnt statt angewendet, Mock- und Demo-Fixtures schlagen bei
  ungültigen Grids laut fehl.
- **Finden:** Die Suche ist kanonisch-äquivalenz-unempfindlich (vorzusammengesetzte
  Abfrage findet zerlegten Text und umgekehrt, auch Teilstringe wie „e“ vor
  einem kombinierenden Zeichen); Kompatibilitäts-Äquivalente wie ß/ss oder
  ﬁ/fi treffen weiterhin nicht.
- **Reime-Tab:** Reime und Synonyme laden jetzt unabhängig voneinander, ein
  Ladefehler ist per „Erneut“-Button wiederholbar, und leere
  Filtertreffer zeigen einen eigenen Hinweis mit Button zum
  Zurücksetzen der Filter statt „Keine Reime gefunden“.
- **Struktur-Sidebar:** Im leeren Zustand gibt es einen sichtbaren Button
  zur Strukturerkennung, ein fehlendes Raster wird erklärt, und die
  Sektionsliste unterstützt zusätzlich Home/End.
- **Wort-Popover:** Nach fehlgeschlagener Aussprache-Suche gibt es einen
  „Wiederholen“-Button; der Aussprachedialog öffnet erst nach
  erfolgreichem Laden, sodass sich keine leeren Einträge speichern lassen.
- **Wort-Popover:** Hat ein Wort keine Aussprache, zeigt das Popover jetzt
  „nicht gefunden“ statt endlos zu laden – und „Aussprache anpassen“ öffnet
  dann den Dialog zum Eintragen einer eigenen Aussprache, statt gesperrt zu
  bleiben.
- **Struktur-Sidebar:** Pfeiltasten- und Home/End-Navigation springen jetzt
  zur tatsächlich sichtbaren Zeile, auch während eine andere Zeile umbenannt
  wird (vorher um eine Zeile versetzt).
- **Startbildschirm:** Fehlende Projekte in der Liste der zuletzt
  geöffneten Projekte werden nicht mehr als öffnbarer Button gezeigt,
  sondern als ausgegraute Zeile mit „Fehlt“-Badge; bei mehreren
  Wiederherstellungs-Einträgen wird die Zahl der älteren Einträge angezeigt.
- **Timeline:** Sektions- und Take-Namen werden bei sehr schmalen Blöcken
  (z. B. bei 200 % UI-Skala) nicht mehr auf einen Buchstaben gekürzt, sondern
  ausgeblendet; der volle Name steht in der Block-Beschriftung und im
  Tooltip.
- **Einstellungen:** Schieberegler-Spur und Bildlaufleisten sind jetzt
  deutlich sichtbar statt kaum erkennbar; die Einstellungsbereiche behalten
  eine stabile Bildlaufleisten-Rinne, sodass nichts beim Scrollen springt.
- **Struktur-Sidebar:** Die Taktzahl steht jetzt in der Meta-Zeile unter dem
  Namen, damit lange Abschnittsnamen die volle erste Zeile für sich haben.
- **Startbildschirm:** Der Demo-Button wird jetzt als sichtbarer Button mit
  Rahmen und Hintergrund dargestellt statt als reiner Text.
- **Wort-Popover:** Das Popover klappt am rechten und unteren Fensterrand
  zum Wort hin auf, statt Editorzeilen zu verdecken.
- **Startbildschirm:** Zuletzt geöffnete Projekte lassen sich jetzt einzeln
  aus der Liste entfernen – auch Einträge mit fehlender Datei.
- **Einstellungen:** Hinweistexte sind jetzt mit den zugehörigen
  Steuerelementen verknüpft, sodass Screenreader sie beim Fokussieren
  mitlesen.
- **Wort-Popover:** Die Ausrichtung wird jetzt auch bei geöffnetem Popover
  an eine veränderte Fenstergröße angepasst.
- **Einstellungen:** Nach dem Abbrechen, Fertigstellen oder Entfernen eines
  ML-Modells bleibt der Tastaturfokus auf der Ersatz-Schaltfläche der Karte,
  und die Felder Basis-URL, Modell und API-Schlüssel der KI-Anbieter tragen
  jetzt den Anbieternamen im zugänglichen Namen, damit Screenreader-Nutzer
  sie unterscheiden können.
- **Wort-Popover:** Das Popover richtet seine Öffnungsseite jetzt an der
  gemessenen statt der geschätzten Inhaltshöhe aus.
- **Reime-Tab:** Reim- und Synonymzeilen haben jetzt einen Kopier-Button, der
  den Vorschlag in die Zwischenablage kopiert, ohne den Editor zu verändern.
- **Scrollen:** Die Bildlaufleisten-Rinne ist jetzt auch auf dem
  Startbildschirm, im Takes-Tab und in der KI-Vorschlagsliste reserviert,
  sodass Layouts beim Scrollen nicht springen.
- **Struktur-Sidebar:** Die Meta-Zeile der Sektionen bricht in der schmalen
  Sidebar sauber um, statt den Typ-Namen auf zwei Zeichen zu kürzen.
- **Buttons:** Schaltflächen im Ladezustand (`aria-disabled`) zeigen jetzt
  keine Hover- oder Press-Optik mehr, solange ihre Aktion noch läuft.
- **Einstellungen:** Die restlichen Anbieter-Steuerelemente (Name, Art,
  Temperatur, „Modelle laden“, „Verbindung testen“) tragen jetzt den
  Anbieternamen in ihrer Bezeichnung für Hilfstechnologien.
- **Wort-Popover:** Die gemessene Höhe enthält jetzt das Popover-Padding
  (24 px) — die Schwelle zum Nach-oben-Klappen ist korrekt.
- **KI-Tab:** Ein Vorschlag, der angeklickt wird, bevor der Editor bereit
  ist, bleibt vorgemerkt und wird eingefügt, sobald der Editor da ist,
  statt verloren zu gehen.
- **Export:** Optional „Silbenzahlen pro Zeile“ im TXT- und
  Markdown-Export: Jede nicht leere Textzeile erhält am Ende in Klammern
  ihre Silbenzahl (z. B. „First line in the rain (5)“).
- **Transport:** Die Pos1- und Ende-Taste springen zum Anfang
  beziehungsweise Ende der Audiospur, und die Transportleiste hat jetzt
  einen Button „Sektion loopen“ für die Schleife um die aktuelle Sektion.
- **Onboarding:** Kurze Erste-Hilfe-Tipps in den Tabs „Aufnahmen“ und
  „Reime“ erklären die Aufnahme über den Beat und die Reimvorschläge zum
  Wort unter dem Cursor; die Reimliste reserviert jetzt auch ihre
  Bildlaufleisten-Rinne.
- **Editor:** Zeilen lassen sich jetzt mit Alt+Pfeiltasten verschieben und
  mit Strg+D beziehungsweise Cmd+D duplizieren, auch über das Zeilenmenü
  (Umschalt+F10); zugehörige Takt-Overrides folgen ihren Zeilen.
- **Startbildschirm:** Alle Wiederherstellungs-Einträge werden nun einzeln
  angezeigt und lassen sich jeweils wiederherstellen oder verwerfen, statt
  nur des neuesten; die Schaltflächen nennen dabei das jeweilige Projekt.
- **Timeline:** Die Loop-Ränder lassen sich jetzt mit Bild-hoch und
  Bild-runter um 10 Sekunden verschieben; Screenreader-Tastaturhinweise an
  der Timeline und an beiden Loop-Rändern ergänzt.
- **KI-Tab:** Vorschläge lassen sich jetzt einzeln in die Zwischenablage
  kopieren, ohne sie einzufügen; doppelte Vorschläge erzeugen keine
  Schlüsselkollision mehr.
- **Projekt-Dialoge:** Die Dialoge zu ungespeicherten Änderungen,
  fehlender Audiodatei und geänderter Audiodatei sind gegen Doppelklicks
  und wiederholtes Drücken der Eingabetaste geschützt; jede Aktion läuft
  jetzt höchstens einmal, und Abbrechen ist während einer laufenden
  Suche gesperrt.
- **Tastenkürzel und Anleitung:** Die Kürzel-Übersicht findet jetzt auch
  über die Tasten selbst (z. B. „F11“ oder „Strg+Alt+I“), und die
  Anleitung bietet nach einem Ladefehler einen Erneut-Button, statt den
  Dialog schließen zu müssen.
- **Editor:** „Nicht zugeordnet“-Verwerfen-Schaltflächen tragen jetzt
  die Herkunftssektion im Namen, und der Fokus wandert nach einem
  Verwerfen zum nächsten Stück statt verloren zu gehen.
- **Import:** Scheitert der Beat-Import, erhält die Fehlerkarte jetzt
  den Fokus, sodass Tastaturnutzer direkt zu den
  Wiederherstellungs-Aktionen gelangen, statt von vorne durch die Seite
  zu tabben.
- **Editor:** Zeilen verschieben (Alt+Pfeiltasten) und duplizieren
  (Strg+D beziehungsweise Cmd+D) stehen jetzt auch in der
  Tastenkürzel-Übersicht und im Bearbeiten-Menü; das Zeilenmenü heißt
  jetzt neutral „Zeile N“ statt „Timing von Zeile N“.
- **Raster:** Schlägt die Tempo-Erkennung fehl, zeigt das Raster-Popover
  jetzt eine bleibende Fehlermeldung mit Erneut-Button, statt nur einen
  flüchtigen Hinweis, der beim Schließen des Popovers verloren geht.
- **Einstellungen:** Auch die Anbieter-Aktionen (Schlüssel speichern und
  entfernen, als Standard setzen, Anbieter entfernen) tragen jetzt den
  Anbieternamen in ihrer Bezeichnung für Hilfstechnologien, und der
  Hinweis zu den Sektionstypen ist mit dem ersten Steuerelement
  verknüpft.
- **Song-Info:** Escape verwirft einen ungespeicherten Entwurf in den
  Titelfeldern jetzt, statt ihn beim Wegklicken doch zu übernehmen;
  das Popover bleibt dabei geöffnet.

## [1.1.0] - 2026-12-11

### Neu

- **Karaoke-Video-Export (MP4):** Die Karaoke-Vorschau exportiert jetzt den
  ganzen Song als kleines, standardisiertes MP4-Video (H.264 + AAC mit
  bis zu 320 kbit/s – unter Windows deckelt der System-Encoder bei
  192 kbit/s) über den Button in der Vorschau.
  Auflösung (360p bis 1080p) und Bildrate (24–60 fps) sind wählbar, der
  Fortschritt wird angezeigt und der Export ist abbrechbar. Als Zielordner
  dient ein in den Einstellungen hinterlegbarer Standardordner (oder
  standardmäßig der Ordner der Projektdatei); im Exportdialog lässt sich
  der Ordner jederzeit ändern und wird dann als neuer Standard gespeichert.
- **Karaoke-Vorschau & Bühne:** Fortschrittsbalken unter der Kopfzeile,
  Klick auf eine Zeile in der Vorschau springt zur Zeile. Das abgelöste
  Bühnenfenster bekommt „Zum Liedanfang“ (auch per Home-Taste), „Vorherige
  Zeile“ und „Nächste Zeile“ direkt in seine Steuerleiste.

### Geändert

- **Einstellungen: KI-Anbieter und Fenster:** Die Basis-URL eines
  KI-Anbieters ist jetzt ein direktes Hauptfeld (nicht mehr unter
  „Erweitert“ versteckt). „Modelle laden“ sitzt am Modellfeld; die
  erkannten Modelle erscheinen als auswählbare Liste, ein noch nicht
  gespeicherter Schlüssel oder eine gerade geänderte URL werden vorher
  übernommen, und nach dem Speichern eines Schlüssels (bei eingeschalteter
  KI) bzw. nach einer URL-Änderung lädt LWH die Modelle automatisch neu.
  Das Einstellungsfenster ist frei vergrößer-, verkleiner- und
  maximierbar, startet größer und merkt sich Größe und Position; die
  Inhalte nutzen die Breite in einer zentrierten Spalte.
- **Plan archiviert:** Der Umsetzungsplan ist mit S16 vollständig
  abgeschlossen und wurde zusammen mit dem Softwarekonzept ins Archiv
  verschoben (`docs/archive/lwh_umsetzungsplan-v2.md` bzw.
  `lwh_konzept_architektur.md`; Plan v1 als `lwh_umsetzungsplan-v1.md`).
  Maßgeblich für weitere Arbeit sind `AGENTS.md` und
  `docs/ARCHITECTURE.md`. Die `README.md` wurde auf Englisch überarbeitet.

## [1.0.0] - 2026-12-10

Erste stabile Version – Abschlussprüfung (S16) über dem Stand von 0.1.0:
Barrierefreiheit, Robustheit, Leistung und Dokumentation nachgeschärft,
Version als 1.0.0 markiert.

### Neu

- **Hilfe in der App:** „LWH-Hilfe“ im Hilfe-Menü öffnet die vollständige
  Benutzeranleitung (Deutsch/Englisch) in einem Dialog – offline verfügbar,
  auch in der portablen Version (`docs/USER_GUIDE.de.md` / `.en.md`,
  `docs/ARCHITECTURE.md`).
- **Schnellerer Start:** Der Lyrics-Editor (CodeMirror) wird erst geöffnet,
  wenn ein Projekt offen ist; der Willkommensbildschirm lädt ihn nicht mehr.
- **Klare Meldungen bei Stille:** Eine Datei ohne erkennbare Musik meldet
  jetzt „Stille“ statt „beschädigt“; leere/abgeschnittene Dateien werden
  beim Import sauber abgelehnt statt als 0-Sekunden-Projekt zu öffnen.

### Behoben / Verbessert

- **Barrierefreiheit:** Analyse-Stufen (Raster, Struktur, Import) werden
  per Live-Region angesagt; das Import-Overlay hält den Fokus und gibt ihn
  danach zurück; KI-Vorschläge nennen ihr Silben-Urteil auch für
  Screenreader; Spinner und Fortschrittsbalken respektieren „Bewegung
  reduzieren“; Fokus bleibt in Windows-Hochkontrast sichtbar.
- **KI:** Größeres Ausgabebudget und ein einmaliger zweiter Versuch mit
  doppeltem Budget bei leeren (nur denkenden) Antworten – gegen die live
  beobachteten Reasoning-Ausfälle (S16: 52/52 Live-Checks grün).
- **Worst-Case-Demo:** Der Demo-Take wird nicht mehr als „Datei fehlt“
  angezeigt; RTL-Zeilen in den Worst-Case-Daten ergänzt.

### Sicherheit

- Unverändert: KI-, Modell- und Update-Anfragen nur aus dem Rust-Teil,
  Schlüssel nur im Schlüsselbund, Updates nur mit gültiger Signatur,
  keine Telemetrie.

## [0.1.0] - 2026-12-10

Erste veröffentlichte Version – zusammengefasst aus den Bauschritten S00–S15
(Details: `docs/archive/lwh_umsetzungsplan-v2.md`, `docs/archive/lwh_umsetzungsplan-v1.md`).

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
