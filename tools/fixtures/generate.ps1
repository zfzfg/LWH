# Generates synthetic 3 s, 120 BPM click-track test fixtures in all supported
# audio formats (plan S03). Requires `ffmpeg` in PATH.
# Usage: pwsh/powershell -ExecutionPolicy Bypass -File tools/fixtures/generate.ps1

$ErrorActionPreference = 'Stop'

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '../..')
$OutDir = Join-Path $RepoRoot 'crates/lwh-core/tests/fixtures'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

# 3 s @ 120 BPM = 6 beats (every 0.5 s), mono, 22 050 Hz.
# Beat 1 (0.0 s) and beat 5 (2.0 s) are accented (1760 Hz) vs 880 Hz on other beats,
# mixed with a quiet 110 Hz pad so compressed encoders don't strip trailing silence.
$Filter = @(
    "sine=frequency=110:sample_rate=22050:duration=3[pad];",
    "aevalsrc='if(lt(mod(t,0.5),0.025),sin(2*PI*(if(lt(mod(t,2.0),0.025),1760,880))*t)*exp(-mod(t,0.5)*120),0)':s=22050:d=3[clicks];",
    "[pad][clicks]amix=inputs=2:weights='0.08 0.9',volume=0.85"
) -join ''

$Title = 'Click 120 BPM'
$Artist = 'LWH Fixtures'

function Invoke-Ffmpeg {
    param([string[]]$ArgsList)
    & ffmpeg -hide_banner -loglevel error -y @ArgsList
    if ($LASTEXITCODE -ne 0) {
        throw "ffmpeg failed with exit code $LASTEXITCODE"
    }
}

$MasterWav = Join-Path $OutDir 'click_120bpm.wav'
Invoke-Ffmpeg @('-f', 'lavfi', '-i', $Filter, '-ac', '1', '-ar', '22050', '-c:a', 'pcm_s16le', $MasterWav)

# Additional WAV variants (24-bit and 32-bit float)
Invoke-Ffmpeg @('-i', $MasterWav, '-c:a', 'pcm_s24le', (Join-Path $OutDir 'click_120bpm_24bit.wav'))
Invoke-Ffmpeg @('-i', $MasterWav, '-c:a', 'pcm_f32le', (Join-Path $OutDir 'click_120bpm_f32.wav'))

# AIFF
Invoke-Ffmpeg @('-i', $MasterWav, '-c:a', 'pcm_s16be', (Join-Path $OutDir 'click_120bpm.aiff'))

# FLAC (with metadata)
Invoke-Ffmpeg @('-i', $MasterWav, '-c:a', 'flac', '-compression_level', '8', '-metadata', "title=$Title", '-metadata', "artist=$Artist", (Join-Path $OutDir 'click_120bpm.flac'))

# MP3 (low bitrate CBR 64k, ID3 tags)
Invoke-Ffmpeg @('-i', $MasterWav, '-c:a', 'libmp3lame', '-b:a', '64k', '-metadata', "title=$Title", '-metadata', "artist=$Artist", (Join-Path $OutDir 'click_120bpm.mp3'))

# OGG Vorbis (low quality -q 1, Vorbis comments)
Invoke-Ffmpeg @('-i', $MasterWav, '-c:a', 'libvorbis', '-q:a', '1', '-metadata', "title=$Title", '-metadata', "artist=$Artist", (Join-Path $OutDir 'click_120bpm.ogg'))

# AAC / M4A (low bitrate 48k, iTunes metadata)
Invoke-Ffmpeg @('-i', $MasterWav, '-c:a', 'aac', '-b:a', '48k', '-movflags', '+faststart', '-metadata', "title=$Title", '-metadata', "artist=$Artist", (Join-Path $OutDir 'click_120bpm.m4a'))

# ALAC / M4A
Invoke-Ffmpeg @('-i', $MasterWav, '-c:a', 'alac', '-movflags', '+faststart', '-metadata', "title=$Title", '-metadata', "artist=$Artist", (Join-Path $OutDir 'click_120bpm_alac.m4a'))

# Opus (low bitrate 24k; Opus natively operates at 48 kHz)
Invoke-Ffmpeg @('-i', $MasterWav, '-c:a', 'libopus', '-b:a', '24k', '-metadata', "title=$Title", '-metadata', "artist=$Artist", (Join-Path $OutDir 'click_120bpm.opus'))

Write-Host "Generated fixtures in $OutDir"
Get-ChildItem $OutDir | Select-Object Name, Length | Format-Table -AutoSize
