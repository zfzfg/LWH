#!/usr/bin/env bash
# Generates synthetic 3 s, 120 BPM click-track test fixtures in all supported
# audio formats (plan S03). Requires `ffmpeg` in PATH.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT_DIR="$REPO_ROOT/crates/lwh-core/tests/fixtures"
mkdir -p "$OUT_DIR"

FILTER="sine=frequency=110:sample_rate=22050:duration=3[pad];aevalsrc='if(lt(mod(t,0.5),0.025),sin(2*PI*(if(lt(mod(t,2.0),0.025),1760,880))*t)*exp(-mod(t,0.5)*120),0)':s=22050:d=3[clicks];[pad][clicks]amix=inputs=2:weights='0.08 0.9',volume=0.85"

TITLE="Click 120 BPM"
ARTIST="LWH Fixtures"

MASTER_WAV="$OUT_DIR/click_120bpm.wav"
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "$FILTER" -ac 1 -ar 22050 -c:a pcm_s16le "$MASTER_WAV"
ffmpeg -hide_banner -loglevel error -y -i "$MASTER_WAV" -c:a pcm_s24le "$OUT_DIR/click_120bpm_24bit.wav"
ffmpeg -hide_banner -loglevel error -y -i "$MASTER_WAV" -c:a pcm_f32le "$OUT_DIR/click_120bpm_f32.wav"
ffmpeg -hide_banner -loglevel error -y -i "$MASTER_WAV" -c:a pcm_s16be "$OUT_DIR/click_120bpm.aiff"
ffmpeg -hide_banner -loglevel error -y -i "$MASTER_WAV" -c:a flac -compression_level 8 -metadata "title=$TITLE" -metadata "artist=$ARTIST" "$OUT_DIR/click_120bpm.flac"
ffmpeg -hide_banner -loglevel error -y -i "$MASTER_WAV" -c:a libmp3lame -b:a 64k -metadata "title=$TITLE" -metadata "artist=$ARTIST" "$OUT_DIR/click_120bpm.mp3"
ffmpeg -hide_banner -loglevel error -y -i "$MASTER_WAV" -c:a libvorbis -q:a 1 -metadata "title=$TITLE" -metadata "artist=$ARTIST" "$OUT_DIR/click_120bpm.ogg"
ffmpeg -hide_banner -loglevel error -y -i "$MASTER_WAV" -c:a aac -b:a 48k -movflags +faststart -metadata "title=$TITLE" -metadata "artist=$ARTIST" "$OUT_DIR/click_120bpm.m4a"
ffmpeg -hide_banner -loglevel error -y -i "$MASTER_WAV" -c:a alac -movflags +faststart -metadata "title=$TITLE" -metadata "artist=$ARTIST" "$OUT_DIR/click_120bpm_alac.m4a"
ffmpeg -hide_banner -loglevel error -y -i "$MASTER_WAV" -c:a libopus -b:a 24k -metadata "title=$TITLE" -metadata "artist=$ARTIST" "$OUT_DIR/click_120bpm.opus"

ls -lh "$OUT_DIR"
