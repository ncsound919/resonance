import React, { useState } from 'react';
import { midiToNoteName } from '../../state/presets';

interface RhodesActionInternalProps {
  note: number;
  gapMm: number;
  symmetryMm: number;
  springPos: number;
  hammerDurometer: number;
  onParamChange: (id: string, value: number) => void;
  onTriggerStrike: () => void;
  reducedMotion: boolean;
  isActive: boolean;
}

export const RhodesActionInternal: React.FC<RhodesActionInternalProps> = ({
  note,
  gapMm,
  symmetryMm,
  springPos,
  hammerDurometer,
  onParamChange,
  onTriggerStrike,
  reducedMotion,
  isActive,
}) => {
  const [draggingTarget, setDraggingTarget] = useState<null | 'spring' | 'pickup'>(null);

  const tineFlex = isActive && !reducedMotion ? 12 : 0;
  const hammerTravel = isActive && !reducedMotion ? -24 : 0;
  const damperLift = isActive && !reducedMotion ? -20 : 0;

  // Spring X position on tine (tine runs from x: 260 to x: 520)
  const springX = 270 + (springPos / 100) * 230;

  // Pickup X & Y based on gap and symmetry
  const pickupX = 540 + ((gapMm - 0.4) / 4.1) * 45;
  const pickupY = 90 - (symmetryMm / 2.0) * 18;

  return (
    <div className="flex flex-col gap-2 bg-[#0B0D11] p-3 rounded border border-zinc-800">
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#60A5FA]" />
          <span className="font-semibold text-[#F4EFE6]">
            Rhodes Mark I Tone Generator & Escapement Assembly · Note {midiToNoteName(note)}
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="text-zinc-400">
            Pickup Gap: <strong className="text-[#60A5FA] font-bold">{gapMm.toFixed(2)} mm</strong>
          </span>
          <span className="text-zinc-400">
            Symmetry: <strong className="text-zinc-200">{symmetryMm.toFixed(2)} mm</strong>
          </span>
          <span className="text-zinc-400">
            Spring Collar: <strong className="text-amber-400">{springPos}%</strong>
          </span>
        </div>
      </div>

      <div className="relative border border-zinc-800/90 rounded bg-[#07090C] overflow-hidden">
        <svg
          viewBox="0 0 680 220"
          className="w-full h-48 select-none"
          onPointerDown={() => onTriggerStrike()}
        >
          {/* Background Technical Grid */}
          <defs>
            <pattern id="rhodesGrid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(255,255,255,0.03)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="680" height="220" fill="url(#rhodesGrid)" />

          {/* 1. Cast Steel Tonebar Resonator Block (upper assembly) */}
          <g id="tonebarAssembly">
            {/* Tonebar Mounting Rail & Suspension Studs */}
            <rect x="60" y="25" width="220" height="12" fill="#334155" stroke="#475569" strokeWidth="1" />
            {/* Neoprene Mounting Grommets (Dual Isolation Washers) with Preload Tension Screws */}
            <rect x="90" y="37" width="16" height="14" fill="#0F172A" stroke="#1E293B" />
            <circle cx="98" cy="44" r="3" fill="#94A3B8" />
            <line x1="98" y1="20" x2="98" y2="58" stroke="#CBD5E1" strokeWidth="1.5" />

            <rect x="230" y="37" width="16" height="14" fill="#0F172A" stroke="#1E293B" />
            <circle cx="238" cy="44" r="3" fill="#94A3B8" />
            <line x1="238" y1="20" x2="238" y2="58" stroke="#CBD5E1" strokeWidth="1.5" />

            {/* Heavy Cast Twisted Tonebar Body (tapered steel counterweight) */}
            <path
              d="M 80 55 L 250 55 C 290 55 330 65 370 70 L 370 82 C 320 78 280 72 250 72 L 80 72 Z"
              fill="#64748B"
              stroke="#94A3B8"
              strokeWidth="1.5"
            />
            {/* Generator Block mounting the tine */}
            <rect x="60" y="55" width="30" height="42" fill="#475569" stroke="#64748B" strokeWidth="1.2" />
            {/* Tine Clamping Hex Bolt */}
            <circle cx="75" cy="76" r="6" fill="#1E293B" stroke="#94A3B8" />
            <circle cx="75" cy="76" r="3" fill="#F1F5F9" />
          </g>

          {/* 2. Swaged Steel Piano-Wire Tine with Tuning Spring Collar */}
          <g id="tine">
            {/* Vibrating Tine Blade */}
            <path
              d={`M 90 90 Q 280 ${90 + tineFlex * 0.4} 520 ${90 + tineFlex}`}
              fill="none"
              stroke="#E2E8F0"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
            {/* Specular highlight */}
            <path
              d={`M 90 89 Q 280 ${89 + tineFlex * 0.4} 520 ${89 + tineFlex}`}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="1.2"
            />

            {/* Draggable Tuning Spring Collar */}
            <g
              transform={`translate(${springX}, ${90 + tineFlex * ((springX - 90) / 430)})`}
              className="cursor-ew-resize"
              onPointerDown={(e) => {
                e.stopPropagation();
                setDraggingTarget('spring');
                const startX = e.clientX;
                const startVal = springPos;
                const onMove = (ev: PointerEvent) => {
                  const dx = ev.clientX - startX;
                  const next = Math.max(15, Math.min(85, Math.round(startVal + dx / 2.3)));
                  onParamChange('rhodes.spring_pos', next);
                };
                const onUp = () => {
                  setDraggingTarget(null);
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
              }}
            >
              <rect x="-8" y="-9" width="16" height="18" fill="#F59E0B" stroke="#FDE68A" strokeWidth="1.2" rx="3" />
              <line x1="-4" y1="-6" x2="-4" y2="6" stroke="#78350F" strokeWidth="1.2" />
              <line x1="0" y1="-6" x2="0" y2="6" stroke="#78350F" strokeWidth="1.2" />
              <line x1="4" y1="-6" x2="4" y2="6" stroke="#78350F" strokeWidth="1.2" />
              <text x="-22" y="-12" fill="#F59E0B" fontSize="8" fontFamily="JetBrains Mono" fontWeight="bold">
                Tuning Spring
              </text>
            </g>
          </g>

          {/* 3. Electromagnetic Pickup Assembly with Alnico V Pole Piece */}
          <g
            id="pickup"
            transform={`translate(${pickupX}, ${pickupY})`}
            className="cursor-move"
            onPointerDown={(e) => {
              e.stopPropagation();
              setDraggingTarget('pickup');
              const startX = e.clientX;
              const startY = e.clientY;
              const startGap = gapMm;
              const startSym = symmetryMm;
              const onMove = (ev: PointerEvent) => {
                const dx = ev.clientX - startX;
                const dy = startY - ev.clientY;
                const nextGap = Math.max(0.4, Math.min(4.5, Number((startGap + (dx / 45) * 4.1).toFixed(2))));
                const nextSym = Math.max(-2.0, Math.min(2.0, Number((startSym + (dy / 18) * 2.0).toFixed(2))));
                onParamChange('rhodes.pickup_gap', nextGap);
                onParamChange('rhodes.pickup_symmetry', nextSym);
              };
              const onUp = () => {
                setDraggingTarget(null);
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
              };
              window.addEventListener('pointermove', onMove);
              window.addEventListener('pointerup', onUp);
            }}
          >
            {/* Magnetic Flux Lines extending toward tine tip */}
            <path
              d="M -2 0 C -18 -12 -35 -10 -50 0 C -35 10 -18 12 -2 0"
              fill="none"
              stroke="rgba(96, 165, 250, 0.45)"
              strokeWidth="1.2"
              strokeDasharray="3 2"
            />
            {/* Alnico V Cylindrical Permanent Magnet Pole Piece */}
            <rect x="0" y="-5" width="22" height="10" fill="#CBD5E1" stroke="#F1F5F9" strokeWidth="1.2" />
            {/* Copper Wire Bobbin Winding */}
            <rect x="22" y="-14" width="46" height="28" fill="#B45309" stroke="#D97706" strokeWidth="1.5" rx="3" />
            {/* Coil winding wire texture */}
            <line x1="28" y1="-10" x2="62" y2="-10" stroke="#F59E0B" strokeWidth="0.8" />
            <line x1="28" y1="0" x2="62" y2="0" stroke="#F59E0B" strokeWidth="0.8" />
            <line x1="28" y1="10" x2="62" y2="10" stroke="#F59E0B" strokeWidth="0.8" />

            {/* Pickup Mounting Bracket with Adjustment Screw */}
            <rect x="68" y="-8" width="12" height="16" fill="#475569" stroke="#64748B" />
            <circle cx="74" cy="0" r="3" fill="#D4AF37" />

            <text x="0" y="24" fill="#60A5FA" fontSize="8" fontFamily="JetBrains Mono" fontWeight="bold">
              Alnico V Pickup
            </text>
          </g>

          {/* 4. Neoprene Graded Hammer Tip & Shank */}
          <g id="hammer" style={{ transform: `translate(0px, ${hammerTravel}px)` }}>
            {/* Wooden Hammer Shank */}
            <line x1="280" y1="210" x2="310" y2="140" stroke="#A27B5C" strokeWidth="7" strokeLinecap="round" />
            {/* Neoprene Hammer Tip (Color-coded based on Shore hardness) */}
            <path
              d="M 302 142 L 318 142 L 314 116 L 306 116 Z"
              fill={hammerDurometer > 70 ? '#EF4444' : hammerDurometer > 55 ? '#F59E0B' : '#10B981'}
              stroke="#FFFFFF"
              strokeWidth="1.2"
            />
            <text x="322" y="132" fill="#E2E8F0" fontSize="8" fontFamily="JetBrains Mono">
              {hammerDurometer} Shore Tip
            </text>
          </g>

          {/* 5. Damper Arm with Green Felt Pad */}
          <g id="damper" style={{ transform: `translate(0px, ${damperLift}px)` }}>
            <line x1="160" y1="160" x2="220" y2="105" stroke="#94A3B8" strokeWidth="2" />
            {/* Green Wool Damper Felt */}
            <rect x="215" y="96" width="22" height="9" fill="#15803D" stroke="#22C55E" strokeWidth="0.8" />
            <text x="175" y="172" fill="#86EFAC" fontSize="8" fontFamily="JetBrains Mono">
              Green Damper Felt
            </text>
          </g>

          {/* Technical Annotations */}
          <text x="60" y="112" fill="#94A3B8" fontSize="8" fontFamily="JetBrains Mono">Generator Block</text>
          <text x="140" y="50" fill="#94A3B8" fontSize="8" fontFamily="JetBrains Mono">Neoprene Grommets</text>
          <text x="440" y="78" fill="#E2E8F0" fontSize="8" fontFamily="JetBrains Mono">Tine Strike Zone</text>
        </svg>
      </div>
      <div className="text-[10px] text-zinc-400 flex items-center justify-between">
        <span>Drag the yellow Tuning Spring collar along the tine or drag the Alnico Pickup to adjust gap & symmetry.</span>
        <span className="text-[#60A5FA]">Escapement Gap: 9.5 mm · Strike Line: 44.5 mm</span>
      </div>
    </div>
  );
};
