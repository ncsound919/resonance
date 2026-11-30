#!/usr/bin/env python3
"""Render Pianoteq 9 reference notes via CLI (measurement oracle).

Generates a one-note MIDI, renders through Pianoteq CLI, normalizes to 32-bit
float WAV for analysis. This is analysis material only; do not ship/sample it.

Examples:
  python tools/render_pianoteq_cli.py --preset "NY Steinway D Classical" --note 60 --velocity 95 --seconds 4 --out tools/out/ref_ptq/piano_n60_v95.wav
  python tools/render_pianoteq_cli.py --matrix --out-dir tools/out/ref_ptq
"""
from __future__ import annotations

import argparse
import json
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

PTQ_EXE = Path(r"C:\Program Files\Modartt\Pianoteq 9\Pianoteq 9.exe")
SR = 48000

DEFAULT_MATRIX = {
    "piano": {
        "preset": "NY Steinway D Classical",
        "notes": [48, 55, 60, 67, 72],
        "vels": [32, 64, 96, 127],
        "seconds": 4.0,
    },
    "rhodes": {
        "preset": "MKII Basic Mono",
        "notes": [48, 55, 60, 67, 72],
        "vels": [32, 64, 96, 127],
        "seconds": 4.0,
    },
    "wurlitzer": {
        "preset": "W2 Basic Mono",
        "notes": [48, 55, 60, 67, 72],
        "vels": [32, 64, 96, 127],
        "seconds": 4.0,
    },
    "clavinet": {
        "preset": "Clavinet D6 Basic",
        "notes": [48, 55, 60, 67, 72],
        "vels": [32, 64, 96, 127],
        "seconds": 4.0,
    },
}


def vlq(n: int) -> bytes:
    buf = n & 0x7F
    out = []
    while n > 0x7F:
        n >>= 7
        out.append((n & 0x7F) | 0x80)
    out.reverse()
    out.append(buf)
    return bytes(out)


def write_one_note_midi(path: Path, note: int, velocity: int, seconds: float) -> None:
    # Simple type-0 MIDI, 480 ticks/quarter, 120 BPM => 96000 ticks per 4s? Use 480 TPQ, tempo 500000us.
    tpq = 480
    tempo_us = 500000  # 120 bpm
    ticks_per_sec = tpq * 1_000_000 / tempo_us
    note_on_tick = int(0.05 * ticks_per_sec)
    note_off_tick = int(max(0.2, seconds - 0.1) * ticks_per_sec)
    end_tick = int(seconds * ticks_per_sec)

    trk = bytearray()
    # tempo meta
    trk += vlq(0) + b"\xFF\x51\x03" + struct.pack(">I", tempo_us)[1:]
    # note on
    trk += vlq(note_on_tick) + bytes([0x90, note & 0x7F, velocity & 0x7F])
    # note off
    delta_off = max(0, note_off_tick - note_on_tick)
    trk += vlq(delta_off) + bytes([0x80, note & 0x7F, 0])
    # end of track
    delta_end = max(0, end_tick - note_off_tick)
    trk += vlq(delta_end) + b"\xFF\x2F\x00"

    with path.open("wb") as f:
        f.write(b"MThd")
        f.write(struct.pack(">IHHH", 6, 0, 1, tpq))
        f.write(b"MTrk")
        f.write(struct.pack(">I", len(trk)))
        f.write(trk)


def decode_to_float_wav(src: Path, dst: Path) -> None:
    exe = shutil.which("ffmpeg")
    if exe is None:
        raise SystemExit("ffmpeg not found; needed to decode/normalize PTQ output")
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [exe, "-y", "-loglevel", "error", "-i", str(src), "-ac", "2", "-ar", str(SR), "-c:a", "pcm_f32le", str(dst)],
        check=True,
    )


def render_one(preset: str, note: int, velocity: int, seconds: float, out: Path, ptq: Path) -> dict:
    if not ptq.exists():
        raise SystemExit(f"Pianoteq CLI not found: {ptq}")
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        midi = td / "note.mid"
        raw = td / "out.wav"
        write_one_note_midi(midi, note, velocity, seconds)
        cmd = [
            str(ptq),
            "--headless",
            "--quiet",
            "--preset", preset,
            "--midi", str(midi),
            "--wav", str(raw),
            "--rate", str(SR),
            "--bit-depth", "32",
        ]
        subprocess.run(cmd, check=True)
        decode_to_float_wav(raw, out)
    return {"preset": preset, "note": note, "velocity": velocity, "seconds": seconds, "file": str(out)}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ptq", default=str(PTQ_EXE))
    ap.add_argument("--preset")
    ap.add_argument("--note", type=int, default=60)
    ap.add_argument("--velocity", type=int, default=95)
    ap.add_argument("--seconds", type=float, default=4.0)
    ap.add_argument("--out")
    ap.add_argument("--matrix", action="store_true")
    ap.add_argument("--out-dir")
    ap.add_argument("--engines", help="Comma-separated engine keys for matrix (piano,rhodes,wurlitzer,clavinet)")
    ap.add_argument("--manifest")
    args = ap.parse_args()
    ptq = Path(args.ptq)

    if args.matrix:
        out_dir = Path(args.out_dir or "tools/out/ref_ptq")
        engines = [e.strip() for e in args.engines.split(",")] if args.engines else list(DEFAULT_MATRIX.keys())
        rows = []
        for engine in engines:
            spec = DEFAULT_MATRIX.get(engine)
            if not spec:
                raise SystemExit(f"unknown matrix engine {engine}")
            for note in spec["notes"]:
                for vel in spec["vels"]:
                    file = out_dir / f"{engine}_n{note}_v{vel}.wav"
                    row = render_one(spec["preset"], note, vel, float(spec["seconds"]), file, ptq)
                    row["engine"] = engine
                    rows.append(row)
                    print(file)
        manifest = args.manifest or str(out_dir / "manifest.json")
        Path(manifest).parent.mkdir(parents=True, exist_ok=True)
        Path(manifest).write_text(json.dumps({"sr": SR, "rows": rows}, indent=2), encoding="utf-8")
        print(f"wrote {manifest}")
        return 0

    if not args.preset or not args.out:
        ap.error("--preset and --out required (or use --matrix)")
    row = render_one(args.preset, args.note, args.velocity, args.seconds, Path(args.out), ptq)
    print(json.dumps(row))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
