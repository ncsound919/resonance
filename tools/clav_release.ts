/**
 * Round 6 probe, part 1: render the Clavinet release-drop cells.
 *
 * Writes one file per (note x control) with the key released 0.4 s in, so
 * `tools/clav_release.py` can measure the glide with a proper analytic-signal
 * estimator (numpy/scipy, the same tools measure.py uses).
 *
 * The yarn damper joins the two string halves, so the speaking length grows and
 * the pitch *falls* by about three semitones before the damper stops the
 * string. The engine models that as a 45 ms delay-length ramp.
 *
 *   bun tools/clav_release.ts
 *   python tools/clav_release.py
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EngineHost } from '../src/audio/engines/host';
import tokens from '../src/tokens/designTokens.json';

const SR = 48000;
const BLOCK = 128;
const OUT = join(process.cwd(), 'tools', 'out', 'rel');
const DROPS = [0, -1, -2, -3, -4];
const NOTES = [48, 55, 60, 67];

function defaultParams(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const group of Object.values(tokens.parameters)) {
    for (const p of group as Array<{ id: string; default: number }>) out[p.id] = p.default;
  }
  return out;
}

function writeWavFloat32(path: string, l: Float32Array) {
  const frames = l.length;
  const buffer = Buffer.alloc(44 + frames * 4);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + frames * 4, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(3, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SR, 24);
  buffer.writeUInt32LE(SR * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(32, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 4, 40);
  let o = 44;
  for (let i = 0; i < frames; i++) {
    buffer.writeFloatLE(l[i], o);
    o += 4;
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path, buffer);
}

function render(note: number, releaseSt: number) {
  const params = defaultParams();
  params['clav.release_drop'] = releaseSt;
  const host = new EngineHost(SR);
  host.setInstrument('clavinet');
  host.setParams(params, {
    clavPickupMode: 'A+B',
    clavToneSwitches: { soft: false, medium: false, treble: false, brilliant: true },
    clavPedals: { wahOn: false, phaserOn: false, compOn: false },
    bellFamily: 'church',
    bellMallet: 'iron_clapper',
    tierceMode: 'minor',
  });
  const total = Math.round(SR * 0.55);
  const l = new Float32Array(total);
  const r = new Float32Array(total);
  const offAt = Math.round(SR * 0.4);
  host.noteOn(note, 95);
  for (let pos = 0; pos < total; pos += BLOCK) {
    if (pos === offAt) host.noteOff(note);
    host.render(l.subarray(pos, pos + BLOCK), r.subarray(pos, pos + BLOCK), BLOCK);
  }
  return l;
}

for (const note of NOTES) {
  for (const st of DROPS) {
    const l = render(note, st);
    const name = `clav_n${note}_drop${String(st).replace('-', 'm')}.wav`;
    writeWavFloat32(join(OUT, name), l);
  }
}
console.log(`wrote ${NOTES.length * DROPS.length} files to ${OUT}`);
