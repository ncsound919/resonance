import React, { useState } from 'react';
import { BellFamily, BellMallet } from '../../bridge/types';

interface BellsInternalProps {
  bellFamily: BellFamily;
  bellMallet: BellMallet;
  onMalletChange: (mallet: BellMallet) => void;
  strikePos: number;
  clapperMass: number;
  onTriggerStrike: () => void;
  reducedMotion: boolean;
  isActive: boolean;
}

export const BellsInternal: React.FC<BellsInternalProps> = ({
  bellFamily,
  bellMallet,
  onMalletChange,
  strikePos,
  clapperMass,
  onTriggerStrike,
  reducedMotion,
  isActive,
}) => {
  const [activeTab, setActiveTab] = useState<'profile' | 'chladni' | 'steelpan'>(
    bellFamily === 'steelpan' ? 'steelpan' : 'profile'
  );

  const clapperSwing = isActive && !reducedMotion ? 18 : 0;
  const rippleGlow = isActive && !reducedMotion ? 'opacity-100' : 'opacity-40';

  return (
    <div className="flex flex-col gap-2 bg-[#0E1312] p-3 rounded border border-[#273531]">
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#4B9F8D]" />
          <span className="font-semibold text-[#E6DFD3]">
            {bellFamily === 'steelpan'
              ? 'Caribbean Steelpan Concave Basin & Harmonics'
              : 'Bell Foundry Acoustic Profile & Modal Nodal Lines'}
          </span>
        </div>
        {/* Sub-tab navigation */}
        <div className="flex items-center gap-1 bg-[#070A09] p-0.5 rounded border border-[#212E2A]">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`px-2 py-0.5 text-[10px] rounded transition-colors ${
              activeTab === 'profile' ? 'bg-[#4B9F8D] text-zinc-950 font-bold' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Wall Thickness Profile
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('chladni')}
            className={`px-2 py-0.5 text-[10px] rounded transition-colors ${
              activeTab === 'chladni' ? 'bg-[#4B9F8D] text-zinc-950 font-bold' : 'text-zinc-400 hover:text-white'
            }`}
          >
            5 Chladni Modes
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('steelpan')}
            className={`px-2 py-0.5 text-[10px] rounded transition-colors ${
              activeTab === 'steelpan' ? 'bg-[#C79B52] text-zinc-950 font-bold' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Tropical Pan Basin
          </button>
        </div>
      </div>

      <div className="relative border border-[#212E2A] rounded bg-[#070A09] overflow-hidden">
        {activeTab === 'profile' && (
          <svg viewBox="0 0 680 220" className="w-full h-48 select-none" onPointerDown={() => onTriggerStrike()}>
            <defs>
              <pattern id="bellGrid" width="20" height="20" patternUnits="userSpaceOnUse">
                <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(255,255,255,0.03)" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="680" height="220" fill="url(#bellGrid)" />

            {/* Cross-section of bell wall thickness: Crown -> Shoulder -> Waist -> Sound Bow -> Lip */}
            <g id="bellCutaway">
              {/* Outer Bell Contour */}
              <path
                d="M 280 30 C 240 30 180 50 160 85 C 140 120 125 160 90 190 L 125 190 C 145 165 160 130 185 95 C 205 68 250 50 280 50 Z"
                fill="#5C482A"
                stroke="#C79B52"
                strokeWidth="1.5"
              />
              {/* Symmetrical right half */}
              <path
                d="M 400 30 C 440 30 500 50 520 85 C 540 120 555 160 590 190 L 555 190 C 535 165 520 130 495 95 C 475 68 430 50 400 50 Z"
                fill="#5C482A"
                stroke="#C79B52"
                strokeWidth="1.5"
              />

              {/* Headstock & Crown Cannons */}
              <rect x="260" y="15" width="160" height="15" fill="#3E2E20" stroke="#71543E" />
              <rect x="310" y="2" width="60" height="13" fill="#262E2B" />

              {/* Clapper Assembly swinging inside */}
              <g id="clapper" style={{ transform: `rotate(${clapperSwing}deg)`, transformOrigin: '340px 30px' }}>
                <line x1="340" y1="30" x2="340" y2="175" stroke="#475569" strokeWidth="4" />
                <circle cx="340" cy="175" r="14" fill="#334155" stroke="#94A3B8" strokeWidth="1.5" />
                <text x="360" y="178" fill="#94A3B8" fontSize="8" fontFamily="JetBrains Mono">
                  {clapperMass} kg Clapper
                </text>
              </g>

              {/* Sound Bow Callout (Point of Maximum Thickness) */}
              <circle cx="107" cy="190" r="4" fill="#F59E0B" />
              <line x1="107" y1="190" x2="40" y2="190" stroke="#F59E0B" strokeWidth="1" strokeDasharray="2 2" />
              <text x="10" y="185" fill="#FCD34D" fontSize="8" fontFamily="JetBrains Mono" fontWeight="bold">
                Sound Bow (T_max)
              </text>
              <text x="10" y="195" fill="#9CA3AF" fontSize="7" fontFamily="JetBrains Mono">
                Impact Strike Point
              </text>

              {/* Waist Callout (Thin Nodal Zone) */}
              <line x1="140" y1="130" x2="70" y2="130" stroke="#94A3B8" strokeWidth="1" strokeDasharray="2 2" />
              <text x="45" y="128" fill="#9CA3AF" fontSize="8" fontFamily="JetBrains Mono">
                Waist (Nodal Flex)
              </text>

              {/* Shoulder & Cannons */}
              <text x="120" y="65" fill="#9CA3AF" fontSize="8" fontFamily="JetBrains Mono">
                Shoulder
              </text>
              <text x="320" y="24" fill="#D4AF37" fontSize="8" fontFamily="JetBrains Mono">
                Crown
              </text>
            </g>
          </svg>
        )}

        {activeTab === 'chladni' && (
          <div className="grid grid-cols-5 gap-2 p-3 bg-[#070A09]">
            {[
              { name: '1. Hum Tone', ratio: '0.50x', nodes: '4 Meridians', desc: 'Deep octave subharmonic' },
              { name: '2. Prime', ratio: '1.00x', nodes: '4 Meridians + 1 Ring', desc: 'Fundamental strike pitch' },
              { name: '3. Tierce', ratio: '1.20x', nodes: '6 Meridians', desc: 'Minor/Major 3rd character' },
              { name: '4. Quint', ratio: '1.50x', nodes: '6 Meridians + 1 Ring', desc: 'Pure harmonic fifth' },
              { name: '5. Nominal', ratio: '2.00x', nodes: '8 Meridians', desc: 'Octave above strike tone' },
            ].map((m, idx) => (
              <div
                key={m.name}
                className="bg-[#0D1211] border border-[#212E2A] rounded p-2 flex flex-col items-center text-center gap-1.5 shadow-sm"
              >
                <div className="text-[10px] font-bold text-[#E6DFD3]">{m.name}</div>
                {/* Visual Chladni Pattern representation */}
                <svg viewBox="0 0 60 60" className="w-12 h-12">
                  <circle cx="30" cy="30" r="26" fill="#141B1A" stroke="#4B9F8D" strokeWidth="1.2" />
                  {/* Meridional Nodal Lines */}
                  {Array.from({ length: idx === 0 || idx === 1 ? 2 : idx === 4 ? 4 : 3 }).map((_, i) => {
                    const angle = (i * Math.PI) / (idx === 0 || idx === 1 ? 2 : idx === 4 ? 4 : 3);
                    const x1 = 30 + Math.cos(angle) * 26;
                    const y1 = 30 + Math.sin(angle) * 26;
                    const x2 = 30 - Math.cos(angle) * 26;
                    const y2 = 30 - Math.sin(angle) * 26;
                    return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#C79B52" strokeWidth="1.4" />;
                  })}
                  {/* Circumferential Nodal Rings */}
                  {(idx === 1 || idx === 3) && (
                    <circle cx="30" cy="30" r="15" fill="none" stroke="#E5A952" strokeWidth="1.2" strokeDasharray="2 2" />
                  )}
                </svg>
                <span className="text-[10px] font-mono text-[#4B9F8D] font-bold">{m.ratio}</span>
                <span className="text-[8px] text-zinc-400">{m.nodes}</span>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'steelpan' && (
          <div className="p-3 bg-[#070A09] flex items-center justify-between gap-4">
            {/* Concave Oil Drum Basin with Hand-Hammered Note Dents */}
            <div className="flex-1 flex justify-center">
              <svg viewBox="0 0 240 180" className="w-64 h-44 cursor-pointer" onClick={() => onTriggerStrike()}>
                {/* 55-gallon oil drum outer rim skirt */}
                <circle cx="120" cy="90" r="82" fill="#162022" stroke="#38BDF8" strokeWidth="2.5" />
                <circle cx="120" cy="90" r="76" fill="#0C1417" stroke="#0284C7" strokeWidth="1" />
                {/* Outer Ring Note Dents (Bass / Root) */}
                {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => {
                  const rad = (deg * Math.PI) / 180;
                  const cx = 120 + Math.cos(rad) * 54;
                  const cy = 90 + Math.sin(rad) * 54;
                  return (
                    <ellipse
                      key={deg}
                      cx={cx}
                      cy={cy}
                      rx="14"
                      ry="9"
                      fill="#1E293B"
                      stroke="#38BDF8"
                      strokeWidth="1.2"
                      transform={`rotate(${deg}, ${cx}, ${cy})`}
                    />
                  );
                })}
                {/* Inner Ring Note Dents (Harmonic Octave + 5th partial basins) */}
                {[45, 135, 225, 315].map((deg) => {
                  const rad = (deg * Math.PI) / 180;
                  const cx = 120 + Math.cos(rad) * 26;
                  const cy = 90 + Math.sin(rad) * 26;
                  return (
                    <circle
                      key={deg}
                      cx={cx}
                      cy={cy}
                      r="9"
                      fill="#0369A1"
                      stroke="#BAE6FD"
                      strokeWidth="1"
                    />
                  );
                })}
                {/* Center Hub */}
                <circle cx="120" cy="90" r="7" fill="#082F49" stroke="#38BDF8" strokeWidth="1" />
                <text x="80" y="172" fill="#38BDF8" fontSize="8" fontFamily="JetBrains Mono" fontWeight="bold">
                  Trinidad 55-Gallon Dish
                </text>
              </svg>
            </div>
            <div className="w-64 space-y-2 text-[11px] text-zinc-300">
              <div className="font-bold text-[#38BDF8]">Caribbean Steelpan Physics</div>
              <p className="text-[10px] text-zinc-400">
                Each oval note-dent is cold-hammered into the sunken dish. Sinking creates dual-axis curvature giving tuned octave (2x) and octave-plus-fifth (3x) partial alignment.
              </p>
              <div className="flex items-center gap-2 pt-1 border-t border-zinc-800">
                <span className="text-[10px] font-mono text-[#F59E0B]">Mallet: Hard Rubber</span>
                <span className="text-[10px] font-mono text-zinc-400">Tuning: 440Hz Lead Pan</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mallet Selector Bar (Iron Clapper, Hard Rubber, Soft Yarn, Rosewood, Brass Beater) */}
      <div className="flex items-center justify-between pt-1 text-[11px]">
        <span className="text-zinc-400 font-medium">Excitation Mallet / Beater:</span>
        <div className="flex items-center gap-1 bg-[#070A09] p-0.5 rounded border border-[#212E2A]">
          {(
            [
              { id: 'iron_clapper', label: 'Iron Clapper' },
              { id: 'hard_rubber', label: 'Hard Rubber' },
              { id: 'soft_yarn', label: 'Soft Yarn' },
              { id: 'rosewood', label: 'Rosewood' },
              { id: 'brass_beater', label: 'Brass Rod' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onMalletChange(m.id)}
              className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                bellMallet === m.id
                  ? 'bg-[#4B9F8D] text-zinc-950 font-bold shadow-sm'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
