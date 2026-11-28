#!/usr/bin/env python3
"""Compare each resonance engine note against its reference recording.

Both sides are analysed with analog/tools/measure.py (frozen). On top of its
output this script reports three quantities that survive the reference's
close-mic EQ, and scores only those:

  * f0 from the partial ladder (measure.py's autocorrelation f0 fails on the
    Rhodes/Wurlitzer renders, where the fundamental is weak: it returned
    sub-octave values, so the ladder is used instead);
  * B from the partial ladder anchored at the *measured* fundamental,
    B = median_n ((f_n / (n f_1))^2 - 1) / n^2 over the upper partials. Anchoring
    at f_1 removes the instrument's tuning offset, which otherwise leaks into B
    (a 10 cent sharp piano reads as B + 2e-4);
  * per-partial T60 error where measure.py reports a T60 on both sides, plus
    the fraction of cells where it does at all.

Centroid (attack/body/tail) and 5-band energy are printed as diagnostics but
not scored: the references are close-mic'd and EQ'd (the Rhodes set is
documented as treble-boosted with a low-mid scoop), so absolute tilt is not a
target. The velocity brightness slope IS scored: it is a ratio between two
velocities of the same instrument, so a static EQ cancels.

    python tools/ref_compare.py --label baseline
    python tools/ref_compare.py --label round1 --json tools/out/compare_round1.json

T60 = 0.0 means "not measurable here" (per measure.py); it is treated as
missing data, never as a fast decay, and never compared against a number.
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

ENGINES = ["piano", "rhodes", "wurlitzer", "clavinet"]
NOTES = [48, 55, 60, 67]
VELOCITIES = [45, 95]
# Only the piano's partial ladder is a stiff-string ladder. The Rhodes and
# Wurlitzer partials 2..n are transducer distortion products at exact integer
# multiples, so B is ~0 on both sides and a log ratio of it is meaningless.
B_SCORED = {"piano": True, "rhodes": False, "wurlitzer": False, "clavinet": False}
# The jRhodes3c set is looped (amplitude held after the loop point): its long
# "decays" are an artefact of the loop, not of the instrument. The Clavinet SF2
# samples are full one-shots with only a 6-18 ms tail loop, so their T60 is real.
DECAY_TRUSTED = {"piano": True, "rhodes": False, "wurlitzer": True, "clavinet": True}
HELD_OUT_NOTE = 67
FIT_NOTES = [48, 55, 60]


def conditioned(path: Path) -> tuple[np.ndarray, int, float]:
    """Same trimming / normalisation as measure.analyse, plus the f0 estimate."""
    x, sr = M.load_mono(path, target_sr=48000)
    start, end = M.find_note(x, sr)
    x = x[start:end]
    peak = np.max(np.abs(x))
    if peak > 0:
        x = x / peak
    return x, sr, M.fundamental(x, sr)


def ladder(x: np.ndarray, sr: int, f0_hint: float, seconds: float = 1.0) -> dict:
    """Partial ladder from a long window, anchored at the measured fundamental.

    A 0.25 s window (measure.partials) resolves 4 Hz at C3, which is 50 cents:
    too coarse to see a C3 piano's inharmonicity at all. One second resolves
    1 Hz (~13 cents at C3, ~3 cents at 1 kHz) and the parabolic peak fit
    interpolates below that.
    """
    n = min(len(x), int(seconds * sr))
    if n < 4096 or f0_hint <= 0:
        return {"f0": f0_hint, "B": None, "cents": {}}
    size = 1 << 19
    mag = np.abs(np.fft.rfft(x[:n] * np.hanning(n), n=size))
    freqs = np.fft.rfftfreq(size, 1.0 / sr)

    def peak_near(target: float, cents: float = 70.0):
        lo, hi = target * 2 ** (-cents / 1200), target * 2 ** (cents / 1200)
        sel = np.where((freqs >= lo) & (freqs <= hi))[0]
        if sel.size == 0:
            return None, -200.0
        i = int(sel[np.argmax(mag[sel])])
        return M._parabolic(freqs, mag, i)

    f1, m1 = peak_near(f0_hint)
    if f1 is None:
        return {"f0": f0_hint, "B": None, "cents": {}}
    floor = 20 * np.log10(max(1e-12, m1)) - 50.0
    cents: dict[int, float] = {}
    bs: list[float] = []
    for k in range(2, 15):
        if k * f1 > 0.45 * sr:
            break
        fk, mk = peak_near(k * f1)
        if fk is None or 20 * np.log10(max(1e-12, mk)) < floor:
            continue
        c = 1200 * np.log2(fk / (k * f1))
        cents[k] = float(c)
        if 4 <= k <= 12:
            b = ((fk / (k * f1)) ** 2 - 1.0) / (k * k)
            if np.isfinite(b):
                bs.append(float(b))
    return {"f0": float(f1), "B": float(np.median(bs)) if bs else None, "cents": cents}


def load_pair(ref_dir: Path, test_dir: Path, engine: str, note: int, vel: int,
              f0_anchor: str = "auto") -> dict:
    name = f"{engine}_n{note}_v{vel}.wav"
    # Both sides estimated independently: forcing the reference f0 onto the
    # model would erase exactly the f0 error we want to report.
    rx, rsr, _ = conditioned(ref_dir / name)
    tx, tsr, _ = conditioned(test_dir / name)
    # Pitch is searched around the *nominal* key frequency: measure.py's
    # autocorrelation f0 picks a sub-octave on the Rhodes/Wurlitzer renders, and
    # a hint 1200 cents wrong would anchor the whole ladder there.
    nominal = 440 * 2 ** ((note - 69) / 12)
    rl = ladder(rx, rsr, nominal)
    tl = ladder(tx, tsr, nominal)
    if f0_anchor == "ladder":
        # Seed measure.py's per-partial decay estimator with the ladder f0 on
        # both sides. Its own autocorrelation f0 fails on these renders
        # (sub-octave), and a wrong f0 renumbers every partial, so the decay
        # comparison would be measuring different frequencies on each side.
        # B still comes from the joint fit, so this cannot bias it.
        rf0 = rl.get("f0") or None
        tf0 = tl.get("f0") or None
        ref = M.analyse(ref_dir / name, f0=rf0)
        test = M.analyse(test_dir / name, f0=tf0)
    else:
        ref = M.analyse(ref_dir / name, f0=None)
        test = M.analyse(test_dir / name, f0=None)
    return {
        "ref": ref, "test": test,
        "ref_ladder": rl,
        "test_ladder": tl,
    }


def t60_series(analysis: dict) -> dict[int, float]:
    return {d["n"]: d["t60"] for d in analysis["decays"] if d["t60"] > 0.0}


def slope_of(series: dict[int, float]) -> float | None:
    """Exponent a in T60 ~ n^-a. The per-partial damping law, EQ invariant."""
    ns = np.array(sorted(series), float)
    ts = np.array([series[int(n)] for n in ns], float)
    if ns.size < 3 or np.any(ts <= 0):
        return None
    a, _ = np.polyfit(np.log(ns), np.log(ts), 1)
    return float(a)


def cell_metrics(pair: dict, engine: str) -> dict:
    ref, test = pair["ref"], pair["test"]
    rl, tl = pair["ref_ladder"], pair["test_ladder"]
    f0_cents = 1200 * np.log2(test["f0"] / ref["f0"]) if ref["f0"] and test["f0"] else None
    f0_ladder = (1200 * np.log2(tl["f0"] / rl["f0"])
                 if rl.get("f0") and tl.get("f0") else None)
    b_ref, b_test = ref["inharmonicity"], test["inharmonicity"]
    b_err = float(abs(np.log(b_test / b_ref))) if b_ref > 0 and b_test > 0 else None
    # Diagnostic only: the same ladder fitted by median over partials 4-12 of a
    # 1 s window, anchored at the measured f1. Kept because it shows how much of
    # the per-cell spread comes from the estimator rather than the instrument.
    bl_ref, bl_test = rl.get("B"), tl.get("B")
    bl_err = (float(abs(np.log(bl_test / bl_ref)))
              if bl_ref and bl_test and bl_ref > 0 and bl_test > 0 else None)

    rs, ts = t60_series(ref), t60_series(test)
    common = sorted(set(rs) & set(ts))
    t60_err = None
    if DECAY_TRUSTED[engine] and len(common) >= 2:
        t60_err = float(np.mean([abs(np.log(ts[n] / rs[n])) for n in common]))
    a_ref, a_test = slope_of(rs), slope_of(ts)
    slope_err = abs(a_test - a_ref) if a_ref is not None and a_test is not None else None

    cen = {k: (ref["centroid"][k], test["centroid"][k]) for k in ("attack", "body", "tail")}
    bands = {b: (ref["bands"][b], test["bands"][b]) for b in ref["bands"]}
    return {
        "engine": engine,
        "f0_ac_cents": float(f0_cents) if f0_cents is not None else None,
        "f0_ladder_cents": f0_ladder,
        "B_ref": b_ref, "B_test": b_test, "B_err_log": b_err,
        "B_ladder_ref": bl_ref, "B_ladder_test": bl_test, "B_ladder_err_log": bl_err,
        "t60_ref": {str(k): v for k, v in rs.items()},
        "t60_test": {str(k): v for k, v in ts.items()},
        "t60_common": common, "t60_err_log": t60_err,
        "t60_ref_count": len(rs), "t60_test_count": len(ts),
        "t60_slope_ref": a_ref, "t60_slope_test": a_test, "t60_slope_err": slope_err,
        "cents_ladder_ref": {str(k): v for k, v in rl["cents"].items()},
        "cents_ladder_test": {str(k): v for k, v in tl["cents"].items()},
        "centroid": {k: {"ref": v[0], "test": v[1]} for k, v in cen.items()},
        "bands": {b: {"ref": v[0], "test": v[1]} for b, v in bands.items()},
        "noiseFloorDb": {"ref": ref["noiseFloorDb"], "test": test["noiseFloorDb"]},
    }


def mean(vals):
    vals = [v for v in vals if v is not None]
    return float(np.mean(vals)) if vals else None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ref-dir", default=str(ROOT / "tools" / "out" / "ref"))
    ap.add_argument("--test-dir", default=str(ROOT / "tools" / "out" / "synth"))
    ap.add_argument("--json", default=None)
    ap.add_argument("--label", default="run")
    ap.add_argument("--engines", default=",".join(ENGINES),
                    help="comma-separated subset (the rhodes3d reference set has only rhodes)")
    ap.add_argument("--trust-decay", default="",
                    help="comma-separated engines whose reference decay is unlooped")
    ap.add_argument("--f0-anchor", choices=["auto", "ladder"], default="auto",
                    help="seed measure.py's decay estimator with the ladder f0 "
                         "(required when its autocorrelation picks a sub-octave)")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args()

    engines = [e.strip() for e in args.engines.split(",") if e.strip()]
    for e in engines:
        if e not in ENGINES:
            ap.error(f"unknown engine {e}")
    for e in (s.strip() for s in args.trust_decay.split(",") if s.strip()):
        DECAY_TRUSTED[e] = True

    ref_dir, test_dir = Path(args.ref_dir), Path(args.test_dir)
    cells: dict[str, dict] = {}
    brightness: dict[tuple[str, int], dict] = {}

    for engine in engines:
        for note in NOTES:
            for vel in VELOCITIES:
                name = f"{engine}_n{note}_v{vel}.wav"
                if not (ref_dir / name).exists():
                    continue        # a single-layer reference set has no v95 cell
                pair = load_pair(ref_dir, test_dir, engine, note, vel, args.f0_anchor)
                cells[f"{engine}/{note}/{vel}"] = cell_metrics(pair, engine)
                brightness.setdefault((engine, note), {})[vel] = {
                    "ref": pair["ref"]["centroid"]["attack"],
                    "test": pair["test"]["centroid"]["attack"],
                }

    bright_rows = []
    for (engine, note), v in sorted(brightness.items()):
        if not all(k in v for k in (45, 95)):
            continue        # velocity brightness needs both dynamic layers
        r_ref = v[95]["ref"] / max(1e-9, v[45]["ref"])
        r_test = v[95]["test"] / max(1e-9, v[45]["test"])
        bright_rows.append({
            "engine": engine, "note": note,
            "ratio_ref": float(r_ref), "ratio_test": float(r_test),
            "err_log": float(abs(np.log(r_test / r_ref))) if r_ref > 0 and r_test > 0 else None,
        })

    summary = {}
    for engine in engines:
        ec = [c for k, c in cells.items() if c["engine"] == engine]
        eb = [c["B_err_log"] for c in ec] if B_SCORED[engine] else []
        et = [c["t60_err_log"] for c in ec] if DECAY_TRUSTED[engine] else []
        ev = [b["err_log"] for b in bright_rows if b["engine"] == engine]
        ef = [abs(c["f0_ladder_cents"]) for c in ec if c["f0_ladder_cents"] is not None]
        efit = [c for k, c in cells.items()
                if c["engine"] == engine and any(f"/{n}/" in k for n in FIT_NOTES)]
        eheld = [c for k, c in cells.items()
                 if c["engine"] == engine and f"/{HELD_OUT_NOTE}/" in k]

        def g(group, key):
            return mean([c[key] for c in group]) if key != "B_err_log" or B_SCORED[engine] else None

        summary[engine] = {
            "n_cells": len(ec),
            "f0_ladder_abs_cents": mean(ef),
            "B_err_log": mean(eb),
            "B_fit_notes": g(efit, "B_err_log"),
            "B_held_out": g(eheld, "B_err_log"),
            "t60_err_log": mean(et),
            "t60_coverage": sum(1 for c in ec if c["t60_err_log"] is not None),
            "t60_slope_err": mean([c["t60_slope_err"] for c in ec]) if DECAY_TRUSTED[engine] else None,
            "brightness_err_log": mean(ev),
            "brightness_fit_notes": mean([b["err_log"] for b in bright_rows
                                          if b["engine"] == engine and b["note"] in FIT_NOTES]),
            "brightness_held_out": mean([b["err_log"] for b in bright_rows
                                         if b["engine"] == engine and b["note"] == HELD_OUT_NOTE]),
        }
        parts = [p for p in (summary[engine]["B_err_log"],
                             summary[engine]["t60_err_log"],
                             summary[engine]["brightness_err_log"]) if p is not None]
        summary[engine]["composite_log"] = mean(parts)
        hparts = [p for p in (summary[engine]["B_held_out"],
                              mean([c["t60_err_log"] for c in eheld]),
                              summary[engine]["brightness_held_out"]) if p is not None]
        summary[engine]["held_out_composite_log"] = mean(hparts)

    overall = {
        "f0_ladder_abs_cents": mean([abs(c["f0_ladder_cents"]) for c in cells.values()
                                     if c["f0_ladder_cents"] is not None]),
        "B_err_log": mean([c["B_err_log"] for c in cells.values() if c["B_err_log"] is not None
                           and B_SCORED[c["engine"]]]),
        "B_fit_notes": mean([s["B_fit_notes"] for s in summary.values()]),
        "t60_err_log": mean([c["t60_err_log"] for c in cells.values()]),
        "t60_coverage": sum(1 for c in cells.values() if c["t60_err_log"] is not None),
        "brightness_err_log": mean([b["err_log"] for b in bright_rows]),
        "composite_log": mean([s["composite_log"] for s in summary.values()]),
        "held_out_composite_log": mean([s["held_out_composite_log"] for s in summary.values()]),
        "held_out_B_err_log": mean([s["B_held_out"] for s in summary.values()]),
    }

    if not args.quiet:
        def f(x, width=7, dec=3):
            return f"{x:{width}.{dec}f}" if x is not None else f"{'--':>{width}s}"

        print(f"== per cell ({args.label}) ==")
        print(f"{'cell':18s} {'f0ac':>7s} {'f0lad':>7s} {'B_ref':>9s} {'B_test':>9s} "
              f"{'Blad_r':>9s} {'Blad_t':>9s} {'Berr':>6s} {'T60n':>4s} {'T60err':>7s} "
              f"{'slopeR':>7s} {'slopeT':>7s} {'attR':>6s} {'attT':>6s}")
        for key, c in cells.items():
            def eb(v):
                return f"{v:.2e}" if v is not None else "--"
            print(f"{key:18s} {f(c['f0_ac_cents'],7,1)} {f(c['f0_ladder_cents'],7,1)} "
                  f"{eb(c['B_ref']):>9s} {eb(c['B_test']):>9s} "
                  f"{eb(c['B_ladder_ref']):>9s} {eb(c['B_ladder_test']):>9s} {f(c['B_err_log'],6)} "
                  f"{len(c['t60_common']):4d} {f(c['t60_err_log'])} "
                  f"{f(c['t60_slope_ref'])} {f(c['t60_slope_test'])} "
                  f"{c['centroid']['attack']['ref']:6.0f} {c['centroid']['attack']['test']:6.0f}")

        print(f"\n== velocity brightness slope ({args.label}) ==")
        print(f"{'engine':10s} {'note':>5s} {'ref r':>7s} {'test r':>7s} {'err':>7s}")
        for b in bright_rows:
            print(f"{b['engine']:10s} {b['note']:5d} {b['ratio_ref']:7.3f} "
                  f"{b['ratio_test']:7.3f} {f(b['err_log'])}")

        print(f"\n== summary ({args.label}) ==")
        print(f"{'engine':10s} {'f0lad':>7s} {'Berr':>7s} {'Bfit':>7s} {'Bho':>7s} "
              f"{'T60err':>7s} {'cov':>4s} {'bright':>7s} {'score':>7s} | "
              f"{'brfit':>7s} {'brho':>7s} {'ho_score':>8s}")
        for engine, s in summary.items():
            print(f"{engine:10s} {f(s['f0_ladder_abs_cents'])} {f(s['B_err_log'])} "
                  f"{f(s['B_fit_notes'])} {f(s['B_held_out'])} {f(s['t60_err_log'])} "
                  f"{s['t60_coverage']:4d} {f(s['brightness_err_log'])} {f(s['composite_log'])} | "
                  f"{f(s['brightness_fit_notes'])} {f(s['brightness_held_out'])} "
                  f"{f(s['held_out_composite_log'],8)}")
        print(f"{'ALL MEAN':10s} {f(overall['f0_ladder_abs_cents'])} {f(overall['B_err_log'])} "
              f"{f(overall['B_fit_notes'])} {'--':>7s} {f(overall['t60_err_log'])} "
              f"{overall['t60_coverage']:4d} {f(overall['brightness_err_log'])} "
              f"{f(overall['composite_log'])} | {'':>7s} {'':>7s} "
              f"{f(overall['held_out_composite_log'],8)}")
        print("score = mean(|ln B ratio| (piano only), mean |ln T60 ratio| (where measurable), "
              "|ln brightness ratio|); lower is better. f0 is reported, not scored "
              "(tuning trim, not physics). Fit notes 48/55/60, held-out note 67.")

    payload = {"label": args.label, "cells": cells, "brightness": bright_rows,
               "summary": summary, "overall": overall}
    if args.json:
        Path(args.json).parent.mkdir(parents=True, exist_ok=True)
        Path(args.json).write_text(json.dumps(payload, indent=1), encoding="utf-8")
        print(f"\nwrote {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
