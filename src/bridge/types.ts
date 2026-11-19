export type InstrumentId = 'piano' | 'rhodes' | 'wurlitzer' | 'clavinet' | 'bells';

export type ControlDepth = 'voice' | 'mechanics' | 'lab';

export interface ParameterDef {
  id: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  default: number;
  step: number;
  depth: ControlDepth;
  group: string;
}

export interface ActiveVoiceSnapshot {
  note: number;
  velocity: number; // 0..1
  displacement: number; // -1..1 normalized physical displacement
  energy: number; // 0..1 envelope energy
  ageSec: number;
  damperOpen: boolean;
  sympatheticEnergy: number; // 0..1
}

export interface BellPartial {
  id: string;
  name: string;
  ratio: number;
  decaySec: number;
  levelDb: number;
  amplitude: number; // live 0..1
  splitCents: number;
}

export type BellFamily = 'church' | 'carillon' | 'tubular' | 'glock' | 'steelpan' | 'tropical';
export type BellMallet = 'iron_clapper' | 'hard_rubber' | 'soft_yarn' | 'rosewood' | 'brass_beater';
export type TierceMode = 'minor' | 'neutral' | 'major';
export type ClavPickupMode = 'A' | 'B' | 'A+B' | 'A-B';

export interface ClavToneSwitches {
  soft: boolean;
  medium: boolean;
  treble: boolean;
  brilliant: boolean;
}

export interface PianoStringTuning {
  note: number;
  leftCents: number;
  centerCents: number;
  rightCents: number;
  hammerShore: number;
  inharmonicityB: number;
}

export interface RhodesTineCalibration {
  note: number;
  gapMm: number;
  symmetryMm: number;
  decayScale: number;
}

export interface WurlitzerReedCalibration {
  note: number;
  solderCents: number;
  gapMm: number;
  barkGain: number;
}

export interface ClavinetStringCalibration {
  note: number;
  tangentStiffness: number;
  releaseDropSt: number;
  gaugeMm: number;
}

export interface DspSnapshot {
  timestampMs: number;
  activeInstrument: InstrumentId;
  activeVoices: ActiveVoiceSnapshot[];
  topModalAmplitudes: Float32Array; // Top 16 modal amplitudes (0..1)
  outputScope: Float32Array; // 128-sample downsampled output scope (-1..1)
  masterLevelL: number; // 0..1 linear
  masterLevelR: number; // 0..1 linear
  peakHoldL: number;
  peakHoldR: number;

  // Piano-specific DSP telemetry
  piano: {
    bridgeForceMap: number[]; // 12 spatial zones along soundboard bridge (0..1)
    beatRateHz: number; // Live beat rate of inspected unison
    sympatheticTotal: number;
    lastHammerEnergy: number;
  };

  // Rhodes-specific DSP telemetry
  rhodes: {
    tineDisplacement: number; // -1..1
    tonebarDisplacement: number; // -1..1
    pickupOutput: number; // -1..1 asymmetric
    operatingPoint: number; // -1..1 nonlinearity point
    harmonicBars: number[]; // 6 harmonics (0..1)
    tremoloPan: number; // -1..1 L/R auto-pan phase
  };

  // Wurlitzer-specific DSP telemetry
  wurlitzer: {
    reedDisplacement: number; // -1..1
    capacitancePf: number; // dynamic variable capacitance in pF
    nodeVoltages: {
      tp1PickupMv: number;
      tp2PreampV: number;
      tp3TremoloV: number;
      tp4PowerAmpV: number;
    };
    tremoloLfo: number; // 0..1
  };

  // Clavinet-specific DSP telemetry
  clavinet: {
    speakingLengthRatio: number; // 0..1
    releasePitchDropSt: number; // e.g. -3.0 semitones on key release
    releasingNote: number | null;
    wahCutoffHz: number;
    phaserPhaseRad: number;
    compGainReductionDb: number;
  };

  // Bells-specific DSP telemetry
  bells: {
    modeAmplitudes: number[]; // 8 modes
    lastStrikePos: number; // 0..1 (lip -> bow -> waist -> crown)
    strikeRipplePhase: number; // 0..1 decaying ripple
    reverbTailEnergy: number; // 0..1
    clapperAngleRad: number; // -0.5..0.5
  };
}

export interface Preset {
  id: string;
  name: string;
  instrument: InstrumentId;
  author: string;
  description: string;
  params: Record<string, number>;
  extras?: {
    bellFamily?: BellFamily;
    bellMallet?: BellMallet;
    tierceMode?: TierceMode;
    clavPickupMode?: ClavPickupMode;
    clavToneSwitches?: ClavToneSwitches;
    clavPedals?: { wahOn: boolean; phaserOn: boolean; compOn: boolean };
    bellPartials?: BellPartial[];
  };
}

export interface MidiMapping {
  cc: number;
  paramId: string;
}
