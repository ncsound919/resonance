#!/usr/bin/env python3
"""Round 6 probe, part 2: measure the Clavinet's release pitch drop.

Reads the renders written by `bun tools/clav_release.ts` and measures the glide
with an analytic-signal estimator: band-limit the fundamental, take the Hilbert
transform over a long context, and read the median instantaneous frequency over
a 25 ms window. The 0 st and the dropped renders are measured with the same
estimator over the same window, so any estimator bias cancels in the ratio.

The ramp is 45 ms and linear in semitones, so over the window [p0, p1] the
expected mean pitch is the exact integral of 2^(d p / 12); that is printed next
to the measurement.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from scipy.signal import butter, hilbert, sosfilt

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT.parent / "analog" / "tools"))
import measure as M  # noqa: E402

OUT = ROOT / "tools" / "out" / "rel"
NOTES = [48, 55, 60, 67]
DROPS = [0, -1, -2, -3, -4]
RAMP = 0.045
OFF = 0.40
WINDOW = (0.35, 0.90)
CTX = 2048


def mean_freq(x: np.ndarray, sr: int, f0: float, start: float, length: float) -> float:
    a = int(start * sr)
    n = int(length * sr)
    seg = x[a - CTX:a + n + CTX]
    sos = butter(6, [f0 * 0.78 / (sr / 2), f0 * 1.25 / (sr / 2)], btype="band", output="sos")
    y = sosfilt(sos, seg)[CTX:CTX + n]
    z = hilbert(y)
    phase = np.unwrap(np.angle(z))
    edge = max(4, n // 10)
    inst = np.diff(phase[edge:-edge]) * (sr / (2 * np.pi))
    return float(np.median(inst))


def expected_drop(drop: float, p0: float, p1: float) -> float:
    if drop == 0:
        return 0.0
    k = drop * np.log(2) / 12
    r0, r1 = np.exp(k * p0), np.exp(k * p1)
    return float(12 * np.log2((r1 - r0) / ((p1 - p0) * k)))


def main() -> int:
    p0, p1 = WINDOW
    length = (p1 - p0) * RAMP
    print(f"window {p0:.2f}-{p1:.2f} of the 45 ms ramp ({1000 * length:.1f} ms), "
          f"notes {NOTES}, control {DROPS} st\n")
    print("| note | control (st) | held f (Hz) | measured mean f (Hz) | measured drop (st) | expected (st) |")
    print("|---|---|---|---|---|---|")
    errs = []
    for note in NOTES:
        nominal = 440 * 2 ** ((note - 69) / 12)
        for drop in DROPS:
            path = OUT / f"clav_n{note}_drop{str(drop).replace('-', 'm')}.wav"
            x, sr = M.load_mono(path, target_sr=48000)
            held = mean_freq(x, sr, nominal, 0.2, 0.04)
            rel = mean_freq(x, sr, nominal, OFF + p0 * RAMP, length)
            measured = 12 * np.log2(rel / nominal)
            expect = expected_drop(drop, p0, p1)
            if drop != 0:
                errs.append(abs(measured - expect))
            print(f"| {note} | {drop} | {held:.1f} | {rel:.1f} | {measured:+.2f} | {expect:+.2f} |")
    print(f"\nmean |measured - expected| over the dropped cells: {np.mean(errs):.2f} st")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
