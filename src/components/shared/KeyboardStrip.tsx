import React, { useEffect, useRef, useState } from 'react';
import { DspSnapshot, InstrumentId } from '../../bridge/types';
import { midiToNoteName } from '../../state/presets';

interface KeyboardStripProps {
  activeInstrument: InstrumentId;
  accentColor: string;
  snapshot: DspSnapshot | null;
  sustainDown: boolean;
  onToggleSustain: (down: boolean) => void;
  pitchBend: number; // -1..1
  onPitchBendChange: (val: number) => void;
  modWheel: number; // 0..1
  onModWheelChange: (val: number) => void;
  onNoteOn: (note: number, velocity: number) => void;
  onNoteOff: (note: number) => void;
  inspectedNote: number;
  onSelectInspectedNote: (note: number) => void;
}

const QWERTY_MAP: Record<string, number> = {
  a: 0,
  w: 1,
  s: 2,
  e: 3,
  d: 4,
  f: 5,
  t: 6,
  g: 7,
  y: 8,
  h: 9,
  u: 10,
  j: 11,
  k: 12,
  o: 13,
  l: 14,
  p: 15,
};

function isBlackKey(midi: number): boolean {
  const pc = midi % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

export const KeyboardStrip: React.FC<KeyboardStripProps> = ({
  activeInstrument,
  accentColor,
  snapshot,
  sustainDown,
  onToggleSustain,
  pitchBend,
  onPitchBendChange,
  modWheel,
  onModWheelChange,
  onNoteOn,
  onNoteOff,
  inspectedNote,
  onSelectInspectedNote,
}) => {
  const [baseOctave, setBaseOctave] = useState(3);
  const [lastVelocity, setLastVelocity] = useState(96);
  const [activeMouseNote, setActiveMouseNote] = useState<number | null>(null);
  const qwertyActiveRef = useRef<Map<string, number>>(new Map());
  const wheelDragRef = useRef<{ type: 'pitch' | 'mod'; startY: number; startVal: number } | null>(null);

  const startMidi = 36;
  const endMidi = 91;

  const whiteKeys: number[] = [];
  const blackKeys: { midi: number; leftPct: number }[] = [];

  for (let m = startMidi; m <= endMidi; m++) {
    if (!isBlackKey(m)) whiteKeys.push(m);
  }

  const BLACK_KEY_PC_OFFSET: Record<number, number> = {
    1: 0.58, // C# slightly left of D edge
    3: 0.78, // D# slightly right
    6: 0.56, // F# slightly left
    8: 0.68, // G# centered
    10: 0.80, // A# slightly right
  };

  for (let m = startMidi; m <= endMidi; m++) {
    if (isBlackKey(m)) {
      const prevWhiteIdx = whiteKeys.indexOf(m - 1);
      if (prevWhiteIdx >= 0) {
        const offset = BLACK_KEY_PC_OFFSET[m % 12] ?? 0.68;
        const leftPct = ((prevWhiteIdx + offset) / whiteKeys.length) * 100;
        blackKeys.push({ midi: m, leftPct });
      }
    }
  }

  const activeVoiceMap = new Map<number, { velocity: number; energy: number }>();
  if (snapshot) {
    for (const v of snapshot.activeVoices) {
      activeVoiceMap.set(v.note, { velocity: v.velocity, energy: v.energy });
    }
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        onToggleSustain(true);
        return;
      }
      const key = e.key.toLowerCase();
      if (key in QWERTY_MAP) {
        const midi = baseOctave * 12 + 12 + QWERTY_MAP[key];
        qwertyActiveRef.current.set(key, midi);
        setLastVelocity(98);
        onSelectInspectedNote(midi);
        onNoteOn(midi, 98);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        onToggleSustain(false);
        return;
      }
      const key = e.key.toLowerCase();
      const midi = qwertyActiveRef.current.get(key);
      if (typeof midi === 'number') {
        qwertyActiveRef.current.delete(key);
        onNoteOff(midi);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [baseOctave, onNoteOff, onNoteOn, onSelectInspectedNote, onToggleSustain]);

  useEffect(() => {
    const onMove = (e: PointerEvent | MouseEvent) => {
      if (!wheelDragRef.current) return;
      const dy = wheelDragRef.current.startY - e.clientY;
      if (wheelDragRef.current.type === 'pitch') {
        const next = Math.max(-1, Math.min(1, wheelDragRef.current.startVal + dy / 55));
        onPitchBendChange(Number(next.toFixed(2)));
      } else {
        const next = Math.max(0, Math.min(1, wheelDragRef.current.startVal + dy / 75));
        onModWheelChange(Number(next.toFixed(2)));
      }
    };
    const onUp = () => {
      if (wheelDragRef.current?.type === 'pitch') {
        onPitchBendChange(0);
      }
      wheelDragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [onModWheelChange, onPitchBendChange]);

  const computeVelocityFromPointer = (e: React.PointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = Math.max(0.15, Math.min(1, (e.clientY - rect.top) / rect.height));
    return Math.round(28 + relY * 99);
  };

  const velocityColor = (velNorm: number) => {
    if (velNorm > 0.82) return '#EF4444';
    if (velNorm > 0.55) return accentColor;
    return '#60A5FA';
  };

  return (
    <footer className="h-[96px] shrink-0 bg-[#08090C] border-t border-white/15 chassis-bevel px-3 py-1.5 flex items-stretch gap-2.5 select-none z-20 relative">
      {/* Left Cheek Block: Recessed Pitch / Mod Wheels & Keybed Controls */}
      <div className="flex items-center gap-2.5 shrink-0 px-2.5 py-1 bg-[#101218] chassis-well rounded-[2px]">
        {/* Pitch Wheel */}
        <div className="flex flex-col items-center gap-0.5">
          <div
            role="slider"
            tabIndex={0}
            aria-label="Pitch Bend Wheel"
            aria-valuemin={-1}
            aria-valuemax={1}
            aria-valuenow={pitchBend}
            onPointerDown={(e) => {
              e.preventDefault();
              wheelDragRef.current = { type: 'pitch', startY: e.clientY, startVal: pitchBend };
            }}
            onDoubleClick={() => onPitchBendChange(0)}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 0.05 : 0.15;
              if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                e.preventDefault();
                onPitchBendChange(Number(Math.min(1, pitchBend + step).toFixed(2)));
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                e.preventDefault();
                onPitchBendChange(Number(Math.max(-1, pitchBend - step).toFixed(2)));
              } else if (e.key === 'Home') {
                e.preventDefault();
                onPitchBendChange(0);
              }
            }}
            className="w-6 h-[62px] bg-[#040507] border border-white/15 rounded-[2px] relative overflow-hidden cursor-ns-resize shadow-[inset_0_2px_7px_rgba(0,0,0,0.96)] focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            {/* Cylindrical wheel rib shading */}
            <div
              className="absolute inset-x-0.5 inset-y-0.5 rounded-[1px] pointer-events-none"
              style={{
                background:
                  'linear-gradient(180deg, #090A0D 0%, #1F222A 46%, #2B303A 50%, #171920 56%, #07080B 100%)',
              }}
            />
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-px bg-amber-400/55 z-10" />
            <div
              className="absolute inset-x-0.5 h-3.5 rounded-[1px] border border-amber-200/40 bg-gradient-to-b from-zinc-400 via-zinc-700 to-zinc-950 shadow-[0_2px_5px_rgba(0,0,0,0.9)] flex items-center justify-center z-10"
              style={{
                top: `${50 - pitchBend * 36}%`,
                transform: 'translateY(-50%)',
              }}
            >
              <div className="w-3.5 h-0.5 bg-amber-300 rounded-full shadow-[0_0_4px_rgba(252,211,77,0.7)]" />
            </div>
            <div className="absolute inset-y-0 left-0 right-0 flex flex-col justify-between py-1 pointer-events-none opacity-25">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="h-px bg-zinc-400 w-full" />
              ))}
            </div>
          </div>
          <span className="text-[9px] font-mono uppercase text-zinc-400 tracking-wider leading-none">
            Pitch
          </span>
        </div>

        {/* Mod Wheel */}
        <div className="flex flex-col items-center gap-0.5">
          <div
            role="slider"
            tabIndex={0}
            aria-label="Modulation Wheel"
            aria-valuemin={0}
            aria-valuemax={1}
            aria-valuenow={modWheel}
            onPointerDown={(e) => {
              e.preventDefault();
              wheelDragRef.current = { type: 'mod', startY: e.clientY, startVal: modWheel };
            }}
            onDoubleClick={() => onModWheelChange(0)}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 0.04 : 0.1;
              if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                e.preventDefault();
                onModWheelChange(Number(Math.min(1, modWheel + step).toFixed(2)));
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                e.preventDefault();
                onModWheelChange(Number(Math.max(0, modWheel - step).toFixed(2)));
              } else if (e.key === 'Home') {
                e.preventDefault();
                onModWheelChange(0);
              }
            }}
            className="w-6 h-[62px] bg-[#040507] border border-white/15 rounded-[2px] relative overflow-hidden cursor-ns-resize shadow-[inset_0_2px_7px_rgba(0,0,0,0.96)] focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <div
              className="absolute inset-x-0.5 inset-y-0.5 rounded-[1px] pointer-events-none"
              style={{
                background:
                  'linear-gradient(180deg, #090A0D 0%, #1F222A 46%, #2B303A 50%, #171920 56%, #07080B 100%)',
              }}
            />
            <div
              className="absolute inset-x-0 bottom-0 opacity-35"
              style={{
                height: `${modWheel * 100}%`,
                backgroundColor: accentColor,
              }}
            />
            <div
              className="absolute inset-x-0.5 h-3.5 rounded-[1px] border border-zinc-300/60 bg-gradient-to-b from-zinc-400 via-zinc-700 to-zinc-950 shadow-[0_2px_5px_rgba(0,0,0,0.9)] flex items-center justify-center z-10"
              style={{
                bottom: `${modWheel * 76}%`,
              }}
            >
              <div
                className="w-3.5 h-0.5 rounded-full"
                style={{ backgroundColor: accentColor, boxShadow: `0 0 5px ${accentColor}` }}
              />
            </div>
            <div className="absolute inset-y-0 left-0 right-0 flex flex-col justify-between py-1 pointer-events-none opacity-25">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="h-px bg-zinc-400 w-full" />
              ))}
            </div>
          </div>
          <span className="text-[9px] font-mono uppercase text-zinc-400 tracking-wider leading-none">
            Mod
          </span>
        </div>

        {/* Octave, Sustain & Inspected Note Block */}
        <div className="flex flex-col justify-between h-[70px] pl-2 border-l border-white/12">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setBaseOctave((o) => Math.max(1, o - 1))}
              className="px-1.5 py-0.5 text-[9.5px] font-mono bg-[#07080B] border border-white/15 rounded-[2px] text-zinc-300 hover:text-white"
              aria-label="Octave Down"
            >
              -8va
            </button>
            <span className="text-[10px] font-mono tabular-nums text-zinc-200 font-semibold w-6 text-center">
              C{baseOctave}
            </span>
            <button
              type="button"
              onClick={() => setBaseOctave((o) => Math.min(5, o + 1))}
              className="px-1.5 py-0.5 text-[9.5px] font-mono bg-[#07080B] border border-white/15 rounded-[2px] text-zinc-300 hover:text-white"
              aria-label="Octave Up"
            >
              +8va
            </button>
          </div>

          <button
            type="button"
            onClick={() => onToggleSustain(!sustainDown)}
            aria-pressed={sustainDown}
            className={`px-2 py-1 rounded-[2px] text-[10px] font-mono font-semibold border flex items-center justify-between gap-1.5 transition-all ${
              sustainDown
                ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                : 'bg-[#07080B] border-white/15 text-zinc-300 hover:text-white'
            }`}
          >
            <div
              className="w-2 h-2.5 rounded-t-[1px] bg-gradient-to-b from-[#E6C27A] to-[#8C6A29] border border-amber-300/40 transition-transform"
              style={{
                transform: sustainDown ? 'rotate(16deg) scaleY(0.85)' : 'none',
              }}
            />
            <span>SUSTAIN</span>
          </button>

          <div className="text-[9.5px] font-mono tabular-nums text-zinc-400 flex items-center justify-between gap-1">
            <span className="text-zinc-200 font-semibold">{midiToNoteName(inspectedNote)}</span>
            <span>V{lastVelocity}</span>
          </div>
        </div>
      </div>

      {/* Full-Height Sculpted Ebony & Ivory Keybed */}
      <div className="relative flex-1 bg-[#050608] chassis-well rounded-[2px] overflow-hidden border border-black">
        {/* Braided Crimson Wool Keybed Felt Strip + Fallboard Cast Shadow */}
        <div
          className="absolute top-0 inset-x-0 h-[5px] z-20 pointer-events-none border-b border-black/80"
          style={{
            background:
              'repeating-linear-gradient(90deg, #8F1A1A 0px, #A92323 2px, #681111 4px), linear-gradient(180deg, #B91C1C 0%, #581010 100%)',
          }}
        />
        <div className="absolute top-[5px] inset-x-0 h-[6px] bg-gradient-to-b from-black/45 to-transparent z-10 pointer-events-none" />

        {/* Wurlitzer Damperless Zone Marker along the Top Rail */}
        {activeInstrument === 'wurlitzer' && (
          <div
            className="absolute top-0 bottom-0 right-0 bg-[#D95D39]/10 border-l border-[#D95D39]/80 pointer-events-none z-20 flex items-start justify-end px-1.5 pt-1.5"
            style={{
              left: `${(whiteKeys.indexOf(79) / whiteKeys.length) * 100}%`,
            }}
          >
            <span className="text-[8.5px] font-mono uppercase tracking-wider text-[#F4A28C] bg-[#160D0B]/90 px-1 rounded-[2px] border border-[#D95D39]/50">
              Free Sustain ≥ G5
            </span>
          </div>
        )}

        {/* Sculpted White Keys with Ivory Top Bevel & Front Vertical Lip */}
        <div className="flex h-full w-full pt-[4px] pb-[2px] bg-[#0B0C10]">
          {whiteKeys.map((midi) => {
            const voice = activeVoiceMap.get(midi);
            const isPressed = Boolean(voice) || activeMouseNote === midi;
            const velNorm = voice?.velocity ?? 0;
            const isC = midi % 12 === 0;
            const isInspected = inspectedNote === midi;
            const pressColor = velocityColor(velNorm);

            return (
              <button
                key={midi}
                type="button"
                aria-label={`Play ${midiToNoteName(midi)}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  const vel = computeVelocityFromPointer(e);
                  setLastVelocity(vel);
                  setActiveMouseNote(midi);
                  onSelectInspectedNote(midi);
                  onNoteOn(midi, vel);
                }}
                onPointerUp={() => {
                  if (activeMouseNote === midi) {
                    setActiveMouseNote(null);
                    onNoteOff(midi);
                  }
                }}
                onPointerLeave={() => {
                  if (activeMouseNote === midi) {
                    setActiveMouseNote(null);
                    onNoteOff(midi);
                  }
                }}
                className="relative flex-1 h-full border-r border-black/85 last:border-r-0 flex flex-col justify-end items-center rounded-b-[3px] transition-transform duration-75 focus-visible:outline-2 focus-visible:outline-amber-400 overflow-hidden"
                style={{
                  transform: isPressed ? 'translateY(2px)' : 'none',
                  background: isPressed
                    ? 'linear-gradient(180deg, #C9C3B8 0%, #DDD7CA 55%, #B8B0A1 92%, #8B8375 100%)'
                    : 'linear-gradient(180deg, #EDE9DF 0%, #FAF8F2 18%, #F4EFE4 76%, #E3DDD0 91%, #B6AE9E 100%)',
                  boxShadow: isPressed
                    ? `inset 0 5px 8px rgba(0,0,0,0.45), inset 0 -2px 0 rgba(0,0,0,0.4), inset 0 0 0 1px ${pressColor}88`
                    : 'inset 1px 0 0 rgba(255,255,255,0.85), inset -1px 0 0 rgba(0,0,0,0.14), inset 0 -4px 0 rgba(128,118,100,0.32)',
                }}
              >
                {/* Velocity Illumination Accent Bar at Keybed Crest */}
                {isPressed && (
                  <div
                    className="absolute top-0 inset-x-0 h-[3px]"
                    style={{
                      backgroundColor: pressColor,
                      boxShadow: `0 0 8px ${pressColor}`,
                    }}
                  />
                )}

                {/* Ivory Key Front Lip Bevel Seam */}
                <div className="w-full px-0.5 pb-[3px] flex flex-col items-center relative z-10">
                  {isInspected && (
                    <span
                      className="w-2.5 h-[3px] rounded-full mb-0.5 shadow-sm"
                      style={{ backgroundColor: accentColor }}
                    />
                  )}
                  {isC && (
                    <span className="text-[8.5px] font-mono text-zinc-700 font-bold leading-none tracking-tighter">
                      {midiToNoteName(midi)}
                    </span>
                  )}
                </div>

                {/* Front Escutcheon Shadow Line separating top face from vertical front wall */}
                <div className="absolute bottom-[4px] inset-x-0 h-px bg-black/15 pointer-events-none" />
              </button>
            );
          })}
        </div>

        {/* Chamfered Satin-Ebony Black Keys */}
        {blackKeys.map(({ midi, leftPct }) => {
          const voice = activeVoiceMap.get(midi);
          const isPressed = Boolean(voice) || activeMouseNote === midi;
          const velNorm = voice?.velocity ?? 0;
          const keyWidthPct = (0.62 / whiteKeys.length) * 100;
          const pressColor = velocityColor(velNorm);

          return (
            <button
              key={midi}
              type="button"
              aria-label={`Play ${midiToNoteName(midi)}`}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const vel = computeVelocityFromPointer(e);
                setLastVelocity(vel);
                setActiveMouseNote(midi);
                onSelectInspectedNote(midi);
                onNoteOn(midi, vel);
              }}
              onPointerUp={() => {
                if (activeMouseNote === midi) {
                  setActiveMouseNote(null);
                  onNoteOff(midi);
                }
              }}
              onPointerLeave={() => {
                if (activeMouseNote === midi) {
                  setActiveMouseNote(null);
                  onNoteOff(midi);
                }
              }}
              className="absolute top-[4px] h-[61%] rounded-b-[3px] border-x border-b border-black z-10 transition-transform duration-75 focus-visible:outline-2 focus-visible:outline-amber-400 overflow-hidden"
              style={{
                left: `${leftPct}%`,
                width: `${keyWidthPct}%`,
                transform: isPressed ? 'translateY(2px)' : 'none',
                background: isPressed
                  ? 'linear-gradient(180deg, #1E2026 0%, #14151A 82%, #090A0D 100%)'
                  : 'linear-gradient(180deg, #2D313A 0%, #1B1D23 76%, #0D0E12 100%)',
                boxShadow: isPressed
                  ? `0 1px 2px rgba(0,0,0,0.85), inset 0 2px 5px rgba(0,0,0,0.9), inset 0 -1px 0 ${pressColor}`
                  : '1px 4px 6px rgba(0,0,0,0.85), -1px 2px 3px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.22)',
              }}
            >
              {/* Raised Ebony Top Plateau with Angled Side Chamfers */}
              <div
                className="absolute top-[2px] left-[2px] right-[2px] bottom-[6px] rounded-[1px] pointer-events-none"
                style={{
                  background: isPressed
                    ? 'linear-gradient(180deg, #14161B 0%, #1C1E25 100%)'
                    : 'linear-gradient(180deg, #282B33 0%, #16181E 65%, #111318 100%)',
                  boxShadow: isPressed
                    ? 'none'
                    : 'inset 1px 0 0 rgba(255,255,255,0.12), inset -1px 0 0 rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.18)',
                }}
              />
              {/* Front Sloped Nose Highlight */}
              <div
                className="absolute bottom-[1px] left-[1px] right-[1px] h-[5px] rounded-b-[2px] pointer-events-none"
                style={{
                  background: isPressed
                    ? `linear-gradient(180deg, ${pressColor}66 0%, ${pressColor}CC 100%)`
                    : 'linear-gradient(180deg, rgba(255,255,255,0.14) 0%, rgba(0,0,0,0.65) 100%)',
                }}
              />
            </button>
          );
        })}
      </div>
    </footer>
  );
};
