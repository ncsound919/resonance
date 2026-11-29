import React, { useState } from 'react';
import {
  Volume2,
  VolumeX,
  SlidersHorizontal,
  Code2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  X,
  Search,
} from 'lucide-react';
import tokens from '../../tokens/designTokens.json';
import { DspSnapshot, InstrumentId, Preset } from '../../bridge/types';
import { generateCppDesignTokensHeader } from '../../tokens/tokenExporter';
import logo from '../../assets/logo.png';

import { ParameterDef } from '../../bridge/types';
import { RotaryKnob } from './RotaryKnob';

interface TopBarProps {
  activeInstrument: InstrumentId;
  onSelectInstrument: (id: InstrumentId) => void;
  presets: Preset[];
  activePresetId: string;
  onSelectPreset: (preset: Preset) => void;
  abSlot: 'A' | 'B';
  onSelectAbSlot: (slot: 'A' | 'B') => void;
  snapshot: DspSnapshot | null;
  tuneCents: number;
  transposeSt: number;
  onParamChange: (id: string, value: number) => void;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  midiLearnActive: boolean;
  onToggleMidiLearn: () => void;
  armedParamId: string | null;
  getMidiCC: (paramId: string) => number | undefined;
  onArmMidi: (paramId: string) => void;
  onSimulateMidiCC: (cc: number, val: number) => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
  juceConnected: boolean;
}

const INSTRUMENT_ORDER: InstrumentId[] = ['piano', 'rhodes', 'wurlitzer', 'clavinet', 'bells'];

