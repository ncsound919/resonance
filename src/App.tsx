import { useCallback, useEffect, useMemo, useState } from 'react';
import tokens from './tokens/designTokens.json';
import {
  BellFamily,
  BellMallet,
  BellPartial,
  ClavinetStringCalibration,
  ClavPickupMode,
  ClavToneSwitches,
  DspSnapshot,
  InstrumentId,
  MidiMapping,
  ParameterDef,
  PianoStringTuning,
  Preset,
  RhodesTineCalibration,
  TierceMode,
  WurlitzerReedCalibration,
} from './bridge/types';
import {
  createInitialClavinetTable,
  createInitialPianoTable,
  createInitialRhodesTable,
  createInitialWurlitzerTable,
  getDefaultParamsForAll,
  getPresetsForInstrument,
  INITIAL_BELL_PARTIALS,
  PRESETS,
} from './state/presets';
import { dspSnapshotBus } from './bridge/dspSnapshotBus';
import { juceBridge } from './bridge/juceBridge';
import { synthEngine } from './audio/synthEngine';
import { TopBar } from './components/shared/TopBar';
import { KeyboardStrip } from './components/shared/KeyboardStrip';
import { GrandPianoFace } from './components/faces/GrandPianoFace';
import { RhodesFace } from './components/faces/RhodesFace';
import { WurlitzerFace } from './components/faces/WurlitzerFace';
import { ClavinetFace } from './components/faces/ClavinetFace';
import { BellsFace } from './components/faces/BellsFace';

