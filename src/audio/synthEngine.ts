import workletUrl from './worklet/resonanceProcessor.ts?worker&url';
import {
  BellFamily,
  BellMallet,
  BellPartial,
  ClavPickupMode,
  ClavToneSwitches,
  InstrumentId,
  TierceMode,
} from '../bridge/types';
import { EngineExtras } from './engines/types';

interface VoiceExtras {
  bellFamily?: BellFamily;
  bellMallet?: BellMallet;
  tierceMode?: TierceMode;
  bellPartials?: BellPartial[];
  clavPickupMode?: ClavPickupMode;
  clavToneSwitches?: ClavToneSwitches;
  clavPedals?: { wahOn: boolean; phaserOn: boolean; compOn: boolean };
}

type QueuedEvent =
  | { kind: 'noteOn'; instrument: InstrumentId; note: number; velocity: number; params: Record<string, number>; extras?: VoiceExtras }
  | { kind: 'noteOff'; instrument: InstrumentId; note: number };

/**
 * Browser side of the physical-modeling framework. This class owns the
 * AudioContext and ships note/parameter events to the DSP worklet; the five
 * engines themselves live on the audio thread.
 */
class SynthEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private splitter: ChannelSplitterNode | null = null;
  private node: AudioWorkletNode | null = null;
  private initStarted = false;
  private ready = false;
  private queue: QueuedEvent[] = [];
  private enabled = true;
  private sustainDown = false;
  private activeInstrument: InstrumentId = 'piano';
  private lastParams: Record<string, number> = {};
  private lastExtras: VoiceExtras | undefined;
  private bendSemitones = 0;
  private masterTransposeSt = 0;
  private masterTuneCents = 0;
  private failed = false;

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.34;

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 12;
      compressor.ratio.value = 4;

      this.splitter = this.ctx.createChannelSplitter(2);
      this.analyserL = this.ctx.createAnalyser();
      this.analyserR = this.ctx.createAnalyser();
      this.analyserL.fftSize = 256;
      this.analyserR.fftSize = 256;

      this.masterGain.connect(compressor);
      compressor.connect(this.ctx.destination);
      compressor.connect(this.splitter);
      this.splitter.connect(this.analyserL, 0);
      this.splitter.connect(this.analyserR, 1);
    }

    if (!this.initStarted) {
      this.initStarted = true;
      void this.startWorklet(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private async startWorklet(ctx: AudioContext): Promise<void> {
    try {
      await ctx.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(ctx, 'resonance-dsp', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      node.connect(this.masterGain!);
      this.node = node;
      this.ready = true;
      // Push the current state, then replay anything played while loading.
      this.post({ type: 'instrument', instrument: this.activeInstrument });
      this.post({ type: 'params', params: this.lastParams, extras: this.lastExtras });
      this.post({ type: 'tuning', transpose: this.masterTransposeSt, cents: this.masterTuneCents });
      this.post({ type: 'bend', semitones: this.bendSemitones });
      this.post({ type: 'sustain', down: this.sustainDown });
      for (const evt of this.queue) {
        if (evt.kind === 'noteOn') this.sendNoteOn(evt);
      }
      this.queue = [];
    } catch (err) {
      this.failed = true;
      console.error('[Resonance] DSP worklet failed to load:', err);
    }
  }

  private post(message: Record<string, unknown>): void {
    if (this.node) this.node.port.postMessage(message);
  }

  private sendNoteOn(evt: Extract<QueuedEvent, { kind: 'noteOn' }>): void {
    this.post({
      type: 'noteOn',
      note: evt.note,
      velocity: evt.velocity,
      params: evt.params,
      extras: evt.extras,
      instrument: evt.instrument,
    });
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.allNotesOff();
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
      }
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(0.34, this.ctx.currentTime, 0.01);
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public hasStarted(): boolean {
    return this.ready;
  }

  public startupFailed(): boolean {
    return this.failed;
  }

  public setSustain(down: boolean): void {
    this.sustainDown = down;
    this.post({ type: 'sustain', down });
  }

  public setPitchBend(semitones: number): void {
    this.bendSemitones = semitones;
    this.post({ type: 'bend', semitones });
  }

  public setMasterTuning(transposeSt: number, tuneCents: number): void {
    this.masterTransposeSt = transposeSt;
    this.masterTuneCents = tuneCents;
    this.post({ type: 'tuning', transpose: transposeSt, cents: tuneCents });
  }

  /** Live parameter/extras sync so sweeps (tremolo, wah, pickup mode) are audible. */
  public syncParams(params: Record<string, number>, extras?: VoiceExtras): void {
    this.lastParams = params;
    if (extras) this.lastExtras = extras;
    if (!this.node) return;
    this.post({ type: 'params', params, extras: this.lastExtras });
  }

  public getWaveformAndLevels(outScope: Float32Array): { l: number; r: number } {
    if (!this.analyserL || !this.analyserR || !this.ctx || this.ctx.state !== 'running') {
      return { l: 0, r: 0 };
    }
    const bufL = new Float32Array(this.analyserL.fftSize);
    const bufR = new Float32Array(this.analyserR.fftSize);
    this.analyserL.getFloatTimeDomainData(bufL);
    this.analyserR.getFloatTimeDomainData(bufR);

    let peakL = 0;
    let peakR = 0;
    const step = Math.max(1, Math.floor(bufL.length / outScope.length));
    for (let i = 0; i < outScope.length; i++) {
      const idx = Math.min(bufL.length - 1, i * step);
      const l = bufL[idx];
      const r = bufR[idx];
      outScope[i] = (l + r) * 0.5;
      if (Math.abs(l) > peakL) peakL = Math.abs(l);
      if (Math.abs(r) > peakR) peakR = Math.abs(r);
    }
    return { l: Math.min(1, peakL * 2.2), r: Math.min(1, peakR * 2.2) };
  }

  public noteOn(
    instrument: InstrumentId,
    note: number,
    velocity: number,
    params: Record<string, number>,
    extras?: VoiceExtras
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.activeInstrument = instrument;
    this.lastParams = params;
    this.lastExtras = extras;

    const evt: QueuedEvent = { kind: 'noteOn', instrument, note, velocity, params, extras };
    if (!this.ready) {
      // Keep a short pre-roll so the very first key press is not lost while
      // the worklet module is being fetched.
      if (this.queue.length < 32) this.queue.push(evt);
      return;
    }
    this.sendNoteOn(evt);
  }

  public noteOff(instrument: InstrumentId, note: number, _params: Record<string, number>): void {
    this.activeInstrument = instrument;
    if (!this.ready) {
      this.queue = this.queue.filter((e) => !(e.kind === 'noteOn' && e.note === note));
      return;
    }
    this.post({ type: 'noteOff', note });
  }

  public allNotesOff(): void {
    this.queue = [];
    this.post({ type: 'allNotesOff' });
  }
}

export const synthEngine = new SynthEngine();
