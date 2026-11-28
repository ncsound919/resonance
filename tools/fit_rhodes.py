#!/usr/bin/env python3
"""Fit the Rhodes tine decay law from the *unlooped* jRhodes3d reference.

The study's original Rhodes reference (jRhodes3c) is looped: its amplitude is
held after the loop point, so `measure.py` reports no T60 at all. jRhodes3d is
the full-length sibling of the same instrument, so its partial envelopes are the
instrument's own decay. This script measures them and fits a damping law.

What is measured, per cell:

  * harmonic T60s   -> the pickup's distortion products at k f0
  * tine modal T60s -> the cantilever peaks at 6.267 f0 and 17.55 f0
  * tonebar T60s    -> the tonebar peaks at 2.72 f0 and 5.41 f0

All four use measure.py's heterodyne estimator unchanged (T60 = 0 means "not
measurable here"), so a number from this script is directly comparable to the
per-partial table in docs/REFERENCE_MATCH.md.

Partial selection: a harmonic is only used when its peak is within LEVEL_FLOOR_DB
of the cell's strongest partial. The jRhodes3d takes are 16-bit and treble
boosted, so a partial 45+ dB down is under the noise floor: its heterodyned
"envelope" is then the noise's slow drift, which fits a long, meaningless T60
(that is how the first pass got 17 s at harmonic 10 of C4).

The output is a law T60_1(f0, velocity) that the engine evaluates at note
construction time; the fit uses notes 48/55/60 and reports note 67 held out.

    python tools/fit_rhodes.py                 # fit + print tables
    python tools/fit_rhodes.py --json out.json
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT.parent / "analog" / "tools"))
import measure as M  # noqa: E402

NOTES = [48, 55, 60, 67]
VELS = [45, 95]
FIT_NOTES = [48, 55, 60]
HELD_OUT = 67
DUR_MS = 4000.0        # full four seconds: a long tine needs a long window
LEVEL_FLOOR_DB = 40.0  # harmonics weaker than this are under the noise floor
TINE_RATIOS = [1.0, 6.267, 17.55]
TONEBAR_RATIOS = [1.0, 2.72, 5.41]


def level_f0(x: np.ndarray, sr: int, nominal: float) -> float:
    """Frequency of the peak nearest the nominal note (the autocorrelation f0
    picks a sub-octave on Rhodes material)."""
    n = min(len(x), int(1.0 * sr))
    size = 1 << 19
    mag = np.abs(np.fft.rfft(x[:n] * np.hanning(n), n=size))
    freqs = np.fft.rfftfreq(size, 1.0 / sr)
    lo, hi = nominal * 2 ** (-70 / 1200), nominal * 2 ** (70 / 1200)
    sel = np.where((freqs >= lo) & (freqs <= hi))[0]
    if sel.size == 0:
        return nominal
    i = int(sel[np.argmax(mag[sel])])
    f, _ = M._parabolic(freqs, mag, i)
    return float(f)


def conditioned(path: Path, nominal: float) -> tuple[np.ndarray, int, float]:
    x, sr = M.load_mono(path, target_sr=48000)
    start, end = M.find_note(x, sr)
    x = x[start:end]
    peak = np.max(np.abs(x))
    if peak > 0:
        x = x / peak
    f0 = level_f0(x, sr, nominal)
    # Refine on the harmonic ladder: harmonics are exact integer multiples of
    # the tine's fundamental, so a joint f0/B fit over them recovers the pitch
    # to well under a cent where the raw fundamental peak (broadened by the
    # tonebar beat) is several cents uncertain.
    fit_f0, _ = M.fit_f0_and_B(M.partials(x, sr, f0, count=10))
    if fit_f0 > 0 and abs(1200 * np.log2(fit_f0 / f0)) < 30:
        f0 = fit_f0
    return x, sr, f0


def t60_at(x: np.ndarray, sr: int, freq: float) -> dict:
    """measure.py's heterodyne T60 for one arbitrary frequency."""
    if freq <= 0 or freq >= 0.45 * sr:
        return {"t60": 0.0, "r": 0.0}
    out = M.partial_decays(x, sr, freq, count=1, dur_ms=DUR_MS)
    d = out[0] if out else {"t60": 0.0, "r": 0.0}
    return {"t60": round(d["t60"], 3), "r": round(d["r"], 3)}


def analyse_cell(x: np.ndarray, sr: int, f0: float) -> dict:
    # unfiltered peak list: the level filter needs every harmonic's magnitude,
    # including the ones measure.partials would drop on its own floor.
    parts = M.partials(x, sr, f0, count=14, floor_db=200.0)
    top = max((p["magDb"] for p in parts), default=0.0)
    decays = {d["n"]: d for d in M.partial_decays(x, sr, f0, count=14, dur_ms=DUR_MS)}

    harmonics = {}
    for p in parts:
        d = decays.get(p["n"])
        if d is None or d["t60"] <= 0:
            continue
        usable = (p["magDb"] - top) >= -LEVEL_FLOOR_DB
        harmonics[p["n"]] = {
            "t60": round(d["t60"], 3), "r": round(d["r"], 3),
            "levelDb": round(p["magDb"] - top, 1), "usable": bool(usable),
        }

    tine = {}
    for i, r in enumerate(TINE_RATIOS):
        d = t60_at(x, sr, f0 * r)
        tine[i] = {"ratio": r, "f": round(f0 * r, 1), **d}
    bar = {}
    for i, r in enumerate(TONEBAR_RATIOS):
        d = t60_at(x, sr, f0 * r)
        bar[i] = {"ratio": r, "f": round(f0 * r, 1), **d}
    return {"f0": round(f0, 2), "harmonics": harmonics, "tine": tine, "tonebar": bar}


