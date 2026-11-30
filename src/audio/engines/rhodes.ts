/**
 * Engine 2 — Rhodes.
 *
 * Signal path: neoprene-tipped hammer -> cantilever tine modal bank
 * (inharmonic beam modes) -> bidirectional spring coupling to the tonebar
 * modal bank -> nonlinear magnetic pickup measuring d(flux)/dt -> preamp,
 * cabinet and suitcase vibrato bus.
 *
 * The pickup never measures displacement linearly: flux is a nonlinear
 * function of tine-to-pole distance, so gap and offset set both level and
 * harmonic distortion exactly as on the real instrument.
 */
import { BaseEngine, NoteEvent, ParamMap, PhysicalVoice } from './types';
import {
  Biquad,
  ModalBank,
  Oversampler2,
  TWO_PI,
  clamp,
  midiToFreq,
  pickVoiceToSteal,
} from '../dsp/primitives';
import { AnalogMaster, PickupLoad, VoiceAnalog, norm01 } from './analog';

/** Cantilever beam mode ratios for a free-clamped tine. */
const TINE_RATIOS = [1, 6.267, 17.55, 34.39, 55.6];
/**
 * Mode weights. Measured on the *unlooped* jRhodes3d take, the 6.267x
 * cantilever mode is 52-67 dB under the fundamental at the harp connector and
 * the 17.55x mode is 74-103 dB down (docs/REFERENCE_MATCH.md). The previous
 * 0.14/0.06/0.03 set put mode 2 only ~10 dB down, and because the pickup is a
 * d(flux)/dt transducer that also multiplied it by 6.3, a C3 note's spectrum
 * was a sideband family at 6.267 f0 +/- k f0 instead of the reference's clean
 * harmonic series. The bell tone this model used to have was not in the
 * recording: the reference's partial 6 (6.00x f0, -36 dB) is a distortion
 * product, and there is no peak at 6.27x at all.
 */
const TINE_WEIGHTS = [1, 0.0011, 0.0006, 0.0003, 0.00015];
const TONEBAR_RATIOS = [1, 2.72, 5.41];
const TONEBAR_WEIGHTS = [1, 0.34, 0.18];

const PICKUP_GAIN = 0.0016;

/**
 * Suitcase vibrato geometry (docs/REFERENCE_MATCH.md, round 6).
 *
 * The Rhodes "vibrato" is not amplitude modulation: the two amp channels are
 * driven from opposite ends of a pan bridge, so the note keeps its power while
 * its image moves. `swing` is the half-angle the image travels around centre;
 * full depth is 0.72 of a 45 degree quadrant, i.e. +/-32.4 degrees, which is a
 * 25:1 L/R ratio at the extremes. The opto-coupled (5-pin) LFO is a
 * slew-limited square: the light bulb's thermal lag rounds the edges, so the
 * waveform is a trapezoid whose edges take 11% of a period each.
 */
const VIBRATO_MAX_SWING = (Math.PI / 4) * 0.72;
const VIBRATO_LFO_EDGE = 0.22;
/** Panel rate control -> physical LFO rate: the 5-pin Suitcase spans 0.4-9 Hz. */
const VIBRATO_RATE_MIN = 0.4;
const VIBRATO_RATE_MAX = 9.0;

/**
 * Modal displacement -> tine tip excursion in metres.
 *
 * The reference's own harmonic levels set this: at velocity 95 its 2nd harmonic
 * is level with the fundamental and its 3rd is 5 dB down, which is what a
 * 1/d^2 flux law produces when the tip swings ~0.5 of the gap. At 2.2e-5 the
 * model's 2nd harmonic sat 7 dB low and its 3rd 14 dB low; at 3.0e-5 the
 * measured 2nd/3rd land within ~7 dB of the recording across the fit notes and
 * the loudest strike still stays inside the soft clamp at 0.18 gap.
 */
const TINE_TO_METRES = 3.0e-5;

class RhodesVoice implements PhysicalVoice {
  public readonly note: number;
  public readonly strikeVel: number;
  private readonly sr: number;
  private readonly vel: number;
  private readonly gain: number;
  private readonly pan: number;
  private readonly analog: VoiceAnalog;
  private readonly pickup: PickupLoad;

  private readonly tine: ModalBank = new ModalBank(TINE_RATIOS.length);
  private readonly tonebar: ModalBank = new ModalBank(TONEBAR_RATIOS.length);
  private readonly tineFreqs = new Float32Array(TINE_RATIOS.length);
  private readonly tineT60 = new Float32Array(TINE_RATIOS.length);
  private readonly barFreqs = new Float32Array(TONEBAR_RATIOS.length);
  private readonly barT60 = new Float32Array(TONEBAR_RATIOS.length);

