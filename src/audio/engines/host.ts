/**
 * Engine host: one framework, five independently tuned engines.
 *
 * The host owns exactly one instance per instrument. Only the active engine
 * renders, so a Rhodes cabinet can never colour a piano soundboard and the
 * belfry tail never leaks into the Clavinet. Voice budgets and stealing live
 * inside each engine.
 */
import { InstrumentId } from '../../bridge/types';
import { EngineExtras, NoteEvent, ParamMap, PhysicsEngine } from './types';
import { PianoEngine } from './piano';
import { RhodesEngine } from './rhodes';
import { WurlitzerEngine } from './wurlitzer';
import { ClavinetEngine } from './clavinet';
import { BellsEngine } from './bells';
import { clamp, midiToFreq, softLimit } from '../dsp/primitives';

export interface HostEventOptions {
  strikeZone?: number;
}

export class EngineHost {
  private sampleRate: number;
  private engines: Record<InstrumentId, PhysicsEngine>;
  private active: InstrumentId = 'piano';
  private params: ParamMap = {};
  private extras: EngineExtras = {};
  private sustainDown = false;
  private bendSemitones = 0;
  private transposeSemitones = 0;
  private tuneCents = 0;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
    this.engines = {
      piano: new PianoEngine(sampleRate),
      rhodes: new RhodesEngine(sampleRate),
      wurlitzer: new WurlitzerEngine(sampleRate),
      clavinet: new ClavinetEngine(sampleRate),
      bells: new BellsEngine(sampleRate),
    };
  }

  public setSampleRate(sampleRate: number): void {
    if (this.sampleRate === sampleRate) return;
    this.sampleRate = sampleRate;
    for (const id of Object.keys(this.engines) as InstrumentId[]) {
      this.engines[id].setSampleRate(sampleRate);
    }
  }

  public getEngine(id: InstrumentId): PhysicsEngine {
    return this.engines[id];
  }

  public setInstrument(id: InstrumentId): void {
    if (this.active === id) return;
    this.engines[this.active].allNotesOff();
    this.active = id;
  }

  public get instrument(): InstrumentId {
    return this.active;
  }

  public setParams(params: ParamMap, extras?: EngineExtras): void {
    this.params = params;
    if (extras) this.extras = extras;
    for (const id of Object.keys(this.engines) as InstrumentId[]) {
      this.engines[id].setParams(params);
    }
    const clav = this.engines.clavinet as ClavinetEngine;
    if (extras?.clavToneSwitches) clav.setToneSwitches(extras.clavToneSwitches);
    if (extras?.clavPedals) clav.setPedals(extras.clavPedals);
  }

  public setSustain(down: boolean): void {
    this.sustainDown = down;
    for (const id of Object.keys(this.engines) as InstrumentId[]) {
      this.engines[id].setSustain(down);
    }
  }

  public setPitchBend(semitones: number): void {
    this.bendSemitones = semitones;
    for (const id of Object.keys(this.engines) as InstrumentId[]) {
      this.engines[id].setPitchBend(semitones);
    }
  }

  public setTuning(transposeSemitones: number, tuneCents: number): void {
    this.transposeSemitones = transposeSemitones;
    this.tuneCents = tuneCents;
  }

  public setMeasurementMode(enabled: boolean): void {
    this.extras = { ...this.extras, measurementMode: enabled };
    for (const id of Object.keys(this.engines) as InstrumentId[]) {
      this.engines[id].setMeasurementMode(enabled);
    }
  }

  public noteOn(note: number, velocity: number, options?: HostEventOptions): void {
    const engine = this.engines[this.active];
    const detune =
      this.transposeSemitones + this.bendSemitones + this.tuneCents / 100;
    const event: NoteEvent = {
      note,
      velocity: clamp(Math.round(velocity), 1, 127),
      frequency: midiToFreq(note) * Math.pow(2, detune / 12),
      params: this.params,
      extras: this.extras,
      strikeZone: options?.strikeZone,
    };
    engine.noteOn(event);
  }

  public noteOff(note: number): void {
    this.engines[this.active].noteOff(note);
  }

  public allNotesOff(): void {
    for (const id of Object.keys(this.engines) as InstrumentId[]) {
      this.engines[id].allNotesOff();
    }
  }

  public render(outL: Float32Array, outR: Float32Array, count: number): void {
    outL.fill(0, 0, count);
    outR.fill(0, 0, count);
    this.engines[this.active].render(outL, outR, count);
    // Single master safety stage after the per-engine buses.
    for (let i = 0; i < count; i++) {
      outL[i] = softLimit(outL[i] * 0.9);
      outR[i] = softLimit(outR[i] * 0.9);
    }
  }
}
