import React, { useState } from 'react';
import { midiToNoteName } from '../../state/presets';

interface WurlitzerActionInternalProps {
  note: number;
  gapMm: number;
  combOverlap: number;
  solderCents: number;
  hammerFelt: number;
  onParamChange: (id: string, value: number) => void;
  onTriggerStrike: () => void;
  reducedMotion: boolean;
  isActive: boolean;
}

export const WurlitzerActionInternal: React.FC<WurlitzerActionInternalProps> = ({
  note,
  gapMm,
  combOverlap,
  solderCents,
  hammerFelt,
  onParamChange,
  onTriggerStrike,
  reducedMotion,
  isActive,
}) => {
  const [scraping, setScraping] = useState(false);

  const reedFlex = isActive && !reducedMotion ? 16 : 0;
  const hammerLift = isActive && !reducedMotion ? -22 : 0;
  const damperLift = isActive && !reducedMotion ? -24 : 0;
  const hasDamper = note < 79;

  // Solder pyramid position along tip
  const solderX = 490 + (solderCents / 25) * 18;

  return (
    <div className="flex flex-col gap-2 bg-[#121316] p-3 rounded border border-zinc-800">
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#D95D39]" />
          <span className="font-semibold text-[#EFE6D5]">
            Wurlitzer 200A Flywheel Action & Cast Reed Bar · Note {midiToNoteName(note)}
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="text-zinc-400">
            Solder Weight:{' '}
            <strong className="text-amber-400 font-bold">
              {solderCents >= 0 ? `+${solderCents.toFixed(1)}` : solderCents.toFixed(1)} ct
            </strong>
          </span>
          <span className="text-zinc-400">
            Comb Gap: <strong className="text-[#D95D39] font-bold">{gapMm.toFixed(2)} mm</strong>
          </span>
          <span className="text-zinc-400">
            Damper:{' '}
            <strong className={hasDamper ? 'text-red-400' : 'text-zinc-500'}>
              {hasDamper ? 'Fitted' : 'None (≥G5)'}
            </strong>
          </span>
        </div>
      </div>

      <div className="relative border border-zinc-800/90 rounded bg-[#0A0B0E] overflow-hidden">
        <svg
          viewBox="0 0 680 220"
          className="w-full h-48 select-none"
          onPointerDown={() => onTriggerStrike()}
        >
          {/* Background Technical Grid */}
          <defs>
            <pattern id="wurliGrid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(255,255,255,0.03)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="680" height="220" fill="url(#wurliGrid)" />

          {/* 1. Solid Zinc-Plated Cast Iron Reed Bar Assembly (top/center) */}
          <g id="reedBar">
            {/* Massive Cast Reed Bar body */}
            <path
              d="M 50 40 L 220 40 L 210 110 L 40 110 Z"
              fill="#374151"
              stroke="#4B5563"
              strokeWidth="1.5"
            />
            {/* Precision Milled Slot for Reed Base */}
            <rect x="70" y="65" width="130" height="18" fill="#1F2937" stroke="#111827" />

            {/* High-Torque Clamping Hex Screw with Washer */}
            <rect x="115" y="52" width="22" height="6" fill="#9CA3AF" />
            <circle cx="126" cy="74" r="8" fill="#4B5563" stroke="#CBD5E1" strokeWidth="1.2" />
            <circle cx="126" cy="74" r="4" fill="#111827" />

            {/* Grounding braid to chassis */}
            <path d="M 50 74 Q 30 90 20 130" fill="none" stroke="#D97706" strokeWidth="1.5" strokeDasharray="3 2" />
          </g>

          {/* 2. Swedish Spring-Steel Reed Blade */}
          <g id="reedBlade">
            {/* Reed flex curve */}
            <path
              d={`M 130 74 Q 310 ${74 + reedFlex * 0.35} 510 ${74 + reedFlex}`}
              fill="none"
              stroke="#E2E8F0"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <path
              d={`M 130 73 Q 310 ${73 + reedFlex * 0.35} 510 ${73 + reedFlex}`}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="1.5"
            />

            {/* Pyramidal Lead-Tin Solder Tip (Tuning Weight) with File Marks */}
            <g
              transform={`translate(${solderX}, ${74 + reedFlex})`}
              className="cursor-ew-resize"
              onPointerDown={(e) => {
                e.stopPropagation();
                setScraping(true);
                const startX = e.clientX;
                const startVal = solderCents;
                const onMove = (ev: PointerEvent) => {
                  const dx = ev.clientX - startX;
                  const next = Math.max(-25, Math.min(25, Number((startVal + dx / 1.8).toFixed(1))));
                  onParamChange('wurli.solder_weight', next);
                };
                const onUp = () => {
                  setScraping(false);
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
              }}
            >
              <polygon points="-12,-8 14,0 -12,8" fill="#9CA3AF" stroke="#F1F5F9" strokeWidth="1.2" />
              {/* File scraper marks */}
              <line x1="-6" y1="-5" x2="-2" y2="5" stroke="#4B5563" strokeWidth="0.8" />
              <line x1="-2" y1="-5" x2="2" y2="5" stroke="#4B5563" strokeWidth="0.8" />
              <line x1="2" y1="-5" x2="6" y2="5" stroke="#4B5563" strokeWidth="0.8" />
              <text x="-24" y="-12" fill="#FCD34D" fontSize="8" fontFamily="JetBrains Mono" fontWeight="bold">
                Drag to File Solder (±25ct)
              </text>
            </g>
          </g>

          {/* 3. Brass Electrostatic Comb with 170V DC Bias */}
          <g id="combAssembly">
            {/* Red Ceramic Insulating Standoff */}
            <rect x="520" y="24" width="16" height="100" fill="#991B1B" stroke="#B91C1C" rx="2" />
            {/* 170V DC Orange feed wire */}
            <path d="M 528 24 L 528 10 Q 560 10 590 20" fill="none" stroke="#EA580C" strokeWidth="2" />
            <text x="540" y="18" fill="#EA580C" fontSize="8" fontFamily="JetBrains Mono" fontWeight="bold">
              170V DC
            </text>

            {/* Upper Comb Tooth */}
            <rect x="440" y="44" width="75" height="14" fill="#D4AF37" stroke="#FEF08A" strokeWidth="1" />
            {/* Lower Comb Tooth */}
            <rect x="440" y="90" width="75" height="14" fill="#D4AF37" stroke="#FEF08A" strokeWidth="1" />

            {/* Electrostatic field lines between comb teeth */}
            <line x1="470" y1="58" x2="470" y2="90" stroke="rgba(217, 93, 57, 0.4)" strokeWidth="1" strokeDasharray="2 2" />
            <line x1="495" y1="58" x2="495" y2="90" stroke="rgba(217, 93, 57, 0.4)" strokeWidth="1" strokeDasharray="2 2" />
          </g>

          {/* 4. Action Mechanism: Flywheel, Whippen & Hammer */}
          <g id="action" style={{ transform: `translate(0px, ${hammerLift}px)` }}>
            {/* Wooden Hammer Shank & Core */}
            <line x1="280" y1="190" x2="330" y2="120" stroke="#9A7B56" strokeWidth="6" strokeLinecap="round" />
            {/* Dense Felt Hammer Head (Orange/Brown felt) */}
            <ellipse cx="334" cy="116" rx="9" ry="12" fill="#B45309" stroke="#FDE68A" strokeWidth="1" />
            <text x="348" y="118" fill="#F4EFE6" fontSize="8" fontFamily="JetBrains Mono">
              {hammerFelt} Shore Hammer
            </text>
          </g>

          {/* 5. Damper Lever (Authentic: Absent if note >= 79) */}
          {hasDamper && (
            <g id="damper" style={{ transform: `translate(0px, ${damperLift}px)` }}>
              <line x1="210" y1="170" x2="250" y2="95" stroke="#9CA3AF" strokeWidth="2" />
              {/* Red Felt Damper Block */}
              <rect x="242" y="86" width="22" height="10" fill="#DC2626" stroke="#F87171" strokeWidth="0.8" />
              <text x="210" y="80" fill="#FCA5A5" fontSize="8" fontFamily="JetBrains Mono">
                Damper Felt
              </text>
            </g>
          )}

          {/* Labels & Annotations */}
          <text x="60" y="128" fill="#9CA3AF" fontSize="8" fontFamily="JetBrains Mono">Cast Reed Bar</text>
          <text x="130" y="98" fill="#D4AF37" fontSize="8" fontFamily="JetBrains Mono">Reed Clamp</text>
          <text x="440" y="38" fill="#EFE6D5" fontSize="8" fontFamily="JetBrains Mono">Pickup Comb</text>
        </svg>
      </div>
      <div className="text-[10px] text-zinc-400 flex items-center justify-between">
        <span>Click or drag the lead Solder tip to file weight. Direct electrostatic transduction generates 170V signal.</span>
        <span className="text-[#D95D39]">Capacitor Gap: {gapMm.toFixed(2)}mm · Comb Overlap: {combOverlap}%</span>
      </div>
    </div>
  );
};
