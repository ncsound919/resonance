import React, { useEffect, useRef, useState } from 'react';

interface HardwareSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  accentColor: string;
  onChange: (value: number) => void;
  bipolar?: boolean;
  variant?: 'machined' | 'brass' | 'vintage';
  formatValue?: (val: number) => string;
  compact?: boolean;
  showHeader?: boolean;
}

export const HardwareSlider: React.FC<HardwareSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  unit = '',
  accentColor,
  onChange,
  bipolar = false,
  variant = 'machined',
  formatValue,
  compact = false,
  showHeader = true,
}) => {
  const [dragging, setDragging] = useState(false);
  const [isFine, setIsFine] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const trackRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragStartRef = useRef<{ startX: number; startVal: number } | null>(null);

  const range = Math.max(0.0001, max - min);
  const norm = Math.max(0, Math.min(1, (value - min) / range));
  const zeroNorm = bipolar ? Math.max(0, Math.min(1, (0 - min) / range)) : 0;
  const resetVal = defaultValue ?? (bipolar ? 0 : (min + max) / 2);

  const decimals = step < 0.05 ? 2 : step < 1 ? 1 : 0;
  const displayVal = formatValue
    ? formatValue(value)
    : `${bipolar && value > 0 ? '+' : ''}${value.toFixed(decimals)}`;

  const clampAndSnap = (raw: number) => {
    const clamped = Math.max(min, Math.min(max, raw));
    const steps = Math.round((clamped - min) / step);
    const snapped = min + steps * step;
    return Number(Math.max(min, Math.min(max, snapped)).toFixed(4));
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent | MouseEvent) => {
      const track = trackRef.current;
      if (!track || !dragStartRef.current) return;
      setIsFine(e.shiftKey);
      if (e.shiftKey) {
        const dx = e.clientX - dragStartRef.current.startX;
        const deltaNorm = dx / 680;
        onChange(clampAndSnap(dragStartRef.current.startVal + deltaNorm * range));
      } else {
        const rect = track.getBoundingClientRect();
        const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        onChange(clampAndSnap(min + rel * range));
      }
    };
    const onUp = () => {
      setDragging(false);
      setIsFine(false);
      dragStartRef.current = null;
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
  }, [dragging, min, onChange, range, step]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const track = trackRef.current;
    if (!track) return;
    setIsFine(e.shiftKey);
    if (!e.shiftKey) {
      const rect = track.getBoundingClientRect();
      const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const next = clampAndSnap(min + rel * range);
      onChange(next);
      dragStartRef.current = { startX: e.clientX, startVal: next };
    } else {
      dragStartRef.current = { startX: e.clientX, startVal: value };
    }
    setDragging(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const mult = e.shiftKey ? 1 : 5;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(clampAndSnap(value + step * mult));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(clampAndSnap(value - step * mult));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(clampAndSnap(resetVal));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      setDraft(String(value));
      setEditing(true);
    }
  };

  const commitDraft = () => {
    const parsed = parseFloat(draft);
    if (!Number.isNaN(parsed)) {
      onChange(clampAndSnap(parsed));
    }
    setEditing(false);
  };

  const fillLeftPct = bipolar ? Math.min(norm, zeroNorm) * 100 : 0;
  const fillWidthPct = bipolar ? Math.abs(norm - zeroNorm) * 100 : norm * 100;

  const capGradient =
    variant === 'brass'
      ? 'linear-gradient(180deg, #F5E0A3 0%, #C8A253 48%, #8C6D2E 100%)'
      : variant === 'vintage'
      ? 'linear-gradient(180deg, #E2E8F0 0%, #94A3B8 45%, #475569 100%)'
      : 'linear-gradient(180deg, #525866 0%, #2D313B 50%, #191B22 100%)';

  return (
    <div className={`flex flex-col ${compact ? 'gap-0.5' : 'gap-1'} select-none w-full`}>
      {showHeader && (
        <div className="flex items-center justify-between gap-1.5 text-[10px] leading-none">
          <span className="font-medium text-zinc-300 truncate tracking-wide">{label}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {isFine && dragging && (
              <span className="text-[9px] font-mono uppercase bg-amber-500/20 text-amber-300 px-1 rounded-[2px]">
                FINE
              </span>
            )}
            {editing ? (
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commitDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitDraft();
                  if (e.key === 'Escape') setEditing(false);
                }}
                aria-label={`Enter ${label} value`}
                className="w-16 bg-zinc-950 border border-amber-400 text-zinc-100 text-[10.5px] font-mono tabular-nums text-right rounded px-1 py-0 focus:outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setDraft(String(value));
                  setEditing(true);
                }}
                title="Click to type exact value"
                className="font-mono tabular-nums text-zinc-200 hover:text-white font-semibold cursor-text px-1 rounded hover:bg-zinc-800/60"
              >
                {displayVal}
                {unit ? <span className="text-zinc-400 ml-0.5 font-normal">{unit}</span> : null}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Recessed Machined Fader Channel */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${displayVal} ${unit}`.trim()}
        onPointerDown={handlePointerDown}
        onDoubleClick={() => onChange(clampAndSnap(resetVal))}
        onKeyDown={handleKeyDown}
        onWheel={(e) => {
          e.preventDefault();
          const dir = e.deltaY < 0 ? 1 : -1;
          onChange(clampAndSnap(value + dir * step * (e.shiftKey ? 1 : 2)));
        }}
        title={`${label}: ${displayVal} ${unit} (Drag · Shift=Fine · DblClick=Reset)`}
        className={`relative w-full ${
          compact ? 'h-[18px]' : 'h-[22px]'
        } px-1.5 rounded-[2px] bg-[#0B0C10] border border-white/12 shadow-[inset_0_1px_3px_rgba(0,0,0,0.85)] flex items-center cursor-ew-resize group focus-visible:outline-2 focus-visible:outline-amber-400`}
      >
        {/* Top & Bottom Calibrated Micro-Scale Ticks */}
        <div className="absolute inset-x-2 top-[1px] flex items-start justify-between pointer-events-none opacity-45">
          {Array.from({ length: 11 }, (_, i) => (
            <div
              key={i}
              className={`w-px ${
                i === 0 || i === 5 || i === 10 ? 'h-[3px] bg-zinc-300/75' : 'h-[2px] bg-zinc-500/70'
              }`}
            />
          ))}
        </div>

        {/* Sunken Illuminated Track Slot */}
        <div className="relative w-full h-[5px] rounded-[1px] bg-[#040507] border border-black shadow-[inset_0_1px_3px_rgba(0,0,0,0.98),0_1px_0_rgba(255,255,255,0.08)] overflow-hidden">
          <div
            className="absolute top-0 bottom-0 transition-[left,width] duration-75"
            style={{
              left: `${fillLeftPct}%`,
              width: `${fillWidthPct}%`,
              background: `linear-gradient(90deg, ${accentColor}99 0%, ${accentColor} 100%)`,
              boxShadow: `0 0 8px ${accentColor}88`,
            }}
          />
        </div>

        {/* Center Zero Detent Pip (for bipolar) */}
        {bipolar && (
          <div
            className="absolute top-0.5 bottom-0.5 w-px bg-amber-300/60 pointer-events-none"
            style={{ left: `${zeroNorm * 100}%` }}
          />
        )}

        {/* Multi-Faceted Machined Console Fader Cap */}
        <div
          className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 ${
            compact ? 'w-[15px] h-[14px]' : 'w-[18px] h-[18px]'
          } rounded-[2px] border border-white/35 shadow-[0_2px_6px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.35)] flex items-center justify-center pointer-events-none transition-transform group-hover:scale-105`}
          style={{
            left: `calc(8px + ${norm} * (100% - 16px))`,
            background: capGradient,
          }}
        >
          {/* Concave Center Grip Saddle + Illuminated Indicator Notch */}
          <div className="w-[7px] h-[80%] rounded-[1px] bg-black/30 border-x border-white/15 flex items-center justify-center">
            <div
              className="w-[1.5px] h-[75%] rounded-full"
              style={{
                backgroundColor: variant === 'machined' ? accentColor : variant === 'brass' ? '#1C1305' : '#090A0D',
                boxShadow: variant === 'machined' ? `0 0 5px ${accentColor}` : '0 0 1px rgba(255,255,255,0.45)',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

interface VerticalFaderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  accentColor: string;
  onChange: (value: number) => void;
  heightClass?: string;
  capStyle?: 'console' | 'brass_pedal' | 'treadle';
  invertDirection?: boolean;
}

export const VerticalFader: React.FC<VerticalFaderProps> = ({
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue = min,
  unit = '',
  accentColor,
  onChange,
  heightClass = 'h-20',
  capStyle = 'console',
  invertDirection = false,
}) => {
  const [dragging, setDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<{ y: number; val: number } | null>(null);
  const range = Math.max(0.0001, max - min);
  const norm = Math.max(0, Math.min(1, (value - min) / range));

  const clampAndSnap = (raw: number) => {
    const clamped = Math.max(min, Math.min(max, raw));
    const steps = Math.round((clamped - min) / step);
    return Number(Math.max(min, Math.min(max, min + steps * step)).toFixed(4));
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent | MouseEvent) => {
      if (!startRef.current) return;
      const dy = startRef.current.y - e.clientY;
      const signedDy = invertDirection ? -dy : dy;
      const sens = e.shiftKey ? 320 : 85;
      onChange(clampAndSnap(startRef.current.val + (signedDy / sens) * range));
    };
    const onUp = () => {
      setDragging(false);
      startRef.current = null;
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
  }, [dragging, invertDirection, onChange, range, step]);

  const pct = norm * 100;
  const displayPct = Math.round(pct);

  return (
    <div className="flex flex-col items-center gap-1 select-none">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={(e) => {
          e.preventDefault();
          startRef.current = { y: e.clientY, val: value };
          setDragging(true);
        }}
        onDoubleClick={() => onChange(defaultValue)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(clampAndSnap(value + step * 5));
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(clampAndSnap(value - step * 5));
          } else if (e.key === 'Home') {
            e.preventDefault();
            onChange(defaultValue);
          }
        }}
        title={`${label}: ${displayPct}% (Drag vertical · Shift=Fine · DblClick=Reset)`}
        className={`relative w-full ${heightClass} bg-[#06070A] chassis-well rounded-[2px] flex items-center justify-center cursor-ns-resize overflow-hidden focus-visible:outline-2 focus-visible:outline-amber-400`}
      >
        {/* Left & Right Calibrated dB / Depth Scale Notches */}
        <div className="absolute inset-y-2 left-1.5 flex flex-col justify-between pointer-events-none opacity-40">
          {[0, 1, 2, 3, 4].map((t) => (
            <div key={t} className={`h-px ${t === 2 ? 'w-2.5 bg-amber-400' : 'w-1.5 bg-zinc-400'}`} />
          ))}
        </div>
        <div className="absolute inset-y-2 right-1.5 flex flex-col justify-between pointer-events-none opacity-40">
          {[0, 1, 2, 3, 4].map((t) => (
            <div key={t} className={`h-px ${t === 2 ? 'w-2.5 bg-amber-400' : 'w-1.5 bg-zinc-400'}`} />
          ))}
        </div>

        {/* Center Recessed Fader Slot */}
        <div className="w-1 h-[84%] bg-black rounded-full border border-zinc-800 relative overflow-hidden">
          <div
            className="absolute inset-x-0 bottom-0"
            style={{
              height: `${pct}%`,
              backgroundColor: accentColor,
              boxShadow: `0 0 6px ${accentColor}`,
            }}
          />
        </div>

        {/* Cap Graphic per style */}
        {capStyle === 'brass_pedal' ? (
          <div
            className="absolute left-1/2 -translate-x-1/2 w-9 rounded-b-xl border border-[#F5E0A3]/60 shadow-[0_4px_10px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.45)] flex flex-col items-center justify-end pb-1 pointer-events-none transition-all duration-75"
            style={{
              top: `${10 + norm * 48}%`,
              height: `${26 - norm * 6}px`,
              background: 'linear-gradient(180deg, #D4B26A 0%, #EFE0B6 25%, #C8A253 60%, #735720 100%)',
            }}
          >
            <div className="w-4 h-0.5 rounded-full bg-zinc-950/55" />
          </div>
        ) : (
          <div
            className="absolute left-1/2 -translate-x-1/2 w-8 h-4 rounded-[2px] border border-white/30 shadow-[0_2px_6px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.3)] flex items-center justify-center pointer-events-none"
            style={{
              bottom: `calc(5px + ${norm} * (100% - 22px))`,
              background: 'linear-gradient(180deg, #525B6B 0%, #272E3B 50%, #11151C 100%)',
            }}
          >
            <div className="w-6 h-0.5 rounded-full" style={{ backgroundColor: accentColor, boxShadow: `0 0 4px ${accentColor}` }} />
          </div>
        )}
      </div>

      <div className="w-full flex items-center justify-between gap-1 px-0.5 leading-none">
        <span className="text-[10px] text-zinc-300 font-medium truncate">{label}</span>
        <span className="text-[9.5px] font-mono tabular-nums text-zinc-400 shrink-0">
          {unit === '%' || !unit ? `${displayPct}%` : `${value.toFixed(1)}${unit}`}
        </span>
      </div>
    </div>
  );
};
