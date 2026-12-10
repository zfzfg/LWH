# Drittanbieter-Hinweise

LWH bündelt die folgenden Daten und Schriften. Software-Abhängigkeiten (npm, Cargo) werden in S15 vollständig ergänzt (`cargo about`, `pnpm licenses list`).

## Schriften

| Schrift                                                  | Version                                                            | Lizenz                    | Quelle                                                           | Abgerufen  | Lizenztext                                                                    |
| -------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------- | ---------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------- |
| Atkinson Hyperlegible Next (variabel, latin + latin-ext) | Fontsource `@fontsource-variable/atkinson-hyperlegible-next` 5.3.1 | SIL Open Font License 1.1 | <https://github.com/googlefonts/atkinson-hyperlegible-next>      | 2026-12-09 | [OFL-AtkinsonHyperlegibleNext.txt](licenses/OFL-AtkinsonHyperlegibleNext.txt) |
| Atkinson Hyperlegible Next (TTF, Regular + SemiBold)     | Upstream `main` (`fonts/ttf/`)                                     | SIL Open Font License 1.1 | <https://github.com/googlefonts/atkinson-hyperlegible-next>      | 2026-12-10 | [OFL-AtkinsonHyperlegibleNext.txt](licenses/OFL-AtkinsonHyperlegibleNext.txt) |
| Atkinson Hyperlegible Mono (variabel, latin + latin-ext) | Fontsource `@fontsource-variable/atkinson-hyperlegible-mono` 5.3.1 | SIL Open Font License 1.1 | <https://github.com/googlefonts/atkinson-hyperlegible-next-mono> | 2026-12-09 | [OFL-AtkinsonHyperlegibleMono.txt](licenses/OFL-AtkinsonHyperlegibleMono.txt) |
| Atkinson Hyperlegible Mono (TTF, Regular)                | Upstream `main` (`fonts/ttf/`)                                     | SIL Open Font License 1.1 | <https://github.com/googlefonts/atkinson-hyperlegible-next-mono> | 2026-12-10 | [OFL-AtkinsonHyperlegibleMono.txt](licenses/OFL-AtkinsonHyperlegibleMono.txt) |

Die WOFF2-Schriften werden über die npm-Pakete eingebunden (`src/styles/index.css`) und von Vite ins App-Bundle kopiert – kein CDN. Für den PDF-Export (S09) werden die statischen TTF-Dateien unter `src/assets/fonts/` gebündelt.

Copyright 2020–2024 The Atkinson Hyperlegible Next Project Authors bzw. The Atkinson Hyperlegible Mono Project Authors (Braille Institute of America).

## Phonetik-Daten (S10)

Erzeugt mit `python tools/lexicon/build.py` aus festen Commits (reproduzierbar, `--check` prüft die eingecheckten Dateien) nach `crates/lwh-core/data/phonetics/` und zur Build-Zeit in `lwh-core` eingebettet.

| Daten                                                                | Datei(en)                          | Lizenz                                                         | Quelle (Commit)                                             | Abgerufen  | Lizenztext                                                                  |
| -------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------- | ---------- | --------------------------------------------------------------------------- |
| CMU Pronouncing Dictionary (erste Aussprache je Wort)                | `en_cmudict.tsv`                   | BSD-artig (2 Klauseln, Carnegie Mellon University)             | <https://github.com/cmusphinx/cmudict> (`74790861`)         | 2026-12-10 | [BSD-CMUdict.txt](licenses/BSD-CMUdict.txt)                                 |
| FrequencyWords (OpenSubtitles 2018), Wortlisten EN/DE ohne Zählwerte | `en_freq.txt`, `de_freq.txt`       | CC BY-SA 4.0 (abgeleitete Datendateien unter derselben Lizenz) | <https://github.com/hermitdave/FrequencyWords> (`525f9b56`) | 2026-12-10 | [CC-BY-SA-4.0-FrequencyWords.txt](licenses/CC-BY-SA-4.0-FrequencyWords.txt) |
| Trennmuster Deutsch, reformierte Rechtschreibung (hyph-de-1996)      | `hyph_de_1996.pat`                 | MIT                                                            | <https://github.com/hyphenation/tex-hyphen> (`5684c0f5`)    | 2026-12-10 | [MIT-hyph-de-1996.txt](licenses/MIT-hyph-de-1996.txt)                       |
| Trennmuster Amerikanisches Englisch (hyph-en-us)                     | `hyph_en_us.pat`, `hyph_en_us.hyp` | freie Weitergabe mit Hinweis (Gerard D.C. Kuiken)              | <https://github.com/hyphenation/tex-hyphen> (`5684c0f5`)    | 2026-12-10 | [Notice-hyph-en-us.txt](licenses/Notice-hyph-en-us.txt)                     |

`de_lexicon.tsv` (deutsche Lehnwörter und Ausnahmen) ist eigene LWH-Datenarbeit und keine Drittanbieter-Quelle. Keine GPL-Daten (D15).

