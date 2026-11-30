/**
 * Engine 3 — Wurlitzer.
 *
 * Signal path: felt hammer -> clamped-free steel reed -> electrostatic
 * (capacitive) pickup -> tube-ish power amp -> small speaker cabinet, with the
 * optocoupler tremolo in the amplifier stage.
 *
 * Two things about this instrument drive the model:
 *
 * 1. The reed is a cantilever (clamped-free) beam. Its flexural modes sit at
 *    (lambda_n/lambda_1)^2 = 1, 6.267, 17.547, 34.386 and each has its own
 *    damping. They are present but small: measured reed motion is close to
 *    sinusoidal with modest inharmonic content.
 * 2. The pickup is a time-varying capacitor (reed tip = one electrode), so the
 *    current is i ~ u0 dC/dt with C = C0/(1 - y/g). That law is nonlinear and
 *    directional (the reed's rest position is not the plate's mid-gap). Here it
 *    is driven a few percent into the gap, i.e. in its small-signal regime: it
 *    supplies the reed's electrostatic loading and the even-harmonic asymmetry,
 *    but not the harmonic series itself.
 *
 * The measured spectrum of the reference (harmonics 2-11 at exact integer
 * multiples, each decaying in 1.3-4.6 s with almost no dependence on the
 * harmonic number) cannot come from a nonlinearity acting on one ringing
 * fundamental: a waveshaper turns exp(-t/tau) into exp(-k t/tau), i.e.
 * T60_k = T60_1/k, which is exactly what the previous model did. The partials
 * therefore have to be independent damped resonators, so the bank below carries
 * a harmonic partial set with a per-partial damping and level law fitted to the
 * measurement, with the cantilever modes added on top as short inharmonic
 * attack content. See docs/REFERENCE_MATCH.md for what this does and does not
 * reproduce.
 */
import { BaseEngine, NoteEvent, ParamMap, PhysicalVoice } from './types';
import {
  Biquad,
  ModalBank,
  OnePole,
  Oversampler2,
  Rng,
  clamp,
  fastTanh,
  midiToFreq,
  pickVoiceToSteal,
} from '../dsp/primitives';
import { AnalogMaster, PickupLoad, VoiceAnalog, norm01 } from './analog';

/** Number of harmonic partials carried by the reed's radiating displacement. */
const PARTIALS = 16;

/**
 * Upper flexural modes of the clamped-free reed: eigenvalues 1.875, 4.694,
 * 7.855, 10.996, so (lambda_n/lambda_1)^2 = 1, 6.267, 17.547, 34.386. The
 * fundamental is harmonic partial 1; these three ride on top as short,
 * inharmonic attack content (weights are relative to a unit-sum harmonic bank).
 * Kept small: they sit 4.4% above harmonic 6, where a strong one would beat
 * against that partial.
 */
const REED_MODE_RATIOS = [6.267, 17.547, 34.386];
const REED_MODE_WEIGHTS = [0.008, 0.002, 0.0008];
const REED_MODE_T60 = [0.40, 0.24, 0.16];

/**
 * Per-partial damping of the harmonic bank. Fitted to the reference's measured
 * per-partial T60 (notes 48/55/60 only; note 67 held out) as
 *
 *   T60(n) = A (261.63/f0)^0.604 exp(0.297 ln n - 0.266 ln^2 n)
 *            * exp(0.186 (vel - 70)/50)
 *
 * A = 3.35 s is the partial-1 value at C4. `tools/fit_wurli.py --t60` prints
 * these five constants from the reference recordings and scores the law (fit
 * notes 0.105, held-out G4 0.344). The law is smooth in n and in pitch (no
 * per-cell table): the reference's own per-partial decays scatter by up to
 * a factor of 1.6 between neighbouring harmonics, so a smoother law generalises
 * better than a per-harmonic table (a table fits the three fit notes to 0.078
 * but costs 0.51 on the held-out G4).
 */
const T60_A = 3.35;
const T60_PITCH = 0.604;
const T60_N = 0.297;
const T60_N2 = -0.266;
const T60_VEL = 0.186;

/**
 * Hammer excitation of the harmonic bank, as the *rendered* (pickup-current)
 * partial amplitudes in dB relative to partial 1, at the reference's two
 * measured velocity layers (mp = 45, ff = 95).
 *
 * Set from the reference's own partial levels at the fit note C4 (60/45, 60/95),
 * then corrected per partial by the model's static transduction response
 * (differentiator tilt + pickup load + tone stack), measured on a render. The
 * rendered partial levels then land within 1.6 dB of the reference's across
 * partials 1-13 at both layers. Both layers are jagged in n (the reference is:
 * odd harmonics run 10-15 dB above their even neighbours at ff), so these are
 * not smooth laws.
 *
 * The pickup differentiates the tip displacement (i ~ u0 dC/dt), so the mode
 * weight stored in the bank is a_n / n.
 */
