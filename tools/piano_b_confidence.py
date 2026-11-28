#!/usr/bin/env python3
"""Can the piano's inharmonicity B be resolved from the Splendid Grand?

docs/REFERENCE_MATCH.md records a contradiction: the corrected joint f0/B fit
reads B = 1.69e-5 on the PP layer at C3 and 1.04e-4 on the MF layer a semitone
*dynamic* apart, and -1.19e-4 at G4/vel95. B is a property of the string, so it
cannot depend on how hard the key is struck, and a negative B is not physical
for a stiff string. The study left the constant alone rather than average the
disagreement away; this script asks whether the numbers are resolvable at all.

Per cell it reports, next to measure.py's own number:

  * n, r2   how many partials the fit used and how well a stiff-string ladder
            explains them (y = f_n^2/n^2 against x = n^2)
  * SE(B)   1-sigma standard error of the slope, propagated through
            B = slope/intercept
  * jack    leave-one-out spread of B
  * levels  the level of every partial relative to the strongest, and the
            weakest one the fit accepted (measure.partials' floor is -50 dB)

and then repeats the fit with the outliers rejected (iterative 3-sigma clipping
on the y-residual, MAD-scaled). The two fits answer different questions:

  the *unfiltered* fit is measure.py's definition, i.e. the number the study
  scored; the *robust* fit shows whether a consistent stiff-string ladder exists
  in the same data once a noise peak mistaken for a partial is removed.

A cell is called resolved when the robust fit has r2 >= 0.98, n >= 4, the
leave-one-out spread is under 35% of |B| and |B| >= 3 SE. A note is resolved
when both dynamic layers are resolved and their B agree within 2 combined
sigma. Nothing is averaged across layers.

    python tools/piano_b_confidence.py
    python tools/piano_b_confidence.py --json tools/out/piano_b_confidence.json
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
LAYER = {45: "PP", 95: "MF"}
R2_MIN = 0.98
N_MIN = 4
JACK_MAX = 0.35
SNR_MIN = 3.0
CLIP_SIGMA = 3.0


def fit_line(xv: np.ndarray, yv: np.ndarray) -> tuple[float, float, float, float]:
    """Slope, intercept, r2, standard error of the slope."""
    slope, intercept = np.polyfit(xv, yv, 1)
    fit = slope * xv + intercept
    ss_res = float(np.sum((yv - fit) ** 2))
    ss_tot = float(np.sum((yv - yv.mean()) ** 2)) + 1e-30
    r2 = 1.0 - ss_res / ss_tot
    dof = max(1, len(xv) - 2)
    s2 = ss_res / dof
    sxx = float(np.sum((xv - xv.mean()) ** 2)) + 1e-30
    se_slope = float(np.sqrt(s2 / sxx)) if s2 > 0 else 0.0
    return float(slope), float(intercept), r2, se_slope


def robust_fit(parts: list[dict]) -> dict:
    """Joint f0/B fit with iterative MAD-scaled 3-sigma clipping."""
    ns = np.array([p["n"] for p in parts], float)
    fs = np.array([p["f"] for p in parts], float)
    xv = ns ** 2
    yv = fs ** 2 / ns ** 2
    keep = np.ones(len(ns), bool)
    for _ in range(8):
        if keep.sum() < 4:
            break
        slope, intercept, _, _ = fit_line(xv[keep], yv[keep])
        resid = yv - (slope * xv + intercept)
        mad = float(np.median(np.abs(resid[keep] - np.median(resid[keep]))))
        sigma = max(1.4826 * mad, 1e-9)
        new = np.abs(resid[keep] - np.median(resid[keep])) <= CLIP_SIGMA * sigma
        idx = np.where(keep)[0]
        nxt = np.zeros_like(keep)
        nxt[idx[new]] = True
        if np.array_equal(nxt, keep):
            break
        keep = nxt
    if keep.sum() < 3:
        return {"n": int(keep.sum()), "B": 0.0, "r2": 0.0, "se_B": 0.0,
                "jack_rel": None, "snr": 0.0, "partials": []}
    slope, intercept, r2, se_slope = fit_line(xv[keep], yv[keep])
    B = slope / intercept if intercept > 0 else 0.0
    se_B = se_slope / intercept if intercept > 0 else float("inf")
    jack = []
    for i in range(len(ns)):
        sub = keep.copy()
        sub[i] = False
        if sub.sum() < 3:
            continue
        s_i, a_i, _, _ = fit_line(xv[sub], yv[sub])
        if a_i > 0:
            jack.append(s_i / a_i)
    jack_rel = float(np.std(jack) / abs(B)) if jack and B else None
    return {"n": int(keep.sum()), "B": float(B), "r2": float(r2),
            "se_B": float(se_B), "snr": float(abs(B) / se_B) if se_B > 0 else float("inf"),
            "jack_rel": jack_rel,
            "partials": [int(v) for v in ns[keep]]}


def analyse_cell(path: Path) -> dict:
    x, sr = M.load_mono(path, target_sr=48000)
    start, end = M.find_note(x, sr)
    x = x[start:end]
    peak = np.max(np.abs(x))
    if peak > 0:
        x = x / peak
    f0_ac = M.fundamental(x, sr)
    parts = M.partials(x, sr, f0_ac)          # exactly what measure.analyse uses
    fit_f0, B_raw = M.fit_f0_and_B(parts)
    noise = M.noise_floor_db(x, sr)

    ns = np.array([p["n"] for p in parts], float)
    xv, yv = ns ** 2, np.array([p["f"] for p in parts], float) ** 2 / ns ** 2
    _, _, r2_raw, se_slope_raw = fit_line(xv, yv)
    intercept_raw = float(np.polyfit(xv, yv, 1)[1])
    se_raw = se_slope_raw / intercept_raw if intercept_raw > 0 else float("inf")
    top = max(p["magDb"] for p in parts)
    levels = {int(p["n"]): float(p["magDb"] - top) for p in parts}

    rob = robust_fit(parts)
    resolved = bool(
        rob["n"] >= N_MIN
        and rob["r2"] >= R2_MIN
        and rob["jack_rel"] is not None and rob["jack_rel"] <= JACK_MAX
        and rob["snr"] >= SNR_MIN
    )
    return {
        "B_raw": float(B_raw), "f0_joint_raw": float(fit_f0), "f0_ac": float(f0_ac),
        "n_raw": int(len(ns)), "r2_raw": float(r2_raw), "se_B_raw": float(se_raw),
        "levelsDb": levels, "noiseFloorDb": float(noise),
        "secondPartialDb": levels.get(2),
        "weakestUsedDb": float(min(levels.values())) if levels else None,
        "robust": rob, "resolved": resolved,
        # a 0..1 confidence built only from the numbers above
        "confidence": float(min(
            1.0,
            rob["n"] / 6.0,
            max(0.0, (rob["r2"] - 0.90) / 0.09),
            (rob["snr"] / SNR_MIN) if rob["snr"] else 0.0,
            (1.0 - (rob["jack_rel"] or 1.0) / JACK_MAX) if rob["jack_rel"] is not None else 0.0,
        )),
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ref-dir", default=str(ROOT / "tools" / "out" / "ref"))
    ap.add_argument("--json", default=None)
    ap.add_argument("--model-dir", default=None,
                    help="optional piano render dir to score against the robust reference B")
    args = ap.parse_args()

    cells: dict[str, dict] = {}
    print("== piano B per cell (Splendid Grand, measure.py joint f0/B fit) ==\n")
    print("measure.py's own fit (the scored number):")
    print(f"{'cell':16s} {'layer':5s} {'B':>9s} {'+-1s':>9s} {'n':>3s} {'r2':>8s} {'2nd':>6s} {'weak':>6s}")
    for note in NOTES:
        for vel in VELS:
            key = f"piano/{note}/{vel}"
            a = analyse_cell(Path(args.ref_dir) / f"piano_n{note}_v{vel}.wav")
            cells[key] = a
            print(f"{key:16s} {LAYER[vel]:5s} {a['B_raw']:9.2e} {a['se_B_raw']:9.1e} "
                  f"{a['n_raw']:3d} {a['r2_raw']:8.4f} "
                  f"{(a['secondPartialDb'] if a['secondPartialDb'] is not None else float('nan')):6.1f} "
                  f"{a['weakestUsedDb']:6.1f}")

    print("\nsame data, outliers clipped (iterative 3-sigma on the residual):")
    print(f"{'cell':16s} {'layer':5s} {'B':>9s} {'+-1s':>8s} {'snr':>5s} {'n':>2s} {'r2':>7s} "
          f"{'jack':>6s} {'conf':>5s} ok")
    for key, a in cells.items():
        r = a["robust"]
        vel = int(key.split("/")[2])
        print(f"{key:16s} {LAYER[vel]:5s} {r['B']:9.2e} {r['se_B']:8.1e} {r['snr']:5.1f} "
              f"{r['n']:2d} {r['r2']:7.4f} "
              f"{(r['jack_rel'] if r['jack_rel'] is not None else float('nan')):6.3f} "
              f"{a['confidence']:5.2f} {'YES' if a['resolved'] else 'no'}")

    print("\n== does the dynamic layer change B? (robust fits) ==")
    print(f"{'note':5s} {'B(PP)':>9s} {'B(MF)':>9s} {'diff/sigma':>10s}  verdict")
    note_verdict = {}
    for note in NOTES:
        pp = cells[f"piano/{note}/45"]
        mf = cells[f"piano/{note}/95"]
        sig = float(np.hypot(pp["robust"]["se_B"], mf["robust"]["se_B"])) or 1e-30
        diff = (mf["robust"]["B"] - pp["robust"]["B"]) / sig
        both = pp["resolved"] and mf["resolved"]
        agree = abs(diff) <= 2.0
        note_verdict[note] = {"B_pp": pp["robust"]["B"], "B_mf": mf["robust"]["B"],
                              "diff_sigma": float(diff), "both_resolved": both,
                              "agree": agree, "resolved": bool(both and agree)}
        print(f"{note:5d} {pp['robust']['B']:9.2e} {mf['robust']['B']:9.2e} {diff:10.1f}  "
              f"{'resolved' if both and agree else 'NOT resolved'}")
    resolved_notes = [n for n, v in note_verdict.items() if v["resolved"]]
    print(f"\nresolved notes: {resolved_notes if resolved_notes else 'none'}")

    print("\n== stiffness scale, refit on the resolved fit-note subset ==")
    usable = [n for n in resolved_notes if n in FIT_NOTES]
    fit_cells = []
    scale_fit = None
    if usable:
        for n in usable:
            for vel in VELS:
                c = cells[f"piano/{n}/{vel}"]
                if c["resolved"]:
                    fit_cells.append((n, vel, c["robust"]["B"], c["f0_ac"]))
    if len(fit_cells) >= 2:
        # B = A * (f0/261.63)^p, A expressed in units of 1e-4 as the engine does
        xs = np.log(np.array([c[3] for c in fit_cells]) / 261.626)
        ys = np.log(np.array([c[2] for c in fit_cells]))
        p, logA = np.polyfit(xs, ys, 1)
        A = float(np.exp(logA))
        scale_fit = {"A": A, "p": float(p), "notes": usable,
                     "cells": [{"note": c[0], "velocity": c[1],
                                "B": c[2], "f0": c[3]} for c in fit_cells],
                     "heldOut": []}
        print(f"B = {A:.3e} * (f0/261.63)^{p:.3f} over {len(fit_cells)} cells "
              f"(notes {usable})")
        for n in NOTES:
            if n in usable:
                continue
            for vel in VELS:
                c = cells[f"piano/{n}/{vel}"]
                if not c["resolved"]:
                    continue
                pred = A * (c["f0_ac"] / 261.626) ** p
                got = c["robust"]["B"]
                err = abs(np.log(pred / got))
                scale_fit["heldOut"].append({"note": n, "velocity": vel,
                                             "measured": got, "predicted": float(pred),
                                             "errLog": float(err)})
                print(f"  held-out {n}/{vel}: measured {got:.2e}  predicted {pred:.2e}  "
                      f"|ln err| {err:.3f}")
    else:
        print("fewer than two resolved fit-note cells: the scale cannot be refit")

    payload = {"cells": cells, "notes": note_verdict, "resolvedNotes": resolved_notes,
               "scaleFit": scale_fit,
               "rule": {"r2Min": R2_MIN, "nMin": N_MIN, "jackRelMax": JACK_MAX,
                        "snrMin": SNR_MIN, "clipSigma": CLIP_SIGMA}}

    if args.model_dir:
        # Re-score the model against the *robust* reference B. The model's own
        # fit needs no clipping (its spectrum has no noise peaks), but run it
        # through the same code so the two sides are measured identically.
        model_dir = Path(args.model_dir)
        print("\n== model vs resolved reference B ==")
        print(f"{'cell':16s} {'B ref':>9s} {'B model':>9s} {'|ln err|':>8s}")
        errs = {}
        for key, a in cells.items():
            note, vel = int(key.split("/")[1]), int(key.split("/")[2])
            m = analyse_cell(model_dir / f"piano_n{note}_v{vel}.wav")
            b_ref = a["robust"]["B"] if a["resolved"] else None
            b_mod = m["robust"]["B"] if m["robust"]["r2"] >= 0.98 else m["B_raw"]
            e = (abs(np.log(b_mod / b_ref)) if b_ref and b_mod > 0 else None)
            errs[key] = e
            ref_s = f"{b_ref:9.2e}" if b_ref else f"{'--':>9s}"
            print(f"{key:16s} {ref_s} {b_mod:9.2e} "
                  f"{(e if e is not None else float('nan')):8.3f}")
        fit_e = [errs[k] for k in errs if errs[k] is not None
                 and int(k.split("/")[1]) in FIT_NOTES]
        held_e = [errs[k] for k in errs if errs[k] is not None
                  and int(k.split("/")[1]) == HELD_OUT]
        all_e = [v for v in errs.values() if v is not None]
        print(f"mean |ln err|: all {np.mean(all_e):.3f}  "
              f"fit notes {np.mean(fit_e) if fit_e else float('nan'):.3f}  "
              f"held-out {np.mean(held_e) if held_e else float('nan'):.3f}  "
              f"({len(all_e)} cells)")
        payload["modelScore"] = {"perCell": errs,
                                 "mean": float(np.mean(all_e)),
                                 "fitNotes": float(np.mean(fit_e)) if fit_e else None,
                                 "heldOut": float(np.mean(held_e)) if held_e else None}

    if args.json:
        Path(args.json).write_text(json.dumps(payload, indent=1), encoding="utf-8")
        print(f"\nwrote {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
