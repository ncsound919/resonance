/**
 * Engine 1 — Acoustic Piano.
 *
 * Signal path: nonlinear felt hammer -> three unison modal string banks
 * (transverse, inharmonic) + a separate longitudinal modal bank -> sympathetic
 * string coupling network -> soundboard radiation bus.
 *
 * The hammer force is computed from felt penetration F = K * max(0, xh - xs)^p
 * at 2x rate and feeds both the transverse and the longitudinal banks. Beating
 * comes from physically detuned unison strings, never from an LFO.
 */
import { BaseEngine, NoteEvent, ParamMap, PhysicalVoice } from './types';
import {
  Biquad,
  DelayLine,
  ModalBank,
  Rng,
  pickVoiceToSteal,
  clamp,
  midiToFreq,
} from '../dsp/primitives';
import { AnalogMaster, VoiceAnalog, norm01 } from './analog';

const TRANSVERSE_MODES = 14;
const LONGITUDINAL_MODES = 5;
const STRINGS = 3;

/** Modal units -> metres at the strike point (felt compression scale). */
const STRING_TO_METRES = 4.5e-4;
const EXCITE_GAIN = 0.0022;
const LONG_COUPLE = 0.0009;

class PianoVoice implements PhysicalVoice {
  public readonly note: number;
  public readonly strikeVel: number;
  private readonly sr: number;
  private readonly f0: number;
  private readonly vel: number;
  private readonly gain: number;
  private readonly pan: number;
  private readonly analog: VoiceAnalog;

  private readonly banks: ModalBank[] = [];
  private readonly promptBanks: ModalBank[] = [];
  private readonly freqs: Float32Array[] = [];
  private readonly t60s: Float32Array[] = [];
  private readonly promptT60s: Float32Array[] = [];
  private readonly bankWeights: Float32Array[] = [];

  private readonly longBank = new ModalBank(LONGITUDINAL_MODES);
  private readonly longFreqs = new Float32Array(LONGITUDINAL_MODES);
  private readonly longT60 = new Float32Array(LONGITUDINAL_MODES);
  private readonly longWeights = new Float32Array(LONGITUDINAL_MODES);

  private hx = 0;
  private hv = 0;
  private readonly mass: number;
  private readonly stiffness: number;
  private readonly power: number;
  private readonly gap: number;
  private contact = false;
  private escaped = false;
  private stringDisp = 0;

  private damperScale = 1;
  private damped = false;
  private released = false;
  private samples = 0;
  private peak = 0;
  private dcBlockL = 0;
  private dcPrev = 0;
  private noiseRng: Rng = new Rng(1);
  private noiseLp = 0;
  private hammerNoiseGain = 0;

