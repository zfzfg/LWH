# LWH veröffentlichen

Anleitung für den ersten (und jeden weiteren) Release. Alles, was etwas nach
außen schickt – Repository anlegen, pushen, Tag pushen, veröffentlichen –
machst **du** selbst; die Skripte arbeiten nur lokal.

## Überblick

1. Einmalig: GitHub-Repository `zfzfg/LWH` anlegen, Secrets setzen.
2. Je Release: `CHANGELOG.md` pflegen → `pnpm release:version x.y.z` → Tag pushen.
3. GitHub Actions baut Windows, macOS (Apple Silicon + Intel), Linux und die portable ZIP in einen **Entwurf**.
4. Entwurf prüfen → veröffentlichen → die installierten LWH-Versionen sehen das Update.

## 1. Einmalige Einrichtung

### Signaturschlüssel für Updates

Der Schlüssel wurde in S15 lokal erzeugt (ohne Passwort):

| Datei                                       | Inhalt                                         | Wohin                                                                   |
| ------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------- |
| `C:\Users\zfzfg\.tauri\lwh-updater.key`     | **privater** Schlüssel – signiert jedes Update | nur auf deinem Rechner + Sicherung; als GitHub-Secret                   |
| `C:\Users\zfzfg\.tauri\lwh-updater.key.pub` | öffentlicher Schlüssel                         | steht bereits in `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`) |

**Sichern:** Kopiere `lwh-updater.key` in deinen Passwort-Manager (als
Dateianhang oder Text) oder auf einen verschlüsselten Datenträger. Geht der
private Schlüssel verloren, können bereits installierte LWH-Versionen **keine**
Updates mehr annehmen – du müsstest dann einen neuen Schlüssel erzeugen und die
neue Version einmal von Hand installieren lassen. Der private Schlüssel kommt
**nie** ins Repository (`.gitignore` schließt `*.key` und `.tauri/` aus).

Neuer Schlüssel (nur falls nötig, z. B. mit Passwort):

```sh
pnpm tauri signer generate -w "%USERPROFILE%\.tauri\lwh-updater.key"
# Inhalt von lwh-updater.key.pub in tauri.conf.json → plugins.updater.pubkey eintragen
```

### Repository anlegen und pushen

```sh
gh auth login                      # falls noch nicht angemeldet
gh repo create LWH --private --source=. --remote=origin
git push -u origin main
```

`--private` ist ein sicherer Start. Für Auto-Updates muss das Repository
**öffentlich** sein (die App lädt `latest.json` und die Installer ohne
Anmeldung von GitHub). Umstellen: `gh repo edit zfzfg/LWH --visibility public --accept-visibility-change-consequences`.

Beim ersten Push läuft die CI (`.github/workflows/ci.yml`) zum ersten Mal auf
GitHub – dort werden auch macOS/Linux erstmals gebaut, wenn du sie über
„Run workflow“ mit „build_matrix“ startest. Fehler dort zuerst beheben.

### Secrets setzen

```sh
gh secret set TAURI_SIGNING_PRIVATE_KEY < "%USERPROFILE%\.tauri\lwh-updater.key"
# Nur bei einem Schlüssel MIT Passwort (GitHub erlaubt keine leeren Secrets;
# ohne dieses Secret ist das Passwort leer):
# gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD
```

(PowerShell: `Get-Content $env:USERPROFILE\.tauri\lwh-updater.key -Raw | gh secret set TAURI_SIGNING_PRIVATE_KEY`.)

