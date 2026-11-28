/**
 * Engine 5 — Bells.
 *
 * Signal path: clapper impulse sequence -> inharmonic modal bank whose modes
 * are doubled with a few cents of asymmetry -> belfry radiation bus.
 *
 * Bells are struck metal shells, not strings: the mode table is explicit per
 * bell family, every mode is a detuned pair (doublet), and the long, dark
 * tower tail lives in a dedicated per-engine reverb.
 */
import { BellFamily, BellMallet } from '../../bridge/types';
import { BaseEngine, NoteEvent, ParamMap, PhysicalVoice } from './types';
import {
  Biquad,
  FdnReverb,
  ModalBank,
  clamp,
  dbToGain,
  midiToFreq,
  pickVoiceToSteal,
} from '../dsp/primitives';
import { AnalogMaster, VoiceAnalog, norm01 } from './analog';

interface BellMode {
  ratio: number;
  levelDb: number;
  decay: number;
  name: string;
}

interface BellTable {
  modes: BellMode[];
  /** Fraction of the bell profile where the clapper lands. */
  strikeBias: number;
}

function table(modes: Array<[number, number, number, string]>): BellTable {
  return {
    modes: modes.map(([ratio, levelDb, decay, name]) => ({ ratio, levelDb, decay, name })),
    strikeBias: 0.1,
  };
}

const BELL_TABLES: Record<BellFamily, BellTable> = {
  church: table([
    [0.5, -2, 15, 'Hum'],
    [1.0, 0, 12, 'Prime'],
    [1.189, -3.5, 8.5, 'Tierce'],
    [1.498, -6, 6.5, 'Quint'],
    [2.0, -1.5, 5.2, 'Nominal'],
    [2.514, -9.5, 4.0, 'Deciem'],
    [3.01, -12, 3.2, 'Double Nominal'],
    [4.04, -15.5, 2.4, 'Crown'],
    [5.11, -18, 1.9, 'Upper 1'],
    [6.24, -20, 1.5, 'Upper 2'],
    [7.46, -22, 1.2, 'Upper 3'],
    [8.91, -24, 1.0, 'Upper 4'],
  ]),
  carillon: table([
    [0.5, -3, 11, 'Hum'],
    [1.0, 0, 9, 'Prime'],
    [1.183, -4, 7, 'Tierce'],
    [1.506, -7, 5.5, 'Quint'],
    [2.0, -1, 4.4, 'Nominal'],
    [2.98, -11, 3.0, 'Double Nominal'],
    [4.1, -14, 2.2, 'Crown'],
    [6.1, -18, 1.4, 'Upper'],
  ]),
  tubular: table([
    [1.0, 0, 9.5, 'Strike'],
    [2.0, -2.5, 7.4, 'Tube 2nd'],
    [2.98, -5, 5.6, 'Tube 3rd'],
    [4.02, -8, 4.2, 'Tube 4th'],
    [5.42, -11, 3.0, 'Tube 5th'],
    [6.83, -14, 2.2, 'Tube 6th'],
    [8.41, -18, 1.6, 'Tube 7th'],
  ]),
  glock: table([
    [1.0, 0, 3.4, 'Bar 1'],
    [2.76, -4, 2.1, 'Bar 2'],
    [5.4, -9, 1.2, 'Bar 3'],
    [8.93, -14, 0.8, 'Bar 4'],
    [13.3, -19, 0.5, 'Bar 5'],
  ]),
  steelpan: table([
    [1.0, 0, 4.6, 'Fundamental'],
    [2.0, -2, 3.4, 'Octave'],
    [3.0, -5, 2.5, 'Octave + 5th'],
    [4.0, -7.5, 1.9, 'Double Octave'],
    [5.18, -12, 1.3, 'Rim'],
    [6.4, -16, 1.0, 'Skirt'],
  ]),
  tropical: table([
    [1.0, 0, 6.8, 'Root'],
    [2.02, -3, 5.4, 'Warm 2nd'],
    [2.5, -4.5, 4.6, 'Island 3rd'],
    [3.0, -6, 3.7, 'Island 5th'],
    [4.8, -8, 2.6, 'Equator'],
    [6.1, -12, 1.9, 'Shimmer'],
  ]),
};

