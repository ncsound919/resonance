/**
 * Partial-level report: renders one note per engine and prints the level of
 * each harmonic relative to the fundamental, plus a spectral centroid.
 *
 *   bun tools/spectrum_report.ts
 */
import { EngineHost } from '../src/audio/engines/host';
import { InstrumentId } from '../src/bridge/types';
import tokens from '../src/tokens/designTokens.json';

const SR = 48000;
const BLOCK = 128;

const params: Record<string, number> = {};
for (const group of Object.values(tokens.parameters)) {
  for (const p of group as Array<{ id: string; default: number }>) params[p.id] = p.default;
}
params['piano.pedal_damper'] = 0;

function renderVoice(id: InstrumentId, note = 60): number[] {
  const host = new EngineHost(SR);
  host.setInstrument(id);
  host.setParams(params, {
    clavPickupMode: 'A+B',
    clavToneSwitches: { soft: false, medium: false, treble: false, brilliant: true },
    clavPedals: { wahOn: false, phaserOn: false, compOn: false },
    bellFamily: 'church',
    bellMallet: 'iron_clapper',
    tierceMode: 'minor',
  });
  host.noteOn(note, 100);
  const l = new Float32Array(BLOCK);
  const r = new Float32Array(BLOCK);
  const out: number[] = [];
  for (let b = 0; b < Math.round((0.35 * SR) / BLOCK); b++) {
    host.render(l, r, BLOCK);
    for (let i = 0; i < BLOCK; i++) out.push(l[i]);
  }
  return out;
}

function goertzel(sig: number[], f: number): number {
  const w = (2 * Math.PI * f) / SR;
  const c = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < sig.length; i++) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (sig.length - 1));
    const s0 = sig[i] * hann + c * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2)) / sig.length;
}

const f0 = 440 * Math.pow(2, (60 - 69) / 12);
const harmonics = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12];

for (const id of ['piano', 'rhodes', 'wurlitzer', 'clavinet', 'bells'] as InstrumentId[]) {
  const sig = renderVoice(id);
  const base = goertzel(sig, f0);
  const levels = harmonics.map((n) => {
    const v = goertzel(sig, f0 * n);
    return `${n}:${(20 * Math.log10(Math.max(1e-9, v / Math.max(1e-12, base)))).toFixed(0)}`;
  });
  let num = 0;
  let den = 0;
  for (let b = 0; b < 96; b++) {
    const f = 50 * Math.pow(10000 / 50, b / 95);
    const m = goertzel(sig, f);
    num += f * m;
    den += m;
  }
  console.log(`${id.padEnd(11)} centroid ${(num / Math.max(1e-12, den)).toFixed(0).padStart(5)} Hz | ${levels.join(' ')}`);
}