  constructor(sampleRate: number, event: NoteEvent) {
    this.sr = sampleRate;
    this.note = event.note;
    this.strikeVel = clamp(event.velocity / 127, 0.02, 1);
    this.vel = clamp(event.velocity / 127, 0.02, 1);
    this.noiseRng = new Rng(((event.note * 131 + Math.round(this.vel * 127) * 17 + 1) | 0) >>> 0);
    this.f0 = event.frequency || midiToFreq(event.note);

    const p = event.params;
    const hardness = clamp((p['piano.hammer_hardness'] ?? 58) / 100, 0.05, 1);
    const inharm = p['piano.inharmonicity'] ?? 2.9;
    this.hammerNoiseGain = (0.0015 + 0.006 * hardness) * (0.2 + 0.8 * this.vel);
    const unaCorda = clamp(p['piano.pedal_una_corda'] ?? 0, 0, 1);

    // The recording chain: the soundboard's own warmth control doubles as the
    // instrument's "how vintage is this piano" control. A warmer, older board
    // has looser component matching and drifts more with temperature.
    const warmth = norm01(p['piano.soundboard_warmth'] ?? 72, 0, 100);
    this.analog = new VoiceAnalog(
      sampleRate,
      this.note,
      0.18 + 0.44 * (1 - warmth),
      warmth,
      0.004,
      0.4
    );

    const norm = clamp((this.note - 21) / 87, 0, 1);
    // Component tolerance: this key's string bank is never exactly on pitch.
    const tunedF0 = this.f0 * this.analog.tolRatio;
    // Unison detune grows slightly toward the treble where the shorter strings
    // are harder to tune; bass unisons beat more slowly. The factory spread is
    // 0.7 ct: the reference's own unisons beat at 0.44-0.66 ct (measured on the
    // partial-4/6 envelopes of the Splendid Grand), and at the previous 2.4 ct
    // the model's unison triplet was wide enough to scatter the partial-peak
    // picker and collapse the measured inharmonicity (docs/REFERENCE_MATCH.md).
    const unisonCents = clamp(p['piano.unison_detune'] ?? 0.7, 0, 12) * (0.9 + 0.35 * norm);
    // String stiffness. Measured from the reference ladders
    // (docs/REFERENCE_MATCH.md): the partial stretch of the Splendid Grand is
    // B = 7.0e-5 at C3, 1.8e-4 at G3, 3.1e-4 at C4 and 6.3e-4 at G4, i.e. B
    // grows with f0^2 across the compass. The old (0.55 + 1.75 norm^2) law was a
    // quadratic in *keyboard position*, which is far too stiff in the bass and
    // far too soft in the treble (it measured 1.7e-4 at C3, 1.9e-4 at G4).
    // `piano.inharmonicity` stays the C4 value in units of 1e-4, but scaled
    // to a concert-grand/Pianoteq-like inharmonicity profile (lower than the
    // Splendid Grand SFZ, closer to a Steinway D). Upper partials stay cleaner.
    const B = inharm * 0.38e-4 * Math.pow(tunedF0 / 261.626, 1.18);
    const strikePos = 0.118 + norm * 0.026;

    // Hammer geometry: felt mass, gap to the string, stiffness from voicing.
    // Treble hammers are lighter and harder (shorter, brighter contact).
    this.mass = 0.0042 * (1.0 - 0.28 * norm);
    this.gap = 0.0062 - norm * 0.0018;
    this.power = 2.45 + hardness * 1.05;
    // Felt stiffness must be high enough that contact lasts ~0.5-1.5 ms:
    // a long, soft contact would low-pass the force and kill all upper modes.
    // The velocity exponent is measured: the reference attack centroid rises by
    // 1.56-2.17x between velocity 45 and 95, while the old linear
    // (0.65 + 0.55 v) law only produced 1.27x. Felt stiffens with compression
    // rate, so k = a + b v^1.6 (see docs/REFERENCE_MATCH.md).
    this.stiffness = (5.0e10 + hardness * 3.2e11)
      * (0.04 + 2.4 * Math.pow(this.vel, 1.55))
      * (0.85 + 0.40 * norm);

    const v0 = (0.16 + 1.42 * this.vel) * (1 - 0.18 * unaCorda);
    this.hx = -this.gap;
    this.hv = v0;

    this.gain = 0.95 * (0.35 + 0.65 * this.vel) * this.analog.levelTrim;
    this.pan = clamp((this.note - 60) / 78, -0.62, 0.62) + this.analog.panTrim;

    // String decay. Tuned toward concert-grand/Pianoteq-like sustain: long
    // fundamental, gentle upper-partial rolloff, and enough body for the attack
    // to bloom into a singing tail rather than a dull thump.
    const baseT60 = 28.0 * Math.pow(Math.max(27.5, tunedF0) / 27.5, -0.56);
    const offsets = [-unisonCents * 0.62, 0, unisonCents * 0.71];
    const stringGains = [0.9, 1.0, 0.86];
    const unaCordaGain = [0.45, 1.0, 1.0];
    const hardnessNorm = clamp(hardness * 2 - 1, -1, 1);

    for (let s = 0; s < STRINGS; s++) {
      const bank = new ModalBank(TRANSVERSE_MODES);
      const pBank = new ModalBank(TRANSVERSE_MODES);
      const fArr = new Float32Array(TRANSVERSE_MODES);
      const tArr = new Float32Array(TRANSVERSE_MODES);
      const pTArr = new Float32Array(TRANSVERSE_MODES);
      const wArr = new Float32Array(TRANSVERSE_MODES);
      const ratio = Math.pow(2, offsets[s] / 1200);
      for (let n = 1; n <= TRANSVERSE_MODES; n++) {
        const fn = n * tunedF0 * ratio * Math.sqrt(1 + B * n * n);
        // Distributed hammer strike: a real felt hammer has width, so modes
        // near a string node are still excited. Floor prevents dead partials.
        const strikeShape = Math.sin(Math.PI * n * strikePos);
        const hammerWidth = 0.085 - 0.04 * this.vel;
        const widthAtten = Math.exp(-Math.pow(n * Math.PI * hammerWidth, 2) * 0.4);
        const shape = Math.abs(strikeShape) * widthAtten + 0.07 * (1 - 0.45 * this.vel);
        // Gentler HF damping: concert grands keep upper partials alive longer
        // than the previous fit, especially in the 1-4 kHz presence region.
        const hfRoll = 1 + Math.pow(fn / 3400, 0.84);
        const partialRoll = 1 + 0.022 * (n - 1);
        const modeDecay = baseT60 / hfRoll / partialRoll;
        // Mode weight includes soundboard radiation efficiency, which rises
        // with frequency and keeps the treble present above the hammer knee.
        let weight = shape * Math.pow(n, -0.42) * (1 + 0.34 * (n - 1));
        weight *= stringGains[s];
        weight *= 1 + unaCorda * (unaCordaGain[s] - 1);
        // Brighter board/harder strike radiates more upper partials.
        weight *= 1 + (this.analog.brightTrim - 1) * n * 0.3;
        weight *= 1 + hardnessNorm * 0.04 * Math.min(n - 1, 8);
        // Presence boost in 800-2k for concert-grand body; taper above 4k.
        const regTilt = clamp(1.25 - 0.55 * norm, 0.7, 1.3);
        const presence = (fn >= 700 && fn <= 2600 ? 3.0 : fn > 2600 && fn < 5000 ? 1.0 : fn >= 5000 ? 0.6 : 1.0) * regTilt;
        const lowCut = n === 1 ? (0.58 + 0.12 * norm) : n === 2 ? (0.8 + 0.08 * norm) : n === 3 ? 0.95 : 1.0;
        weight *= presence * lowCut;
        // Double-decay: prompt (vertical, fast, brighter) + aftersound (slow).
        const promptDecay = Math.max(0.07, modeDecay * (0.11 + 0.04 * Math.min(n, 8) / 8));
        const promptTilt = 1 + 0.05 * Math.min(n - 1, 5);
        fArr[n - 1] = fn;
        tArr[n - 1] = modeDecay;
        pTArr[n - 1] = promptDecay;
        wArr[n - 1] = weight;
        bank.setMode(n - 1, fn, modeDecay, weight * 0.88, sampleRate);
        pBank.setMode(n - 1, fn, promptDecay, weight * 0.48 * promptTilt, sampleRate);
      }
      this.banks.push(bank);
      this.promptBanks.push(pBank);
      this.freqs.push(fArr);
      this.t60s.push(tArr);
      this.promptT60s.push(pTArr);
      this.bankWeights.push(wArr);
    }

    // Longitudinal modes: inharmonic, high, short — the "phantom partial"
    // attack that a purely transverse string cannot produce.
    const longRatios = [6.6, 12.1, 19.4, 27.2, 36.9];
    for (let i = 0; i < LONGITUDINAL_MODES; i++) {
      const fn = Math.min(tunedF0 * longRatios[i], sampleRate * 0.44);
      this.longFreqs[i] = fn;
      this.longT60[i] = (1.35 - i * 0.18) * (0.55 + 0.45 * this.vel);
      this.longWeights[i] = 0.5 / (1 + i * 0.9);
      this.longBank.setMode(i, fn, this.longT60[i], this.longWeights[i], sampleRate);
    }

    // The amplifier is already on when the key is struck.
    this.analog.gateOn();
  }

