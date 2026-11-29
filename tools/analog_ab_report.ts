/**
 * Before/after evidence for the analog chain.
 *
 * Reads the two sets of 16-bit renders produced by `tools/render_engines.ts`
 * (the same default preset, the same note C4 / velocity 100 path) and prints
 * peak, RMS, DC, spectral centroid and the low/high spectral shares side by
 * side.
 *
 *   bun tools/analog_ab_report.ts
 *
 * `tools/out/before/` holds renders from the dry physical model, `tools/out/`
 * holds the current (analog chain) renders.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import tokens from '../src/tokens/designTokens.json';
import { EngineHost } from '../src/audio/engines/host';
import type { InstrumentId } from '../src/bridge/types';

const SR = 48000;
const ENGINES: InstrumentId[] = ['piano', 'rhodes', 'wurlitzer', 'clavinet', 'bells'];
const ROOT = join(process.cwd(), 'tools', 'out');

const extras = {
  clavPickupMode: 'A+B' as const,
  clavToneSwitches: { soft: false, medium: false, treble: false, brilliant: true },
  clavPedals: { wahOn: true, phaserOn: false, compOn: true },
  bellFamily: 'church' as const,
  bellMallet: 'iron_clapper' as const,
  tierceMode: 'minor' as const,
};

function defaultParams(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const group of Object.values(tokens.parameters)) {
    for (const p of group as Array<{ id: string; default: number }>) out[p.id] = p.default;
  }
  return out;
}

interface Sig {
  l: Float32Array;
  r: Float32Array;
}

function readWav(path: string): Sig {
  const buf = readFileSync(path);
  if (buf.toString('ascii', 0, 4) !== 'RIFF') throw new Error(`not a wav: ${path}`);
  const frames = (buf.length - 44) / 4;
  const l = new Float32Array(frames);
  const r = new Float32Array(frames);
  let o = 44;
  for (let i = 0; i < frames; i++) {
    l[i] = buf.readInt16LE(o) / 32768;
    r[i] = buf.readInt16LE(o + 2) / 32768;
    o += 4;
  }
  return { l, r };
}

function goertzel(sig: Float32Array, freq: number, start: number, len: number): number {
  const w = (2 * Math.PI * freq) / SR;
  const c = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < len; i++) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1));
    const s0 = sig[start + i] * hann + c * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2));
}

interface Metrics {
  peak: number;
  rms: number;
  dc: number;
  tailDc: number;
  centroid: number;
  lfShare: number;
  hfShare: number;
  tailFloor: number;
}

function measure(sig: Sig): Metrics {
  const { l } = sig;
  let peak = 0;
  let sum = 0;
  let dc = 0;
  for (let i = 0; i < l.length; i++) {
    peak = Math.max(peak, Math.abs(l[i]));
    sum += l[i] * l[i];
    dc += l[i];
  }
  const bins = 96;
  const start = Math.floor(0.25 * SR);
  const win = 2048;
  let num = 0;
  let den = 0;
  let lf = 0;
  let hf = 0;
  for (let b = 0; b < bins; b++) {
    const f = 40 * Math.pow(12000 / 40, b / (bins - 1));
    const m = goertzel(l, f, start, win);
    num += f * m;
    den += m;
    if (f < 120) lf += m;
    if (f > 6000) hf += m;
  }
  // RMS / DC of the final 0.5 s: the decay tail / floor of the render.
  const tailStart = l.length - Math.floor(0.5 * SR);
  let ts = 0;
  let tdc = 0;
  for (let i = tailStart; i < l.length; i++) {
    ts += l[i] * l[i];
    tdc += l[i];
  }
  return {
    peak,
    rms: Math.sqrt(sum / l.length),
    dc: dc / l.length,
    tailDc: tdc / Math.max(1, l.length - tailStart),
    centroid: den > 0 ? num / den : 0,
    lfShare: den > 0 ? lf / den : 0,
    hfShare: den > 0 ? hf / den : 0,
    tailFloor: Math.sqrt(ts / Math.max(1, l.length - tailStart)),
  };
}

const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));

console.log('engine      version   peak    rms      DC        DC(tail)  centroid  LF<120Hz  HF>6k   tail');
console.log('---------------------------------------------------------------------------------------------------');
for (const id of ENGINES) {
  const before = measure(readWav(join(ROOT, 'before', `${id}-c4.wav`)));
  const after = measure(readWav(join(ROOT, `${id}-c4.wav`)));
  for (const [tag, m] of [['dry', before], ['analog', after]] as Array<[string, Metrics]>) {
    console.log(
      `${id.padEnd(11)} ${tag.padEnd(8)} ${m.peak.toFixed(3)}  ${m.rms.toFixed(4)}  ` +
        `${m.dc.toExponential(1).padStart(9)}  ${m.tailDc.toExponential(1).padStart(9)}  ` +
        `${m.centroid.toFixed(0).padStart(6)} Hz  ` +
        `${(m.lfShare * 100).toFixed(1).padStart(6)}%  ${(m.hfShare * 100).toFixed(1).padStart(5)}%  ` +
        `${db(m.tailFloor).toFixed(1)} dB`
    );
  }
  const dRms = db(after.rms) - db(before.rms);
  const dPeak = db(after.peak) - db(before.peak);
  console.log(
    `${''.padEnd(11)} delta    ${dPeak >= 0 ? '+' : ''}${dPeak.toFixed(1)} dB peak, ` +
      `${dRms >= 0 ? '+' : ''}${dRms.toFixed(1)} dB rms, ` +
      `centroid ${before.centroid.toFixed(0)} -> ${after.centroid.toFixed(0)} Hz`
  );
  console.log('');
}

/* ---------------------------------------------------------------------------
 * The hiss floor is below the 16-bit quantiser (-96 dBFS), so it is measured in
 * float from a silent render of the same engine/preset instead of from a WAV.
 * ------------------------------------------------------------------------- */
console.log('idle analog tail (float, no notes):');
for (const id of ENGINES) {
  const rate = 48000;
  const host = new EngineHost(rate);
  host.setInstrument(id);
  host.setParams(defaultParams(), extras);
  const n = rate;
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  for (let pos = 0; pos < n; pos += 128) host.render(l.subarray(pos, pos + 128), r.subarray(pos, pos + 128), 128);
  let s = 0;
  let dc = 0;
  for (let i = 0; i < n; i++) {
    s += l[i] * l[i];
    dc += l[i];
  }
  console.log(
    `  ${id.padEnd(11)} idle rms ${db(Math.sqrt(s / n)).toFixed(1)} dBFS, dc ${(dc / n).toExponential(1)}`
  );
}