export default function App() {
  const [activeInstrument, setActiveInstrument] = useState<InstrumentId>('piano');
  const [params, setParams] = useState<Record<string, number>>(getDefaultParamsForAll);
  const [activePresetByInst, setActivePresetByInst] = useState<Record<InstrumentId, string>>({
    piano: 'piano-steinway-hall',
    rhodes: 'rhodes-73-suitcase',
    wurlitzer: 'wurli-200a-classic',
    clavinet: 'clav-d6-superstition',
    bells: 'bells-westminster',
  });
  const [abSlotByInst, setAbSlotByInst] = useState<Record<InstrumentId, 'A' | 'B'>>({
    piano: 'A',
    rhodes: 'A',
    wurlitzer: 'A',
    clavinet: 'A',
    bells: 'A',
  });
  const [abBankByInst, setAbBankByInst] = useState<
    Partial<Record<InstrumentId, { A?: Record<string, number>; B?: Record<string, number> }>>
  >({});

  const [snapshot, setSnapshot] = useState<DspSnapshot | null>(null);
  const [inspectedNote, setInspectedNote] = useState(60); // Middle C (C4)
  const [sustainDown, setSustainDown] = useState(false);
  const [pitchBend, setPitchBend] = useState(0);
  const [modWheel, setModWheel] = useState(0);

  // Audio, Accessibility & MIDI Learn state
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [midiLearnActive, setMidiLearnActive] = useState(false);
  const [armedParamId, setArmedParamId] = useState<string | null>(null);
  const [midiMappings, setMidiMappings] = useState<MidiMapping[]>([]);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [highContrast, setHighContrast] = useState(false);

  // Instrument-specific non-scalar states preserved across face switches
  const [pianoTable, setPianoTable] = useState<PianoStringTuning[]>(createInitialPianoTable);
  const [rhodesTable, setRhodesTable] = useState<RhodesTineCalibration[]>(createInitialRhodesTable);
  const [wurliTable, setWurliTable] = useState<WurlitzerReedCalibration[]>(createInitialWurlitzerTable);
  const [clavTable, setClavTable] = useState<ClavinetStringCalibration[]>(createInitialClavinetTable);

  const [clavPickupMode, setClavPickupMode] = useState<ClavPickupMode>('A+B');
  const [clavToneSwitches, setClavToneSwitches] = useState<ClavToneSwitches>({
    soft: false,
    medium: false,
    treble: false,
    brilliant: true,
  });
  const [clavPedals, setClavPedals] = useState({ wahOn: true, phaserOn: false, compOn: true });

  const [bellFamily, setBellFamily] = useState<BellFamily>('church');
  const [bellMallet, setBellMallet] = useState<BellMallet>('iron_clapper');
  const [tierceMode, setTierceMode] = useState<TierceMode>('minor');
  const [bellPartials, setBellPartials] = useState<BellPartial[]>(INITIAL_BELL_PARTIALS);

  // Subscribe to 60Hz DSP Snapshot Bus
  useEffect(() => {
    return dspSnapshotBus.subscribe((snap) => {
      setSnapshot({ ...snap });
    });
  }, []);

  // Sync context into DSP Snapshot Bus whenever state changes
  useEffect(() => {
    dspSnapshotBus.setContext({
      activeInstrument,
      params,
      sustainDown,
      bellFamily,
      tierceMode,
      bellPartials,
      clavPickupMode,
      inspectedPianoNote: inspectedNote,
    });
  }, [
    activeInstrument,
    bellFamily,
    bellPartials,
    clavPickupMode,
    inspectedNote,
    params,
    sustainDown,
    tierceMode,
  ]);

  // Sync Master Header Tune (cents) and Transpose (semitones) into the DSP worklet
  useEffect(() => {
    const transposeSt = params['global.transpose_st'] ?? 0;
    const tuneCents = params['global.tune_cents'] ?? 0;
    synthEngine.setMasterTuning(transposeSt, tuneCents);
  }, [params]);

  // Keep live DSP parameters and instrument-specific extras in sync so sweeps
  // of tremolo, wah, mute bar and pickup selectors are audible while playing.
  useEffect(() => {
    synthEngine.syncParams(params, {
      bellFamily,
      bellMallet,
      tierceMode,
      bellPartials,
      clavPickupMode,
      clavToneSwitches,
      clavPedals,
    });
  }, [
    params,
    bellFamily,
    bellMallet,
    bellPartials,
    clavPickupMode,
    clavPedals,
    clavToneSwitches,
    tierceMode,
  ]);

  // Subscribe to JUCE 8 backend param automation / MIDI CC updates
  useEffect(() => {
    const unsubParams = juceBridge.subscribeParamUpdates((paramId, val) => {
      setParams((prev) => {
        const allDefs = Object.values(tokens.parameters).flat() as ParameterDef[];
        const def = allDefs.find((d) => d.id === paramId);
        // If normalized 0..1 from MIDI CC, rescale to param min..max when appropriate
        const resolved =
          def && val >= 0 && val <= 1 && (def.max > 1 || def.min < 0)
            ? Number((def.min + val * (def.max - def.min)).toFixed(2))
            : val;
        return { ...prev, [paramId]: resolved };
      });
    });

    const unsubMidi = juceBridge.subscribeMidiLearn((armed, mappings) => {
      setArmedParamId(armed);
      setMidiMappings([...mappings]);
    });

    return () => {
      unsubParams();
      unsubMidi();
    };
  }, []);

  const handleParamChange = useCallback((id: string, value: number) => {
    setParams((prev) => ({ ...prev, [id]: value }));
    juceBridge.setParameter(id, value);
  }, []);

  const handleSelectInstrument = useCallback((id: InstrumentId) => {
    synthEngine.allNotesOff();
    setActiveInstrument(id);
  }, []);

  const handleSelectPreset = useCallback((preset: Preset) => {
    setActivePresetByInst((prev) => ({ ...prev, [preset.instrument]: preset.id }));
    setParams((prev) => ({ ...prev, ...preset.params }));
    for (const [k, v] of Object.entries(preset.params)) {
      juceBridge.setParameter(k, v);
    }
    if (preset.extras?.bellFamily) setBellFamily(preset.extras.bellFamily);
    if (preset.extras?.bellMallet) setBellMallet(preset.extras.bellMallet);
    if (preset.extras?.tierceMode) setTierceMode(preset.extras.tierceMode);
    if (preset.extras?.clavPickupMode) setClavPickupMode(preset.extras.clavPickupMode);
    if (preset.extras?.clavToneSwitches) setClavToneSwitches(preset.extras.clavToneSwitches);
    if (preset.extras?.clavPedals) setClavPedals(preset.extras.clavPedals);
  }, []);

  const handleSelectAbSlot = useCallback(
    (nextSlot: 'A' | 'B') => {
      const currentSlot = abSlotByInst[activeInstrument];
      if (nextSlot === currentSlot) return;

      const prefix = `${activeInstrument}.`;
      const currentSlice: Record<string, number> = {};
      for (const [k, v] of Object.entries(params)) {
        if (k.startsWith(prefix)) currentSlice[k] = v;
      }

      const instBank = abBankByInst[activeInstrument] ?? {};
      const updatedBank = {
        ...instBank,
        [currentSlot]: currentSlice,
      };
      const targetSlice = updatedBank[nextSlot] ?? currentSlice;
      if (!updatedBank[nextSlot]) {
        updatedBank[nextSlot] = { ...currentSlice };
      }

      setAbBankByInst((prev) => ({ ...prev, [activeInstrument]: updatedBank }));
      setAbSlotByInst((prev) => ({ ...prev, [activeInstrument]: nextSlot }));
      setParams((prev) => ({ ...prev, ...targetSlice }));
      for (const [k, v] of Object.entries(targetSlice)) {
        juceBridge.setParameter(k, v);
      }
    },
    [abBankByInst, abSlotByInst, activeInstrument, params]
  );

  const handleNoteOn = useCallback(
    (note: number, velocity: number, strikeZoneNorm?: number) => {
      dspSnapshotBus.triggerNoteOn(note, velocity, strikeZoneNorm);
      juceBridge.sendNoteEvent('noteOn', note, velocity);
      synthEngine.noteOn(activeInstrument, note, velocity, params, {
        bellFamily,
        bellMallet,
        tierceMode,
        bellPartials,
        clavPickupMode,
        clavToneSwitches,
        clavPedals,
      });
    },
    [
      activeInstrument,
      bellFamily,
      bellMallet,
      bellPartials,
      clavPedals,
      clavPickupMode,
      clavToneSwitches,
      params,
      tierceMode,
    ]
  );

  const handleNoteOff = useCallback(
    (note: number) => {
      dspSnapshotBus.triggerNoteOff(note);
      juceBridge.sendNoteEvent('noteOff', note, 0);
      synthEngine.noteOff(activeInstrument, note, params);
    },
    [activeInstrument, params]
  );

  const handleToggleSustain = useCallback(
    (down: boolean) => {
      setSustainDown(down);
      synthEngine.setSustain(down);
      if (activeInstrument === 'piano') {
        handleParamChange('piano.pedal_damper', down ? 1 : 0);
      }
    },
    [activeInstrument, handleParamChange]
  );

  const handlePitchBend = useCallback((val: number) => {
    setPitchBend(val);
    synthEngine.setPitchBend(val * 2);
  }, []);

  const handleModWheel = useCallback(
    (val: number) => {
      setModWheel(val);
      if (activeInstrument === 'rhodes') {
        handleParamChange('rhodes.tremolo_depth', Math.round(val * 100));
      } else if (activeInstrument === 'wurlitzer') {
        handleParamChange('wurli.tremolo_depth', Math.round(val * 100));
      } else if (activeInstrument === 'clavinet') {
        handleParamChange('clav.wah_pedal', Math.round(val * 100));
      } else if (activeInstrument === 'bells') {
        handleParamChange('bells.shimmer_split', Number((val * 18).toFixed(1)));
      } else if (activeInstrument === 'piano') {
        handleParamChange('piano.sympathetic_res', Math.round(val * 100));
      }
    },
    [activeInstrument, handleParamChange]
  );

  const handleChangeTierceMode = useCallback((mode: TierceMode) => {
    setTierceMode(mode);
    const ratio = mode === 'major' ? 1.26 : mode === 'neutral' ? 1.225 : 1.189;
    setBellPartials((prev) => prev.map((p) => (p.id === 'tierce' ? { ...p, ratio } : p)));
  }, []);

  const handleChangeBellFamily = useCallback((fam: BellFamily) => {
    setBellFamily(fam);
    if (fam === 'tubular') {
      setBellPartials((prev) =>
        prev.map((p) =>
          p.id === 'hum'
            ? { ...p, ratio: 0.72, decaySec: 8.4 }
            : p.id === 'prime'
            ? { ...p, ratio: 1.44, decaySec: 7.2 }
            : p.id === 'tierce'
            ? { ...p, ratio: 2.18, decaySec: 5.5 }
            : p
        )
      );
    } else if (fam === 'church' || fam === 'carillon') {
      setBellPartials(INITIAL_BELL_PARTIALS);
    }
  }, []);

  const faceMeta = tokens.faces[activeInstrument];
  const currentPresets = useMemo(
    () => getPresetsForInstrument(activeInstrument),
    [activeInstrument]
  );
  const currentPresetId = activePresetByInst[activeInstrument];
  const currentPresetName =
    PRESETS.find((p) => p.id === currentPresetId)?.name ?? faceMeta.label;
  const activeParamDefs = tokens.parameters[activeInstrument] as ParameterDef[];

  const getMidiCC = useCallback(
    (paramId: string) => midiMappings.find((m) => m.paramId === paramId)?.cc,
    [midiMappings]
  );

  const handleArmMidi = useCallback((paramId: string) => {
    juceBridge.armMidiLearn(paramId);
  }, []);

  return (
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden bg-[#0B0C0E] text-zinc-100 ${
        reducedMotion ? 'reduced-motion' : ''
      } ${highContrast ? 'high-contrast' : ''}`}
    >
      {/* Persistent Top Chassis Bar */}
      <TopBar
        activeInstrument={activeInstrument}
        onSelectInstrument={handleSelectInstrument}
        presets={currentPresets}
        activePresetId={currentPresetId}
        onSelectPreset={handleSelectPreset}
        abSlot={abSlotByInst[activeInstrument]}
        onSelectAbSlot={handleSelectAbSlot}
        snapshot={snapshot}
        tuneCents={params['global.tune_cents'] ?? 0}
        transposeSt={params['global.transpose_st'] ?? 0}
        onParamChange={handleParamChange}
        audioEnabled={audioEnabled}
        onToggleAudio={() => {
          const next = !audioEnabled;
          setAudioEnabled(next);
          synthEngine.setEnabled(next);
        }}
        midiLearnActive={midiLearnActive}
        onToggleMidiLearn={() => {
          const next = !midiLearnActive;
          setMidiLearnActive(next);
          if (!next) juceBridge.armMidiLearn(null);
        }}
        armedParamId={armedParamId}
        getMidiCC={getMidiCC}
        onArmMidi={handleArmMidi}
        onSimulateMidiCC={(cc, val) => juceBridge.simulateMidiCC(cc, val)}
        reducedMotion={reducedMotion}
        onToggleReducedMotion={() => setReducedMotion((r) => !r)}
        highContrast={highContrast}
        onToggleHighContrast={() => setHighContrast((c) => !c)}
        juceConnected={dspSnapshotBus.isJuceBackendConnected()}
      />

      {/* Middle Active Instrument Face (fast <220ms state-preserving switch) */}
      <main className="flex-1 min-h-0 flex flex-col relative transition-opacity duration-200">
        {activeInstrument === 'piano' && (
          <GrandPianoFace
            params={params}
            paramDefs={activeParamDefs}
            onParamChange={handleParamChange}
            snapshot={snapshot}
            inspectedNote={inspectedNote}
            pianoTable={pianoTable}
            onUpdatePianoRow={(note, patch) =>
              setPianoTable((prev) =>
                prev.map((r) => (r.note === note ? { ...r, ...patch } : r))
              )
            }
            onTriggerNote={(n, v) => {
              setInspectedNote(n);
              handleNoteOn(n, v);
              setTimeout(() => handleNoteOff(n), 320);
            }}
            midiLearnActive={midiLearnActive}
            armedParamId={armedParamId}
            getMidiCC={getMidiCC}
            onArmMidi={handleArmMidi}
            reducedMotion={reducedMotion}
          />
        )}

        {activeInstrument === 'rhodes' && (
          <RhodesFace
            params={params}
            paramDefs={activeParamDefs}
            onParamChange={handleParamChange}
            snapshot={snapshot}
            inspectedNote={inspectedNote}
            rhodesTable={rhodesTable}
            onUpdateRhodesRow={(note, patch) =>
              setRhodesTable((prev) =>
                prev.map((r) => (r.note === note ? { ...r, ...patch } : r))
              )
            }
            onTriggerNote={(n, v) => {
              setInspectedNote(n);
              handleNoteOn(n, v);
              setTimeout(() => handleNoteOff(n), 360);
            }}
            midiLearnActive={midiLearnActive}
            armedParamId={armedParamId}
            getMidiCC={getMidiCC}
            onArmMidi={handleArmMidi}
            reducedMotion={reducedMotion}
          />
        )}

        {activeInstrument === 'wurlitzer' && (
          <WurlitzerFace
            params={params}
            paramDefs={activeParamDefs}
            onParamChange={handleParamChange}
            snapshot={snapshot}
            inspectedNote={inspectedNote}
            wurliTable={wurliTable}
            onUpdateWurliRow={(note, patch) =>
              setWurliTable((prev) =>
                prev.map((r) => (r.note === note ? { ...r, ...patch } : r))
              )
            }
            onTriggerNote={(n, v) => {
              setInspectedNote(n);
              handleNoteOn(n, v);
              setTimeout(() => handleNoteOff(n), 300);
            }}
            midiLearnActive={midiLearnActive}
            armedParamId={armedParamId}
            getMidiCC={getMidiCC}
            onArmMidi={handleArmMidi}
            reducedMotion={reducedMotion}
          />
        )}

        {activeInstrument === 'clavinet' && (
          <ClavinetFace
            params={params}
            paramDefs={activeParamDefs}
            onParamChange={handleParamChange}
            snapshot={snapshot}
            inspectedNote={inspectedNote}
            clavTable={clavTable}
            onUpdateClavRow={(note, patch) =>
              setClavTable((prev) =>
                prev.map((r) => (r.note === note ? { ...r, ...patch } : r))
              )
            }
            onTriggerNote={(n, v) => {
              setInspectedNote(n);
              handleNoteOn(n, v);
              setTimeout(() => handleNoteOff(n), 220);
            }}
            pickupMode={clavPickupMode}
            onChangePickupMode={setClavPickupMode}
            toneSwitches={clavToneSwitches}
            onToggleToneSwitch={(key) =>
              setClavToneSwitches((prev) => ({ ...prev, [key]: !prev[key] }))
            }
            pedals={clavPedals}
            onTogglePedal={(key) =>
              setClavPedals((prev) => ({ ...prev, [key]: !prev[key] }))
            }
            midiLearnActive={midiLearnActive}
            armedParamId={armedParamId}
            getMidiCC={getMidiCC}
            onArmMidi={handleArmMidi}
            reducedMotion={reducedMotion}
          />
        )}

        {activeInstrument === 'bells' && (
          <BellsFace
            params={params}
            paramDefs={activeParamDefs}
            onParamChange={handleParamChange}
            snapshot={snapshot}
            presetName={currentPresetName}
            bellFamily={bellFamily}
            onChangeBellFamily={handleChangeBellFamily}
            bellMallet={bellMallet}
            onChangeBellMallet={setBellMallet}
            tierceMode={tierceMode}
            onChangeTierceMode={handleChangeTierceMode}
            bellPartials={bellPartials}
            onUpdatePartial={(id, patch) =>
              setBellPartials((prev) =>
                prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
              )
            }
            onTriggerBellStrike={(n, v, zone) => {
              setInspectedNote(n);
              handleNoteOn(n, v, zone);
            }}
            midiLearnActive={midiLearnActive}
            armedParamId={armedParamId}
            getMidiCC={getMidiCC}
            onArmMidi={handleArmMidi}
            reducedMotion={reducedMotion}
          />
        )}
      </main>

      {/* Persistent Bottom Keyboard & Wheels Strip */}
      <KeyboardStrip
        activeInstrument={activeInstrument}
        accentColor={faceMeta.accent}
        snapshot={snapshot}
        sustainDown={sustainDown}
        onToggleSustain={handleToggleSustain}
        pitchBend={pitchBend}
        onPitchBendChange={handlePitchBend}
        modWheel={modWheel}
        onModWheelChange={handleModWheel}
        onNoteOn={(n, v) => handleNoteOn(n, v)}
        onNoteOff={handleNoteOff}
        inspectedNote={inspectedNote}
        onSelectInspectedNote={setInspectedNote}
      />
    </div>
  );
}