  public setParams(_params: ParamMap): void {
    // String/soundboard parameters are baked per note; live pedal-lid changes
    // are handled on the engine bus.
  }

  public ageSec(): number {
    return this.samples / this.sr;
  }

  public energy(): number {
    let e = 0;
    for (const b of this.banks) e += b.energy();
    for (const b of this.promptBanks) e += b.energy();
    return e * 0.25 + this.peak;
  }

  public isActive(): boolean {
    return (
      !this.killed &&
      (this.energy() > 2e-7 || this.ageSec() < 0.4 || this.analog.isSounding())
    );
  }

  public envelopeLevel(): number {
    return this.analog.envelopeLevel();
  }

  private killed = false;

  public kill(): void {
    this.killed = true;
    this.analog.hardStop();
    for (const b of this.banks) b.reset();
    for (const b of this.promptBanks) b.reset();
    this.longBank.reset();
  }

  public noteOff(): void {
    if (this.released) return;
    this.released = true;
    if (!this.damped) this.applyDamper();
    this.analog.gateOff();
  }

  public dampNow(): void {
    this.damped = true;
    this.damperScale = 0.02;
    for (let s = 0; s < STRINGS; s++) {
      this.banks[s].retuneDamping(this.damperScale, this.freqs[s], this.t60s[s], this.sr);
      this.promptBanks[s].retuneDamping(this.damperScale, this.freqs[s], this.promptT60s[s], this.sr);
    }
    this.longBank.retuneDamping(0.12, this.longFreqs, this.longT60, this.sr);
    this.analog.gateOff();
  }

