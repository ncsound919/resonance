"""Render reference notes from Pianoteq 9 through its VST3, offline.

Used only as a measurement target for the Resonance/Forme realism work.
The output is analysis material; do not ship it or sample it into a product.
"""
import argparse
import os
import sys

import numpy as np
from scipy.io import wavfile

import dawdreamer as daw

PIANOTEQ_CANDIDATES = [
    r"C:\Program Files\Common Files\VST3\Pianoteq 9\Pianoteq 9.vst3\Contents\x86_64-win\Pianoteq 9.vst3",
    r"C:\Program Files\Common Files\VST3\Pianoteq 9\Pianoteq 9.vst3",
]


def find_plugin() -> str:
    for p in PIANOTEQ_CANDIDATES:
        if os.path.exists(p):
            return p
    raise SystemExit("Pianoteq VST3 not found")


def render(note: int, velocity: int, seconds: float, sr: int, patch: int | None):
    engine = daw.RenderEngine(sr, 512)
    plugin = engine.make_plugin_processor("pianoteq", find_plugin())
    if patch is not None:
        plugin.load_midi_program(patch) if hasattr(plugin, "load_midi_program") else None
    engine.load_graph([(plugin, [])])
    plugin.add_midi_note(note, velocity, 0.05, seconds * 0.9)
    engine.render(seconds)
    audio = np.asarray(engine.get_audio())
    # dawdreamer returns (samples, channels) in 0.9.x; normalize to (channels, samples)
    if audio.ndim == 2 and audio.shape[0] > audio.shape[1]:
        audio = audio.T
    return audio


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--note", type=int, default=60)
    ap.add_argument("--velocity", type=int, default=95)
    ap.add_argument("--seconds", type=float, default=4.0)
    ap.add_argument("--sr", type=int, default=48000)
    ap.add_argument("--patch", type=int, default=None)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    audio = render(a.note, a.velocity, a.seconds, a.sr, a.patch)
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    peak = float(np.max(np.abs(audio)))
    if peak > 1.0:
        audio = audio / peak * 0.99
    wavfile.write(a.out, a.sr, (audio * 32767).astype(np.int16))
    print(
        f"wrote {a.out}: note {a.note} vel {a.velocity}, "
        f"{audio.shape[1]/a.sr:.2f}s, peak {peak:.3f}"
    )


if __name__ == "__main__":
    main()
