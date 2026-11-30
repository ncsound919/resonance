#!/usr/bin/env python3
"""Black-box calibration loop: tweak engine params, render via bun, score vs PTQ.

Designed to run locally or on Kaggle (CPU). Uses simple random/local search;
can be swapped for Optuna/scipy later.

Example:
  python tools/calibrate_ptq.py --engine piano --ref-dir tools/out/ref_ptq_plan --work-dir tools/out/calib_piano \
    --notes 48,55,60,67,72 --vels 32,64,96,127 --iters 40
"""
from __future__ import annotations

import argparse
import json
import math
import random
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT.parent / "analog" / "tools"))
import measure as M  # noqa: E402


# Initial piano parameter search space (ids must match designTokens/engine params).
PIANO_SPACE = {
    "piano.hammer_hardness": (35, 85),
    "piano.inharmonicity": (1.5, 6.0),
    "piano.unison_detune": (0.2, 2.0),
    "piano.soundboard_warmth": (45, 90),
    "piano.lid_angle": (20, 60),
}


def parse_csv_ints(s: str) -> list[int]:
    return [int(x.strip()) for x in s.split(",") if x.strip()]


def render(engine: str, note: int, vel: int, seconds: float, out: Path, params: dict[str, float], dry: bool) -> None:
    cmd = ["bun", "tools/render_note.ts", "--engine", engine, "--note", str(note), "--velocity", str(vel),
           "--seconds", str(seconds), "--out", str(out)]
    if dry:
        cmd.append("--dry")
    for k, v in params.items():
        cmd += ["--set", f"{k}={v}"]
    subprocess.run(cmd, cwd=str(ROOT), check=True, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)


def score_cell(ref: dict, test: dict) -> float:
    # Lower is better. Weighted spectral + decay distance.
    loss = 0.0
    for k, w in (("attack", 1.0), ("body", 1.2), ("tail", 1.3)):
        rv = float(ref["centroid"][k]); tv = float(test["centroid"][k])
        loss += w * abs(tv - rv) / max(100.0, rv)
    for band, rv in ref["bands"].items():
        tv = float(test["bands"].get(band, 0.0))
        bw = 2.0 if band == "800-2000" else 1.0
        loss += bw * abs(tv - float(rv)) / max(0.01, float(rv) + 0.01)
    rt = {d["n"]: d["t60"] for d in ref.get("decays", []) if d.get("t60", 0) > 0}
    tt = {d["n"]: d["t60"] for d in test.get("decays", []) if d.get("t60", 0) > 0}
    common = sorted(set(rt) & set(tt))
    for n in common[:6]:
        loss += 1.5 * abs(math.log(tt[n] / rt[n]))
    if not common:
        loss += 2.0
    return float(loss)


def evaluate(engine: str, ref_dir: Path, work: Path, notes: list[int], vels: list[int], seconds: float, params: dict[str, float], dry: bool) -> dict:
    work.mkdir(parents=True, exist_ok=True)
    cell_scores = []
    details = {}
    for note in notes:
        nominal = 440.0 * (2 ** ((note - 69) / 12))
        for vel in vels:
            name = f"{engine}_n{note}_v{vel}.wav"
            ref_path = ref_dir / name
            if not ref_path.exists():
                continue
            test_path = work / name
            render(engine, note, vel, seconds, test_path, params, dry)
            ref = M.analyse(ref_path, f0=nominal)
            test = M.analyse(test_path, f0=nominal)
            s = score_cell(ref, test)
            cell_scores.append(s)
            details[f"{note}/{vel}"] = s
    mean = float(np.mean(cell_scores)) if cell_scores else float("inf")
    return {"score": mean, "cells": len(cell_scores), "details": details}


def random_params(space: dict[str, tuple[float, float]], rng: random.Random) -> dict[str, float]:
    return {k: rng.uniform(lo, hi) for k, (lo, hi) in space.items()}


def perturb(base: dict[str, float], space: dict[str, tuple[float, float]], rng: random.Random, scale: float) -> dict[str, float]:
    out = {}
    for k, v in base.items():
        lo, hi = space[k]
        span = hi - lo
        out[k] = float(min(hi, max(lo, v + rng.gauss(0, span * scale))))
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", default="piano")
    ap.add_argument("--ref-dir", required=True)
    ap.add_argument("--work-dir", required=True)
    ap.add_argument("--notes", default="48,60,67")
    ap.add_argument("--vels", default="64,96")
    ap.add_argument("--seconds", type=float, default=4.0)
    ap.add_argument("--iters", type=int, default=30)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--dry", action="store_true", default=True)
    ap.add_argument("--wet", action="store_true")
    args = ap.parse_args()

    dry = not args.wet
    rng = random.Random(args.seed)
    notes = parse_csv_ints(args.notes)
    vels = parse_csv_ints(args.vels)
    ref_dir = Path(args.ref_dir)
    work_dir = Path(args.work_dir)
    work_dir.mkdir(parents=True, exist_ok=True)

    space = PIANO_SPACE if args.engine == "piano" else {}
    if not space:
        raise SystemExit(f"No parameter space defined for engine: {args.engine}")

    best_params = random_params(space, rng)
    best = evaluate(args.engine, ref_dir, work_dir / "best", notes, vels, args.seconds, best_params, dry)
    history = [{"iter": -1, **best, "params": best_params}]
    print("init", best["score"])

    for i in range(args.iters):
        cand = perturb(best_params, space, rng, scale=0.15 if i < args.iters // 2 else 0.07)
        if rng.random() < 0.25:
            cand = random_params(space, rng)
        res = evaluate(args.engine, ref_dir, work_dir / f"iter_{i:03d}", notes, vels, args.seconds, cand, dry)
        if res["score"] < best["score"]:
            best = res
            best_params = cand
            print(f"iter {i}: improved {best['score']:.4f}")
        else:
            print(f"iter {i}: {res['score']:.4f}")
        history.append({"iter": i, **res, "params": cand})
        (work_dir / "history.json").write_text(json.dumps({"best": best, "best_params": best_params, "history": history}, indent=2), encoding="utf-8")

    print("best", best["score"], best_params)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
