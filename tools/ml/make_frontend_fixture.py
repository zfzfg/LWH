"""Reference log-mel spectrogram for the Beat This! front-end parity test (plan S14).

Computes the upstream `LogMelSpect` (torchaudio MelSpectrogram, CPJKU/beat_this
@ b95c8ab0c58c2d9fcfd40508ae8dffbc05ac4f5c) of a deterministic synthetic signal
that `crates/lwh-core/src/analysis/beat_this.rs` regenerates bit-for-bit, and
writes every 5th frame to
`crates/lwh-core/tests/fixtures/beat_this/frontend_reference.json`.

Run (needs torch + torchaudio, CPU wheels are enough):
    python tools/ml/make_frontend_fixture.py
"""

import json
import math
import pathlib

import numpy as np
import torch
import torchaudio

SR = 22050
SECONDS = 2.0


def signal() -> np.ndarray:
    n = int(SR * SECONDS)
    out = np.zeros(n, dtype=np.float64)
    for i in range(n):
        t = i / SR
        v = 0.4 * math.sin(2 * math.pi * 220.0 * t)
        v += 0.25 * math.sin(2 * math.pi * 3150.5 * t) * (0.5 + 0.5 * math.sin(2 * math.pi * 1.5 * t))
        # A decaying 110 Hz click every 0.5 s.
        tc = t % 0.5
        v += 0.6 * math.sin(2 * math.pi * 110.0 * tc) * math.exp(-tc * 40.0)
        out[i] = v
    return out.astype(np.float32)


def main() -> None:
    mel = torchaudio.transforms.MelSpectrogram(
        sample_rate=SR,
        n_fft=1024,
        hop_length=441,
        f_min=30,
        f_max=11000,
        n_mels=128,
        mel_scale="slaney",
        normalized="frame_length",
        power=1,
    )
    x = torch.tensor(signal(), dtype=torch.float32)
    spect = torch.log1p(1000 * mel(x).T).numpy()
    frames = list(range(0, spect.shape[0], 5))
    if frames[-1] != spect.shape[0] - 1:
        frames.append(spect.shape[0] - 1)
    payload = {
        "source": "torchaudio MelSpectrogram as in CPJKU/beat_this LogMelSpect",
        "torch": torch.__version__,
        "torchaudio": torchaudio.__version__,
        "seconds": SECONDS,
        "frame_count": int(spect.shape[0]),
        "frames": frames,
        "rows": [[round(float(v), 5) for v in spect[f]] for f in frames],
    }
    out = pathlib.Path(__file__).resolve().parents[2] / "crates/lwh-core/tests/fixtures/beat_this/frontend_reference.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {out} ({len(frames)} frames of {spect.shape[0]})")


if __name__ == "__main__":
    main()
