#!/usr/bin/env python3
"""Fit the two Wurlitzer tables that round 4 uses, from the reference recordings.

The engine (src/audio/engines/wurlitzer.ts) carries:

  * a per-partial damping law
        T60(n) = A (261.63/f0)^p exp(c1 ln n + c2 ln^2 n) exp(v (vel-70)/50)
    fitted to the reference's measured per-partial T60 on the FIT NOTES ONLY;
  * two partial-level tables (mp at velocity 45, ff at 95), set from the
    reference's measured partial magnitudes at C4 and corrected per partial by
    the model's own static transduction response (measured on a render).

    python tools/fit_wurli.py --t60       # prints A, p, c1, c2, v + residuals
    python tools/fit_wurli.py --levels    # rendered vs reference partial levels

Both sides are measured with analog/tools/measure.py, the frozen tool the study
uses. Requires tools/out/ref/ (python tools/build_refs.py) and, for --levels,
tools/out/synth/ (bun tools/render_note.ts --all).
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import minimize

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT.parent / "analog" / "tools"))
import measure as M  # noqa: E402

REF = ROOT / "tools" / "out" / "ref"
SYNTH = ROOT / "tools" / "out" / "synth"
FIT_NOTES = (48, 55, 60)
HELD_OUT = 67
VELS = (45, 95)


def t60_cells() -> dict[tuple[int, int], tuple[float, dict[int, float]]]:
    cells = {}
    for note in (*FIT_NOTES, HELD_OUT):
        f0 = 440 * 2 ** ((note - 69) / 12)
        for vel in VELS:
            path = REF / f"wurlitzer_n{note}_v{vel}.wav"
            if not path.exists():
                raise SystemExit(f"missing {path}: run python tools/build_refs.py")
            a = M.analyse(path)
            cells[(note, vel)] = (f0, {d["n"]: d["t60"] for d in a["decays"] if d["t60"] > 0})
    return cells


def t60_law(cells) -> int:
    def predict(th, f0, n, vel):
        logA, p, c1, c2, v = th
        L = np.log(n)
        return np.exp(logA - p * np.log(f0 / 261.63) + c1 * L + c2 * L * L + v * (vel - 70) / 50.0)

    def metric(th, keys):
        errs = []
        for key in keys:
            f0, ref = cells[key]
            errs.append(np.mean([abs(np.log(predict(th, f0, n, key[1]) / t)) for n, t in ref.items()]))
        return float(np.mean(errs))

    fit_keys = [(n, v) for n in FIT_NOTES for v in VELS]
    best = None
    for seed in range(12):
        rng = np.random.default_rng(seed)
        x0 = np.array([np.log(4.0), 0.35, 0.45, 0.0, 0.0]) + (0 if seed == 0 else rng.normal(0, 0.4, 5))
        r = minimize(lambda t: metric(t, fit_keys), x0, method="Nelder-Mead",
                     options={"maxiter": 60000, "maxfev": 60000, "xatol": 1e-8, "fatol": 1e-10})
        if best is None or r.fun < best.fun:
            best = r
    th = best.x
    print("shipped constants for wurlitzer.ts:")
    print(f"  T60_A      = {np.exp(th[0]):.2f}")
    print(f"  T60_PITCH  = {th[1]:.3f}")
    print(f"  T60_N      = {th[2]:.3f}")
    print(f"  T60_N2     = {th[3]:.3f}")
    print(f"  T60_VEL    = {th[4]:.3f}")
    print(f"\nfit notes {FIT_NOTES}: {metric(th, fit_keys):.3f}")
    print(f"held-out note {HELD_OUT}: {metric(th, [(HELD_OUT, v) for v in VELS]):.3f}")
    for note in (*FIT_NOTES, HELD_OUT):
        for vel in VELS:
            f0, ref = cells[(note, vel)]
            pred = " ".join("%d:%.2f" % (n, predict(th, f0, n, vel)) for n in sorted(ref))
            got = " ".join("%d:%.2f" % (n, t) for n, t in sorted(ref.items()))
            print(f"  {note}/{vel}  ref {got}\n           law {pred}")
    return 0


def levels() -> int:
    for vel in VELS:
        ref_path = REF / f"wurlitzer_n60_v{vel}.wav"
        syn_path = SYNTH / f"wurlitzer_n60_v{vel}.wav"
        if not syn_path.exists():
            raise SystemExit(f"missing {syn_path}: run bun tools/render_note.ts --all")
        ref = M.analyse(ref_path)
        tst = M.analyse(syn_path)
        rm = {p["n"]: p["magDb"] for p in ref["partials"]}
        tm = {p["n"]: p["magDb"] for p in tst["partials"]}
        rb, tb = max(rm.values()), max(tm.values())
        print(f"\n60/{vel}  (dB relative to the strongest partial; delta = ref - model)")
        print("  n   ref   model  delta")
        for n in sorted(rm):
            r = rm[n] - rb
            t = tm.get(n, -99.0) - tb
            print("  %2d %+5.0f %+6.0f %+6.1f" % (n, r, t, r - t))
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--t60", action="store_true")
    ap.add_argument("--levels", action="store_true")
    args = ap.parse_args()
    if args.t60:
        return t60_law(t60_cells())
    if args.levels:
        return levels()
    ap.error("pick --t60 or --levels")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
