/**
 * Analog chain for the five physical-model engines.
 *
 * Resonance models instruments, not synth voices, so the "analog" layer here is
 * the *instrument* analog: the amplifier, the pickup/DI load and the recording
 * chain. Nothing in this file changes what the resonator does; it changes how
 * the resonator is measured, amplified and wired up.
 *
 *   VoiceAnalog   per key: component tolerance, thermal wander, dB-linear VCA
 *   MechanicalNoise  pedal / key thump bursts, deterministic, gated by activity
 *   AnalogMaster  per instrument: shared power-supply sag, transformer output
 *                 stage (LF saturation, HF loss, hiss, mains hum)
 *
 * Everything is preallocated and seeded: same note numbers, same event order =>
 * bit-identical render. No Math.random, no Date.now, no logging, no allocation
 * inside the render path.
 */
import {
  AnalogVca,
  OtaFilter,
  OutputStage,
  PowerSupply,
  Rng,
  ThermalDrift,
  ToleranceValues,
  TWO_PI,
  centsToRatio,
  clamp,
  toleranceForVoice,
} from '../dsp/analogCore';

/** Control-rate decimation in samples (one AudioWorklet quantum). */
export const CONTROL_SAMPLES = 128;

/**
 * Minimum samples between resonator retunes / pickup refilters. Drift is slow,
 * so 512 samples (~11 ms at 48 kHz) keeps the mode updates off the hot path.
 */
export const RETUNE_INTERVAL = 512;

/**
 * Per-key analog state. One instance per sounding voice.
 *
 * Component tolerance is baked into the resonator at note-on (the caller
 * multiplies its own mode table by `tolRatio`). Thermal drift is applied later
 * through `pitchScale` / `cutoffScale`, which the caller polls at control rate.
 */
export class VoiceAnalog {
  public readonly tol: ToleranceValues;
  /** Detune ratio from component tolerance, baked once at note-on. */
  public readonly tolRatio: number;
  public readonly levelTrim: number;
  public readonly panTrim: number;
  public readonly brightTrim: number;

  /** Total retune ratio relative to the baked mode table (drift + rail sag). */
  public pitchScale = 1;
  /** Transducer bandwidth scale (drift + rail sag). */
  public cutoffScale = 1;

  private readonly driftCoefCents: number;
  private readonly drift: ThermalDrift;
  private readonly driftRng = new Rng();
  private readonly vca = new AnalogVca();

  private driftControlRate: number;
  private controlAccum = 0;
  private driftCents = 0;

  private cv = 0;
  private stage = 0; // 0 idle, 1 attack, 2 hold, 3 release
  private atkT = 0;
  private relT = 0;
  private gain = 0;
  private gainTarget = 0;
  private gainStep = 0;
  private stepLeft = 0;
  private readonly atkStep: number;
  private readonly relStep: number;

  private thump = 0;
  private readonly thumpCoef: number;

  private consumedPitch = 1;
  private consumedCutoff = 1;
  private pitchGate = 0;
  private cutoffGate = 0;

  /**
   * @param spread      component spread 0..1, driven by the engine's character
   *                    control (0 = laboratory matched instrument)
   * @param warmth      0..1, scales thermal wander
   * @param releaseSec  -60 dB release time of the amp envelope
   */
  constructor(
    fs: number,
    note: number,
    spread: number,
    warmth: number,
    attackSec: number,
    releaseSec: number,
    driftSec = 4
  ) {
    this.tol = toleranceForVoice(note, clamp(spread, 0, 1));
    this.tolRatio = centsToRatio(this.tol.pitchCents);
    this.levelTrim = clamp(this.tol.levelPct, 0.7, 1.3);
    this.panTrim = clamp(this.tol.panOffset, -0.12, 0.12);
    this.brightTrim = clamp(1 + this.tol.cutoffPct, 0.85, 1.15);

    // Max wander of +/- (0.4 .. 1.8) cents at warmth 0..1, 1/f flavoured.
    this.driftCoefCents = 0.4 + 1.4 * clamp(warmth, 0, 1);

    this.driftControlRate = fs / CONTROL_SAMPLES;
    this.driftRng.seed((Math.imul(note + 1, 0x9e3779b1) ^ 0x5f356495) >>> 0);
    this.drift = new ThermalDrift();
    this.drift.prepare(this.driftControlRate, driftSec, this.driftRng);

    // Envelope phase increments are per control tick.
    this.atkStep = CONTROL_SAMPLES / Math.max(1, attackSec * fs);
    this.relStep = CONTROL_SAMPLES / Math.max(0.005, releaseSec * fs);
    this.thumpCoef = Math.exp(-1 / Math.max(1, 0.02 * fs));
  }

