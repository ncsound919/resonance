import React, { useState } from 'react';
import { midiToNoteName } from '../../state/presets';

interface ClavinetActionInternalProps {
  note: number;
  pickupAPos: number;
  pickupBPos: number;
  muteBar: number;
  releaseDrop: number;
  onParamChange: (id: string, value: number) => void;
  onTriggerStrike: () => void;
  reducedMotion: boolean;
  isActive: boolean;
}

export const ClavinetActionInternal: React.FC<ClavinetActionInternalProps> = ({
  note,
  pickupAPos,
  pickupBPos,
  muteBar,
  releaseDrop,
  onParamChange,
  onTriggerStrike,
  reducedMotion,
  isActive,
}) => {
  const [tangentHeight, setTangentHeight] = useState(1.2); // mm gap

  const tangentLift = isActive && !reducedMotion ? -18 : 0;
  const stringVibe = isActive && !reducedMotion ? 10 : 0;

  return (
    <div className="flex flex-col gap-2 bg-[#101114] p-3 rounded border border-zinc-800">
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#EA580C]" />
          <span className="font-semibold text-[#F4EFE6]">
            Hohner Clavinet D6 Tangent & Anvil Key Assembly · Key {midiToNoteName(note)}
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="text-zinc-400">
            Tangent Gap: <strong className="text-amber-400 font-bold">{tangentHeight.toFixed(2)} mm</strong>
          </span>
          <span className="text-zinc-400">
            Release Drop: <strong className="text-[#FB923C] font-bold">{releaseDrop.toFixed(1)} st</strong>
          </span>
          <span className="text-zinc-400">
            Yarn Mute: <strong className="text-red-400 font-bold">{muteBar}%</strong>
          </span>
        </div>
      </div>

      <div className="relative border border-zinc-800/90 rounded bg-[#08090C] overflow-hidden">
        <svg
          viewBox="0 0 680 220"
          className="w-full h-48 select-none"
          onPointerDown={() => onTriggerStrike()}
        >
          {/* Background Technical Grid */}
          <defs>
            <pattern id="clavGrid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(255,255,255,0.03)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="680" height="220" fill="url(#clavGrid)" />

          {/* 1. Stamped Steel Keyframe & Key Lever (bottom) */}
          <g id="keyFrame">
            {/* Pressed-Steel D6 Key Lever */}
            <path
              d="M 30 190 L 320 190 L 320 178 L 30 178 Z"
              fill="#27272A"
              stroke="#52525B"
              strokeWidth="1.2"
            />
            {/* Balance Pivot Pin & Felt Washer */}
            <rect x="140" y="185" width="8" height="25" fill="#71717A" />
            <circle cx="144" cy="188" r="5" fill="#DC2626" />
            {/* Key Return Tension Spring */}
            <path d="M 90 178 Q 95 160 100 178" fill="none" stroke="#D4D4D8" strokeWidth="1.5" />
          </g>

          {/* 2. Adjustable Brass Tangent Post with Hex Locknut */}
          <g id="tangentPost" style={{ transform: `translate(0px, ${tangentLift}px)` }}>
            {/* Threaded Brass Stud */}
            <rect x="290" y="130" width="8" height="48" fill="#D4AF37" stroke="#FEF08A" strokeWidth="0.8" />
            {/* Thread grooves */}
            <line x1="290" y1="140" x2="298" y2="140" stroke="#854D0E" strokeWidth="0.8" />
            <line x1="290" y1="148" x2="298" y2="148" stroke="#854D0E" strokeWidth="0.8" />
            <line x1="290" y1="156" x2="298" y2="156" stroke="#854D0E" strokeWidth="0.8" />
            <line x1="290" y1="164" x2="298" y2="164" stroke="#854D0E" strokeWidth="0.8" />

            {/* Hexagonal Locking Nut */}
            <rect x="286" y="145" width="16" height="8" fill="#CA8A04" stroke="#FDE047" rx="1" />

            {/* Brass Tangent Chisel Tip */}
            <polygon points="288,130 300,130 294,116" fill="#FACC15" stroke="#FEF08A" strokeWidth="1" />
            <text x="306" y="138" fill="#FDE047" fontSize="8" fontFamily="JetBrains Mono" fontWeight="bold">
              Brass Tangent
            </text>
          </g>

          {/* 3. Neoprene Rubber Anvil Pad (Firm backstop string strikes against) */}
          <g id="anvilPad">
            {/* Steel Anvil Bridge Bar */}
            <rect x="260" y="70" width="70" height="14" fill="#3F3F46" stroke="#52525B" />
            {/* Molded Neoprene Rubber Pad */}
            <rect x="270" y="84" width="50" height="12" fill="#18181B" stroke="#27272A" rx="2" />
            <text x="275" y="80" fill="#9CA3AF" fontSize="8" fontFamily="JetBrains Mono">
              Rubber Anvil
            </text>
          </g>

          {/* 4. Tensioned Steel String & Hand-Braided Yarn Muting */}
          <g id="string">
            {/* Non-Speaking String Section (wrapped in red yarn mute) */}
            <line x1="40" y1="110" x2="294" y2="110" stroke="#94A3B8" strokeWidth="2" strokeDasharray="2 3" />
            {/* Hand-braided red yarn mute weave */}
            <rect x="60" y="103" width="160" height="14" fill="#991B1B" stroke="#DC2626" strokeWidth="1" rx="3" />
            <text x="90" y="113" fill="#FEE2E2" fontSize="8" fontFamily="JetBrains Mono" fontWeight="bold">
              Braided Yarn Mute ({muteBar}%)
            </text>

            {/* Speaking String Section (vibrates from tangent strike point to bridge) */}
            <path
              d={`M 294 110 Q 480 ${110 + stringVibe} 640 110`}
              fill="none"
              stroke={isActive ? '#FB923C' : '#E2E8F0'}
              strokeWidth={isActive ? 3 : 2}
            />
            {/* Bridge Pin & Tuning Peg */}
            <rect x="638" y="98" width="6" height="24" fill="#D4AF37" />
            <circle cx="641" cy="94" r="4" fill="#52525B" />
          </g>

          {/* 5. Upper (PU-A) & Lower (PU-B) Magnetic Pickups */}
          <g id="pickups">
            {/* Upper Pickup (PU-A) */}
            <rect x="460" y="55" width="22" height="42" fill="#18181B" stroke="#EA580C" strokeWidth="1.2" rx="2" />
            <circle cx="471" cy="76" r="3.5" fill="#D4D4D8" stroke="#F4F4F5" />
            <text x="456" y="50" fill="#FB923C" fontSize="8" fontFamily="JetBrains Mono" fontWeight="bold">
              PU-A ({pickupAPos}%)
            </text>

            {/* Lower Pickup (PU-B) */}
            <rect x="540" y="125" width="22" height="42" fill="#18181B" stroke="#EA580C" strokeWidth="1.2" rx="2" />
            <circle cx="551" cy="146" r="3.5" fill="#D4D4D8" stroke="#F4F4F5" />
            <text x="536" y="178" fill="#FB923C" fontSize="8" fontFamily="JetBrains Mono" fontWeight="bold">
              PU-B ({pickupBPos}%)
            </text>

            {/* Shielding Copper Foil Ground Plate */}
            <rect x="430" y="196" width="180" height="4" fill="#B45309" />
            <text x="440" y="210" fill="#B45309" fontSize="7" fontFamily="JetBrains Mono">
              Copper Shielding Plate
            </text>
          </g>

          {/* Component Labels */}
          <text x="35" y="172" fill="#9CA3AF" fontSize="8" fontFamily="JetBrains Mono">Key Lever</text>
          <text x="148" y="214" fill="#DC2626" fontSize="8" fontFamily="JetBrains Mono">Pivot</text>
          <text x="610" y="88" fill="#D4AF37" fontSize="8" fontFamily="JetBrains Mono">Bridge</text>
        </svg>
      </div>
      <div className="text-[10px] text-zinc-400 flex items-center justify-between">
        <span>The brass tangent strikes the string upward against the rubber anvil. Yarn dampens the non-speaking tail.</span>
        <span className="text-[#EA580C]">Speaking Length: 72% · Tangent Let-off: {tangentHeight.toFixed(2)}mm</span>
      </div>
    </div>
  );
};