Optional für macOS-Signatur und Notarisierung (ohne sie zeigt macOS beim
ersten Start „nicht verifizierter Entwickler“ – Rechtsklick › Öffnen):
`APPLE_CERTIFICATE` (Base64 der .p12), `APPLE_CERTIFICATE_PASSWORD`,
`APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (App-spezifisches
Passwort), `APPLE_TEAM_ID`. Windows-Codesignatur ist nicht eingerichtet:
SmartScreen warnt beim ersten Download („Weitere Informationen › Trotzdem
ausführen“), bis die Datei Reputation hat oder ein Zertifikat genutzt wird.

## 2. Release vorbereiten

1. Lokal alles grün: `pnpm check`, `pnpm test:ui`, vor wichtigen Releases `pnpm test:ai:live` (eigene Schlüssel, siehe Plan §2.6).
2. `CHANGELOG.md`: unter `## [Unreleased]` stehen die Änderungen (Neu / Geändert / Behoben / Sicherheit). Dieser Text wird zu den Release-Notes auf GitHub **und** im Update-Hinweis der App.
3. Drittanbieter-Liste aktualisieren, falls Abhängigkeiten dazukamen: `pnpm notices` (der Release-Workflow bricht sonst mit „stale“ ab).
4. Version setzen – eine Quelle (`package.json`), Cargo folgt automatisch:

   ```sh
   pnpm release:version 0.1.0
   ```

   Das Skript ändert `package.json`, `Cargo.toml`, `Cargo.lock` und `CHANGELOG.md` (`[Unreleased]` → `[0.1.0] - Datum`), committet `chore(release): v0.1.0` und legt den **lokalen** Tag `v0.1.0` an. `--no-git` ändert nur die Dateien.

## 3. Release bauen lassen

```sh
git push origin main v0.1.0
```

Der Tag startet `.github/workflows/release.yml`:

- prüft, dass Tag und `package.json` übereinstimmen, und legt einen **Entwurf** mit den Notes aus `CHANGELOG.md` an,
- baut je Plattform (Windows NSIS + MSI, macOS DMG + .app für Apple Silicon und Intel, Linux AppImage + deb) mit Signatur der Update-Pakete,
- lädt `latest.json` (Update-Manifest) hoch,
- packt die portable Windows-ZIP `LWH_0.1.0_windows_x64-portable.zip` (ohne `data/`, ohne Modelle) und lädt sie in denselben Entwurf.

Der Updater-Endpunkt zeigt automatisch auf das bauende Repository
(`scripts/release-config.mjs`), auch bei Forks.

## 4. Prüfen und veröffentlichen

1. GitHub › Releases › Entwurf öffnen. Erwartete Dateien: `*.exe` (NSIS), `*.msi`, `*.dmg` ×2, `*.app.tar.gz` ×2, `*.AppImage`, `*.deb`, die zugehörigen `*.sig`, `latest.json` und die portable ZIP.
2. Stichprobe: Installer auf Windows starten; portable ZIP in einen fremden Ordner entpacken, `lwh.exe` starten, prüfen, dass ein Ordner `data` daneben entsteht.
3. „Publish release“. Erst jetzt ist `releases/latest/download/latest.json` erreichbar.

## 5. Updater testen

- Eine **ältere** installierte Version starten (z. B. die vorherige Release-Version): einige Sekunden nach dem Start erscheint unter der Werkzeugleiste „LWH x.y.z ist verfügbar“. „Änderungen ansehen“ zeigt alle Versionen seit der installierten; „Jetzt aktualisieren“ speichert ungesicherte Projekte, lädt mit Fortschritt, prüft die Signatur, installiert und startet LWH neu.
- Hilfe › „Nach Updates suchen…“ meldet „LWH ist aktuell“, wenn nichts Neueres da ist.
- Portable: statt der Installation öffnet „ZIP herunterladen“ die neue ZIP im Browser.

### Lokaler Test ohne GitHub (Entwickler)

So wurde der Ablauf in S15 geprüft – mit einem selbst gehosteten
`latest.json` auf `localhost`, ohne etwas zu veröffentlichen:

1. Testkonfiguration (nicht committen), z. B. `%TEMP%\updater-test.json`:

   ```json
   {
     "plugins": {
       "updater": {
         "endpoints": ["http://127.0.0.1:8765/latest.json"],
         "dangerousInsecureTransportProtocol": true
       }
     }
   }
   ```