  /** Key down: amp envelope attack + a small CV-feedthrough thump. */
  public gateOn(): void {
    if (this.stage === 1 || this.stage === 2) {
      this.stage = 2;
      this.cv = 1;
      this.atkT = 1;
    } else {
      this.stage = 1;
      this.atkT = 0;
    }
    this.emitThump();
  }

  /** Key up / damper: -60 dB amp release over releaseSec, straight on a dB meter. */
  public gateOff(): void {
    if (this.stage === 3 || this.stage === 0) return;
    this.stage = 3;
    this.relT = 0;
    this.emitThump();
  }

  public hardStop(): void {
    this.stage = 0;
    this.cv = 0;
    this.atkT = 1;
    this.relT = 1;
    this.gain = 0;
    this.gainTarget = 0;
    this.gainStep = 0;
    this.stepLeft = 0;
    this.thump = 0;
    this.vca.reset();
  }

  /** Still audible through the amp even when the resonator has gone quiet. */
  public isSounding(): boolean {
    return this.stage !== 0 && this.gain > 1e-5;
  }

  /** Instantaneous envelope CV, used as this voice's share of the PSU load. */
  public envelopeLevel(): number {
    return this.cv;
  }

  /**
   * Per-sample amplitude. `gainTarget` is the exponential VCA law evaluated at
   * the envelope CV; between control ticks it is interpolated linearly so the
   * fade has no stair-stepping. The coupling-cap thump rides on top.
   */
  public nextAmp(): number {
    if (this.stepLeft > 0) {
      this.gain += this.gainStep;
      this.stepLeft--;
      if (this.stepLeft === 0) this.gain = this.gainTarget;
    }
    const thump = this.thump;
    this.thump *= this.thumpCoef;
    return this.gain + thump;
  }

  /**
   * Control block: envelope phase, thermal drift and the rail-sag contribution.
   *
   * The VCA law is `dB = -60 * (1 - cv)^3`, so a dB-linear fade needs
   * `cv = 1 - (t/T)^(1/3)`; that cube root is why the envelope tracks a phase
   * ramp instead of an RC curve, and it costs one cbrt per control tick.
   */
  public tickControl(count: number, rail: number): void {
    const steps = count / CONTROL_SAMPLES;
    if (this.stage === 1) {
      this.atkT += this.atkStep * steps;
      if (this.atkT >= 1) {
        this.atkT = 1;
        this.stage = 2;
        this.cv = 1;
      } else {
        this.cv = 1 - Math.cbrt(1 - this.atkT);
      }
    } else if (this.stage === 3) {
      this.relT += this.relStep * steps;
      if (this.relT >= 1) {
        this.relT = 1;
        this.stage = 0;
        this.cv = 0;
      } else {
        this.cv = 1 - Math.cbrt(this.relT);
      }
    }

    this.controlAccum += count;
    while (this.controlAccum >= CONTROL_SAMPLES) {
      this.controlAccum -= CONTROL_SAMPLES;
      this.driftCents = this.drift.tick(this.driftRng) * this.driftCoefCents;
      // Rail sag detunes the tine/reed by a fraction of the synth-scale 22 ct.
      const railCents = (rail - 1) * 22 * 0.45;
      this.pitchScale = centsToRatio(this.driftCents + railCents);
      this.cutoffScale =
        (1 + (rail - 1) * 0.9) * (1 + this.driftCents * 0.004);
    }
    this.gainTarget = this.vca.gain(this.cv);
    this.gainStep = (this.gainTarget - this.gain) / Math.max(1, count);
    this.stepLeft = count;
    // Retune/refilter at a slower rate than the control tick: a wander of a
    // fraction of a cent is not worth 100 resonator updates every 2.7 ms.
    this.pitchGate += count;
    this.cutoffGate += count;
  }