  private readonly os = new Oversampler2();
  private readonly dc = { x1: 0, y1: 0 };

  private readonly coupling: number;
  private readonly couplingNorm: number;
  private readonly gapM: number;
  private readonly offsetM: number;
  private readonly pickupGain: number;
  private readonly fluxScale: number;

  private strikeSamples = 0;
  private strikeLen = 0;
  private strikeAmp = 0;
  private couplingForce = 0;
  private fluxPrev = 1;
  private tineDisp = 0;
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
    const f0 = event.frequency || midiToFreq(event.note);
    const p = event.params;

    const gap = clamp(p['rhodes.pickup_gap'] ?? 1.35, 0.4, 4.5);
    const sym = clamp(p['rhodes.pickup_symmetry'] ?? 0.35, -2, 2);
    const springPos = clamp(p['rhodes.spring_pos'] ?? 52, 15, 85);
    const durometer = clamp(p['rhodes.hammer_durometer'] ?? 62, 35, 85) / 100;
    const driveNorm = norm01(p['rhodes.preamp_drive'] ?? 6.5, 0, 24);

    // Harp electronics as the character control: a hotter preamp is also a
    // looser, more drifty instrument. Component spread is seeded by note.
    this.analog = new VoiceAnalog(
      sampleRate,
      this.note,
      0.22 + 0.5 * driveNorm,
      driveNorm,
      0.003,
      0.1
    );

    this.gapM = gap * 1e-3;
    this.offsetM = sym * 2.2e-4;
    this.pickupGain = PICKUP_GAIN * Math.pow(1.35 / gap, 1.25);
    // Harder strikes swing the tine deeper into the nonlinear flux region:
    // this is where the Rhodes' velocity-dependent edge comes from.
    this.fluxScale = 1 + 0.35 * this.vel;
    // Spring collar closer to the tip transfers energy faster (more bloom).
    // The value is a *loop gain*, not a displacement scale: see couplingNorm.
    this.coupling = 0.10 + ((85 - springPos) / 70) * 0.45;

    this.gain = 0.19 * (0.4 + 0.6 * this.vel) * this.analog.levelTrim;
    this.pan = clamp((this.note - 60) / 90, -0.5, 0.5) + this.analog.panTrim;

    // Pickup + cable + preamp input: a resonant 2-pole load whose corner
    // opens as the tine swings further into the gap on a hard strike.
    const noteNorm = clamp((this.note - 28) / 72, 0, 1);
    this.pickup = new PickupLoad(
      sampleRate,
      (2400 + 1400 * (1 - noteNorm)) * this.analog.brightTrim,
      0.14 + 0.22 * norm01(gap, 4.5, 0.4),
      0.08 + 0.28 * driveNorm
    );
    this.updatePickup();

    const norm = clamp((this.note - 28) / 72, 0, 1);
    // Higher tines are stiffer and couple to the tonebar more tightly.
    this.coupling *= 0.85 + 0.35 * norm;
    const tunedF0 = f0 * this.analog.tolRatio;

    /*
     * Tine decay. Constant-Q damping: every mode's T60 is inversely proportional
     * to its own frequency, so a single law fixes the whole bank.
     *
     * Measured on the *unlooped* jRhodes3d take (docs/REFERENCE_MATCH.md,
     * tools/fit_rhodes.py). The looped jRhodes3c set the previous numbers were
     * taken from holds its amplitude after the loop point, so it could not
     * report a T60 at all and the old law (4.2 s fundamental, 0.69 s for the
     * 6.267x mode, both rising with velocity) was never checked against a real
     * decay. The real instrument's fundamental rings for 12-25 s, and the
     * 6.267x cantilever mode's measured T60 times 6.267 lands within 25% of the
     * same fundamental (24.5 s and 22.0 s against 24.4 s and 17.5 s), which is
     * what makes one constant-Q law the right model rather than a per-mode
     * table. Harder strikes decay *faster* (exp(-0.63 v)), not slower.
     */
    const tineT60Fundamental =
      31.15
      * Math.pow(Math.max(27.5, tunedF0) / 130.81, -0.402)
      * Math.exp(-0.632 * this.vel);
    // 2(1-r) of the fundamental mode = 1 / its steady-state resonant gain.
    this.couplingNorm = 2 * (1 - Math.exp(-6.907755 / (tineT60Fundamental * sampleRate)));

