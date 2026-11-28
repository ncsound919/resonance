/**
 * Shared DSP primitives for the Resonance physical-modeling engines.
 *
 * These are *primitives*, not models: a two-pole resonator serves piano
 * transverse modes, tine modes and bell inharmonic modes, but every engine
 * supplies its own mode tables, damping laws and excitation topology.
 */

export const TWO_PI = 2 * Math.PI;
export const LN1000 = 6.907755278982137;

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const dbToGain = (db: number): number => Math.pow(10, db / 20);

export const centsToRatio = (cents: number): number => Math.pow(2, cents / 1200);

export const midiToFreq = (note: number): number => 440 * Math.pow(2, (note - 69) / 12);

/** Cheap, monotonic tanh approximation (accurate to ~1e-3 up to |x|=3). */
export function fastTanh(x: number): number {
  if (x < -3) return -1;
  if (x > 3) return 1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

/** xorshift32 - deterministic per-voice noise for excitation and diffusion. */
export class Rng {
  private s: number;
  constructor(seed = 0x9e3779b9) {
    this.s = seed | 0 || 1;
  }
  public nextUint(): number {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x | 0;
    return this.s >>> 0;
  }
  /** Uniform in [-1, 1). */
  public bipolar(): number {
    return this.nextUint() / 2147483648 - 1;
  }
  /** Uniform in [0, 1). */
  public unipolar(): number {
    return this.nextUint() / 4294967296;
  }
}

/**
 * Unit impulse response of a decaying sinusoid, i.e. one string / shell /
 * tine mode. `setModal` maps (frequency, T60) onto the two-pole recursion.
 * Stable for f < Nyquist and finite T60.
 */
export class Resonator {
  private b0 = 0;
  private a1 = 0;
  private a2 = 0;
  private y1 = 0;
  private y2 = 0;

  public set(freq: number, t60Sec: number, sampleRate: number, gain = 1): void {
    const f = clamp(freq, 1, sampleRate * 0.46);
    const r = Math.exp(-LN1000 / (Math.max(1e-3, t60Sec) * sampleRate));
    const theta = (TWO_PI * f) / sampleRate;
    this.b0 = Math.sin(theta) * gain;
    this.a1 = 2 * r * Math.cos(theta);
    this.a2 = -r * r;
  }

  public process(x: number): number {
    const y = this.b0 * x + this.a1 * this.y1 + this.a2 * this.y2;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }

  public reset(): void {
    this.y1 = 0;
    this.y2 = 0;
  }

  public energy(): number {
    return this.y1 * this.y1 + this.y2 * this.y2;
  }
}

/**
 * A parallel bank of second-order resonators. Typically 4-48 modes.
 * The input is the excitation signal; the output is the modal sum
 * (optionally the displacement at a physical point, if the caller bakes
 * mode-shape weights into the per-mode gain).
 */
export class ModalBank {
  public readonly modes: Resonator[];
  public readonly gains: Float32Array;
  private readonly count: number;

  constructor(count: number) {
    this.count = count;
    this.modes = new Array(count);
    this.gains = new Float32Array(count);
    for (let i = 0; i < count; i++) this.modes[i] = new Resonator();
  }

  public get size(): number {
    return this.count;
  }

  public setMode(
    index: number,
    freq: number,
    t60Sec: number,
    shapeWeight: number,
    sampleRate: number
  ): void {
    if (index < 0 || index >= this.count) return;
    this.gains[index] = shapeWeight;
    this.modes[index].set(freq, t60Sec, sampleRate, shapeWeight);
  }

  /**
   * Configure a mode whose *steady-state gain at resonance* is `peakGain`.
   * Post-chain banks (soundboard, sympathetic strings, duplex scale) are
   * driven by a sustained tonal bus rather than an impact, so their
   * amplification must be independent of Q.
   */
  public setModePeak(
    index: number,
    freq: number,
    t60Sec: number,
    peakGain: number,
    sampleRate: number
  ): void {
    if (index < 0 || index >= this.count) return;
    const f = clamp(freq, 1, sampleRate * 0.46);
    const r = Math.exp(-LN1000 / (Math.max(1e-3, t60Sec) * sampleRate));
    // |1 - a1 z^-1 - a2 z^-2| at the pole is 2(1-r)sin(theta), and the
    // resonator's b0 is sin(theta)*gain, so gain = 2(1-r)*peak.
    const impulseGain = peakGain * 2 * (1 - r);
    this.gains[index] = peakGain;
    this.modes[index].set(f, t60Sec, sampleRate, impulseGain);
  }

  public retuneDamping(t60Scale: number, freqs: Float32Array, t60s: Float32Array, sampleRate: number): void {
    for (let i = 0; i < this.count; i++) {
      this.modes[i].set(freqs[i], Math.max(0.02, t60s[i] * t60Scale), sampleRate, this.gains[i]);
    }
  }

  /**
   * Shift every mode by a ratio without touching damping or shape weights.
   * Used by the analog chain for thermal drift and rail sag: the reference
   * `freqs`/`t60s` tables stay at nominal tuning so successive retunes never
   * compound, and `t60Scale` carries the current damper state.
   */
  public retunePitch(
    ratio: number,
    freqs: Float32Array,
    t60s: Float32Array,
    t60Scale: number,
    sampleRate: number
  ): void {
    for (let i = 0; i < this.count; i++) {
      this.modes[i].set(
        freqs[i] * ratio,
        Math.max(0.02, t60s[i] * t60Scale),
        sampleRate,
        this.gains[i]
      );
    }
  }

  public process(x: number): number {
    let sum = 0;
    for (let i = 0; i < this.count; i++) sum += this.modes[i].process(x);
    return sum;
  }

  public reset(): void {
    for (let i = 0; i < this.count; i++) this.modes[i].reset();
  }

  public energy(): number {
    let e = 0;
    for (let i = 0; i < this.count; i++) e += this.modes[i].energy();
    return e;
  }
}

/** RBJ biquad with transposed direct form II state. */
export class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;

  public reset(): void {
    this.z1 = 0;
    this.z2 = 0;
  }

  private normalize(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): void {
    const inv = 1 / a0;
    this.b0 = b0 * inv;
    this.b1 = b1 * inv;
    this.b2 = b2 * inv;
    this.a1 = a1 * inv;
    this.a2 = a2 * inv;
  }

  public lowpass(freq: number, q: number, sr: number): void {
    const w = (TWO_PI * clamp(freq, 5, sr * 0.47)) / sr;
    const cw = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const b0 = (1 - cw) / 2;
    this.normalize(b0, 1 - cw, b0, 1 + alpha, -2 * cw, 1 - alpha);
  }

  public highpass(freq: number, q: number, sr: number): void {
    const w = (TWO_PI * clamp(freq, 5, sr * 0.47)) / sr;
    const cw = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const b0 = (1 + cw) / 2;
    this.normalize(b0, -(1 + cw), b0, 1 + alpha, -2 * cw, 1 - alpha);
  }

  public bandpass(freq: number, q: number, sr: number): void {
    const w = (TWO_PI * clamp(freq, 5, sr * 0.47)) / sr;
    const cw = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    this.normalize(alpha, 0, -alpha, 1 + alpha, -2 * cw, 1 - alpha);
  }

  public peaking(freq: number, q: number, gainDb: number, sr: number): void {
    const w = (TWO_PI * clamp(freq, 5, sr * 0.47)) / sr;
    const cw = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const A = Math.pow(10, gainDb / 40);
    this.normalize(1 + alpha * A, -2 * cw, 1 - alpha * A, 1 + alpha / A, -2 * cw, 1 - alpha / A);
  }

  public lowShelf(freq: number, gainDb: number, sr: number): void {
    const w = (TWO_PI * clamp(freq, 5, sr * 0.47)) / sr;
    const cw = Math.cos(w);
    const sw = Math.sin(w);
    const A = Math.pow(10, gainDb / 40);
    const alpha = sw / 2;
    const beta = 2 * Math.sqrt(A) * alpha;
    this.normalize(
      A * (A + 1 - (A - 1) * cw + beta),
      2 * A * (A - 1 - (A + 1) * cw),
      A * (A + 1 - (A - 1) * cw - beta),
      A + 1 + (A - 1) * cw + beta,
      -2 * (A - 1 + (A + 1) * cw),
      A + 1 + (A - 1) * cw - beta
    );
  }

  public highShelf(freq: number, gainDb: number, sr: number): void {
    const w = (TWO_PI * clamp(freq, 5, sr * 0.47)) / sr;
    const cw = Math.cos(w);
    const sw = Math.sin(w);
    const A = Math.pow(10, gainDb / 40);
    const alpha = sw / 2;
    const beta = 2 * Math.sqrt(A) * alpha;
    this.normalize(
      A * (A + 1 + (A - 1) * cw + beta),
      -2 * A * (A - 1 + (A + 1) * cw),
      A * (A + 1 + (A - 1) * cw - beta),
      A + 1 - (A - 1) * cw + beta,
      2 * (A - 1 - (A + 1) * cw),
      A + 1 - (A - 1) * cw - beta
    );
  }

  public process(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

/** One-pole low-pass, used for loop damping and cabinet/horn rolloff. */
export class OnePole {
  private a = 1;
  private state = 0;
  public setCutoff(freq: number, sr: number): void {
    this.a = 1 - Math.exp((-TWO_PI * clamp(freq, 5, sr * 0.49)) / sr);
  }
  public process(x: number): number {
    this.state += this.a * (x - this.state);
    return this.state;
  }
  public reset(): void {
    this.state = 0;
  }
}

export class DCBlocker {
  private x1 = 0;
  private y1 = 0;
  public process(x: number): number {
    const y = x - this.x1 + 0.995 * this.y1;
    this.x1 = x;
    this.y1 = y;
    return y;
  }
  public reset(): void {
    this.x1 = 0;
    this.y1 = 0;
  }
}

/** Fractional delay line with linear interpolation. */
export class DelayLine {
  private buf: Float32Array;
  private mask: number;
  private writeIdx = 0;

  constructor(maxSamples: number) {
    let size = 1;
    while (size < maxSamples + 4) size <<= 1;
    this.buf = new Float32Array(size);
    this.mask = size - 1;
  }

  public reset(): void {
    this.buf.fill(0);
    this.writeIdx = 0;
  }

  public write(x: number): void {
    this.buf[this.writeIdx] = x;
    this.writeIdx = (this.writeIdx + 1) & this.mask;
  }

  /** `delay` in samples, >= 1. */
  public read(delay: number): number {
    const d = delay < 1 ? 1 : delay;
    const i = this.writeIdx - 1 - d + this.buf.length * 2;
    const i0 = Math.floor(i);
    const frac = i - i0;
    const a = this.buf[i0 & this.mask];
    const b = this.buf[(i0 + 1) & this.mask];
    return a + (b - a) * frac;
  }

  public readInt(delay: number): number {
    const d = Math.max(0, Math.round(delay));
    return this.buf[(this.writeIdx - 1 - d) & this.mask];
  }

  /**
   * Fractional read with 4-point cubic (Lagrange) interpolation.
   *
   * `read`'s linear interpolation is a lowpass whose loss grows with frequency,
   * and in a feedback loop that loss is applied once per round trip, so its
   * attenuation per second scales with f0. In a waveguide string that shows up
   * as extra damping of the upper partials: at 392 Hz the half-sample case loses
   * ~0.35 dB per trip at partial 11, i.e. a T60 of 0.44 s against 1.9 s at the
   * fundamental, which is not what the reference does. The cubic kernel is flat
   * to within 0.02 dB up to a quarter of the sample rate.
   */
  public readCubic(delay: number): number {
    const d = delay < 1 ? 1 : delay;
    const pos = this.writeIdx - 1 - d + this.buf.length * 2;
    const i1 = Math.floor(pos);
    const t = pos - i1;
    const x0 = this.buf[(i1 - 1) & this.mask];
    const x1 = this.buf[i1 & this.mask];
    const x2 = this.buf[(i1 + 1) & this.mask];
    const x3 = this.buf[(i1 + 2) & this.mask];
    const c0 = (-t * (t - 1) * (t - 2)) / 6;
    const c1 = ((t + 1) * (t - 1) * (t - 2)) / 2;
    const c2 = (-(t + 1) * t * (t - 2)) / 2;
    const c3 = ((t + 1) * t * (t - 1)) / 6;
    return c0 * x0 + c1 * x1 + c2 * x2 + c3 * x3;
  }
}

/** First-order allpass, used for dispersion and diffusion. */
export class Allpass1 {
  private z = 0;
  private a = 0.5;
  constructor(a = 0.5) {
    this.a = a;
  }
  public set(a: number): void {
    this.a = a;
  }
  public process(x: number): number {
    const y = this.a * x + this.z;
    this.z = x - this.a * y;
    return y;
  }
  public reset(): void {
    this.z = 0;
  }
}

export class AllpassDiffuser {
  private line: DelayLine;
  private g: number;
  private delay: number;
  constructor(maxSamples: number, delaySamples: number, g = 0.6) {
    this.line = new DelayLine(maxSamples);
    this.delay = delaySamples;
    this.g = g;
  }
  public process(x: number): number {
    const d = this.line.read(this.delay);
    const v = x + this.g * d;
    this.line.write(v);
    return d - this.g * v;
  }
  public reset(): void {
    this.line.reset();
  }
}

/**
 * 2x oversampler for the nonlinear transducer stages (hammer felt, magnetic
 * flux derivative, electrostatic charge derivative).
 * Windowed-sinc halfband, 19 taps, unity DC gain, used for both directions.
 */
export class Oversampler2 {
  private static readonly TAPS = 19;
  private static kernel: Float32Array | null = null;

  private inRing = new Float32Array(32);
  private inIdx = 0;
  private outRing = new Float32Array(64);
  private outIdx = 0;
  private h: Float32Array;

  /** Upsampled pair produced by `begin`. */
  public u0 = 0;
  public u1 = 0;

  constructor() {
    if (!Oversampler2.kernel) {
      const n = Oversampler2.TAPS;
      const h = new Float32Array(n);
      const m = (n - 1) / 2;
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const t = i - m;
        const sinc = t === 0 ? 1 : Math.sin(Math.PI * t * 0.5) / (Math.PI * t * 0.5);
        const w = 0.54 - 0.46 * Math.cos((TWO_PI * i) / (n - 1));
        h[i] = sinc * w;
        sum += h[i];
      }
      for (let i = 0; i < n; i++) h[i] /= sum;
      Oversampler2.kernel = h;
    }
    this.h = Oversampler2.kernel;
  }

  public reset(): void {
    this.inRing.fill(0);
    this.outRing.fill(0);
    this.inIdx = 0;
    this.outIdx = 0;
    this.u0 = 0;
    this.u1 = 0;
  }

  /** Filter one band-limited input sample into two 2x-rate samples. */
  public begin(x: number): void {
    this.inRing[this.inIdx & 31] = x;
    this.inIdx++;
    let even = 0;
    let odd = 0;
    for (let k = 0; k < 10; k++) {
      const s = this.inRing[(this.inIdx - 1 - k) & 31];
      even += this.h[2 * k] * s;
      if (2 * k + 1 < Oversampler2.TAPS) odd += this.h[2 * k + 1] * s;
    }
    this.u0 = even;
    this.u1 = odd;
  }

  /** Decimate the two processed 2x-rate samples back to 1x. */
  public end(y0: number, y1: number): number {
    this.outRing[this.outIdx & 63] = y0;
    this.outIdx++;
    this.outRing[this.outIdx & 63] = y1;
    this.outIdx++;
    let acc = 0;
    for (let k = 0; k < Oversampler2.TAPS; k++) {
      acc += this.h[k] * this.outRing[(this.outIdx - 1 - k) & 63];
    }
    return acc;
  }
}

/** Parameter smoother (one-pole, ~5 ms default). */
export class Smooth {
  public value: number;
  public target: number;
  private coef: number;
  constructor(value: number, tauSec: number, sr: number) {
    this.value = value;
    this.target = value;
    this.coef = 1 - Math.exp(-1 / Math.max(1, tauSec * sr));
  }
  public setTau(tauSec: number, sr: number): void {
    this.coef = 1 - Math.exp(-1 / Math.max(1, tauSec * sr));
  }
  public process(): number {
    this.value += (this.target - this.value) * this.coef;
    return this.value;
  }
  public snap(): void {
    this.value = this.target;
  }
}

/**
 * 4x4 feedback delay network, used as the belfry / body reverb. Per-engine,
 * never shared across instruments.
 */
export class FdnReverb {
  private lines: DelayLine[] = [];
  private dampers: OnePole[] = [];
  private preDelay: DelayLine;
  private diff1: AllpassDiffuser;
  private diff2: AllpassDiffuser;
  private feedback = 0.86;
  private wet = 0.6;
  private sr: number;
  private delaySamples = [1426, 1781, 1973, 2098];
  private base = [0.0297, 0.0371, 0.0411, 0.0437];

  public outL = 0;
  public outR = 0;

  constructor(sr: number) {
    this.sr = sr;
    for (let i = 0; i < 4; i++) {
      this.lines.push(new DelayLine(Math.ceil(sr * 0.25)));
      this.dampers.push(new OnePole());
      this.dampers[i].setCutoff(5200, sr);
    }
    this.preDelay = new DelayLine(Math.ceil(sr * 0.5));
    this.diff1 = new AllpassDiffuser(Math.ceil(sr * 0.05), Math.round(sr * 0.0071), 0.62);
    this.diff2 = new AllpassDiffuser(Math.ceil(sr * 0.05), Math.round(sr * 0.0113), 0.55);
  }

  /** sizeSec controls the room scale, decaySec the tail, dampHz the air absorption. */
  public setSpace(sizeSec: number, decaySec: number, dampHz: number): void {
    const size = clamp(sizeSec, 0.005, 0.12);
    const scale = 0.4 + (size / 0.12) * 2.4;
    for (let i = 0; i < 4; i++) {
      this.delaySamples[i] = Math.max(2, Math.round(this.base[i] * scale * this.sr));
    }
    // Feedback derived from RT60 across the mean loop time.
    const meanLoop = (this.base.reduce((a, b) => a + b, 0) / 4) * scale;
    this.feedback = clamp(Math.pow(10, (-3 * meanLoop) / Math.max(0.2, decaySec)), 0.05, 0.995);
    for (let i = 0; i < 4; i++) this.dampers[i].setCutoff(dampHz, this.sr);
  }

  public setWet(w: number): void {
    this.wet = w;
  }

  public process(x: number): void {
    let predelayed = this.preDelay.read(Math.round(this.sr * 0.012));
    this.preDelay.write(x);
    predelayed = this.diff1.process(predelayed);
    predelayed = this.diff2.process(predelayed);

    const d0 = this.lines[0].read(this.delaySamples[0]);
    const d1 = this.lines[1].read(this.delaySamples[1]);
    const d2 = this.lines[2].read(this.delaySamples[2]);
    const d3 = this.lines[3].read(this.delaySamples[3]);

    const a0 = this.dampers[0].process(d0);
    const a1 = this.dampers[1].process(d1);
    const a2 = this.dampers[2].process(d2);
    const a3 = this.dampers[3].process(d3);

    // Hadamard 4x4 mixing (energy preserving after 0.5 scaling)
    const m0 = 0.5 * (a0 + a1 + a2 + a3);
    const m1 = 0.5 * (a0 - a1 + a2 - a3);
    const m2 = 0.5 * (a0 + a1 - a2 - a3);
    const m3 = 0.5 * (a0 - a1 - a2 + a3);

    this.lines[0].write(predelayed + m0 * this.feedback);
    this.lines[1].write(predelayed + m1 * this.feedback);
    this.lines[2].write(predelayed + m2 * this.feedback);
    this.lines[3].write(predelayed + m3 * this.feedback);

    const l = (a0 + a2) * 0.42 + (a1 - a3) * 0.18;
    const r = (a1 + a3) * 0.42 + (a0 - a2) * 0.18;
    this.outL = x * (1 - this.wet) + l * this.wet;
    this.outR = x * (1 - this.wet) + r * this.wet;
  }

  public reset(): void {
    for (const l of this.lines) l.reset();
    for (const d of this.dampers) d.reset();
    this.preDelay.reset();
    this.diff1.reset();
    this.diff2.reset();
  }
}

/**
 * Voice stealing: choose the least valuable voice using energy first,
 * then age. Each engine calls this with its own policy tolerance.
 */
export function pickVoiceToSteal(voices: Array<{ energy(): number; ageSec(): number }>): number {
  let best = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let i = 0; i < voices.length; i++) {
    const score = voices[i].energy() * 4 + Math.min(1, voices[i].ageSec() * 0.05) * 0.5;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

/** Soft saturating master stage: keeps the parallel engine sum bounded. */
export function softLimit(x: number, ceiling = 0.98): number {
  return ceiling * fastTanh(x / ceiling);
}