  /** True when the retune has moved enough to be worth touching the modes. */
  public consumeRetune(threshold = 4.0e-4): boolean {
    if (this.pitchGate < RETUNE_INTERVAL) return false;
    const d = Math.abs(this.pitchScale / this.consumedPitch - 1);
    if (d < threshold) return false;
    this.pitchGate = 0;
    this.consumedPitch = this.pitchScale;
    return true;
  }

  public retuneRatio(): number {
    return this.pitchScale;
  }

  /** True when the transducer bandwidth has moved measurably. */
  public consumeCutoff(threshold = 0.004): boolean {
    if (this.cutoffGate < RETUNE_INTERVAL) return false;
    const d = Math.abs(this.cutoffScale / this.consumedCutoff - 1);
    if (d < threshold) return false;
    this.cutoffGate = 0;
    this.consumedCutoff = this.cutoffScale;
    return true;
  }

  /** CV-feedthrough thump: one short transient per gate edge, not per block. */
  private emitThump(): void {
    // apply(0, cv) returns the VCA's thump term alone (audio path is zero).
    this.thump += Math.abs(this.vca.apply(0, this.cv, -94)) * 0.6 + 2.2e-4;
    if (this.thump > 4e-3) this.thump = 4e-3;
  }
}

/**
 * Mechanical noise: pedal thump, key-off knock and the noise a hammer makes in
 * a wooden action. Deterministic (seeded per trigger) and allocation free.
 */
export class MechanicalNoise {
  private rng = new Rng();
  private lp = 0;
  private lpCoef = 0.2;
  private env = 0;
  private envCoef = 0;
  private amp = 0;
  private bodyAmp = 0;
  private phase = 0;
  private bodyHz = 78;
  private fs: number;

  constructor(fs: number) {
    this.fs = fs;
  }

  /** Host sample rate change: the burst envelopes are in absolute seconds. */
  public prepare(fs: number): void {
    this.fs = fs;
    this.reset();
  }

  public trigger(seed: number, level: number, decaySec: number, cutoffHz: number): void {
    this.rng.seed((seed | 0) || 1);
    this.env = 1;
    this.envCoef = Math.exp(-6.907755 / Math.max(0.004, decaySec) / this.fs);
    this.lpCoef = 1 - Math.exp((-TWO_PI * clamp(cutoffHz, 40, 6000)) / this.fs);
    this.amp = level;
    // Heavier mechanisms ring lower.
    this.bodyAmp = level * 0.85;
    this.bodyHz = 62 + this.rng.next01() * 40;
    this.phase = 0;
  }

  public process(): number {
    if (this.env < 2e-5) return 0;
    const n = this.rng.nextBi();
    this.lp += this.lpCoef * (n - this.lp);
    this.phase += (TWO_PI * this.bodyHz) / this.fs;
    if (this.phase > TWO_PI) this.phase -= TWO_PI;
    const v = (this.lp * this.amp * 0.55 + Math.sin(this.phase) * this.bodyAmp) * this.env;
    this.env *= this.envCoef;
    return v;
  }

  public reset(): void {
    this.env = 0;
    this.lp = 0;
  }
}

export interface AnalogMasterOptions {
  /** Transformer core drive 0..1, tied to the instrument's character control. */
  drive: number;
  /** Hiss floor in dBFS (keep below -95 unless the patch is vintage). */
  noiseFloorDb: number;
  /** Mains hum in dBFS. */
  humDb: number;
  /** 50 for Europe, 60 for the US instruments (Rhodes/Wurli/Clav). */
  humHz: number;
  /** Coupling-cap corner of the console/amp input. */
  dcCutHz: number;
  /** Transformer + cable HF loss corner. */
  hfCutHz: number;
  /** Key-off / pedal mechanics audible? */
  mechanical: boolean;
  /** Static output trim to match the engine's previous loudness. */
  trim: number;
}

/**
 * Per-instrument analog tail: shared PSU, transformer output stage per channel
 * and the mechanical noise bus. Owned by the engine (never shared across
 * instruments) and only ever rendered for the active engine.
 */
