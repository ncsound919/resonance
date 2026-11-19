import React, { useEffect, useRef, useState } from 'react';
import {
  ClavinetStringCalibration,
  ClavPickupMode,
  ClavToneSwitches,
  DspSnapshot,
  ParameterDef,
} from '../../bridge/types';
import { midiToNoteName } from '../../state/presets';
import { MacroDrawer } from '../shared/MacroDrawer';
import { ClavinetActionInternal } from '../internals/ClavinetActionInternal';
import { HardwareSlider } from '../shared/HardwareSlider';
import { SegmentedControl, TactileButton } from '../shared/HardwareButton';
import { AnalyzerMode, UniformAnalyzer } from '../shared/UniformAnalyzer';

interface ClavinetFaceProps {
  params: Record<string, number>;
  paramDefs: ParameterDef[];
  onParamChange: (id: string, value: number) => void;
  snapshot: DspSnapshot | null;
  inspectedNote: number;
  clavTable: ClavinetStringCalibration[];
  onUpdateClavRow: (note: number, patch: Partial<ClavinetStringCalibration>) => void;
  onTriggerNote: (note: number, vel: number) => void;
  pickupMode: ClavPickupMode;
  onChangePickupMode: (mode: ClavPickupMode) => void;
  toneSwitches: ClavToneSwitches;
  onToggleToneSwitch: (key: keyof ClavToneSwitches) => void;
  pedals: { wahOn: boolean; phaserOn: boolean; compOn: boolean };
  onTogglePedal: (key: 'wahOn' | 'phaserOn' | 'compOn') => void;
  midiLearnActive: boolean;
  armedParamId: string | null;
  getMidiCC: (paramId: string) => number | undefined;
  onArmMidi: (paramId: string) => void;
  reducedMotion: boolean;
}