## Synonym-Daten (S11)

Erzeugt mit `python tools/lexicon/build.py` aus festen Commits (reproduzierbar, `--check` prüft die eingecheckten Dateien).

| Daten                                                                                                    | Datei(en)                                                                                    | Lizenz                                | Quelle (Commit)                                            | Abgerufen  | Lizenztext                                                                        |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------- |
| WordNet (Synsets → `word<TAB>Synonyme`, nur Häufigkeitswörter als Schlüssel)                             | `en_synonyms.tsv` (in `lwh-core` eingebettet)                                                | BSD-artig (Princeton WordNet License) | <https://github.com/nltk/nltk_data> (Mirror, `550b6625`)   | 2026-12-10 | [WordNet-LICENSE.txt](licenses/WordNet-LICENSE.txt)                               |
| Deutscher Thesaurus (OpenThesaurus-Ableitung über LibreOffice `th_de_DE_v2.dat`, Oberbegriffe gefiltert) | `src-tauri/resources/de_synonyms.tsv` (**separate, austauschbare Datei**, nicht eingebettet) | LGPL-2.1                              | <https://github.com/LibreOffice/dictionaries> (`79195b01`) | 2026-12-10 | LGPL-2.1 – die Datendatei liegt als Bundle-Ressource bei und ist ersetzbar (§4.5) |

## Rust-Abhängigkeiten (S12, Auswahl)

Vollständige Software-Abhängigkeiten folgen in S15 (`cargo about`). Die am 2026-12-10 neu hinzugekommenen Crates des KI-Assistenten:

| Paket          | Version | Lizenz            | Zweck                                       |
| -------------- | ------- | ----------------- | ------------------------------------------- |
| `reqwest`      | 0.12.28 | MIT OR Apache-2.0 | HTTPS-Streaming (rustls) zu KI-Anbietern    |
| `keyring`      | 3.6.3   | MIT OR Apache-2.0 | OS-Schlüsselbund für API-Schlüssel (BYOK)   |
| `futures-util` | 0.3.34  | MIT OR Apache-2.0 | SSE-Chunk-Stream (`StreamExt`)              |
| `tokio`        | 1.54.1  | MIT               | Zeitsteuerung (Retry-Backoff) im AI-Service |

## Präzise Analyse (S14, optional)

Nur in Builds mit dem Cargo-Feature `ml` enthalten (Standard-Builds enthalten keinen dieser Bestandteile außer `sha2`). Die Modelle werden **nicht** mit LWH ausgeliefert, sondern erst auf ausdrücklichen Wunsch des Nutzers heruntergeladen und vor der Installation per SHA-256 geprüft (`<Daten>/models/`, portabel unter `data/models/`).

| Bestandteil                                                                          | Version              | Lizenz                                                       | Quelle / Hinweis                                                                                                                                       |
| ------------------------------------------------------------------------------------ | -------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ort` (Rust-Bindung)                                                                 | 2.0.0-rc.15          | MIT OR Apache-2.0                                            | <https://github.com/pykeio/ort>                                                                                                                        |
| ONNX Runtime (statisch gelinkt über `ort-sys`, vorkompilierte Binärdateien von pyke) | 1.31                 | MIT (© Microsoft Corporation)                                | <https://github.com/microsoft/onnxruntime>                                                                                                             |
| `sha2`                                                                               | 0.10.9               | MIT OR Apache-2.0                                            | Prüfsumme der Modell-Downloads (auch in Standard-Builds)                                                                                               |
| _Beat This!_ `small0` / `final0` (Code und Gewichte)                                 | Upstream `b95c8ab0`  | MIT (© 2024 Institute of Computational Perception, JKU Linz) | F. Foscarin, J. Schlüter, G. Widmer: „Beat This! Accurate Beat Tracking Without DBN Postprocessing“, ISMIR 2024 · <https://github.com/CPJKU/beat_this> |
| ONNX-Export der Gewichte (FP32, Opset 17)                                            | HF-Commit `1677583e` | MIT                                                          | <https://huggingface.co/openmirlab/beat-this-onnx> · SHA-256 `small0` `74b5d843…5846d`, `final0` `44405c59…7981d`                                      |

Hinweis der _Beat This!_-Autoren (wörtlich): „Note that some of the training files are fully copyrighted or under limited Creative Commons licenses, and it is up to the user to assess whether this may impact their use case.“ LWH zeigt diesen Hinweis vor dem Download in den Einstellungen an.

Die Log-Mel-Vorverarbeitung (`crates/lwh-core/src/analysis/beat_this.rs`) ist eine eigene Rust-Implementierung der torchaudio-Parameter aus `beat_this/preprocessing.py`; das Referenz-Fixture erzeugt `tools/ml/make_frontend_fixture.py` mit PyTorch/torchaudio (BSD-3-Clause, nur Entwicklungswerkzeug, nicht ausgeliefert).
