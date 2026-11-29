/**
 * Multi-rate verification for the five physical engines.
 *
 * Renders a short note per engine at 44.1 / 48 / 88.2 / 96 kHz through the real
 * EngineHost and asserts: finite output, usable level, no clipping pin, and no
 * unexpected silence. This is the soak-style check the other synths' harnesses
 * (Stringer/Modi/Wavechip) use, applied to Resonance.
 *
 *   bun tools/verify_rates.ts
 */
import tokens from '../src/tokens/designTokens.json';
import { EngineHost } from '../src/audio/engines/host';
import type { InstrumentId } from '../src/bridge/types';

const RATES = [44100, 48000, 88200, 96000];
const ENGINES: InstrumentId[] = ['piano', 'rhodes', 'wurlitzer', 'clavinet', 'bells'];
const BLOCK = 128;
const SECONDS = 0.6;

function defaultParams(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const group of Object.values(tokens.parameters)) {
    for (const p of group as Array<{ id: string; default: number }>) out[p.id] = p.default;
  }
  return out;
}

function render(rate: number, instrument: InstrumentId, params: Record<string, number>) {
  const host = new EngineHost(rate);
  host.setInstrument(instrument);
  host.setParams(params, {
    clavPickupMode: 'A+B',
    clavToneSwitches: { soft: false, medium: false, treble: false, brilliant: true },
    clavPedals: { wahOn: true, phaserOn: false, compOn: true },
    bellFamily: 'church',
    bellMallet: 'iron_clapper',
    tierceMode: 'minor',
  });
  host.noteOn(60, 100);

  const frames = Math.floor(rate * SECONDS);
  const l = new Float32Array(frames);
  const r = new Float32Array(frames);
  let peak = 0;
  let nan = 0;
  let released = false;

  for (let pos = 0; pos < frames; pos += BLOCK) {
    if (!released && pos >= rate * 0.35) {
      host.noteOff(60);
      released = true;
    }
    const n = Math.min(BLOCK, frames - pos);
    host.render(l.subarray(pos, pos + n), r.subarray(pos, pos + n), n);
  }

  for (let i = 0; i < frames; i++) {
    if (!Number.isFinite(l[i]) || !Number.isFinite(r[i])) nan++;
    peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  }
  return { peak, nan };
}

const params = defaultParams();
let failures = 0;

console.log('rate    engine      peak    nan  verdict');
for (const rate of RATES) {
  for (const engine of ENGINES) {
    const { peak, nan } = render(rate, engine, params);
    const ok = nan === 0 && peak > 0.005 && peak < 0.999;
    if (!ok) failures++;
    console.log(
      `${String(rate).padEnd(7)} ${engine.padEnd(11)} ${peak.toFixed(3)}  ${String(nan).padStart(3)}  ${ok ? 'PASS' : 'FAIL'}`,
    );
  }
}

if (failures > 0) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log('\nAll multi-rate checks passed.');
