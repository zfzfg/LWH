# App-Icon (S15)

Motiv: die Wellenform eines Beats, die in einen Text-Cursor in Textmarker-Gelb
übergeht – „Lyrics direkt auf den Beat schreiben“. Hintergrund in der
Königsblau-Tinte (`ink`, Plan §3.1). Kein Text, keine UI-Kopie, klare Kanten.

| Datei            | Zweck                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- |
| `icon.svg`       | Windows/Linux (fast randlos, Radius 200 px) – Quelle für alle PNG/ICO und `src/assets/app-icon.svg` („Über LWH“) |
| `icon-macos.svg` | macOS: 824-px-Kachel mit Apple-Vorlagenrand (100 px), Quelle für `icon.icns`                                     |

Neu erzeugen (beide SVG sind UTF-8):

```sh
pnpm tauri icon design/icon/icon.svg -o <tmp>/win
pnpm tauri icon design/icon/icon-macos.svg -o <tmp>/mac
# PNG/ICO aus <tmp>/win und icon.icns aus <tmp>/mac nach src-tauri/icons/ kopieren
cp design/icon/icon.svg src/assets/app-icon.svg
```
