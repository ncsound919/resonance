/**
 * Engine 4 — Clavinet.
 *
 * Signal path: tangent pulse -> bidirectional digital waveguide string ->
 * two magnetic pickups tapped at their physical positions (position-dependent
 * comb) -> pickup-mode matrix -> amplifier / tone rockers / wah / phaser /
 * compressor bus.
 *
 * The tangent stays in contact briefly and releases the string with a pitch
 * drop: that release is modelled as a delay-length ramp, not as an amplitude
 * envelope.
 */
import { BaseEngine, NoteEvent, ParamMap, PhysicalVoice } from './types';
import {
  Allpass1,
  Biquad,
  DelayLine,
  OnePole,
  clamp,
  fastTanh,
  midiToFreq,
  pickVoiceToSteal,
} from '../dsp/primitives';
import { AnalogMaster, PickupLoad, VoiceAnalog, norm01 } from './analog';

/**
 * Derivative output -> pickup drive scale.
 *
 * The differentiator's output is ~1 (velocity units) where the old
 * displacement tap was ~0.4, and both the field law and the OTA load are
 * tanh saturating. Driven at full scale, a hard strike turned into a square
 * wave that the tone stack then removed, so velocity 127 came out *quieter*
 * than velocity 40. Scaling down here and compensating in `gain` puts the
 * pickup back in its small-signal regime (round 4 did the same for the
 * Wurlitzer's capacitive pickup).
 */
const PICKUP_SMALL_SIGNAL = 0.2;

class ClavinetVoice implements PhysicalVoice {
  public readonly note: number;
  public readonly strikeVel: number;
  private readonly sr: number;
  private readonly vel: number;
  private readonly gain: number;
  private readonly pan: number;
  private readonly analog: VoiceAnalog;
  private readonly pickup: PickupLoad;

  private readonly line: DelayLine;
  private readonly loopLp = new OnePole();
  private readonly dispersion = new Allpass1(0.12);

  private baseDelay: number;
  private delay: number;
  private loopGain = 0.999;
  private releaseDrop = 0;
  private releaseSamples = 0;
  private releaseElapsed = 0;
  private released = false;
  private killed = false;

  private pulsePos = 0;
  private pulseAmp = 0;
  private clickAmp = 0;

  private readonly tapA: number;
  private readonly tapB: number;
  private readonly puA: number = 1;
  private readonly puB: number = 1;
  private readonly pickupDrive: number;

  /**
   * Magnetic pickup: time-differentiating (see render()). `velGain` restores the
   * fundamental's level after the derivative, so 1/n is the only change in the
   * response: the pickup measures string velocity, and a magnetic pickup's
   * displacement -> voltage response is a perfect derivative (Gabrielli et al.,
   * EURASIP JASP 2013; D6 service manual).
   */
  private prevTap = 0;
  private readonly velGain: number;
  /** Amp input coupling cap (blocks the DC the field law generates). */
  private readonly ampHp = new Biquad();

  private sampleCount = 0;
  private peak = 0;
  private dampSamples = 0;
  private tuneRatio = 1;
  private releaseRatio = 1;
  private relSamples = 0;
  private relTotal = 0;