const MALLETS: Record<BellMallet, { contactMs: number; bright: number; level: number }> = {
  iron_clapper: { contactMs: 1.6, bright: 1.0, level: 1.0 },
  hard_rubber: { contactMs: 2.4, bright: 0.9, level: 0.92 },
  soft_yarn: { contactMs: 6.0, bright: 0.55, level: 0.78 },
  rosewood: { contactMs: 2.0, bright: 0.95, level: 0.95 },
  brass_beater: { contactMs: 0.9, bright: 1.15, level: 1.05 },
};

class BellVoice implements PhysicalVoice {
  public readonly note: number;
  public readonly strikeVel: number;
  private readonly sr: number;
  private readonly vel: number;
  private readonly gain: number;
  private readonly pan: number;
  private readonly analog: VoiceAnalog;

  private readonly bank: ModalBank;
  private readonly freqs: Float32Array;
  private readonly t60s: Float32Array;

  private readonly bursts: Array<{ at: number; amp: number }> = [];
  private burstIndex = 0;
  private burstSamples = 0;
  private burstLen: number;
  private elapsed = 0;
  private peak = 0;
  private killed = false;
  private sampleCount = 0;

  constructor(sampleRate: number, event: NoteEvent) {
    const p = event.params;
    const family = event.extras?.bellFamily ?? 'church';
    const mallet = MALLETS[event.extras?.bellMallet ?? 'iron_clapper'] ?? MALLETS.iron_clapper;
    const tierce = event.extras?.tierceMode ?? 'minor';
    const table = BELL_TABLES[family] ?? BELL_TABLES.church;
    this.sr = sampleRate;
    this.note = event.note;
    this.strikeVel = clamp(event.velocity / 127, 0.02, 1);
    this.vel = clamp(event.velocity / 127, 0.02, 1);
    const f0 = event.frequency || midiToFreq(event.note);

    const decayScale = clamp(p['bells.decay_scale'] ?? 7.5, 1, 16) / 7.5;
    const split = clamp(p['bells.shimmer_split'] ?? 4.5, 0, 18);
    const brightness = clamp(p['bells.brightness'] ?? 68, 10, 100) / 100;
    const strikePos = clamp(
      (event.strikeZone ?? (p['bells.strike_pos'] ?? 22) / 100),
      0,
      1
    );
    const clapperMass = clamp(p['bells.clapper_mass'] ?? 18, 2, 60);

    // Alloy brightness is the character control: a darker, older bronze bell
    // is also a less perfectly tuned and more temperature-sensitive one.
    // Bells are struck metal, not an amplified pickup, so there is no pickup
    // loading stage: only the tolerance/drift and the belfry's preamp.
    this.analog = new VoiceAnalog(
      sampleRate,
      this.note,
      0.18 + 0.46 * (1 - brightness),
      1 - brightness,
      0.002,
      0.5
    );

    this.gain = 0.02 * (0.45 + 0.55 * this.vel) * mallet.level * this.analog.levelTrim;
    this.pan =
      clamp((this.note - 60) / 80, -0.5, 0.5) +
      (strikePos - 0.5) * 0.25 +
      this.analog.panTrim;

    // Custom partial editor (face panel) overrides the family table.
    const custom = event.extras?.bellPartials;
    const modes: BellMode[] =
      custom && custom.length > 0
        ? custom.map((m) => ({
            ratio: m.id === 'tierce'
              ? tierce === 'major'
                ? 1.26
                : tierce === 'neutral'
                ? 1.225
                : 1.189
              : m.ratio,
            levelDb: m.levelDb,
            decay: m.decaySec,
            name: m.name,
          }))
        : table.modes;

    const maxModes = 24;
    const count = Math.min(maxModes, modes.length);
    this.bank = new ModalBank(count * 2);
    this.freqs = new Float32Array(count * 2);
    this.t60s = new Float32Array(count * 2);
    // This particular bell was cast a few cents off concert pitch.
    const tunedF0 = f0 * this.analog.tolRatio;

    for (let i = 0; i < count; i++) {
      const m = modes[i];
      const f = Math.min(tunedF0 * m.ratio, sampleRate * 0.45);
      const amp = dbToGain(m.levelDb) * Math.pow(brightness, Math.min(1, m.ratio * 0.35));
      const strikeShape = Math.abs(Math.sin(Math.PI * (strikePos * 0.9 + 0.06) * (i + 1)));
      const weight =
        amp * (0.35 + strikeShape * 0.75) * (1 + (this.analog.brightTrim - 1) * i * 0.2);
      const decay = Math.max(0.15, m.decay * decayScale);
      // Asymmetric mode doublet: a few cents apart, not phase-locked.
      for (let d = 0; d < 2; d++) {
        const cents = split * (d === 0 ? 0.5 : -0.5) * (1 + i * 0.06);
        const idx = i * 2 + d;
        this.freqs[idx] = Math.min(sampleRate * 0.45, f * Math.pow(2, cents / 1200));
        this.t60s[idx] = decay * (d === 0 ? 1 : 0.94);
        this.bank.setMode(idx, this.freqs[idx], this.t60s[idx], weight * (d === 0 ? 0.55 : 0.45), sampleRate);
      }
    }

    // Clapper dynamics: multiple contact bounces, spacing set by mass.
    const contactMs = mallet.contactMs * (0.7 + clapperMass / 100);
    this.burstLen = Math.max(8, Math.round(sampleRate * (contactMs / 1000)));
    const bounceSpacing = Math.max(0.008, 0.035 - clapperMass * 0.00045);
    this.bursts.push({ at: 0, amp: 1 });
    if (this.vel > 0.25) this.bursts.push({ at: bounceSpacing, amp: 0.42 * this.vel });
    if (this.vel > 0.55) this.bursts.push({ at: bounceSpacing * 2.1, amp: 0.18 * this.vel });

    // The belfry's preamp is already on when the clapper lands.
    this.analog.gateOn();
  }

