/**
 * Engine 3 — Wurlitzer.
 *
 * Signal path: felt hammer -> clamped-free steel reed modal bank ->
 * electrostatic (capacitive) pickup -> tube-ish power amp -> small speaker
 * cabinet, with the optocoupler tremolo in the amplifier stage.
 *
 * The transducer is deliberately not the Rhodes magnetic law: a vibrating reed
 * forms the zero-potential electrode of a capacitor, so the current follows
 * d/dt(1/C(x)), which is asymmetric in reed-to-electrode distance and produces
 * a thinner, more symmetric midrange than the magnetic pickup.
 */
import { BaseEngine, NoteEvent, ParamMap, PhysicalVoice } from './types';
import {
  Biquad,
  ModalBank,
  OnePole,
  Oversampler2,
  clamp,
  fastTanh,
  midiToFreq,
  pickVoiceToSteal,
} from '../dsp/primitives';

/** Reed modes: strong fundamental, weak inharmonic upper modes. */
const REED_RATIOS = [1, 5.42, 13.4, 24.1, 38.6];
const REED_WEIGHTS = [1, 0.2, 0.1, 0.05, 0.03];

class WurlitzerVoice implements PhysicalVoice {
  public readonly note: number;
  private readonly sr: number;
  private readonly vel: number;
  private readonly gain: number;
  private readonly pan: number;

  private readonly reed: ModalBank = new ModalBank(REED_RATIOS.length);
  private readonly reedFreqs = new Float32Array(REED_RATIOS.length);
  private readonly reedT60 = new Float32Array(REED_RATIOS.length);

  private readonly os = new Oversampler2();
  private readonly bark: ModalBank = new ModalBank(2);

  private readonly gapM: number;
  private readonly overlap: number;
  private readonly pickupGain: number;

  private strikeSamples = 0;
  private strikeLen = 0;
  private strikeAmp = 0;
  private dispPrev = 0;
  private samples = 0;
  private peak = 0;
  private killed = false;
  private released = false;

  constructor(sampleRate: number, event: NoteEvent) {
    this.sr = sampleRate;
    this.note = event.note;
    this.vel = clamp(event.velocity / 127, 0.02, 1);
    const p = event.params;

    const solderCents = clamp(p['wurli.solder_weight'] ?? 0, -25, 25);
    const felt = clamp(p['wurli.hammer_felt'] ?? 66, 30, 90) / 100;
    const f0 =
      (event.frequency || midiToFreq(event.note)) * Math.pow(2, solderCents / 1200);

    const gap = clamp(p['wurli.pickup_distance'] ?? 0.95, 0.3, 2.8);
    this.gapM = gap * 1e-3;
    this.overlap = clamp(p['wurli.comb_alignment'] ?? 78, 25, 100) / 100;
    this.pickupGain = 0.05 * Math.pow(0.95 / gap, 1.15) * this.overlap;

    this.gain = 0.26 * (0.4 + 0.6 * this.vel);
    this.pan = clamp((this.note - 60) / 90, -0.45, 0.45);

    const norm = clamp((this.note - 33) / 63, 0, 1);
    const baseT60 = 3.4 * (1.25 - norm * 0.5);
    for (let i = 0; i < REED_RATIOS.length; i++) {
      const f = Math.min(f0 * REED_RATIOS[i], sampleRate * 0.44);
      const t60 = Math.max(0.05, (i === 0 ? baseT60 : baseT60 * 0.12 / i) * (0.8 + this.vel * 0.4));
      const w = REED_WEIGHTS[i] * (0.55 + this.vel * 0.7);
      this.reedFreqs[i] = f;
      this.reedT60[i] = t60;
      this.reed.setMode(i, f, t60, w, sampleRate);
    }

    // Reed stiffness "bark": a fast upper resonance that only appears when
    // the reed is driven hard. This is how a real 200A spits at high velocity;
    // the uppermost reeds add more of it because they are shorter and stiffer.
    const barkGain = 0.8 + 0.55 * norm;
    this.bark.setMode(0, Math.min(f0 * 2.34, sampleRate * 0.44), 0.055, 0.5 * this.vel * this.vel * barkGain, sampleRate);
    this.bark.setMode(1, Math.min(f0 * 3.71, sampleRate * 0.44), 0.035, 0.28 * this.vel * this.vel * barkGain, sampleRate);

    this.strikeLen = Math.max(6, Math.round(sampleRate * (0.0005 + felt * 0.0014)));
    this.strikeAmp = 0.45 + this.vel * 0.95;
  }