const PARTIAL_DB_SOFT = [0, -21, -13, -20, -26, -30, -29, -33, -35, -38, -43, -45, -48, -50, -52, -54];
const PARTIAL_DB_HARD = [0, -1, -1, -13, -3, -24, -5, -16, -10, -9, -13, -13, -16, -17, -32, -34];
/** Velocities of the two measured layers (MIDI). */
const LAYER_SOFT_VEL = 45;
const LAYER_HARD_VEL = 95;

/**
 * Reed tip excursion in metres (unit = the normalized modal sum). The pickup is
 * biased (the reed's rest position sits off the plate's mid-gap) and the
 * excursion is a few percent of the gap, so the capacitive law stays in its
 * small-signal regime: its own distortion products then sit far below the modal
 * partials and do not corrupt their decay envelopes. Driving it hard enough to
 * make the harmonics from the transducer instead reproduces the harmonic series
 * but forces T60_k = T60_1/k (measured: 0.958 error, see
 * docs/REFERENCE_MATCH.md). Referenced to the 0.95 mm nominal gap, so the
 * pickup-distance control still changes how deep the law is driven.
 */
const REED_EXCURSION_M = 2.9e-6;
/** Rest position of the reed tip in the electrode gap (fraction of the gap). */
const REED_BIAS = 0.45;
/**
 * Pickup current -> amp input, so a full-velocity note sits near the tanh knee
 * of the amp stage (see docs/REFERENCE_MATCH.md).
 */
const PICKUP_GAIN = 1.2e-2;

class WurlitzerVoice implements PhysicalVoice {
  public readonly note: number;
  public readonly strikeVel: number;
  private readonly sr: number;
  private readonly vel: number;
  private readonly gain: number;
  private readonly pan: number;
  private readonly analog: VoiceAnalog;
  private readonly pickup: PickupLoad;

  private readonly reed: ModalBank = new ModalBank(PARTIALS + REED_MODE_RATIOS.length);
  private readonly reedFreqs = new Float32Array(PARTIALS + REED_MODE_RATIOS.length);
  private readonly reedT60 = new Float32Array(PARTIALS + REED_MODE_RATIOS.length);

  private readonly os = new Oversampler2();

  private readonly gapM: number;
  private readonly overlap: number;
  private readonly pickupGain: number;
  private readonly toMetres: number;

  private strikeSamples = 0;
  private strikeAmp = 0;
  private dispPrev = 0;
  private samples = 0;
  private peak = 0;
  private killed = false;
  private released = false;
  private damperScale = 1;

