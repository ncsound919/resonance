import React from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';
import { ParameterDef } from '../../bridge/types';
import { RotaryKnob } from './RotaryKnob';

interface MacroDrawerProps {
  title: string;
  subtitle: string;
  accentColor: string;
  voiceParams: ParameterDef[];
  allParams: Record<string, number>;
  onParamChange: (id: string, value: number) => void;
  labOpen: boolean;
  onToggleLab: () => void;
  labContent: React.ReactNode;
  extraVoiceSlot?: React.ReactNode;
  midiLearnActive: boolean;
  armedParamId: string | null;
  getMidiCC: (paramId: string) => number | undefined;
  onArmMidi: (paramId: string) => void;
  knobVariant?: 'modern' | 'vintage' | 'brass';
}

export const MacroDrawer: React.FC<MacroDrawerProps> = ({
  title,
  subtitle,
  accentColor,
  voiceParams,
  allParams,
  onParamChange,
  labOpen,
  onToggleLab,
  labContent,
  extraVoiceSlot,
  midiLearnActive,
  armedParamId,
  getMidiCC,
  onArmMidi,
  knobVariant = 'modern',
}) => {
  return (
    <section
      aria-label={`${title} Voice and Lab Controls`}
      className="relative z-30 shrink-0 bg-[#101217] surface-brushed-metal border-t border-white/15 chassis-bevel flex flex-col"
    >
      {/* Expandable Lab ("Open the Hood") Anchored Slide-Up Bay */}
      {labOpen && (
        <div
          className="absolute bottom-full left-0 right-0 z-30 bg-[#0A0C10] border-t-2 border-b border-black shadow-[0_-24px_48px_rgba(0,0,0,0.94)] flex flex-col"
          style={{ borderTopColor: accentColor }}
        >
          <div className="px-4 py-1.5 bg-[#12141B] border-b border-white/15 flex items-center justify-between">
            <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-300">
              <span className="font-regal font-semibold text-[11px] text-zinc-100 uppercase">
                {title} · Engineering Hood
              </span>
              <span className="text-zinc-600">/</span>
              <span className="text-zinc-400 text-[10px]">{subtitle}</span>
            </div>
            <button
              type="button"
              onClick={onToggleLab}
              className="px-2 py-0.5 rounded-[2px] text-[10px] font-mono uppercase tracking-wider text-zinc-300 hover:text-white bg-[#07080B] border border-white/20 hover:border-white/35 flex items-center gap-1 transition-colors"
            >
              <span>Close Hood</span>
              <ChevronDown className="w-3 h-3" />
            </button>
          </div>
          <div className="px-4 py-3 max-h-[255px] overflow-y-auto">
            {labContent}
          </div>
        </div>
      )}

      {/* Skinnier Voice Control Rail */}
      <div className="px-3.5 py-1.5 flex items-center justify-between gap-3">
        {/* Engraved Instrument Nameplate & Hood Latch */}
        <div className="shrink-0 pr-3.5 border-r border-white/12 flex items-center gap-3">
          <div className="min-w-0">
            <h2 className="font-regal text-[11.5px] font-semibold text-zinc-100 uppercase leading-none whitespace-nowrap">
              {title}
            </h2>
            <div className="text-[9px] font-mono text-zinc-400 mt-1 leading-none whitespace-nowrap tracking-wider">
              {subtitle}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleLab}
            aria-expanded={labOpen}
            className={`px-2 py-1 rounded-[2px] text-[9.5px] font-mono font-semibold uppercase tracking-wider border flex items-center gap-1.5 transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400 ${
              labOpen
                ? 'text-zinc-950 border-white/40'
                : 'bg-[#08090C] border-white/15 text-zinc-200 hover:border-white/35 hover:text-white chassis-well'
            }`}
            style={
              labOpen
                ? {
                    backgroundColor: accentColor,
                  }
                : undefined
            }
          >
            <span>Open Hood</span>
            {labOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          </button>
        </div>

        {/* Voice Macro Knobs Evenly Spaced in Skinnier Horizontal Layout */}
        <div className="flex-1 min-w-0 grid grid-flow-col auto-cols-fr items-center gap-2 px-1">
          {voiceParams.map((p) => (
            <RotaryKnob
              key={p.id}
              param={p}
              value={allParams[p.id] ?? p.default}
              accentColor={accentColor}
              onChange={onParamChange}
              size={36}
              layout="horizontal"
              variant={knobVariant}
              midiLearnActive={midiLearnActive}
              midiArmed={armedParamId === p.id}
              midiCC={getMidiCC(p.id)}
              onArmMidi={onArmMidi}
            />
          ))}
        </div>

        {extraVoiceSlot && (
          <div className="shrink-0 pl-3 border-l border-white/12">{extraVoiceSlot}</div>
        )}
      </div>
    </section>
  );
};
