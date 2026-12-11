# Drittanbieter-Hinweise

LWH selbst steht unter der MIT-Lizenz (`LICENSE`, © 2026 Collin Lerche (zfzfg)). LWH bündelt die folgenden Schriften, Daten und Bibliotheken anderer. Die Software-Abhängigkeiten unten sind vollständig und werden mit `pnpm notices` aus `Cargo.lock` und `node_modules` erzeugt (der Release-Workflow prüft mit `pnpm notices --check`, dass die Liste aktuell ist); die Lizenztexte aller Pakete liegen jedem Release als `THIRD_PARTY_LICENSES.txt` bei (Installer-Ressourcen und Portable-ZIP).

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

## Plattform-Bibliotheken (Hinweis)

- **OS-Schlüsselbund (`keyring`, D59, S15/B35):** Windows Credential Manager über `windows-sys` (MIT OR Apache-2.0), macOS-Schlüsselbund über `security-framework` (MIT OR Apache-2.0), Linux über `linux-keyutils` (MIT OR Apache-2.0) als Sitzungs-Cache plus Secret Service (persistenter Speicher, `dbus-secret-service`/`dbus`, MIT OR Apache-2.0; zur Laufzeit wird `libdbus-1` des Systems genutzt, LGPL/AFL – dynamisch gelinkt, Teil jeder Linux-Desktop-Installation).
- **Webview:** WebView2 (Windows, von Microsoft mit Windows ausgeliefert), WKWebView (macOS), WebKitGTK (Linux, dynamisch gelinkt, LGPL) – nicht Teil des LWH-Pakets.
- **Updates (S15):** `tauri-plugin-updater` (MIT OR Apache-2.0) prüft Signaturen mit `minisign-verify` (MIT).

## Präzise Analyse (S14, optional)

Seit S14c Teil jedes Standard-Builds (Cargo-Feature `ml` ist Standard; nur `--no-default-features` lässt ONNX Runtime weg); die Bestandteile stehen deshalb auch in „Über LWH“. Die Modelle werden **nicht** mit LWH ausgeliefert, sondern erst auf ausdrücklichen Wunsch des Nutzers heruntergeladen und vor der Installation per SHA-256 geprüft (`<Daten>/models/`, portabel unter `data/models/`).