  constructor(sampleRate: number, event: NoteEvent) {
    this.sr = sampleRate;
    this.note = event.note;
    this.strikeVel = clamp(event.velocity / 127, 0.02, 1);
    this.vel = clamp(event.velocity / 127, 0.02, 1);
    const p = event.params;
    const driveNorm = norm01(p['wurli.power_amp_drive'] ?? 7, 0, 18);

    // 200A power-amp drive is the character control: a harder-driven amp is
    // also a hotter-running one, with more thermal wander.
    // Instrument-level solder tuning is a fixed control, so it stays baked
    // below; component tolerance is added on top here.
    this.analog = new VoiceAnalog(
      sampleRate,
      this.note,
      0.22 + 0.48 * driveNorm,
      driveNorm,
      0.003,
      0.075
    );

    const solderCents = clamp(p['wurli.solder_weight'] ?? 0, -25, 25);
    const felt = clamp(p['wurli.hammer_felt'] ?? 66, 30, 90) / 100;
    const f0 =
      (event.frequency || midiToFreq(event.note)) *
      Math.pow(2, (solderCents + this.analog.tol.pitchCents) / 1200);

    const gap = clamp(p['wurli.pickup_distance'] ?? 0.95, 0.3, 2.8);
    this.gapM = gap * 1e-3;
    this.overlap = clamp(p['wurli.comb_alignment'] ?? 78, 25, 100) / 100;
    this.pickupGain = PICKUP_GAIN * Math.pow(0.95 / gap, 1.15) * this.overlap;

    this.gain = 0.26 * (0.4 + 0.6 * this.vel) * this.analog.levelTrim;
    this.pan = clamp((this.note - 60) / 90, -0.45, 0.45) + this.analog.panTrim;

    // Electrostatic pickup into the amp's input: 2-pole load, corner opens
    // with reed excursion (velocity) and closes as the reed loses energy.
    this.pickup = new PickupLoad(
      sampleRate,
      2400 * this.analog.brightTrim,
      0.2 + 0.2 * (1 - this.overlap),
      0.06 + 0.22 * driveNorm
    );
    this.updatePickup();

    // ---- Harmonic partial bank -------------------------------------------------
    // Weights are the pickup-current partial amplitudes (dB tables above),
    // converted to tip displacement by dividing by n. The felt's contact time is
    // a per-mode excitation filter (a force pulse of length tau has a spectrum
    // 1/(1 + (2 pi f tau)^2)), which is how `wurli.hammer_felt` stays a real
    // control; the bank is then normalized to a unit displacement sum so the
    // pickup drive below is a fixed fraction of the gap.
    const feltTau = (4.0e-5 + felt * 6.0e-5) * (1.2 - 0.45 * this.vel);
    const layer = clamp((this.vel * 127 - LAYER_SOFT_VEL) / (LAYER_HARD_VEL - LAYER_SOFT_VEL), 0, 1);
    let wSum = 0;
    for (let i = 0; i < PARTIALS; i++) {
      const n = i + 1;
      const db = PARTIAL_DB_SOFT[i] + (PARTIAL_DB_HARD[i] - PARTIAL_DB_SOFT[i]) * layer;
      const f = f0 * n;
      const roll = 1 / (1 + (2 * Math.PI * f * feltTau) ** 2);
      wSum += (Math.pow(10, db / 20) * roll) / n;
    }
    const invW = 1 / wSum;

    const velMidi = this.vel * 127;
    const velScale = Math.exp(T60_VEL * (velMidi - 70) / 50);
    const pitchScale = Math.pow(261.63 / f0, T60_PITCH);

    // Per-partial tuning tolerance: a reed's partials are not exactly harmonic.
    // Without it every partial is phase-locked to f0 and the waveform's
    // autocorrelation is equally strong at 2, 3, 4 periods (the analysis tool
    // then reports a sub-octave), while the reference's own autocorrelation
    // decays with lag. +-4.5 cents, deterministic per note and partial.
    const detuneRng = new Rng((0x9e3779b9 ^ Math.imul(this.note + 1, 0x85ebca6b)) >>> 0);

    for (let i = 0; i < PARTIALS; i++) {
      const n = i + 1;
      const cents = (detuneRng.unipolar() - 0.5) * 9.0;
      const f = Math.min(f0 * n * Math.pow(2, cents / 1200), sampleRate * 0.44);
      const ln = Math.log(n);
      const shape = Math.exp(T60_N * ln + T60_N2 * ln * ln);
      const t60 = Math.max(0.08, T60_A * pitchScale * shape * velScale);
      const db = PARTIAL_DB_SOFT[i] + (PARTIAL_DB_HARD[i] - PARTIAL_DB_SOFT[i]) * layer;
      const roll = 1 / (1 + (2 * Math.PI * f0 * n * feltTau) ** 2);
      this.reedFreqs[i] = f;
      this.reedT60[i] = t60;
      this.reed.setMode(i, f, t60, (Math.pow(10, db / 20) * roll / n) * invW, sampleRate);
    }

    // ---- Cantilever upper modes (inharmonic, short) ----------------------------
    for (let m = 0; m < REED_MODE_RATIOS.length; m++) {
      const i = PARTIALS + m;
      const f = Math.min(f0 * REED_MODE_RATIOS[m], sampleRate * 0.44);
      this.reedFreqs[i] = f;
      this.reedT60[i] = REED_MODE_T60[m];
      this.reed.setMode(i, f, REED_MODE_T60[m], REED_MODE_WEIGHTS[m] * (0.5 + this.vel), sampleRate);
    }

    this.toMetres = REED_EXCURSION_M;

    // A struck reed is excited by the hammer's force pulse; its contact time is
    // already folded into the per-mode excitation filter above, so what remains
    // in the time domain is the pulse's amplitude. The strike is therefore one
    // sample of the bank (impulse excitation), which is the exact modal
    // equivalent of a force pulse that is short against every modal period.
    this.strikeAmp = 0.45 + this.vel * 0.95;

    // The 200A is already on when the reed is struck.
    this.analog.gateOn();
  }

  public setParams(_params: ParamMap): void {}

  public ageSec(): number {
    return this.samples / this.sr;
  }

