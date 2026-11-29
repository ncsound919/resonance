/**
 * Engine unit tests for the five physical models.
 * Assertions, not just metrics: tuning, velocity response, decay, determinism,
 * and finite output at every parameter extreme.
 *
 *   bun tools/engine_tests.ts
 */
import tokens from '../src/tokens/designTokens.json';
import { EngineHost } from '../src/audio/engines/host';
import { PRESETS } from '../src/state/presets';
import type { InstrumentId } from '../src/bridge/types';

const SR = 48000;
const BLOCK = 128;
const ENGINES: InstrumentId[] = ['piano', 'rhodes', 'wurlitzer', 'clavinet', 'bells'];

let failures = 0;
function check(ok: boolean, label: string, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
}

function midiToFreq(n: number) {
  return 440 * Math.pow(2, (n - 69) / 12);
}

function defaultParams(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const group of Object.values(tokens.parameters)) {
    for (const p of group as Array<{ id: string; default: number }>) out[p.id] = p.default;
  }
  return out;
}

function extremes(kind: 'min' | 'max'): Record<string, number> {
  const out: Record<string, number> = {};
  for (const group of Object.values(tokens.parameters)) {
    for (const p of group as Array<{ id: string; min: number; max: number }>) {
      out[p.id] = kind === 'min' ? p.min : p.max;
    }
  }
  return out;
}

const extras = {
  clavPickupMode: 'A+B' as const,
  clavToneSwitches: { soft: false, medium: false, treble: false, brilliant: true },
  clavPedals: { wahOn: true, phaserOn: false, compOn: true },
  bellFamily: 'church' as const,
  bellMallet: 'iron_clapper' as const,
  tierceMode: 'minor' as const,
};

function render(
  instrument: InstrumentId,
  note: number,
  velocity: number,
  seconds: number,
  params: Record<string, number>,
  releaseAt = seconds,
) {
  const host = new EngineHost(SR);
  host.setInstrument(instrument);
  host.setParams(params, extras);
  host.noteOn(note, velocity);

  const frames = Math.floor(SR * seconds);
  const l = new Float32Array(frames);
  const r = new Float32Array(frames);
  let released = false;

  for (let pos = 0; pos < frames; pos += BLOCK) {
    if (!released && pos >= releaseAt * SR) {
      host.noteOff(note);
      released = true;
    }
    const n = Math.min(BLOCK, frames - pos);
    host.render(l.subarray(pos, pos + n), r.subarray(pos, pos + n), n);
  }
  return { l, r };
}

function peak(sig: Float32Array) {
  let p = 0;
  for (let i = 0; i < sig.length; i++) p = Math.max(p, Math.abs(sig[i]));
  return p;
}

function rms(sig: Float32Array, from: number, to: number) {
  let s = 0;
  let n = 0;
  for (let i = from; i < to && i < sig.length; i++) {
    s += sig[i] * sig[i];
    n++;
  }
  return n ? Math.sqrt(s / n) : 0;
}

/** Goertzel magnitude at a single frequency (Hann window). */
function goertzel(sig: Float32Array, freq: number, start: number, len: number) {
  const w = (2 * Math.PI * freq) / SR;
  const coeff = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < len && start + i < sig.length; i++) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1));
    const s0 = sig[start + i] * hann + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2));
}

