import tokens from '../tokens/designTokens.json';
import {
  BellPartial,
  ClavinetStringCalibration,
  InstrumentId,
  PianoStringTuning,
  Preset,
  RhodesTineCalibration,
  WurlitzerReedCalibration,
} from '../bridge/types';

export function getDefaultParamsForAll(): Record<string, number> {
  const result: Record<string, number> = {};
  for (const group of Object.values(tokens.parameters)) {
    for (const p of group) {
      result[p.id] = p.default;
    }
  }
  return result;
}

export const INITIAL_BELL_PARTIALS: BellPartial[] = [
  { id: 'hum', name: 'Hum', ratio: 0.5, decaySec: 12.4, levelDb: -2.0, amplitude: 0, splitCents: 1.5 },
  { id: 'prime', name: 'Prime', ratio: 1.0, decaySec: 9.2, levelDb: 0.0, amplitude: 0, splitCents: 2.2 },
  { id: 'tierce', name: 'Tierce', ratio: 1.189, decaySec: 6.8, levelDb: -3.5, amplitude: 0, splitCents: 4.5 },
  { id: 'quint', name: 'Quint', ratio: 1.498, decaySec: 5.1, levelDb: -6.0, amplitude: 0, splitCents: 3.0 },
  { id: 'nominal', name: 'Nominal', ratio: 2.0, decaySec: 4.3, levelDb: -1.5, amplitude: 0, splitCents: 4.0 },
  { id: 'decim', name: 'Superquint', ratio: 2.514, decaySec: 2.9, levelDb: -9.5, amplitude: 0, splitCents: 5.2 },
  { id: 'oct_nom', name: 'Double Nom', ratio: 3.01, decaySec: 2.1, levelDb: -12.0, amplitude: 0, splitCents: 6.0 },
  { id: 'upper', name: 'Crown Ring', ratio: 4.04, decaySec: 1.4, levelDb: -15.5, amplitude: 0, splitCents: 7.5 },
];

