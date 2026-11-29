/**
 * Offline render harness for the five physical engines.
 *
 * Renders single notes and chords through the real EngineHost (the same code
 * the AudioWorklet runs), writes WAV files, and prints measurable checks:
 * peak/RMS, spectral centroid, fundamental energy, decay ratio and CPU cost.
 *
 *   bun tools/render_engines.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EngineHost } from '../src/audio/engines/host';
import { InstrumentId } from '../src/bridge/types';
import tokens from '../src/tokens/designTokens.json';

const SR = 48000;
const BLOCK = 128;
const OUT_DIR = join(process.cwd(), 'tools', 'out');

function defaultParams(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const group of Object.values(tokens.parameters)) {
    for (const p of group as Array<{ id: string; default: number }>) out[p.id] = p.default;
  }
  return out;
}

interface RenderResult {
  l: Float32Array;
  r: Float32Array;
  cpuMs: number;
}

function render(
  instrument: InstrumentId,
  notes: number[],
  velocity: number,
  seconds: number,
  params: Record<string, number>,
  releaseAt = 1.6
): RenderResult {
  const host = new EngineHost(SR);
  host.setInstrument(instrument);
  host.setParams(params, {
    clavPickupMode: 'A+B',
    clavToneSwitches: { soft: false, medium: false, treble: false, brilliant: true },
    clavPedals: { wahOn: true, phaserOn: false, compOn: true },
    bellFamily: 'church',
    bellMallet: 'iron_clapper',
    tierceMode: 'minor',
  });
  for (const n of notes) host.noteOn(n, velocity);
  const total = Math.floor(SR * seconds);
  const l = new Float32Array(total);
  const r = new Float32Array(total);
  const t0 = performance.now();
  let released = false;
  for (let pos = 0; pos < total; pos += BLOCK) {
    if (!released && pos >= releaseAt * SR) {
      for (const n of notes) host.noteOff(n);
      released = true;
    }
    const n = Math.min(BLOCK, total - pos);
    host.render(l.subarray(pos, pos + n), r.subarray(pos, pos + n), n);
  }
  const cpuMs = performance.now() - t0;
  return { l, r, cpuMs };
}

function metrics(sig: Float32Array, other: Float32Array, f0: number) {
  let peak = 0;
  let sum = 0;
  let dc = 0;
  let nan = 0;
  for (let i = 0; i < sig.length; i++) {
    const v = sig[i];
    if (!Number.isFinite(v)) nan++;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sum += v * v;
    dc += v;
  }

  // Spectral centroid from a Hann-windowed Goertzel sweep (0.25 - 0.55 s).
  const start = Math.floor(0.25 * SR);
  const win = 2048;
  const bins = 110;
  let num = 0;
  let den = 0;
  const binEnergies: Array<{ f: number; e: number }> = [];
  for (let b = 0; b < bins; b++) {
    const f = 40 * Math.pow(12000 / 40, b / (bins - 1));
    const w = (2 * Math.PI * f) / SR;
    const coeff = 2 * Math.cos(w);
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < win; i++) {
      const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (win - 1));
      s0 = sig[start + i] * hann + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    const mag = Math.sqrt(s1 * s1 + s2 * s2 - coeff * s1 * s2);
    num += f * mag;
    den += mag;
    binEnergies.push({ f, e: mag });
  }
  const centroid = den > 0 ? num / den : 0;

  const near = (target: number) => {
    let best = 0;
    for (const b of binEnergies) {
      if (Math.abs(Math.log(b.f / target)) < Math.log(1.06) && b.e > best) best = b.e;
    }
    return best;
  };
  const fund = near(f0);
  const second = near(f0 * 2);
  const totalE = binEnergies.reduce((a, b) => a + b.e, 0);

  const rmsWindow = (t0: number, t1: number) => {
    const a = Math.floor(t0 * SR);
    const b = Math.min(sig.length, Math.floor(t1 * SR));
    let acc = 0;
    for (let i = a; i < b; i++) acc += (sig[i] + other[i]) * 0.5 * ((sig[i] + other[i]) * 0.5);
    return Math.sqrt(acc / Math.max(1, b - a));
  };

  return {
    peak,
    rms: Math.sqrt(sum / sig.length),
    dc: dc / sig.length,
    nan,
    centroid,
    fundEnergy: fund,
    secondRatio: fund > 0 ? second / fund : 0,
    fundShare: totalE > 0 ? fund / totalE : 0,
    early: rmsWindow(0.15, 0.6),
    late: rmsWindow(2.4, 2.95),
  };
}

function writeWav(path: string, l: Float32Array, r: Float32Array) {
  const frames = l.length;
  const buffer = Buffer.alloc(44 + frames * 4);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + frames * 4, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(SR, 24);
  buffer.writeUInt32LE(SR * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 4, 40);
  let o = 44;
  for (let i = 0; i < frames; i++) {
    const a = Math.max(-1, Math.min(1, l[i]));
    const b = Math.max(-1, Math.min(1, r[i]));
    buffer.writeInt16LE(Math.round(a * 32767), o);
    buffer.writeInt16LE(Math.round(b * 32767), o + 2);
    o += 4;
  }
  writeFileSync(path, buffer);
}

const INSTRUMENTS: Array<{ id: InstrumentId; note: number; vel: number }> = [
  { id: 'piano', note: 60, vel: 100 },
  { id: 'rhodes', note: 60, vel: 100 },
  { id: 'wurlitzer', note: 60, vel: 100 },
  { id: 'clavinet', note: 60, vel: 110 },
  { id: 'bells', note: 60, vel: 110 },
];

mkdirSync(OUT_DIR, { recursive: true });
const params = defaultParams();
const failures: string[] = [];

console.log('engine      peak    rms    centroid  fund%  2nd/f   early→late   cpu×RT   nan');
console.log('---------------------------------------------------------------------------------');

for (const spec of INSTRUMENTS) {
  const f0 = 440 * Math.pow(2, (spec.note - 69) / 12);
  const res = render(spec.id, [spec.note], spec.vel, 3.2, params);
  const m = metrics(res.l, res.r, f0);
  const cpuRatio = res.cpuMs / 1000 / 3.2;
  const decayDb = 20 * Math.log10(Math.max(1e-9, m.late) / Math.max(1e-9, m.early));
  writeWav(join(OUT_DIR, `${spec.id}-c4.wav`), res.l, res.r);

  console.log(
    `${spec.id.padEnd(11)} ${m.peak.toFixed(3)}  ${m.rms.toFixed(4)}  ${m.centroid
      .toFixed(0)
      .padStart(6)} Hz  ${(m.fundShare * 100).toFixed(1).padStart(5)}%  ${m.secondRatio
      .toFixed(2)
      .padStart(5)}  ${decayDb.toFixed(1).padStart(6)} dB  ${cpuRatio.toFixed(2).padStart(6)}  ${m.nan}`
  );

  if (m.nan > 0) failures.push(`${spec.id}: non-finite samples`);
  if (m.peak < 0.01) failures.push(`${spec.id}: silent (peak ${m.peak.toFixed(4)})`);
  if (m.peak >= 0.999) failures.push(`${spec.id}: pinned at full scale (peak ${m.peak.toFixed(3)})`);
  if (m.centroid < 80) failures.push(`${spec.id}: no spectral content`);
  if (m.early > 0.0005 && decayDb > -0.4) failures.push(`${spec.id}: does not decay`);
  if (!Number.isFinite(m.centroid)) failures.push(`${spec.id}: bad centroid`);
}

// Polyphony + voice stealing cost.
const chord = [48, 55, 60, 64, 67, 72, 76, 79];
for (const spec of INSTRUMENTS) {
  const res = render(spec.id, chord, 105, 2.0, params, 1.2);
  let peak = 0;
  let nan = 0;
  for (let i = 0; i < res.l.length; i++) {
    if (!Number.isFinite(res.l[i])) nan++;
    peak = Math.max(peak, Math.abs(res.l[i]));
  }
  console.log(
    `chord ${spec.id.padEnd(10)} peak=${peak.toFixed(3)} cpu=${(res.cpuMs / 1000 / 2).toFixed(2)}×RT nan=${nan}`
  );
  if (nan > 0) failures.push(`${spec.id}: chord produced non-finite samples`);
  if (peak < 0.02) failures.push(`${spec.id}: chord silent`);
}

if (failures.length > 0) {
  console.error('\nFAILURES:');
  for (const f of failures) console.error(' - ' + f);
  process.exit(1);
}
console.log('\nAll engine checks passed. WAVs in tools/out/');