  constructor(sampleRate: number, event: NoteEvent) {
    this.sr = sampleRate;
    this.note = event.note;
    this.strikeVel = clamp(event.velocity / 127, 0.02, 1);
    this.vel = clamp(event.velocity / 127, 0.02, 1);
    const f0 = event.frequency || midiToFreq(event.note);
    const p = event.params;

    const mute = clamp(p['clav.mute_bar'] ?? 18, 0, 100) / 100;
    const brill = event.extras?.clavToneSwitches?.brilliant ?? true;
    const soft = event.extras?.clavToneSwitches?.soft ?? false;

    // Yarn mute is the character control: a felted, muted Clav is the older,
    // looser instrument, so it carries more spread and more thermal wander.
    this.analog = new VoiceAnalog(
      sampleRate,
      this.note,
      0.2 + 0.5 * mute,
      mute,
      0.002,
      0.07
    );

    // The loop filter and dispersion allpass add phase delay; subtract it so
    // the speaking length gives the right pitch instead of ~1% flat.
    // Dispersion rises with pitch: short speaking lengths are stiffer.
    const noteNorm = clamp((this.note - 29) / 59, 0, 1);
    const dispA = 0.10 + 0.05 * noteNorm;
    // The loop filter is the *tone* control, but every trip also removes a
    // little high-frequency energy, so its corner is a damping term as well:
    // its loss per second scales with f0, which made the model's partial-12
    // T60 six times shorter than its partial 1 at G4. The reference's
    // per-partial T60 is flat to within 1.6x across partials 4-11, so the corner
    // is put above the audible band and the decay is carried by `loopGain`
    // alone (OnePole clamps it to 0.49 fs).
    const loopFilter = (softTone: boolean) => (softTone ? 5000 : 16000);
    const loopHz = loopFilter(soft) * (1 - mute * 0.62) * (brill ? 1.08 : 0.9);
    const a = 1 - Math.exp((-2 * Math.PI * loopHz) / sampleRate);
    const filterDelay = a > 1e-6 ? (1 - a) / a : 0;
    const allpassDelay = (1 - dispA) / (1 + dispA);
    this.baseDelay = sampleRate / (f0 * this.analog.tolRatio) - filterDelay - allpassDelay;
    this.tuneRatio = this.analog.tolRatio;
    this.delay = this.baseDelay;
    // The pickup differentiates the string displacement (V ~ dD/dt). A first
    // difference has |H(f)| = 2 sin(pi f / fs), so at the fundamental it is
    // divided back out: the +6 dB/oct tilt is the only change in response and
    // the fundamental keeps the level the round-5 model gave it.
    this.velGain = 1 / Math.max(1e-4, 2 * Math.sin((Math.PI * f0) / sampleRate));
    this.ampHp.highpass(30, 0.7, sampleRate);
    this.releaseDrop = clamp(p['clav.release_drop'] ?? -3, -4, 0);

    this.line = new DelayLine(Math.ceil(sampleRate / 27) + 4096);

    // Yarn-wound string + mute bar: yarn adds loss and dulls the highs; the
    // shorter, higher frets ring a little less.
    //
    // Measured on the CC-BY 3.0 Hohner Clavinet reference (docs/
    // REFERENCE_MATCH.md): T60 = 5.447 s * (f0/130.81)^-0.96 with no measurable
    // per-partial trend, i.e. broadband damping at nearly constant Q. The old
    // (2.1 - 1.7*mute) law gave 1.79 s at C3, and with the loop filter's HF loss
    // the model's partial 12 decayed 1.2x faster than its partial 1 at C3 and 6x
    // faster at G4, where the reference is flat to within 1.6x across partials
    // 4-11. Fitted on notes 48/55/60, note 67 held out.
    const muteFactor = (1 - 0.75 * mute) / (1 - 0.75 * 0.18);
    const t60 = 5.447 * Math.pow(f0 / 130.81, -0.96) * muteFactor;
    this.loopGain = Math.min(0.9995, Math.pow(10, (-3 * this.baseDelay) / (t60 * sampleRate)));
    // The loop filter is applied once per trip around the string, so a low
    // cutoff compounds into heavy high-frequency damping within milliseconds.
    this.loopLp.setCutoff(loopHz, sampleRate);

    const norm = clamp((this.note - 29) / 59, 0, 1);
    this.gain =
      5.0 *
      (0.4 + this.vel * 1.0) *
      (1 - mute * 0.25) *
      this.analog.levelTrim;
    this.pan = clamp((this.note - 60) / 95, -0.42, 0.42) + this.analog.panTrim;
    this.dispersion.set(dispA);

    // Physical pickup positions along the speaking length. The bridge pickup
    // sits at 1/5 (the D6's notch pattern is every 5th partial); the other is
    // the centre pickup, further from the termination and therefore warmer.
    // The ranges still mean "percent of the speaking length".
    this.tapA = clamp((p['clav.pickup_a_pos'] ?? 20) * 0.01, 0.04, 0.6);
    this.tapB = clamp((p['clav.pickup_b_pos'] ?? 34) * 0.01, 0.08, 0.72);

    const mode = event.extras?.clavPickupMode ?? 'A+B';
    if (mode === 'A') {
      this.puA = 1;
      this.puB = 0;
    } else if (mode === 'B') {
      this.puA = 0;
      this.puB = 1;
    } else if (mode === 'A-B') {
      this.puA = 1;
      this.puB = -1;
    } else {
      this.puA = 1;
      this.puB = 1;
    }
    this.pickupDrive = 0.25 + 0.35 * this.vel;

    // Two single-coil pickups into a high-impedance amp input: 2-pole load
    // whose corner opens with tangent velocity and with the brilliant switch.
    this.pickup = new PickupLoad(
      sampleRate,
      2600 * this.analog.brightTrim * (brill ? 1.15 : 0.85),
      0.18 + 0.2 * (1 - mute),
      0.05 + 0.3 * this.vel + 0.2 * mute
    );
    this.updatePickup();

    // The tangent does not ring the string with a slow force pulse: it
    // deflects the whole string and lets go. Initialising the waveguide with
    // the deflected triangular shape (rather than ramping samples in) keeps
    // the full harmonic series and gives the tangent position its comb.
    this.pulseAmp = (0.55 + this.vel * 1.1) * (0.7 + norm * 0.4);
    this.clickAmp = 1.6 * this.vel * (brill ? 1 : 0.6);
    const tangentPos = 0.115;
    const loopLen = Math.max(4, Math.floor(this.baseDelay));
    for (let i = 0; i < loopLen; i++) {
      const x = i / loopLen;
      const shape =
        x < tangentPos ? x / tangentPos : (1 - x) / (1 - tangentPos);
      this.line.write(shape * this.pulseAmp * 0.5);
    }
    // The string starts deflected and at rest: prime the differentiator with
    // the initial displacement at each tap, so the displacement step at t=0 is
    // not turned into a broadband velocity click. Only the wave's subsequent
    // motion is differentiated.
    const tapSum0 =
      (this.line.readCubic(this.tapA * this.baseDelay) * this.puA +
        this.line.readCubic(this.tapB * this.baseDelay) * this.puB) *
      0.5;
    this.prevTap = tapSum0;

    // The amp is already on when the tangent hits the string.
    this.analog.gateOn();
  }

