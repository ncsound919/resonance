#!/usr/bin/env python3
"""Fit the Clavinet's string-decay law from the CC-BY reference.

Pools every per-partial T60 that measure.py reports on the reference cells and
fits

    T60(n, f0) = A * (f0 / 130.81)^-p * n^-q

with notes 48/55/60 used for the fit and note 67 held out. The transposition of
each zone is recorded: the samples are played up to 4 semitones away from their
recorded pitch, so a cell's time axis is scaled by 2^(semitones/12) and the
measured T60 is that of a *constant-Q* string at the played note, which is the
same assumption the waveguide makes.

    python tools/fit_clav.py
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
VELOCITY = 45
FIT_NOTES = [48, 55, 60]
HELD_OUT = 67


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ref-dir", default=str(ROOT / "tools" / "out" / "ref_clav"))
    ap.add_argument("--json", default=None)
    args = ap.parse_args()

    rows = []
    for note in NOTES:
        path = Path(args.ref_dir) / f"clavinet_n{note}_v{VELOCITY}.wav"
        a = M.analyse(path, f0=None)
        for d in a["decays"]:
            if d["t60"] > 0:
                rows.append({"note": note, "f0": a["f0"], "n": d["n"],
                             "t60": d["t60"], "r": d["r"]})
        print(f"{note}: f0 {a['f0']:7.2f}  T60 "
              f"{ {d['n']: round(d['t60'], 2) for d in a['decays'] if d['t60'] > 0} }")

    fit = [r for r in rows if r["note"] in FIT_NOTES]
    X = np.array([[1.0, np.log(r["f0"] / 130.81), np.log(r["n"])] for r in fit])
    y = np.log([r["t60"] for r in fit])
    coef, *_ = np.linalg.lstsq(X, y, rcond=None)
    A, p, q = float(np.exp(coef[0])), float(-coef[1]), float(-coef[2])
    print(f"\nT60 = {A:.2f} s * (f0/130.81)^-{p:.3f} * n^-{q:.3f}   "
          f"({len(fit)} partials on notes {FIT_NOTES})")

    pred_all = np.exp(np.array(
        [[1.0, np.log(r["f0"] / 130.81), np.log(r["n"])] for r in rows]) @ coef)
    for note in NOTES:
        sub = [i for i, r in enumerate(rows) if r["note"] == note]
        if not sub:
            continue
        res = np.log(pred_all[sub] / np.array([rows[i]["t60"] for i in sub]))
        tag = " (held out)" if note == HELD_OUT else ""
        print(f"  note {note}{tag}: n={len(sub)}  mean |ln(pred/meas)| "
              f"{np.mean(np.abs(res)):.3f}  measured mean "
              f"{np.mean([rows[i]['t60'] for i in sub]):.2f} -> "
              f"predicted {np.mean(pred_all[sub]):.2f} s")

    # Flat-per-partial variant (q = 0), which is what the waveguide can do now
    # that the loop filter is above the audible band.
    X0 = np.array([[1.0, np.log(r["f0"] / 130.81)] for r in fit])
    c0, *_ = np.linalg.lstsq(X0, y, rcond=None)
    A0, p0 = float(np.exp(c0[0])), float(-c0[1])
    print(f"\nflat variant (q = 0): T60 = {A0:.3f} s * (f0/130.81)^-{p0:.3f}")
    pred0 = np.exp(np.array([[1.0, np.log(r["f0"] / 130.81)] for r in rows]) @ c0)
    for note in NOTES:
        sub = [i for i, r in enumerate(rows) if r["note"] == note]
        if not sub:
            continue
        res = np.log(pred0[sub] / np.array([rows[i]["t60"] for i in sub]))
        tag = " (held out)" if note == HELD_OUT else ""
        print(f"  note {note}{tag}: mean |ln err| {np.mean(np.abs(res)):.3f}")

    if args.json:
        Path(args.json).write_text(json.dumps(
            {"rows": rows, "A": A, "p": p, "q": q, "A_flat": A0, "p_flat": p0},
            indent=1), encoding="utf-8")

    # L1-optimal flat law on the fit notes: minimise exactly what is scored,
    # the mean |ln(model/reference)| per cell, pooled over the cells in the fit
    # set. The LS fit above is dominated by the six C4 partials; this one is not
    # moved by any single outlier partial.
    from itertools import product

    cells_fit = {}
    for r in fit:
        cells_fit.setdefault((r["note"], r["f0"]), []).append(r["t60"])
    best = None
    for p_try in np.arange(0.2, 1.6, 0.005):
        # closed form for A at fixed p, in L1: the weighted median
        target = []
        for (note, f0), ts in cells_fit.items():
            for t in ts:
                target.append(np.log(t) + p_try * np.log(f0 / 130.81))
        A_try = float(np.exp(np.median(target)))
        err = 0.0
        for (note, f0), ts in cells_fit.items():
            pred = A_try * (f0 / 130.81) ** (-p_try)
            err += np.mean([abs(np.log(pred / t)) for t in ts])
        err /= len(cells_fit)
        if best is None or err < best[0]:
            best = (err, A_try, float(p_try))
    err, AL, pL = best
    print(f"\nL1 (scored-metric) flat law on the fit notes: "
          f"T60 = {AL:.3f} s * (f0/130.81)^-{pL:.3f}   fit error {err:.3f}")
    for note in NOTES:
        sub = [r for r in rows if r["note"] == note]
        if not sub:
            continue
        f0 = sub[0]["f0"]
        pred = AL * (f0 / 130.81) ** (-pL)
        e = np.mean([abs(np.log(pred / r["t60"])) for r in sub])
        tag = " (held out)" if note == HELD_OUT else ""
        print(f"  note {note}{tag}: mean |ln err| {e:.3f}")
    if args.json:
        d = json.loads(Path(args.json).read_text(encoding="utf-8"))
        d.update({"A_l1": AL, "p_l1": pL})
        Path(args.json).write_text(json.dumps(d, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
