import {
  ActiveVoiceSnapshot,
  BellFamily,
  BellPartial,
  ClavPickupMode,
  DspSnapshot,
  InstrumentId,
  TierceMode,
} from './types';
import { synthEngine } from '../audio/synthEngine';

interface SimVoice {
  note: number;
  velocity: number;
  startTime: number;
  releaseTime: number | null;
  damperOpen: boolean;
  phase: number;
}

class DspSnapshotBus {
  private listeners = new Set<(snap: DspSnapshot) => void>();
  private rafId = 0;
  private running = false;
  private visible = true;
  private activeInstrument: InstrumentId = 'piano';
  private simVoices = new Map<number, SimVoice>();
  private params: Record<string, number> = {};
  private sustainDown = false;

  // Extras affecting DSP physics
  private bellFamily: BellFamily = 'church';
  private tierceMode: TierceMode = 'minor';
  private bellPartials: BellPartial[] = [];
  private clavPickupMode: ClavPickupMode = 'A+B';
  private lastBellStrikePos = 0.22;
  private lastBellStrikeTime = 0;
  private lastReleasingNote: number | null = null;
  private lastReleaseTime = 0;
  private inspectedPianoNote = 60;

  private peakHoldL = 0;
  private peakHoldR = 0;
  private juceConnected = false;

  private snapshot: DspSnapshot = {
    timestampMs: 0,
    activeInstrument: 'piano',
    activeVoices: [],
    topModalAmplitudes: new Float32Array(16),
    outputScope: new Float32Array(128),
    masterLevelL: 0,
    masterLevelR: 0,
    peakHoldL: 0,
    peakHoldR: 0,
    piano: {
      bridgeForceMap: new Array(12).fill(0),
      beatRateHz: 0.72,
      sympatheticTotal: 0,
      lastHammerEnergy: 0,
    },
    rhodes: {
      tineDisplacement: 0,
      tonebarDisplacement: 0,
      pickupOutput: 0,
      operatingPoint: 0,
      harmonicBars: [0, 0, 0, 0, 0, 0],
      tremoloPan: 0,
    },
    wurlitzer: {
      reedDisplacement: 0,
      capacitancePf: 24.5,
      nodeVoltages: {
        tp1PickupMv: 0,
        tp2PreampV: 0,
        tp3TremoloV: 0,
        tp4PowerAmpV: 0,
      },
      tremoloLfo: 0.5,
    },
    clavinet: {
      speakingLengthRatio: 0.72,
      releasePitchDropSt: -3.0,
      releasingNote: null,
      wahCutoffHz: 1200,
      phaserPhaseRad: 0,
      compGainReductionDb: 0,
    },
    bells: {
      modeAmplitudes: new Array(8).fill(0),
      lastStrikePos: 0.22,
      strikeRipplePhase: 0,
      reverbTailEnergy: 0,
      clapperAngleRad: 0,
    },
  };

  constructor() {
    this.setupJuceNativeListener();
    this.setupVisibilityListener();
  }

  private setupJuceNativeListener(): void {
    if (typeof window === 'undefined') return;
    const juce = (window as unknown as {
      __JUCE__?: {
        backend?: {
          addEventListener?: (name: string, cb: (payload: unknown) => void) => void;
        };
      };
    }).__JUCE__;

    if (juce?.backend?.addEventListener) {
      this.juceConnected = true;
      juce.backend.addEventListener('dspSnapshot', (payload: unknown) => {
        if (payload && typeof payload === 'object') {
          Object.assign(this.snapshot, payload);
          this.emit();
        }
      });
    }
  }

