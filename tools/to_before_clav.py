#!/usr/bin/env python3
"""Render the round-4 Clavinet once, so round 5 has a real "before".

Applies the exact reverse of the round-5 Clavinet edits (decay law, loop-filter
corner, cubic interpolated read, tangent click), renders, then restores. Every
substitution is asserted, so a drifted source file fails loudly instead of
silently producing a different "before".

    python tools/to_before_clav.py
    bun tools/render_note.ts --all --engines clavinet --out-dir tools/out/synth_clav_before
    python tools/to_before_clav.py --restore
"""
from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src" / "audio" / "engines" / "clavinet.ts"
BAK = ROOT / "tools" / "out" / "before_src" / "clavinet_round5.bak"

# (round 5 text, round 4 text)
EDITS = [
    (
        """    const muteFactor = (1 - 0.75 * mute) / (1 - 0.75 * 0.18);
    const t60 = 5.447 * Math.pow(f0 / 130.81, -0.96) * muteFactor;""",
        """    const t60 = (2.1 - mute * 1.7) * (1 - 0.10 * noteNorm);""",
    ),
    (
        """    const loopFilter = (softTone: boolean) => (softTone ? 5200 : 24000);
    const loopHz = loopFilter(soft) * (1 - mute * 0.62) * (brill ? 1.1 : 0.9);
    const a = 1 - Math.exp((-2 * Math.PI * loopHz) / sampleRate);""",
        """    const loopFilter = (softTone: boolean) => (softTone ? 5200 : 15500);
    const a = 1 - Math.exp((-2 * Math.PI * loopFilter(soft) * (1 - mute * 0.62) * (brill ? 1.1 : 0.9)) / sampleRate);""",
    ),
    (
        "    this.loopLp.setCutoff(loopHz, sampleRate);",
        "    this.loopLp.setCutoff((soft ? 5200 : 15500) * (1 - mute * 0.62) * (brill ? 1.1 : 0.9), sampleRate);",
    ),
    (
        "      const loopOut = this.line.readCubic(this.delay);",
        "      const loopOut = this.line.read(this.delay);",
    ),
    (
        """      const a = this.line.readCubic(this.tapA * len);
      const b = this.line.readCubic(this.tapB * len);""",
        """      const a = this.line.read(this.tapA * len);
      const b = this.line.read(this.tapB * len);""",
    ),
    (
        "    this.clickAmp = 1.6 * this.vel * (brill ? 1 : 0.6);",
        "    this.clickAmp = 0.3 * this.vel * (brill ? 1 : 0.6);",
    ),
]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--restore", action="store_true")
    args = ap.parse_args()

    if args.restore:
        if not BAK.exists():
            raise SystemExit(f"no backup at {BAK}")
        shutil.copyfile(BAK, SRC)
        print(f"restored {SRC.relative_to(ROOT)}")
        return 0

    text = SRC.read_text(encoding="utf-8")
    for new, old in EDITS:
        if text.count(new) != 1:
            raise SystemExit(f"reverse edit does not match exactly once: {new[:60]!r}")
        text = text.replace(new, old)
    BAK.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(SRC, BAK)
    SRC.write_text(text, encoding="utf-8", newline="\n")
    print(f"applied {len(EDITS)} reverse edits; backup at {BAK.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
