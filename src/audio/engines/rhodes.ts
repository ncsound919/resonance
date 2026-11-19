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
  clamp,
  midiToFreq,
  pickVoiceToSteal,
} from '../dsp/primitives';

/** Cantilever beam mode ratios for a free-clamped tine. */
const TINE_RATIOS = [1, 6.267, 17.55, 34.39, 55.6];
const TINE_WEIGHTS = [1, 0.3, 0.16, 0.09, 0.05];
const TONEBAR_RATIOS = [1, 2.72, 5.41];
const TONEBAR_WEIGHTS = [1, 0.34, 0.18];

const PICKUP_GAIN = 0.0016;

class RhodesVoice implements PhysicalVoice {
  public readonly note: number;
  private readonly sr: number;
  private readonly vel: number;
  private readonly gain: number;
  private readonly pan: number;

  private readonly tine: ModalBank = new ModalBank(TINE_RATIOS.length);
  private readonly tonebar: ModalBank = new ModalBank(TONEBAR_RATIOS.length);
  private readonly tineFreqs = new Float32Array(TINE_RATIOS.length);
  private readonly tineT60 = new Float32Array(TINE_RATIOS.length);
  private readonly barFreqs = new Float32Array(TONEBAR_RATIOS.length);
  private readonly barT60 = new Float32Array(TONEBAR_RATIOS.length);

  private readonly os = new Oversampler2();
  private readonly dc = { x1: 0, y1: 0 };

  private readonly coupling: number;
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

  constructor(sampleRate: number, event: NoteEvent) {
    this.sr = sampleRate;
    this.note = event.note;
    this.vel = clamp(event.velocity / 127, 0.02, 1);
    const f0 = event.frequency || midiToFreq(event.note);
    const p = event.params;

    const gap = clamp(p['rhodes.pickup_gap'] ?? 1.35, 0.4, 4.5);
    const sym = clamp(p['rhodes.pickup_symmetry'] ?? 0.35, -2, 2);
    const springPos = clamp(p['rhodes.spring_pos'] ?? 52, 15, 85);
    const durometer = clamp(p['rhodes.hammer_durometer'] ?? 62, 35, 85) / 100;

    this.gapM = gap * 1e-3;
    this.offsetM = sym * 2.2e-4;
    this.pickupGain = PICKUP_GAIN * Math.pow(1.35 / gap, 1.25);
    // Harder strikes swing the tine deeper into the nonlinear flux region:
    // this is where the Rhodes' velocity-dependent edge comes from.
    this.fluxScale = 1 + 0.35 * this.vel;
    // Spring collar closer to the tip transfers energy faster (more bloom).
    this.coupling = 0.012 + ((85 - springPos) / 70) * 0.055;

    this.gain = 0.19 * (0.4 + 0.6 * this.vel);
    this.pan = clamp((this.note - 60) / 90, -0.5, 0.5);

    const norm = clamp((this.note - 28) / 72, 0, 1);
    // Higher tines are stiffer and couple to the tonebar more tightly.
    this.coupling *= 0.85 + 0.35 * norm;
    const decayScale = 1.15 - norm * 0.42;

    for (let i = 0; i < TINE_RATIOS.length; i++) {
      const f = Math.min(f0 * TINE_RATIOS[i], sampleRate * 0.44);
      const t60 = (i === 0 ? 4.2 : 0.55 / (i * 0.8)) * decayScale * (0.7 + this.vel * 0.5);
      const w = TINE_WEIGHTS[i] * (0.45 + this.vel * 0.9);
      this.tineFreqs[i] = f;
      this.tineT60[i] = Math.max(0.05, t60);
      this.tine.setMode(i, f, Math.max(0.05, t60), w, sampleRate);
    }

    for (let i = 0; i < TONEBAR_RATIOS.length; i++) {
      // Tonebar tuned slightly flat of the tine: the drift and bloom come
      // from this real mistuning, not from an LFO.
      const f = Math.min(f0 * TONEBAR_RATIOS[i] * (i === 0 ? 0.9975 : 1), sampleRate * 0.44);
      const t60 = (i === 0 ? 5.5 : 1.1) * decayScale;
      const w = TONEBAR_WEIGHTS[i] * 0.35;
      this.barFreqs[i] = f;
      this.barT60[i] = t60;
      this.tonebar.setMode(i, f, t60, w, sampleRate);
    }

    // Neoprene hammer: hard tip = shorter, brighter contact pulse.
    this.strikeLen = Math.max(8, Math.round(sampleRate * (0.00028 + (1 - durometer) * 0.00085)));
    this.strikeAmp = (0.75 + this.vel * 1.3) * (0.75 + durometer * 0.5);
  }