  public setParams(_params: ParamMap): void {}

  public ageSec(): number {
    return this.sampleCount / this.sr;
  }

  public energy(): number {
    return this.peak;
  }

  public isActive(): boolean {
    return (
      !this.killed &&
      (this.peak > 1e-5 || this.ageSec() < 0.25 || this.analog.isSounding())
    );
  }

  public envelopeLevel(): number {
    return this.analog.envelopeLevel();
  }

  public kill(): void {
    this.killed = true;
    this.analog.hardStop();
    this.pickup.reset();
    this.line.reset();
    this.peak = 0;
  }

  public dampNow(): void {
    this.kill();
  }

  public noteOff(): void {
    if (this.released) return;
    this.released = true;
    this.releaseElapsed = 0;
    this.releaseSamples = Math.round(this.sr * 0.045);
    this.dampSamples = this.releaseSamples + Math.round(this.sr * 0.055);
    this.analog.gateOff();
  }

  private updatePickup(): void {
    const brightness = clamp(0.2 + 0.8 * Math.pow(this.vel, 0.8), 0, 1);
    this.pickup.setBrightness(brightness, this.analog.cutoffScale);
  }

  public render(outL: Float32Array, outR: Float32Array, count: number, rail = 1): void {
    const left = Math.sqrt(0.5 * (1 - this.pan));
    const right = Math.sqrt(0.5 * (1 + this.pan));

    this.analog.tickControl(count, rail);
    if (this.analog.consumeCutoff()) this.updatePickup();
    // Thermal drift / rail sag is applied to the speaking length.
    this.tuneRatio = this.analog.retuneRatio();

    for (let i = 0; i < count; i++) {
      const amp = this.analog.nextAmp();
      // Tangent excitation pulse (triangular, held for the contact time).
      // One-sample tangent contact click on top of the plucked displacement.
      let excite = 0;
      if (this.pulsePos === 0) {
        excite = this.clickAmp;
        this.pulsePos = 1;
      }

      // Release: the tangent slips and the yarn damper joins the two string
      // halves, so the speaking length grows and the pitch *falls* before the
      // damper closes. The loop pitch is fs/delay, so a falling pitch means a
      // longer delay: the ramp is the reciprocal of 2^(st/12). (It was written
      // the other way round, which sharpened the note by 3 st on key-up; the
      // measured drop is in docs/REFERENCE_MATCH.md, round 6.)
      if (this.released) {
        this.releaseElapsed++;
        if (this.releaseElapsed <= this.releaseSamples) {
          const t = this.releaseElapsed / this.releaseSamples;
          this.releaseRatio = Math.pow(2, (-this.releaseDrop * t) / 12);
        }
        if (this.dampSamples > 0) {
          this.dampSamples--;
          this.loopGain *= 0.9994;
        }
      }

      // Speaking length = nominal (tolerance-baked) length + drift + release drop.
      const len = this.baseDelay * this.tuneRatio * this.releaseRatio;
      this.delay = len;

      const loopOut = this.line.readCubic(this.delay);
      let filtered = this.dispersion.process(loopOut);
      filtered = this.loopLp.process(filtered);

      this.line.write(excite + filtered * this.loopGain);

      // Pickups tap the string at their mechanical positions: the two taps
      // plus their polarity produce the Clavinet's comb notches. The bridge
      // pickup sits at 1/5 of the speaking length (the D6's notch position),
      // the centre pickup further towards the middle of the string (warm,
      // fewer notches). A = bridge, B = centre; A+B sums in phase and A-B
      // subtracts, which is the thin out-of-phase setting. (On a one-line
      // waveguide a tap is a pure delay, so the cancellation — not the tap
      // alone — is what makes the comb; docs/REFERENCE_MATCH.md, round 6.)
      const a = this.line.readCubic(this.tapA * len);
      const b = this.line.readCubic(this.tapB * len);
      const tapped = (a * this.puA + b * this.puB) * 0.5;

      // Magnetic pickup = differentiator: V ~ dD/dt, so the fundamental level
      // is restored by velGain and every partial above it gains +6 dB/oct.
      const diff = (tapped - this.prevTap) * this.velGain * PICKUP_SMALL_SIGNAL;
      this.prevTap = tapped;
      // The tangent's contact transient is a velocity event, so it is added in
      // the velocity domain (after the difference) at the amplitude round 5
      // fitted to the attack centroid. It now passes through the researched
      // tone stack, which is why that centroid fell (round 6 report).
      let sample = diff + this.clickAmp;

      // Magnetic field-distance nonlinearity. The differentiator's output is
      // ~1 (velocity units) at the attack and ~0.4 in the sustain where the
      // old displacement tap was ~0.4, so the field law is driven at a much
      // lower gain than the round-5 chain used: at the old drive a hard strike
      // folded its harmonics into a square that the tone stack then removed,
      // which inverted the velocity response. Velocity still opens the law.
      sample = fastTanh(sample * this.pickupDrive) / this.pickupDrive;
      // Amp input coupling capacitor: whatever DC the asymmetric waveform and
      // the field nonlinearity produce is blocked before the tone stack. A
      // differentiator has a zero at DC, but the tanh after it is asymmetric,
      // so without this the DC carries most of the peak and the note's level
      // (a real amplifier's input cap does the same job).
      sample = this.ampHp.process(sample);
      sample *= this.gain;
      // Pickup / cable loading then the dB-linear amp envelope.
      sample = this.pickup.process(sample) * amp;

      if (Math.abs(sample) > this.peak) this.peak = Math.abs(sample);
      this.peak *= 0.9999;

      outL[i] += sample * left;
      outR[i] += sample * right;
      this.sampleCount++;
    }
  }
}