export const ClavinetFace: React.FC<ClavinetFaceProps> = ({
  params,
  paramDefs,
  onParamChange,
  snapshot,
  inspectedNote,
  clavTable,
  onUpdateClavRow,
  onTriggerNote,
  pickupMode,
  onChangePickupMode,
  toneSwitches,
  onToggleToneSwitch,
  pedals,
  onTogglePedal,
  midiLearnActive,
  armedParamId,
  getMidiCC,
  onArmMidi,
  reducedMotion,
}) => {
  const [labOpen, setLabOpen] = useState(false);
  const [labTab, setLabTab] = useState<'internals' | 'table'>('internals');
  const [analyzerMode, setAnalyzerMode] = useState<AnalyzerMode>('split');
  const [draggingPickup, setDraggingPickup] = useState<null | 'A' | 'B'>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const snapRef = useRef<DspSnapshot | null>(snapshot);
  snapRef.current = snapshot;

  const voiceParams = paramDefs.filter((p) => p.depth === 'voice');
  const pickupAPos = params['clav.pickup_a_pos'] ?? 16;
  const pickupBPos = params['clav.pickup_b_pos'] ?? 34;
  const muteBar = params['clav.mute_bar'] ?? 18;
  const releaseDrop = params['clav.release_drop'] ?? -3.0;
  const wahPedal = params['clav.wah_pedal'] ?? 42;

  // D6 String Bed Canvas: Tangents, Rubber Anvils, Pickups, and Comb Notch Overlay
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(200, Math.floor(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const snap = snapRef.current;
      const activeMap = new Map<number, { energy: number; disp: number }>();
      if (snap) {
        for (const v of snap.activeVoices) {
          activeMap.set(v.note, { energy: v.energy, disp: v.displacement });
        }
      }

      // 1. Matte Black Anodized Aluminium Deck
      const deckGrad = ctx.createLinearGradient(0, 0, 0, h);
      deckGrad.addColorStop(0, '#0E0F12');
      deckGrad.addColorStop(1, '#15171C');
      ctx.fillStyle = deckGrad;
      ctx.fillRect(0, 0, w, h);

      // 2. Solid American Walnut End Cheeks with Natural Grain & Brass Screws
      const cheekW = 24;
      const drawCheek = (x: number) => {
        const woodGrad = ctx.createLinearGradient(x, 0, x + cheekW, 0);
        woodGrad.addColorStop(0, '#532D15');
        woodGrad.addColorStop(0.3, '#784321');
        woodGrad.addColorStop(0.7, '#8E522B');
        woodGrad.addColorStop(1, '#532D15');
        ctx.fillStyle = woodGrad;
        ctx.fillRect(x, 0, cheekW, h);

        // Wood grain pore lines
        ctx.strokeStyle = 'rgba(40, 20, 8, 0.4)';
        ctx.lineWidth = 1;
        for (let gy = 10; gy < h; gy += 16) {
          ctx.beginPath();
          ctx.moveTo(x + 2, gy);
          ctx.lineTo(x + cheekW - 2, gy + 3);
          ctx.stroke();
        }

        // Brass wood screw (countersunk)
        const screwY = [24, h - 24];
        for (const sy of screwY) {
          ctx.fillStyle = '#C89D42';
          ctx.beginPath();
          ctx.arc(x + cheekW / 2, sy, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#3E240D';
          ctx.stroke();
          // Slot
          ctx.beginPath();
          ctx.moveTo(x + cheekW / 2 - 2.5, sy);
          ctx.lineTo(x + cheekW / 2 + 2.5, sy);
          ctx.strokeStyle = '#281506';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      };

      drawCheek(0);
      drawCheek(w - cheekW);

      const bedX = cheekW + 16;
      const bedW = w - (cheekW + 16) * 2;
      const stringTop = 22;
      const stringH = Math.max(120, h - stringTop - 34);

      // Clean Architectural Section Callouts along top edge of String Bed
      ctx.font = '600 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(244, 239, 230, 0.45)';
      ctx.fillText('YARN MUTE', bedX + 16, 14);
      ctx.textAlign = 'center';
      ctx.fillText('TANGENTS & ANVILS', bedX + bedW * 0.48, 14);
      ctx.textAlign = 'right';
      ctx.fillText('BRIDGE PINS', bedX + bedW - 12, 14);
      ctx.textAlign = 'left';

      // 3. String Bed with Tailpiece Hitch Bar, Bridge Rail, Brass Tangents & Pickups
      const tailX = bedX + 16;
      const tunerX = bedX + bedW - 12;
      const spanW = tunerX - tailX;

      // Tailpiece hitch bar & right-side tuning pin bridge rail
      ctx.fillStyle = '#272932';
      ctx.fillRect(tailX - 5, stringTop, 5, stringH);
      ctx.fillRect(tunerX, stringTop, 6, stringH);

      // Red Yarn Mute-Bar near tailpiece
      const muteW = 14 + (muteBar / 100) * 34;
      const yarnGrad = ctx.createLinearGradient(tailX, 0, tailX + muteW, 0);
      yarnGrad.addColorStop(0, '#7A1C16');
      yarnGrad.addColorStop(0.5, '#B9382C');
      yarnGrad.addColorStop(1, '#83281E');
      ctx.fillStyle = yarnGrad;
      ctx.fillRect(tailX, stringTop, muteW, stringH);
      ctx.strokeStyle = 'rgba(252, 165, 165, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(tailX, stringTop, muteW, stringH);

      ctx.font = '600 8.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#FEE2E2';
      ctx.fillText('MUTE', tailX + 3, stringTop + 12);

      const numCourses = 24;
      for (let i = 0; i < numCourses; i++) {
        const y = stringTop + 16 + (i / (numCourses - 1)) * (stringH - 26);
        const note = Math.round(32 + (i / (numCourses - 1)) * 52);
        const voice = activeMap.get(note) ?? activeMap.get(note - 1) ?? activeMap.get(note + 1);
        const isActive = Boolean(voice);
        const disp = reducedMotion ? 0 : (voice?.disp ?? 0) * 5;

        // Tangent contact position along string (proportional to pitch)
        const tangentRatio = 0.22 + ((note - 29) / 60) * 0.62;
        const tangentX = tailX + spanW * tangentRatio;

        // Non-speaking string section (deadened by yarn)
        ctx.beginPath();
        ctx.moveTo(tailX, y);
        ctx.lineTo(tangentX, y);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Speaking string section (vibrates between tangent & bridge)
        ctx.beginPath();
        ctx.moveTo(tangentX, y);
        ctx.quadraticCurveTo((tangentX + tunerX) * 0.5, y + disp, tunerX, y);
        ctx.strokeStyle = isActive ? '#FB923C' : 'rgba(226, 232, 240, 0.45)';
        ctx.lineWidth = isActive ? 2.4 : 1.1;
        ctx.stroke();

        if (isActive) {
          const midX = (tangentX + tunerX) * 0.5;
          ctx.fillStyle = '#FED7AA';
          ctx.beginPath();
          ctx.arc(midX, y + disp * 0.5, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }

        // Brass Tangent & Rubber Anvil
        ctx.fillStyle = isActive ? '#EA580C' : '#52525B';
        ctx.fillRect(tangentX - 2.5, y - 3.5, 5, 7);
        ctx.fillStyle = '#C89D42';
        ctx.fillRect(tangentX - 1.5, y - 1, 3, 2);

        // Tuning pin dot at bridge
        ctx.fillStyle = '#94A3B8';
        ctx.fillRect(tunerX + 1.5, y - 1.2, 3, 2.4);
      }

      // 5. Draggable Upper & Lower Magnetic Pickups (PU-A and PU-B)
      const pxA = tailX + spanW * (1 - pickupAPos / 100);
      const pxB = tailX + spanW * (1 - pickupBPos / 100);
      const closePickups = Math.abs(pxA - pxB) < 56;

      const drawPickup = (px: number, posPct: number, label: string, active: boolean, labelShiftX: number) => {
        ctx.fillStyle = active ? 'rgba(234, 88, 12, 0.24)' : 'rgba(82, 82, 91, 0.2)';
        ctx.fillRect(px - 8, stringTop, 16, stringH);
        ctx.strokeStyle = active ? '#EA580C' : '#71717A';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(px - 8, stringTop, 16, stringH);

        ctx.fillStyle = active ? '#FED7AA' : '#D4D4D8';
        for (let py = stringTop + 8; py < stringTop + stringH - 6; py += 14) {
          ctx.beginPath();
          ctx.arc(px, py, 2.1, 0, Math.PI * 2);
          ctx.fill();
        }

        // Label seated in reserved calibrated bottom rail
        const pillW = 54;
        const pillX = Math.max(tailX, Math.min(tunerX - pillW, px - pillW / 2 + labelShiftX));
        const pillY = stringTop + stringH + 5;
        ctx.fillStyle = active ? 'rgba(234, 88, 12, 0.2)' : 'rgba(24, 24, 27, 0.9)';
        ctx.fillRect(pillX, pillY, pillW, 15);
        ctx.strokeStyle = active ? 'rgba(251, 146, 60, 0.55)' : 'rgba(113, 113, 122, 0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(pillX, pillY, pillW, 15);
        ctx.fillStyle = active ? '#FDBA74' : '#A1A1AA';
        ctx.font = '700 9px "JetBrains Mono", monospace';
        ctx.fillText(`${label} ${posPct.toFixed(0)}%`, pillX + 5, pillY + 10.5);
      };

      drawPickup(pxA, pickupAPos, 'PU-A', pickupMode !== 'B', closePickups ? (pxA >= pxB ? 18 : -18) : 0);
      drawPickup(pxB, pickupBPos, 'PU-B', pickupMode !== 'A', closePickups ? (pxB > pxA ? 18 : -18) : 0);

      if (!reducedMotion) {
        raf = requestAnimationFrame(draw);
      }
    };

    const resizeObserver = new ResizeObserver(() => {
      if (reducedMotion) {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(draw);
      }
    });
    resizeObserver.observe(canvas);

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
    };
  }, [muteBar, pickupAPos, pickupBPos, pickupMode, reducedMotion]);

  // Dragging pickups directly along string bed
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const bedX = 40;
    const tailX = bedX + 16;
    const tunerX = rect.width - 40 - 12;
    const spanW = tunerX - tailX;

    const pxA = tailX + spanW * (1 - pickupAPos / 100);
    const pxB = tailX + spanW * (1 - pickupBPos / 100);

    if (Math.abs(x - pxA) < 20) {
      setDraggingPickup('A');
    } else if (Math.abs(x - pxB) < 20) {
      setDraggingPickup('B');
    } else {
      onTriggerNote(inspectedNote, 110);
    }
  };

  useEffect(() => {
    if (!draggingPickup) return;
    const onMove = (e: PointerEvent | MouseEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const tailX = 56;
      const tunerX = rect.width - 52;
      const spanW = tunerX - tailX;
      const pctFromBridge = (1 - (e.clientX - rect.left - tailX) / spanW) * 100;
      if (draggingPickup === 'A') {
        onParamChange('clav.pickup_a_pos', Math.max(6, Math.min(45, Number(pctFromBridge.toFixed(1)))));
      } else {
        onParamChange('clav.pickup_b_pos', Math.max(12, Math.min(60, Number(pctFromBridge.toFixed(1)))));
      }
    };
    const onUp = () => setDraggingPickup(null);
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
  }, [draggingPickup, onParamChange]);

  // Live Comb-Filter Frequency Response Curve (0..1) for UniformAnalyzer
  const combCurve = Array.from({ length: 72 }, (_, i) => {
    const fNorm = i / 71;
    const freqRatio = 0.5 + fNorm * 16;
    const respA = Math.abs(Math.sin(Math.PI * freqRatio * (pickupAPos / 100)));
    const respB = Math.abs(Math.sin(Math.PI * freqRatio * (pickupBPos / 100)));
    if (pickupMode === 'A') return respA;
    if (pickupMode === 'B') return respB;
    if (pickupMode === 'A+B') return Math.abs(respA + respB) * 0.5;
    return Math.min(1, Math.abs(respA - respB));
  });

  return (
    <div className="flex-1 flex flex-col min-h-0 surface-tolex-black">
      {/* 50/50 Split Down the Middle: D6 String Bed + Clavinet Rocker Console */}
      <div className="flex-1 min-h-0 grid grid-cols-2 chassis-split-seam">
        {/* Left Half: Full-Height D6 String Bed */}
        <div className="bg-[#0C0D10] overflow-hidden flex flex-col min-h-0 chassis-stage-frame">
          <div className="px-3 py-1.5 bg-[#15161B] border-b border-[#452E1D] chassis-bevel flex items-center justify-between gap-2 shrink-0">
            <span className="font-regal text-[11.5px] font-semibold uppercase text-[#F4EFE6] truncate">
              D6 String Bed · Tangents
            </span>
            <span className="text-[9.5px] font-mono text-zinc-400 whitespace-nowrap shrink-0">
              PU-A {pickupAPos.toFixed(0)}% · PU-B {pickupBPos.toFixed(0)}%
            </span>
          </div>

          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            className="w-full flex-1 min-h-0 cursor-ew-resize"
            title="Click strings to strike key, drag PU-A or PU-B to shift pickup comb filter notches"
          />
        </div>

        {/* Right Half: Split Analyzer + D6 Rocker Bank & Effects Strip */}
        <div className="bg-[#121318] flex flex-col divide-y divide-[#452E1D] min-h-0 overflow-hidden chassis-stage-frame">
          {/* Zone 1: Uniform Pickup Waveform & Comb-Filter Analyzer */}
          <UniformAnalyzer
            title="D6 · Pickup & Comb"
            accentColor="#EA580C"
            secondaryColor="#FED7AA"
            readout={`Drop ${releaseDrop.toFixed(1)} st`}
            mode={analyzerMode}
            onModeChange={setAnalyzerMode}
            waveform={snapshot?.outputScope}
            waveLegend={`Pickup [${pickupMode}] Output`}
            spectrumLegend={`Comb [${pickupMode}] · A ${pickupAPos.toFixed(0)}% / B ${pickupBPos.toFixed(0)}%`}
            curvePoints={combCurve}
            axisLeft="200 Hz"
            axisCenter="2 kHz"
            axisRight="12 kHz"
            fillHeight
            reducedMotion={reducedMotion}
          />

          {/* Zone 2: Focused D6 Rocker Bank + Effects Strip */}
          <div className="flex-[5.5_1_0%] min-h-0 px-3 py-2 flex flex-col bg-[#15171D] overflow-hidden gap-2">
            {/* Upper D6 Rocker Switch Escutcheon Bay */}
            <div className="flex-[1.18_1_0%] min-h-0 px-2.5 py-2 bg-[#101217] chassis-well border-[#452E1D] rounded-[2px] flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <h3 className="font-regal text-[11px] font-semibold uppercase text-[#F4EFE6] whitespace-nowrap">
                  D6 Rocker Bank
                </h3>
                <SegmentedControl
                  options={['A', 'B', 'A+B', 'A-B'] as const}
                  value={pickupMode}
                  onChange={onChangePickupMode}
                  accentColor="#EA580C"
                  ariaLabel="Clavinet Pickup Mode"
                  size="xs"
                />
              </div>

              {/* Recessed Brushed-Metal Rocker Escutcheon */}
              <div className="flex-1 min-h-0 grid grid-cols-4 gap-2 p-1.5 bg-[#08090C] chassis-well rounded-[2px]">
                {(
                  [
                    { key: 'soft', label: 'SOFT', color: '#F5F5F4', edge: '#D6D3D1' },
                    { key: 'medium', label: 'MEDIUM', color: '#F5F5F4', edge: '#D6D3D1' },
                    { key: 'treble', label: 'TREBLE', color: '#FED7AA', edge: '#FDBA74' },
                    { key: 'brilliant', label: 'BRILLIANT', color: '#FB923C', edge: '#EA580C' },
                  ] as const
                ).map((sw) => {
                  const active = toneSwitches[sw.key];
                  return (
                    <button
                      key={sw.key}
                      type="button"
                      onClick={() => onToggleToneSwitch(sw.key)}
                      aria-pressed={active}
                      className="h-full min-h-0 flex flex-col items-stretch gap-1 p-1 rounded-[2px] bg-[#12141A] border border-white/10 hover:border-white/25 focus-visible:outline-2 focus-visible:outline-amber-400"
                    >
                      <div
                        className="flex-1 min-h-[26px] w-full rounded-[2px] border transition-all flex flex-col justify-between py-1 px-1 relative overflow-hidden"
                        style={{
                          background: active
                            ? `linear-gradient(180deg, ${sw.edge} 0%, ${sw.color} 68%, #A8A29E 100%)`
                            : 'linear-gradient(180deg, #32353E 0%, #23252C 62%, #16171C 100%)',
                          borderColor: active ? '#FFFFFF95' : '#4B4F5C',
                          transform: active ? 'translateY(1px)' : 'translateY(-1px)',
                          boxShadow: active
                            ? 'inset 0 2px 6px rgba(0,0,0,0.45), 0 0 8px rgba(234,88,12,0.22)'
                            : '0 2px 4px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.14)',
                        }}
                      >
                        <div className="absolute inset-x-0 top-1/2 h-px bg-black/40 pointer-events-none" />
                        <span
                          className={`text-[8px] font-mono font-bold uppercase text-center leading-none ${
                            active ? 'text-zinc-950/60' : 'text-zinc-400'
                          }`}
                        >
                          OFF
                        </span>
                        <span
                          className={`text-[8.5px] font-mono font-bold uppercase text-center leading-none ${
                            active ? 'text-zinc-950' : 'text-zinc-500'
                          }`}
                        >
                          ON
                        </span>
                      </div>
                      <span
                        className={`shrink-0 text-[9px] font-mono font-semibold tracking-tight leading-none text-center ${
                          active ? 'text-[#FED7AA]' : 'text-zinc-400'
                        }`}
                      >
                        {sw.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Lower Stompbox Deck + Paired Mute/Wah Sliders */}
            <div className="flex-1 min-h-0 px-2.5 py-2 bg-[#101217] chassis-well border-[#452E1D] rounded-[2px] flex flex-col justify-evenly gap-1.5">
              <div className="grid grid-cols-3 gap-1.5">
                <TactileButton
                  active={pedals.wahOn}
                  onClick={() => onTogglePedal('wahOn')}
                  accentColor="#EA580C"
                  ledIndicator
                  className="py-1 text-[10px]"
                >
                  CryBaby Wah
                </TactileButton>
                <TactileButton
                  active={pedals.phaserOn}
                  onClick={() => onTogglePedal('phaserOn')}
                  accentColor="#C2410C"
                  ledIndicator
                  className="py-1 text-[10px]"
                >
                  Phaser
                </TactileButton>
                <TactileButton
                  active={pedals.compOn}
                  onClick={() => onTogglePedal('compOn')}
                  accentColor="#F59E0B"
                  ledIndicator
                  className="py-1 text-[10px]"
                >
                  FET Comp
                </TactileButton>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <HardwareSlider
                  label="Yarn Mute-Bar"
                  value={muteBar}
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={18}
                  unit="%"
                  variant="vintage"
                  accentColor="#EA580C"
                  compact
                  onChange={(val) => onParamChange('clav.mute_bar', val)}
                />

                <HardwareSlider
                  label="Wah Treadle"
                  value={wahPedal}
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={42}
                  variant="vintage"
                  accentColor="#EA580C"
                  compact
                  formatValue={(v) =>
                    `${v.toFixed(0)}% · ${snapshot?.clavinet.wahCutoffHz ?? 1200}Hz`
                  }
                  onChange={(val) => onParamChange('clav.wah_pedal', val)}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Voice Macros & Lab Drawer */}
      <MacroDrawer
        title="The Funk Machine"
        subtitle="Black Anodized · Walnut · Tangents"
        accentColor="#EA580C"
        knobVariant="vintage"
        voiceParams={voiceParams}
        allParams={params}
        onParamChange={onParamChange}
        labOpen={labOpen}
        onToggleLab={() => setLabOpen((o) => !o)}
        midiLearnActive={midiLearnActive}
        armedParamId={armedParamId}
        getMidiCC={getMidiCC}
        onArmMidi={onArmMidi}
        labContent={
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-zinc-300">
              <SegmentedControl
                options={[
                  { value: 'internals', label: 'D6 Tangent & Key Action' },
                  { value: 'table', label: '60-String Calibration Table' },
                ]}
                value={labTab}
                onChange={setLabTab}
                accentColor="#EA580C"
                ariaLabel="Clavinet Lab View"
                size="xs"
              />
              <span className="font-mono text-[11px] text-zinc-400">
                Inspected: {midiToNoteName(inspectedNote)}
              </span>
            </div>

            {labTab === 'internals' ? (
              <ClavinetActionInternal
                note={inspectedNote}
                pickupAPos={pickupAPos}
                pickupBPos={pickupBPos}
                muteBar={muteBar}
                releaseDrop={releaseDrop}
                onParamChange={onParamChange}
                onTriggerStrike={() => onTriggerNote(inspectedNote, 108)}
                reducedMotion={reducedMotion}
                isActive={Boolean(snapshot?.activeVoices.some((v) => v.note === inspectedNote))}
              />
            ) : (
              <div>
                <div className="grid grid-cols-4 gap-2 text-[11px] font-mono text-zinc-400 border-b border-zinc-800 pb-1">
                  <span>Note</span>
                  <span>Tangent Stiffness</span>
                  <span>Release Drop (st)</span>
                  <span>String Gauge (mm)</span>
                </div>
                <div className="space-y-1 max-h-36 overflow-y-auto mt-1">
                  {clavTable
                    .filter((r) => Math.abs(r.note - inspectedNote) <= 7)
                    .map((row) => (
                      <div
                        key={row.note}
                        className={`grid grid-cols-4 gap-2 items-center text-[11px] font-mono tabular-nums px-1.5 py-1 rounded-[2px] ${
                          row.note === inspectedNote ? 'bg-[#EA580C]/20 text-zinc-100 border border-[#EA580C]/40' : 'text-zinc-300'
                        }`}
                      >
                        <span className="font-bold">{midiToNoteName(row.note)}</span>
                        <input
                          type="number"
                          step={0.05}
                          value={row.tangentStiffness}
                          onChange={(e) =>
                            onUpdateClavRow(row.note, { tangentStiffness: Number(e.target.value) })
                          }
                          className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-200 w-20"
                        />
                        <input
                          type="number"
                          step={0.1}
                          value={row.releaseDropSt}
                          onChange={(e) =>
                            onUpdateClavRow(row.note, { releaseDropSt: Number(e.target.value) })
                          }
                          className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-200 w-20"
                        />
                        <span className="text-zinc-400">{row.gaugeMm.toFixed(2)}</span>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        }
      />
    </div>
  );
};
