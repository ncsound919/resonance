import { MidiMapping } from './types';

type ParamListener = (paramId: string, value: number) => void;

class JuceBridge {
  private paramListeners = new Set<ParamListener>();
  private midiMappings: MidiMapping[] = [];
  private armedParamId: string | null = null;
  private midiLearnListeners = new Set<(armed: string | null, mappings: MidiMapping[]) => void>();

  constructor() {
    this.initWebMidi();
    this.initJuceRelayListener();
  }

  private initJuceRelayListener(): void {
    if (typeof window === 'undefined') return;
    const juce = (window as unknown as {
      __JUCE__?: {
        backend?: {
          addEventListener?: (name: string, cb: (payload: { id: string; value: number }) => void) => void;
        };
      };
    }).__JUCE__;

    if (juce?.backend?.addEventListener) {
      juce.backend.addEventListener('paramUpdate', (payload) => {
        if (payload && typeof payload.id === 'string' && typeof payload.value === 'number') {
          for (const cb of this.paramListeners) {
            cb(payload.id, payload.value);
          }
        }
      });
    }
  }

  private initWebMidi(): void {
    if (typeof navigator === 'undefined' || !('requestMIDIAccess' in navigator)) return;
    try {
      (navigator as Navigator & { requestMIDIAccess: () => Promise<MIDIAccess> })
        .requestMIDIAccess()
        .then((access) => {
          for (const input of access.inputs.values()) {
            input.onmidimessage = (msg) => this.handleMidiMessage(msg);
          }
        })
        .catch(() => {
          // Web MIDI optional in restricted sandbox
        });
    } catch {
      // Ignore unavailable MIDI
    }
  }

  private handleMidiMessage(msg: MIDIMessageEvent): void {
    if (!msg.data || msg.data.length < 3) return;
    const status = msg.data[0] & 0xf0;
    const data1 = msg.data[1];
    const data2 = msg.data[2];
    if (status === 0xb0) {
      // Control Change
      this.simulateMidiCC(data1, data2);
    }
  }

  public setParameter(paramId: string, value: number): void {
    const juce = (window as unknown as {
      __JUCE__?: {
        backend?: {
          emitEvent?: (name: string, payload: unknown) => void;
        };
      };
    }).__JUCE__;

    if (juce?.backend?.emitEvent) {
      juce.backend.emitEvent('setParameter', { id: paramId, value });
    }
  }

  public sendNoteEvent(type: 'noteOn' | 'noteOff', note: number, velocity: number): void {
    const juce = (window as unknown as {
      __JUCE__?: {
        backend?: {
          emitEvent?: (name: string, payload: unknown) => void;
        };
      };
    }).__JUCE__;

    if (juce?.backend?.emitEvent) {
      juce.backend.emitEvent(type, { note, velocity });
    }
  }

  public subscribeParamUpdates(cb: ParamListener): () => void {
    this.paramListeners.add(cb);
    return () => this.paramListeners.delete(cb);
  }

  public armMidiLearn(paramId: string | null): void {
    this.armedParamId = paramId;
    this.notifyMidiLearn();
  }

  public getArmedParamId(): string | null {
    return this.armedParamId;
  }

  public getMidiMappings(): MidiMapping[] {
    return this.midiMappings;
  }

  public bindMidiCC(cc: number, paramId: string): void {
    this.midiMappings = [...this.midiMappings.filter((m) => m.cc !== cc && m.paramId !== paramId), { cc, paramId }];
    this.armedParamId = null;
    this.notifyMidiLearn();
  }

  public clearMidiBinding(paramId: string): void {
    this.midiMappings = this.midiMappings.filter((m) => m.paramId !== paramId);
    this.notifyMidiLearn();
  }

  public simulateMidiCC(cc: number, rawValue0to127: number): void {
    if (this.armedParamId) {
      this.bindMidiCC(cc, this.armedParamId);
      return;
    }
    const mapping = this.midiMappings.find((m) => m.cc === cc);
    if (mapping) {
      const normalized = rawValue0to127 / 127;
      for (const cb of this.paramListeners) {
        cb(mapping.paramId, normalized);
      }
    }
  }

  public subscribeMidiLearn(cb: (armed: string | null, mappings: MidiMapping[]) => void): () => void {
    this.midiLearnListeners.add(cb);
    return () => this.midiLearnListeners.delete(cb);
  }

  private notifyMidiLearn(): void {
    for (const cb of this.midiLearnListeners) {
      cb(this.armedParamId, this.midiMappings);
    }
  }
}

export const juceBridge = new JuceBridge();