export const PRESETS: Preset[] = [
  // Grand Piano
  {
    id: 'piano-studio-close',
    name: 'Studio Close',
    instrument: 'piano',
    author: 'Acoustic Lab',
    description: 'Lid barely open, close XY pair 35 cm off the board: dry, tight, no room.',
    params: {
      'piano.hammer_hardness': 54,
      'piano.lid_angle': 18,
      'piano.unison_detune': 1.4,
      'piano.sympathetic_res': 38,
      'piano.inharmonicity': 2.9,
      'piano.soundboard_warmth': 64,
      'piano.pedal_damper': 0,
      'piano.pedal_sostenuto': 0,
      'piano.pedal_una_corda': 0,
      'piano.mic_close_x': -0.2,
      'piano.mic_close_y': 0.35,
      'piano.mic_room_x': 0.3,
      'piano.mic_room_y': 1.2,
    },
  },
  {
    id: 'piano-steinway-hall',
    name: 'Hamburg Concert Hall',
    instrument: 'piano',
    author: 'Acoustic Lab',
    description: 'Open-lid 9ft grand with crisp hammer voicing and wide stereo room pair.',
    params: {
      'piano.hammer_hardness': 62,
      'piano.lid_angle': 52,
      'piano.unison_detune': 2.2,
      'piano.sympathetic_res': 68,
      'piano.inharmonicity': 3.1,
      'piano.soundboard_warmth': 74,
      'piano.pedal_damper': 0,
      'piano.pedal_sostenuto': 0,
      'piano.pedal_una_corda': 0,
      'piano.mic_close_x': -0.35,
      'piano.mic_close_y': 0.85,
      'piano.mic_room_x': 0.72,
      'piano.mic_room_y': 2.6,
    },
  },
  {
    id: 'piano-felt-intimate',
    name: 'Intimate Prepared Felt',
    instrument: 'piano',
    author: 'Acoustic Lab',
    description: 'Softened hammer felt, closed lid, close XY mics, subtle sympathetic halo.',
    params: {
      'piano.hammer_hardness': 32,
      'piano.lid_angle': 12,
      'piano.unison_detune': 4.8,
      'piano.sympathetic_res': 82,
      'piano.inharmonicity': 2.5,
      'piano.soundboard_warmth': 86,
      'piano.pedal_damper': 0.35,
      'piano.mic_close_x': -0.15,
      'piano.mic_close_y': 0.45,
      'piano.mic_room_x': 0.25,
      'piano.mic_room_y': 1.4,
    },
  },
  // Rhodes
  {
    id: 'rhodes-stage-73',
    name: 'Stage 73 (No Vibrato)',
    instrument: 'rhodes',
    author: 'Electromech',
    description: 'Piano bass + harp, no suitcase preamp: mono, vibrato depth at zero.',
    params: {
      'rhodes.pickup_gap': 1.4,
      'rhodes.pickup_symmetry': 0.3,
      'rhodes.spring_pos': 50,
      'rhodes.tremolo_rate': 4.2,
      'rhodes.tremolo_depth': 0,
      'rhodes.preamp_drive': 5.0,
      'rhodes.amp_blend': 94,
      'rhodes.hammer_durometer': 60,
    },
  },
  {
    id: 'rhodes-73-suitcase',
    name: "'73 Suitcase MkI",
    instrument: 'rhodes',
    author: 'Electromech',
    description: 'Balanced 1.35mm gap, twin cabinet and the constant-power stereo vibrato.',
    params: {
      'rhodes.pickup_gap': 1.35,
      'rhodes.pickup_symmetry': 0.35,
      'rhodes.spring_pos': 52,
      'rhodes.tremolo_rate': 4.2,
      'rhodes.tremolo_depth': 58,
      'rhodes.preamp_drive': 7.0,
      'rhodes.amp_blend': 80,
      'rhodes.hammer_durometer': 62,
    },
  },
  {
    id: 'rhodes-dyno-bark',
    name: 'Close-Gap Bark & Bell',
    instrument: 'rhodes',
    author: 'Electromech',
    description: 'Tight 0.65mm pickup gap and high offset asymmetry for aggressive 70s bark.',
    params: {
      'rhodes.pickup_gap': 0.65,
      'rhodes.pickup_symmetry': 1.15,
      'rhodes.spring_pos': 64,
      'rhodes.tremolo_rate': 5.8,
      'rhodes.tremolo_depth': 28,
      'rhodes.preamp_drive': 14.5,
      'rhodes.amp_blend': 85,
      'rhodes.hammer_durometer': 76,
    },
  },
  // Wurlitzer
  {
    id: 'wurli-bright-reed',
    name: 'Bright Reed (Close Gap)',
    instrument: 'wurlitzer',
    author: 'Electromech',
    description: 'Tight 0.55 mm gap and a hard felt: the reed reed-plate corner opens up, tremolo low.',
    params: {
      'wurli.pickup_distance': 0.55,
      'wurli.comb_alignment': 86,
      'wurli.solder_weight': 0,
      'wurli.hammer_felt': 84,
      'wurli.tremolo_rate': 5.2,
      'wurli.tremolo_depth': 34,
      'wurli.power_amp_drive': 8.5,
    },
  },
  {
    id: 'wurli-mellow-reed',
    name: 'Mellow Reed (Far Gap)',
    instrument: 'wurlitzer',
    author: 'Electromech',
    description: 'Wide 1.7 mm gap and soft felt: rounded 200A tone with deep optocoupler tremolo.',
    params: {
      'wurli.pickup_distance': 1.7,
      'wurli.comb_alignment': 52,
      'wurli.solder_weight': 0,
      'wurli.hammer_felt': 42,
      'wurli.tremolo_rate': 5.8,
      'wurli.tremolo_depth': 64,
      'wurli.power_amp_drive': 3.5,
    },
  },
  {
    id: 'wurli-200a-classic',
    name: '200A Studio Reed',
    instrument: 'wurlitzer',
    author: 'Electromech',
    description: 'Classic 200A electrostatic comb curvature with signature optocoupler tremolo.',
    params: {
      'wurli.pickup_distance': 0.95,
      'wurli.comb_alignment': 78,
      'wurli.solder_weight': 0,
      'wurli.hammer_felt': 66,
      'wurli.tremolo_rate': 5.6,
      'wurli.tremolo_depth': 55,
      'wurli.power_amp_drive': 7.0,
    },
  },
  {
    id: 'wurli-soul-bite',
    name: 'Overdriven Comb Bite',
    instrument: 'wurlitzer',
    author: 'Electromech',
    description: 'Tighter air gap and hot power-amp stage pushing asymmetric reed saturation.',
    params: {
      'wurli.pickup_distance': 0.54,
      'wurli.comb_alignment': 92,
      'wurli.solder_weight': -4.5,
      'wurli.hammer_felt': 82,
      'wurli.tremolo_rate': 6.4,
      'wurli.tremolo_depth': 22,
      'wurli.power_amp_drive': 14.8,
    },
  },
  // Clavinet
  {
    id: 'clav-mute-dry',
    name: 'Yarn Mute (Dry)',
    instrument: 'clavinet',
    author: 'Funk Lab',
    description: 'Heavy yarn damping, no pedals, bridge pickup alone: short dead dry stabs.',
    params: {
      'clav.pickup_a_pos': 20,
      'clav.pickup_b_pos': 34,
      'clav.mute_bar': 74,
      'clav.release_drop': -2.6,
      'clav.wah_pedal': 30,
      'clav.phaser_rate': 1.0,
      'clav.comp_squash': 30,
    },
    extras: {
      clavPickupMode: 'A',
      // Treble alone: a dry stab wants the tighter 1.8 kHz shelf, not the
      // Brilliant tab's +3.5 dB at 3 kHz (and no Medium low-pass: on this
      // researched stack Medium is a 2nd-order 1.1 kHz low-pass).
      clavToneSwitches: { soft: false, medium: false, treble: true, brilliant: false },
      clavPedals: { wahOn: false, phaserOn: false, compOn: false },
    },
  },
  {
    id: 'clav-bridge-brilliant',
    name: 'Bridge Pickup Brilliant',
    instrument: 'clavinet',
    author: 'Funk Lab',
    description: 'Bridge pickup at the 1/5 node, Brilliant rocker alone: the bright percussive D6 voice.',
    params: {
      'clav.pickup_a_pos': 20,
      'clav.pickup_b_pos': 34,
      'clav.mute_bar': 8,
      'clav.release_drop': -3.0,
      'clav.wah_pedal': 42,
      'clav.phaser_rate': 1.2,
      'clav.comp_squash': 52,
    },
    extras: {
      clavPickupMode: 'A',
      clavToneSwitches: { soft: false, medium: false, treble: false, brilliant: true },
      clavPedals: { wahOn: false, phaserOn: false, compOn: true },
    },
  },
  {
    id: 'clav-d6-superstition',
    name: 'D6 Dual-Pickup Funk',
    instrument: 'clavinet',
    author: 'Funk Lab',
    description: 'Both pickups in phase with the Brilliant rocker alone and live envelope wah.',
    params: {
      'clav.pickup_a_pos': 20,
      'clav.pickup_b_pos': 34,
      'clav.mute_bar': 14,
      'clav.release_drop': -3.0,
      'clav.wah_pedal': 48,
      'clav.phaser_rate': 1.2,
      'clav.comp_squash': 62,
    },
    extras: {
      clavPickupMode: 'A+B',
      clavToneSwitches: { soft: false, medium: false, treble: false, brilliant: true },
      clavPedals: { wahOn: true, phaserOn: false, compOn: true },
    },
  },
  {
    id: 'clav-muted-phase',
    name: 'Both Pickups Out-of-Phase (Thin)',
    instrument: 'clavinet',
    author: 'Funk Lab',
    description: 'A minus B: the two combs subtract into a hollow, thin single-coil quack.',
    params: {
      'clav.pickup_a_pos': 20,
      'clav.pickup_b_pos': 40,
      'clav.mute_bar': 24,
      'clav.release_drop': -3.2,
      'clav.wah_pedal': 28,
      'clav.phaser_rate': 0.45,
      'clav.comp_squash': 48,
    },
    extras: {
      clavPickupMode: 'A-B',
      clavToneSwitches: { soft: false, medium: false, treble: false, brilliant: true },
      clavPedals: { wahOn: false, phaserOn: false, compOn: true },
    },
  },
  // Bells
  {
    id: 'bells-westminster',
    name: 'Westminster Abbey Tenor',
    instrument: 'bells',
    author: 'Foundry',
    description: 'Traditional English minor-tierce church bell cast in oxidized tin bronze.',
    params: {
      'bells.strike_pos': 22,
      'bells.shimmer_split': 4.5,
      'bells.decay_scale': 8.5,
      'bells.belfry_distance': 14.0,
      'bells.brightness': 68,
      'bells.clapper_mass': 24,
    },
    extras: {
      bellFamily: 'church',
      tierceMode: 'minor',
    },
  },
  {
    id: 'bells-tubular-cathedral',
    name: 'Cathedral Tubular Chimes',
    instrument: 'bells',
    author: 'Foundry',
    description: 'Hollow brass tubes with virtual strike tone ghost marker and distant louver reverb.',
    params: {
      'bells.strike_pos': 14,
      'bells.shimmer_split': 2.2,
      'bells.decay_scale': 11.2,
      'bells.belfry_distance': 28.0,
      'bells.brightness': 78,
      'bells.clapper_mass': 12,
    },
    extras: {
      bellFamily: 'tubular',
      tierceMode: 'neutral',
      bellMallet: 'brass_beater',
    },
  },
  {
    id: 'bells-trinidad-steelpan',
    name: 'Trinidad Tenor Steelpan',
    instrument: 'bells',
    author: 'Port of Spain',
    description: 'Concave hammered oil drum basin with hard rubber mallets, harmonic octave & fifth partials.',
    params: {
      'bells.strike_pos': 45,
      'bells.shimmer_split': 6.2,
      'bells.decay_scale': 3.4,
      'bells.belfry_distance': 3.5,
      'bells.brightness': 84,
      'bells.clapper_mass': 8,
    },
    extras: {
      bellFamily: 'steelpan',
      tierceMode: 'major',
      bellMallet: 'hard_rubber',
    },
  },
  {
    id: 'bells-tropical-balafon',
    name: 'Tropical Island Bells',
    instrument: 'bells',
    author: 'Calypso Lab',
    description: 'Rosewood-struck tropical bells with vibrant equatorial shimmer and warm resonant decay.',
    params: {
      'bells.strike_pos': 32,
      'bells.shimmer_split': 8.5,
      'bells.decay_scale': 5.8,
      'bells.belfry_distance': 8.0,
      'bells.brightness': 76,
      'bells.clapper_mass': 14,
    },
    extras: {
      bellFamily: 'tropical',
      tierceMode: 'major',
      bellMallet: 'rosewood',
    },
  },
];

