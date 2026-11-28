#!/usr/bin/env python3
"""Round 6 probe: where are the Clavinet's comb notches?

The D6's bridge pickup sits about 1/5 of the way along the speaking length, so
a tap there nulls every 5th partial (n = 5, 10, 15). This reads the rendered
notes and the reference, and reports the partials that the spectrum itself marks
as local minima (>= 6 dB below both neighbours), next to the n = 5k prediction.

The shipped default is pickups A+B, and the centre pickup (34% of the speaking
length) fills part of A's null, so the table reports the *bridge alone* as well
as the shipped sum.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT.parent / "analog" / "tools"))
import measure as M  # noqa: E402

REF = ROOT / "tools" / "out" / "ref_clav"
AFTER = ROOT / "tools" / "out" / "synth_clav_r6_after"
BEFORE = ROOT / "tools" / "out" / "synth_clav_r6_before"
NOTES = [48, 60, 67]


def cond(path):
    x, sr = M.load_mono(path, target_sr=48000)
    s, e = M.find_note(x, sr)
    x = x[s:e]
    return x / np.max(np.abs(x)), sr


def levels(x, sr, f0, count=22):
    n = min(len(x), int(0.5 * sr))
    size = 1 << 19
    mag = np.abs(np.fft.rfft(x[:n] * np.hanning(n), n=size))
    freqs = np.fft.rfftfreq(size, 1.0 / sr)
    out = {}
    for k in range(1, count + 1):
        t = k * f0
        if t > 0.45 * sr:
            break
        lo, hi = t * 2 ** (-0.6 / 12), t * 2 ** (0.6 / 12)
        sel = np.where((freqs >= lo) & (freqs <= hi))[0]
        if sel.size == 0:
            continue
        i = int(sel[np.argmax(mag[sel])])
        _, m = M._parabolic(freqs, mag, i)
        out[k] = 20 * np.log10(max(1e-12, m))
    if not out:
        return out
    top = max(out.values())
    return {k: v - top for k, v in out.items()}


def minima(level, drop_db=6.0):
    ns = sorted(level)
    hits = []
    for i in range(1, len(ns) - 1):
        n = ns[i]
        if n not in level:
            continue
        prev = level[ns[i - 1]]
        nxt = level[ns[i + 1]]
        if level[n] < prev - drop_db and level[n] < nxt - drop_db:
            hits.append(n)
    return hits


def main() -> int:
    print("predicted bridge-pickup nulls (1/5 of the speaking length): n = 5k -> 5, 10, 15, 20\n")
    print("| note | source | partials >= 6 dB below both neighbours |")
    print("|---|---|---|")
    for note in NOTES:
        nominal = 440 * 2 ** ((note - 69) / 12)
        for name, d in (("reference", REF), ("model (round 5)", BEFORE), ("model (round 6, A+B)", AFTER)):
            p = d / f"clavinet_n{note}_v45.wav"
            if not p.exists():
                continue
            x, sr = cond(p)
            lv = levels(x, sr, nominal)
            print(f"| {note} | {name} | {minima(lv)} |")
        # The bridge pickup alone: same engine, mode A.
        bridge = ROOT / "tools" / "out" / "clav_comb"
        p = bridge / f"clavinet_n{note}_v45.wav"
        if p.exists():
            x, sr = cond(p)
            lv = levels(x, sr, nominal)
            print(f"| {note} | model (round 6, A only) | {minima(lv)} |")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