  public setParams(_params: ParamMap): void {}

  public ageSec(): number {
    return this.samples / this.sr;
  }

  public energy(): number {
    return this.reed.energy() + this.peak;
  }

  public isActive(): boolean {
    return !this.killed && (this.energy() > 1e-7 || this.ageSec() < 0.3);
  }

  public kill(): void {
    this.killed = true;
    this.reed.reset();
    this.bark.reset();
  }

  public noteOff(): void {
    // The 200A has no dampers from G5 (MIDI 79) upward.
    if (this.note >= 79) return;
    this.released = true;
    this.reed.retuneDamping(0.05, this.reedFreqs, this.reedT60, this.sr);
  }

  public dampNow(): void {
    this.kill();
  }

  public render(outL: Float32Array, outR: Float32Array, count: number): void {
    const sr = this.sr;
    const sr2 = sr * 2;
    const left = Math.sqrt(0.5 * (1 - this.pan));
    const right = Math.sqrt(0.5 * (1 + this.pan));

    for (let i = 0; i < count; i++) {
      let force = 0;
      if (this.strikeSamples < this.strikeLen) {
        const t = this.strikeSamples / this.strikeLen;
        force = this.strikeAmp * Math.sin(Math.PI * t) ** 2;
        this.strikeSamples++;
      }

      const xReed = this.reed.process(force);
      const barkOut = this.bark.process(force * 2.2);

      // Electrostatic pickup: i(t) ∝ d/dt(1/C(x)) with 1/C ∝ (g - x),
      // evaluated on the nonlinearly loaded capacitance at 2x rate.
      this.os.begin(xReed);
      const cA = this.charge(this.os.u0);
      const cB = this.charge(this.os.u1);
      const iA = (cA - this.dispPrev) * sr2;
      const iB = (cB - cA) * sr2;
      this.dispPrev = cB;
      let sample = this.os.end(iA, iB) * this.pickupGain + barkOut * 0.02;

      sample = fastTanh(sample * (1 + this.vel * 0.5)) * this.gain;
      if (Math.abs(sample) > this.peak) this.peak = Math.abs(sample);
      this.peak *= 0.99995;

      outL[i] += sample * left;
      outR[i] += sample * right;
      this.samples++;
    }
  }

  /**
   * 1/C(x) for a reed electrode with fringing: the charge function is
   * (g - x) / (g - x)^2 normalized so it is 1 at rest. Its time derivative
   * is the pickup current.
   */
  private charge(displacement: number): number {
    const x = displacement * 2.6e-4;
    const gap = this.gapM;
    const d = gap - x;
    const dMin = gap * 0.22;
    const dist = d < dMin ? dMin : d;
    const r = gap / dist;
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

  constructor(sampleRate: number) {
    super();
    this.setSampleRate(sampleRate);
  }

  protected onSampleRateChanged(): void {
    const sr = this.sampleRate;
    this.toneHp.highpass(120, 0.7, sr);
    this.toneLp.lowpass(5200, 0.8, sr);
    this.tonePeak.peaking(760, 1.2, 2.4, sr);
    this.cabHp.highpass(95, 0.65, sr);
    this.cabPeak.peaking(1750, 1.3, 2.8, sr);
    this.cabLp.lowpass(3600, 0.75, sr);
    this.speakerRes.setCutoff(140, sr);
  }

  protected onParamsChanged(_params: ParamMap): void {}

  public setParams(params: ParamMap): void {
    super.setParams(params);
    this.ampDrive = 1.1 + (this.p('wurli.power_amp_drive', 7) / 18) * 4.8;
    this.tremRate = clamp(this.p('wurli.tremolo_rate', 5.6), 1, 10);
    this.tremDepth = clamp(this.p('wurli.tremolo_depth', 55) / 100, 0, 1);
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
      else v.noteOff();
    }
  }

  public render(outL: Float32Array, outR: Float32Array, count: number): void {
    this.clearBus(count);
    this.voices = this.voices.filter((v) => v.isActive());
    for (const v of this.voices) v.render(this.busL, this.busR, count);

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
      amp *= 1 - this.tremDepth * (1 - shaped) * 0.85;

      // Tone stack then the small internal speaker.
      let s = this.tonePeak.process(this.toneLp.process(this.toneHp.process(amp)));
      s = this.speakerRes.process(s) * 0.35 + s * 0.75;
      s = this.cabPeak.process(this.cabLp.process(this.cabHp.process(s)));

      outL[i] += s * 0.86;
      outR[i] += s * 0.86;
    }
  }
}