  public setParams(_params: ParamMap): void {}

  public ageSec(): number {
    return this.samples / this.sr;
  }

  public energy(): number {
    return this.tine.energy() * 0.8 + this.tonebar.energy() * 0.2 + this.peak;
  }

  public isActive(): boolean {
    return !this.killed && (this.energy() > 1e-7 || this.ageSec() < 0.3);
  }

  public kill(): void {
    this.killed = true;
    this.tine.reset();
    this.tonebar.reset();
  }

  public noteOff(): void {
    this.released = true;
    // The Rhodes damper is a strip of felt on the tine: short, but the
    // tonebar keeps a little ring underneath it.
    this.tine.retuneDamping(0.06, this.tineFreqs, this.tineT60, this.sr);
    this.tonebar.retuneDamping(0.35, this.barFreqs, this.barT60, this.sr);
  }

  public dampNow(): void {
    this.noteOff();
    this.tine.retuneDamping(0.01, this.tineFreqs, this.tineT60, this.sr);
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

      // Coupled two-prong fork: the tine drives the tonebar through a spring
      // and the reaction force detunes the tine's own decay.
      const tineIn = force - this.couplingForce;
      const xTine = this.tine.process(tineIn);
      const xBar = this.tonebar.process(this.couplingForce);
      this.couplingForce = this.coupling * (xTine - xBar * 0.8);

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

      if (Math.abs(sample) > this.peak) this.peak = Math.abs(sample);
      this.peak *= 0.99995;

      outL[i] += sample * left;
      outR[i] += sample * right;
      this.samples++;
    }
  }

  /** Normalized flux through the pole piece (1.0 at rest). */
  private flux(displacement: number): number {
    const x = displacement * 4.2e-4 * this.fluxScale;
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
  private lfoPhase = 0;

  private cabHp = new Biquad();
  private cabLp = new Biquad();
  private cabPeak = new Biquad();
  private directHp = new Biquad();

  constructor(sampleRate: number) {
    super();
    this.setSampleRate(sampleRate);
  }

  protected onSampleRateChanged(): void {
    this.cabHp.highpass(85, 0.7, this.sampleRate);
    this.cabLp.lowpass(4600, 0.72, this.sampleRate);
    this.cabPeak.peaking(1900, 1.1, 3.5, this.sampleRate);
    this.directHp.highpass(35, 0.7, this.sampleRate);
  }

  protected onParamsChanged(_params: ParamMap): void {}

  public setParams(params: ParamMap): void {
    super.setParams(params);
    this.preampDrive = 1 + (this.p('rhodes.preamp_drive', 6.5) / 24) * 5.2;
    this.cabBlend = clamp(this.p('rhodes.amp_blend', 68) / 100, 0, 1);
    this.tremRate = clamp(this.p('rhodes.tremolo_rate', 4.2), 0.5, 12);
    this.tremDepth = clamp(this.p('rhodes.tremolo_depth', 48) / 100, 0, 1);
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

      // Preamp: tanh saturation from the harp's active electronics.
      const driven = Math.tanh(dry * this.preampDrive) / Math.tanh(this.preampDrive);

      // Cabinet (suitcase twin) vs direct harp signal.
      let cab = this.cabHp.process(driven);
      cab = this.cabPeak.process(cab);
      cab = this.cabLp.process(cab);
      const direct = this.directHp.process(driven);
      const tone = cab * this.cabBlend + direct * (1 - this.cabBlend);

      // Suitcase stereo vibrato: amplitude + pan at the same LFO.
      const lfo = Math.sin(this.lfoPhase);
      const pan = lfo * this.tremDepth * 0.75;
      const amp = 1 - this.tremDepth * 0.28 * (0.5 + 0.5 * lfo);
      this.lfoPhase += phaseInc;
      if (this.lfoPhase > Math.PI * 2) this.lfoPhase -= Math.PI * 2;

      const l = tone * amp * Math.sqrt(0.5 * (1 - pan));
      const r = tone * amp * Math.sqrt(0.5 * (1 + pan));
      outL[i] += l * 0.95;
      outR[i] += r * 0.95;
    }
  }
}