/** YIN pitch detector — avoids the octave errors of plain autocorrelation. */
function detectPitch(sig: Float32Array, sr: number, fMin: number, fMax: number) {
  const start = Math.floor(sr * 0.2);
  const len = Math.min(4096, sig.length - start);
  const minLag = Math.max(2, Math.floor(sr / fMax));
  const maxLag = Math.min(len - 2, Math.ceil(sr / fMin));

  let mean = 0;
  for (let i = 0; i < len; i++) mean += sig[start + i];
  mean /= len;

  const diff = new Float32Array(maxLag + 1);
  for (let lag = 1; lag <= maxLag; lag++) {
    let d = 0;
    for (let i = 0; i < len - lag; i++) {
      const delta = (sig[start + i] - mean) - (sig[start + i + lag] - mean);
      d += delta * delta;
    }
    diff[lag] = d;
  }

  // Cumulative-mean-normalised difference (YIN).
  const cmnd = new Float32Array(maxLag + 1);
  let running = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    running += diff[lag];
    cmnd[lag] = running > 1e-12 ? (diff[lag] * lag) / running : 1;
  }

  let chosen = -1;
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (cmnd[lag] < 0.12 && cmnd[lag] <= cmnd[lag - 1] && cmnd[lag] <= cmnd[lag + 1]) {
      chosen = lag;
      break;
    }
  }
  if (chosen < 0) {
    let best = Infinity;
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (cmnd[lag] < best) {
        best = cmnd[lag];
        chosen = lag;
      }
    }
  }

  // Parabolic refinement around the chosen lag.
  if (chosen > minLag && chosen < maxLag) {
    const a = cmnd[chosen - 1];
    const b = cmnd[chosen];
    const c = cmnd[chosen + 1];
    const denom = 2 * (2 * b - a - c);
    if (Math.abs(denom) > 1e-9) chosen += (c - a) / denom;
  }
  return sr / chosen;
}

function finite(sig: Float32Array) {
  for (let i = 0; i < sig.length; i++) if (!Number.isFinite(sig[i])) return false;
  return true;
}

/**
 * Spectral centroid (Hz) of the 50 ms "body" window (0.10-0.15 s) — the same
 * definition measure.py uses (Hann window, magnitude-weighted mean frequency).
 * Printed per preset so a preset whose name says "brilliant" is visibly
 * brighter than one that says "mute".
 */
function bodyCentroid(sig: Float32Array, fromSec = 0.1) {
  const start = Math.floor(fromSec * SR);
  const len = Math.min(Math.floor(0.05 * SR), sig.length - start);
  const size = 4096;
  if (len < 64) return 0;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let i = 0; i < len; i++) {
    re[i] = sig[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1)));
  }
  // In-place radix-2 FFT (bit reversal, then butterflies).
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let span = 2; span <= size; span <<= 1) {
    const half = span >> 1;
    for (let i = 0; i < size; i += span) {
      for (let k = 0; k < half; k++) {
        const a = (-2 * Math.PI * k) / span;
        const wr = Math.cos(a);
        const wi = Math.sin(a);
        const xr = re[i + k + half] * wr - im[i + k + half] * wi;
        const xi = re[i + k + half] * wi + im[i + k + half] * wr;
        re[i + k + half] = re[i + k] - xr;
        im[i + k + half] = im[i + k] - xi;
        re[i + k] += xr;
        im[i + k] += xi;
      }
    }
  }
  let num = 0;
  let den = 0;
  for (let k = 1; k < size / 2; k++) {
    const mag = Math.hypot(re[k], im[k]);
    num += mag * ((k * SR) / size);
    den += mag;
  }
  return den > 0 ? num / den : 0;
}

const params = defaultParams();
const windowStart = Math.floor(0.28 * SR);