  private applyDamper(): void {
    this.damped = true;
    // Damper felt kills treble quickly, bass strings more slowly.
    const scale = this.f0 > 900 ? 0.018 : this.f0 > 250 ? 0.035 : 0.07;
    this.damperScale = scale;
    for (let s = 0; s < STRINGS; s++) {
      this.banks[s].retuneDamping(scale, this.freqs[s], this.t60s[s], this.sr);
      this.promptBanks[s].retuneDamping(scale, this.freqs[s], this.promptT60s[s], this.sr);
    }
    this.longBank.retuneDamping(0.1, this.longFreqs, this.longT60, this.sr);
  }

  /** Thermal drift / rail sag: shift the whole bank, damping state preserved. */
  private retune(): void {
    const ratio = this.analog.retuneRatio();
    for (let s = 0; s < STRINGS; s++) {
      this.banks[s].retunePitch(ratio, this.freqs[s], this.t60s[s], this.damperScale, this.sr);
      this.promptBanks[s].retunePitch(ratio, this.freqs[s], this.promptT60s[s], this.damperScale, this.sr);
    }
    this.longBank.retunePitch(ratio, this.longFreqs, this.longT60, 0.1, this.sr);
  }

  public render(outL: Float32Array, outR: Float32Array, count: number, rail = 1): void {
    const sr = this.sr;
    const dt = 1 / (sr * 2);
    const left = Math.sqrt(0.5 * (1 - this.pan));
    const right = Math.sqrt(0.5 * (1 + this.pan));

    this.analog.tickControl(count, rail);
    if (this.analog.consumeRetune()) this.retune();

    for (let i = 0; i < count; i++) {
      const amp = this.analog.nextAmp();
      let forceAcc = 0;
      // Felt contact ODE at 2x rate for a clean force pulse.
      for (let sub = 0; sub < 2; sub++) {
        const penetration = this.hx - this.stringDisp * STRING_TO_METRES;
        let force = 0;
        if (penetration > 0 && !this.escaped) {
          this.contact = true;
          force = this.stiffness * Math.pow(penetration, this.power);
        } else if (this.contact && penetration <= 0) {
          this.escaped = true;
        }
        this.hv -= (force / this.mass) * dt;
        this.hx += this.hv * dt;
        forceAcc += force;
      }
      const force = forceAcc * 0.5;

      // Excitation is shared by all three strings; their banks return the
      // displacement at the strike point (mode-shape weighted).
      const hammerNoise = this.noiseRng.bipolar() * this.hammerNoiseGain * Math.min(1, Math.abs(force) * 6000);
      const excite = force * EXCITE_GAIN + hammerNoise;
      let disp = 0;
      for (let s = 0; s < STRINGS; s++) {
        disp += this.banks[s].process(excite) + this.promptBanks[s].process(excite);
      }
      disp /= STRINGS;
      this.stringDisp = disp;

      // Longitudinal coupling is quadratic in hammer force: only hard,
      // energetic strikes produce the metallic phantom partials.
      const longDrive = force * force * LONG_COUPLE;
      const longitudinal = this.longBank.process(longDrive);

      let sample = disp * 1.0 + longitudinal * 0.28 + hammerNoise * 0.3;

      // DC / rumble cleanup and a gentle safety limiter per voice.
      const hp = sample - this.dcPrev + 0.9992 * this.dcBlockL;
      this.dcPrev = sample;
      this.dcBlockL = hp;
      sample = hp * this.gain;
      // Amp envelope: exponential (dB-linear) VCA, not a linear fade.
      sample *= amp;

      if (Math.abs(sample) > this.peak) this.peak = Math.abs(sample);
      this.peak *= 0.99995;

      outL[i] += sample * left;
      outR[i] += sample * right;
      this.samples++;
    }
  }
}