  private setupVisibilityListener(): void {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => {
      this.visible = document.visibilityState === 'visible';
      if (this.visible && this.listeners.size > 0 && !this.running) {
        this.startLoop();
      } else if (!this.visible && this.running) {
        this.stopLoop();
      }
    });
  }

  public isJuceBackendConnected(): boolean {
    return this.juceConnected;
  }

  public setContext(ctx: {
    activeInstrument: InstrumentId;
    params: Record<string, number>;
    sustainDown: boolean;
    bellFamily: BellFamily;
    tierceMode: TierceMode;
    bellPartials: BellPartial[];
    clavPickupMode: ClavPickupMode;
    inspectedPianoNote: number;
  }): void {
    this.activeInstrument = ctx.activeInstrument;
    this.params = ctx.params;
    this.sustainDown = ctx.sustainDown;
    this.bellFamily = ctx.bellFamily;
    this.tierceMode = ctx.tierceMode;
    this.bellPartials = ctx.bellPartials;
    this.clavPickupMode = ctx.clavPickupMode;
    this.inspectedPianoNote = ctx.inspectedPianoNote;
  }

  public triggerNoteOn(note: number, velocity: number, strikeZoneNorm?: number): void {
    const now = performance.now() / 1000;
    this.simVoices.set(note, {
      note,
      velocity: velocity / 127,
      startTime: now,
      releaseTime: null,
      damperOpen: true,
      phase: 0,
    });
    if (this.activeInstrument === 'bells') {
      this.lastBellStrikeTime = now;
      if (typeof strikeZoneNorm === 'number') {
        this.lastBellStrikePos = strikeZoneNorm;
      } else {
        this.lastBellStrikePos = (this.params['bells.strike_pos'] ?? 22) / 100;
      }
    }
  }

  public triggerNoteOff(note: number): void {
    const now = performance.now() / 1000;
    const v = this.simVoices.get(note);
    if (!v) return;
    if (this.activeInstrument === 'wurlitzer' && note >= 79) {
      // No dampers from G5 upward on Wurlitzer 200A
      return;
    }
    if (this.activeInstrument === 'bells') {
      return;
    }
    if (!this.sustainDown) {
      v.releaseTime = now;
      v.damperOpen = false;
      if (this.activeInstrument === 'clavinet') {
        this.lastReleasingNote = note;
        this.lastReleaseTime = now;
      }
    }
  }

  public subscribe(cb: (snap: DspSnapshot) => void): () => void {
    this.listeners.add(cb);
    if (!this.running && this.visible) {
      this.startLoop();
    }
    return () => {
      this.listeners.delete(cb);
      if (this.listeners.size === 0) {
        this.stopLoop();
      }
    };
  }

  private startLoop(): void {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      if (!this.running || !this.visible) return;
      if (!this.juceConnected) {
        this.stepSimulation();
      }
      this.emit();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private emit(): void {
    for (const cb of this.listeners) {
      cb(this.snapshot);
    }
  }

  private stepSimulation(): void {
    const nowSec = performance.now() / 1000;
    const snap = this.snapshot;
    snap.timestampMs = performance.now();
    snap.activeInstrument = this.activeInstrument;

    // 1. Prune expired voices and compute voice snapshots
    const activeList: ActiveVoiceSnapshot[] = [];
    let totalEnergy = 0;
    let primaryDisplacement = 0;
    let maxVel = 0;

    for (const [note, v] of this.simVoices.entries()) {
      const age = nowSec - v.startTime;
      const maxDecay =
        this.activeInstrument === 'bells'
          ? (this.params['bells.decay_scale'] ?? 7.5)
          : this.activeInstrument === 'clavinet'
          ? 2.2 - ((this.params['clav.mute_bar'] ?? 18) / 100) * 1.4
          : 5.5;

      let env = Math.exp(-age / Math.max(0.3, maxDecay * 0.45));
      if (v.releaseTime !== null && !this.sustainDown) {
        const relAge = nowSec - v.releaseTime;
        const relTau = this.activeInstrument === 'clavinet' ? 0.045 : 0.11;
        env *= Math.exp(-relAge / relTau);
      }

      if (env < 0.004) {
        this.simVoices.delete(note);
        continue;
      }

      const freq = 440 * Math.pow(2, (note - 69) / 12);
      // Visual-rate aliased oscillation coupled to real frequency ratio
      const visOmega = 14 + ((note - 21) / 88) * 32;
      const disp = Math.sin(age * visOmega) * env * v.velocity;
      totalEnergy += env * v.velocity;
      if (v.velocity * env > maxVel) {
        maxVel = v.velocity * env;
        primaryDisplacement = disp;
      }

      const sympathetic =
        this.activeInstrument === 'piano' && this.sustainDown
          ? Math.min(1, ((this.params['piano.sympathetic_res'] ?? 64) / 100) * env * 0.6)
          : 0;

      activeList.push({
        note,
        velocity: v.velocity,
        displacement: disp,
        energy: env * v.velocity,
        ageSec: age,
        damperOpen: v.damperOpen || this.sustainDown,
        sympatheticEnergy: sympathetic,
      });

      // Keep freq referenced cleanly
      void freq;
    }

    snap.activeVoices = activeList;

    // Rhodes vibrato state for the meters: the same law the engine renders
    // (round 6) — a trapezoidal opto LFO at 0.4-9 Hz driving a constant-power
    // pan. Computed here so both the level meters and the pan read-out use it.
    const rhodesRateNorm = Math.max(
      0,
      Math.min(1, ((this.params['rhodes.tremolo_rate'] ?? 4.2) - 0.5) / 11.5)
    );
    const rhodesDepth = Math.max(0, Math.min(1, (this.params['rhodes.tremolo_depth'] ?? 48) / 100));
    const rhodesSwing = rhodesDepth * (Math.PI / 4) * 0.72;
    const rhodesEdge = 0.11;
    const rhodesPhase = (((nowSec * (0.4 + rhodesRateNorm * 8.6)) % 1) + 1) % 1;
    let rhodesLfo: number;
    if (rhodesPhase < rhodesEdge) rhodesLfo = -1 + rhodesPhase / rhodesEdge;
    else if (rhodesPhase < 0.5 - rhodesEdge) rhodesLfo = 1;
    else if (rhodesPhase < 0.5 + rhodesEdge)
      rhodesLfo = 1 - (rhodesPhase - (0.5 - rhodesEdge)) / (2 * rhodesEdge);
    else if (rhodesPhase < 1 - rhodesEdge) rhodesLfo = -1;
    else rhodesLfo = -1 + (rhodesPhase - (1 - rhodesEdge)) / rhodesEdge;

    // 2. Audio analyser fallback or physics waveform synthesis
    const audioLevels = synthEngine.getWaveformAndLevels(snap.outputScope);
    if (audioLevels.l > 0.005 || audioLevels.r > 0.005) {
      snap.masterLevelL = audioLevels.l;
      snap.masterLevelR = audioLevels.r;
    } else {
      const clamped = Math.min(0.96, totalEnergy * 0.45);
      const panNorm = rhodesSwing > 0 ? 1 / Math.cos(Math.PI / 4 - rhodesSwing) : 1;
      const theta = Math.PI / 4 + rhodesSwing * rhodesLfo;
      const panL = this.activeInstrument === 'rhodes' ? panNorm * Math.cos(theta) : 1;
      const panR = this.activeInstrument === 'rhodes' ? panNorm * Math.sin(theta) : 1;
      snap.masterLevelL = Math.max(0, Math.min(1, clamped * panL));
      snap.masterLevelR = Math.max(0, Math.min(1, clamped * panR));

      for (let i = 0; i < snap.outputScope.length; i++) {
        const t = i / snap.outputScope.length;
        snap.outputScope[i] =
          clamped > 0.002
            ? Math.sin(t * Math.PI * 6 + nowSec * 18) * clamped * 0.75 +
              Math.sin(t * Math.PI * 14 + nowSec * 27) * clamped * 0.25
            : 0;
      }
    }

    this.peakHoldL = Math.max(snap.masterLevelL, this.peakHoldL * 0.975);
    this.peakHoldR = Math.max(snap.masterLevelR, this.peakHoldR * 0.975);
    snap.peakHoldL = this.peakHoldL;
    snap.peakHoldR = this.peakHoldR;

    // 3. Modal amplitudes (top 16)
    for (let m = 0; m < 16; m++) {
      const harmonicRollOff = 1 / (1 + m * 0.42);
      const brightness =
        this.activeInstrument === 'piano'
          ? (this.params['piano.hammer_hardness'] ?? 58) / 100
          : this.activeInstrument === 'bells'
          ? (this.params['bells.brightness'] ?? 68) / 100
          : 0.65;
      const val = Math.min(1, totalEnergy * harmonicRollOff * (0.4 + brightness * 0.8));
      snap.topModalAmplitudes[m] = val;
    }

    // 4. Piano telemetry
    const inspectedFreq = 440 * Math.pow(2, (this.inspectedPianoNote - 69) / 12);
    const detuneCents = this.params['piano.unison_detune'] ?? 2.4;
    snap.piano.beatRateHz = Number(
      (inspectedFreq * (Math.pow(2, detuneCents / 1200) - 1)).toFixed(2)
    );
    const bridgeScale = (this.params['piano.soundboard_warmth'] ?? 72) / 100;
    for (let z = 0; z < 12; z++) {
      let zoneForce = 0;
      for (const v of activeList) {
        const noteZone = ((v.note - 21) / 87) * 11;
        const dist = Math.abs(noteZone - z);
        zoneForce += v.energy * Math.exp(-(dist * dist) / 3.2);
      }
      snap.piano.bridgeForceMap[z] = Math.min(1, zoneForce * (0.4 + bridgeScale * 0.7));
    }
    snap.piano.sympatheticTotal = this.sustainDown
      ? Math.min(1, totalEnergy * ((this.params['piano.sympathetic_res'] ?? 64) / 100))
      : 0;
    snap.piano.lastHammerEnergy = maxVel;

    // 5. Rhodes telemetry
    const gap = this.params['rhodes.pickup_gap'] ?? 1.35;
    const sym = this.params['rhodes.pickup_symmetry'] ?? 0.35;
    snap.rhodes.tineDisplacement = primaryDisplacement;
    snap.rhodes.tonebarDisplacement = -primaryDisplacement * 0.38;
    const rawPickup = primaryDisplacement * (2.2 / Math.max(0.4, gap));
    const asymPickup = Math.tanh(rawPickup + sym * 0.32 * rawPickup * rawPickup);
    snap.rhodes.pickupOutput = asymPickup;
    snap.rhodes.operatingPoint = Math.max(-1, Math.min(1, rawPickup * 0.75 + sym * 0.3));
    snap.rhodes.tremoloPan = Math.max(-1, Math.min(1, rhodesSwing * rhodesLfo));
    const barkFactor = Math.max(0.1, (4.5 - gap) / 4.1);
    for (let h = 0; h < 6; h++) {
      const evenBoost = h % 2 === 1 ? Math.abs(sym) * 0.45 : 0;
      snap.rhodes.harmonicBars[h] = Math.min(
        1,
        maxVel * (1 / (1 + h * 0.65)) * (0.35 + barkFactor * 0.75 + evenBoost)
      );
    }

    // 6. Wurlitzer telemetry
    const wGap = this.params['wurli.pickup_distance'] ?? 0.95;
    const wOverlap = (this.params['wurli.comb_alignment'] ?? 78) / 100;
    const wDrive = (this.params['wurli.power_amp_drive'] ?? 7.0) / 18;
    const wTremRate = this.params['wurli.tremolo_rate'] ?? 5.6;
    const wTremDepth = (this.params['wurli.tremolo_depth'] ?? 55) / 100;
    const reedDisp = primaryDisplacement;
    snap.wurlitzer.reedDisplacement = reedDisp;
    // Variable plate capacitance C(x) = C0 * overlap / (d0 - x)
    const baseCap = 22.0 * wOverlap;
    const gapFactor = Math.max(0.25, wGap - reedDisp * 0.28);
    snap.wurlitzer.capacitancePf = Number((baseCap / gapFactor).toFixed(2));
    const tremWave = 0.5 + 0.5 * Math.sin(nowSec * wTremRate * Math.PI * 2) * wTremDepth;
    snap.wurlitzer.tremoloLfo = tremWave;
    snap.wurlitzer.nodeVoltages.tp1PickupMv = Number((Math.abs(reedDisp) * 48 * wOverlap).toFixed(1));
    snap.wurlitzer.nodeVoltages.tp2PreampV = Number((Math.abs(reedDisp) * 2.4 * (1 + wDrive)).toFixed(2));
    snap.wurlitzer.nodeVoltages.tp3TremoloV = Number(
      (snap.wurlitzer.nodeVoltages.tp2PreampV * tremWave).toFixed(2)
    );
    snap.wurlitzer.nodeVoltages.tp4PowerAmpV = Number(
      (snap.wurlitzer.nodeVoltages.tp3TremoloV * (4.5 + wDrive * 6)).toFixed(1)
    );

    // 7. Clavinet telemetry
    const highestActive = activeList.reduce((acc, v) => Math.max(acc, v.note), 60);
    snap.clavinet.speakingLengthRatio = Math.max(
      0.16,
      Math.min(0.92, 1 - (highestActive - 29) / 72)
    );
    snap.clavinet.releasePitchDropSt = this.params['clav.release_drop'] ?? -3.0;
    snap.clavinet.releasingNote =
      nowSec - this.lastReleaseTime < 0.25 ? this.lastReleasingNote : null;
    snap.clavinet.wahCutoffHz = Math.round(320 + ((this.params['clav.wah_pedal'] ?? 42) / 100) * 2600);
    snap.clavinet.phaserPhaseRad =
      (nowSec * (this.params['clav.phaser_rate'] ?? 1.2) * Math.PI * 2) % (Math.PI * 2);
    snap.clavinet.compGainReductionDb = Number(
      (-Math.min(12, totalEnergy * ((this.params['clav.comp_squash'] ?? 58) / 100) * 14)).toFixed(1)
    );

    // 8. Bells telemetry
    const sinceStrike = nowSec - this.lastBellStrikeTime;
    const ripple = sinceStrike < 1.8 ? Math.exp(-sinceStrike * 2.2) : 0;
    snap.bells.lastStrikePos = this.lastBellStrikePos;
    snap.bells.strikeRipplePhase = ripple;
    snap.bells.clapperAngleRad = ripple * Math.sin(sinceStrike * 24) * 0.28;
    const distNorm = (this.params['bells.belfry_distance'] ?? 14) / 85;
    snap.bells.reverbTailEnergy = Math.min(1, totalEnergy * (0.3 + distNorm * 0.7));
    for (let m = 0; m < 8; m++) {
      const part = this.bellPartials[m];
      const decaySec = part?.decaySec ?? 6;
      const modeWeight = 1 - Math.abs(this.lastBellStrikePos - m * 0.13) * 0.6;
      const ring = sinceStrike < 14 ? Math.exp(-sinceStrike / Math.max(0.5, decaySec * 0.45)) : 0;
      const activeBell = Math.max(ring * 0.85, totalEnergy);
      snap.bells.modeAmplitudes[m] = Math.min(1, activeBell * Math.max(0.15, modeWeight));
    }
    void this.bellFamily;
    void this.tierceMode;
    void this.clavPickupMode;
  }
}

export const dspSnapshotBus = new DspSnapshotBus();