for (const engine of ENGINES) {
  console.log(`\n--- ${engine} ---`);

  // 1. Tuning: the fundamental must beat both semitone neighbours.
  //    Long window (8192) resolves the 15.6 Hz semitone spacing at middle C.
  const { l } = render(engine, 60, 100, 0.6, params);
  const f0 = midiToFreq(60);
  const tuneStart = Math.floor(0.22 * SR);
  const e0 = goertzel(l, f0, tuneStart, 8192);
  const eDown = goertzel(l, f0 * Math.pow(2, -1 / 12), tuneStart, 8192);
  const eUp = goertzel(l, f0 * Math.pow(2, 1 / 12), tuneStart, 8192);
  const detected = detectPitch(l, SR, 60, 1200);
  check(e0 > eDown * 1.3 && e0 > eUp * 1.3, 'fundamental dominates neighbours',
    `f0=${e0.toFixed(1)} down=${eDown.toFixed(1)} up=${eUp.toFixed(1)} (yin ${detected.toFixed(1)} Hz)`);

  // 2. Velocity response: harder strike is louder (steady-state RMS).
  const soft = render(engine, 60, 40, 0.5, params);
  const hard = render(engine, 60, 127, 0.5, params);
  const softRms = rms(soft.l, Math.floor(0.08 * SR), Math.floor(0.35 * SR));
  const hardRms = rms(hard.l, Math.floor(0.08 * SR), Math.floor(0.35 * SR));
  check(hardRms > softRms * 1.05, 'velocity increases level',
    `rms40=${softRms.toFixed(4)} rms127=${hardRms.toFixed(4)}`);

  // 3. Decay: energy falls after release.
  const held = render(engine, 60, 100, 1.4, params, 0.7);
  const early = rms(held.l, Math.floor(0.1 * SR), Math.floor(0.3 * SR));
  const late = rms(held.l, Math.floor(1.0 * SR), Math.floor(1.25 * SR));
  check(early > late * 1.05, 'amplitude decays over time',
    `early=${early.toFixed(4)} late=${late.toFixed(4)}`);

  // 4. Determinism: same input renders identically.
  const again = render(engine, 60, 100, 0.6, params);
  let diff = 0;
  for (let i = 0; i < l.length; i++) diff = Math.max(diff, Math.abs(l[i] - again.l[i]));
  check(diff < 1e-6, 'render is deterministic', `maxDiff=${diff.toExponential(2)}`);

  // 5. Parameter extremes stay finite and unclipped.
  for (const kind of ['min', 'max'] as const) {
    const ext = render(engine, 60, 100, 0.45, extremes(kind));
    check(finite(ext.l) && finite(ext.r) && peak(ext.l) < 0.999,
      `extremes (${kind}) finite & unclipped`,
      `peak=${peak(ext.l).toFixed(3)}`);
  }
}

// 6. Factory presets: every value must name a declared parameter and sit
//    inside its range, and the preset must load through the host and sound.
console.log('\n--- factory presets ---');
const defs = new Map<string, { min: number; max: number }>();
for (const group of Object.values(tokens.parameters)) {
  for (const p of group as Array<{ id: string; min: number; max: number }>) {
    defs.set(p.id, { min: p.min, max: p.max });
  }
}
const prefixOf: Record<InstrumentId, string> = {
  piano: 'piano.',
  rhodes: 'rhodes.',
  wurlitzer: 'wurli.',
  clavinet: 'clav.',
  bells: 'bells.',
};
for (const preset of PRESETS) {
  const bad: string[] = [];
  for (const [id, value] of Object.entries(preset.params)) {
    const def = defs.get(id);
    if (!def) {
      bad.push(`${id} (unknown)`);
      continue;
    }
    if (!Number.isFinite(value) || value < def.min || value > def.max) {
      bad.push(`${id}=${value} outside ${def.min}..${def.max}`);
    }
    if (!id.startsWith(prefixOf[preset.instrument]) && !id.startsWith('global.')) {
      bad.push(`${id} does not belong to ${preset.instrument}`);
    }
  }
  check(bad.length === 0, `preset ${preset.id}: ids in range`, bad.join('; '));

  const host = new EngineHost(SR);
  host.setInstrument(preset.instrument);
  host.setParams({ ...params, ...preset.params }, preset.extras);
  host.noteOn(60, 95);
  const presetL = new Float32Array(Math.floor(0.5 * SR));
  const presetR = new Float32Array(Math.floor(0.5 * SR));
  for (let pos = 0; pos < presetL.length; pos += BLOCK) {
    const n = Math.min(BLOCK, presetL.length - pos);
    host.render(presetL.subarray(pos, pos + n), presetR.subarray(pos, pos + n), n);
  }
  const level = peak(presetL);
  const body = bodyCentroid(presetL);
  check(finite(presetL) && level > 1e-3 && level < 0.999,
    `preset ${preset.id}: loads and sounds`,
    `peak=${level.toFixed(3)}, body centroid=${body.toFixed(0)} Hz`);
}

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log('\nAll engine unit tests passed.');