export class ClavinetEngine extends BaseEngine {
  public readonly id = 'clavinet' as const;
  public readonly maxVoices = 12;
  public readonly label = 'Clavinet';

  private wahOn = true;
  private phaserOn = false;
  private compOn = true;
  private toneSwitches = { soft: false, medium: false, treble: false, brilliant: true };

  private wah = new Biquad();
  // Amplifier chain (shared, because the D6 has one amp): a low shelf and a
  // high shelf around a flat midband (Gabrielli et al. 2013 / D6 manual), then
  // the four tone rockers, which are first- and second-order filters.
  private ampLow = new Biquad();
  private ampHigh = new Biquad();
  private toneSoft = new OnePole();
  private toneMedium = new Biquad();
  private toneTreble = new Biquad();
  private toneBrilliant = new Biquad();
  private softOn = false;
  private mediumOn = false;
  private trebleOn = false;
  private brilliantOn = true;
  private phaserStages = [new Allpass1(0.4), new Allpass1(0.4), new Allpass1(0.4), new Allpass1(0.4)];
  private phaserPhase = 0;
  private compEnv = 0;
  private compGain = 1;
  private readonly analog: AnalogMaster;

  constructor(sampleRate: number) {
    super();
    this.analog = new AnalogMaster(sampleRate);
    this.setSampleRate(sampleRate);
  }