export class AnalogMaster {
  public readonly psu = new PowerSupply();

  private readonly outL = new OutputStage();
  private readonly outR = new OutputStage();
  private readonly mech: MechanicalNoise;
  private fs: number;

  private drive = 0.2;
  private preGain = 0.76;
  private trim = 1;
  private noiseFloorDb = -102;
  private humDb = -110;
  private mechanical = true;
  private demand = 0;
  private activity = 0;
  private activityCoef = 0;
  private mechMix = 0.5;
  private seed = 0x51ed270b;
  private railGain = 1;
  private dcCoef = 0.9996;
  private dcXL = 0;
  private dcYL = 0;
  private dcXR = 0;
  private dcYR = 0;

  constructor(fs: number) {
    this.fs = fs;
    this.mech = new MechanicalNoise(fs);
    this.outL.humHz = 60;
    this.outR.humHz = 60;
    this.prepare(fs);
  }

  public prepare(fs: number): void {
    this.fs = fs;
    this.mech.prepare(fs);
    this.outL.prepare(fs, 7, 18000);
    this.outR.prepare(fs, 7, 17000);
    this.activityCoef = 1 - Math.exp(-1 / Math.max(1, 0.12 * fs));
    // A real output transformer secondary cannot pass DC; the core-flux term
    // in OutputStage can leave a small offset, so the console side blocks it.
    this.dcCoef = Math.exp((-TWO_PI * 3) / Math.max(8000, fs));
    this.psu.prepare(fs);
    this.psu.reset();
    this.outL.setNoise(this.noiseFloorDb, this.humDb);
    this.outR.setNoise(this.noiseFloorDb, this.humDb * 0.85);
  }

  public configure(opts: Partial<AnalogMasterOptions>): void {
    if (opts.drive !== undefined) {
      this.drive = clamp(opts.drive, 0, 1);
      // The core expression in AnalogCore is level-normalised; drive only
      // raises the LF flux term. Keep a small make-up for the peak compression
      // it introduces so the preset does not get quieter as drive rises.
      this.preGain = 1 / (1 + 0.12 * this.drive);
    }
    if (opts.noiseFloorDb !== undefined) this.noiseFloorDb = clamp(opts.noiseFloorDb, -120, -70);
    if (opts.humDb !== undefined) this.humDb = clamp(opts.humDb, -130, -70);
    if (opts.humHz !== undefined) {
      this.outL.humHz = opts.humHz;
      this.outR.humHz = opts.humHz;
    }
    if (opts.dcCutHz !== undefined || opts.hfCutHz !== undefined) {
      this.outL.prepare(this.fs, opts.dcCutHz ?? 7, opts.hfCutHz ?? 18000);
      this.outR.prepare(this.fs, opts.dcCutHz ?? 7, (opts.hfCutHz ?? 18000) * 0.95);
    }
    if (opts.mechanical !== undefined) this.mechanical = opts.mechanical;
    if (opts.trim !== undefined) this.trim = clamp(opts.trim, 0.1, 4);
    this.outL.setNoise(this.noiseFloorDb, this.humDb);
    this.outR.setNoise(this.noiseFloorDb, this.humDb * 0.85);
  }

  /**
   * Power rail for this block (1 = nominal).
   *
   * PowerSupply's time constants are per sample (4 ms sag, 90 ms recovery), so
   * it is ticked once per sample in the block and only the final rail is
   * exposed. That is one sqrt per sample on a shared scalar — the alternative
   * (one tick per block) would stretch the 90 ms recovery to eleven seconds.
   */
  public tickRail(count: number): number {
    let rail = this.psu.rail;
    for (let i = 0; i < count; i++) rail = this.psu.tick(this.demand);
    return rail;
  }

  /** Total program current, set from the voice envelope sum after rendering. */
  public setDemand(demand: number): void {
    this.demand = clamp(demand, 0, 3.2);
  }

  /** Deterministic key-off knock (velocity scales the level). */
  public keyThump(velocity: number): void {
    if (!this.mechanical) return;
    const v = clamp(velocity, 0, 1);
    this.seed = (Math.imul(this.seed ^ 0x2545f491, 1664525) + 1013904223) >>> 0;
    this.mech.trigger(this.seed, 0.0016 + 0.006 * v * v, 0.045, 320);
  }

