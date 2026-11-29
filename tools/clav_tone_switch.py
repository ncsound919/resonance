#!/usr/bin/env python3
"""Round 6 follow-up probe: pick the default tone tab on measure.py alone.

Reads the renders written by `bun tools/clav_tone_switch.ts` and the CC BY 3.0
Clavinet reference, and prints the attack/body centroid and the C4 band split
for the old default stack and for each single tab. Nothing here re-implements
measure.py: `M.analyse` produces every number.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT.parent / "analog" / "tools"))
import measure as M  # noqa: E402

OUT = ROOT / "tools" / "out" / "tone"
REF = ROOT / "tools" / "out" / "ref_clav"
STATES = ["stack", "brilliant", "treble", "soft"]
NOTES = [48, 60, 67]
BANDS = ["20-200", "200-800", "800-2000", "2000-6000"]


def main() -> int:
    for note in NOTES:
        ref = M.analyse(REF / f"clavinet_n{note}_v45.wav")
        print(f"\n=== note {note} (reference {ref['centroid']['attack']:.0f} / "
              f"{ref['centroid']['body']:.0f} Hz attack/body) ===")
        print("| state | attack | body | tail | " + " | ".join(BANDS) + " |")
        print("|---|---|---|---|" + "---|" * len(BANDS))
        rows = [("reference", ref)]
        for state in STATES:
            path = OUT / f"clavinet_n{note}_v45_{state}.wav"
            if path.exists():
                rows.append((state, M.analyse(path)))
        for name, a in rows:
            c = a["centroid"]
            b = a["bands"]
            print(
                f"| {name} | {c['attack']:.0f} | {c['body']:.0f} | {c['tail']:.0f} | "
                + " | ".join(f"{b[k]:.3f}" for k in BANDS)
                + " |"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