  protected onSampleRateChanged(): void {
    this.ampLow.lowShelf(130, -3, this.sampleRate);
    this.ampHigh.highShelf(4000, 1.5, this.sampleRate);
    this.analog.prepare(this.sampleRate);
    this.configureAnalog();
    this.configureTone();
  }

  /**
   * The four rockers as the filters the service manual describes: Soft is a
   * first-order low-pass, Medium a second-order low-pass, Treble a first-order
   * high shelf and Brilliant a second-order high shelf. Their corners are the
   * one thing the published material does not give, so they are set from the
   * measured band balance of the reference (docs/REFERENCE_MATCH.md, round 6).
   *
   * Default: **Brilliant alone**. The D6 has no "all tabs up" position and
   * players use one. Stacking Medium (the low-pass) under the two bright tabs
   * low-passed the instrument by default: it left the body centroid at 794 Hz
   * against the reference's 1518 Hz. Measured against that reference, Brilliant
   * alone is the closest single tab (1721 Hz) — see tools/clav_tone_switch.py
   * and REFERENCE_MATCH.md §6.6.
   */
  private configureTone(): void {
    const sr = this.sampleRate;
    this.softOn = this.toneSwitches.soft;
    this.mediumOn = this.toneSwitches.medium;
    this.trebleOn = this.toneSwitches.treble;
    this.brilliantOn = this.toneSwitches.brilliant;
    this.toneSoft.setCutoff(this.softOn ? 1500 : 22000, sr);
    this.toneMedium.lowpass(this.mediumOn ? 1100 : 22000, 0.7, sr);
    this.toneTreble.highShelf(1800, this.trebleOn ? 2.5 : 0.0, sr);
    this.toneBrilliant.highShelf(3000, this.brilliantOn ? 2.0 : 0.0, sr);
  }

  /** The yarn mute is the character control: a felted Clav is the older one. */
  private configureAnalog(): void {
    const mute = norm01(this.p('clav.mute_bar', 18), 0, 100);
    this.analog.configure({
      drive: 0.2 + 0.4 * mute,
      noiseFloorDb: -99,
      humDb: -103,
      humHz: 60,
      dcCutHz: 12,
      hfCutHz: 17000,
      mechanical: true,
      trim: 1.6,
    });
  }

  protected onParamsChanged(_params: ParamMap): void {}

  public setParams(params: ParamMap): void {
    super.setParams(params);
    const pedal = clamp(this.p('clav.wah_pedal', 42) / 100, 0, 1);
    const wahFreq = 320 + pedal * 2500;
    // A wah is a resonant peak sweeping under the string, not a band-pass
    // that would swallow the Clavinet's fundamental.
    if (this.wahOn) this.wah.peaking(wahFreq, 1.5, 11, this.sampleRate);
    else this.wah.lowpass(wahFreq * 1.6, 0.8, this.sampleRate);
    this.configureTone();
    this.configureAnalog();
  }

