#!/usr/bin/env python3
"""Build a licence-clean Clavinet reference set from an SF2.

Source (recorded here because every number in docs/REFERENCE_MATCH.md depends on
it, and because the licence is the reason the study can use it at all):

  "Harpsi and Clavi section GM" - sf2, 2.6 MB
  presets 000-006 Harpsichord, 000-007 Clavinet
  samples: real Hohner Clavinet (A1 E2 A2 E3 G3 B3 F4 A4 C5 A5 zones), not a
  synth; the upload notes explicitly say "real instrument based instead of
  synth sampled"
  by Versilian, arachno, compiled by Mike77154, uploaded 2023-03-16
  license: Creative Commons Attribution 3.0 Unported (CC BY 3.0) -
  attribution required. The archive metadata is CC-BY-SA but "the files
  themselves have their respective licenses" and this file is CC BY 3.0.

Nothing is redistributed: the SF2 stays in the Downloads folder and only
resampled single notes are written into tools/out/, which is gitignored.

The clavinet preset has a single velocity layer, so this script writes one file
per note (v45) and nothing is claimed about the velocity->brightness law.

    python tools/build_clav_refs.py
"""
from __future__ import annotations

import argparse
import json
import sys
from math import gcd
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT.parent / "analog" / "tools"))
import measure as M  # noqa: E402
import sf2utils.sf2parse as sp  # noqa: E402

SF2 = Path(r"C:\Users\Asus\Downloads\analog_refs\clavinet\Harpsi_and_Clavi_GM.sf2")
PRESET = "Clavinet"
INSTRUMENT = "Clavinet0"     # Clavinet1 is a duplicate of the same samples
NOTES = [48, 55, 60, 67]
VELOCITY = 45                # the only layer in the file
DURATION = 4.0
SR = 48000
LICENSE = ("CC BY 3.0 Unported - Harpsi and Clavi section GM by Versilian, "
           "arachno, compiled by Mike77154 (musical-artifacts.com/artifacts/2775)")


def load_zones() -> list[dict]:
    sf = sp.Sf2File(open(SF2, "rb"))
    inst = [i for i in sf.instruments if i.name == INSTRUMENT][0]
    zones = []
    for bag in inst.bags:
        s = bag.sample
        if s is None or bag.key_range is None:
            continue
        lo, hi = bag.key_range
        data = np.frombuffer(s.raw_sample_data, dtype="<i2").astype(np.float64) / 32768.0
        zones.append({
            "lokey": int(lo), "hikey": int(hi),
            "base": int(bag.base_note if bag.base_note is not None else s.original_pitch),
            "sample": s.name, "sr": int(round(s.sample_rate)),
            "len": len(data) / s.sample_rate,
            "loopStart": int(s.start_loop), "loopEnd": int(s.end_loop),
            "data": data,
        })
    return zones


def pick(zones: list[dict], note: int) -> dict:
    best = None
    for z in zones:
        if z["lokey"] <= note <= z["hikey"]:
            if best is None or abs(note - z["base"]) < abs(note - best["base"]):
                best = z
    if best is None:
        raise SystemExit(f"no clavi zone covers note {note}")
    return best


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT / "tools" / "out" / "ref_clav"))
    ap.add_argument("--json", default=str(ROOT / "tools" / "out" / "ref_set_clav.json"))
    args = ap.parse_args()
    if not SF2.exists():
        raise SystemExit(f"missing {SF2}")

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    zones = load_zones()
    manifest = []
    for note in NOTES:
        z = pick(zones, note)
        x = z["data"].copy()
        sr = z["sr"]
        # Play the zone's sample at the requested key, exactly as a sampler
        # would: the decay time scales with the transposition, which is recorded
        # in the manifest and corrected for in the fit.
        semis = note - z["base"]
        ratio = 2.0 ** (-semis / 12.0)
        if abs(ratio - 1.0) > 1e-9:
            num, den = round(ratio * 1000), 1000
            g = gcd(num, den)
            y = resample_poly(x, num // g, den // g)
        else:
            y = x
        if sr != SR:
            g = gcd(int(sr), SR)
            y = resample_poly(y, SR // g, int(sr) // g)
            sr = SR
        # The file's own tail loop holds the last few ms; drop it and keep the
        # one-shot decay, which is what a T60 can be read from.
        n = int(DURATION * SR)
        if y.size > n:
            y = y[:n]
            fade = int(0.02 * SR)
            y[-fade:] *= np.linspace(1.0, 0.0, fade) ** 2
        peak = float(np.max(np.abs(y))) or 1.0
        y = (y / peak * 0.9).astype(np.float32)
        name = f"clavinet_n{note}_v{VELOCITY}.wav"
        wavfile.write(out_dir / name, SR, y)
        manifest.append({
            "engine": "clavinet", "note": note, "velocity": VELOCITY,
            "file": name, "sfz": str(SF2), "preset": PRESET,
            "sample": z["sample"], "keycenter": z["base"],
            "semitones": semis, "sampleRate": z["sr"],
            "sourceLength": round(z["len"], 3),
            "duration": round(len(y) / SR, 3),
            "license": LICENSE,
        })
        print(f"{name:22s} {len(y) / SR:5.2f}s from {z['sample']:22s} "
              f"zone {z['lokey']}-{z['hikey']} base {z['base']} ({semis:+d} st) "
              f"src {z['len']:.2f}s @ {z['sr']} Hz")
    Path(args.json).write_text(json.dumps({"sources": {"clavinet": str(SF2)},
                                           "license": LICENSE,
                                           "entries": manifest}, indent=2),
                               encoding="utf-8")
    print(f"\nwrote {len(manifest)} files to {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