export class PianoEngine extends BaseEngine {
  public readonly id = 'piano' as const;
  public readonly maxVoices = 14;
  public readonly label = 'Acoustic Piano';

  private sympathetic = new ModalBank(24);
  private symFreqs = new Float32Array(24);
  private symT60 = new Float32Array(24);
  private symWeights = new Float32Array(24);
  private symIdx = 0;

  private duplex = new ModalBank(6);
  private duplexFreqs = new Float32Array(6);
  private duplexT60 = new Float32Array(6);

  private board = new ModalBank(6);
  private boardFreqs = new Float32Array(6);
  private boardT60 = new Float32Array(6);

  private lidFilter = new Biquad();
  private warmthShelf = new Biquad();
  private early: DelayLine;
  private stereoDelay: DelayLine;
  private earlyGain = 0.16;
  private roomGain = 0.12;
  private postReady = false;
  private readonly analog: AnalogMaster;

  constructor(sampleRate: number) {
    super();
    this.analog = new AnalogMaster(sampleRate);
    this.early = new DelayLine(Math.ceil(sampleRate * 0.12));
    this.stereoDelay = new DelayLine(Math.ceil(sampleRate * 0.01));
    this.setSampleRate(sampleRate);
  }

  protected onSampleRateChanged(): void {
    this.analog.prepare(this.sampleRate);
    this.configureAnalog();
    this.initBanks();
  }

  /** Mic preamp + console/tape path for an acoustic instrument. */
  private configureAnalog(): void {
    const warmth = norm01(this.p('piano.soundboard_warmth', 72), 0, 100);
    this.analog.configure({
      drive: 0.12 + 0.26 * (1 - warmth),
      noiseFloorDb: -104,
      humDb: -116,
      humHz: 60,
      dcCutHz: 6,
      hfCutHz: 18500,
      mechanical: true,
      trim: 1.06,
    });
  }

  private initBanks(): void {
    const sr = this.sampleRate;
    // Soundboard wood modes: broad, low-Q coloration.
    const boardSpec: Array<[number, number, number]> = [
      [62, 1.1, 0.5],
      [104, 0.8, 0.34],
      [168, 0.55, 0.24],
      [263, 0.4, 0.09],
      [402, 0.28, 0.11],
      [615, 0.2, 0.07],
    ];
    boardSpec.forEach(([f, t, g], i) => {
      this.boardFreqs[i] = f;
      this.boardT60[i] = t;
      this.board.setModePeak(i, f, t, g, sr);
    });

    // Duplex scale / un-struck string segments behind the bridge: a diffuse
    // high-frequency halo, separate from the played strings.
    const duplexSpec: Array<[number, number]> = [
      [1840, 2.4],
      [2560, 2.0],
      [3380, 1.7],
      [4480, 1.35],
      [5860, 1.05],
      [7620, 0.8],
    ];
    duplexSpec.forEach(([f, t], i) => {
      this.duplexFreqs[i] = f;
      this.duplexT60[i] = t;
      this.duplex.setModePeak(i, f, t, 0.055 / (1 + i * 0.35), sr);
    });

    for (let i = 0; i < 24; i++) {
      this.symFreqs[i] = 110 * (i + 1);
      this.symT60[i] = 6;
      this.symWeights[i] = 0;
      this.sympathetic.setModePeak(i, this.symFreqs[i], 6, 0, sr);
    }

    this.lidFilter.reset();
    this.warmthShelf.reset();
    this.early.reset();
    this.stereoDelay.reset();
    this.postReady = true;
  }

