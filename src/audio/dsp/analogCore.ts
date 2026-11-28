// ---------------------------------------------------------------------------
// VENDORED COPY. Canonical source: analog/AnalogCore.ts
// Re-sync with: python analog/tools/sync.py
// ---------------------------------------------------------------------------
/**
 * AnalogCore.ts — TypeScript mirror of analog/AnalogCore.hpp.
 *
 * Same mechanisms, same names, same default behaviour, so a patch sounds the
 * same in the web engine and the JUCE plugin. Everything here is allocation
 * free once constructed: all state is preallocated scalar fields, safe to run
 * inside an AudioWorklet render quantum.
 *
 * Sign conventions: audio is ±1.0, control voltage 0..1, frequencies Hz,
 * times seconds.
 */

export const TWO_PI = Math.PI * 2;

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

/** Rational tanh, |error| < 3e-4 for |x| < 3. Exact 0 at 0. */
export const fastTanh = (x: number): number => {
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
};

export const polyBlep = (t: number, dt: number): number => {
  if (t < dt) {
    t /= dt;
    return t + t - t * t - 1;
  }
  if (t > 1 - dt) {
    t = (t - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
};

export const wrap01 = (p: number): number => {
  p -= Math.floor(p);
  return p < 0 ? p + 1 : p;
};

/** xorshift32 with the same sequence as the C++ side. */
export class Rng {
  private s = 0x9e3779b9;

  seed(v: number): void {
    this.s = v ? v >>> 0 : 1;
  }

  nextU32(): number {
    let s = this.s;
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    this.s = s;
    return s;
  }

  next01(): number {
    return (this.nextU32() >>> 8) * (1 / 16777216);
  }

  nextBi(): number {
    return this.next01() * 2 - 1;
  }

  /** Irwin-Hall n=4 normal approximation, variance 1/3. */
  nextGauss(): number {
    return (this.next01() + this.next01() + this.next01() + this.next01() - 2) * 1.7320508;
  }
}

export interface ToleranceValues {
  pitchCents: number;
  cutoffPct: number;
  levelPct: number;
  envPct: number;
  resPct: number;
  panOffset: number;
}

/** Component spread between voices. spread 0 = laboratory matched. */
export const toleranceForVoice = (seed: number, spread: number): ToleranceValues => {
  const r = new Rng();
  r.seed((Math.imul(seed, 2654435761) + 0x5bd1e995) >>> 0);
  const s = clamp(spread, 0, 1);
  return {
    pitchCents: r.nextGauss() * 8 * s,
    cutoffPct: r.nextGauss() * 0.04 * s,
    levelPct: 1 + r.nextGauss() * 0.05 * s,
    envPct: 1 + r.nextGauss() * 0.1 * s,
    resPct: 1 + r.nextGauss() * 0.08 * s,
    panOffset: r.nextGauss() * 0.05 * s,
  };
};

/** Slow thermal wander + 1/f rail noise. Tick once per control block. */
export class ThermalDrift {
  private v = 0;
  private target = 0;
  private coef = 0;
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private count = 0;
  private period = 1;

  prepare(fs: number, seconds: number, r: Rng): void {
    this.period = Math.max(1, Math.floor(fs * Math.max(0.01, seconds)));
    this.coef = 1 - Math.exp(-1 / (0.5 * this.period));
    this.v = this.target = r.nextBi();
    this.count = 0;
    this.b0 = this.b1 = this.b2 = 0;
  }

  tick(r: Rng): number {
    if (--this.count <= 0) {
      this.target = r.nextBi();
      this.count = this.period;
    }
    this.v += (this.target - this.v) * this.coef;

    const w = r.nextBi();
    this.b0 = 0.99765 * this.b0 + w * 0.099046;
    this.b1 = 0.963 * this.b1 + w * 0.2965164;
    this.b2 = 0.57 * this.b2 + w * 1.0526913;
    const pink = (this.b0 + this.b1 + this.b2 + w * 0.1848) * 0.28;

    return clamp(this.v * 0.7 + pink * 0.3, -1, 1);
  }
}

/** Rail sag under program current draw. Shared by all voices. */
export class PowerSupply {
  rail = 1;
  load = 0;
  private sagCoef = 0.002;
  private recCoef = 0.00012;

  prepare(fs: number): void {
    const f = Math.max(8000, fs);
    this.sagCoef = 1 - Math.exp(-1 / (0.004 * f));
    this.recCoef = 1 - Math.exp(-1 / (0.09 * f));
  }

  reset(): void {
    this.rail = 1;
    this.load = 0;
  }

  tick(demand: number): number {
    const d = clamp(demand, 0, 4);
    const c = d > this.load ? this.sagCoef : this.recCoef;
    this.load += (d - this.load) * c;
    this.rail = 1 - 0.055 * Math.sqrt(clamp(this.load, 0, 1));
    return this.rail;
  }

  pitchCents(): number {
    return (this.rail - 1) * 22;
  }

  cutoffScale(): number {
    return 1 + (this.rail - 1) * 0.9;
  }

  gainScale(): number {
    return 1 + (this.rail - 1) * 0.6;
  }
}

/** Non-ideal oscillator core: finite edge, ramp droop, band-limited. */
export class AnalogOsc {
  phase = 0;
  private tri = 0;
  private dcZ = 0;

  reset(startPhase: number): void {
    this.phase = wrap01(startPhase);
    this.tri = 0;
    this.dcZ = 0;
  }

  saw(dt: number, edgeSoft: number, droop: number): number {
    const t = this.phase;
    let out = 2 * t - 1;
    out -= polyBlep(t, dt);

    // Charging-current droop, mean removed so the cycle stays DC free.
    out -= droop * 0.1 * (t * t - 0.3333333);

    if (edgeSoft > 0.001) {
      const w = 0.02 + 0.09 * edgeSoft;
      const d = (1 - t) / w;
      if (d < 1) out = out * d - (1 - d);
    }

    // VCO DC servo.
    this.dcZ += 1.5e-4 * (out - this.dcZ);
    out -= this.dcZ;

    this.phase += dt;
    if (this.phase >= 1) this.phase -= 1;
    return out;
  }

  pulse(dt: number, duty: number, edgeSoft: number): number {
    const w = clamp(duty, 0.06, 0.94);
    const t = this.phase;
    let out = t < w ? 1 : -1;
    out += polyBlep(t, dt) - polyBlep(wrap01(t + 1 - w), dt);
    out -= 2 * w - 1;
    if (edgeSoft > 0.001) out *= 1 - 0.035 * edgeSoft;
    out *= 0.8;

    this.phase += dt;
    if (this.phase >= 1) this.phase -= 1;
    return out;
  }

  square(dt: number): number {
    const t = this.phase;
    let sq = t < 0.5 ? 1 : -1;
    sq += polyBlep(t, dt) - polyBlep(wrap01(t + 0.5), dt);
    this.phase += dt;
    if (this.phase >= 1) this.phase -= 1;
    return sq;
  }

  triFrom(sq: number, dt: number): number {
    this.tri = this.tri * 0.99985 + 4 * dt * sq;
    return 0.995 * fastTanh(this.tri * 1.02);
  }
}

/** 4-pole transistor ladder with saturating feedback. */
export class Ladder {
  private s = [0, 0, 0, 0];
  private t = [0, 0, 0, 0];
  private g = 0.1;
  private k = 0;
  private drv = 1;
  private makeup = 1;
  private fb = 0;
  thermal = 0;

  reset(): void {
    this.s = [0, 0, 0, 0];
    this.t = [0, 0, 0, 0];
    this.fb = 0;
  }

  set(cutoffHz: number, res: number, drive: number, fs: number): void {
    const fc = clamp(cutoffHz * (1 + this.thermal), 10, 0.45 * fs);
    this.g = 1 - Math.exp((-TWO_PI * fc) / (2 * Math.max(8000, fs)));
    // Same threshold as the C++ ladder: the tanh stages cost small-signal
    // gain, so self-oscillation needs more than the textbook k = 4.
    this.k = 5.2 * clamp(res, 0, 1);
    this.drv = 1 + 4 * clamp(drive, 0, 1);
    this.makeup = (1 + 0.55 * this.k) / Math.sqrt(this.drv);
  }

  process(x: number): number {
    const input = this.drv * x - this.k * this.fb;
    const f = fastTanh(input * 0.9) + (0.02 * input * input) / (1 + input * input);

    for (let i = 0; i < 4; i++) {
      this.s[i] += this.g * (i === 0 ? f - this.t[0] : this.t[i - 1] - this.t[i]);
      this.t[i] = fastTanh(this.s[i] * 0.98);
    }
    this.fb = this.s[3];

    return this.s[3] * this.makeup;
  }
}

/** OTA 2-pole (SEM / OB character). */
export class OtaFilter {
  private ic1 = 0;
  private ic2 = 0;
  private g = 0.1;
  private k = 1.4;
  private drv = 1;
  bp = 0;
  hp = 0;

  reset(): void {
    this.ic1 = this.ic2 = 0;
  }

  set(cutoffHz: number, res: number, drive: number, fs: number): void {
    this.g = Math.tan((Math.PI * clamp(cutoffHz, 10, 0.45 * fs)) / Math.max(8000, fs));
    this.k = 2 - 1.75 * clamp(res, 0, 1);
    this.drv = 1 + 2.5 * clamp(drive, 0, 1);
  }

  process(x: number): number {
    const u = Math.tanh(x * this.drv) + 0.03 * x;
    const a1 = 1 / (1 + this.g * (this.g + this.k));
    const v3 = u - this.ic2;
    const v1 = a1 * this.ic1 + a1 * this.g * v3;
    const v2 = this.ic2 + this.g * a1 * this.ic1 + this.g * this.g * a1 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.bp = v1;
    this.hp = u - this.k * v1 - v2;
    return v2;
  }
}

/** Exponential VCA with CV feedthrough and finite off-isolation. */
export class AnalogVca {
  private lastCv = 0;
  private thump = 0;

  reset(): void {
    this.lastCv = 0;
    this.thump = 0;
  }

  gain(cv: number, gainDb = 0): number {
    const c = clamp(cv, 0, 1);
    // Same taper as the C++ VCA: exponential law, -60 dB at full close.
    // 10^(db/20) == 2^(db * ln10/20).
    const db = -60 * (1 - c) * (1 - c) * (1 - c) + gainDb;
    return 2 ** (db * 0.16609640474);
  }

  apply(audio: number, cv: number, isolationDb = -90): number {
    const g = this.gain(cv);
    const d = cv - this.lastCv;
    this.lastCv = cv;

    this.thump += 0.0025 * (d - this.thump);
    const thump = this.thump * 0.35;
    const iso = 2 ** (isolationDb * 0.16609640474);

    return audio * (g + iso) + thump;
  }
}

/** Coupling cap + transformer core saturation + HF loss + noise floor. */
export class OutputStage {
  private dcX = 0;
  private dcY = 0;
  private dcR = 0.9995;
  private flux = 0;
  private fluxDecay = 0.9998;
  private hfZ = 0;
  private hfA = 0.5;
  private noise = new Rng();
  private hiss = 0;
  private humPhase = 0;
  private hum = 0;
  humHz = 50;

  prepare(fs: number, dcCutHz: number, hfCutHz: number): void {
    const f = Math.max(8000, fs);
    this.dcR = Math.exp((-TWO_PI * Math.max(1, dcCutHz)) / f);
    this.hfA = 1 - Math.exp((-TWO_PI * Math.max(2000, hfCutHz)) / f);
    this.hfZ = 0;
  }

  setNoise(noiseFloorDb: number, humDb: number): void {
    this.hiss = Math.pow(10, noiseFloorDb * 0.05);
    this.hum = Math.pow(10, humDb * 0.05);
  }

  process(x: number, drive: number, fs: number): number {
    const hp = x - this.dcX + this.dcR * this.dcY;
    this.dcX = x;
    this.dcY = hp;

    this.flux = this.flux * this.fluxDecay + hp * 0.0016 * (1 + 3 * drive);
    const core = fastTanh(hp + this.flux * 0.8 * (0.25 + drive));

    // Leakage inductance: one-pole HF loss.
    this.hfZ += this.hfA * (core - this.hfZ);

    const n = this.noise.nextBi() * this.hiss;
    this.humPhase += (TWO_PI * this.humHz) / Math.max(8000, fs);
    if (this.humPhase > TWO_PI) this.humPhase -= TWO_PI;
    const h = Math.sin(this.humPhase) * this.hum;

    const out = this.hfZ + n + h;
    return out > 1 ? 1 : out < -1 ? -1 : out;
  }
}

/** Bucket-brigade delay state: clocked LFO + bandwidth limit + compander. */
export class BbdChorus {
  private lfoPhase = 0;
  private lpZ = 0;
  private hpZ = 0;

  reset(): void {
    this.lfoPhase = 0;
    this.lpZ = this.hpZ = 0;
  }

  delaySamples(fs: number, rateHz: number, baseMs: number, depthMs: number, invert = false): number {
    this.lfoPhase += rateHz / Math.max(8000, fs);
    if (this.lfoPhase >= 1) this.lfoPhase -= 1;
    const lfo = Math.sin(this.lfoPhase * TWO_PI);
    const ms = baseMs + depthMs * lfo * (invert ? -1 : 1);
    return Math.max(1, ms * 0.001 * fs);
  }

  colour(x: number, fs: number): number {
    const a = clamp((TWO_PI * 6500) / Math.max(8000, fs), 0.01, 0.9);
    this.lpZ += a * (x - this.lpZ);
    this.hpZ += 0.0006 * (this.lpZ - this.hpZ);
    return fastTanh((this.lpZ - this.hpZ) * 1.15) * 0.87;
  }
}

export const knobToHz = (knob: number, loHz: number, hiHz: number): number =>
  loHz * Math.pow(hiHz / loHz, clamp(knob, 0, 1));

export const centsToRatio = (cents: number): number => Math.pow(2, cents / 1200);