| Bestandteil                                                                          | Version              | Lizenz                                                       | Quelle / Hinweis                                                                                                                                       |
| ------------------------------------------------------------------------------------ | -------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ort` (Rust-Bindung)                                                                 | 2.0.0-rc.15          | MIT OR Apache-2.0                                            | <https://github.com/pykeio/ort>                                                                                                                        |
| ONNX Runtime (statisch gelinkt über `ort-sys`, vorkompilierte Binärdateien von pyke) | 1.31                 | MIT (© Microsoft Corporation)                                | <https://github.com/microsoft/onnxruntime>                                                                                                             |
| `sha2`                                                                               | 0.10.9               | MIT OR Apache-2.0                                            | Prüfsumme der Modell-Downloads (auch in Standard-Builds)                                                                                               |
| _Beat This!_ `small0` / `final0` (Code und Gewichte)                                 | Upstream `b95c8ab0`  | MIT (© 2024 Institute of Computational Perception, JKU Linz) | F. Foscarin, J. Schlüter, G. Widmer: „Beat This! Accurate Beat Tracking Without DBN Postprocessing“, ISMIR 2024 · <https://github.com/CPJKU/beat_this> |
| ONNX-Export der Gewichte (FP32, Opset 17)                                            | HF-Commit `1677583e` | MIT                                                          | <https://huggingface.co/openmirlab/beat-this-onnx> · SHA-256 `small0` `74b5d843…5846d`, `final0` `44405c59…7981d`                                      |

Hinweis der _Beat This!_-Autoren (wörtlich): „Note that some of the training files are fully copyrighted or under limited Creative Commons licenses, and it is up to the user to assess whether this may impact their use case.“ LWH zeigt diesen Hinweis vor dem Download in den Einstellungen an.

Die Log-Mel-Vorverarbeitung (`crates/lwh-core/src/analysis/beat_this.rs`) ist eine eigene Rust-Implementierung der torchaudio-Parameter aus `beat_this/preprocessing.py`; das Referenz-Fixture erzeugt `tools/ml/make_frontend_fixture.py` mit PyTorch/torchaudio (BSD-3-Clause, nur Entwicklungswerkzeug, nicht ausgeliefert).

<!-- generated:start (scripts/third-party-notices.mjs) -->

## Rust-Abhängigkeiten (vollständig, generiert)

Alle 495 Crates, die das ausgelieferte Programm auf mindestens einer Release-Plattform linkt (Standard-Features inkl. `ml`). Erzeugt mit `node scripts/third-party-notices.mjs` aus `Cargo.lock`; die Lizenztexte liegen jedem Release als `THIRD_PARTY_LICENSES.txt` bei.

Lizenzen: MIT OR Apache-2.0 (201) · MIT (118) · Apache-2.0 OR MIT (52) · MPL-2.0 (21) · Unicode-3.0 (18) · Zlib OR Apache-2.0 OR MIT (15) · MIT/Apache-2.0 (14) · Unlicense OR MIT (12) · Apache-2.0 (5) · BSD-3-Clause (4) · Apache-2.0 OR ISC OR MIT (3) · Apache-2.0/MIT (3) · ISC (3) · Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT (2) · CC0-1.0 OR MIT-0 OR Apache-2.0 (2) · CDLA-Permissive-2.0 (2) · MIT OR Apache-2.0 OR Zlib (2) · MIT OR Zlib OR Apache-2.0 (2) · Unlicense/MIT (2) · Zlib (2) · (MIT OR Apache-2.0) AND Unicode-3.0 (1) · 0BSD OR Apache-2.0 (1) · 0BSD OR MIT OR Apache-2.0 (1) · Apache-2.0 / MIT (1) · Apache-2.0 AND ISC (1) · Apache-2.0 AND MIT (1) · Apache-2.0 OR BSL-1.0 (1) · BSD-2-Clause OR MIT OR Apache-2.0 (1) · BSD-3-Clause AND MIT (1) · BSD-3-Clause/MIT (1) · CC0-1.0 OR Apache-2.0 OR Apache-2.0 WITH LLVM-exception (1) · Zlib OR MIT OR Apache-2.0 (1)

| Crate | Version | Lizenz | Plattformen | Quelle |
| --- | --- | --- | --- | --- |
| `adler2` | 2.0.1 | 0BSD OR MIT OR Apache-2.0 | alle | <https://github.com/oyvindln/adler2> |
| `aho-corasick` | 1.1.5 | Unlicense OR MIT | alle | <https://github.com/BurntSushi/aho-corasick> |
| `alloc-no-stdlib` | 3.0.0 | BSD-3-Clause | alle | <https://github.com/dropbox/rust-alloc-no-stdlib> |
| `alloc-stdlib` | 0.3.0 | BSD-3-Clause | alle | <https://github.com/dropbox/rust-alloc-no-stdlib> |
| `alsa` | 0.11.0 | Apache-2.0/MIT | Linux | <https://github.com/diwic/alsa-rs> |
| `alsa-sys` | 0.4.0 | MIT | Linux | <https://github.com/diwic/alsa-sys> |
| `anyhow` | 1.0.105 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/anyhow> |
| `arrayvec` | 0.7.9 | MIT OR Apache-2.0 | alle | <https://github.com/bluss/arrayvec> |
| `async-broadcast` | 0.7.2 | MIT OR Apache-2.0 | Linux | <https://github.com/smol-rs/async-broadcast> |
| `async-channel` | 2.5.0 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/async-channel> |
| `async-executor` | 1.14.1 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/async-executor> |
| `async-io` | 2.6.0 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/async-io> |
| `async-lock` | 3.5.0 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/async-lock> |
| `async-process` | 2.6.0 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/async-process> |
| `async-recursion` | 1.2.0 | MIT OR Apache-2.0 | Linux | <https://github.com/dcchut/async-recursion> |
| `async-signal` | 0.2.15 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/async-signal> |
| `async-task` | 4.8.0 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/async-task> |
| `async-trait` | 0.1.92 | MIT OR Apache-2.0 | Linux | <https://github.com/dtolnay/async-trait> |
| `atk` | 0.19.0 | MIT | Linux | <https://github.com/gtk-rs/gtk3-rs> |
| `atk-sys` | 0.19.0 | MIT | Linux | <https://github.com/gtk-rs/gtk3-rs> |
| `atomic-waker` | 1.1.2 | Apache-2.0 OR MIT | alle | <https://github.com/smol-rs/atomic-waker> |
| `audio-codec-algorithms` | 0.8.1 | 0BSD OR Apache-2.0 | alle | <https://github.com/karip/audio-codec-algorithms> |
| `audioadapter` | 5.0.0 | MIT OR Apache-2.0 | alle | <https://github.com/HEnquist/audioadapter-rs> |
| `audioadapter-buffers` | 5.2.0 | MIT OR Apache-2.0 | alle | <https://github.com/HEnquist/audioadapter-buffers-rs> |
| `audioadapter-sample` | 5.2.0 | MIT OR Apache-2.0 | alle | <https://github.com/HEnquist/audioadapter-sample-rs> |
| `base64` | 0.21.7 | MIT OR Apache-2.0 | macOS | <https://github.com/marshallpierce/rust-base64> |
| `base64` | 0.22.1 | MIT OR Apache-2.0 | alle | <https://github.com/marshallpierce/rust-base64> |
| `base64` | 0.23.1 | MIT OR Apache-2.0 | alle | <https://github.com/marshallpierce/rust-base64> |
| `base64ct` | 1.8.3 | Apache-2.0 OR MIT | alle | <https://github.com/RustCrypto/formats> |
| `bit-set` | 0.11.1 | Apache-2.0 OR MIT | alle | <https://github.com/contain-rs/bit-vec> |
| `bit-vec` | 0.10.2 | Apache-2.0 OR MIT | alle | <https://github.com/contain-rs/bit-vec> |
| `bitflags` | 2.13.2 | MIT OR Apache-2.0 | alle | <https://github.com/bitflags/bitflags> |
| `blake3` | 1.8.9 | CC0-1.0 OR Apache-2.0 OR Apache-2.0 WITH LLVM-exception | alle | <https://github.com/BLAKE3-team/BLAKE3> |
| `block-buffer` | 0.10.4 | MIT OR Apache-2.0 | alle | <https://github.com/RustCrypto/utils> |
| `block-buffer` | 0.12.2 | MIT OR Apache-2.0 | alle | <https://github.com/RustCrypto/utils> |
| `block2` | 0.6.2 | MIT | macOS | <https://github.com/madsmtm/objc2> |
| `blocking` | 1.7.0 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/blocking> |
| `brotli` | 9.1.5 | BSD-3-Clause AND MIT | alle | <https://github.com/dropbox/rust-brotli> |
| `brotli-decompressor` | 6.4.2 | BSD-3-Clause/MIT | alle | <https://github.com/dropbox/rust-brotli-decompressor> |
| `bs58` | 0.5.1 | MIT/Apache-2.0 | alle | <https://github.com/Nullus157/bs58-rs> |
| `bytemuck` | 1.25.2 | Zlib OR Apache-2.0 OR MIT | alle | <https://github.com/Lokathor/bytemuck> |
| `byteorder` | 1.5.1 | Unlicense OR MIT | alle | <https://github.com/BurntSushi/byteorder> |
| `bytes` | 1.12.2 | MIT | alle | <https://github.com/tokio-rs/bytes> |
| `cairo-rs` | 0.22.11 | MIT | Linux | <https://github.com/gtk-rs/gtk-rs-core> |
| `cairo-sys-rs` | 0.22.9 | MIT | Linux | <https://github.com/gtk-rs/gtk-rs-core> |
| `camino` | 1.2.6 | MIT OR Apache-2.0 | alle | <https://github.com/camino-rs/camino> |
| `cargo_metadata` | 0.23.1 | MIT | alle | <https://github.com/oli-obk/cargo_metadata> |
| `cargo-platform` | 0.3.3 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/cargo> |
| `cfb` | 0.14.0 | MIT | alle | <https://github.com/mdsteele/rust-cfb> |
| `cfg-if` | 1.0.5 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/cfg-if> |
| `chacha20` | 0.10.2 | MIT OR Apache-2.0 | alle | <https://github.com/RustCrypto/stream-ciphers> |
| `chrono` | 0.4.45 | MIT OR Apache-2.0 | alle | <https://github.com/chronotope/chrono> |
| `concurrent-queue` | 2.5.0 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/concurrent-queue> |
| `const-oid` | 0.10.3 | Apache-2.0 OR MIT | alle | <https://github.com/RustCrypto/formats> |
| `constant_time_eq` | 0.6.2 | CC0-1.0 OR MIT-0 OR Apache-2.0 | alle | <https://codeberg.org/cesarb/constant_time_eq> |
| `cookie` | 0.18.3 | MIT OR Apache-2.0 | alle | <https://github.com/SergioBenitez/cookie-rs> |
| `core-foundation` | 0.10.1 | MIT OR Apache-2.0 | macOS | <https://github.com/servo/core-foundation-rs> |
| `core-foundation-sys` | 0.8.7 | MIT OR Apache-2.0 | macOS | <https://github.com/servo/core-foundation-rs> |
| `core-graphics` | 0.25.0 | MIT OR Apache-2.0 | macOS | <https://github.com/servo/core-foundation-rs> |
| `core-graphics-types` | 0.2.0 | MIT OR Apache-2.0 | macOS | <https://github.com/servo/core-foundation-rs> |
| `coreaudio-rs` | 0.14.2 | MIT/Apache-2.0 | macOS | <https://github.com/RustAudio/coreaudio-rs.git> |
| `cpal` | 0.18.2 | Apache-2.0 | alle | <https://github.com/RustAudio/cpal> |
| `cpufeatures` | 0.2.17 | MIT OR Apache-2.0 | alle | <https://github.com/RustCrypto/utils> |
| `cpufeatures` | 0.3.1 | MIT OR Apache-2.0 | alle | <https://github.com/RustCrypto/utils> |
| `crc32fast` | 1.5.6 | MIT OR Apache-2.0 | alle | <https://github.com/srijs/rust-crc32fast> |
| `crossbeam-channel` | 0.5.17 | MIT OR Apache-2.0 | alle | <https://github.com/crossbeam-rs/crossbeam> |
| `crossbeam-utils` | 0.8.23 | MIT OR Apache-2.0 | alle | <https://github.com/crossbeam-rs/crossbeam> |
| `crypto-common` | 0.1.7 | MIT OR Apache-2.0 | alle | <https://github.com/RustCrypto/traits> |
| `crypto-common` | 0.2.2 | MIT OR Apache-2.0 | alle | <https://github.com/RustCrypto/traits> |
| `cssparser` | 0.38.0 | MPL-2.0 | alle | <https://github.com/servo/rust-cssparser> |
| `cssparser-macros` | 0.7.1 | MPL-2.0 | alle | <https://github.com/servo/rust-cssparser> |
| `ctor` | 1.0.14 | Apache-2.0 OR MIT | alle | <https://github.com/mmastrac/linktime> |
| `darling` | 0.24.1 | MIT | alle | <https://github.com/TedDriggs/darling> |
| `darling_core` | 0.24.1 | MIT | alle | <https://github.com/TedDriggs/darling> |
| `darling_macro` | 0.24.1 | MIT | alle | <https://github.com/TedDriggs/darling> |
| `dasp_sample` | 0.11.0 | MIT OR Apache-2.0 | alle | <https://github.com/rustaudio/sample.git> |
| `dbus` | 0.9.12 | Apache-2.0/MIT | Linux | <https://github.com/diwic/dbus-rs> |
| `dbus-secret-service` | 4.2.0 | MIT OR Apache-2.0 | Linux | <https://github.com/open-source-cooperative/dbus-secret-service.git> |
| `der` | 0.8.3 | Apache-2.0 OR MIT | alle | <https://github.com/RustCrypto/formats> |
| `deranged` | 0.5.9 | MIT OR Apache-2.0 | alle | <https://github.com/jhpratt/deranged> |
| `derive_more` | 2.1.1 | MIT | alle | <https://github.com/JelteF/derive_more> |
| `derive_more-impl` | 2.1.1 | MIT | alle | <https://github.com/JelteF/derive_more> |
| `digest` | 0.10.7 | MIT OR Apache-2.0 | alle | <https://github.com/RustCrypto/traits> |
| `digest` | 0.11.3 | MIT OR Apache-2.0 | alle | <https://github.com/RustCrypto/traits> |
| `dirs` | 7.0.0 | MIT OR Apache-2.0 | alle | <https://codeberg.org/dirs/dirs-rs> |
| `dirs-sys` | 0.5.0 | MIT OR Apache-2.0 | alle | <https://github.com/dirs-dev/dirs-sys-rs> |
| `dispatch2` | 0.3.1 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `displaydoc` | 0.2.7 | MIT OR Apache-2.0 | alle | <https://github.com/yaahc/displaydoc> |
| `dlopen2` | 0.8.2 | MIT | Linux | <https://github.com/OpenByteDev/dlopen2> |
| `dlopen2_derive` | 0.4.3 | MIT | Linux | <https://github.com/OpenByteDev/dlopen2> |
| `dom_query` | 0.30.0 | MIT | alle | <https://github.com/niklak/dom_query> |
| `dpi` | 0.1.2 | Apache-2.0 AND MIT | alle | <https://github.com/rust-windowing/winit> |
| `dtoa` | 1.0.11 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/dtoa> |
| `dtoa-short` | 0.3.5 | MPL-2.0 | alle | <https://github.com/upsuper/dtoa-short> |
| `dunce` | 1.0.5 | CC0-1.0 OR MIT-0 OR Apache-2.0 | alle | <https://gitlab.com/kornelski/dunce> |
| `dyn-clone` | 1.0.20 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/dyn-clone> |
| `embed_plist` | 1.2.2 | MIT OR Apache-2.0 | macOS | <https://github.com/nvzqz/embed-plist-rs> |
| `endi` | 1.1.1 | MIT | Linux | <https://github.com/zeenix/endi> |
| `enumflags2` | 0.7.12 | MIT OR Apache-2.0 | Linux | <https://github.com/meithecatte/enumflags2> |
| `enumflags2_derive` | 0.7.12 | MIT OR Apache-2.0 | Linux | <https://github.com/meithecatte/enumflags2> |
| `equivalent` | 1.0.3 | Apache-2.0 OR MIT | alle | <https://github.com/indexmap-rs/equivalent> |
| `erased-serde` | 0.4.11 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/erased-serde> |
| `errno` | 0.3.15 | MIT OR Apache-2.0 | Linux, macOS | <https://github.com/lambda-fairy/rust-errno> |
| `event-listener` | 5.4.2 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/event-listener> |
| `event-listener-strategy` | 0.5.4 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/event-listener-strategy> |
| `extended` | 0.1.0 | MIT | alle | <https://github.com/depp/extended-rs> |
| `fastrand` | 2.5.0 | Apache-2.0 OR MIT | alle | <https://github.com/smol-rs/fastrand> |
| `fdeflate` | 0.3.7 | MIT OR Apache-2.0 | alle | <https://github.com/image-rs/fdeflate> |
| `fern` | 0.7.1 | MIT | alle | <https://github.com/daboross/fern> |
| `field-offset` | 0.3.6 | MIT OR Apache-2.0 | Linux | <https://github.com/Diggsey/rust-field-offset> |
| `filetime` | 0.2.30 | MIT/Apache-2.0 | Linux, macOS | <https://github.com/alexcrichton/filetime> |
| `flate2` | 1.1.11 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/flate2-rs> |
| `fnv` | 1.0.7 | Apache-2.0 / MIT | alle | <https://github.com/servo/rust-fnv> |
| `foldhash` | 0.2.0 | Zlib | alle | <https://github.com/orlp/foldhash> |
| `foreign-types` | 0.3.2 | MIT/Apache-2.0 | Linux | <https://github.com/sfackler/foreign-types> |
| `foreign-types` | 0.5.0 | MIT/Apache-2.0 | macOS | <https://github.com/sfackler/foreign-types> |
| `foreign-types-macros` | 0.2.4 | MIT/Apache-2.0 | macOS | <https://github.com/sfackler/foreign-types> |
| `foreign-types-shared` | 0.1.1 | MIT/Apache-2.0 | Linux | <https://github.com/sfackler/foreign-types> |
| `foreign-types-shared` | 0.3.1 | MIT/Apache-2.0 | macOS | <https://github.com/sfackler/foreign-types> |
| `form_urlencoded` | 1.2.3 | MIT OR Apache-2.0 | alle | <https://github.com/servo/rust-url> |
| `futures-channel` | 0.3.34 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/futures-rs> |
| `futures-core` | 0.3.34 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/futures-rs> |
| `futures-executor` | 0.3.34 | MIT OR Apache-2.0 | Linux | <https://github.com/rust-lang/futures-rs> |
| `futures-io` | 0.3.34 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/futures-rs> |
| `futures-lite` | 2.7.0 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/futures-lite> |
| `futures-macro` | 0.3.34 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/futures-rs> |
| `futures-sink` | 0.3.34 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/futures-rs> |
| `futures-task` | 0.3.34 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/futures-rs> |
| `futures-util` | 0.3.34 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/futures-rs> |
| `gdk` | 0.19.0 | MIT | Linux | <https://github.com/gtk-rs/gtk3-rs> |
| `gdk-pixbuf` | 0.22.11 | MIT | Linux | <https://github.com/gtk-rs/gtk-rs-core> |
| `gdk-pixbuf-sys` | 0.22.9 | MIT | Linux | <https://github.com/gtk-rs/gtk-rs-core> |
| `gdk-sys` | 0.19.0 | MIT | Linux | <https://github.com/gtk-rs/gtk3-rs> |
| `gdkwayland-sys` | 0.19.0 | MIT | Linux | <https://github.com/gtk-rs/gtk3-rs> |
| `gdkx11` | 0.19.0 | MIT | Linux | <https://github.com/gtk-rs/gtk3-rs> |
| `gdkx11-sys` | 0.19.0 | MIT | Linux | <https://github.com/gtk-rs/gtk3-rs> |
| `generic-array` | 0.14.7 | MIT | alle | <https://github.com/fizyk20/generic-array.git> |
| `getrandom` | 0.2.17 | MIT OR Apache-2.0 | alle | <https://github.com/rust-random/getrandom> |
| `getrandom` | 0.3.4 | MIT OR Apache-2.0 | alle | <https://github.com/rust-random/getrandom> |
| `getrandom` | 0.4.4 | MIT OR Apache-2.0 | alle | <https://github.com/rust-random/getrandom> |
| `gio` | 0.22.11 | MIT | Linux | <https://github.com/gtk-rs/gtk-rs-core> |
| `gio-sys` | 0.22.11 | MIT | Linux | <https://github.com/gtk-rs/gtk-rs-core> |
| `glib` | 0.22.11 | MIT | Linux | <https://github.com/gtk-rs/gtk-rs-core> |
| `glib-macros` | 0.22.11 | MIT | Linux | <https://github.com/gtk-rs/gtk-rs-core> |
| `glib-sys` | 0.22.11 | MIT | Linux | <https://github.com/gtk-rs/gtk-rs-core> |
| `glob` | 0.3.4 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/glob> |
| `gobject-sys` | 0.22.9 | MIT | Linux | <https://github.com/gtk-rs/gtk-rs-core> |
| `gtk` | 0.19.0 | MIT | Linux | <https://github.com/gtk-rs/gtk3-rs> |
| `gtk-sys` | 0.19.0 | MIT | Linux | <https://github.com/gtk-rs/gtk3-rs> |
| `gtk3-macros` | 0.19.0 | MIT | Linux | <https://github.com/gtk-rs/gtk3-rs> |
| `hashbrown` | 0.12.3 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/hashbrown> |
| `hashbrown` | 0.17.2 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/hashbrown> |
| `heck` | 0.5.0 | MIT OR Apache-2.0 | alle | <https://github.com/withoutboats/heck> |
| `hex` | 0.4.3 | MIT OR Apache-2.0 | alle | <https://github.com/KokaKiwi/rust-hex> |
| `hound` | 3.5.1 | Apache-2.0 | alle | <https://github.com/ruuda/hound> |
| `html5ever` | 0.40.1 | MIT OR Apache-2.0 | alle | <https://github.com/servo/html5ever> |
| `http` | 1.6.0 | MIT OR Apache-2.0 | alle | <https://github.com/hyperium/http> |
| `http-body` | 1.1.0 | MIT | alle | <https://github.com/hyperium/http-body> |
| `http-body-util` | 0.1.5 | MIT | alle | <https://github.com/hyperium/http-body> |
| `httparse` | 1.10.1 | MIT OR Apache-2.0 | alle | <https://github.com/seanmonstar/httparse> |
| `hybrid-array` | 0.4.15 | MIT OR Apache-2.0 | alle | <https://github.com/RustCrypto/hybrid-array> |
| `hyper` | 1.13.1 | MIT | alle | <https://github.com/hyperium/hyper> |
| `hyper-rustls` | 0.27.10 | Apache-2.0 OR ISC OR MIT | alle | <https://github.com/rustls/hyper-rustls> |
| `hyper-util` | 0.1.21 | MIT | alle | <https://github.com/hyperium/hyper-util> |
| `iana-time-zone` | 0.1.65 | MIT OR Apache-2.0 | Linux, macOS | <https://github.com/strawlab/iana-time-zone> |
| `ico` | 0.6.0 | MIT | alle | <https://github.com/mdsteele/rust-ico> |
| `icu_collections` | 2.4.0 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `icu_locale_core` | 2.4.0 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `icu_normalizer` | 2.4.0 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `icu_normalizer_data` | 2.4.0 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `icu_properties` | 2.4.0 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `icu_properties_data` | 2.4.0 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `icu_provider` | 2.4.0 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `ident_case` | 1.0.1 | MIT/Apache-2.0 | alle | <https://github.com/TedDriggs/ident_case> |
| `idna` | 1.1.0 | MIT OR Apache-2.0 | alle | <https://github.com/servo/rust-url/> |
| `idna_adapter` | 1.2.2 | Apache-2.0 OR MIT | alle | <https://github.com/hsivonen/idna_adapter> |
| `indexmap` | 1.9.3 | Apache-2.0 OR MIT | alle | <https://github.com/bluss/indexmap> |
| `indexmap` | 2.14.2 | Apache-2.0 OR MIT | alle | <https://github.com/indexmap-rs/indexmap> |
| `infer` | 0.22.0 | MIT | alle | <https://github.com/bojand/infer> |
| `ipnet` | 2.12.3 | MIT OR Apache-2.0 | alle | <https://github.com/krisprice/ipnet> |
| `is-docker` | 0.2.0 | MIT | Linux | <https://github.com/TheLarkInn/is-docker> |
| `is-wsl` | 0.4.0 | MIT | Linux | <https://github.com/TheLarkInn/is-wsl> |
| `itoa` | 1.0.19 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/itoa> |
| `javascriptcore-rs` | 2.1.0 | MIT | Linux | <https://github.com/tauri-apps/javascriptcore-rs> |
| `javascriptcore-rs-sys` | 2.1.0 | MIT | Linux | <https://github.com/tauri-apps/javascriptcore-rs> |
| `jiff` | 0.2.46 | Unlicense OR MIT | alle | <https://github.com/BurntSushi/jiff> |
| `jiff` | 1.1.1 | Unlicense OR MIT | alle | <https://github.com/BurntSushi/jiff> |
| `jiff-core` | 0.1.8 | Unlicense OR MIT | alle | <https://github.com/BurntSushi/jiff> |
| `jiff-core` | 1.1.1 | Unlicense OR MIT | alle | <https://github.com/BurntSushi/jiff> |
| `jiff-tzdb` | 0.1.10 | Unlicense OR MIT | Windows | <https://github.com/BurntSushi/jiff> |
| `jiff-tzdb` | 1.0.0 | Unlicense OR MIT | Windows | <https://github.com/BurntSushi/jiff> |
| `jiff-tzdb-platform` | 0.1.3 | Unlicense OR MIT | Windows | <https://github.com/BurntSushi/jiff> |
| `jiff-tzdb-platform` | 1.0.0 | Unlicense OR MIT | Windows | <https://github.com/BurntSushi/jiff> |
| `json-patch` | 5.0.0 | MIT/Apache-2.0 | alle | <https://github.com/idubrov/json-patch> |
| `jsonptr` | 0.8.2 | MIT OR Apache-2.0 | alle | <https://github.com/chanced/jsonptr> |
| `keyboard-types` | 0.8.3 | MIT OR Apache-2.0 | alle | <https://github.com/rust-windowing/keyboard-types> |
| `keyring` | 3.6.3 | MIT OR Apache-2.0 | alle | <https://github.com/hwchen/keyring-rs.git> |
| `lazy_static` | 1.5.1 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang-nursery/lazy-static.rs> |
| `libappindicator` | 0.10.0 | Apache-2.0 OR MIT | Linux | <https://crates.io/crates/libappindicator> |
| `libappindicator-sys` | 0.10.0 | Apache-2.0 OR MIT | Linux | <https://crates.io/crates/libappindicator-sys> |
| `libc` | 0.2.191 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/libc> |
| `libdbus-sys` | 0.2.7 | Apache-2.0/MIT | Linux | <https://github.com/diwic/dbus-rs> |
| `libloading` | 0.9.1 | ISC | Linux | <https://github.com/nagisa/rust_libloading/> |
| `linux-keyutils` | 0.2.6 | Apache-2.0 OR MIT | Linux | <https://github.com/landhb/linux-keyutils> |
| `linux-raw-sys` | 0.12.1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | Linux | <https://github.com/sunfishcode/linux-raw-sys> |
| `litemap` | 0.8.3 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `lock_api` | 0.4.14 | MIT OR Apache-2.0 | alle | <https://github.com/Amanieu/parking_lot> |
| `log` | 0.4.35 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/log> |
| `lru` | 0.19.2 | MIT | alle | <https://github.com/jeromefroe/lru-rs.git> |
| `lru-slab` | 0.1.3 | MIT OR Apache-2.0 OR Zlib | alle | <https://github.com/Ralith/lru-slab> |
| `mach2` | 0.6.0 | BSD-2-Clause OR MIT OR Apache-2.0 | macOS | <https://github.com/JohnTitor/mach2> |
| `markup5ever` | 0.40.0 | MIT OR Apache-2.0 | alle | <https://github.com/servo/html5ever> |
| `matrixmultiply` | 0.3.11 | MIT/Apache-2.0 | alle | <https://github.com/bluss/matrixmultiply/> |
| `memchr` | 2.8.4 | Unlicense OR MIT | alle | <https://github.com/BurntSushi/memchr> |
| `memoffset` | 0.9.1 | MIT | Linux | <https://github.com/Gilnaa/memoffset> |
| `mime` | 0.3.18 | MIT OR Apache-2.0 | alle | <https://github.com/hyperium/mime> |
| `minisign-verify` | 0.3.2 | MIT | alle | <https://github.com/jedisct1/rust-minisign-verify> |
| `miniz_oxide` | 0.8.9 | MIT OR Zlib OR Apache-2.0 | alle | <https://github.com/Frommi/miniz_oxide/tree/master/miniz_oxide> |
| `miniz_oxide` | 0.9.1 | MIT OR Zlib OR Apache-2.0 | alle | <https://github.com/Frommi/miniz_oxide/tree/master/miniz_oxide> |
| `mio` | 1.2.5 | MIT | alle | <https://github.com/tokio-rs/mio> |
| `muda` | 0.22.2 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/muda> |
| `native-tls` | 0.2.18 | MIT OR Apache-2.0 | alle | <https://github.com/rust-native-tls/rust-native-tls> |
| `ndarray` | 0.17.2 | MIT OR Apache-2.0 | alle | <https://github.com/rust-ndarray/ndarray> |
| `new_debug_unreachable` | 1.0.6 | MIT | alle | <https://github.com/mbrubeck/rust-debug-unreachable> |
| `nix` | 0.32.0 | MIT | macOS | <https://github.com/nix-rust/nix> |
| `num_threads` | 0.1.8 | MIT OR Apache-2.0 | Linux, macOS | <https://github.com/jhpratt/num_threads> |
| `num-complex` | 0.4.6 | MIT OR Apache-2.0 | alle | <https://github.com/rust-num/num-complex> |
| `num-conv` | 0.2.2 | MIT OR Apache-2.0 | alle | <https://github.com/jhpratt/num-conv> |
| `num-integer` | 0.1.47 | MIT OR Apache-2.0 | alle | <https://github.com/rust-num/num-integer> |
| `num-traits` | 0.2.19 | MIT OR Apache-2.0 | alle | <https://github.com/rust-num/num-traits> |
| `objc2` | 0.6.5 | MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-app-kit` | 0.3.2 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-audio-toolbox` | 0.3.2 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-core-audio` | 0.3.2 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-core-audio-types` | 0.3.2 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-core-foundation` | 0.3.2 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-core-graphics` | 0.3.2 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-encode` | 4.1.0 | MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-exception-helper` | 0.1.1 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-foundation` | 0.3.2 | MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-io-surface` | 0.3.2 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-osa-kit` | 0.3.2 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-quartz-core` | 0.3.2 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-uniform-type-identifiers` | 0.3.2 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `objc2-web-kit` | 0.3.2 | Zlib OR Apache-2.0 OR MIT | macOS | <https://github.com/madsmtm/objc2> |
| `once_cell` | 1.21.4 | MIT OR Apache-2.0 | alle | <https://github.com/matklad/once_cell> |
| `open` | 5.4.5 | MIT | alle | <https://github.com/Byron/open-rs> |
| `openssl` | 0.10.82 | Apache-2.0 | Linux | <https://github.com/rust-openssl/rust-openssl> |
| `openssl-macros` | 0.1.1 | MIT/Apache-2.0 | Linux | <https://crates.io/crates/openssl-macros> |
| `openssl-probe` | 0.2.2 | MIT OR Apache-2.0 | Linux | <https://github.com/rustls/openssl-probe> |
| `openssl-sys` | 0.9.118 | MIT | Linux | <https://github.com/rust-openssl/rust-openssl> |
| `option-ext` | 0.2.0 | MPL-2.0 | alle | <https://github.com/soc/option-ext.git> |
| `opusic-sys` | 0.7.9 | BSD-3-Clause | alle | <https://github.com/DoumanAsh/opusic-sys> |
| `ordered-stream` | 0.2.0 | MIT OR Apache-2.0 | Linux | <https://github.com/danieldg/ordered-stream> |
| `ort` | 2.0.0-rc.15 | MIT OR Apache-2.0 | alle | <https://github.com/pykeio/ort> |
| `ort-sys` | 2.0.0-rc.15 | MIT OR Apache-2.0 | alle | <https://github.com/pykeio/ort> |
| `osakit` | 0.3.1 | MIT OR Apache-2.0 | macOS | <https://github.com/mdevils/rust-osakit> |
| `pango` | 0.22.9 | MIT | Linux | <https://github.com/gtk-rs/gtk-rs-core> |
| `pango-sys` | 0.22.11 | MIT | Linux | <https://github.com/gtk-rs/gtk-rs-core> |
| `parking` | 2.2.1 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/parking> |
| `parking_lot` | 0.12.5 | MIT OR Apache-2.0 | alle | <https://github.com/Amanieu/parking_lot> |
| `parking_lot_core` | 0.9.12 | MIT OR Apache-2.0 | alle | <https://github.com/Amanieu/parking_lot> |
| `pem-rfc7468` | 1.0.0 | Apache-2.0 OR MIT | alle | <https://github.com/RustCrypto/formats> |
| `percent-encoding` | 2.3.2 | MIT OR Apache-2.0 | alle | <https://github.com/servo/rust-url/> |
| `phf` | 0.14.0 | MIT | alle | <https://github.com/rust-phf/rust-phf> |
| `phf_generator` | 0.14.0 | MIT | alle | <https://github.com/rust-phf/rust-phf> |
| `phf_macros` | 0.14.0 | MIT | alle | <https://github.com/rust-phf/rust-phf> |
| `phf_shared` | 0.14.0 | MIT | alle | <https://github.com/rust-phf/rust-phf> |
| `pin-project-lite` | 0.2.19 | Apache-2.0 OR MIT | alle | <https://github.com/taiki-e/pin-project-lite> |
| `piper` | 0.2.5 | MIT OR Apache-2.0 | Linux | <https://github.com/smol-rs/piper> |
| `plist` | 1.10.5 | MIT | alle | <https://github.com/ebarnard/rust-plist/> |
| `png` | 0.18.1 | MIT OR Apache-2.0 | alle | <https://github.com/image-rs/image-png> |
| `polling` | 3.12.0 | Apache-2.0 OR MIT | Linux | <https://github.com/smol-rs/polling> |
| `potential_utf` | 0.1.6 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `powerfmt` | 0.2.1 | MIT OR Apache-2.0 | alle | <https://github.com/jhpratt/powerfmt> |
| `precomputed-hash` | 0.1.1 | MIT | alle | <https://github.com/emilio/precomputed-hash> |
| `primal-check` | 0.3.4 | MIT OR Apache-2.0 | alle | <https://github.com/huonw/primal> |
| `proc-macro-crate` | 3.5.0 | MIT OR Apache-2.0 | Linux | <https://github.com/bkchr/proc-macro-crate> |
| `proc-macro2` | 1.0.107 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/proc-macro2> |
| `quick-xml` | 0.42.0 | MIT | alle | <https://github.com/tafia/quick-xml> |
| `quinn` | 0.11.12 | MIT OR Apache-2.0 | alle | <https://github.com/quinn-rs/quinn> |
| `quinn-proto` | 0.11.19 | MIT OR Apache-2.0 | alle | <https://github.com/quinn-rs/quinn> |
| `quinn-udp` | 0.5.16 | MIT OR Apache-2.0 | alle | <https://github.com/quinn-rs/quinn> |
| `quote` | 1.0.47 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/quote> |
| `rand` | 0.10.5 | MIT OR Apache-2.0 | alle | <https://github.com/rust-random/rand> |
| `rand_core` | 0.10.1 | MIT OR Apache-2.0 | alle | <https://github.com/rust-random/rand_core> |
| `rand_pcg` | 0.10.3 | MIT OR Apache-2.0 | alle | <https://github.com/rust-random/rngs> |
| `raw-window-handle` | 0.6.2 | MIT OR Apache-2.0 OR Zlib | alle | <https://github.com/rust-windowing/raw-window-handle> |
| `rawpointer` | 0.2.1 | MIT/Apache-2.0 | alle | <https://github.com/bluss/rawpointer/> |
| `realfft` | 3.5.1 | MIT | alle | <https://github.com/HEnquist/realfft> |
| `ref-cast` | 1.0.27 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/ref-cast> |
| `ref-cast-impl` | 1.0.27 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/ref-cast> |
| `regex` | 1.13.2 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/regex> |
| `regex-automata` | 0.4.19 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/regex> |
| `regex-lite` | 0.1.9 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/regex> |
| `regex-syntax` | 0.8.12 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/regex> |
| `reqwest` | 0.12.28 | MIT OR Apache-2.0 | alle | <https://github.com/seanmonstar/reqwest> |
| `reqwest` | 0.13.5 | MIT OR Apache-2.0 | alle | <https://github.com/seanmonstar/reqwest> |
| `rfd` | 0.18.0 | MIT | alle | <https://github.com/PolyMeilex/rfd> |
| `ring` | 0.17.14 | Apache-2.0 AND ISC | alle | <https://github.com/briansmith/ring> |
| `rtrb` | 0.4.1 | MIT OR Apache-2.0 | alle | <https://github.com/mgeier/rtrb> |
| `rubato` | 5.1.0 | MIT OR Apache-2.0 | alle | <https://github.com/HEnquist/rubato> |
| `rustc-hash` | 2.1.4 | Apache-2.0 OR MIT | alle | <https://github.com/rust-lang/rustc-hash> |
| `rustfft` | 6.4.1 | MIT OR Apache-2.0 | alle | <https://github.com/ejmahler/RustFFT> |
| `rustix` | 1.1.6 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | Linux, macOS | <https://github.com/bytecodealliance/rustix> |
| `rustls` | 0.23.48 | Apache-2.0 OR ISC OR MIT | alle | <https://github.com/rustls/rustls> |
| `rustls-native-certs` | 0.8.5 | Apache-2.0 OR ISC OR MIT | Linux | <https://github.com/rustls/rustls-native-certs> |
| `rustls-pki-types` | 1.16.0 | MIT OR Apache-2.0 | alle | <https://github.com/rustls/pki-types> |
| `rustls-platform-verifier` | 0.7.1 | MIT OR Apache-2.0 | alle | <https://github.com/rustls/rustls-platform-verifier> |
| `rustls-webpki` | 0.103.17 | ISC | alle | <https://github.com/rustls/webpki> |
| `ryu` | 1.0.23 | Apache-2.0 OR BSL-1.0 | alle | <https://github.com/dtolnay/ryu> |
| `same-file` | 1.0.6 | Unlicense/MIT | alle | <https://github.com/BurntSushi/same-file> |
| `schannel` | 0.1.31 | MIT | Windows | <https://github.com/steffengy/schannel-rs> |
| `schemars` | 0.8.22 | MIT | alle | <https://github.com/GREsau/schemars> |
| `schemars` | 0.9.0 | MIT | alle | <https://github.com/GREsau/schemars> |
| `schemars` | 1.2.3 | MIT | alle | <https://github.com/GREsau/schemars> |
| `schemars_derive` | 0.8.22 | MIT | alle | <https://github.com/GREsau/schemars> |
| `scopeguard` | 1.2.0 | MIT OR Apache-2.0 | alle | <https://github.com/bluss/scopeguard> |
| `security-framework` | 3.7.0 | MIT OR Apache-2.0 | macOS | <https://github.com/kornelski/rust-security-framework> |
| `security-framework-sys` | 2.17.0 | MIT OR Apache-2.0 | macOS | <https://github.com/kornelski/rust-security-framework> |
| `selectors` | 0.41.0 | MPL-2.0 | alle | <https://github.com/servo/stylo> |
| `semver` | 1.0.28 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/semver> |
| `serde` | 1.0.230 | MIT OR Apache-2.0 | alle | <https://github.com/serde-rs/serde> |
| `serde_core` | 1.0.230 | MIT OR Apache-2.0 | alle | <https://github.com/serde-rs/serde> |
| `serde_derive` | 1.0.230 | MIT OR Apache-2.0 | alle | <https://github.com/serde-rs/serde> |
| `serde_derive_internals` | 0.29.1 | MIT OR Apache-2.0 | alle | <https://github.com/serde-rs/serde> |
| `serde_json` | 1.0.157 | MIT OR Apache-2.0 | alle | <https://github.com/serde-rs/json> |
| `serde_repr` | 0.1.21 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/serde-repr> |
| `serde_spanned` | 1.1.3 | MIT OR Apache-2.0 | alle | <https://github.com/toml-rs/toml> |
| `serde_urlencoded` | 0.7.1 | MIT/Apache-2.0 | alle | <https://github.com/nox/serde_urlencoded> |
| `serde_with` | 3.25.0 | MIT OR Apache-2.0 | alle | <https://github.com/jonasbb/serde_with/> |
| `serde_with_macros` | 3.25.0 | MIT OR Apache-2.0 | alle | <https://github.com/jonasbb/serde_with/> |
| `serde-untagged` | 0.1.9 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/serde-untagged> |
| `serialize-to-javascript` | 0.1.2 | MIT OR Apache-2.0 | alle | <https://github.com/chippers/serialize-to-javascript> |
| `serialize-to-javascript-impl` | 0.1.2 | MIT OR Apache-2.0 | alle | <https://github.com/chippers/serialize-to-javascript> |
| `servo_arc` | 0.5.0 | MIT OR Apache-2.0 | alle | <https://github.com/servo/stylo> |
| `sha2` | 0.10.9 | MIT OR Apache-2.0 | alle | <https://github.com/RustCrypto/hashes> |
| `sha2` | 0.11.3 | MIT OR Apache-2.0 | alle | <https://github.com/RustCrypto/hashes> |
| `signal-hook-registry` | 1.4.9 | MIT OR Apache-2.0 | Linux | <https://github.com/vorner/signal-hook> |
| `simd-adler32` | 0.3.10 | MIT | alle | <https://github.com/mcountryman/simd-adler32> |
| `siphasher` | 1.0.4 | MIT OR Apache-2.0 | alle | <https://github.com/jedisct1/rust-siphash> |
| `slab` | 0.4.12 | MIT | alle | <https://github.com/tokio-rs/slab> |
| `smallvec` | 1.16.6 | MIT OR Apache-2.0 | alle | <https://github.com/smallvec/smallvec> |
| `socket2` | 0.6.5 | MIT OR Apache-2.0 | alle | <https://github.com/rust-lang/socket2> |
| `softbuffer` | 0.4.8 | MIT OR Apache-2.0 | Windows | <https://github.com/rust-windowing/softbuffer> |
| `soup3` | 0.9.0 | MIT | Linux | <https://gitlab.gnome.org/World/Rust/soup3-rs> |
| `soup3-sys` | 0.9.0 | MIT | Linux | <https://gitlab.gnome.org/World/Rust/soup3-rs> |
| `specta` | 2.0.0-rc.29 | MIT | alle | <https://github.com/specta-rs/specta> |
| `specta-macros` | 2.0.0-rc.29 | MIT | alle | <https://github.com/specta-rs/specta> |
| `specta-serde` | 0.0.16 | MIT | alle | <https://github.com/specta-rs/specta> |
| `specta-typescript` | 0.0.16 | MIT | alle | <https://github.com/specta-rs/specta> |
| `stable_deref_trait` | 1.2.1 | MIT OR Apache-2.0 | alle | <https://github.com/storyyeller/stable_deref_trait> |
| `strength_reduce` | 0.2.4 | MIT OR Apache-2.0 | alle | <http://github.com/ejmahler/strength_reduce> |
| `string_cache` | 0.11.0 | MIT OR Apache-2.0 | alle | <https://github.com/servo/string-cache> |
| `strsim` | 0.11.1 | MIT | alle | <https://github.com/rapidfuzz/strsim-rs> |
| `subtle` | 2.6.1 | BSD-3-Clause | alle | <https://github.com/dalek-cryptography/subtle> |
| `swift-rs` | 1.0.9 | MIT OR Apache-2.0 | macOS | <https://github.com/Brendonovich/swift-rs> |
| `symphonia` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-adapter-libopus` | 0.3.0 | MIT OR Apache-2.0 | alle | <https://github.com/aschey/symphonia-adapters> |
| `symphonia-bundle-flac` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-bundle-mp3` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-codec-aac` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-codec-adpcm` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-codec-alac` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-codec-pcm` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-codec-vorbis` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-common` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-core` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-format-caf` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-format-isomp4` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-format-mkv` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-format-ogg` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-format-riff` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `symphonia-metadata` | 0.6.1 | MPL-2.0 | alle | <https://github.com/pdeljanov/Symphonia> |
| `syn` | 2.0.119 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/syn> |
| `syn` | 3.0.10 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/syn> |
| `sync_wrapper` | 1.0.3 | Apache-2.0 | alle | <https://github.com/Actyx/sync_wrapper> |
| `synstructure` | 0.14.0 | MIT | alle | <https://github.com/mystor/synstructure> |
| `tao` | 0.38.0 | Apache-2.0 | alle | <https://github.com/tauri-apps/tao> |
| `tar` | 0.4.46 | MIT OR Apache-2.0 | Linux, macOS | <https://github.com/composefs/tar-rs> |
| `tauri` | 2.13.0 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/tauri> |
| `tauri-codegen` | 2.8.0 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/tauri> |
| `tauri-macros` | 2.8.0 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/tauri> |
| `tauri-plugin-dialog` | 2.9.0 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/plugins-workspace> |
| `tauri-plugin-fs` | 2.8.0 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/plugins-workspace> |
| `tauri-plugin-log` | 2.10.2 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/plugins-workspace> |
| `tauri-plugin-opener` | 2.7.3 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/plugins-workspace> |
| `tauri-plugin-single-instance` | 2.5.5 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/plugins-workspace> |
| `tauri-plugin-updater` | 2.14.1 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/plugins-workspace> |
| `tauri-runtime` | 2.13.0 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/tauri> |
| `tauri-runtime-wry` | 2.13.0 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/tauri> |
| `tauri-specta` | 2.0.0-rc.30 | MIT | alle | <https://github.com/specta-rs/tauri-specta> |
| `tauri-specta-macros` | 2.0.0-rc.30 | MIT | alle | <https://github.com/specta-rs/tauri-specta> |
| `tauri-specta-pin` | 0.1.1 | MIT | alle | <https://github.com/specta-rs/tauri-specta> |
| `tauri-utils` | 2.11.0 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/tauri> |
| `tempfile` | 3.27.0 | MIT OR Apache-2.0 | alle | <https://github.com/Stebalien/tempfile> |
| `tendril` | 0.5.1 | MIT OR Apache-2.0 | alle | <https://github.com/servo/html5ever> |
| `thiserror` | 2.0.21 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/thiserror> |
| `thiserror-impl` | 2.0.21 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/thiserror> |
| `time` | 0.3.55 | MIT OR Apache-2.0 | alle | <https://github.com/time-rs/time> |
| `time-core` | 0.1.9 | MIT OR Apache-2.0 | alle | <https://github.com/time-rs/time> |
| `time-macros` | 0.2.32 | MIT OR Apache-2.0 | alle | <https://github.com/time-rs/time> |
| `tinystr` | 0.8.5 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `tinyvec` | 1.13.3 | Zlib OR Apache-2.0 OR MIT | alle | <https://github.com/Lokathor/tinyvec> |
| `tokio` | 1.54.1 | MIT | alle | <https://github.com/tokio-rs/tokio> |
| `tokio-macros` | 2.7.2 | MIT | alle | <https://github.com/tokio-rs/tokio> |
| `tokio-rustls` | 0.26.6 | MIT OR Apache-2.0 | alle | <https://github.com/rustls/tokio-rustls> |
| `tokio-util` | 0.7.20 | MIT | alle | <https://github.com/tokio-rs/tokio> |
| `toml` | 1.2.3+spec-1.1.0 | MIT OR Apache-2.0 | alle | <https://github.com/toml-rs/toml> |
| `toml_datetime` | 1.1.3+spec-1.1.0 | MIT OR Apache-2.0 | alle | <https://github.com/toml-rs/toml> |
| `toml_edit` | 0.25.21+spec-1.1.0 | MIT OR Apache-2.0 | Linux | <https://github.com/toml-rs/toml> |
| `toml_parser` | 1.1.7+spec-1.1.0 | MIT OR Apache-2.0 | alle | <https://github.com/toml-rs/toml> |
| `toml_writer` | 1.2.0+spec-1.1.0 | MIT OR Apache-2.0 | alle | <https://github.com/toml-rs/toml> |
| `tower` | 0.5.3 | MIT | alle | <https://github.com/tower-rs/tower> |
| `tower-http` | 0.6.11 | MIT | alle | <https://github.com/tower-rs/tower-http> |
| `tower-layer` | 0.3.3 | MIT | alle | <https://github.com/tower-rs/tower> |
| `tower-service` | 0.3.3 | MIT | alle | <https://github.com/tower-rs/tower> |
| `tracing` | 0.1.44 | MIT | alle | <https://github.com/tokio-rs/tracing> |
| `tracing-attributes` | 0.1.31 | MIT | alle | <https://github.com/tokio-rs/tracing> |
| `tracing-core` | 0.1.36 | MIT | alle | <https://github.com/tokio-rs/tracing> |
| `transpose` | 0.2.3 | MIT OR Apache-2.0 | alle | <https://github.com/ejmahler/transpose> |
| `tray-icon` | 0.27.0 | MIT OR Apache-2.0 | alle | <https://github.com/tauri-apps/tray-icon> |
| `try-lock` | 0.2.5 | MIT | alle | <https://github.com/seanmonstar/try-lock> |
| `typed-path` | 0.13.0 | MIT OR Apache-2.0 | alle | <https://github.com/chipsenkbeil/typed-path> |
| `typeid` | 1.0.3 | MIT OR Apache-2.0 | alle | <https://github.com/dtolnay/typeid> |
| `typenum` | 1.20.1 | MIT OR Apache-2.0 | alle | <https://github.com/paholg/typenum> |
| `unicode-ident` | 1.0.27 | (MIT OR Apache-2.0) AND Unicode-3.0 | alle | <https://github.com/dtolnay/unicode-ident> |
| `unicode-segmentation` | 1.14.0 | MIT OR Apache-2.0 | Windows | <https://github.com/unicode-rs/unicode-segmentation> |
| `untrusted` | 0.9.0 | ISC | alle | <https://github.com/briansmith/untrusted> |
| `ureq` | 3.6.0 | MIT OR Apache-2.0 | alle | <https://github.com/algesten/ureq> |
| `ureq-proto` | 0.7.2 | MIT OR Apache-2.0 | alle | <https://github.com/algesten/ureq-proto> |
| `url` | 2.5.9 | MIT OR Apache-2.0 | alle | <https://github.com/servo/rust-url> |
| `urlpattern` | 0.6.0 | MIT | alle | <https://github.com/denoland/rust-urlpattern> |
| `utf_types` | 1.0.0 | Apache-2.0 OR MIT | alle | <https://github.com/hsivonen/utf_types> |
| `utf8_iter` | 1.1.0 | Apache-2.0 OR MIT | alle | <https://github.com/hsivonen/utf8_iter> |
| `utf8-zero` | 0.8.1 | MIT OR Apache-2.0 | alle | <https://github.com/algesten/utf8-zero> |
| `uuid` | 1.29.3 | Apache-2.0 OR MIT | alle | <https://github.com/uuid-rs/uuid> |
| `visibility` | 0.1.1 | Zlib OR MIT OR Apache-2.0 | alle | <https://github.com/danielhenrymantilla/visibility.rs> |
| `walkdir` | 2.5.1 | Unlicense/MIT | alle | <https://github.com/BurntSushi/walkdir> |
| `want` | 0.3.2 | MIT | alle | <https://github.com/seanmonstar/want> |
| `web_atoms` | 0.3.0 | MIT OR Apache-2.0 | alle | <https://github.com/servo/html5ever> |
| `web-time` | 1.1.0 | MIT OR Apache-2.0 | alle | <https://github.com/daxpedda/web-time> |
| `webkit2gtk` | 3.1.0 | MIT | Linux | <https://github.com/tauri-apps/webkit2gtk-rs> |
| `webkit2gtk-sys` | 3.1.0 | MIT | Linux | <https://github.com/tauri-apps/webkit2gtk-rs> |
| `webpki-root-certs` | 1.0.12 | CDLA-Permissive-2.0 | alle | <https://github.com/rustls/webpki-roots> |
| `webpki-roots` | 1.0.12 | CDLA-Permissive-2.0 | alle | <https://github.com/rustls/webpki-roots> |
| `webview2-com` | 0.39.1 | MIT | Windows | <https://github.com/wravery/webview2-rs> |
| `webview2-com-macros` | 0.8.1 | MIT | Windows | <https://github.com/wravery/webview2-rs> |
| `webview2-com-sys` | 0.39.1 | MIT | Windows | <https://github.com/wravery/webview2-rs> |
| `winapi-util` | 0.1.11 | Unlicense OR MIT | Windows | <https://github.com/BurntSushi/winapi-util> |
| `window-vibrancy` | 0.8.1 | Apache-2.0 OR MIT | Windows, macOS | <https://github.com/tauri-apps/tauri-plugin-vibrancy> |
| `windowfunctions` | 0.1.1 | MIT | alle | <https://github.com/HEnquist/windowfunctions-rs> |
| `windows` | 0.62.2 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows_x86_64_msvc` | 0.53.1 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-collections` | 0.3.2 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-core` | 0.62.2 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-future` | 0.3.2 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-implement` | 0.60.2 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-interface` | 0.59.3 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-link` | 0.101.0 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-link` | 0.2.1 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-numerics` | 0.3.1 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-result` | 0.4.1 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-strings` | 0.5.1 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-sys` | 0.101.0 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-sys` | 0.60.2 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-sys` | 0.61.2 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-targets` | 0.53.5 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-threading` | 0.2.1 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `windows-version` | 0.1.7 | MIT OR Apache-2.0 | Windows | <https://github.com/microsoft/windows-rs> |
| `winnow` | 1.0.5 | MIT | alle | <https://github.com/winnow-rs/winnow> |
| `writeable` | 0.6.4 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `wry` | 0.58.2 | Apache-2.0 OR MIT | alle | <https://github.com/tauri-apps/wry> |
| `x11` | 2.21.0 | MIT | Linux | <https://github.com/AltF02/x11-rs.git> |
| `x11-dl` | 2.21.0 | MIT | Linux | <https://github.com/AltF02/x11-rs.git> |
| `xattr` | 1.7.0 | MIT OR Apache-2.0 | Linux, macOS | <https://github.com/Stebalien/xattr> |
| `yoke` | 0.8.4 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `yoke-derive` | 0.8.4 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `zbus` | 5.19.0 | MIT | Linux | <https://github.com/z-galaxy/zbus/> |
| `zbus_macros` | 5.19.0 | MIT | Linux | <https://github.com/z-galaxy/zbus/> |
| `zbus_names` | 4.3.5 | MIT | Linux | <https://github.com/z-galaxy/zbus/> |
| `zcheapstr` | 1.4.0 | MIT | Linux | <https://github.com/z-galaxy/zcheapstr/> |
| `zerofrom` | 0.1.8 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `zerofrom-derive` | 0.1.8 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `zeroize` | 1.9.2 | Apache-2.0 OR MIT | alle | <https://github.com/RustCrypto/utils> |
| `zeroize_derive` | 1.5.0 | Apache-2.0 OR MIT | alle | <https://github.com/RustCrypto/utils> |
| `zerotrie` | 0.2.5 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `zerovec` | 0.11.9 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `zerovec-derive` | 0.11.7 | Unicode-3.0 | alle | <https://github.com/unicode-org/icu4x> |
| `zip` | 9.9.0 | MIT | alle | <https://github.com/zip-rs/zip2> |
| `zlib-rs` | 0.6.9 | Zlib | alle | <https://github.com/trifectatechfoundation/zlib-rs> |
| `zmij` | 1.0.23 | MIT | alle | <https://github.com/dtolnay/zmij> |
| `zvariant` | 5.15.1 | MIT | Linux | <https://github.com/z-galaxy/zbus/> |
| `zvariant_derive` | 5.15.1 | MIT | Linux | <https://github.com/z-galaxy/zbus/> |
| `zvariant_utils` | 4.2.0 | MIT | Linux | <https://github.com/z-galaxy/zbus/> |