  /** Sustain pedal: the damper rail clunks, harder going down than up. */
  public pedalNoise(down: boolean): void {
    if (!this.mechanical) return;
    this.seed = (Math.imul(this.seed ^ 0x9e3779b9, 1664525) + 1013904223) >>> 0;
    this.mech.trigger(this.seed, down ? 0.0075 : 0.0045, down ? 0.07 : 0.05, down ? 210 : 420);
  }

  public reset(): void {
    this.psu.reset();
    this.mech.reset();
    this.activity = 0;
    this.demand = 0;
  }

  /**
   * Final stage, in place: PSU gain, mechanical noise, then the transformer
   * output stage per channel. The output stage is rail-limited (+/-1) and the
   * host applies its soft limit after the engine bus, so the engine output can
   * never leave the +-1 window.
   */
  public processBlock(l: Float32Array, r: Float32Array, count: number): void {
    this.activity += (clamp(this.demand * 0.9, 0, 1) - this.activity) * this.activityCoef * 12;
    if (this.activity > 1) this.activity = 1;
    // Hiss is gated by program activity: an idle amp is quieter than a loud one.
    const gate = 0.35 + 0.65 * this.activity;
    this.outL.setNoise(this.noiseFloorDb + 8 * (gate - 1), this.humDb);
    this.outR.setNoise(this.noiseFloorDb + 8 * (gate - 1), this.humDb * 0.85);

    this.railGain = this.psu.gainScale();
    const pre = this.preGain * this.trim * this.railGain;
    const drive = this.drive;
    const fs = this.fs;

    for (let i = 0; i < count; i++) {
      const no = this.mech.process() * this.mechMix;
      const a = l[i] * pre + no;
      const b = r[i] * pre + no * 0.85;
      const yl = this.outL.process(a, drive, fs);
      const yr = this.outR.process(b, drive, fs);

      const hl = yl - this.dcXL + this.dcCoef * this.dcYL;
      this.dcXL = yl;
      this.dcYL = hl;
      const hr = yr - this.dcXR + this.dcCoef * this.dcYR;
      this.dcXR = yr;
      this.dcYR = hr;

      l[i] = hl;
      r[i] = hr;
    }
  }
}

/**
 * Pickup / DI loading: velocity-dependent 2nd-order OTA lowpass.
 *
 * A magnetic or electrostatic pickup is an inductive/capacitive source driving
 * a cable + preamp input impedance. Harder strikes push the transducer further
 * out of its linear gap region, which both raises level and opens the resonance,
 * so the corner tracks velocity rather than being a fixed "tone" knob.
 */
export class PickupLoad {
  public readonly filter = new OtaFilter();
  private readonly fs: number;
  private readonly baseHz: number;
  private readonly res: number;
  private readonly drive: number;
  private readonly makeup: number;
  private opened = false;

  constructor(fs: number, baseHz: number, res: number, drive: number) {
    this.fs = fs;
    this.baseHz = baseHz;
    this.res = res;
    // OtaFilter applies `drive` as input gain into its tanh, so normalise it
    // back out: the loading stage must change the *shape*, not the level.
    this.drive = clamp(drive, 0, 1);
    this.makeup = 1 / (1 + 2.5 * this.drive);
  }

  /** `brightness` is 0..1 (velocity + switch + tolerance already folded in). */
  public setBrightness(brightness: number, scale: number): void {
    const hz = this.baseHz * (0.55 + 0.95 * clamp(brightness, 0, 1)) * scale;
    this.filter.set(hz, this.res, this.drive, this.fs);
    this.opened = true;
  }

  public process(x: number): number {
    if (!this.opened) return x;
    return this.filter.process(x) * this.makeup;
  }

  public reset(): void {
    this.filter.reset();
  }
}

/**
 * Character controls are all 0..100 or raw engineering units; normalise.
 */
export const norm01 = (value: number, lo: number, hi: number): number =>
  clamp((value - lo) / (hi - lo), 0, 1);
