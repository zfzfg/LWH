# Lexikon-Build (S10)

`build.py` lädt die Phonetik-Quellen aus festen Commits, normalisiert sie und schreibt sie nach `crates/lwh-core/data/phonetics/`. `lwh-core` bettet die Dateien zur Build-Zeit ein (`include_str!`) – zur Laufzeit gibt es keine Ressourcen- oder Datenbankdateien.

```sh
python tools/lexicon/build.py          # neu erzeugen (Netzwerk nötig)
python tools/lexicon/build.py --check  # eingecheckte Dateien gegen die Quellen prüfen
```

| Datei                          | Inhalt                                                                   | Quelle                              |
| ------------------------------ | ------------------------------------------------------------------------ | ----------------------------------- |
| `en_cmudict.tsv`               | Wort ⇥ ARPAbet (erste Aussprache), bytewise sortiert                     | CMUdict                             |
| `en_freq.txt`, `de_freq.txt`   | Wörter nach Häufigkeit (Rang = Zeilennummer)                             | FrequencyWords (OpenSubtitles 2018) |
| `hyph_*.pat`, `hyph_en_us.hyp` | Liang-Trennmuster und Ausnahmen                                          | hyph-utf8                           |
| `de_lexicon.tsv`               | deutsche Lehnwörter/Ausnahmen mit IPA (handgeschrieben, nicht generiert) | LWH                                 |

Lizenzen und Abrufdaten stehen in [`docs/THIRD_PARTY_NOTICES.md`](../../docs/THIRD_PARTY_NOTICES.md). Neue Quellen nur mit kompatibler Lizenz (keine GPL, §4.5).