def fundamental_estimates(cell: dict) -> dict[int, float]:
    """T60_1 implied by each usable harmonic under T60_n = T60_1 / n."""
    out = {}
    for n_str, d in cell["harmonics"].items():
        n = int(n_str)
        if n >= 2 and d["usable"]:
            out[n] = n * d["t60"]
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ref-dir", default=str(ROOT / "tools" / "out" / "ref_rhodes3d"))
    ap.add_argument("--json", default=None)
    args = ap.parse_args()

    ref_dir = Path(args.ref_dir)
    cells: dict[str, dict] = {}
    nominal = {n: 440.0 * 2 ** ((n - 69) / 12) for n in NOTES}

    print("== reference cells (unlooped jRhodes3d, mono no-crossfade) ==")
    for note in NOTES:
        for vel in VELS:
            path = ref_dir / f"rhodes_n{note}_v{vel}.wav"
            x, sr, f0 = conditioned(path, nominal[note])
            a = analyse_cell(x, sr, f0)
            a["f0_nominal"] = round(nominal[note], 2)
            a["cents"] = round(1200 * np.log2(a["f0"] / nominal[note]), 2)
            cells[f"rhodes/{note}/{vel}"] = a
            est = fundamental_estimates(a)
            med = float(np.median(list(est.values()))) if est else 0.0
            a["t60_1_estimate"] = round(med, 2)
            a["t60_1_by_n"] = {str(n): round(v, 2) for n, v in est.items()}
            tine1 = a["tine"][1]["t60"]
            print(f"{note}/{vel}  f0 {a['f0']:7.2f} ({a['cents']:+.1f} ct)  "
                  f"T60_1 {med:5.1f} s from {a['t60_1_by_n']}")
            print(f"         harmonics "
                  f"{ {n: (d['t60'], d['levelDb']) for n, d in a['harmonics'].items()} }")
            print(f"         tine 6.27x {tine1:5.2f} s (x6.27 = {tine1 * 6.267:5.1f})   "
                  f"bar 2.72x {a['tonebar'][1]['t60']:5.2f} 5.41x {a['tonebar'][2]['t60']:5.2f}")

    # ---- fit T60_1 = A * (f0/130.81)^-p * exp(b * v_norm) -------------------
    rows = []
    for key, a in cells.items():
        note = int(key.split("/")[1])
        vel = int(key.split("/")[2])
        for n, t1 in fundamental_estimates(a).items():
            rows.append({"note": note, "vel": vel, "f0": a["f0"], "n": n, "t1": t1})
    fit_rows = [r for r in rows if r["note"] in FIT_NOTES]
    X = np.asarray([[1.0, np.log(r["f0"] / 130.81), r["vel"] / 127.0] for r in fit_rows])
    y = np.asarray([np.log(r["t1"]) for r in fit_rows])
    coef, *_ = np.linalg.lstsq(X, y, rcond=None)
    A, p, b = float(np.exp(coef[0])), float(-coef[1]), float(coef[2])
    pred = np.exp(np.asarray([[1.0, np.log(r["f0"] / 130.81), r["vel"] / 127.0]
                              for r in rows]) @ coef)
    all_y = np.asarray([np.log(r["t1"]) for r in rows])
    resid = np.log(pred / np.exp(all_y))
    print("\n== fitted tine law (fit notes 48/55/60) ==")
    print(f"T60_1 = {A:.2f} s * (f0/130.81)^-{p:.3f} * exp({b:+.3f} * v_norm)")
    for note in NOTES:
        sub = [i for i, r in enumerate(rows) if r["note"] == note]
        tag = " (held out)" if note == HELD_OUT else ""
        print(f"  note {note}{tag}: n={len(sub)}  mean |ln(pred/meas)| "
              f"{np.mean(np.abs(resid[sub])):.3f}  "
              f"T60_1 measured {np.mean([rows[i]['t1'] for i in sub]):5.1f} -> "
              f"predicted {np.mean([pred[i] for i in sub]):5.1f} s")
    print(f"  fit-note rms log error {np.sqrt(np.mean(resid[[i for i, r in enumerate(rows) if r['note'] in FIT_NOTES]] ** 2)):.3f}")

    payload = {"cells": cells,
               "law": {"A": A, "p": p, "velExponent": b,
                       "form": "T60_1 = A*(f0/130.81)^-p*exp(b*velocityNorm)"},
               "fitRmsLog": float(np.sqrt(np.mean(resid ** 2)))}
    if args.json:
        Path(args.json).write_text(json.dumps(payload, indent=1), encoding="utf-8")
        print(f"\nwrote {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
