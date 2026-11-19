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

class ClavinetVoice implements PhysicalVoice {
  public readonly note: number;
  private readonly sr: number;
  private readonly vel: number;
  private readonly gain: number;
  private readonly pan: number;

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

  private sampleCount = 0;
  private peak = 0;
  private dampSamples = 0;

  constructor(sampleRate: number, event: NoteEvent) {
    this.sr = sampleRate;
    this.note = event.note;
    this.vel = clamp(event.velocity / 127, 0.02, 1);
    const f0 = event.frequency || midiToFreq(event.note);
    const p = event.params;

    const mute = clamp(p['clav.mute_bar'] ?? 18, 0, 100) / 100;
    const brill = event.extras?.clavToneSwitches?.brilliant ?? true;
    const soft = event.extras?.clavToneSwitches?.soft ?? false;

    // The loop filter and dispersion allpass add phase delay; subtract it so
    // the speaking length gives the right pitch instead of ~1% flat.
    // Dispersion rises with pitch: short speaking lengths are stiffer.
    const noteNorm = clamp((this.note - 29) / 59, 0, 1);
    const dispA = 0.10 + 0.05 * noteNorm;
    const loopFilter = (softTone: boolean) => (softTone ? 5200 : 15500);
    const a = 1 - Math.exp((-2 * Math.PI * loopFilter(soft) * (1 - mute * 0.62) * (brill ? 1.1 : 0.9)) / sampleRate);
    const filterDelay = a > 1e-6 ? (1 - a) / a : 0;
    const allpassDelay = (1 - dispA) / (1 + dispA);
    this.baseDelay = sampleRate / f0 - filterDelay - allpassDelay;
    this.delay = this.baseDelay;
    this.releaseDrop = clamp(p['clav.release_drop'] ?? -3, -4, 0);

    this.line = new DelayLine(Math.ceil(sampleRate / 27) + 4096);

    // Yarn-wound string + mute bar: yarn adds loss and dulls the highs;
    // the shorter, higher frets ring a little less.
    const t60 = (2.1 - mute * 1.7) * (1 - 0.10 * noteNorm);
    this.loopGain = Math.min(0.9995, Math.pow(10, (-3 * this.baseDelay) / (t60 * sampleRate)));
    // The loop filter is applied once per trip around the string, so a low
    // cutoff compounds into heavy high-frequency damping within milliseconds.
    this.loopLp.setCutoff((soft ? 5200 : 15500) * (1 - mute * 0.62) * (brill ? 1.1 : 0.9), sampleRate);

    const norm = clamp((this.note - 29) / 59, 0, 1);
    this.gain = 2.4 * (0.5 + this.vel * 0.7) * (1 - mute * 0.25);
    this.pan = clamp((this.note - 60) / 95, -0.42, 0.42);
    this.dispersion.set(dispA);

    this.tapA = clamp((p['clav.pickup_a_pos'] ?? 16) * 0.01, 0.04, 0.6);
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
    this.pickupDrive = 1 + (1.1 - mute) * 0.5 + this.vel * 0.6;

    // The tangent does not ring the string with a slow force pulse: it
    // deflects the whole string and lets go. Initialising the waveguide with
    // the deflected triangular shape (rather than ramping samples in) keeps
    // the full harmonic series and gives the tangent position its comb.
    this.pulseAmp = (0.55 + this.vel * 1.1) * (0.7 + norm * 0.4);
    this.clickAmp = 0.3 * this.vel * (brill ? 1 : 0.6);
    const tangentPos = 0.115;
    const loopLen = Math.max(4, Math.floor(this.baseDelay));
    for (let i = 0; i < loopLen; i++) {
      const x = i / loopLen;
      const shape =
        x < tangentPos ? x / tangentPos : (1 - x) / (1 - tangentPos);
      this.line.write(shape * this.pulseAmp * 0.5);
    }
  }

  public setParams(_params: ParamMap): void {}

  public ageSec(): number {
    return this.sampleCount / this.sr;
  }

  public energy(): number {
    return this.peak;
  }

  public isActive(): boolean {
    return !this.killed && (this.peak > 1e-5 || this.ageSec() < 0.25);
  }

  public kill(): void {
    this.killed = true;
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
  }