  public setParams(_params: ParamMap): void {}

  public ageSec(): number {
    return this.sampleCount / this.sr;
  }

  public energy(): number {
    return this.bank.energy() * 0.05 + this.peak;
  }

  public isActive(): boolean {
    return (
      !this.killed &&
      (this.peak > 1e-5 || this.ageSec() < 0.2 || this.analog.isSounding())
    );
  }

  public envelopeLevel(): number {
    return this.analog.envelopeLevel();
  }

  public kill(): void {
    this.killed = true;
    this.analog.hardStop();
    this.bank.reset();
    this.peak = 0;
  }

  public noteOff(): void {
    // Hand-struck bells ring to modal decay; no damper. The key contact does
    // not close the amplifier either, so the gate stays open and the shell's
    // own exponential decay is what the listener hears.
  }

  public dampNow(): void {
    this.kill();
  }

  /** Thermal drift / rail sag on the whole inharmonic mode table. */
  private retune(): void {
    this.bank.retunePitch(this.analog.retuneRatio(), this.freqs, this.t60s, 1, this.sr);
  }

  public render(outL: Float32Array, outR: Float32Array, count: number, rail = 1): void {
    const left = Math.sqrt(0.5 * (1 - this.pan));
    const right = Math.sqrt(0.5 * (1 + this.pan));

    this.analog.tickControl(count, rail);
    if (this.analog.consumeRetune()) this.retune();

    for (let i = 0; i < count; i++) {
      const amp = this.analog.nextAmp();
      let excite = 0;

      // A clapper contact is a short raised-cosine force, not a single sample.
      if (this.burstIndex < this.bursts.length) {
        const b = this.bursts[this.burstIndex];
        if (this.elapsed >= b.at * this.sr) {
          const t = this.burstSamples / this.burstLen;
          excite = b.amp * Math.sin(Math.PI * t) * (1 - t * 0.35);
          this.burstSamples++;
          if (this.burstSamples >= this.burstLen) {
            this.burstIndex++;
            this.burstSamples = 0;
          }
        }
      }

      // Modal bank: strike force maps through the mode-shape weights that
      // were baked into the bank at construction.
      let sample = this.bank.process(excite * (0.6 + this.vel * 1.2)) * this.gain;
      // Belfry preamp envelope: dB-linear while the shell rings.
      sample *= amp;

      if (Math.abs(sample) > this.peak) this.peak = Math.abs(sample);
      this.peak *= 0.99998;

      outL[i] += sample * left;
      outR[i] += sample * right;
      this.elapsed++;
      this.sampleCount++;
    }
  }
}

