#!/usr/bin/env python3
"""Emit the round-5 markdown tables for docs/REFERENCE_MATCH.md.

Covers the three opens that round 5 closes, from the JSON in tools/out/:

  1. Rhodes decay, measured against the *unlooped* jRhodes3d reference.
  2. Piano B, per-cell confidence and the resolved-subset refit.
  3. Clavinet, the CC BY 3.0 reference set and the matched decay law.

    python tools/r5_report.py > tools/out/r5_tables.md
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "tools" / "out"


def load(name: str) -> dict:
    return json.loads((OUT / name).read_text(encoding="utf-8"))


def t60_str(series: dict) -> str:
    if not series:
        return "none measurable"
    return ", ".join(f"{n}:{v:.2f}"
                     for n, v in sorted(series.items(), key=lambda kv: int(kv[0])))


def cell_errors(d: dict, notes) -> float:
    vals = [c["t60_err_log"] for k, c in d["cells"].items()
            if int(k.split("/")[1]) in notes and c["t60_err_log"] is not None]
    return float(np.mean(vals)) if vals else float("nan")


def rhodes() -> None:
    before = load("compare_rhodes_before_ladder.json")
    after = load("compare_rhodes_after_ladder.json")
    law = load("rhodes_law.json")
    refs = load("ref_set_rhodes3d.json")

    print("### Open 1 - Rhodes: the unlooped reference\n")
    print("| cell | sample | keycentre | play offset | decoded length |")
    print("|---|---|---|---|---|")
    for e in refs["entries"]:
        print(f"| rhodes {e['note']} v{e['velocity']} | {Path(e['sample']).name} | "
              f"{e['keycenter']} | {e['semitones']:+.2f} st | {e['duration']:.2f} s |")

    print("\nFitted tine law (fit notes 48/55/60, note 67 held out):\n")
    lw = law["law"]
    print(f"`T60_1 = {lw['A']:.2f} s * (f0/130.81)^-{lw['p']:.3f} * "
          f"exp({lw['velExponent']:+.3f} * velocity)`\n")
    print("| cell | ref T60 (s) | model before | model after | err before | err after |")
    print("|---|---|---|---|---|---|")
    for key, cb in before["cells"].items():
        ca = after["cells"][key]
        eb = f"{cb['t60_err_log']:.3f}" if cb["t60_err_log"] is not None else "--"
        ea = f"{ca['t60_err_log']:.3f}" if ca["t60_err_log"] is not None else "--"
        print(f"| {key} | {t60_str(cb['t60_ref'])} | {t60_str(cb['t60_test'])} | "
              f"{t60_str(ca['t60_test'])} | {eb} | {ea} |")

    print("\n| metric | before | after |")
    print("|---|---|---|")
    print(f"| T60 error, all 8 cells | {before['summary']['rhodes']['t60_err_log']:.3f} | "
          f"{after['summary']['rhodes']['t60_err_log']:.3f} |")
    print(f"| T60 error, fit notes 48/55/60 | {cell_errors(before, [48, 55, 60]):.3f} | "
          f"{cell_errors(after, [48, 55, 60]):.3f} |")
    print(f"| T60 error, held-out note 67 | {cell_errors(before, [67]):.3f} | "
          f"{cell_errors(after, [67]):.3f} |")
    print(f"| T60 cells with a measurable pair | {before['summary']['rhodes']['t60_coverage']} | "
          f"{after['summary']['rhodes']['t60_coverage']} |")
    print(f"| velocity brightness slope | {before['summary']['rhodes']['brightness_err_log']:.3f} | "
          f"{after['summary']['rhodes']['brightness_err_log']:.3f} |")
    print(f"| f0 ladder error (cents) | {before['summary']['rhodes']['f0_ladder_abs_cents']:.2f} | "
          f"{after['summary']['rhodes']['f0_ladder_abs_cents']:.2f} |")


def piano() -> None:
    conf = load("piano_b_confidence.json")
    model = load("compare_r5_piano.json")
    print("\n### Open 2 - piano B: can it be resolved?\n")
    print("measure.py's own joint fit (the scored number) and the same fit with "
          "3-sigma outlier clipping:\n")
    print("| cell | layer | B (measure.py) | +-1s | n | r2 | B (clipped) | +-1s | snr | n | r2 | jack | conf | resolved |")
    print("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|")
    for key, c in conf["cells"].items():
        vel = int(key.split("/")[2])
        r = c["robust"]
        jack = f"{r['jack_rel']:.3f}" if r["jack_rel"] is not None else "--"
        print(f"| {key} | {'PP' if vel == 45 else 'MF'} | {c['B_raw']:.2e} | "
              f"{c['se_B_raw']:.1e} | {c['n_raw']} | {c['r2_raw']:.4f} | "
              f"{r['B']:.2e} | {r['se_B']:.1e} | {r['snr']:.1f} | {r['n']} | "
              f"{r['r2']:.4f} | {jack} | "
              f"{c['confidence']:.2f} | {'yes' if c['resolved'] else 'no'} |")

    print("\nLayer agreement per note (clipped fits):\n")
    print("| note | B (PP) | B (MF) | difference / sigma | verdict |")
    print("|---|---|---|---|---|")
    for note, v in conf["notes"].items():
        print(f"| {note} | {v['B_pp']:.2e} | {v['B_mf']:.2e} | {v['diff_sigma']:+.1f} | "
              f"{'resolved' if v['resolved'] else 'not resolved'} |")

    print("\nResolved subset refit (fit notes only; note 67 is never used):\n")
    sf = conf["scaleFit"]
    if not sf:
        print("no fit-note note resolved: no refit")
    else:
        print("| law | value |")
        print("|---|---|")
        print(f"| `B = {sf['A']:.3e} * (f0/261.63)^{sf['p']:.3f}` | fitted on notes "
              f"{sf['notes']}, both layers ({len(sf['cells'])} cells) |")
        for h in sf["heldOut"]:
            print(f"| held-out {h['note']}/{h['velocity']} | measured {h['measured']:.2e}, "
                  f"predicted {h['predicted']:.2e}, \\|ln err\\| {h['errLog']:.3f} |")

    ms = conf.get("modelScore")
    if ms:
        print("\nModel B against the resolved reference (7 cells; the G4/MF cell is "
              "not resolvable and is excluded):\n")
        print("| cell | B reference | B model | \\|ln err\\| |")
        print("|---|---|---|---|")
        for key, e in ms["perCell"].items():
            note = int(key.split("/")[1])
            if e is None:
                print(f"| {key} | -- | -- | -- |")
                continue
            print(f"| {key} | {conf['cells'][key]['robust']['B']:.2e} | "
                  f"{model['cells'][key]['B_test']:.2e} | {e:.3f} |")
        print(f"\n| metric | value |")
        print("|---|---|")
        print(f"| B error against the resolved reference | {ms['mean']:.3f} |")
        print(f"| against measure.py's raw reference B (as previously scored) | "
              f"{model['summary']['piano']['B_err_log']:.3f} |")


def clavinet() -> None:
    before = load("compare_clav_before.json")
    after = load("compare_clav_after.json")
    refs = load("ref_set_clav.json")
    law = load("clav_law.json")

    print("\n### Open 3 - Clavinet: provenance and match\n")
    e0 = refs["entries"][0]
    print(f"* source: `{Path(e0['sfz']).name}` - preset 000-007 Clavinet")
    print(f"* licence: {refs['license']}")
    print(f"* samples: real Hohner Clavinet zones, one velocity layer, one-shot "
          f"1.0-1.4 s (only a 6-18 ms tail loop)\n")
    print("| note | sample | zone keycentre | play offset | source length |")
    print("|---|---|---|---|---|")
    for e in refs["entries"]:
        print(f"| {e['note']} | {e['sample']} | {e['keycenter']} | "
              f"{e['semitones']:+.0f} st | {e['sourceLength']:.2f} s |")

    print(f"\nFitted decay law (fit notes 48/55/60, note 67 held out):\n")
    print(f"`T60 = {law['A_l1']:.3f} s * (f0/130.81)^-{law['p_l1']:.3f}` "
          f"(no measurable per-partial trend)\n")
    print("| cell | ref T60 (s) | model before | model after | err before | err after |")
    print("|---|---|---|---|---|---|")
    for key, cb in before["cells"].items():
        ca = after["cells"][key]
        eb = f"{cb['t60_err_log']:.3f}" if cb["t60_err_log"] is not None else "--"
        ea = f"{ca['t60_err_log']:.3f}" if ca["t60_err_log"] is not None else "--"
        print(f"| {key} | {t60_str(cb['t60_ref'])} | {t60_str(cb['t60_test'])} | "
              f"{t60_str(ca['t60_test'])} | {eb} | {ea} |")
    print("\n| metric | before | after |")
    print("|---|---|---|")
    print(f"| T60 error, cells with >=2 matched partials | "
          f"{before['summary']['clavinet']['t60_err_log']:.3f} | "
          f"{after['summary']['clavinet']['t60_err_log']:.3f} |")
    print(f"| T60 coverage | {before['summary']['clavinet']['t60_coverage']} | "
          f"{after['summary']['clavinet']['t60_coverage']} |")
    print("| velocity brightness | not measurable (one layer) | not measurable |")


def main() -> int:
    rhodes()
    piano()
    clavinet()
    return 0


if __name__ == "__main__":
    sys.exit(main())