    for (let i = 0; i < TINE_RATIOS.length; i++) {
      const f = Math.min(tunedF0 * TINE_RATIOS[i], sampleRate * 0.44);
      const t60 = tineT60Fundamental / TINE_RATIOS[i];
      // A harder neoprene tip couples relatively more energy into the higher
      // cantilever modes, so the *tilt* of the mode weights is velocity
      // dependent, not just their overall level. Measured: the reference attack
      // centroid rises 1.23-1.67x from velocity 45 to 95, the old flat
      // (0.45 + 0.9 v) multiplier gave a constant 1.24x at every note.
      const w = TINE_WEIGHTS[i] * (0.45 + this.vel * 0.9) * Math.pow(this.vel, 0.9 * i);
      this.tineFreqs[i] = f;
      this.tineT60[i] = Math.max(0.05, t60);
      this.tine.setMode(i, f, Math.max(0.05, t60), w, sampleRate);
    }

    for (let i = 0; i < TONEBAR_RATIOS.length; i++) {
      // Tonebar tuned slightly flat of the tine: the drift and bloom come
      // from this real mistuning, not from an LFO. The offset is 1.7 ct, not
      // the 4.3 ct used before: the reference's fundamental envelope fits a
      // single exponential to r^2 = 0.91-0.98 (a 4.3 ct offset beats at
      // 0.33-0.5 Hz, which over the 4 s window is two full beat cycles and
      // drops every low harmonic below the 0.90 gate in measure.py).
      const f = Math.min(tunedF0 * TONEBAR_RATIOS[i] * (i === 0 ? 0.999 : 1), sampleRate * 0.44);
      // Same constant-Q law as the tine: the measured 2.72x tonebar mode's T60
      // times 2.72 is within 15% of the fundamental's (22.3 / 20.9 / 23.1 /
      // 16.0 / 15.2 s against 24.4 / 19.6 / 25.4 / 17.5 / 13.2 s).
      const t60 = tineT60Fundamental / TONEBAR_RATIOS[i];
      const w = TONEBAR_WEIGHTS[i] * 0.35;
      this.barFreqs[i] = f;
      this.barT60[i] = t60;
      this.tonebar.setMode(i, f, t60, w, sampleRate);
    }

    // Neoprene hammer: hard tip = shorter, brighter contact pulse. The contact
    // also shortens with strike velocity - a felt/neoprene tip that is driven
    // harder deforms faster and lets go sooner - which is the reference's
    // velocity->brightness mechanism: its attack centroid rises 1.23-1.68x from
    // velocity 45 to 95, most at the low notes. Fitted on notes 48/55/60.
    this.strikeLen = Math.max(
      8,
      Math.round(
        sampleRate * (0.00028 + (1 - durometer) * 0.00085) * (1.25 - 0.55 * this.vel)
      )
    );
    this.strikeAmp = (0.75 + this.vel * 1.3) * (0.75 + durometer * 0.5);

