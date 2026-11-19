import React, { useState } from 'react';
import { midiToNoteName } from '../../state/presets';

interface PianoActionInternalProps {
  note: number;
  shoreHardness: number;
  onShoreChange: (nextShore: number) => void;
  onTriggerStrike: () => void;
  reducedMotion: boolean;
  isActive: boolean;
}

export const PianoActionInternal: React.FC<PianoActionInternalProps> = ({
  note,
  shoreHardness,
  onShoreChange,
  onTriggerStrike,
  reducedMotion,
  isActive,
}) => {
  const [voicingZone, setVoicingZone] = useState<'crown' | 'shoulder' | 'belly'>('shoulder');
  const [punctures, setPunctures] = useState<{ x: number; y: number }[]>([]);

  const handleNeedleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const ctm = svg.getScreenCTM();
    let x = 0;
    let y = 0;
    if (ctm) {
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      x = pt.x;
      y = pt.y;
    } else {
      const rect = svg.getBoundingClientRect();
      x = ((e.clientX - rect.left) / rect.width) * 680;
      y = ((e.clientY - rect.top) / rect.height) * 220;
    }

    // Only allow needling on the hammer felt zone in SVG viewBox coordinates (x: 440..525, y: 25..90)
    if (x >= 440 && x <= 525 && y >= 25 && y <= 90) {
      setPunctures((prev) => [...prev.slice(-30), { x, y }]);
      const nextShore = Math.max(20, shoreHardness - 2);
      onShoreChange(nextShore);
      onTriggerStrike();
    }
  };

  // Hammer strike animation displacement
  const hammerLift = isActive && !reducedMotion ? -16 : 0;
  const whippenTilt = isActive && !reducedMotion ? -8 : 0;
  const jackDisplacement = isActive && !reducedMotion ? 4 : 0;
  const damperLift = isActive && !reducedMotion ? -22 : 0;

  return (
    <div className="flex flex-col gap-2 bg-[#0B0C0F] p-3 rounded border border-zinc-800">
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#C8A253]" />
          <span className="font-semibold text-[#F4EFE6]">
            Steinway Grand Repetition Action Mechanism · Key {midiToNoteName(note)}
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="text-zinc-400">
            Felt Hardness:{' '}
            <strong className="text-[#C8A253] font-bold">{shoreHardness} Shore</strong>
          </span>
          <span className="text-zinc-500">Punctures: {punctures.length}</span>
          <button
            type="button"
            onClick={() => {
              setPunctures([]);
              onShoreChange(58);
            }}
            className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px]"
          >
            Reset Felt
          </button>
        </div>
      </div>

      <div className="relative border border-zinc-800/90 rounded bg-[#07080A] overflow-hidden">
        <svg
          viewBox="0 0 680 220"
          className="w-full h-48 cursor-crosshair select-none"
          onClick={handleNeedleClick}
        >
          {/* Background Technical Grid */}
          <defs>
            <pattern id="pianoGrid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(255,255,255,0.03)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="680" height="220" fill="url(#pianoGrid)" />

          {/* 1. Key Lever & Balance Pin (bottom) */}
          <g id="keyLever">
            {/* Wooden Key Lever Body */}
            <path
              d="M 20 200 L 280 200 L 280 185 L 20 185 Z"
              fill="#8D6B4F"
              stroke="#A98463"
              strokeWidth="1.2"
            />
            {/* Balance Rail Pin & Felt Punching */}
            <rect x="135" y="198" width="10" height="18" fill="#52525B" />
            <ellipse cx="140" cy="198" rx="7" ry="2.5" fill="#DC2626" />
            <circle cx="140" cy="180" r="2.5" fill="#D4D4D8" />
            {/* Lead Counterweights embedded in key */}
            <circle cx="50" cy="192" r="4.5" fill="#3F3F46" stroke="#52525B" />
            <circle cx="75" cy="192" r="4.5" fill="#3F3F46" stroke="#52525B" />
            {/* Capstan Screw */}
            <rect x="255" y="165" width="8" height="20" fill="#D4AF37" stroke="#FDE047" strokeWidth="0.8" />
            <circle cx="259" cy="162" r="5" fill="#D4AF37" />
          </g>

          {/* 2. Whippen Assembly (pivots on capstan) */}
          <g id="whippen" style={{ transform: `translate(0px, ${whippenTilt}px)` }}>
            {/* Whippen Flange & Rail */}
            <rect x="180" y="135" width="14" height="25" fill="#4B382A" stroke="#71543E" />
            <circle cx="187" cy="145" r="2" fill="#D4AF37" />
            {/* Whippen Body */}
            <path
              d="M 187 145 L 340 148 L 335 132 L 210 135 Z"
              fill="#A27B5C"
              stroke="#C49B7A"
              strokeWidth="1.2"
            />
            {/* Capstan contact heel with felt pad */}
            <rect x="250" y="148" width="18" height="4" fill="#15803D" />

            {/* Repetition Lever & Spring */}
            <path
              d="M 230 135 L 360 115 L 358 105 L 240 120 Z"
              fill="#8D6B4F"
              stroke="#A98463"
            />
            {/* Repetition Spring */}
            <path
              d="M 270 138 Q 285 125 300 130"
              fill="none"
              stroke="#E5E7EB"
              strokeWidth="1.5"
            />

            {/* Jack (Fly) */}
            <path
              d={`M ${300 + jackDisplacement} 136 L ${305 + jackDisplacement} 92 L ${314 + jackDisplacement} 92 L ${311 + jackDisplacement} 136 Z`}
              fill="#D4AF37"
              stroke="#FEF08A"
              strokeWidth="1"
            />
            {/* Let-off Regulating Button & Felt Punching */}
            <rect x="325" y="96" width="10" height="14" fill="#52525B" />
            <circle cx="330" cy="112" r="4.5" fill="#DC2626" />
          </g>

          {/* 3. Hammer Assembly (Shank, Roller Knuckle, and Felt Head) */}
          <g id="hammerAssembly" style={{ transform: `translate(0px, ${hammerLift}px)` }}>
            {/* Hammer Flange on Action Rail */}
            <rect x="235" y="70" width="16" height="24" fill="#3B2E24" />
            <circle cx="243" cy="78" r="2.5" fill="#D4AF37" />

            {/* Hammer Shank */}
            <line x1="243" y1="78" x2="445" y2="60" stroke="#C49B7A" strokeWidth="6" strokeLinecap="round" />

            {/* Roller Knuckle (core with buckskin covering, sits on Jack tip) */}
            <circle cx="310" cy="85" r="7" fill="#EAB308" stroke="#CA8A04" strokeWidth="1" />
            <circle cx="310" cy="85" r="4.5" fill="#713F12" />

            {/* Wooden Hammer Moulding / Core */}
            <path
              d="M 440 64 L 465 52 L 485 58 L 472 74 Z"
              fill="#78350F"
              stroke="#92400E"
              strokeWidth="1.2"
            />

            {/* Magenta / Green Under-Felt Layer */}
            <path
              d="M 458 50 C 472 40 488 42 496 54 C 488 66 470 70 458 50 Z"
              fill="#047857"
              stroke="#10B981"
              strokeWidth="1"
            />

            {/* High-Grade Compressed Wool Outer Felt Head (Interactive Voicing Target!) */}
            <path
              d="M 450 48 C 470 28 508 30 520 54 C 508 78 468 80 450 48 Z"
              fill="#F5F5F4"
              stroke="#D6D3D1"
              strokeWidth="2"
              className="hover:stroke-[#C8A253] transition-colors"
            />

            {/* Voicing Needles Indicator Crosshair */}
            <text x="456" y="24" fill="#C8A253" fontSize="9" fontFamily="JetBrains Mono" fontWeight="bold">
              CLICK FELT TO VOICE (NEEDLE)
            </text>

            {/* Puncture marks on hammer felt */}
            {punctures.map((pt, idx) => (
              <circle key={idx} cx={pt.x} cy={pt.y} r="1.5" fill="#B91C1C" />
            ))}

            {/* Backcheck with Buckskin Facing (catches hammer on rebound) */}
            <rect x="360" y="145" width="8" height="32" fill="#71543E" />
            <path d="M 358 145 L 368 145 L 366 160 L 356 160 Z" fill="#DC2626" />
          </g>

          {/* 4. Damper Assembly (lifts off string when key pressed) */}
          <g id="damperAssembly" style={{ transform: `translate(0px, ${damperLift}px)` }}>
            {/* Damper Wire & Guide Rail */}
            <line x1="570" y1="45" x2="570" y2="150" stroke="#94A3B8" strokeWidth="2.5" />
            {/* Damper Wooden Head Block */}
            <rect x="555" y="38" width="30" height="12" fill="#78350F" stroke="#92400E" />
            {/* Damper Under-Felt Pad (rests directly on piano strings) */}
            <rect x="553" y="50" width="34" height="10" fill="#DC2626" stroke="#EF4444" strokeWidth="0.8" />
          </g>

          {/* 5. Tensioned Piano Strings Course (Trichord Unison) */}
          <g id="strings">
            {/* 3 steel strings representing the Trichord */}
            <line x1="420" y1="42" x2="660" y2="42" stroke="#E2E8F0" strokeWidth="2.5" />
            <line x1="420" y1="45" x2="660" y2="45" stroke="#CBD5E1" strokeWidth="2" />
            <line x1="420" y1="48" x2="660" y2="48" stroke="#94A3B8" strokeWidth="2.5" />
            {/* Agraffe string rest */}
            <rect x="420" y="36" width="6" height="18" fill="#D4AF37" />
          </g>

          {/* Component Annotation Labels */}
          <text x="25" y="178" fill="#9CA3AF" fontSize="8" fontFamily="JetBrains Mono">Key Lever</text>
          <text x="250" y="156" fill="#D4AF37" fontSize="8" fontFamily="JetBrains Mono">Capstan</text>
          <text x="180" y="128" fill="#9CA3AF" fontSize="8" fontFamily="JetBrains Mono">Whippen</text>
          <text x="290" y="80" fill="#EAB308" fontSize="8" fontFamily="JetBrains Mono">Jack / Knuckle</text>
          <text x="445" y="98" fill="#F4EFE6" fontSize="8" fontFamily="JetBrains Mono">Compressed Felt Hammer</text>
          <text x="560" y="32" fill="#DC2626" fontSize="8" fontFamily="JetBrains Mono">Damper Felt</text>
          <text x="610" y="62" fill="#E2E8F0" fontSize="8" fontFamily="JetBrains Mono">Trichord Strings</text>
        </svg>
      </div>
      <div className="text-[10px] text-zinc-400 flex items-center justify-between">
        <span>Click anywhere on the white hammer felt to prick with voicing needles and soften acoustic hardness.</span>
        <span className="text-[#C8A253]">Escapement Let-off: 1.5mm · Drop: 2.0mm</span>
      </div>
    </div>
  );
};
