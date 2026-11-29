/**
 * Analog-chain verification for the five physical engines.
 *
 *   bun tools/analog_tests.ts
 *
 * Proves the mechanisms added in src/audio/engines/analog.ts:
 *   1. component tolerance is deterministic per note and differs per note;
 *   2. the shared power supply sags under load and recovers;
 *   3. the VCA follows the AnalogCore exponential law (monotonic, -60 dB..0 dB);
 *   4. the amp envelope release is dB-linear, not a linear fade;
 *   5. the output is bounded to +/-1 with no NaN/Inf/denormals;
 *   6. a 10 s chord render is finite for all five engines at 44.1/48/96 kHz;
 *   7. the analog tail is actually there: a measurable hiss floor and
 *      deterministic mechanical (key-off) noise.
 */
import tokens from '../src/tokens/designTokens.json';
import { EngineHost } from '../src/audio/engines/host';
import type { InstrumentId } from '../src/bridge/types';
import { AnalogVca, PowerSupply, toleranceForVoice } from '../src/audio/dsp/analogCore';
import { VoiceAnalog } from '../src/audio/engines/analog';

const ENGINES: InstrumentId[] = ['piano', 'rhodes', 'wurlitzer', 'clavinet', 'bells'];
const RATES = [44100, 48000, 96000];
const BLOCK = 128;

let failures = 0;
function check(ok: boolean, label: string, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
}