  /** Rocker switches live on the face, so they arrive out of band with params. */
  public setToneSwitches(switches: { soft: boolean; medium: boolean; treble: boolean; brilliant: boolean }): void {
    this.toneSwitches = switches;
    this.configureTone();
    this.setParams(this.params);
  }

  public setPedals(pedals: { wahOn: boolean; phaserOn: boolean; compOn: boolean }): void {
    this.wahOn = pedals.wahOn;
    this.phaserOn = pedals.phaserOn;
    this.compOn = pedals.compOn;
    this.setParams(this.params);
  }

  public noteOn(event: NoteEvent): void {
    if (event.extras?.clavPedals) this.setPedals(event.extras.clavPedals);
    if (event.extras?.clavToneSwitches) this.setToneSwitches(event.extras.clavToneSwitches);
    const active = this.voices.filter((v) => v.isActive());
    if (active.length >= this.maxVoices) active[pickVoiceToSteal(active)].kill();
    this.voices.push(new ClavinetVoice(this.sampleRate, event));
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

  public setSustain(down: boolean): void {
    if (down !== this.sustainDown) this.analog.pedalNoise(down);
    super.setSustain(down);
  }

  public allNotesOff(): void {
    super.allNotesOff();
    this.analog.reset();
  }

  public render(outL: Float32Array, outR: Float32Array, count: number): void {
    this.clearBus(count);
    this.voices = this.voices.filter((v) => v.isActive());
    const rail = this.analog.tickRail(count);
    for (const v of this.voices) v.render(this.busL, this.busR, count, rail);
    this.analog.setDemand(this.voiceDemand());

    const squash = clamp(this.p('clav.comp_squash', 58) / 100, 0, 1);
    const phaserRate = clamp(this.p('clav.phaser_rate', 1.2), 0.1, 6);
    const sr = this.sampleRate;
    const attack = 1 - Math.exp(-1 / (0.004 * sr));
    const release = 1 - Math.exp(-1 / (0.09 * sr));
    const phaseInc = (2 * Math.PI * phaserRate) / sr;

    for (let i = 0; i < count; i++) {
      let sample = (this.busL[i] + this.busR[i]) * 0.5;

      // Wah: a pedal-swept resonant band-pass in front of the amp.
      if (!this.measurementMode) sample = this.wah.process(sample);

      // 4-stage phaser with an LFO sweeping the allpass break frequencies.
      if (!this.measurementMode && this.phaserOn) {
        const mod = 0.18 + 0.28 * (0.5 + 0.5 * Math.sin(this.phaserPhase));
        for (const st of this.phaserStages) st.set(mod);
        let phased = sample;
        for (const st of this.phaserStages) phased = st.process(phased);
        sample = sample * 0.65 + phased * 0.75;
      }
      this.phaserPhase += phaseInc;
      if (this.phaserPhase > Math.PI * 2) this.phaserPhase -= Math.PI * 2;

      // Amp: low shelf -3 dB at 130 Hz, high shelf +3 dB at 4 kHz, then the
      // four tone rockers in the order they sit on the panel.
      sample = this.ampLow.process(sample);
      sample = this.ampHigh.process(sample);
      if (this.softOn) sample = this.toneSoft.process(sample);
      if (this.mediumOn) sample = this.toneMedium.process(sample);
      if (this.trebleOn) sample = this.toneTreble.process(sample);
      if (this.brilliantOn) sample = this.toneBrilliant.process(sample);

      // Onboard compressor: fast attack, slow release, soft knee.
      const rect = Math.abs(sample);
      const coef = rect > this.compEnv ? attack : release;
      this.compEnv += coef * (rect - this.compEnv);
      const thresh = 0.55 - squash * 0.35;
      const target = this.compEnv > thresh ? Math.pow(thresh / this.compEnv, 0.65 * squash) : 1;
      this.compGain += (target - this.compGain) * 0.002;
      if (!this.measurementMode && this.compOn) sample *= this.compGain;

      outL[i] += sample * 0.95;
      outR[i] += sample * 0.95;
    }

    // Amp output transformer, unregulated supply and mains hum.
    if (!this.measurementMode) this.analog.processBlock(outL, outR, count);
  }
}
