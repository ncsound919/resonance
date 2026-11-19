import React, { useEffect, useRef, useState } from 'react';
import { DspSnapshot, ParameterDef, WurlitzerReedCalibration } from '../../bridge/types';
import { midiToNoteName } from '../../state/presets';
import { MacroDrawer } from '../shared/MacroDrawer';
import { WurlitzerActionInternal } from '../internals/WurlitzerActionInternal';
import { HardwareSlider } from '../shared/HardwareSlider';
import { SegmentedControl } from '../shared/HardwareButton';
import { AnalyzerMode, UniformAnalyzer } from '../shared/UniformAnalyzer';

interface WurlitzerFaceProps {
  params: Record<string, number>;
  paramDefs: ParameterDef[];
  onParamChange: (id: string, value: number) => void;
  snapshot: DspSnapshot | null;
  inspectedNote: number;
  wurliTable: WurlitzerReedCalibration[];
  onUpdateWurliRow: (note: number, patch: Partial<WurlitzerReedCalibration>) => void;
  onTriggerNote: (note: number, vel: number) => void;
  midiLearnActive: boolean;
  armedParamId: string | null;
  getMidiCC: (paramId: string) => number | undefined;
  onArmMidi: (paramId: string) => void;
  reducedMotion: boolean;
}

type ProbeStage = 'comb' | 'preamp' | 'amp';