function defaultParams(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const group of Object.values(tokens.parameters)) {
    for (const p of group as Array<{ id: string; default: number }>) out[p.id] = p.default;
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

interface Stat {
  peak: number;
  rms: number;
  bad: number;
  denormal: number;
}

function scan(l: Float32Array, r: Float32Array): Stat {
  let peak = 0;
  let sum = 0;
  let bad = 0;
  let denormal = 0;
  const n = l.length;
  for (let i = 0; i < n; i++) {
    const a = l[i];
    const b = r[i];
    if (!Number.isFinite(a) || !Number.isFinite(b)) bad++;
    const m = Math.max(Math.abs(a), Math.abs(b));
    if (m > peak) peak = m;
    if (m > 0 && m < 1e-30) denormal++;
    sum += a * a;
  }
  return { peak, rms: Math.sqrt(sum / Math.max(1, n)), bad, denormal };
}

function render(
  rate: number,
  instrument: InstrumentId,
  notes: number[],
  velocity: number,
  seconds: number,
  params: Record<string, number>,
  releaseAt = seconds,
  pedal = false
) {
  const host = new EngineHost(rate);
  host.setInstrument(instrument);
  host.setParams(params, extras);
  if (pedal) host.setSustain(true);
  for (const n of notes) host.noteOn(n, velocity);

  const frames = Math.floor(rate * seconds);
  const l = new Float32Array(frames);
  const r = new Float32Array(frames);
  let released = false;
  for (let pos = 0; pos < frames; pos += BLOCK) {
    if (!released && pos >= releaseAt * rate) {
      for (const n of notes) host.noteOff(n);
      released = true;
    }
    const n = Math.min(BLOCK, frames - pos);
    host.render(l.subarray(pos, pos + n), r.subarray(pos, pos + n), n);
  }
  return { l, r };
}

const params = defaultParams();

/* ---------------------------------------------------------------- 1. tolerance */
console.log('--- component tolerance (AnalogCore.toleranceForVoice) ---');
{
  const a = toleranceForVoice(60, 0.4);
  const b = toleranceForVoice(60, 0.4);
  const same =
    a.pitchCents === b.pitchCents &&
    a.cutoffPct === b.cutoffPct &&
    a.levelPct === b.levelPct &&
    a.panOffset === b.panOffset;
  check(same, 'same note => identical tolerance', `${a.pitchCents.toFixed(4)} ct`);

  const c = toleranceForVoice(61, 0.4);
  check(
    Math.abs(a.pitchCents - c.pitchCents) > 1e-6,
    'adjacent notes get different tolerance',
    `60=${a.pitchCents.toFixed(3)} 61=${c.pitchCents.toFixed(3)} ct`
  );

  const matched = toleranceForVoice(60, 0);
  check(
    Math.abs(matched.pitchCents) < 1e-9 && Math.abs(matched.levelPct - 1) < 1e-9,
    'spread 0 => matched instrument',
    `${matched.pitchCents} ct, level x${matched.levelPct}`
  );

  // The voice wrapper must bake the same numbers and stay inside the model's
  // spread. AnalogCore's pitch term is gaussian with sigma = 8 cents * spread
  // (the README's "+-8 cents"), so 88 keys must stay within ~4 sigma and the
  // typical key must sit at the ~0.67 sigma median.
  let maxCents = 0;
  let voiceOk = true;
  const mags: number[] = [];
  for (let n = 21; n <= 108; n++) {
    const v1 = new VoiceAnalog(48000, n, 1, 1, 0.003, 0.1);
    const v2 = new VoiceAnalog(48000, n, 1, 1, 0.003, 0.1);
    if (v1.tol.pitchCents !== v2.tol.pitchCents) voiceOk = false;
    maxCents = Math.max(maxCents, Math.abs(v1.tol.pitchCents));
    mags.push(Math.abs(v1.tol.pitchCents));
  }
  mags.sort((a, b) => a - b);
  const median = mags[Math.floor(mags.length / 2)];
  check(voiceOk, 'VoiceAnalog tolerance deterministic over 88 keys');
  check(
    maxCents <= 32 && median > 3 && median < 8.5,
    'tolerance spread is ~8 cents sigma at full spread',
    `median |detune| ${median.toFixed(2)} ct, max ${maxCents.toFixed(2)} ct over 88 keys`
  );
}

/* ------------------------------------------------------------- 2. PSU sag/recovery */
console.log('\n--- power supply sag / recovery ---');
{
  const psu = new PowerSupply();
  psu.prepare(48000);
  const idle = psu.tick(0);
  check(Math.abs(idle - 1) < 1e-6, 'idle rail is nominal', `${idle.toFixed(6)}`);

  // AnalogMaster ticks the supply once per sample, so the model's 4 ms sag and
  // 90 ms recovery are the real time constants.
  let rail = idle;
  for (let i = 0; i < 1920; i++) rail = psu.tick(1.0); // 40 ms of dense chord
  check(rail < 0.99 && rail > 0.9, 'dense load sags the rail', `${rail.toFixed(4)}`);
  const sagDb = 20 * Math.log10(psu.gainScale());
  check(sagDb > -0.4 && sagDb < 0, 'sag is subtle on the gain', `${sagDb.toFixed(2)} dB`);

  let recovered = rail;
  for (let i = 0; i < 48000; i++) recovered = psu.tick(0); // 1 s of silence
  check(recovered > 0.9995, 'rail recovers towards nominal within 1 s', `${recovered.toFixed(6)}`);
  for (let i = 0; i < 96000; i++) recovered = psu.tick(0); // 3 s total
  check(recovered > 0.99999, 'rail fully recovers after 3 s', `${recovered.toFixed(7)}`);
  check(
    psu.pitchCents() > -0.05 && psu.pitchCents() < 0.05,
    'no residual detune at rest',
    `${psu.pitchCents().toFixed(4)} ct`
  );
}

/* ---------------------------------------------------------------- 3. VCA law */
console.log('\n--- VCA law (AnalogCore.AnalogVca) ---');
{
  const vca = new AnalogVca();
  const g0 = vca.gain(0);
  const g1 = vca.gain(1);
  check(Math.abs(20 * Math.log10(g0) + 60) < 0.05, '-60 dB at CV 0', `${(20 * Math.log10(g0)).toFixed(2)} dB`);
  check(Math.abs(g1 - 1) < 1e-9, 'unity at CV 1', `${g1}`);

  let mono = true;
  let prev = -1;
  for (let i = 0; i <= 100; i++) {
    const g = vca.gain(i / 100);
    if (g < prev - 1e-12) mono = false;
    prev = g;
  }
  check(mono, 'gain monotonic across 0..1');

  const halfDb = 20 * Math.log10(vca.gain(0.5));
  check(halfDb < -5 && halfDb > -10, 'audio taper at CV 0.5', `${halfDb.toFixed(2)} dB`);
}

/* --------------------------------------------------------- 4. dB-linear release */
console.log('\n--- dB-linear amp release ---');
{
  const sr = 48000;
  const releaseSec = 0.2;
  const voice = new VoiceAnalog(sr, 60, 0.3, 0.5, 0.002, releaseSec);
  voice.gateOn();
  // Settle at full gain, tracking the CV the way a voice render does.
  for (let i = 0; i < 200; i++) {
    voice.tickControl(BLOCK, 1);
    for (let j = 0; j < BLOCK; j++) voice.nextAmp();
  }
  const full = voice.envelopeLevel();
  check(full > 0.99, 'attack reaches full CV', full.toFixed(4));

  voice.gateOff();
  const total = Math.floor(releaseSec * sr);
  const buckets = 10;
  const perBucket = Math.floor(total / buckets);
  const levels: number[] = [];
  let acc = 0;
  let count = 0;
  for (let pos = 0; pos < total; pos += BLOCK) {
    voice.tickControl(BLOCK, 1);
    for (let j = 0; j < BLOCK; j++) {
      const a = voice.nextAmp();
      acc += a * a;
      count++;
    }
    if (count >= perBucket) {
      // RMS inside this slice, in dB.
      levels.push(20 * Math.log10(Math.max(1e-12, Math.sqrt(acc / count))));
      acc = 0;
      count = 0;
    }
  }
  const steps: number[] = [];
  for (let i = 1; i < levels.length; i++) steps.push(levels[i - 1] - levels[i]);
  const mean = steps.reduce((a, b) => a + b, 0) / Math.max(1, steps.length);
  let worst = 0;
  for (const s of steps) worst = Math.max(worst, Math.abs(s - mean));

  check(
    worst < 1.2,
    'release is dB-linear (equal dB per slice)',
    `steps ${steps.map((s) => s.toFixed(1)).join('/')} dB, maxDev ${worst.toFixed(2)} dB`
  );
  check(
    levels[levels.length - 1] < -35 && levels[levels.length - 1] > -62,
    'release bottoms out near -60 dB',
    `${levels[levels.length - 1].toFixed(1)} dB`
  );
  check(!voice.isSounding() || voice.envelopeLevel() < 0.2, 'gate closes into silence', `cv=${voice.envelopeLevel().toFixed(3)}`);
}

/* --------------------------------------------- 5/6. bounded output, 10 s soaks */
console.log('\n--- 10 s finite renders, bounded output (chord of 4, pedal down) ---');
console.log('rate    engine      peak     rms      bad  denorm  verdict');
const CHORD = [48, 55, 64, 72];
for (const rate of RATES) {
  for (const engine of ENGINES) {
    const res = render(rate, engine, CHORD, 108, 10, params, 6.5, true);
    const st = scan(res.l, res.r);
    const ok = st.bad === 0 && st.denormal === 0 && st.peak <= 1 && st.peak > 0.01 && st.rms > 1e-4;
    check(
      ok,
      `soak ${rate} ${engine}`,
      `peak=${st.peak.toFixed(3)} rms=${st.rms.toFixed(4)} bad=${st.bad} denorm=${st.denormal}`
    );
  }
}

/* ------------------------------------------------------- 7. analog tail present */
console.log('\n--- analog tail: hiss floor and mechanical noise ---');
{
  // Idle: no notes, just the amp's own noise floor.
  const host = new EngineHost(48000);
  host.setInstrument('rhodes');
  host.setParams(params, extras);
  const frames = 48000;
  const l = new Float32Array(frames);
  const r = new Float32Array(frames);
  for (let pos = 0; pos < frames; pos += BLOCK) host.render(l.subarray(pos, pos + BLOCK), r.subarray(pos, pos + BLOCK), BLOCK);
  const st = scan(l, r);
  const db = 20 * Math.log10(Math.max(1e-12, st.rms));
  check(db < -75 && db > -115, 'idle hiss floor is present but quiet', `${db.toFixed(1)} dBFS`);

  // Key-off mechanic: same event order must give the same thump.
  const a = render(48000, 'rhodes', [60], 120, 0.6, params, 0.25);
  const b = render(48000, 'rhodes', [60], 120, 0.6, params, 0.25);
  let maxDiff = 0;
  for (let i = 0; i < a.l.length; i++) maxDiff = Math.max(maxDiff, Math.abs(a.l[i] - b.l[i]));
  check(maxDiff === 0, 'mechanical noise is deterministic', `maxDiff=${maxDiff}`);

  // The pedal clunk must exist: pedal-down render differs from no-pedal render.
  const withPedal = render(48000, 'piano', [60], 100, 0.4, params, 0.4, true);
  const noPedal = render(48000, 'piano', [60], 100, 0.4, params, 0.4, false);
  let diff = 0;
  for (let i = 0; i < withPedal.l.length; i++) diff = Math.max(diff, Math.abs(withPedal.l[i] - noPedal.l[i]));
  check(diff > 1e-5, 'pedal event adds mechanical noise', `maxDiff=${diff.toExponential(2)}`);
}

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log('\nAll analog-chain checks passed.');
