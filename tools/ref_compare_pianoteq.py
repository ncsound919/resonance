#!/usr/bin/env python3
"""Compare Resonance renders against Pianoteq reference renders.

Uses analog/tools/measure.py metrics. Emits JSON diff and exits nonzero on
tolerance/gate failures. Intended for Step 0 measurement harness.

Example:
  python tools/ref_compare_pianoteq.py \
    --ref-dir tools/out/ref_ptq --test-dir tools/out/synth_dry \
    --engines piano,rhodes,wurlitzer,clavinet \
    --notes 48,55,60,67,72 --vels 32,64,96,127 \
    --json tools/out/ptq_compare.json
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT.parent / "analog" / "tools"))
import measure as M  # noqa: E402

DEFAULT_TOLERANCES = {
    "f0_cents_abs": 8.0,
    "centroid_attack_hz_abs": 250.0,
    "centroid_body_hz_abs": 200.0,
    "centroid_tail_hz_abs": 200.0,
    "band_delta_abs": 0.08,
    "t60_log_abs": 0.45,  # ln ratio
    "dc_offset_abs": 0.02,
    "peak_max": 1.0,
    "non_finite_max": 0,
}


def parse_csv_ints(s: str | None, fallback: list[int]) -> list[int]:
    if not s:
        return fallback
    return [int(x.strip()) for x in s.split(",") if x.strip()]


def parse_csv_strs(s: str | None, fallback: list[str]) -> list[str]:
    if not s:
        return fallback
    return [x.strip() for x in s.split(",") if x.strip()]


def safe_log_ratio(a: float, b: float) -> float | None:
    if a is None or b is None:
        return None
    if a <= 0 or b <= 0:
        return None
    return float(abs(math.log(b / a)))


def load_analysis(path: Path, f0_hint: float | None = None) -> dict:
    return M.analyse(path, f0=f0_hint)


def compare_cell(ref: dict, test: dict) -> dict:
    deltas = {}
    failures = []

    # Gates / sanity
    if test.get("non_finite", 0) > DEFAULT_TOLERANCES["non_finite_max"]:
        failures.append(f"non_finite={test.get('non_finite')}")
    if test.get("peak", 0.0) > DEFAULT_TOLERANCES["peak_max"]:
        failures.append(f"peak={test.get('peak'):.3f}")
    if abs(float(test.get("dc", {}).get("dc_offset", 0.0))) > DEFAULT_TOLERANCES["dc_offset_abs"]:
        failures.append(f"dc_offset={test.get('dc', {}).get('dc_offset', 0.0):.4f}")

    if ref.get("f0") and test.get("f0"):
        cents = 1200 * math.log2(test["f0"] / ref["f0"])
        deltas["f0_cents"] = float(cents)
        if abs(cents) > DEFAULT_TOLERANCES["f0_cents_abs"]:
            failures.append(f"f0_cents={cents:.2f}")

    for k in ("attack", "body", "tail"):
        rv = float(ref.get("centroid", {}).get(k, 0.0))
        tv = float(test.get("centroid", {}).get(k, 0.0))
        d = tv - rv
        deltas[f"centroid_{k}_hz_delta"] = float(d)
        tol = DEFAULT_TOLERANCES[f"centroid_{k}_hz_abs"]
        if abs(d) > tol:
            failures.append(f"centroid_{k}={d:.1f}Hz")

    for band, rv in ref.get("bands", {}).items():
        tv = float(test.get("bands", {}).get(band, 0.0))
        d = tv - float(rv)
        deltas[f"band_{band}_delta"] = float(d)
        if abs(d) > DEFAULT_TOLERANCES["band_delta_abs"]:
            failures.append(f"band_{band}={d:.3f}")

    # T60 per partial where measurable on both sides
    ref_t = {d["n"]: d["t60"] for d in ref.get("decays", []) if d.get("t60", 0.0) > 0}
    test_t = {d["n"]: d["t60"] for d in test.get("decays", []) if d.get("t60", 0.0) > 0}
    common = sorted(set(ref_t) & set(test_t))
    t60_logs = []
    for n in common:
        lr = safe_log_ratio(ref_t[n], test_t[n])
        if lr is None:
            continue
        t60_logs.append(lr)
        deltas[f"t60_p{n}_log_abs"] = lr
        if lr > DEFAULT_TOLERANCES["t60_log_abs"]:
            failures.append(f"t60_p{n}_log={lr:.3f}")
    deltas["t60_common"] = len(common)
    deltas["t60_mean_log_abs"] = float(np.mean(t60_logs)) if t60_logs else None

    return {"deltas": deltas, "failures": failures, "pass": len(failures) == 0}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ref-dir", required=True)
    ap.add_argument("--test-dir", required=True)
    ap.add_argument("--engines", default="piano,rhodes,wurlitzer,clavinet")
    ap.add_argument("--notes", default="48,55,60,67,72")
    ap.add_argument("--vels", default="32,64,96,127")
    ap.add_argument("--json", default="")
    ap.add_argument("--strict", action="store_true", help="Exit nonzero on any tolerance failure")
    args = ap.parse_args()

    ref_dir = Path(args.ref_dir)
    test_dir = Path(args.test_dir)
    engines = parse_csv_strs(args.engines, ["piano"])
    notes = parse_csv_ints(args.notes, [60])
    vels = parse_csv_ints(args.vels, [95])

    cells = {}
    failures = 0
    missing = 0
    for engine in engines:
        for note in notes:
            nominal_f0 = 440.0 * (2 ** ((note - 69) / 12))
            for vel in vels:
                name = f"{engine}_n{note}_v{vel}.wav"
                ref_path = ref_dir / name
                test_path = test_dir / name
                key = f"{engine}/{note}/{vel}"
                if not ref_path.exists() or not test_path.exists():
                    cells[key] = {"status": "missing", "ref_exists": ref_path.exists(), "test_exists": test_path.exists()}
                    missing += 1
                    continue
                ref = load_analysis(ref_path, f0_hint=nominal_f0)
                test = load_analysis(test_path, f0_hint=nominal_f0)
                cmp = compare_cell(ref, test)
                if not cmp["pass"]:
                    failures += 1
                cells[key] = {
                    "status": "ok",
                    "ref": ref_path.as_posix(),
                    "test": test_path.as_posix(),
                    "metrics_ref": {
                        "f0": ref.get("f0"), "B": ref.get("inharmonicity"), "centroid": ref.get("centroid"),
                        "bands": ref.get("bands"), "noiseFloorDb": ref.get("noiseFloorDb"),
                        "peak": ref.get("peak"), "dc": ref.get("dc"), "stereo": ref.get("stereo"), "attack": ref.get("attack"),
                    },
                    "metrics_test": {
                        "f0": test.get("f0"), "B": test.get("inharmonicity"), "centroid": test.get("centroid"),
                        "bands": test.get("bands"), "noiseFloorDb": test.get("noiseFloorDb"),
                        "peak": test.get("peak"), "dc": test.get("dc"), "stereo": test.get("stereo"), "attack": test.get("attack"),
                    },
                    **cmp,
                }

    report = {
        "ref_dir": str(ref_dir),
        "test_dir": str(test_dir),
        "engines": engines,
        "notes": notes,
        "vels": vels,
        "tolerances": DEFAULT_TOLERANCES,
        "summary": {"cells": len(cells), "missing": missing, "failures": failures},
        "cells": cells,
    }

    if args.json:
        out = Path(args.json)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(f"wrote {out}")
    print(json.dumps(report["summary"]))
    if args.strict and (failures or missing):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