    // Harp preamp is already on when the tine is struck.
    this.analog.gateOn();
  }

  public setParams(_params: ParamMap): void {}

  public ageSec(): number {
    return this.samples / this.sr;
  }

  public energy(): number {
    return this.tine.energy() * 0.8 + this.tonebar.energy() * 0.2 + this.peak;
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
    this.tine.reset();
    this.tonebar.reset();
  }

  public noteOff(): void {
    this.released = true;
    this.damperScale = 0.06;
    // The Rhodes damper is a strip of felt on the tine: short, but the
    // tonebar keeps a little ring underneath it.
    this.tine.retuneDamping(0.06, this.tineFreqs, this.tineT60, this.sr);
    this.tonebar.retuneDamping(0.35, this.barFreqs, this.barT60, this.sr);
    this.analog.gateOff();
  }

  public dampNow(): void {
    this.noteOff();
    this.damperScale = 0.01;
    this.tine.retuneDamping(0.01, this.tineFreqs, this.tineT60, this.sr);
  }

  /** Thermal drift / rail sag on the tine and tonebar mode tables. */
  private retune(): void {
    const ratio = this.analog.retuneRatio();
    this.tine.retunePitch(ratio, this.tineFreqs, this.tineT60, this.damperScale, this.sr);
    this.tonebar.retunePitch(ratio, this.barFreqs, this.barT60, this.released ? 0.35 : 1, this.sr);
  }

  /** Velocity sets how far the tine swings into the gap, hence the bandwidth. */
  private updatePickup(): void {
    const brightness = clamp(0.18 + 0.82 * Math.pow(this.vel, 0.75), 0, 1);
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
      if (this.strikeSamples < this.strikeLen) {
        const t = this.strikeSamples / this.strikeLen;
        force = this.strikeAmp * Math.sin(Math.PI * t) ** 2;
        this.strikeSamples++;
      }

      // Coupled two-prong fork: the tine drives the tonebar through a spring
      // and the reaction force detunes the tine's own decay.
      //
      // The reaction is a zero-delay loop around two modal banks whose gain at
      // resonance is 1/(2(1-r)) ~ 6e4 for the measured tine T60. A raw coupling
      // of 0.038 therefore had a loop gain of ~2300 and grew its own pole: the
      // loudest partial of a C3 note was 1.7x f0 (169 Hz / 258 Hz at the
      // spring-position extremes), not the note, and the fundamental sat 9 dB
      // under it. The reference has no such mode split - its fundamental is
      // 7-9 dB above everything - so the coupling is normalised by the modal
      // gain: `couplingForce` is now a force whose loop gain is bounded by
      // `this.coupling` (< 1) instead of by Q. The bloom and the tine/tonebar
      // beat are unchanged in kind, only in strength.
      const tineIn = force - this.couplingForce;
      const xTine = this.tine.process(tineIn);
      const xBar = this.tonebar.process(this.couplingForce);
      this.couplingForce = this.coupling * this.couplingNorm * (xTine - xBar * 0.8);

      this.tineDisp = xTine;

      // Nonlinear magnetic pickup: flux falls off with distance^2, so the
      // output is d(flux)/dt, computed at 2x rate and decimated.
      this.os.begin(xTine);
      const fluxA = this.flux(this.os.u0);
      const fluxB = this.flux(this.os.u1);
      const vA = (fluxA - this.fluxPrev) * sr2;
      const vB = (fluxB - fluxA) * sr2;
      this.fluxPrev = fluxB;
      let sample = this.os.end(vA, vB) * this.pickupGain;

      // Remove the DC the asymmetric flux law introduces.
      const hp = sample - this.dc.x1 + 0.9985 * this.dc.y1;
      this.dc.x1 = sample;
      this.dc.y1 = hp;
      sample = hp * this.gain;

      // Pickup + cable + preamp input loading, then the amp VCA.
      sample = this.pickup.process(sample);
      sample *= amp;

      if (Math.abs(sample) > this.peak) this.peak = Math.abs(sample);
      this.peak *= 0.99995;

      outL[i] += sample * left;
      outR[i] += sample * right;
      this.samples++;
    }
  }

  /** Normalized flux through the pole piece (1.0 at rest). */
  private flux(displacement: number): number {
    const x = displacement * TINE_TO_METRES * this.fluxScale;
    const d = this.gapM + this.offsetM - x;
    const dMin = this.gapM * 0.18;
    const dist = d < dMin ? dMin : d;
    return (this.gapM * this.gapM) / (dist * dist);
  }
}

export class RhodesEngine extends BaseEngine {
  public readonly id = 'rhodes' as const;
  public readonly maxVoices = 16;
  public readonly label = 'Rhodes Tine';

  private preampDrive = 1;
  private cabBlend = 0.7;
  private tremRate = 4.2;
  private tremDepth = 0.5;
  private vibratoSwing = 0;
  private vibratoNorm = 1;
  private lfoPhase = 0;

  private cabHp = new Biquad();
  private cabLp = new Biquad();
  private cabPeak = new Biquad();
  private directHp = new Biquad();
  private readonly analog: AnalogMaster;

  constructor(sampleRate: number) {
    super();
    this.analog = new AnalogMaster(sampleRate);
    this.setSampleRate(sampleRate);
  }

  protected onSampleRateChanged(): void {
    this.cabHp.highpass(85, 0.7, this.sampleRate);
    this.cabLp.lowpass(4600, 0.72, this.sampleRate);
    this.cabPeak.peaking(1900, 1.1, 3.5, this.sampleRate);
    this.directHp.highpass(35, 0.7, this.sampleRate);
    this.analog.prepare(this.sampleRate);
    this.configureAnalog();
  }

  /**
   * The harp's preamp gain is the character control: hotter electronics also
   * mean looser matching, more drift and a harder-driven output transformer.
   */
  private configureAnalog(): void {
    const driveNorm = norm01(this.p('rhodes.preamp_drive', 6.5), 0, 24);
    this.analog.configure({
      drive: 0.16 + 0.44 * driveNorm,
      noiseFloorDb: -100,
      humDb: -104,
      humHz: 60,
      dcCutHz: 9,
      hfCutHz: 16500,
      mechanical: true,
      trim: 1.17,
    });
  }