  public setParams(params: ParamMap): void {
    super.setParams(params);
    const lid = clamp(this.p('piano.lid_angle', 48) / 60, 0, 1);
    const warmth = clamp(this.p('piano.soundboard_warmth', 72) / 100, 0, 1);
    this.lidFilter.lowpass(2200 + lid * 12500, 0.707, this.sampleRate);
    this.warmthShelf.highShelf(1800, -1.5 + warmth * 4.5, this.sampleRate);
    const closeY = clamp(this.p('piano.mic_close_y', 0.85), 0.2, 2.5);
    this.earlyGain = 0.1 + clamp(closeY / 2.5, 0, 1) * 0.16;
    const roomY = clamp(this.p('piano.mic_room_y', 2.4), 1, 4.5);
    this.roomGain = 0.06 + (roomY / 4.5) * 0.2;
    this.configureAnalog();
  }

  protected onParamsChanged(_params: ParamMap): void {}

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
    if (active.length >= this.maxVoices) {
      const idx = pickVoiceToSteal(active);
      active[idx].kill();
    }
    const voice = new PianoVoice(this.sampleRate, event);
    this.voices.push(voice);
    this.voices = this.voices.filter((v) => v.isActive());

    // Sympathetic coupling: while the pedal is down, unplayed strings in the
    // same harmonic field are tuned to the new note and start listening.
    const symAmount = clamp(this.p('piano.sympathetic_res', 64) / 100, 0, 1);
    if (symAmount > 0.001) {
      const partials = [1, 2.003, 3.002, 4.01];
      for (let k = 0; k < partials.length; k++) {
        const idx = this.symIdx++ % 24;
        const f = Math.min(event.frequency * partials[k], this.sampleRate * 0.42);
        this.symFreqs[idx] = f;
        this.symT60[idx] = 4.5 + (1 - k / partials.length) * 5;
        this.symWeights[idx] = 0.2 * symAmount * (1 / (1 + k));
        this.sympathetic.setModePeak(idx, f, this.symT60[idx], this.symWeights[idx], this.sampleRate);
      }
    }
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
    const busL = this.busL;
    const busR = this.busR;

    this.voices = this.voices.filter((v) => v.isActive());
    const rail = this.analog.tickRail(count);
    for (const v of this.voices) v.render(busL, busR, count, rail);
    this.analog.setDemand(this.voiceDemand());

    if (!this.postReady) this.initBanks();

    const sr = this.sampleRate;
    const symAmt = clamp(this.p('piano.sympathetic_res', 64) / 100, 0, 1);
    const duplexAmt = 0.045 + symAmt * 0.05;
    const boardAmt = clamp(this.p('piano.soundboard_warmth', 72) / 100, 0, 1);
    const lid = clamp(this.p('piano.lid_angle', 48) / 60, 0, 1);

    for (let i = 0; i < count; i++) {
      const mono = (busL[i] + busR[i]) * 0.5;

      // Sympathetic network: undamped strings resonate most strongly while
      // the dampers are lifted, so the pedal gates the coupling.
      const symIn = mono * (0.02 + symAmt * 0.1) * (this.sustainDown ? 1 : 0.3);
      const symOut = this.sympathetic.process(symIn);

      // Duplex-scale halo behind the bridge.
      const duplexOut = this.duplex.process(mono * duplexAmt);

      // Soundboard: parallel wood modes then the radiation filter.
      const boardOut = this.board.process(mono * (0.2 + boardAmt * 0.32));
      let s = mono * 1.08 + boardOut * 0.92 + symOut * 0.5 + duplexOut * (0.45 + lid * 0.85);

      s = this.lidFilter.process(s);
      s = this.warmthShelf.process(s);

      if (this.measurementMode) {
        outL[i] += s;
        outR[i] += s;
      } else {
        // Close + room mic blend: early reflections give the instrument depth.
        const earlyTap = this.early.readCubic(sr * 0.021);
        this.early.write(s);
        const wide = this.stereoDelay.readCubic(sr * 0.0016);
        this.stereoDelay.write(s);

        const roomIn = earlyTap + wide * 0.4;
        outL[i] += s * 0.94 + roomIn * this.earlyGain;
        outR[i] += s * 0.9 + earlyTap * this.earlyGain * 0.85 + wide * this.roomGain;
      }
    }

    // Mic preamp, coupling caps, hum and hiss: the last stage before the host.
    if (!this.measurementMode) this.analog.processBlock(outL, outR, count);
  }
}
