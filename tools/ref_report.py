#!/usr/bin/env python3
"""Emit the markdown tables for docs/REFERENCE_MATCH.md from the JSON results.

Keeps the document honest: every number in the doc's tables is printed from the
comparison JSON by this script rather than typed by hand.

    python tools/ref_report.py > tools/out/report_tables.md
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "tools" / "out"

ENGINES = [
    ("piano", "Piano (Splendid Grand, public domain)"),
    ("rhodes", "Rhodes (jRhodes3c, measurement only)"),
    ("wurlitzer", "Wurlitzer 200A (Greg Sullivan, CC-BY 3.0)"),
]


def load(name: str) -> dict:
    return json.loads((OUT / name).read_text(encoding="utf-8"))


def fmt(x, digits=3, scale=1.0, unit=""):
    if x is None:
        return "--"
    return f"{x * scale:.{digits}f}{unit}"


def fmt_e(x):
    return "--" if x is None else f"{x:.2e}"


def t60_str(series: dict) -> str:
    if not series:
        return "none measurable"
    return ", ".join(f"{n}:{v:.2f}" for n, v in sorted(series.items(), key=lambda kv: int(kv[0])))


def main() -> int:
    before = load("compare_before.json")
    after = load("compare_final.json")

    print("### Reference set provenance\n")
    refs = json.loads((OUT / "ref_set.json").read_text(encoding="utf-8"))
    seen = {}
    for e in refs["entries"]:
        seen.setdefault(e["engine"], e["sfz"])
    print("| engine | SFZ | licence |")
    print("|---|---|---|")
    lic = {
        "piano": "public domain (Akai)",
        "rhodes": "CC BY 4.0 per its LICENSE, treated as measurement-only here",
        "wurlitzer": "CC BY 3.0 (attribution: Greg Sullivan, mapped by kinwie)",
    }
    for eng, _ in ENGINES:
        print(f"| {eng} | `{seen.get(eng, '')}` | {lic[eng]} |")

    print("\n### Solved sample per cell\n")
    print("| cell | sample | keycentre | play offset | decoded length |")
    print("|---|---|---|---|---|")
    for e in refs["entries"]:
        print(f"| {e['engine']} {e['note']} v{e['velocity']} | {Path(e['sample']).name} | "
              f"{e['keycenter']} | {e['semitones']:+.2f} st | {e['duration']:.2f} s |")

    print("\n### Inharmonicity B (measure.py joint f0/B fit; ladder B as a cross-check)\n")
    for eng, title in ENGINES:
        print(f"\n**{title}**\n")
        print("| cell | B ref (joint) | B before | B after | err before | err after | ladder B ref / after |")
        print("|---|---|---|---|---|---|---|")
        for key, cb in before["cells"].items():
            if cb["engine"] != eng:
                continue
            ca = after["cells"][key]
            ladder = f"{fmt_e(cb['B_ladder_ref'])} / {fmt_e(ca['B_ladder_test'])}"
            print(f"| {key} | {fmt_e(cb['B_ref'])} | {fmt_e(cb['B_test'])} | "
                  f"{fmt_e(ca['B_test'])} | {fmt(cb['B_err_log'])} | {fmt(ca['B_err_log'])} | "
                  f"{ladder} |")

    print("\n### Per-partial T60 (measure.py: 2 s window, >=15 dB decayed, r^2>=0.90)\n")
    for eng, title in ENGINES:
        print(f"\n**{title}**\n")
        print("| cell | partials matched | ref T60 (s) | model T60 before | model T60 after | err before | err after |")
        print("|---|---|---|---|---|---|---|")
        for key, cb in before["cells"].items():
            if cb["engine"] != eng:
                continue
            ca = after["cells"][key]
            print(f"| {key} | {len(ca['t60_common'])} | {t60_str(cb['t60_ref'])} | "
                  f"{t60_str(cb['t60_test'])} | {t60_str(ca['t60_test'])} | "
                  f"{fmt(cb['t60_err_log'])} | {fmt(ca['t60_err_log'])} |")

    print("\n### Velocity brightness slope (centroid at attack, v95 / v45)\n")
    print("| engine | note | ref | before | after | err before | err after |")
    print("|---|---|---|---|---|---|---|")
    bmap = {(b["engine"], b["note"]): b for b in before["brightness"]}
    for a in after["brightness"]:
        b = bmap[(a["engine"], a["note"])]
        print(f"| {a['engine']} | {a['note']} | {a['ratio_ref']:.3f} | {b['ratio_test']:.3f} | "
              f"{a['ratio_test']:.3f} | {fmt(b['err_log'])} | {fmt(a['err_log'])} |")

    print("\n### Spectral centroid and 5-band energy (diagnostics, not scored)\n")
    for eng, title in ENGINES:
        print(f"\n**{title}**\n")
        print("| cell | centroid attack ref/before/after | body ref/before/after | tail ref/before/after | bands ref 20-200/200-800/800-2k | bands after |")
        print("|---|---|---|---|---|---|")
        for key, cb in before["cells"].items():
            if cb["engine"] != eng:
                continue
            ca = after["cells"][key]
            c = cb["centroid"]
            d = ca["centroid"]
            band_keys = ["20-200", "200-800", "800-2000"]
            refb = "/".join(f"{cb['bands'][k]['ref']:.2f}" for k in band_keys)
            aftb = "/".join(f"{ca['bands'][k]['test']:.2f}" for k in band_keys)
            print(f"| {key} | {c['attack']['ref']:.0f}/{c['attack']['test']:.0f}/{d['attack']['test']:.0f} | "
                  f"{c['body']['ref']:.0f}/{c['body']['test']:.0f}/{d['body']['test']:.0f} | "
                  f"{c['tail']['ref']:.0f}/{c['tail']['test']:.0f}/{d['tail']['test']:.0f} | "
                  f"{refb} | {aftb} |")

    print("\n### Summary error (dimensionless log ratios, lower is better)\n")
    print("| engine | metric | before | after |")
    print("|---|---|---|---|")
    for eng, _ in ENGINES:
        sb, sa = before["summary"][eng], after["summary"][eng]
        for key, label in [("B_err_log", "B (piano only, all 8 cells)"),
                           ("B_fit_notes", "B, fit notes 48/55/60"),
                           ("B_held_out", "B, held-out note 67"),
                           ("t60_err_log", "T60, cells with >=2 matched partials"),
                           ("brightness_err_log", "velocity brightness, all 4 notes"),
                           ("brightness_fit_notes", "velocity brightness, fit notes"),
                           ("brightness_held_out", "velocity brightness, held-out note"),
                           ("composite_log", "composite")]:
            if eng != "piano" and key.startswith("B_"):
                continue
            print(f"| {eng} | {label} | {fmt(sb[key])} | {fmt(sa[key])} |")
        print(f"| {eng} | T60 cells with a measurable pair | {sb['t60_coverage']} | {sa['t60_coverage']} |")
        print(f"| {eng} | f0 ladder abs error (cents) | {sb['f0_ladder_abs_cents']:.2f} | "
              f"{sa['f0_ladder_abs_cents']:.2f} |")

    ob, oa = before["overall"], after["overall"]
    print(f"| ALL | composite score | {ob['composite_log']:.3f} | {oa['composite_log']:.3f} |")
    print(f"| ALL | held-out-note composite | {ob['held_out_composite_log']:.3f} | "
          f"{oa['held_out_composite_log']:.3f} |")
    print(f"| ALL | B mean absolute error | {ob['B_err_log']:.3f} | {oa['B_err_log']:.3f} |")
    t60_before = "-- (not measurable)" if ob["t60_err_log"] is None else f"{ob['t60_err_log']:.3f}"
    print(f"| ALL | T60 mean absolute error | {t60_before} | {oa['t60_err_log']:.3f} |")
    print(f"| ALL | velocity brightness MAE | {ob['brightness_err_log']:.3f} | "
          f"{oa['brightness_err_log']:.3f} |")
    print(f"| ALL | T60 cells with a measurable pair | {ob['t60_coverage']} | {oa['t60_coverage']} |")
    return 0


if __name__ == "__main__":
    sys.exit(main())