  public energy(): number {
    return this.reed.energy() + this.peak;
  }

  public isActive(): boolean {
    return (
      !this.killed &&
      (this.energy() > 1e-7 || this.ageSec() < 0.3 || this.analog.isSounding())
    );
  }

  public envelopeLevel(): number {
    return this.analog.envelopeLevel();
  }

  public kill(): void {
    this.killed = true;
    this.analog.hardStop();
    this.pickup.reset();
    this.reed.reset();
  }

  public noteOff(): void {
    // The 200A has no dampers from G5 (MIDI 79) upward.
    if (this.note >= 79) {
      // No damper: the reed rings into its own decay, but the amp's gate
      // still closes, exactly like the real key contact.
      this.analog.gateOff();
      return;
    }
    if (this.released) return;
    this.released = true;
    this.damperScale = 0.05;
    this.reed.retuneDamping(0.05, this.reedFreqs, this.reedT60, this.sr);
    this.analog.gateOff();
  }

  public dampNow(): void {
    this.kill();
  }

  /** Thermal drift / rail sag on the reed bank. */
  private retune(): void {
    this.reed.retunePitch(
      this.analog.retuneRatio(),
      this.reedFreqs,
      this.reedT60,
      this.damperScale,
      this.sr
    );
  }

  private updatePickup(): void {
    const brightness = clamp(0.2 + 0.8 * Math.pow(this.vel, 0.8), 0, 1);
    this.pickup.setBrightness(brightness, this.analog.cutoffScale);
  }

  public render(outL: Float32Array, outR: Float32Array, count: number, rail = 1): void {
    const sr = this.sr;
    const sr2 = sr * 2;
    const left = Math.sqrt(0.5 * (1 - this.pan));
    const right = Math.sqrt(0.5 * (1 + this.pan));

    this.analog.tickControl(count, rail);
    if (this.analog.consumeCutoff()) this.updatePickup();
    if (this.analog.consumeRetune()) this.retune();

    for (let i = 0; i < count; i++) {
      const amp = this.analog.nextAmp();
      let force = 0;
      if (this.strikeSamples === 0) {
        force = this.strikeAmp;
        this.strikeSamples = 1;
      }

      const y = this.reed.process(force);

      // Electrostatic pickup: i(t) ∝ u0 dC/dt with C = C0/(1 - y/g), evaluated
      // on the nonlinearly loaded capacitance at 2x rate.
      this.os.begin(y);
      const cA = this.charge(this.os.u0);
      const cB = this.charge(this.os.u1);
      const iA = (cA - this.dispPrev) * sr2;
      const iB = (cB - cA) * sr2;
      this.dispPrev = cB;
      let sample = this.os.end(iA, iB) * this.pickupGain;

      sample = fastTanh(sample * (1 + this.vel * 0.5)) * this.gain;
      // Pickup + amp input loading, then the dB-linear amp envelope.
      sample = this.pickup.process(sample) * amp;
      if (Math.abs(sample) > this.peak) this.peak = Math.abs(sample);
      this.peak *= 0.99995;

      outL[i] += sample * left;
      outR[i] += sample * right;
      this.samples++;
    }
  }

  /**
   * C(x) for a reed electrode with fringing: the capacitance rises as 1/(g - x)
   * and the field term adds one more order of r = g/(g - x). Its time
   * derivative is the pickup current.
   *
   * The reed's rest position is not at the plate's mid-gap: `REED_BIAS` puts it
   * off centre, which is what makes the law asymmetric (the even-harmonic
   * source). A smooth bias is used rather than a direction-dependent gain, so
   * the transfer curve has no kink at the reed's zero crossing (a kink would
   * generate a 1/n harmonic tail that no reed produces).
   */
  private charge(displacement: number): number {
    const x = displacement * this.toMetres;
    const u = REED_BIAS + x / this.gapM;
    const d = 1 - u;
    const dMin = 0.22;
    const dist = d < dMin ? dMin : d;
    const r = 1 / dist;
    return r * r * (1 + 0.12 * r);
  }
}

export class WurlitzerEngine extends BaseEngine {
  public readonly id = 'wurlitzer' as const;
  public readonly maxVoices = 16;
  public readonly label = 'Wurlitzer Reed';

  private ampDrive = 1.4;
  private tremRate = 5.6;
  private tremDepth = 0.55;
  private lfoPhase = 0;

  private toneHp = new Biquad();
  private toneLp = new Biquad();
  private tonePeak = new Biquad();
  private cabLp = new Biquad();
  private cabPeak = new Biquad();
  private cabHp = new Biquad();
  private speakerRes = new OnePole();
  private readonly analog: AnalogMaster;

