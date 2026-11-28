#!/usr/bin/env python3
"""Build the reference note set for the resonance reference-match study.

One real recording per (engine, note, velocity): the SFZ region that the sampler
would play is resolved (with full <global>/<master>/<group>/<region> inheritance,
which analog/tools/sfz_map.py does not model), decoded, resampled to concert
pitch, trimmed, peak-normalised and cropped. Output goes to tools/out/ref/,
which is gitignored: these are third party recordings and must never be
committed.

    python tools/build_refs.py
    python tools/build_refs.py --json tools/out/ref_set.json

Every file is named <engine>_n<note>_v<velocity>.wav, matching what
tools/render_note.ts writes into tools/out/synth/.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
from math import gcd
from pathlib import Path

import numpy as np
from scipy.io import wavfile

ROOT = Path(__file__).resolve().parent.parent
ANALOG_TOOLS = ROOT.parent / "analog" / "tools"
sys.path.insert(0, str(ANALOG_TOOLS))

import measure as M  # noqa: E402
import sfz_map  # noqa: E402

NOTES = [48, 55, 60, 67]      # C3 G3 C4 G4
VELOCITIES = [45, 95]
DURATION = 4.0               # seconds kept after trimming (same as the renders)
SR = 48000

# Measurement only, nothing is redistributed: see docs/REFERENCE_MATCH.md.
SOURCES = {
    "piano": Path(r"E:\VST PLUGINS\SplendidGrandPiano\Splendid Grand Piano.sfz"),
    "rhodes": Path(
        r"C:\Users\Asus\Downloads\analog_refs\jlearman.jRhodes3c"
        r"\jRhodes3c-looped-flac-sfz\_jRhodes-mono-looped.sfz"
    ),
    "wurlitzer": Path(
        r"C:\Users\Asus\Downloads\analog_refs\GregSullivan.E-Pianos"
        r"\Wurlitzer EP200\Wurlitzer EP200.sfz"
    ),
}

# The unlooped sibling of the Rhodes set (jRhodes3d). Its `_3d` samples are the
# full, unlooped takes, so a T60 measured here is the instrument's own decay
# instead of a loop hold. Mono, no velocity crossfade (the crossfaded variant
# blends two layers, which would make the decay a sum of two exponentials).
RHODES3D = Path(
    r"C:\Users\Asus\Downloads\analog_refs\jlearman.jRhodes3d"
    r"\jRhodes3d-mono-no-xfade.sfz"
)

VARIANTS = {
    "base": SOURCES,
    "rhodes3d": {"rhodes": RHODES3D},
}

TAG_RE = re.compile(r"<(\w+)>")
OPCODE_RE = sfz_map.OPCODE_RE


def parse_sfz(path: Path) -> tuple[list[dict], dict]:
    """Flat region list with the SFZ inheritance chain applied.

    `sfz_map.parse_sfz` only merges <global> into <region>, so group-level
    `lovel`/`hivel` are lost and every note resolves to the first velocity
    layer that happens to share the key range. That silently produced the wrong
    dynamic layer (and, for the Splendid Grand, the resonance layer) here.
    Regions gated by a controller (`locc64` = pedal-down resonance strings) are
    dropped: they are not what a plain, pedal-up note plays.
    """
    text = path.read_text(encoding="utf-8", errors="replace")
    text = sfz_map._expand(text, {}, path.parent)

    global_ops: dict[str, str] = {}
    master_ops: dict[str, str] = {}
    group_ops: dict[str, str] = {}
    control: dict[str, str] = {}
    entries: list[dict] = []
    active: dict | None = None   # dict receiving bare opcode lines

    def ops_of(segment: str) -> dict[str, str]:
        return {m.group(1).lower(): m.group(2).strip() for m in OPCODE_RE.finditer(segment)}

    for raw in text.splitlines():
        line = raw.split("//")[0]
        if not line.strip():
            continue
        tags = list(TAG_RE.finditer(line))
        if tags:
            for i, tag in enumerate(tags):
                name = tag.group(1).lower()
                start = tag.end()
                end = tags[i + 1].start() if i + 1 < len(tags) else len(line)
                ops = ops_of(line[start:end])
                if name == "global":
                    global_ops = ops
                    active = global_ops
                elif name == "master":
                    master_ops = ops
                    active = master_ops
                elif name == "group":
                    group_ops = ops
                    active = group_ops
                elif name == "region":
                    entry = {"group": dict(group_ops), "ops": dict(ops)}
                    entries.append(entry)
                    active = entry["ops"]
                elif name == "control":
                    control = ops
                    active = control
                else:
                    active = None
            continue
        if active is not None:
            active.update(ops_of(line))

    regions: list[dict] = []
    for e in entries:
        if any(k.startswith("locc") for k in e["group"]) or any(k.startswith("locc") for k in e["ops"]):
            continue
        merged: dict[str, str] = {}
        merged.update(global_ops)
        merged.update(master_ops)
        merged.update(e["group"])
        merged.update(e["ops"])
        regions.append(merged)
    return regions, control


def decode_note(sfz: Path, note: int, velocity: int) -> tuple[np.ndarray, dict]:
    regions, control = parse_sfz(sfz)
    # Nearest-keycenter picker: a transposed sample would carry the partial
    # structure of the note it was recorded at, not of the note being played.
    region = sfz_map.region_for(regions, note, velocity)
    if region is None:
        raise SystemExit(f"{sfz.name}: no region for note {note} vel {velocity}")
    default_path = control.get("default_path", "")
    src = (sfz.parent / default_path / region["sample"]).resolve()
    if not src.exists():
        src = (sfz.parent / region["sample"]).resolve()

    with tempfile.TemporaryDirectory() as td:
        raw = Path(td) / "raw.wav"
        sfz_map.decode(src, raw)          # 48 kHz, mono, float32
        x, sr = M.load_mono(raw, target_sr=SR)

    # Slow-start samples carry a lead-in offset in frames.
    offset = sfz_map._int(region.get("offset"), 0) or 0
    if offset > 0:
        x = x[offset:]

    center = sfz_map._int(region.get("pitch_keycenter"),
                          sfz_map._int(region.get("key"), note)) or note
    tune = float(region.get("tune", 0.0))
    semis = (note - center) + tune / 100.0
    if abs(semis) > 1e-6:
        from scipy.signal import resample_poly

        ratio = 2.0 ** (-semis / 12.0)
        num, den = round(ratio * 1000), 1000
        g = gcd(num, den)
        x = resample_poly(x, num // g, den // g)

    info = {
        "sample": str(src),
        "keycenter": center,
        "semitones": round(semis, 3),
        "tuneCents": tune,
        "offset": offset,
        "lovel": sfz_map._int(region.get("lovel"), 0),
        "hivel": sfz_map._int(region.get("hivel"), 127),
    }
    return x, info


def condition(x: np.ndarray) -> np.ndarray:
    """Trim, crop to DURATION, fade the crop, then peak-normalise."""
    start, end = M.find_note(x, SR)
    x = x[start:end]
    n = int(DURATION * SR)
    if x.size > n:
        x = x[:n]
        fade = int(0.05 * SR)
        x[-fade:] *= np.linspace(1.0, 0.0, fade) ** 2
    peak = float(np.max(np.abs(x))) or 1.0
    return (x / peak * 0.9).astype(np.float32)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=None)
    ap.add_argument("--json", default=None)
    ap.add_argument("--variant", choices=sorted(VARIANTS), default="base",
                    help="base = the studied set; rhodes3d = the unlooped Rhodes take")
    args = ap.parse_args()

    sources = VARIANTS[args.variant]
    out_dir = Path(args.out) if args.out else ROOT / "tools" / "out" / (
        "ref" if args.variant == "base" else f"ref_{args.variant}")
    out_json = Path(args.json) if args.json else ROOT / "tools" / "out" / (
        "ref_set.json" if args.variant == "base" else f"ref_set_{args.variant}.json")
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest: list[dict] = []

    for engine, sfz in sources.items():
        if not sfz.exists():
            raise SystemExit(f"missing reference SFZ: {sfz}")
        for note in NOTES:
            for vel in VELOCITIES:
                x, info = decode_note(sfz, note, vel)
                x = condition(x)
                name = f"{engine}_n{note}_v{vel}.wav"
                wavfile.write(out_dir / name, SR, x)
                peak_db = 20 * np.log10(np.max(np.abs(x)) + 1e-20)
                manifest.append({
                    "engine": engine, "note": note, "velocity": vel,
                    "file": name, "sfz": str(sfz), "duration": round(len(x) / SR, 3),
                    "peakDb": round(float(peak_db), 2), **info,
                })
                print(f"{name:24s} {len(x) / SR:5.2f}s from {Path(info['sample']).name:22s} "
                      f"keycenter {info['keycenter']:3d} ({info['semitones']:+5.2f} st) "
                      f"vel layer {info['lovel']}-{info['hivel']}")

    Path(out_json).write_text(
        json.dumps({"sources": {k: str(v) for k, v in sources.items()}, "entries": manifest},
                   indent=2),
        encoding="utf-8",
    )
    print(f"\nwrote {len(manifest)} files to {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