export const WurlitzerFace: React.FC<WurlitzerFaceProps> = ({
  params,
  paramDefs,
  onParamChange,
  snapshot,
  inspectedNote,
  wurliTable,
  onUpdateWurliRow,
  onTriggerNote,
  midiLearnActive,
  armedParamId,
  getMidiCC,
  onArmMidi,
  reducedMotion,
}) => {
  const [labOpen, setLabOpen] = useState(false);
  const [labTab, setLabTab] = useState<'internals' | 'table'>('internals');
  const [probeStage, setProbeStage] = useState<ProbeStage>('preamp');
  const [analyzerMode, setAnalyzerMode] = useState<AnalyzerMode>('split');
  const [draggingPart, setDraggingPart] = useState<null | 'comb' | 'solder'>(null);

  const reedCanvasRef = useRef<HTMLCanvasElement>(null);
  const snapRef = useRef<DspSnapshot | null>(snapshot);
  snapRef.current = snapshot;

  const voiceParams = paramDefs.filter((p) => p.depth === 'voice');
  const combGapMm = params['wurli.pickup_distance'] ?? 0.95;
  const combOverlap = params['wurli.comb_alignment'] ?? 78;
  const solderCents = params['wurli.solder_weight'] ?? 0;
  const hammerFelt = params['wurli.hammer_felt'] ?? 66;
  const powerBark = params['wurli.power_amp_drive'] ?? 7.0;
  const tremRate = params['wurli.tremolo_rate'] ?? 5.6;
  const tremDepth = params['wurli.tremolo_depth'] ?? 55;

  // Reed & Electrostatic Comb Canvas with high-realism metallic textures and corona glow
  useEffect(() => {
    const canvas = reedCanvasRef.current;
    if (!canvas) return;
    let raf = 0;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(300, Math.floor(rect.width));
      const h = Math.max(200, Math.floor(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const snap = snapRef.current;
      const disp = reducedMotion ? 0 : (snap?.wurlitzer.reedDisplacement ?? 0) * 22;

      // 1. Dark Bakelite & Cast Zinc Interior Chassis
      const chassisGrad = ctx.createLinearGradient(0, 0, 0, h);
      chassisGrad.addColorStop(0, '#101114');
      chassisGrad.addColorStop(0.5, '#16181D');
      chassisGrad.addColorStop(1, '#0C0D10');
      ctx.fillStyle = chassisGrad;
      ctx.fillRect(0, 0, w, h);

      // Chassis hex grounding bolt patterns
      ctx.fillStyle = '#22252C';
      ctx.strokeStyle = '#363B47';
      ctx.lineWidth = 1;
      for (let bx = 30; bx < w; bx += 80) {
        ctx.beginPath();
        ctx.arc(bx, 12, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // 2. Heavy Chrome Reed Mounting Block & Grounded Chassis Floor
      const anchorX = w * 0.11;
      const centerY = h * 0.46;
      const reedLen = w * 0.56;
      const deckY = h * 0.85;

      ctx.fillStyle = '#090A0D';
      ctx.fillRect(0, deckY, w, h - deckY);
      ctx.strokeStyle = 'rgba(239, 230, 213, 0.14)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, deckY);
      ctx.lineTo(w, deckY);
      ctx.stroke();

      // Chrome block with bevel anchored down to deck
      const blockW = 32;
      const blockH = 74;
      const chromeGrad = ctx.createLinearGradient(anchorX - blockW, 0, anchorX, 0);
      chromeGrad.addColorStop(0, '#383D47');
      chromeGrad.addColorStop(0.3, '#A0A6B2');
      chromeGrad.addColorStop(0.6, '#F3F4F6');
      chromeGrad.addColorStop(1, '#4B525F');
      ctx.fillStyle = chromeGrad;
      ctx.fillRect(anchorX - blockW, centerY - blockH / 2, blockW, blockH);

      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(anchorX - blockW, centerY - blockH / 2, blockW, blockH);

      // High-tensile clamping screw with slotted head
      ctx.fillStyle = '#1E2229';
      ctx.beginPath();
      ctx.arc(anchorX - blockW / 2, centerY, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#94A3B8';
      ctx.stroke();
      // Slot
      ctx.beginPath();
      ctx.moveTo(anchorX - blockW / 2 - 5, centerY - 2);
      ctx.lineTo(anchorX - blockW / 2 + 5, centerY + 2);
      ctx.strokeStyle = '#F8FAFC';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 3. Brass Electrostatic Comb Plate (170V DC Polarized Pickup Teeth)
      const toothGapPix = 12 + ((combGapMm - 0.3) / 2.5) * 32;
      const combStartX = anchorX + reedLen * (1 - (combOverlap / 100) * 0.52);
      const combWidth = w * 0.2;

      // 170V DC Dielectric Corona Glow between Reed and Comb Teeth
      const fieldIntensity = Math.max(0.12, (2.8 - combGapMm) / 2.8) * (combOverlap / 100);
      const coronaGrad = ctx.createRadialGradient(
        combStartX + combWidth * 0.5,
        centerY,
        toothGapPix * 0.3,
        combStartX + combWidth * 0.5,
        centerY,
        toothGapPix * 1.8
      );
      coronaGrad.addColorStop(0, `rgba(217, 93, 57, ${fieldIntensity * 0.55})`);
      coronaGrad.addColorStop(0.6, `rgba(244, 162, 140, ${fieldIntensity * 0.22})`);
      coronaGrad.addColorStop(1, 'rgba(217, 93, 57, 0)');
      ctx.fillStyle = coronaGrad;
      ctx.fillRect(combStartX - 10, centerY - toothGapPix * 1.6, combWidth + 20, toothGapPix * 3.2);

      // Electrostatic field lines
      ctx.strokeStyle = `rgba(244, 162, 140, ${fieldIntensity * 0.35})`;
      ctx.lineWidth = 1;
      for (let lx = combStartX + 8; lx < combStartX + combWidth; lx += 14) {
        ctx.beginPath();
        ctx.moveTo(lx, centerY - toothGapPix);
        ctx.lineTo(lx, centerY + toothGapPix);
        ctx.stroke();
      }

      // Upper & Lower Machined Brass Comb Teeth
      const brassGrad = ctx.createLinearGradient(0, centerY - toothGapPix - 22, 0, centerY - toothGapPix);
      brassGrad.addColorStop(0, '#785A21');
      brassGrad.addColorStop(0.5, '#E5C175');
      brassGrad.addColorStop(1, '#9C782E');

      // Upper Comb Tooth
      ctx.fillStyle = brassGrad;
      ctx.fillRect(combStartX, centerY - toothGapPix - 22, combWidth, 22);
      ctx.strokeStyle = '#FDF6E2';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(combStartX, centerY - toothGapPix - 22, combWidth, 22);

      // Lower Comb Tooth
      const brassGradLower = ctx.createLinearGradient(0, centerY + toothGapPix, 0, centerY + toothGapPix + 22);
      brassGradLower.addColorStop(0, '#9C782E');
      brassGradLower.addColorStop(0.5, '#E5C175');
      brassGradLower.addColorStop(1, '#785A21');
      ctx.fillStyle = brassGradLower;
      ctx.fillRect(combStartX, centerY + toothGapPix, combWidth, 22);
      ctx.strokeStyle = '#FDF6E2';
      ctx.strokeRect(combStartX, centerY + toothGapPix, combWidth, 22);

      // Red Insulating Ceramic Standoff Post behind comb
      ctx.fillStyle = '#83281E';
      ctx.fillRect(combStartX + combWidth - 6, centerY - toothGapPix - 36, 12, toothGapPix * 2 + 72);
      ctx.strokeStyle = '#B9382C';
      ctx.strokeRect(combStartX + combWidth - 6, centerY - toothGapPix - 36, 12, toothGapPix * 2 + 72);

      // 4. Swedish Spring-Steel Reed Blade with Taper and Realistic Flex Curve
      const tipX = anchorX + reedLen;
      const tipY = centerY + disp;

      // Shadow under vibrating reed
      ctx.beginPath();
      ctx.moveTo(anchorX, centerY + 8);
      ctx.quadraticCurveTo(anchorX + reedLen * 0.5, centerY + disp * 0.4 + 10, tipX, tipY + 12);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 6;
      ctx.stroke();

      // Reed Blade body
      const steelGrad = ctx.createLinearGradient(anchorX, centerY - 3, tipX, tipY + 3);
      steelGrad.addColorStop(0, '#94A3B8');
      steelGrad.addColorStop(0.4, '#E2E8F0');
      steelGrad.addColorStop(0.8, '#CBD5E1');
      steelGrad.addColorStop(1, '#64748B');

      ctx.beginPath();
      ctx.moveTo(anchorX, centerY);
      ctx.quadraticCurveTo(anchorX + reedLen * 0.52, centerY + disp * 0.38, tipX, tipY);
      ctx.strokeStyle = steelGrad;
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Specular highlight line along reed
      ctx.beginPath();
      ctx.moveTo(anchorX, centerY - 1.5);
      ctx.quadraticCurveTo(anchorX + reedLen * 0.52, centerY + disp * 0.38 - 1.5, tipX, tipY - 1.5);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // 5. Draggable Lead-Tin Solder Pyramid Weight (tunes reed pitch in cents)
      const solderShiftX = (solderCents / 25) * 20;
      const solderX = tipX - 16 + solderShiftX;
      const solderY = tipY;

      // File mark graduation scale underneath
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 1;
      for (let g = -25; g <= 25; g += 10) {
        const gx = tipX - 16 + (g / 25) * 20;
        ctx.beginPath();
        ctx.moveTo(gx, solderY + 14);
        ctx.lineTo(gx, solderY + 19);
        ctx.stroke();
      }

      // Pyramidal solder blob with file marks
      ctx.beginPath();
      ctx.moveTo(solderX - 14, solderY - 10);
      ctx.lineTo(solderX + 13, solderY);
      ctx.lineTo(solderX - 14, solderY + 10);
      ctx.closePath();
      const solderGrad = ctx.createLinearGradient(solderX - 14, solderY - 10, solderX + 13, solderY + 10);
      solderGrad.addColorStop(0, '#9CA3AF');
      solderGrad.addColorStop(0.5, '#F3F4F6');
      solderGrad.addColorStop(1, '#4B5563');
      ctx.fillStyle = solderGrad;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Micro file marks on solder
      ctx.strokeStyle = 'rgba(75, 85, 99, 0.6)';
      ctx.lineWidth = 0.8;
      for (let fi = -6; fi <= 6; fi += 3) {
        ctx.beginPath();
        ctx.moveTo(solderX + fi - 3, solderY - 5);
        ctx.lineTo(solderX + fi + 3, solderY + 5);
        ctx.stroke();
      }

      // 6. Red Felt Damper Block & Whippen Hammer Action
      const hasDamper = inspectedNote < 79;
      const voiceActive = snap?.activeVoices.some((v) => v.note === inspectedNote);
      const damperX = anchorX + reedLen * 0.38;

      // Wurlitzer Whippen & Felt Hammer below reed (visualizes hammerFelt Shore hardness)
      const hammerX = anchorX + reedLen * 0.24;
      const strikeReach = voiceActive ? Math.min(1, Math.abs(snap?.wurlitzer.reedDisplacement ?? 0) * 1.4 + 0.5) : 0;
      const hammerHeadY = centerY + 34 - strikeReach * 22;
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(hammerX - 18, deckY - 6);
      ctx.lineTo(hammerX, hammerHeadY + 12);
      ctx.stroke();
      ctx.fillStyle = '#92400E';
      ctx.fillRect(hammerX - 7, hammerHeadY + 8, 14, 7);
      ctx.beginPath();
      ctx.moveTo(hammerX - 7, hammerHeadY + 8);
      ctx.lineTo(hammerX, hammerHeadY - 2);
      ctx.lineTo(hammerX + 7, hammerHeadY + 8);
      ctx.closePath();
      ctx.fillStyle = hammerFelt > 70 ? '#FDE68A' : hammerFelt > 50 ? '#F5F5F4' : '#D6D3D1';
      ctx.fill();

      if (hasDamper) {
        // Damper lifts when key is struck
        const damperY = voiceActive ? centerY - 42 : centerY - 13;
        // Damper brass lever arm
        ctx.strokeStyle = '#D4A857';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(damperX + 12, centerY - 65);
        ctx.lineTo(damperX + 12, damperY);
        ctx.stroke();

        // Red wool felt pad
        const feltGrad = ctx.createLinearGradient(damperX, damperY, damperX, damperY + 11);
        feltGrad.addColorStop(0, '#B9382C');
        feltGrad.addColorStop(1, '#7C1D15');
        ctx.fillStyle = feltGrad;
        ctx.fillRect(damperX, damperY, 26, 11);
        ctx.strokeStyle = '#FCA5A5';
        ctx.lineWidth = 1;
        ctx.strokeRect(damperX, damperY, 26, 11);

        // Wool fibers
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 0.8;
        for (let fx = damperX + 3; fx < damperX + 24; fx += 4) {
          ctx.beginPath();
          ctx.moveTo(fx, damperY + 2);
          ctx.lineTo(fx, damperY + 9);
          ctx.stroke();
        }

        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.fillStyle = voiceActive ? '#FCA5A5' : '#E5E7EB';
        ctx.fillText(
          voiceActive ? 'Damper Lifted (Sustaining)' : 'Red Felt Damper',
          damperX - 12,
          damperY - 7
        );
      } else {
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.fillStyle = '#F4A28C';
        ctx.fillText(
          `${midiToNoteName(inspectedNote)} (≥ G5): Undamped High Reed`,
          anchorX + reedLen * 0.24,
          centerY - 32
        );
      }

      // Clean Architectural Callout Labels on Reed Stage
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(239, 230, 213, 0.5)';
      ctx.fillText('CHROME CLAMP', anchorX - 30, centerY - blockH / 2 - 8);
      ctx.fillText('WHIPPEN HAMMER', hammerX - 34, Math.min(deckY - 8, hammerHeadY + 28));
      ctx.fillText('SWEDISH STEEL REED', anchorX + reedLen * 0.44, centerY + 26);

      // 7. On-Screen Direct Manipulation Labels & Technical Telemetry
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#EFE6D5';
      const combLabel = `170V COMB · Gap ${combGapMm.toFixed(2)} mm · ${combOverlap}%`;
      const combLabelX = Math.min(w - 220, Math.max(14, combStartX - 38));
      ctx.fillText(combLabel, combLabelX, centerY - toothGapPix - 30);

      ctx.fillStyle = '#FCD34D';
      ctx.fillText(
        `Solder: ${solderCents >= 0 ? '+' : ''}${solderCents.toFixed(1)} ct`,
        Math.min(w - 115, solderX - 32),
        solderY + 32
      );

      // Warning Plate in Top Left: 170V DC High Voltage Polarization Bias
      ctx.fillStyle = '#7F1D1D';
      ctx.fillRect(14, 14, 168, 20);
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 1;
      ctx.strokeRect(14, 14, 168, 20);
      ctx.fillStyle = '#FEE2E2';
      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.fillText('170V DC POLARIZATION BIAS', 21, 27);

      // Live Variable Capacitance readout in top right
      ctx.fillStyle = '#EFE6D5';
      ctx.font = '600 10.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(
        `C(x) = ${(snap?.wurlitzer.capacitancePf ?? 24.5).toFixed(2)} pF`,
        w - 16,
        27
      );
      ctx.textAlign = 'left';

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
  }, [combGapMm, combOverlap, hammerFelt, inspectedNote, reducedMotion, solderCents]);

  // Direct manipulation on Reed Canvas
  const handleReedPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = reedCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const anchorX = rect.width * 0.11;
    const reedLen = rect.width * 0.56;
    const tipX = anchorX + reedLen;
    const combStartX = anchorX + reedLen * (1 - (combOverlap / 100) * 0.52);

    if (Math.abs(x - tipX) < 38) {
      setDraggingPart('solder');
    } else if (x >= combStartX - 24) {
      setDraggingPart('comb');
    } else {
      // Strike key directly on reed body
      onTriggerNote(inspectedNote, 105);
    }
  };

  useEffect(() => {
    if (!draggingPart) return;
    const onMove = (e: PointerEvent | MouseEvent) => {
      const canvas = reedCanvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const centerY = rect.height * 0.46;

      if (draggingPart === 'solder') {
        const anchorX = rect.width * 0.11;
        const tipX = anchorX + rect.width * 0.56;
        const cents = Math.max(-25, Math.min(25, ((e.clientX - rect.left - (tipX - 16)) / 20) * 25));
        onParamChange('wurli.solder_weight', Number(cents.toFixed(1)));
      } else if (draggingPart === 'comb') {
        const distY = Math.abs(e.clientY - rect.top - centerY);
        const nextGap = Math.max(0.3, Math.min(2.8, 0.3 + ((distY - 12) / 32) * 2.5));
        onParamChange('wurli.pickup_distance', Number(nextGap.toFixed(2)));
        const normOverlap = Math.max(25, Math.min(100, 100 - ((e.clientX - rect.left) / rect.width - 0.35) * 140));
        onParamChange('wurli.comb_alignment', Math.round(normOverlap));
      }
    };
    const onUp = () => setDraggingPart(null);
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
  }, [draggingPart, onParamChange]);

  // Variable Capacitor C(x) Transfer Curve normalized 0..1 for UniformAnalyzer
  const transferCurve = Array.from({ length: 49 }, (_, i) => {
    const xNorm = -1 + (i / 48) * 2;
    const d0 = Math.max(0.45, combGapMm * 0.72);
    const overlapGain = combOverlap / 100;
    const raw = (xNorm * overlapGain) / Math.max(0.2, d0 - xNorm * 0.38);
    const yNorm = Math.tanh(raw * 0.55); // -1..1
    return (yNorm + 1) * 0.5;
  });

  const liveX = Math.max(-1, Math.min(1, snapshot?.wurlitzer.reedDisplacement ?? 0));
  const d0Live = Math.max(0.45, combGapMm * 0.72);
  const liveY = Math.tanh(((liveX * (combOverlap / 100)) / Math.max(0.2, d0Live - liveX * 0.38)) * 0.55);

  // Selected Circuit Stage Waveform for UniformAnalyzer
  const rawScope = snapshot?.outputScope ?? [];
  const probedWave =
    rawScope.length > 1
      ? rawScope.map((sample, idx) => {
          if (probeStage === 'comb') {
            return Math.sin((idx / rawScope.length) * Math.PI * 8) * (snapshot?.wurlitzer.reedDisplacement ?? 0) * 1.3;
          }
          if (probeStage === 'amp') {
            return Math.tanh(sample * (1.2 + powerBark / 8));
          }
          return Math.tanh(sample * 1.5);
        })
      : undefined;

  const stageReadout =
    probeStage === 'comb'
      ? `${(snapshot?.wurlitzer.nodeVoltages.tp1PickupMv ?? 0).toFixed(1)} mV`
      : probeStage === 'preamp'
      ? `${(snapshot?.wurlitzer.nodeVoltages.tp2PreampV ?? 0).toFixed(2)} V`
      : `${(snapshot?.wurlitzer.nodeVoltages.tp4PowerAmpV ?? 0).toFixed(1)} V`;

  return (
    <div className="flex-1 flex flex-col min-h-0 surface-tolex-black">
      {/* 50/50 Split Down the Middle: Reed & Comb Stage + 200A Console */}
      <div className="flex-1 min-h-0 grid grid-cols-2 chassis-split-seam">
        {/* Left Half: 200A Steel Reed & Electrostatic Comb Cavity */}
        <div className="flex flex-col min-h-0 bg-[#101115] chassis-stage-frame">
          <div className="px-3 py-1.5 bg-[#191B21] border-b border-[#393D47] chassis-bevel flex items-center justify-between gap-2 shrink-0">
            <span className="font-regal text-[11.5px] font-semibold uppercase text-[#EFE6D5] truncate">
              200A Steel Reed & Comb
            </span>
            <span className="text-[9.5px] font-mono text-zinc-400 whitespace-nowrap">
              Drag Comb · Solder · Click Reed
            </span>
          </div>
          <canvas
            ref={reedCanvasRef}
            onPointerDown={handleReedPointerDown}
            className="w-full flex-1 min-h-0 cursor-grab active:cursor-grabbing"
            title="Click reed to strike, drag solder tip to tune, drag comb teeth to adjust gap and overlap"
          />
        </div>

        {/* Right Half: Split Analyzer + Compact 2-Col 200A Mechanics */}
        <div className="bg-[#12141A] flex flex-col divide-y divide-[#393D47] min-h-0 overflow-hidden chassis-stage-frame">
          {/* Zone 1: Uniform Signal & C(x) Transfer Analyzer */}
          <UniformAnalyzer
            title="200A · Signal & C(x)"
            accentColor="#D95D39"
            secondaryColor="#FCD34D"
            readout={`${(snapshot?.wurlitzer.capacitancePf ?? 24.5).toFixed(2)} pF · ${stageReadout}`}
            mode={analyzerMode}
            onModeChange={setAnalyzerMode}
            waveform={probedWave}
            secondaryWave={rawScope.length > 1 ? rawScope : undefined}
            waveLegend={
              probeStage === 'comb'
                ? 'TP1 Raw Comb Capacitance'
                : probeStage === 'preamp'
                ? 'TP2 2N3391 Preamp'
                : 'TP4 Push-Pull Amp Bark'
            }
            spectrumLegend="Variable Capacitor C(x)"
            curvePoints={transferCurve}
            curveDot={{ x: (liveX + 1) * 0.5, y: (liveY + 1) * 0.5 }}
            axisLeft="-dx"
            axisCenter="0"
            axisRight="+dx"
            fillHeight
            reducedMotion={reducedMotion}
            headerControls={
              <SegmentedControl
                options={[
                  { value: 'comb', label: 'Comb TP1' },
                  { value: 'preamp', label: 'Preamp TP2' },
                  { value: 'amp', label: 'Power Amp TP4' },
                ]}
                value={probeStage}
                onChange={setProbeStage}
                accentColor="#D95D39"
                ariaLabel="200A Circuit Stage Probe"
                fullWidth
                size="xs"
              />
            }
          />

          {/* Zone 2: Focused 200A Mechanical & Bark Controls */}
          <div className="flex-[5.5_1_0%] min-h-0 px-3 py-2.5 flex flex-col bg-[#111318] overflow-hidden gap-2">
            {/* Upper Whippen & Amplifier Bay */}
            <div className="flex-1 min-h-0 px-2.5 py-2 bg-[#0D0F14] chassis-well border-[#393D47] rounded-[2px] flex flex-col justify-evenly gap-1.5">
              <div className="flex items-center justify-between">
                <h3 className="font-regal text-[11px] uppercase text-[#EFE6D5] font-semibold">
                  Whippen & Push-Pull Amp
                </h3>
                <span className="text-[9.5px] font-mono text-[#F4A28C]/85 uppercase">
                  170V DC Bias
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <HardwareSlider
                  label="Hammer Hardness"
                  value={hammerFelt}
                  min={30}
                  max={90}
                  step={1}
                  defaultValue={66}
                  unit=" Shore"
                  variant="vintage"
                  accentColor="#D95D39"
                  compact
                  onChange={(val) => onParamChange('wurli.hammer_felt', val)}
                />

                <HardwareSlider
                  label="200A Amp Bark"
                  value={powerBark}
                  min={0}
                  max={18}
                  step={0.2}
                  defaultValue={7.0}
                  unit=" dB"
                  variant="vintage"
                  accentColor="#F59E0B"
                  compact
                  onChange={(val) => onParamChange('wurli.power_amp_drive', val)}
                />
              </div>
            </div>

            {/* Lower Electrostatic Comb & Damper Bay */}
            <div className="flex-1 min-h-0 px-2.5 py-2 bg-[#0D0F14] chassis-well border-[#393D47] rounded-[2px] flex flex-col justify-evenly gap-1.5">
              <div className="flex items-center justify-between">
                <span className="font-regal text-[10.5px] uppercase text-[#EFE6D5] font-semibold">
                  Electrostatic Comb Geometry
                </span>
                <span className="text-[9.5px] font-mono text-zinc-400">
                  {(snapshot?.wurlitzer.capacitancePf ?? 24.5).toFixed(1)} pF
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <HardwareSlider
                  label="Comb Gap"
                  value={combGapMm}
                  min={0.3}
                  max={2.8}
                  step={0.05}
                  defaultValue={0.95}
                  unit=" mm"
                  variant="vintage"
                  accentColor="#D95D39"
                  compact
                  onChange={(val) => onParamChange('wurli.pickup_distance', val)}
                />

                <HardwareSlider
                  label="Comb Overlap"
                  value={combOverlap}
                  min={25}
                  max={100}
                  step={1}
                  defaultValue={78}
                  unit="%"
                  variant="vintage"
                  accentColor="#D95D39"
                  compact
                  onChange={(val) => onParamChange('wurli.comb_alignment', val)}
                />
              </div>

              <div className="pt-1.5 border-t border-white/10 flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-400">
                <span>Opto-Trem {tremRate.toFixed(1)} Hz · {tremDepth}%</span>
                <span className="text-[#F4A28C]">
                  {inspectedNote >= 79 ? 'Undamped ≥ G5' : `Damper (${midiToNoteName(inspectedNote)})`}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Voice Macros + Lab Drawer */}
      <MacroDrawer
        title="The Reed Comb"
        subtitle="Charcoal · Cream · Red Felt"
        accentColor="#D95D39"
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
                  { value: 'internals', label: '200A Mechanism & Reed Bar' },
                  { value: 'table', label: '64-Reed Calibration Table' },
                ]}
                value={labTab}
                onChange={setLabTab}
                accentColor="#D95D39"
                ariaLabel="Wurlitzer Lab View"
                size="xs"
              />
              <span className="font-mono text-[11px] text-zinc-400">
                Inspected: {midiToNoteName(inspectedNote)}
              </span>
            </div>

            {labTab === 'internals' ? (
              <WurlitzerActionInternal
                note={inspectedNote}
                gapMm={combGapMm}
                combOverlap={combOverlap}
                solderCents={solderCents}
                hammerFelt={hammerFelt}
                onParamChange={onParamChange}
                onTriggerStrike={() => onTriggerNote(inspectedNote, 98)}
                reducedMotion={reducedMotion}
                isActive={Boolean(snapshot?.activeVoices.some((v) => v.note === inspectedNote))}
              />
            ) : (
              <div>
                <div className="grid grid-cols-5 gap-2 text-[11px] font-mono text-zinc-400 border-b border-zinc-800 pb-1">
                  <span>Note</span>
                  <span>Damper Fitted</span>
                  <span>Solder (ct)</span>
                  <span>Comb Gap (mm)</span>
                  <span>Bark Gain</span>
                </div>
                <div className="space-y-1 max-h-36 overflow-y-auto mt-1">
                  {wurliTable
                    .filter((r) => Math.abs(r.note - inspectedNote) <= 7)
                    .map((row) => (
                      <div
                        key={row.note}
                        className={`grid grid-cols-5 gap-2 items-center text-[11px] font-mono tabular-nums px-1.5 py-1 rounded ${
                          row.note === inspectedNote ? 'bg-[#D95D39]/20 text-zinc-100 border border-[#D95D39]/40' : 'text-zinc-300'
                        }`}
                      >
                        <span className="font-bold">{midiToNoteName(row.note)}</span>
                        <span className={row.note >= 79 ? 'text-[#F4A28C]' : 'text-zinc-400'}>
                          {row.note >= 79 ? 'No (G5+)' : 'Yes (Felt)'}
                        </span>
                        <input
                          type="number"
                          step={0.5}
                          value={row.solderCents}
                          onChange={(e) => onUpdateWurliRow(row.note, { solderCents: Number(e.target.value) })}
                          className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-200 w-16"
                        />
                        <input
                          type="number"
                          step={0.05}
                          value={row.gapMm}
                          onChange={(e) => onUpdateWurliRow(row.note, { gapMm: Number(e.target.value) })}
                          className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-200 w-16"
                        />
                        <input
                          type="number"
                          step={0.05}
                          value={row.barkGain}
                          onChange={(e) => onUpdateWurliRow(row.note, { barkGain: Number(e.target.value) })}
                          className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-200 w-16"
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
