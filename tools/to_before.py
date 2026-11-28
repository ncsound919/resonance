#!/usr/bin/env python3
"""Render the pre-study engine for the before/after tables.

`tools/out/before_src/` holds verbatim copies of the files this study changed.
Their reverse edits are listed here explicitly, so the "before" render is the
shipping engine minus this study and nothing else. Every substitution is
asserted, and `--restore` puts the fitted files back byte for byte.

Round 5 extended this to the constants it changed as well (piano stiffness
exponent + default, Rhodes decay law / coupling / detune / mode weights /
contact / drive, Clavinet decay law / loop corner / interpolation / click), so
"before" now means *before round 1*, not "before round 4".

    python tools/to_before.py
    bun tools/render_note.ts --all --out-dir tools/out/synth_before
    python tools/to_before.py --restore
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKUP = ROOT / "tools" / "out" / "before_src"


def backup_path(rel: str) -> Path:
    # Stored with a .bak suffix so tsc never treats the copies as sources.
    return BACKUP / (Path(rel).name + ".bak")


EDITS = {
    "src/audio/engines/piano.ts": [
        ("const B = inharm * 1e-4 * Math.pow(tunedF0 / 261.626, 1.383);",
         "const B = inharm * 1e-4 * (0.55 + 1.75 * norm * norm);"),
        ("      * (0.03 + 2.0 * Math.pow(this.vel, 1.6))",
         "      * (0.65 + 0.55 * this.vel)"),
        ("p['piano.unison_detune'] ?? 0.7", "p['piano.unison_detune'] ?? 2.4"),
        ("p['piano.inharmonicity'] ?? 2.9", "p['piano.inharmonicity'] ?? 3.2"),
        ("const baseT60 = 22.0 * Math.pow", "const baseT60 = 15.5 * Math.pow"),
        ("/ (1 + 0.045 * (n - 1));", "/ (1 + 0.085 * (n - 1));"),
    ],
    "src/audio/engines/rhodes.ts": [
        ("const TINE_WEIGHTS = [1, 0.0011, 0.0006, 0.0003, 0.00015];",
         "const TINE_WEIGHTS = [1, 0.3, 0.16, 0.09, 0.05];"),
        ("      const w = TINE_WEIGHTS[i] * (0.45 + this.vel * 0.9) * Math.pow(this.vel, 0.9 * i);",
         "      const w = TINE_WEIGHTS[i] * (0.45 + this.vel * 0.9);"),
        ("const x = displacement * TINE_TO_METRES * this.fluxScale;",
         "const x = displacement * 4.2e-4 * this.fluxScale;"),
        ("    this.coupling = 0.10 + ((85 - springPos) / 70) * 0.45;",
         "    this.coupling = 0.012 + ((85 - springPos) / 70) * 0.055;"),
        ("(i === 0 ? 0.999 : 1)", "(i === 0 ? 0.9975 : 1)"),
        ("""        sampleRate * (0.00028 + (1 - durometer) * 0.00085) * (1.25 - 0.55 * this.vel)""",
         """        sampleRate * (0.00028 + (1 - durometer) * 0.00085)"""),
        ("""    const tineT60Fundamental =
      31.15
      * Math.pow(Math.max(27.5, tunedF0) / 130.81, -0.402)
      * Math.exp(-0.632 * this.vel);
    // 2(1-r) of the fundamental mode = 1 / its steady-state resonant gain.
    this.couplingNorm = 2 * (1 - Math.exp(-6.907755 / (tineT60Fundamental * sampleRate)));""",
         """    const decayScale = 1.15 - norm * 0.42;"""),
        ("""      const t60 = tineT60Fundamental / TINE_RATIOS[i];""",
         """      const t60 = (i === 0 ? 4.2 : 0.55 / (i * 0.8)) * decayScale * (0.7 + this.vel * 0.5);"""),
        ("""      const t60 = tineT60Fundamental / TONEBAR_RATIOS[i];""",
         """      const t60 = (i === 0 ? 5.5 : 1.1) * decayScale;"""),
        ("this.couplingForce = this.coupling * this.couplingNorm * (xTine - xBar * 0.8);",
         "this.couplingForce = this.coupling * (xTine - xBar * 0.8);"),
        ("  private readonly couplingNorm: number;\n", ""),
        ("TINE_TO_METRES = 3.0e-5", "TINE_TO_METRES = 2.2e-5"),
    ],
    "src/audio/engines/clavinet.ts": [
        ("""    const muteFactor = (1 - 0.75 * mute) / (1 - 0.75 * 0.18);
    const t60 = 5.447 * Math.pow(f0 / 130.81, -0.96) * muteFactor;""",
         """    const t60 = (2.1 - mute * 1.7) * (1 - 0.10 * noteNorm);"""),
        ("""    const loopFilter = (softTone: boolean) => (softTone ? 5200 : 24000);
    const loopHz = loopFilter(soft) * (1 - mute * 0.62) * (brill ? 1.1 : 0.9);
    const a = 1 - Math.exp((-2 * Math.PI * loopHz) / sampleRate);""",
         """    const loopFilter = (softTone: boolean) => (softTone ? 5200 : 15500);
    const a = 1 - Math.exp((-2 * Math.PI * loopFilter(soft) * (1 - mute * 0.62) * (brill ? 1.1 : 0.9)) / sampleRate);"""),
        ("    this.loopLp.setCutoff(loopHz, sampleRate);",
         "    this.loopLp.setCutoff((soft ? 5200 : 15500) * (1 - mute * 0.62) * (brill ? 1.1 : 0.9), sampleRate);"),
        ("      const loopOut = this.line.readCubic(this.delay);",
         "      const loopOut = this.line.read(this.delay);"),
        ("""      const a = this.line.readCubic(this.tapA * len);
      const b = this.line.readCubic(this.tapB * len);""",
         """      const a = this.line.read(this.tapA * len);
      const b = this.line.read(this.tapB * len);"""),
        ("    this.clickAmp = 1.6 * this.vel * (brill ? 1 : 0.6);",
         "    this.clickAmp = 0.3 * this.vel * (brill ? 1 : 0.6);"),
    ],
    "src/audio/engines/wurlitzer.ts": [
        # Round 4 replaced this engine's generator (harmonic modal bank + the
        # published cantilever set), so there is no reversible "before" for it:
        # the round-3 before column in docs/REFERENCE_MATCH.md is the recorded
        # tools/out/compare_baseline_check.json, not a re-render.
    ],
    "src/tokens/designTokens.json": [
        ('"id": "piano.unison_detune", "label": "Unison Spread", "unit": "ct", "min": 0, "max": 12, "default": 0.7',
         '"id": "piano.unison_detune", "label": "Unison Spread", "unit": "ct", "min": 0, "max": 12, "default": 2.4'),
        ('"id": "piano.inharmonicity", "label": "Stretch Curve", "unit": "B×10⁴", "min": 0.5, "max": 8.0, "default": 2.9',
         '"id": "piano.inharmonicity", "label": "Stretch Curve", "unit": "B×10⁴", "min": 0.5, "max": 8.0, "default": 3.2'),
    ],
}


def restore() -> None:
    for rel in EDITS:
        shutil.copyfile(backup_path(rel), ROOT / rel)
    print("restored fitted sources")


def to_before() -> None:
    BACKUP.mkdir(parents=True, exist_ok=True)
    # Read every file and validate every edit before writing anything, so a
    # drifted source cannot leave the tree half-patched.
    staged = {}
    for rel, edits in EDITS.items():
        path = ROOT / rel
        text = path.read_text(encoding="utf-8")
        for new, old in edits:
            if text.count(new) != 1:
                raise SystemExit(f"{rel}: expected exactly one match for {new!r}")
            text = text.replace(new, old)
        staged[rel] = text
    for rel in EDITS:
        shutil.copyfile(ROOT / rel, backup_path(rel))
    for rel, text in staged.items():
        (ROOT / rel).write_text(text, encoding="utf-8", newline="")
    print("patched sources back to the pre-study constants")


if __name__ == "__main__":
    if "--restore" in sys.argv:
        restore()
    else:
        to_before()