  constructor(sampleRate: number) {
    super();
    this.analog = new AnalogMaster(sampleRate);
    this.setSampleRate(sampleRate);
  }

  protected onSampleRateChanged(): void {
    const sr = this.sampleRate;
    this.toneHp.highpass(120, 0.7, sr);
    this.toneLp.lowpass(2800, 0.72, sr);
    this.tonePeak.peaking(760, 1.2, 1.2, sr);
    this.cabHp.highpass(95, 0.65, sr);
    this.cabPeak.peaking(1500, 1.1, -1.5, sr);
    this.cabLp.lowpass(1800, 0.75, sr);
    this.speakerRes.setCutoff(140, sr);
    this.analog.prepare(this.sampleRate);
    this.configureAnalog();
  }

  /** 200A amp drive doubles as the instrument's "how hot is it biased" control. */
  private configureAnalog(): void {
    const driveNorm = norm01(this.p('wurli.power_amp_drive', 7), 0, 18);
    this.analog.configure({
      drive: 0.18 + 0.45 * driveNorm,
      noiseFloorDb: -101,
      humDb: -105,
      humHz: 60,
      dcCutHz: 10,
      hfCutHz: 15000,
      mechanical: true,
      trim: 1.19,
    });
  }

  protected onParamsChanged(_params: ParamMap): void {}

  public setParams(params: ParamMap): void {
    super.setParams(params);
    this.ampDrive = 1.1 + (this.p('wurli.power_amp_drive', 7) / 18) * 4.8;
    this.tremRate = clamp(this.p('wurli.tremolo_rate', 5.6), 1, 10);
    this.tremDepth = clamp(this.p('wurli.tremolo_depth', 55) / 100, 0, 1);
    this.configureAnalog();
  }

  public setSustain(down: boolean): void {
    if (down !== this.sustainDown) this.analog.pedalNoise(down);
    super.setSustain(down);
  }

  public allNotesOff(): void {
    super.allNotesOff();
    this.analog.reset();
  }

  public noteOn(event: NoteEvent): void {
    const active = this.voices.filter((v) => v.isActive());
    if (active.length >= this.maxVoices) active[pickVoiceToSteal(active)].kill();
    this.voices.push(new WurlitzerVoice(this.sampleRate, event));
    this.voices = this.voices.filter((v) => v.isActive());
  }

  public noteOff(note: number): void {
    for (const v of this.voices) {
      if (v.note !== note) continue;
      if (this.sustainDown) this.pedalSustained.add(v);
      else {
        v.noteOff();
        this.analog.keyThump(v.strikeVel);
      }
    }
  }

  public render(outL: Float32Array, outR: Float32Array, count: number): void {
    this.clearBus(count);
    this.voices = this.voices.filter((v) => v.isActive());
    const rail = this.analog.tickRail(count);
    for (const v of this.voices) v.render(this.busL, this.busR, count, rail);
    this.analog.setDemand(this.voiceDemand());

    const sr = this.sampleRate;
    const phaseInc = (2 * Math.PI * this.tremRate) / sr;

    for (let i = 0; i < count; i++) {
      const dry = (this.busL[i] + this.busR[i]) * 0.5;

      // Power amp: asymmetric saturation (a tube stage clips one side first).
      const d = dry * this.ampDrive;
      let amp = fastTanh(d + 0.18 * d * d) / fastTanh(this.ampDrive);

      // Optocoupler tremolo: amplitude modulation with a slow, asymmetric
      // opto release, before the speaker.
      const lfo = 0.5 + 0.5 * Math.sin(this.lfoPhase);
      const shaped = Math.pow(lfo, 1.6);
      this.lfoPhase += phaseInc;
      if (this.lfoPhase > Math.PI * 2) this.lfoPhase -= Math.PI * 2;
      if (!this.measurementMode) amp *= 1 - this.tremDepth * (1 - shaped) * 0.85;

      // Tone stack then the small internal speaker.
      let s = this.tonePeak.process(this.toneLp.process(this.toneHp.process(amp)));
      s = this.speakerRes.process(s) * 0.35 + s * 0.75;
      s = this.cabPeak.process(this.cabLp.process(this.cabHp.process(s)));

      outL[i] += s * 0.86;
      outR[i] += s * 0.86;
    }

    // Output transformer and the 200A's unregulated supply noise.
    if (!this.measurementMode) this.analog.processBlock(outL, outR, count);
  }
}