export function createInitialPianoTable(): PianoStringTuning[] {
  const rows: PianoStringTuning[] = [];
  for (let note = 21; note <= 108; note++) {
    const norm = (note - 21) / 87;
    // Slight realistic Railsback stretch curve: negative in deep bass, positive in high treble
    const stretch = -18 * Math.pow(1 - norm, 3) + 26 * Math.pow(norm, 2.4);
    rows.push({
      note,
      leftCents: Number((stretch - 1.2).toFixed(2)),
      centerCents: Number(stretch.toFixed(2)),
      rightCents: Number((stretch + 1.4).toFixed(2)),
      hammerShore: Math.round(52 + norm * 16),
      inharmonicityB: Number((0.8 + Math.pow(norm, 2) * 5.4).toFixed(2)),
    });
  }
  return rows;
}

export function createInitialRhodesTable(): RhodesTineCalibration[] {
  const rows: RhodesTineCalibration[] = [];
  for (let note = 28; note <= 100; note++) {
    const norm = (note - 28) / 72;
    rows.push({
      note,
      gapMm: Number((1.55 - norm * 0.45).toFixed(2)),
      symmetryMm: Number((0.35 + Math.sin(note * 0.4) * 0.12).toFixed(2)),
      decayScale: Number((1.2 - norm * 0.45).toFixed(2)),
    });
  }
  return rows;
}

export function createInitialWurlitzerTable(): WurlitzerReedCalibration[] {
  const rows: WurlitzerReedCalibration[] = [];
  for (let note = 33; note <= 96; note++) {
    const norm = (note - 33) / 63;
    rows.push({
      note,
      solderCents: 0,
      gapMm: Number((1.05 - norm * 0.25).toFixed(2)),
      barkGain: Number((0.75 + norm * 0.35).toFixed(2)),
    });
  }
  return rows;
}

export function createInitialClavinetTable(): ClavinetStringCalibration[] {
  const rows: ClavinetStringCalibration[] = [];
  for (let note = 29; note <= 88; note++) {
    const norm = (note - 29) / 59;
    rows.push({
      note,
      tangentStiffness: Number((0.8 + norm * 0.35).toFixed(2)),
      releaseDropSt: -3.0,
      gaugeMm: Number((0.95 - norm * 0.65).toFixed(2)),
    });
  }
  return rows;
}

export function midiToNoteName(midi: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const octave = Math.floor(midi / 12) - 1;
  return `${names[midi % 12]}${octave}`;
}

export function getPresetsForInstrument(id: InstrumentId): Preset[] {
  return PRESETS.filter((p) => p.instrument === id);
}
