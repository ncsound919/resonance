import React, { useEffect, useRef, useState } from 'react';
import { DspSnapshot, ParameterDef, RhodesTineCalibration } from '../../bridge/types';
import { midiToNoteName } from '../../state/presets';
import { MacroDrawer } from '../shared/MacroDrawer';
import { RhodesActionInternal } from '../internals/RhodesActionInternal';
import { HardwareSlider } from '../shared/HardwareSlider';
import { SegmentedControl } from '../shared/HardwareButton';
import { AnalyzerMode, UniformAnalyzer } from '../shared/UniformAnalyzer';

interface RhodesFaceProps {
  params: Record<string, number>;
  paramDefs: ParameterDef[];
  onParamChange: (id: string, value: number) => void;
  snapshot: DspSnapshot | null;
  inspectedNote: number;
  rhodesTable: RhodesTineCalibration[];
  onUpdateRhodesRow: (note: number, patch: Partial<RhodesTineCalibration>) => void;
  onTriggerNote: (note: number, vel: number) => void;
  midiLearnActive: boolean;
  armedParamId: string | null;
  getMidiCC: (paramId: string) => number | undefined;
  onArmMidi: (paramId: string) => void;
  reducedMotion: boolean;
}

export const RhodesFace: React.FC<RhodesFaceProps> = ({
  params,
  paramDefs,
  onParamChange,
  snapshot,
  inspectedNote,
  rhodesTable,
  onUpdateRhodesRow,
  onTriggerNote,
  midiLearnActive,
  armedParamId,
  getMidiCC,
  onArmMidi,
  reducedMotion,
}) => {
  const [labOpen, setLabOpen] = useState(false);
  const [harpView, setHarpView] = useState(false);
  const [ampModel, setAmpModel] = useState<'Suitcase 73' | 'Twin Reverb'>('Suitcase 73');
  const [draggingHandle, setDraggingHandle] = useState<null | 'pickup' | 'spring'>(null);
  const [hoveredTine, setHoveredTine] = useState<number | null>(null);
  const [labTab, setLabTab] = useState<'internals' | 'table'>('internals');
  const [analyzerMode, setAnalyzerMode] = useState<AnalyzerMode>('split');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const snapRef = useRef<DspSnapshot | null>(snapshot);
  snapRef.current = snapshot;

  const voiceParams = paramDefs.filter((p) => p.depth === 'voice');
  const gapMm = params['rhodes.pickup_gap'] ?? 1.35;
  const symMm = params['rhodes.pickup_symmetry'] ?? 0.35;
  const springPos = params['rhodes.spring_pos'] ?? 52;
  const ampBlend = params['rhodes.amp_blend'] ?? 68;
  const hammerDurometer = params['rhodes.hammer_durometer'] ?? 62;
  const tremRate = params['rhodes.tremolo_rate'] ?? 4.2;
  const tremDepth = (params['rhodes.tremolo_depth'] ?? 48) / 100;

  // Cross-Section Tine Lab Canvas
  useEffect(() => {
    if (harpView) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(220, Math.floor(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const snap = snapRef.current;
      const tineDisp = reducedMotion ? 0 : (snap?.rhodes.tineDisplacement ?? 0) * 28;
      const barDisp = reducedMotion ? 0 : (snap?.rhodes.tonebarDisplacement ?? 0) * 11;

      // 70s Sparkle silver & black vinyl lab backdrop
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#191C24');
      bg.addColorStop(0.5, '#12141A');
      bg.addColorStop(1, '#0C0D11');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Precision technical coordinate grid
      ctx.strokeStyle = 'rgba(212, 216, 223, 0.05)';
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 28) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      const mountX = w * 0.085;
      const tineBaseY = h * 0.6;
      const tineLen = w * 0.53;
      const tonebarY = h * 0.25;
      const deckY = h * 0.86;

      // Grounded Harp Frame Chassis Base Rail
      ctx.fillStyle = '#0A0B0F';
      ctx.fillRect(0, deckY, w, h - deckY);
      ctx.strokeStyle = 'rgba(212, 216, 223, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, deckY);
      ctx.lineTo(w, deckY);
      ctx.stroke();

      // Cast Aluminum Generator Mounting Block & Rubber Grommets
      ctx.fillStyle = '#373B46';
      ctx.strokeStyle = '#6B7280';
      ctx.lineWidth = 1.5;
      ctx.fillRect(mountX - 20, tonebarY - 14, 40, deckY - tonebarY + 14);
      ctx.strokeRect(mountX - 20, tonebarY - 14, 40, deckY - tonebarY + 14);

      // Neoprene mounting grommets
      ctx.fillStyle = '#111827';
      ctx.fillRect(mountX - 16, tonebarY - 10, 8, 12);
      ctx.fillRect(mountX - 16, tineBaseY + 6, 8, 12);

      // Upper Resonant Tonebar (with twisted resonant tail)
      ctx.save();
      ctx.translate(mountX, tonebarY);
      ctx.rotate(barDisp * 0.0028);
      // Main tonebar body
      ctx.fillStyle = '#9CA3AF';
      ctx.fillRect(0, -11, tineLen * 0.94, 20);
      // 90° Twisted resonant tail
      ctx.fillStyle = '#D4D8DF';
      ctx.fillRect(tineLen * 0.35, -15, tineLen * 0.59, 9);
      ctx.strokeStyle = '#E5E7EB';
      ctx.lineWidth = 1;
      ctx.strokeRect(tineLen * 0.35, -15, tineLen * 0.59, 9);
      ctx.restore();

      // Cantilever Spring-Steel Tine Rod
      const tipX = mountX + tineLen;
      const tipY = tineBaseY + tineDisp;

      ctx.beginPath();
      ctx.moveTo(mountX, tineBaseY);
      ctx.bezierCurveTo(
        mountX + tineLen * 0.38,
        tineBaseY,
        mountX + tineLen * 0.72,
        tineBaseY + tineDisp * 0.55,
        tipX,
        tipY
      );
      ctx.lineWidth = 5.5;
      ctx.strokeStyle = '#F3F4F6';
      ctx.stroke();

      // Draggable Tuning Spring Collar along the tine
      const springT = springPos / 100;
      const springX = mountX + tineLen * springT;
      const springY = tineBaseY + tineDisp * Math.pow(springT, 2);
      ctx.fillStyle = '#60A5FA';
      ctx.strokeStyle = '#DBEAFE';
      ctx.lineWidth = 1.5;
      ctx.fillRect(springX - 9, springY - 10, 18, 20);
      ctx.strokeRect(springX - 9, springY - 10, 18, 20);
      // Clean Engineering Callout Labels
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(212, 216, 223, 0.5)';
      ctx.fillText('RESONANT TONEBAR', mountX + 28, tonebarY - 22);
      ctx.fillText('SPRING-STEEL TINE', mountX + 28, tineBaseY - 14);
      ctx.fillStyle = '#93C5FD';
      const springLabelX = Math.max(mountX + 26, Math.min(w - 130, springX - 38));
      ctx.fillText(`TUNING SPRING ${springPos.toFixed(0)}%`, springLabelX, springY + 26);

      // Neoprene Hammer Tip & Cam Flange anchored to chassis rail
      const hammerX = mountX + tineLen * 0.28;
      const hammerStrike = Math.min(1, Math.abs(snap?.rhodes.tineDisplacement ?? 0) * 1.5);
      const hammerY = tineBaseY + 34 - hammerStrike * 20;
      ctx.fillStyle = '#1F2937';
      ctx.fillRect(hammerX - 9, hammerY + 12, 18, Math.max(18, deckY - (hammerY + 12)));
      ctx.beginPath();
      ctx.moveTo(hammerX - 9, hammerY + 12);
      ctx.lineTo(hammerX, hammerY);
      ctx.lineTo(hammerX + 9, hammerY + 12);
      ctx.closePath();
      ctx.fillStyle =
        hammerDurometer < 45 ? '#3B82F6' : hammerDurometer < 65 ? '#E11D48' : '#F59E0B';
      ctx.fill();

      // Piano Damper Arm & Green Felt anchored to rail
      const isDamped = Math.abs(snap?.rhodes.tineDisplacement ?? 0) < 0.05;
      const damperY = isDamped ? tineBaseY + 2 : tineBaseY + 18;
      ctx.strokeStyle = '#9CA3AF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mountX + tineLen * 0.18 + 9, damperY + 4);
      ctx.lineTo(mountX + tineLen * 0.18 + 9, deckY);
      ctx.stroke();
      ctx.fillStyle = '#10B981';
      ctx.fillRect(mountX + tineLen * 0.18, damperY, 18, 5);

      // Pickup Coil, Pole Piece & Rail Bracket (Draggable gap & symmetry)
      const strokeSpan = Math.max(44, w * 0.115);
      const pickupX = tipX + 18 + ((gapMm - 0.4) / 4.1) * strokeSpan;
      const pickupY = tineBaseY + symMm * 15;

      // Bracket post grounding pickup to chassis rail
      ctx.fillStyle = '#272B33';
      ctx.fillRect(pickupX + 10, pickupY + 24, 10, Math.max(8, deckY - (pickupY + 24)));

      // Realistic Magnetic Flux Lines & Faraday's Law field distortion
      const fluxIntensity = Math.max(0.2, (4.5 - gapMm) / 4.1);
      for (let f = -3; f <= 3; f++) {
        ctx.beginPath();
        const yOff = f * 9;
        const bendY = (tipY - pickupY) * 0.52;
        ctx.moveTo(pickupX - 6, pickupY + yOff * 0.45);
        ctx.bezierCurveTo(
          (pickupX + tipX) * 0.5,
          pickupY + yOff + bendY,
          tipX + 12,
          tipY + yOff * 0.65,
          tipX,
          tipY + yOff * 0.2
        );
        ctx.strokeStyle = `rgba(96, 165, 250, ${0.18 + fluxIntensity * 0.55})`;
        ctx.lineWidth = f === 0 ? 1.8 : 1.1;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Pickup Housing + Copper Magnet Coil + Stamped Steel Bracket
      ctx.fillStyle = '#334155';
      ctx.fillRect(pickupX - 10, pickupY - 26, 44, 52);
      ctx.fillStyle = '#92400E';
      ctx.fillRect(pickupX, pickupY - 21, 28, 42);
      // Wound copper coil striations
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.28)';
      ctx.lineWidth = 1;
      for (let cy = pickupY - 17; cy <= pickupY + 17; cy += 4) {
        ctx.beginPath();
        ctx.moveTo(pickupX + 2, cy);
        ctx.lineTo(pickupX + 26, cy);
        ctx.stroke();
      }
      ctx.fillStyle = '#E5E7EB';
      ctx.fillRect(pickupX - 8, pickupY - 6, 12, 12);
      ctx.strokeStyle = '#60A5FA';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(pickupX, pickupY - 21, 28, 42);

      // Gap & Symmetry Dimension Callout
      ctx.strokeStyle = 'rgba(212, 216, 223, 0.45)';
      ctx.beginPath();
      ctx.moveTo(tipX, tineBaseY - 38);
      ctx.lineTo(pickupX - 8, tineBaseY - 38);
      ctx.stroke();
      ctx.font = '500 10.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#F3F4F6';
      ctx.fillText(`Gap ${gapMm.toFixed(2)} mm`, Math.min(w - 92, tipX - 6), tineBaseY - 46);
      ctx.fillStyle = '#93C5FD';
      ctx.fillText(`Sym ${symMm >= 0 ? '+' : ''}${symMm.toFixed(2)} mm`, Math.min(w - 96, pickupX - 18), Math.min(deckY - 8, pickupY + 42));

      ctx.font = '500 9px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(212, 216, 223, 0.55)';
      ctx.fillText('NEOPRENE TIP', hammerX - 32, Math.min(deckY - 8, hammerY + 28));
      ctx.fillText('PICKUP COIL', Math.min(w - 70, pickupX - 8), pickupY - 32);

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
  }, [gapMm, hammerDurometer, harpView, reducedMotion, springPos, symMm]);

  // Dragging Pickup & Spring on Cross-Section Canvas
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const mountX = rect.width * 0.085;
    const tineLen = rect.width * 0.53;
    const tipX = mountX + tineLen;
    const tineBaseY = rect.height * 0.6;
    const strokeSpan = Math.max(44, rect.width * 0.115);

    const pickupX = tipX + 18 + ((gapMm - 0.4) / 4.1) * strokeSpan;
    const pickupY = tineBaseY + symMm * 15;
    const springX = mountX + tineLen * (springPos / 100);

    if (Math.abs(x - pickupX - 10) < 34 && Math.abs(y - pickupY) < 36) {
      setDraggingHandle('pickup');
    } else if (Math.abs(x - springX) < 22 && Math.abs(y - tineBaseY) < 28) {
      setDraggingHandle('spring');
    } else {
      onTriggerNote(inspectedNote, 96);
    }
  };

  useEffect(() => {
    if (!draggingHandle) return;
    const onMove = (e: PointerEvent | MouseEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const mountX = rect.width * 0.085;
      const tineLen = rect.width * 0.53;
      const tipX = mountX + tineLen;
      const tineBaseY = rect.height * 0.6;
      const strokeSpan = Math.max(44, rect.width * 0.115);

      if (draggingHandle === 'pickup') {
        const relX = e.clientX - rect.left - (tipX + 18);
        const nextGap = Math.max(0.4, Math.min(4.5, 0.4 + (relX / strokeSpan) * 4.1));
        const nextSym = Math.max(-2.0, Math.min(2.0, (e.clientY - rect.top - tineBaseY) / 15));
        onParamChange('rhodes.pickup_gap', Number(nextGap.toFixed(2)));
        onParamChange('rhodes.pickup_symmetry', Number(nextSym.toFixed(2)));
      } else if (draggingHandle === 'spring') {
        const rel = ((e.clientX - rect.left - mountX) / tineLen) * 100;
        onParamChange('rhodes.spring_pos', Math.max(15, Math.min(85, Math.round(rel))));
      }
    };
    const onUp = () => setDraggingHandle(null);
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
  }, [draggingHandle, onParamChange]);

  return (
    <div className="flex-1 flex flex-col min-h-0 surface-tolex-black">
      <div className="flex-1 min-h-0 grid grid-cols-2 chassis-split-seam">
        {/* Left Half: Tolex-Framed Tine Cross-Section OR 73-Tine Harp View */}
        <div className="bg-[#101218] overflow-hidden flex flex-col min-h-0 chassis-stage-frame">
          {/* 70s Brushed Aluminum & Chrome Faceplate Header */}
          <div className="px-3 py-1.5 border-b border-[#32394A] chassis-bevel flex items-center justify-between gap-2 bg-[#161922] surface-brushed-metal shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <h3 className="font-regal text-[11.5px] uppercase font-semibold text-zinc-100 truncate">
                {harpView ? '73-Tine Harp Rail' : 'Mk I Tine & Tonebar'}
              </h3>
              <span className="text-[9.5px] font-mono text-zinc-400 whitespace-nowrap">
                {harpView ? 'Per-note screws' : 'Drag pickup · Drag spring'}
              </span>
            </div>
            <SegmentedControl
              options={[
                { value: 'tine', label: 'Tine Lab' },
                { value: 'harp', label: 'Harp View (73)' },
              ]}
              value={harpView ? 'harp' : 'tine'}
              onChange={(v) => setHarpView(v === 'harp')}
              accentColor="#60A5FA"
              ariaLabel="Rhodes Stage View"
              size="xs"
            />
          </div>

          {harpView ? (
            <div className="flex-1 p-3 overflow-x-auto flex items-end gap-1 bg-[#0B0C10]">
              {rhodesTable.filter((_, idx) => idx % 2 === 0).map((row) => {
                const heightPct = Math.max(22, Math.min(100, ((4.5 - row.gapMm) / 4.1) * 100));
                const isInsp = Math.abs(row.note - inspectedNote) <= 1;
                const isHovered = hoveredTine === row.note;
                return (
                  <div
                    key={row.note}
                    onMouseEnter={() => setHoveredTine(row.note)}
                    onMouseLeave={() => setHoveredTine(null)}
                    className="flex-1 min-w-[14px] h-full flex flex-col items-center justify-end gap-1 group relative"
                  >
                    {isHovered && (
                      <div className="absolute -top-6 z-20 bg-zinc-950 border border-zinc-700 px-1 py-0.5 rounded-[2px] text-[9px] font-mono text-cyan-300 whitespace-nowrap shadow-lg">
                        {midiToNoteName(row.note)}: {row.gapMm}mm
                      </div>
                    )}
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label={`${midiToNoteName(row.note)} Pickup Gap`}
                      aria-valuemin={0.4}
                      aria-valuemax={4.5}
                      aria-valuenow={row.gapMm}
                      onPointerDown={(e) => {
                        const startY = e.clientY;
                        const startGap = row.gapMm;
                        onTriggerNote(row.note, 94);
                        const onMove = (ev: PointerEvent | MouseEvent) => {
                          const dy = ev.clientY - startY;
                          const nextGap = Math.max(0.4, Math.min(4.5, Number((startGap + dy / 40).toFixed(2))));
                          onUpdateRhodesRow(row.note, { gapMm: nextGap });
                        };
                        const onUp = () => {
                          window.removeEventListener('pointermove', onMove);
                          window.removeEventListener('pointerup', onUp);
                        };
                        window.addEventListener('pointermove', onMove);
                        window.addEventListener('pointerup', onUp);
                      }}
                      className="w-full flex-1 bg-zinc-900/70 border border-zinc-800/80 rounded-[2px] relative flex flex-col justify-end cursor-ns-resize overflow-hidden hover:border-blue-400"
                    >
                      <div className="absolute top-1 inset-x-0.5 h-1 bg-zinc-600 rounded-full" />
                      <div className="w-0.5 bg-zinc-400/50 mx-auto flex-1" />
                      <div
                        className="w-full transition-all"
                        style={{
                          height: `${heightPct}%`,
                          backgroundColor: isInsp ? '#60A5FA' : '#9CA3AF',
                        }}
                      />
                    </div>
                    <span className="text-[9px] font-mono text-zinc-500">
                      {row.note % 12 === 0 ? midiToNoteName(row.note) : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              className="w-full flex-1 min-h-0 cursor-grab active:cursor-grabbing"
            />
          )}
        </div>

        {/* Right Half: Split Analyzer + Suitcase 73 Voicing Console */}
        <div className="bg-[#12151C] flex flex-col divide-y divide-[#2F3646] min-h-0 overflow-hidden chassis-stage-frame">
          {/* Zone 1: Split Pickup Signal & Harmonic Bark Analyzer */}
          <UniformAnalyzer
            title="Mark I · Induction"
            accentColor="#60A5FA"
            secondaryColor="#F59E0B"
            readout={`Gap ${gapMm.toFixed(2)} mm`}
            mode={analyzerMode}
            onModeChange={setAnalyzerMode}
            waveform={snapshot?.outputScope}
            secondaryWave={
              snapshot?.outputScope
                ? snapshot.outputScope.map((v) => Math.tanh(v * 1.5 + symMm * 0.4 * v * v))
                : undefined
            }
            waveLegend="Tine x(t) · Pickup V(t)"
            spectrumLegend="Harmonic Bark (Even)"
            spectrumBars={(snapshot?.rhodes.harmonicBars ?? [0, 0, 0, 0, 0, 0]).map((val, idx) => ({
              label: `H${idx + 1}`,
              value: val,
              highlight: idx % 2 === 1,
            }))}
            fillHeight
            reducedMotion={reducedMotion}
          />

          {/* Zone 2: Focused Suitcase 73 Preamp & Mechanical Voicing */}
          <div className="flex-[5.5_1_0%] min-h-0 px-3 py-2.5 flex flex-col bg-[#141720] overflow-hidden gap-2">
            {/* Upper Suitcase 73 & Preamp Bay */}
            <div className="flex-1 min-h-0 px-2.5 py-2 bg-[#10131B] chassis-well border-[#2F3646] rounded-[2px] flex flex-col justify-evenly gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-regal text-[11px] font-semibold uppercase text-zinc-100 truncate">
                  Suitcase 73 & Preamp
                </h3>
                <div className="flex items-center gap-1.5 text-[10px] font-mono shrink-0">
                  <span className="text-zinc-400">Vibrato</span>
                  <div
                    className="w-2.5 h-2.5 rounded-full border border-red-500/80"
                    style={{
                      backgroundColor: `rgba(239, 68, 68, ${
                        0.2 +
                        0.8 *
                          Math.abs(Math.sin((performance.now() * 0.001 * tremRate * Math.PI) / 2)) *
                          tremDepth
                      })`,
                      boxShadow:
                        tremDepth > 0.1
                          ? `0 0 8px rgba(239, 68, 68, ${tremDepth * 0.8})`
                          : 'none',
                    }}
                  />
                </div>
              </div>

              <SegmentedControl
                options={['Suitcase 73', 'Twin Reverb'] as const}
                value={ampModel}
                onChange={setAmpModel}
                accentColor="#D4D8DF"
                ariaLabel="Suitcase Amplifier Model"
                fullWidth
                size="xs"
              />

              <HardwareSlider
                label="Cabinet / Direct Blend"
                value={ampBlend}
                min={0}
                max={100}
                step={1}
                defaultValue={68}
                unit="%"
                variant="vintage"
                accentColor="#60A5FA"
                compact
                onChange={(val) => onParamChange('rhodes.amp_blend', val)}
              />
            </div>

            {/* Lower Tine & Pickup Calibration Bay */}
            <div className="flex-1 min-h-0 px-2.5 py-2 bg-[#10131B] chassis-well border-[#2F3646] rounded-[2px] flex flex-col justify-evenly gap-1.5">
              <div className="flex items-center justify-between">
                <span className="font-regal text-[10.5px] uppercase text-zinc-200 font-semibold">
                  Tine & Coil Geometry
                </span>
                <span className="text-[9.5px] font-mono text-[#60A5FA]/85 uppercase">
                  Asymmetric Field
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <HardwareSlider
                  label="Neoprene Tip"
                  value={hammerDurometer}
                  min={35}
                  max={85}
                  step={1}
                  defaultValue={62}
                  unit=" Sh"
                  variant="vintage"
                  accentColor="#60A5FA"
                  compact
                  onChange={(val) => onParamChange('rhodes.hammer_durometer', val)}
                />

                <HardwareSlider
                  label="Pickup Coil Gap"
                  value={gapMm}
                  min={0.4}
                  max={4.5}
                  step={0.05}
                  defaultValue={1.35}
                  unit=" mm"
                  variant="vintage"
                  accentColor="#60A5FA"
                  compact
                  onChange={(val) => onParamChange('rhodes.pickup_gap', val)}
                />
              </div>

              <div className="pt-1.5 border-t border-white/10 flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-400">
                <span>Operating Pt {(snapshot?.rhodes.operatingPoint ?? 0).toFixed(2)}</span>
                <span>Sym {symMm >= 0 ? `+${symMm.toFixed(2)}` : symMm.toFixed(2)} mm</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Voice Macros + Lab */}
      <MacroDrawer
        title="The Tine Lab"
        subtitle="Sparkle Silver · Chrome · Tolex"
        accentColor="#60A5FA"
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
                  { value: 'internals', label: 'Mark I Generator Internals' },
                  { value: 'table', label: '73-Tine Calibration Table' },
                ]}
                value={labTab}
                onChange={setLabTab}
                accentColor="#60A5FA"
                ariaLabel="Rhodes Lab View"
                size="xs"
              />
              <span className="font-mono text-[11px] text-zinc-400">
                Inspected: {midiToNoteName(inspectedNote)}
              </span>
            </div>

            {labTab === 'internals' ? (
              <RhodesActionInternal
                note={inspectedNote}
                gapMm={gapMm}
                symmetryMm={symMm}
                springPos={springPos}
                hammerDurometer={hammerDurometer}
                onParamChange={onParamChange}
                onTriggerStrike={() => onTriggerNote(inspectedNote, 96)}
                reducedMotion={reducedMotion}
                isActive={Boolean(snapshot?.activeVoices.some((v) => v.note === inspectedNote))}
              />
            ) : (
              <div>
                <div className="grid grid-cols-4 gap-2 text-[11px] font-mono text-zinc-400 border-b border-zinc-800 pb-1">
                  <span>Note</span>
                  <span>Pickup Gap (mm)</span>
                  <span>Symmetry (mm)</span>
                  <span>Decay Scale</span>
                </div>
                <div className="space-y-1 max-h-36 overflow-y-auto mt-1">
                  {rhodesTable
                    .filter((r) => Math.abs(r.note - inspectedNote) <= 7)
                    .map((row) => (
                      <div
                        key={row.note}
                        className={`grid grid-cols-4 gap-2 items-center text-[11px] font-mono tabular-nums px-1.5 py-1 rounded ${
                          row.note === inspectedNote ? 'bg-[#60A5FA]/15 text-zinc-100' : 'text-zinc-300'
                        }`}
                      >
                        <span>{midiToNoteName(row.note)}</span>
                        <input
                          type="number"
                          step={0.05}
                          value={row.gapMm}
                          onChange={(e) => onUpdateRhodesRow(row.note, { gapMm: Number(e.target.value) })}
                          className="bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-zinc-200 w-20"
                        />
                        <input
                          type="number"
                          step={0.05}
                          value={row.symmetryMm}
                          onChange={(e) => onUpdateRhodesRow(row.note, { symmetryMm: Number(e.target.value) })}
                          className="bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-zinc-200 w-20"
                        />
                        <input
                          type="number"
                          step={0.05}
                          value={row.decayScale}
                          onChange={(e) => onUpdateRhodesRow(row.note, { decayScale: Number(e.target.value) })}
                          className="bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-zinc-200 w-20"
                        />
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
