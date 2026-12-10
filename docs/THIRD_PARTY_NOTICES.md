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
