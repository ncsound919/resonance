/**
 * AudioWorklet entry point for the Resonance physical-modeling framework.
 *
 * All DSP lives here (in the audio thread); the UI only sends note events,
 * parameter maps and engine selections over the message port.
 */
import { EngineHost } from '../engines/host';
import { EngineExtras, ParamMap } from '../engines/types';
import { InstrumentId } from '../../bridge/types';

declare const sampleRate: number;

declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

declare function registerProcessor(
  name: string,
  processorCtor: new () => AudioWorkletProcessor
): void;

interface NoteOnMessage {
  type: 'noteOn';
  note: number;
  velocity: number;
  strikeZone?: number;
  params?: ParamMap;
  extras?: EngineExtras;
  instrument?: InstrumentId;
}

interface NoteOffMessage {
  type: 'noteOff';
  note: number;
}

type WorkletMessage =
  | NoteOnMessage
  | NoteOffMessage
  | { type: 'sustain'; down: boolean }
  | { type: 'bend'; semitones: number }
  | { type: 'tuning'; transpose: number; cents: number }
  | { type: 'params'; params: ParamMap; extras?: EngineExtras }
  | { type: 'instrument'; instrument: InstrumentId }
  | { type: 'allNotesOff' };

class ResonanceProcessor extends AudioWorkletProcessor {
  private host: EngineHost;
  private params: ParamMap = {};

  constructor() {
    super();
    this.host = new EngineHost(sampleRate);
    this.port.onmessage = (event: MessageEvent) => {
      this.handle(event.data as WorkletMessage);
    };
    this.port.postMessage({ type: 'ready', sampleRate });
  }

  private handle(msg: WorkletMessage): void {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'noteOn':
        if (msg.params) {
          this.params = msg.params;
          this.host.setParams(this.params, msg.extras);
        }
        if (msg.instrument) this.host.setInstrument(msg.instrument);
        this.host.noteOn(msg.note, msg.velocity, { strikeZone: msg.strikeZone });
        break;
      case 'noteOff':
        this.host.noteOff(msg.note);
        break;
      case 'sustain':
        this.host.setSustain(msg.down);
        break;
      case 'bend':
        this.host.setPitchBend(msg.semitones);
        break;
      case 'tuning':
        this.host.setTuning(msg.transpose, msg.cents);
        break;
      case 'params':
        this.params = msg.params;
        this.host.setParams(this.params, msg.extras);
        break;
      case 'instrument':
        this.host.setInstrument(msg.instrument);
        break;
      case 'allNotesOff':
        this.host.allNotesOff();
        break;
      default:
        break;
    }
  }

  public process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const left = output[0];
    const count = left.length;

    if (output.length > 1) {
      const right = output[1];
      this.host.render(left, right, count);
    } else {
      const scratch = new Float32Array(count);
      this.host.render(left, scratch, count);
      for (let i = 0; i < count; i++) left[i] += scratch[i];
    }
    return true;
  }
}

registerProcessor('resonance-dsp', ResonanceProcessor);