## JavaScript-Abhängigkeiten (vollständig, generiert)

Alle 108 npm-Pakete, deren Code im Frontend-Bundle landen kann (Laufzeit-`dependencies` aus `package.json` und deren Abhängigkeiten; reine Build-Werkzeuge wie Tailwind ausgenommen).

Lizenzen: MIT (98) · 0BSD (2) · MIT OR Apache-2.0 (2) · OFL-1.1 (2) · (MIT AND Zlib) (1) · Apache-2.0 (1) · Apache-2.0 OR MIT (1) · ISC (1)

| Paket | Version | Lizenz | Quelle |
| --- | --- | --- | --- |
| `@codemirror/commands` | 6.11.2 | MIT | <https://code.haverbeke.berlin/codemirror/commands> |
| `@codemirror/language` | 6.13.1 | MIT | <https://code.haverbeke.berlin/codemirror/language> |
| `@codemirror/state` | 6.7.6 | MIT | <https://code.haverbeke.berlin/codemirror/state> |
| `@codemirror/streamparser` | 6.0.0 | MIT | <https://code.haverbeke.berlin/codemirror/streamparser> |
| `@codemirror/view` | 6.44.2 | MIT | <https://code.haverbeke.berlin/codemirror/view> |
| `@floating-ui/core` | 1.8.0 | MIT | <https://github.com/floating-ui/floating-ui> |
| `@floating-ui/dom` | 1.8.0 | MIT | <https://github.com/floating-ui/floating-ui> |
| `@floating-ui/react-dom` | 2.1.9 | MIT | <https://github.com/floating-ui/floating-ui> |
| `@floating-ui/utils` | 0.2.12 | MIT | <https://github.com/floating-ui/floating-ui> |
| `@fontsource-variable/atkinson-hyperlegible-mono` | 5.3.1 | OFL-1.1 | <https://github.com/fontsource/font-files> |
| `@fontsource-variable/atkinson-hyperlegible-next` | 5.3.1 | OFL-1.1 | <https://github.com/fontsource/font-files> |
| `@lezer/common` | 1.5.7 | MIT | <https://code.haverbeke.berlin/lezer/common> |
| `@lezer/highlight` | 1.2.5 | MIT | <https://code.haverbeke.berlin/lezer/highlight> |
| `@lezer/lr` | 1.4.13 | MIT | <https://code.haverbeke.berlin/lezer/lr> |
| `@marijn/find-cluster-break` | 1.0.4 | MIT | <https://code.haverbeke.berlin/marijn/find-cluster-break> |
| `@pdf-lib/fontkit` | 1.1.1 | MIT | <https://github.com/Hopding/fontkit> |
| `@pdf-lib/standard-fonts` | 1.0.0 | MIT | <https://github.com/Hopding/standard-fonts> |
| `@pdf-lib/upng` | 1.0.1 | MIT | <https://github.com/Hopding/upng> |
| `@radix-ui/react-accessible-icon` | 1.2.3 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-accordion` | 1.3.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-alert-dialog` | 1.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-arrow` | 1.1.20 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-aspect-ratio` | 1.2.3 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-avatar` | 1.3.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-checkbox` | 1.4.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-collapsible` | 1.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-collection` | 1.2.3 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-compose-refs` | 1.1.7 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-context` | 1.3.2 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-context-menu` | 2.4.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-dialog` | 1.3.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-direction` | 1.2.2 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-dismissable-layer` | 1.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-dropdown-menu` | 2.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-focus-guards` | 1.2.2 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-focus-scope` | 1.3.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-form` | 0.3.3 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-hover-card` | 1.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-id` | 1.1.6 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-label` | 2.1.20 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-menu` | 2.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-menubar` | 1.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-navigation-menu` | 1.4.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-one-time-password-field` | 0.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-password-toggle-field` | 0.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-popover` | 1.3.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-popper` | 1.4.3 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-portal` | 1.2.3 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-presence` | 1.1.13 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-primitive` | 2.2.3 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-progress` | 1.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-radio-group` | 1.5.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-roving-focus` | 1.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-scroll-area` | 1.4.3 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-select` | 2.4.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-separator` | 1.2.3 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-slider` | 1.6.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-slot` | 1.5.3 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-switch` | 1.4.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-tabs` | 1.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-toast` | 1.3.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-toggle` | 1.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-toggle-group` | 1.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-toolbar` | 1.2.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-tooltip` | 1.4.4 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-use-callback-ref` | 1.1.7 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-use-controllable-state` | 1.3.3 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-use-effect-event` | 0.0.7 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-use-escape-keydown` | 1.1.8 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-use-is-hydrated` | 0.1.5 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-use-layout-effect` | 1.1.6 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-use-previous` | 1.1.6 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-use-size` | 1.1.7 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/react-visually-hidden` | 1.2.16 | MIT | <https://github.com/radix-ui/primitives> |
| `@radix-ui/utils` | 0.0.5 | MIT | <https://github.com/radix-ui/primitives> |
| `@tauri-apps/api` | 2.13.0 | Apache-2.0 OR MIT | <https://github.com/tauri-apps/tauri> |
| `@tauri-apps/plugin-dialog` | 2.9.0 | MIT OR Apache-2.0 | <https://github.com/tauri-apps/plugins-workspace> |
| `@tauri-apps/plugin-log` | 2.10.2 | MIT OR Apache-2.0 | <https://github.com/tauri-apps/plugins-workspace> |
| `@types/dom-webcodecs` | 0.1.19 | MIT | <https://github.com/DefinitelyTyped/DefinitelyTyped> |
| `@types/wicg-file-system-access` | 2020.9.8 | MIT | <https://github.com/DefinitelyTyped/DefinitelyTyped> |
| `class-variance-authority` | 0.7.1 | Apache-2.0 | <https://github.com/joe-bell/cva> |
| `clsx` | 2.1.1 | MIT | <lukeed/clsx> |
| `crelt` | 1.0.7 | MIT | <https://code.haverbeke.berlin/marijn/crelt> |
| `detect-node-es` | 1.1.0 | MIT | <https://github.com/thekashey/detect-node> |
| `get-nonce` | 1.0.1 | MIT | <git@github.com:theKashey/get-nonce> |
| `html-parse-stringify` | 4.0.1 | MIT | <https://github.com/i18next/html-parse-stringify> |
| `i18next` | 27.2.11 | MIT | <https://github.com/i18next/i18next> |
| `lucide-react` | 1.89.0 | ISC | <https://github.com/lucide-icons/lucide> |
| `mp4-muxer` | 5.2.2 | MIT | <https://github.com/Vanilagy/mp4-muxer> |
| `pako` | 1.0.11 | (MIT AND Zlib) | <nodeca/pako> |
| `pdf-lib` | 1.17.1 | MIT | <https://github.com/Hopding/pdf-lib> |
| `radix-ui` | 1.8.4 | MIT | <https://github.com/radix-ui/primitives> |
| `react` | 19.3.1 | MIT | <https://github.com/react/react> |
| `react-dom` | 19.3.1 | MIT | <https://github.com/react/react> |
| `react-i18next` | 18.0.3 | MIT | <https://github.com/i18next/react-i18next> |
| `react-remove-scroll` | 2.7.2 | MIT | <https://github.com/theKashey/react-remove-scroll> |
| `react-remove-scroll-bar` | 2.3.8 | MIT | <https://github.com/theKashey/react-remove-scroll-bar> |
| `react-style-singleton` | 2.2.3 | MIT | <https://github.com/theKashey/react-style-singleton> |
| `scheduler` | 0.28.0 | MIT | <https://github.com/react/react> |
| `sonner` | 2.0.8 | MIT | <https://github.com/emilkowalski/sonner> |
| `style-mod` | 4.1.5 | MIT | <https://code.haverbeke.berlin/marijn/style-mod> |
| `tailwind-merge` | 3.7.3 | MIT | <https://github.com/dcastil/tailwind-merge> |
| `tslib` | 1.14.1 | 0BSD | <https://github.com/Microsoft/tslib> |
| `tslib` | 2.9.1 | 0BSD | <https://github.com/Microsoft/tslib> |
| `use-callback-ref` | 1.3.3 | MIT | <https://github.com/theKashey/use-callback-ref/> |
| `use-sidecar` | 1.1.3 | MIT | <https://github.com/theKashey/use-sidecar> |
| `w3c-keyname` | 2.2.8 | MIT | <https://github.com/marijnh/w3c-keyname> |
| `zustand` | 5.1.0 | MIT | <https://github.com/pmndrs/zustand> |

<!-- generated:end -->