  protected onParamsChanged(_params: ParamMap): void {}

  public setParams(params: ParamMap): void {
    super.setParams(params);
    this.preampDrive = 1 + (this.p('rhodes.preamp_drive', 6.5) / 24) * 5.2;
    this.cabBlend = clamp(this.p('rhodes.amp_blend', 68) / 100, 0, 1);
    // The panel still says "rate" and "depth", so no ID or range changes: the
    // rate control is mapped onto the researched 0.4-9 Hz span and the depth
    // control onto the pan swing. Depth 0 is the Stage piano: mono, no LFO at
    // all, and bit-identical to the pre-round-6 output.
    const rateNorm = norm01(this.p('rhodes.tremolo_rate', 4.2), 0.5, 12);
    this.tremRate = VIBRATO_RATE_MIN + rateNorm * (VIBRATO_RATE_MAX - VIBRATO_RATE_MIN);
    this.tremDepth = clamp(this.p('rhodes.tremolo_depth', 48) / 100, 0, 1);
    this.vibratoSwing = this.tremDepth * VIBRATO_MAX_SWING;
    // Keep the loudest channel at the dry level: max cos(theta) over the sweep
    // is cos(pi/4 - swing), so the pan gain is normalised by its inverse. The
    // unnormalised cosine law would drop 3 dB at the centre of the sweep.
    this.vibratoNorm = this.vibratoSwing > 0 ? 1 / Math.cos(Math.PI / 4 - this.vibratoSwing) : 1;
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
    this.voices.push(new RhodesVoice(this.sampleRate, event));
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
    const vibrato = !this.measurementMode && this.vibratoSwing > 0;

    for (let i = 0; i < count; i++) {
      const dry = (this.busL[i] + this.busR[i]) * 0.5;

      // Preamp: tanh saturation from the harp's active electronics.
      const driven = Math.tanh(dry * this.preampDrive) / Math.tanh(this.preampDrive);

      // Cabinet (suitcase twin) vs direct harp signal.
      let cab = this.cabHp.process(driven);
      cab = this.cabPeak.process(cab);
      cab = this.cabLp.process(cab);
      const direct = this.directHp.process(driven);
      const tone = cab * this.cabBlend + direct * (1 - this.cabBlend);

      if (vibrato) {
        // Suitcase vibrato: a constant-power pan between the two amp channels.
        // L = cos(theta), R = sin(theta) with theta = pi/4 + swing*lfo keeps
        // L^2 + R^2 fixed for the whole sweep, so the note is never quieter in
        // the middle of the travel; only the image moves. There is no amplitude
        // term: the researched instrument does not modulate level.
        const lfo = this.lfoValue(this.lfoPhase / TWO_PI);
        const theta = Math.PI / 4 + this.vibratoSwing * lfo;
        outL[i] += tone * this.vibratoNorm * Math.cos(theta) * 0.95;
        outR[i] += tone * this.vibratoNorm * Math.sin(theta) * 0.95;
      } else {
        // Stage piano (depth 0): mono, and numerically identical to round 5.
        const pan = 0;
        const amp = 1;
        const l = tone * amp * Math.sqrt(0.5 * (1 - pan));
        const r = tone * amp * Math.sqrt(0.5 * (1 + pan));
        outL[i] += l * 0.95;
        outR[i] += r * 0.95;
      }

      this.lfoPhase += phaseInc;
      if (this.lfoPhase > Math.PI * 2) this.lfoPhase -= Math.PI * 2;
    }

    // Output transformer, coupling caps, hiss and mains hum.
    if (!this.measurementMode) this.analog.processBlock(outL, outR, count);
  }

  /**
   * Trapezoidal opto LFO on a 0..1 phase.
   *
   * A slew-limited square: each edge takes half of VIBRATO_LFO_EDGE of a
   * period. A square would be the idealised bulb drive; the lag rounds the
   * corners into the trapezoid the 5-pin Suitcase is known for.
   */
  private lfoValue(phase: number): number {
    const p = phase - Math.floor(phase);
    const edge = VIBRATO_LFO_EDGE * 0.5;
    if (p < edge) return -1 + (2 * p) / edge;
    if (p < 0.5 - edge) return 1;
    if (p < 0.5 + edge) return 1 - (2 * (p - (0.5 - edge))) / VIBRATO_LFO_EDGE;
    if (p < 1 - edge) return -1;
    return -1 + (2 * (p - (1 - edge))) / edge;
  }
}
