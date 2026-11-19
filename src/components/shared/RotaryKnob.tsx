import React, { useEffect, useRef, useState } from 'react';
import { ParameterDef } from '../../bridge/types';

interface RotaryKnobProps {
  param: ParameterDef;
  value: number;
  accentColor: string;
  onChange: (id: string, value: number) => void;
  size?: number;
  midiLearnActive?: boolean;
  midiArmed?: boolean;
  midiCC?: number;
  onArmMidi?: (id: string) => void;
  variant?: 'modern' | 'vintage' | 'brass';
  layout?: 'vertical' | 'horizontal' | 'header';
}

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  param,
  value,
  accentColor,
  onChange,
  size = 54,
  midiLearnActive = false,
  midiArmed = false,
  midiCC,
  onArmMidi,
  variant = 'modern',
  layout = 'vertical',
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [dragging, setDragging] = useState(false);
  const [isFine, setIsFine] = useState(false);
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const range = Math.max(0.0001, param.max - param.min);
  const norm = Math.max(0, Math.min(1, (value - param.min) / range));
  const isBipolar = param.min < 0 && param.max > 0;
  const zeroNorm = isBipolar ? Math.max(0, Math.min(1, (0 - param.min) / range)) : 0;

  const startAngle = -135;
  const endAngle = 135;
  const currentAngle = startAngle + norm * (endAngle - startAngle);
  const zeroAngle = startAngle + zeroNorm * (endAngle - startAngle);

  const clampAndSnap = (raw: number) => {
    const clamped = Math.max(param.min, Math.min(param.max, raw));
    const steps = Math.round((clamped - param.min) / param.step);
    const snapped = param.min + steps * param.step;
    return Number(Math.max(param.min, Math.min(param.max, snapped)).toFixed(4));
  };

  useEffect(() => {
    if (!dragging) return;
    const handleMove = (e: PointerEvent | MouseEvent) => {
      if (!dragRef.current) return;
      setIsFine(e.shiftKey);
      const dy = dragRef.current.startY - e.clientY;
      const sensitivity = e.shiftKey ? 840 : 155;
      const deltaNorm = dy / sensitivity;
      const nextVal = clampAndSnap(dragRef.current.startVal + deltaNorm * range);
      onChange(param.id, nextVal);
    };
    const handleUp = () => {
      setDragging(false);
      setIsFine(false);
      dragRef.current = null;
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [dragging, onChange, param.id, param.max, param.min, param.step, range]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (midiLearnActive && onArmMidi) {
      e.preventDefault();
      onArmMidi(param.id);
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    setIsFine(e.shiftKey);
    dragRef.current = { startY: e.clientY, startVal: value };
    setDragging(true);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(param.id, param.default);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const mult = e.shiftKey ? 1 : 5;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(param.id, clampAndSnap(value + param.step * mult));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(param.id, clampAndSnap(value - param.step * mult));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      setDraft(String(value));
      setEditing(true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(param.id, param.default);
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    const mult = e.shiftKey ? 1 : 2;
    onChange(param.id, clampAndSnap(value + dir * param.step * mult));
  };

  const commitDraft = () => {
    const parsed = parseFloat(draft);
    if (!Number.isNaN(parsed)) {
      onChange(param.id, clampAndSnap(parsed));
    }
    setEditing(false);
  };

  const cx = size / 2;
  const cy = size / 2;
  const rTrack = size / 2 - 4.5;
  const rKnob = size / 2 - 9;
  const safeId = param.id.replace(/[^a-zA-Z0-9_-]/g, '_');

  const polarToXY = (deg: number, radius: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(rad),
      y: cy + radius * Math.sin(rad),
    };
  };

  const describeArc = (degA: number, degB: number, radius: number) => {
    const lo = Math.min(degA, degB);
    const hi = Math.max(degA, degB);
    const start = polarToXY(hi, radius);
    const end = polarToXY(lo, radius);
    const largeArcFlag = hi - lo <= 180 ? '0' : '1';
    return `M ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`;
  };

  const pointerTip = polarToXY(currentAngle, rKnob - 1.5);
  const pointerBase = polarToXY(currentAngle, rKnob * 0.34);
  const decimals = param.step < 0.05 ? 2 : param.step < 1 ? 1 : 0;
  const formattedVal = `${isBipolar && value > 0 ? '+' : ''}${value.toFixed(decimals)}`;

  // 21 Calibrated Dial Tick Marks
  const numTicks = 21;
  const ticks = Array.from({ length: numTicks }, (_, i) => {
    const tickAngle = startAngle + (i / (numTicks - 1)) * (endAngle - startAngle);
    const isMajor = i === 0 || i === Math.floor(numTicks / 2) || i === numTicks - 1 || i % 5 === 0;
    const p1 = polarToXY(tickAngle, size / 2 - 0.5);
    const p2 = polarToXY(tickAngle, size / 2 - (isMajor ? 3.8 : 2.2));
    const active = isBipolar
      ? (tickAngle >= Math.min(zeroAngle, currentAngle) - 1 &&
          tickAngle <= Math.max(zeroAngle, currentAngle) + 1)
      : tickAngle <= currentAngle + 1;
    return { p1, p2, active, isMajor };
  });

  const flutePoints =
    variant === 'vintage'
      ? Array.from({ length: 10 }, (_, i) => {
          const a = (i / 10) * 360 + currentAngle;
          return polarToXY(a, rKnob + 0.8);
        })
      : [];

  const isHorizontal = layout === 'horizontal' || layout === 'header';
  const isHeader = layout === 'header';

  const labelAndValue = (
    <div
      className={
        isHorizontal
          ? `flex flex-col ${isHeader ? 'items-start min-w-[42px]' : 'items-start min-w-0 flex-1'}`
          : 'flex flex-col items-center'
      }
    >
      <span
        className={`${
          isHeader ? 'text-[9px] font-mono uppercase tracking-wider text-zinc-400' : 'text-[10px] font-medium text-zinc-300'
        } leading-tight whitespace-nowrap truncate max-w-full group-hover:text-zinc-100 transition-colors`}
      >
        {param.label}
      </span>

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
          aria-label={`Enter ${param.label} value`}
          className="w-14 bg-zinc-950 border border-amber-400 text-zinc-100 text-[10px] font-mono tabular-nums text-left rounded-[2px] px-1 py-0 focus:outline-none"
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setDraft(String(value));
            setEditing(true);
          }}
          title="Click to type exact value"
          className={`${
            isHeader ? 'text-[10px] px-0' : 'text-[10px] px-1'
          } font-mono tabular-nums text-zinc-200 hover:text-white rounded-[2px] transition-colors cursor-text hover:bg-white/[0.06] leading-tight whitespace-nowrap`}
        >
          {formattedVal}
          {param.unit ? <span className="text-zinc-500 ml-0.5">{param.unit}</span> : null}
        </button>
      )}
    </div>
  );

  return (
    <div
      className={`select-none group ${
        isHorizontal
          ? `flex items-center ${isHeader ? 'gap-1.5' : 'gap-2 min-w-0 max-w-full'}`
          : 'flex flex-col items-center gap-[2px] min-w-[64px]'
      }`}
    >
      <div
        role="slider"
        tabIndex={0}
        aria-label={param.label}
        aria-valuemin={param.min}
        aria-valuemax={param.max}
        aria-valuenow={value}
        aria-valuetext={`${formattedVal} ${param.unit}`.trim()}
        onPointerDown={handlePointerDown}
        onDoubleClick={handleDoubleClick}
        onKeyDown={handleKeyDown}
        onWheel={handleWheel}
        title={`${param.label}: ${formattedVal} ${param.unit} (Drag · Wheel · Shift=Fine · DblClick=Reset)`}
        className={`relative shrink-0 cursor-ns-resize rounded-full transition-shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
          midiLearnActive ? 'ring-1 ring-amber-400/75' : ''
        } ${midiArmed ? 'ring-2 ring-amber-400 bg-amber-500/10' : ''}`}
        style={{ width: size, height: size }}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="overflow-visible filter drop-shadow-[0_3px_5px_rgba(0,0,0,0.85)]"
        >
          <defs>
            <radialGradient id={`knobFace-modern-${safeId}`} cx="40%" cy="32%" r="68%">
              <stop offset="0%" stopColor="#3E4452" />
              <stop offset="48%" stopColor="#1E222B" />
              <stop offset="88%" stopColor="#101218" />
              <stop offset="100%" stopColor="#07080B" />
            </radialGradient>

            <radialGradient id={`knobFace-brass-${safeId}`} cx="38%" cy="32%" r="68%">
              <stop offset="0%" stopColor="#FFF2C6" />
              <stop offset="36%" stopColor="#D7B15D" />
              <stop offset="76%" stopColor="#856526" />
              <stop offset="100%" stopColor="#3D2D0E" />
            </radialGradient>

            <radialGradient id={`knobFace-vintage-${safeId}`} cx="40%" cy="32%" r="66%">
              <stop offset="0%" stopColor="#F8FAFC" />
              <stop offset="46%" stopColor="#CBD5E1" />
              <stop offset="86%" stopColor="#64748B" />
              <stop offset="100%" stopColor="#334155" />
            </radialGradient>

            <linearGradient id={`knobBevel-${safeId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(255,255,255,0.45)" />
              <stop offset="50%" stopColor="rgba(255,255,255,0.06)" />
              <stop offset="100%" stopColor="rgba(0,0,0,0.88)" />
            </linearGradient>
          </defs>

          {ticks.map((t, i) => (
            <line
              key={i}
              x1={t.p1.x}
              y1={t.p1.y}
              x2={t.p2.x}
              y2={t.p2.y}
              stroke={
                t.active
                  ? accentColor
                  : t.isMajor
                  ? 'rgba(255,255,255,0.28)'
                  : 'rgba(255,255,255,0.1)'
              }
              strokeWidth={t.isMajor ? 1.3 : 0.85}
              strokeLinecap="round"
            />
          ))}

          {/* Recessed LED Track Groove */}
          <path
            d={describeArc(startAngle, endAngle, rTrack)}
            fill="none"
            stroke="rgba(0,0,0,0.85)"
            strokeWidth={2.6}
            strokeLinecap="round"
          />

          {/* Active Value Arc */}
          {Math.abs(currentAngle - (isBipolar ? zeroAngle : startAngle)) > 1 && (
            <path
              d={describeArc(isBipolar ? zeroAngle : startAngle, currentAngle, rTrack)}
              fill="none"
              stroke={accentColor}
              strokeWidth={2.3}
              strokeLinecap="round"
            />
          )}

          {/* Outer Socket Collar */}
          <circle
            cx={cx}
            cy={cy}
            r={rKnob + 2}
            fill="#060709"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth={0.75}
          />

          {variant === 'vintage' ? (
            <g>
              <circle cx={cx} cy={cy} r={rKnob + 1.2} fill="#14161C" stroke="#000" strokeWidth={1.1} />
              {flutePoints.map((pt, idx) => (
                <circle key={idx} cx={pt.x} cy={pt.y} r={1.7} fill="#282D38" />
              ))}
              <circle
                cx={cx}
                cy={cy}
                r={rKnob * 0.74}
                fill={`url(#knobFace-vintage-${safeId})`}
                stroke="#0F172A"
                strokeWidth={0.9}
              />
            </g>
          ) : (
            <g>
              <circle cx={cx} cy={cy} r={rKnob + 1} fill="#0D0F14" stroke="rgba(0,0,0,0.92)" strokeWidth={1.4} />
              {Array.from({ length: 28 }, (_, i) => {
                const knurlDeg = (i / 28) * 360 + currentAngle * 0.25;
                const kp1 = polarToXY(knurlDeg, rKnob + 1);
                const kp2 = polarToXY(knurlDeg, rKnob - 1);
                return (
                  <line
                    key={i}
                    x1={kp1.x}
                    y1={kp1.y}
                    x2={kp2.x}
                    y2={kp2.y}
                    stroke={variant === 'brass' ? 'rgba(245,215,130,0.26)' : 'rgba(255,255,255,0.14)'}
                    strokeWidth={0.85}
                  />
                );
              })}

              <circle
                cx={cx}
                cy={cy}
                r={rKnob - 0.5}
                fill={`url(#knobFace-${variant}-${safeId})`}
                stroke={`url(#knobBevel-${safeId})`}
                strokeWidth={1}
              />

              <circle
                cx={cx}
                cy={cy}
                r={rKnob * 0.68}
                fill="none"
                stroke={variant === 'brass' ? 'rgba(80,55,15,0.25)' : 'rgba(255,255,255,0.05)'}
                strokeWidth={0.75}
              />
            </g>
          )}

          {/* Pointer Line */}
          <line
            x1={pointerBase.x}
            y1={pointerBase.y}
            x2={pointerTip.x}
            y2={pointerTip.y}
            stroke={variant === 'brass' ? '#18140C' : variant === 'vintage' ? '#090A0D' : '#F4F4F5'}
            strokeWidth={2.2}
            strokeLinecap="round"
          />
          <circle cx={pointerTip.x} cy={pointerTip.y} r={1.15} fill={accentColor} />
        </svg>

        {typeof midiCC === 'number' && (
          <span className="absolute -top-1 -right-1.5 bg-zinc-950 border border-amber-500/80 text-[9px] font-mono font-semibold text-amber-300 px-1 rounded leading-tight">
            CC{midiCC}
          </span>
        )}

        {/* Active Drag Precision Readout only (no hover jitter) */}
        {dragging && (
          <div className="absolute -top-6 left-1/2 -translate-x-1/2 pointer-events-none z-30 bg-[#07080B]/95 border border-white/25 px-1.5 py-0.5 rounded-[2px] shadow-xl whitespace-nowrap flex items-center gap-1">
            <span className="text-[10px] font-mono tabular-nums font-semibold text-zinc-100">
              {formattedVal} {param.unit}
            </span>
            {isFine && (
              <span className="text-[9px] font-mono uppercase bg-amber-500/20 text-amber-300 px-1 rounded-[2px]">
                FINE
              </span>
            )}
          </div>
        )}
      </div>

      {labelAndValue}
    </div>
  );
};