export const TopBar: React.FC<TopBarProps> = ({
  activeInstrument,
  onSelectInstrument,
  presets,
  activePresetId,
  onSelectPreset,
  abSlot,
  onSelectAbSlot,
  snapshot,
  tuneCents,
  transposeSt,
  onParamChange,
  audioEnabled,
  onToggleAudio,
  midiLearnActive,
  onToggleMidiLearn,
  armedParamId,
  getMidiCC,
  onArmMidi,
  onSimulateMidiCC,
  reducedMotion,
  onToggleReducedMotion,
  highContrast,
  onToggleHighContrast,
  juceConnected,
}) => {
  const globalDefs = tokens.parameters.global as ParameterDef[];
  const tuneParam = globalDefs[0];
  const transposeParam = globalDefs[1];
  const [presetOpen, setPresetOpen] = useState(false);
  const [presetSearch, setPresetSearch] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cppModalOpen, setCppModalOpen] = useState(false);
  const [copiedCpp, setCopiedCpp] = useState(false);

  const currentIndex = presets.findIndex((p) => p.id === activePresetId);
  const activePreset = presets[currentIndex] ?? presets[0];
  const levelL = snapshot?.masterLevelL ?? 0;
  const levelR = snapshot?.masterLevelR ?? 0;
  const peakL = snapshot?.peakHoldL ?? 0;
  const peakR = snapshot?.peakHoldR ?? 0;
  const faceConfig = tokens.faces[activeInstrument];

  const filteredPresets = presets.filter(
    (p) =>
      p.name.toLowerCase().includes(presetSearch.toLowerCase()) ||
      p.description.toLowerCase().includes(presetSearch.toLowerCase())
  );

  const handlePrevPreset = () => {
    if (presets.length <= 1) return;
    const nextIdx = (currentIndex - 1 + presets.length) % presets.length;
    onSelectPreset(presets[nextIdx]);
  };

  const handleNextPreset = () => {
    if (presets.length <= 1) return;
    const nextIdx = (currentIndex + 1) % presets.length;
    onSelectPreset(presets[nextIdx]);
  };

  const handleCopyCpp = async () => {
    const code = generateCppDesignTokensHeader();
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCpp(true);
      setTimeout(() => setCopiedCpp(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <>
      <header className="h-11 shrink-0 bg-[#101217] surface-brushed-metal border-b border-white/15 chassis-bevel px-2.5 xl:px-3 flex items-center justify-between gap-2 select-none z-30 relative">
        {/* Zone 1: Engraved Regal Brand & Flush Instrument Face Tabs */}
        <div className="flex items-center gap-2 min-w-0 h-full">
          <img
            src={logo}
            alt=""
            aria-hidden="true"
            className="h-6 w-6 shrink-0 rounded-[4px] object-cover"
            style={{ mixBlendMode: 'screen', filter: 'drop-shadow(0 0 6px rgba(94,234,212,0.45))' }}
          />
          <span className="text-[11.5px] xl:text-[12.5px] font-bold uppercase text-zinc-100 font-regal whitespace-nowrap shrink-0">
            RESONANCE
          </span>

          <div className="h-5 w-px bg-white/15 shrink-0" aria-hidden="true" />

          <nav
            aria-label="Instrument Faces"
            role="tablist"
            className="flex items-stretch h-full min-w-0"
            onKeyDown={(e) => {
              const order = INSTRUMENT_ORDER;
              const idx = Math.max(0, order.indexOf(activeInstrument));
              let next = idx;
              if (e.key === 'ArrowRight') next = (idx + 1) % order.length;
              else if (e.key === 'ArrowLeft') next = (idx - 1 + order.length) % order.length;
              else if (e.key === 'Home') next = 0;
              else if (e.key === 'End') next = order.length - 1;
              else return;
              e.preventDefault();
              onSelectInstrument(order[next]);
              e.currentTarget.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
            }}
          >
            {INSTRUMENT_ORDER.map((id) => {
              const meta = tokens.faces[id];
              const isActive = activeInstrument === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => onSelectInstrument(id)}
                  aria-selected={isActive}
                  className={`relative px-2 xl:px-2.5 text-[10px] xl:text-[10.5px] font-medium tracking-wide transition-colors whitespace-nowrap shrink-0 flex items-center focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    isActive
                      ? 'bg-[#08090C] text-zinc-100 border-x border-white/15 shadow-[inset_0_1px_4px_rgba(0,0,0,0.85)]'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.03]'
                  }`}
                >
                  {isActive && (
                    <span
                      className="absolute bottom-0 inset-x-0 h-[2px]"
                      style={{ backgroundColor: meta.accent }}
                    />
                  )}
                  <span>{meta.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Zone 2: Master Tune / Transpose Knobs + Recessed OLED Preset Window & A/B */}
        <div className="relative flex items-center gap-1.5 xl:gap-2 shrink-0">
          {/* Header Tune & Transpose Knobs Bezel */}
          <div className="flex items-center gap-2 px-2 py-0.5 bg-[#07080C] chassis-well rounded-[3px]">
            <RotaryKnob
              param={tuneParam}
              value={tuneCents}
              accentColor={faceConfig.accent}
              onChange={onParamChange}
              size={26}
              layout="header"
              variant="modern"
              midiLearnActive={midiLearnActive}
              midiArmed={armedParamId === tuneParam.id}
              midiCC={getMidiCC(tuneParam.id)}
              onArmMidi={onArmMidi}
            />
            <div className="h-4 w-px bg-white/12 shrink-0" aria-hidden="true" />
            <RotaryKnob
              param={transposeParam}
              value={transposeSt}
              accentColor={faceConfig.accent}
              onChange={onParamChange}
              size={26}
              layout="header"
              variant="modern"
              midiLearnActive={midiLearnActive}
              midiArmed={armedParamId === transposeParam.id}
              midiCC={getMidiCC(transposeParam.id)}
              onArmMidi={onArmMidi}
            />
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handlePrevPreset}
              aria-label="Previous Preset"
              title="Previous preset"
              className="p-1 rounded-[2px] bg-[#08090C] border border-white/15 text-zinc-400 hover:text-zinc-100 hover:border-white/30 transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setPresetOpen((o) => !o);
                setSettingsOpen(false);
              }}
              aria-expanded={presetOpen}
              aria-label="Preset Browser"
              className="flex items-center justify-between gap-1.5 px-2 xl:px-2.5 py-1 bg-[#06070A] hover:bg-[#0D0F15] chassis-well rounded-[2px] text-[10px] text-zinc-100 w-[136px] xl:w-[178px] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              <span className="truncate font-mono text-[10px]">{activePreset?.name ?? 'Init Patch'}</span>
              <ChevronDown className="w-3 h-3 text-zinc-500 shrink-0" />
            </button>

            <button
              type="button"
              onClick={handleNextPreset}
              aria-label="Next Preset"
              title="Next preset"
              className="p-1 rounded-[2px] bg-[#08090C] border border-white/15 text-zinc-400 hover:text-zinc-100 hover:border-white/30 transition-colors"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            <div
              className="flex items-center bg-[#06070A] rounded-[2px] chassis-well p-[2px] ml-0.5"
              title="A/B Compare: switches between two live voice parameter snapshots"
            >
              {(['A', 'B'] as const).map((slot) => {
                const active = abSlot === slot;
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => onSelectAbSlot(slot)}
                    aria-pressed={active}
                    aria-label={`Compare Buffer ${slot}`}
                    className={`px-1.5 py-[2px] text-[9px] font-mono rounded-[2px] font-bold transition-all ${
                      active ? 'bg-zinc-200 text-zinc-950' : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    {slot}
                  </button>
                );
              })}
            </div>
          </div>

          {presetOpen && (
            <div
              role="menu"
              className="absolute top-10 right-0 w-80 bg-[#111319] border border-zinc-600/80 rounded-[3px] shadow-2xl py-2 z-50"
            >
              <div className="px-3 pb-2 border-b border-zinc-800">
                <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 mb-1.5">
                  <span className="font-regal uppercase text-zinc-200">{faceConfig.label} Presets</span>
                  <span className="text-zinc-500">{presets.length}</span>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2 top-1.5 text-zinc-500" />
                  <input
                    type="text"
                    placeholder="Filter patches…"
                    value={presetSearch}
                    onChange={(e) => setPresetSearch(e.target.value)}
                    className="w-full bg-[#07080B] border border-zinc-700 rounded-[2px] px-2.5 py-1 pl-7 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              <div className="max-h-60 overflow-y-auto px-1 pt-1">
                {filteredPresets.map((p) => {
                  const selected = p.id === activePreset?.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onSelectPreset(p);
                        setPresetOpen(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 rounded-[2px] flex items-start justify-between gap-2 hover:bg-white/[0.05] transition-colors ${
                        selected ? 'bg-white/[0.07]' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-zinc-100 truncate">{p.name}</div>
                        <div className="text-[10px] text-zinc-400 line-clamp-1">{p.description}</div>
                      </div>
                      {selected && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Zone 3: Precision Stereo Meter & Hardware Switches */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className="flex flex-col gap-[2px] w-24 xl:w-28 px-2 py-0.5 bg-[#060709] chassis-well rounded-[2px]"
            aria-label="Calibrated Stereo Peak/RMS Meter"
          >
            <div className="flex justify-between text-[9px] font-mono text-zinc-500 leading-none">
              <span>-48</span>
              <span>-12</span>
              <span>0</span>
              <span className="text-red-400 font-bold">+3</span>
            </div>

            {[
              { label: 'L', level: levelL, peak: peakL },
              { label: 'R', level: levelR, peak: peakR },
            ].map((ch) => {
              const totalCells = 16;
              const activeCells = Math.round(Math.min(1, ch.level) * totalCells);
              const peakCell = ch.peak > 0.02 ? Math.min(totalCells - 1, Math.floor(ch.peak * totalCells)) : -1;
              return (
                <div key={ch.label} className="flex items-center gap-1">
                  <span className="text-[9px] font-mono text-zinc-500 w-2 leading-none font-semibold">
                    {ch.label}
                  </span>
                  <div className="flex-1 flex items-center gap-[1.5px] h-[4.5px]">
                    {Array.from({ length: totalCells }, (_, idx) => {
                      const lit = idx < activeCells;
                      const isPeakHold = idx === peakCell;
                      const color =
                        idx >= 13 ? '#EF4444' : idx >= 10 ? '#F59E0B' : '#10B981';
                      return (
                        <div
                          key={idx}
                          className="flex-1 h-full rounded-[1px]"
                          style={{
                            backgroundColor: lit || isPeakHold ? color : '#151821',
                            opacity: isPeakHold ? 1 : lit ? 0.95 : 0.75,
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onToggleMidiLearn}
            aria-pressed={midiLearnActive}
            title={
              armedParamId
                ? `Listening for MIDI CC for ${armedParamId}`
                : 'Toggle MIDI Learn mode'
            }
            className={`px-2 py-1 rounded-[2px] text-[10px] font-mono font-semibold border transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
              midiLearnActive
                ? 'bg-amber-400 text-zinc-950 border-amber-300'
                : 'bg-[#090A0E] border-white/15 text-zinc-300 hover:border-white/30 hover:text-zinc-100'
            }`}
          >
            {armedParamId ? 'CC LISTEN' : 'MIDI'}
          </button>

          {midiLearnActive && armedParamId && (
            <button
              type="button"
              onClick={() => onSimulateMidiCC(74, 96)}
              className="px-1.5 py-1 rounded-[2px] text-[10px] font-mono bg-zinc-800 hover:bg-zinc-700 text-amber-300 border border-zinc-600 whitespace-nowrap shrink-0"
              title="Bind CC 74 to armed control"
            >
              CC74
            </button>
          )}

          <button
            type="button"
            onClick={onToggleAudio}
            aria-pressed={audioEnabled}
            aria-label={audioEnabled ? 'Mute Web Audio preview' : 'Enable Web Audio preview'}
            title={audioEnabled ? 'Audio Preview On' : 'Audio Preview Muted'}
            className={`p-1 rounded-[2px] border transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 ${
              audioEnabled
                ? 'bg-[#090A0E] border-white/20 text-zinc-200 hover:text-white'
                : 'bg-[#090A0E] border-white/10 text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {audioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setSettingsOpen((s) => !s);
                setPresetOpen(false);
              }}
              aria-expanded={settingsOpen}
              aria-label="Chassis Settings and C++ Token Export"
              className="p-1 rounded-[2px] bg-[#090A0E] border border-white/15 text-zinc-300 hover:text-white hover:border-white/30 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>

            {settingsOpen && (
              <div className="absolute top-10 right-0 w-72 bg-[#111319] border border-zinc-600/80 rounded-[3px] shadow-2xl p-3.5 z-50 space-y-3">
                <div className="text-xs font-semibold text-zinc-100 border-b border-zinc-800 pb-2 flex items-center justify-between">
                  <span className="font-regal uppercase text-[11px]">Chassis & JUCE Bridge</span>
                  <span className="font-mono text-[10px] text-zinc-400">
                    {juceConnected ? 'JUCE 8 Link' : '48kHz · Standalone'}
                  </span>
                </div>

                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                  <span>Reduced Motion</span>
                  <input
                    type="checkbox"
                    checked={reducedMotion}
                    onChange={onToggleReducedMotion}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>

                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                  <span>High Contrast Mode</span>
                  <input
                    type="checkbox"
                    checked={highContrast}
                    onChange={onToggleHighContrast}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    setCppModalOpen(true);
                  }}
                  className="w-full py-1.5 px-3 bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-100 text-xs font-medium rounded-[3px] flex items-center justify-center gap-2 transition-colors"
                >
                  <Code2 className="w-3.5 h-3.5 text-amber-400" />
                  <span>Inspect C++ DesignTokens.h</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {cppModalOpen && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-6">
          <div className="bg-[#111319] border border-zinc-600/80 rounded-[3px] max-w-3xl w-full max-h-[80vh] flex flex-col shadow-2xl">
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
              <div>
                <h2 className="font-regal text-sm font-semibold text-zinc-100 uppercase">
                  Generated JUCE C++ Header (DesignTokens.h)
                </h2>
                <p className="text-xs text-zinc-400">
                  Single-source JSON tokens & lock-free DspSnapshotPacket struct for JUCE 8 WebView relays.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyCpp}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold rounded-[3px] transition-colors"
                >
                  {copiedCpp ? 'Copied' : 'Copy Header'}
                </button>
                <button
                  type="button"
                  onClick={() => setCppModalOpen(false)}
                  aria-label="Close header preview"
                  className="p-1.5 text-zinc-400 hover:text-white rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <pre className="p-4 overflow-auto text-xs font-mono text-zinc-300 leading-relaxed flex-1 bg-[#08090C]">
              {generateCppDesignTokensHeader()}
            </pre>
          </div>
        </div>
      )}
    </>
  );
};
