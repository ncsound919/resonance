import {
  BellFamily,
  BellMallet,
  BellPartial,
  ClavPickupMode,
  ClavToneSwitches,
  InstrumentId,
  TierceMode,
} from '../../bridge/types';

export type ParamMap = Record<string, number>;

export interface EngineExtras {
  bellFamily?: BellFamily;
  bellMallet?: BellMallet;
  tierceMode?: TierceMode;
  bellPartials?: BellPartial[];
  clavPickupMode?: ClavPickupMode;
  clavToneSwitches?: ClavToneSwitches;
  clavPedals?: { wahOn: boolean; phaserOn: boolean; compOn: boolean };
  /** Disable room/analog coloration and optional FX for objective comparison. */
  measurementMode?: boolean;
}

export interface NoteEvent {
  note: number;
  velocity: number; // 1..127
  frequency: number; // Hz, already includes tune / transpose / bend
  params: ParamMap;
  extras?: EngineExtras;
  /** Normalized strike zone for instruments whose face exposes one. */
  strikeZone?: number;
}

/**
 * A single sounding physical system: hammer + string bank, tine + tonebar,
 * reed + electrode, waveguide string + pickups, or shell + clapper.
 * Voices own their own resonator banks and are never shared between engines.
 */
export interface PhysicalVoice {
  readonly note: number;
  /** Strike velocity 0..1, used by the engine for mechanical noise. */
  readonly strikeVel: number;
  /**
   * @param rail Power-supply rail for this block (1 = nominal). The analog
   *             chain detunes and closes the pickup as the rail sags.
   */
  render(outL: Float32Array, outR: Float32Array, count: number, rail?: number): void;
  noteOff(): void;
  /** Immediate silence (engine reset / panic). */
  kill(): void;
  dampNow(): void;
  isActive(): boolean;
  energy(): number;
  ageSec(): number;
  /** Envelope CV 0..1, this voice's share of the shared supply load. */
  envelopeLevel(): number;
  setParams(params: ParamMap): void;
}

/**
 * Engine instance interface. The host owns one of each and only ever renders
 * the active one, so per-engine post chains (soundboard vs amp/cab vs belfry)
 * never bleed into each other.
 */
export interface PhysicsEngine {
  readonly id: InstrumentId;
  readonly maxVoices: number;
  readonly label: string;

  setSampleRate(sampleRate: number): void;
  setParams(params: ParamMap): void;
  setPitchBend(semitones: number): void;
  setSustain(down: boolean): void;
  setMeasurementMode(enabled: boolean): void;
  noteOn(event: NoteEvent): void;
  noteOff(note: number): void;
  allNotesOff(): void;
  render(outL: Float32Array, outR: Float32Array, count: number): void;
  activeVoices(): number;
}

/** Shared bookkeeping for the five engines: params, sustain, voice budget. */
export abstract class BaseEngine implements PhysicsEngine {
  public abstract readonly id: InstrumentId;
  public abstract readonly maxVoices: number;
  public abstract readonly label: string;

  protected sampleRate = 48000;
  protected params: ParamMap = {};
  protected sustainDown = false;
  protected pitchBend = 0;
  protected measurementMode = false;
  protected voices: PhysicalVoice[] = [];
  /** Voices whose key is up but whose damper is still held by the pedal. */
  protected pedalSustained = new Set<PhysicalVoice>();
  protected busL = new Float32Array(128);
  protected busR = new Float32Array(128);

  public setSampleRate(sampleRate: number): void {
    this.sampleRate = sampleRate;
    this.onSampleRateChanged();
  }

  protected abstract onSampleRateChanged(): void;

  public setParams(params: ParamMap): void {
    this.params = params;
    for (const v of this.voices) v.setParams(params);
    this.onParamsChanged(params);
  }

  protected onParamsChanged(_params: ParamMap): void {}

  public setPitchBend(semitones: number): void {
    this.pitchBend = semitones;
  }

  public setMeasurementMode(enabled: boolean): void {
    this.measurementMode = enabled;
  }

  public setSustain(down: boolean): void {
    if (this.sustainDown === down) return;
    this.sustainDown = down;
    if (!down) {
      for (const v of this.pedalSustained) v.noteOff();
      this.pedalSustained.clear();
    }
  }

  public abstract noteOn(event: NoteEvent): void;
  public abstract noteOff(note: number): void;

  public allNotesOff(): void {
    for (const v of this.voices) v.kill();
    this.voices.length = 0;
    this.pedalSustained.clear();
  }

  public activeVoices(): number {
    let n = 0;
    for (const v of this.voices) if (v.isActive()) n++;
    return n;
  }

  protected p(id: string, fallback: number): number {
    const v = this.params[id];
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  }

  /**
   * Total program current for the shared power supply: one voice at full
   * envelope draws 0.26 units, so a full chord sags the rail slightly and the
   * rail recovers when the chord is released.
   */
  protected voiceDemand(): number {
    let d = 0;
    for (let i = 0; i < this.voices.length; i++) d += this.voices[i].envelopeLevel() * 0.26;
    return d;
  }

  protected ensureBus(count: number): void {
    if (this.busL.length < count) {
      this.busL = new Float32Array(count);
      this.busR = new Float32Array(count);
    }
  }

  protected clearBus(count: number): void {
    this.ensureBus(count);
    this.busL.fill(0, 0, count);
    this.busR.fill(0, 0, count);
  }

  public abstract render(outL: Float32Array, outR: Float32Array, count: number): void;
}
