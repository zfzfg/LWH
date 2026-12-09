# Audio Test Fixtures

Synthetische, lizenzfreie Testdateien für `lwh-core` (Plan S03, §4.2: keine urheberrechtlich geschützten Audios im Repo).

## Inhalt

Alle Dateien unter `crates/lwh-core/tests/fixtures/` stellen denselben synthetischen **3-s-Klick-Track bei 120 BPM** (Mono, 22 050 Hz außer Opus mit nativen 48 000 Hz, niedrige Bitrate) mit Akzent auf Schlag 1 dar:

- `click_120bpm.wav` (PCM 16-bit LE)
- `click_120bpm_24bit.wav` (PCM 24-bit LE)
- `click_120bpm_f32.wav` (PCM 32-bit Float LE)
- `click_120bpm.aiff` (PCM 16-bit BE)
- `click_120bpm.flac` (FLAC)
- `click_120bpm.mp3` (MP3 CBR 64 kbps)
- `click_120bpm.ogg` (Ogg Vorbis)
- `click_120bpm.m4a` (AAC-LC 48 kbps in MP4)
- `click_120bpm_alac.m4a` (ALAC in MP4)
- `click_120bpm.opus` (Opus 24 kbps in Ogg)

## Neu erzeugen

Erfordert `ffmpeg` im `PATH`:

- **Windows (PowerShell):** `powershell -ExecutionPolicy Bypass -File tools/fixtures/generate.ps1`
- **macOS / Linux:** `bash tools/fixtures/generate.sh`