2. Alte Version bauen: `pnpm tauri build --config %TEMP%\updater-test.json --bundles nsis` und installieren.
3. Version anheben (`pnpm release:version 0.1.1 --no-git`), mit Signaturschlüssel bauen:
   `set TAURI_SIGNING_PRIVATE_KEY=<Inhalt von lwh-updater.key>` und `set TAURI_SIGNING_PRIVATE_KEY_PASSWORD=`, dann denselben Build-Befehl. Danach die Versionsänderung zurücknehmen (`git checkout -- package.json Cargo.toml Cargo.lock CHANGELOG.md`).
4. Neben die neue `*-setup.exe` + `.sig` ein `latest.json` legen (`version`, `notes`, `pub_date`, `platforms.windows-x86_64.{url,signature}`) und den Ordner ausliefern: `python -m http.server 8765 --bind 127.0.0.1`.
5. Die alte installierte Version starten → Banner → „Jetzt aktualisieren“.

Die Laufzeit-Prüfungen der App erlauben `http://` nur mit dieser ausdrücklichen
Testkonfiguration; ausgelieferte Builds akzeptieren nur HTTPS und nur
korrekt signierte Pakete.

## macOS: Mikrofon-Sandboxing

LWH nimmt Scratch-Takes über das Mikrofon auf. Dafür:

- `src-tauri/Info.plist` setzt `NSMicrophoneUsageDescription`; lokalisierte Texte liegen in `src-tauri/macos/{en,de}.lproj/InfoPlist.strings` und werden über `bundle.macOS.files` ins Bundle kopiert.
- `src-tauri/macos/Entitlements.plist` enthält `com.apple.security.device.audio-input`. Das ist nötig, sobald die App **signiert** wird (Hardened Runtime, Voraussetzung für Notarisierung): ohne die Berechtigung liefert macOS stumm Stille statt Audio. Unsignierte Builds brauchen sie nicht, schaden aber nicht.
- Die App ist nicht App-Store-sandboxed (`com.apple.security.app-sandbox` fehlt bewusst): Projekte und Audio liegen frei wählbar im Dateisystem.

Ob die Abfrage erscheint, lässt sich nur auf einem Mac prüfen (erste Aufnahme
› Systemdialog „LWH möchte auf das Mikrofon zugreifen“).

## Plattform-Hinweise

- **macOS:** mindestens macOS 13.4 (die eingebaute ONNX Runtime ist dafür gebaut). Der Intel-Build enthält **keine** präzise Analyse – es gibt keine fertige ONNX Runtime für Intel-Macs; die App zeigt die Option als nicht verfügbar und nutzt die normale Analyse.
- **Linux:** gebaut auf Ubuntu 24.04; AppImage/deb brauchen glibc ≥ 2.38 (Ubuntu 24.04+, Debian 13+, Fedora 39+).
- **Probelauf ohne Release:** GitHub › Actions › Release › „Run workflow“ baut und signiert alle Plattformen und legt die Pakete als Workflow-Artefakte ab, ohne einen Release anzulegen.

## Linux-Hinweise

- Schlüssel werden über den Secret Service (GNOME Keyring/KWallet) dauerhaft gespeichert; ohne laufenden Dienst bleiben sie nur bis zur Abmeldung im Kernel-Schlüsselring.
- AppImage: ausführbar machen (`chmod +x`) und starten. Portabel: Datei `portable.flag` neben das AppImage legen – dann speichert LWH in `data/` daneben.

## Checkliste

- [ ] `pnpm check` grün, `CHANGELOG.md` gepflegt, `pnpm notices` aktuell
- [ ] `pnpm release:version x.y.z`
- [ ] `git push origin main vx.y.z`
- [ ] Workflow grün, Entwurf vollständig (Dateiliste oben)
- [ ] Stichprobe Installer + portable ZIP
- [ ] Veröffentlicht; Update-Hinweis in der Vorversion gesehen