export class BellsEngine extends BaseEngine {
  public readonly id = 'bells' as const;
  public readonly maxVoices = 10;
  public readonly label = 'Bells';

  private space = new FdnReverb(48000);
  private brightness = new Biquad();
  private spaceConfigured = false;
  private family: BellFamily = 'church';
  private readonly analog: AnalogMaster;

  constructor(sampleRate: number) {
    super();
    this.analog = new AnalogMaster(sampleRate);
    this.setSampleRate(sampleRate);
  }

  protected onSampleRateChanged(): void {
    this.space = new FdnReverb(this.sampleRate);
    this.brightness.lowpass(8200, 0.7, this.sampleRate);
    this.spaceConfigured = false;
    this.analog.prepare(this.sampleRate);
    this.configureAnalog();
  }

  /**
   * Belfry chain: distant microphones and a location preamp. No mains hum in
   * a tower, so this is the quietest output stage of the five.
   */
  private configureAnalog(): void {
    const bright = norm01(this.p('bells.brightness', 68), 10, 100);
    this.analog.configure({
      drive: 0.08 + 0.2 * (1 - bright),
      noiseFloorDb: -108,
      humDb: -122,
      humHz: 50,
      dcCutHz: 18,
      hfCutHz: 15000,
      mechanical: false,
      trim: 1.08,
    });
  }

  protected onParamsChanged(_params: ParamMap): void {}

  public setParams(params: ParamMap): void {
    super.setParams(params);
    const dist = clamp(this.p('bells.belfry_distance', 14), 0.5, 85);
    const decay = 2.2 + (dist / 85) * 9;
    const bright = clamp(this.p('bells.brightness', 68), 10, 100) / 100;
    this.space.setSpace(0.02 + (dist / 85) * 0.09, decay, 2200 + bright * 5200);
    this.space.setWet(0.18 + (dist / 85) * 0.42);
    this.brightness.lowpass(2200 + bright * 7200, 0.7, this.sampleRate);
    this.spaceConfigured = true;
    this.configureAnalog();
  }

  public allNotesOff(): void {
    super.allNotesOff();
    this.analog.reset();
  }

  public noteOn(event: NoteEvent): void {
    if (event.extras?.bellFamily) this.family = event.extras.bellFamily;
    const active = this.voices.filter((v) => v.isActive());
    if (active.length >= this.maxVoices) active[pickVoiceToSteal(active)].kill();
    this.voices.push(new BellVoice(this.sampleRate, event));
    this.voices = this.voices.filter((v) => v.isActive());
  }

  public noteOff(_note: number): void {
    // Bells ring out.
  }

  public render(outL: Float32Array, outR: Float32Array, count: number): void {
    this.clearBus(count);
    this.voices = this.voices.filter((v) => v.isActive());
    const rail = this.analog.tickRail(count);
    for (const v of this.voices) v.render(this.busL, this.busR, count, rail);
    this.analog.setDemand(this.voiceDemand());

    if (!this.spaceConfigured) {
      this.space.setSpace(0.035, 7.5, 5200);
      this.space.setWet(0.34);
      this.spaceConfigured = true;
    }

    for (let i = 0; i < count; i++) {
      let s = (this.busL[i] + this.busR[i]) * 0.5;
      s = this.brightness.process(s);
      this.space.process(s);
      outL[i] += this.space.outL * 1.05;
      outR[i] += this.space.outR * 1.05;
    }
    void this.family;

    // Location preamp and the tower's noise floor.
    this.analog.processBlock(outL, outR, count);
  }
}