  public render(outL: Float32Array, outR: Float32Array, count: number): void {
    const left = Math.sqrt(0.5 * (1 - this.pan));
    const right = Math.sqrt(0.5 * (1 + this.pan));

    for (let i = 0; i < count; i++) {
      // Tangent excitation pulse (triangular, held for the contact time).
      // One-sample tangent contact click on top of the plucked displacement.
      let excite = 0;
      if (this.pulsePos === 0) {
        excite = this.clickAmp;
        this.pulsePos = 1;
      }

      // Release: the tangent slips and the speaking length grows slightly,
      // so the pitch drops before the damper closes.
      if (this.released) {
        this.releaseElapsed++;
        if (this.releaseElapsed <= this.releaseSamples) {
          const t = this.releaseElapsed / this.releaseSamples;
          const ratio = Math.pow(2, (this.releaseDrop * t) / 12);
          this.delay = this.baseDelay * ratio;
        }
        if (this.dampSamples > 0) {
          this.dampSamples--;
          this.loopGain *= 0.9994;
        }
      }

      const loopOut = this.line.read(this.delay);
      let filtered = this.dispersion.process(loopOut);
      filtered = this.loopLp.process(filtered);

      this.line.write(excite + filtered * this.loopGain);

      // Pickups tap the string at their mechanical positions: the two taps
      // plus their polarity produce the Clavinet's comb notches.
      const a = this.line.read(this.tapA * this.baseDelay);
      const b = this.line.read(this.tapB * this.baseDelay);
      let sample = (a * this.puA + b * this.puB) * 0.5;

      // Magnetic field-distance nonlinearity.
      sample = fastTanh(sample * this.pickupDrive) / this.pickupDrive;
      sample *= this.gain;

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
  private toneSwitches = { soft: false, medium: true, treble: true, brilliant: true };

  private wah = new Biquad();
  private presence = new Biquad();
  private lowCut = new Biquad();
  private phaserStages = [new Allpass1(0.4), new Allpass1(0.4), new Allpass1(0.4), new Allpass1(0.4)];
  private phaserPhase = 0;
  private compEnv = 0;
  private compGain = 1;

  constructor(sampleRate: number) {
    super();
    this.setSampleRate(sampleRate);
  }

  protected onSampleRateChanged(): void {
    this.lowCut.highpass(110, 0.7, this.sampleRate);
    this.presence.highShelf(2800, 3, this.sampleRate);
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
    const brill = this.toneSwitches.brilliant ? 9.5 : 1;
    const softAmt = this.toneSwitches.soft ? -5 : 0;
    const treble = this.toneSwitches.treble ? 2.5 : 0;
    this.presence.highShelf(1150, brill + treble + softAmt, this.sampleRate);
  }

  /** Rocker switches live on the face, so they arrive out of band with params. */
  public setToneSwitches(switches: { soft: boolean; medium: boolean; treble: boolean; brilliant: boolean }): void {
    this.toneSwitches = switches;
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
      else v.noteOff();
    }
  }

  public render(outL: Float32Array, outR: Float32Array, count: number): void {
    this.clearBus(count);
    this.voices = this.voices.filter((v) => v.isActive());
    for (const v of this.voices) v.render(this.busL, this.busR, count);

    const squash = clamp(this.p('clav.comp_squash', 58) / 100, 0, 1);
    const phaserRate = clamp(this.p('clav.phaser_rate', 1.2), 0.1, 6);
    const sr = this.sampleRate;
    const attack = 1 - Math.exp(-1 / (0.004 * sr));
    const release = 1 - Math.exp(-1 / (0.09 * sr));
    const phaseInc = (2 * Math.PI * phaserRate) / sr;

    for (let i = 0; i < count; i++) {
      let sample = (this.busL[i] + this.busR[i]) * 0.5;

      // Wah: a pedal-swept resonant band-pass in front of the amp.
      sample = this.lowCut.process(sample);
      sample = this.wah.process(sample);

      // 4-stage phaser with an LFO sweeping the allpass break frequencies.
      if (this.phaserOn) {
        const mod = 0.18 + 0.28 * (0.5 + 0.5 * Math.sin(this.phaserPhase));
        for (const st of this.phaserStages) st.set(mod);
        let phased = sample;
        for (const st of this.phaserStages) phased = st.process(phased);
        sample = sample * 0.65 + phased * 0.75;
      }
      this.phaserPhase += phaseInc;
      if (this.phaserPhase > Math.PI * 2) this.phaserPhase -= Math.PI * 2;

      sample = this.presence.process(sample);

      // Onboard compressor: fast attack, slow release, soft knee.
      const rect = Math.abs(sample);
      const coef = rect > this.compEnv ? attack : release;
      this.compEnv += coef * (rect - this.compEnv);
      const thresh = 0.55 - squash * 0.35;
      const target = this.compEnv > thresh ? Math.pow(thresh / this.compEnv, 0.65 * squash) : 1;
      this.compGain += (target - this.compGain) * 0.002;
      if (this.compOn) sample *= this.compGain;

      outL[i] += sample * 0.95;
      outR[i] += sample * 0.95;
    }
  }
}
