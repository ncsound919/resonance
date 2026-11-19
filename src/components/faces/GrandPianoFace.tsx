import React, { useEffect, useRef, useState } from 'react';
import { DspSnapshot, ParameterDef, PianoStringTuning } from '../../bridge/types';
import { midiToNoteName } from '../../state/presets';
import { MacroDrawer } from '../shared/MacroDrawer';
import { PianoActionInternal } from '../internals/PianoActionInternal';
import { HardwareSlider, VerticalFader } from '../shared/HardwareSlider';
import { SegmentedControl, TactileButton } from '../shared/HardwareButton';
import { AnalyzerMode, UniformAnalyzer } from '../shared/UniformAnalyzer';

interface GrandPianoFaceProps {
  params: Record<string, number>;
  paramDefs: ParameterDef[];
  onParamChange: (id: string, value: number) => void;
  snapshot: DspSnapshot | null;
  inspectedNote: number;
  pianoTable: PianoStringTuning[];
  onUpdatePianoRow: (note: number, patch: Partial<PianoStringTuning>) => void;
  onTriggerNote: (note: number, vel: number) => void;
  midiLearnActive: boolean;
  armedParamId: string | null;
  getMidiCC: (paramId: string) => number | undefined;
  onArmMidi: (paramId: string) => void;
  reducedMotion: boolean;
}

export const GrandPianoFace: React.FC<GrandPianoFaceProps> = ({
  params,
  paramDefs,
  onParamChange,
  snapshot,
  inspectedNote,
  pianoTable,
  onUpdatePianoRow,
  onTriggerNote,
  midiLearnActive,
  armedParamId,
  getMidiCC,
  onArmMidi,
  reducedMotion,
}) => {
  const [labOpen, setLabOpen] = useState(false);
  const [voicingNeedleActive, setVoicingNeedleActive] = useState(false);
  const [needlePunctures, setNeedlePunctures] = useState<{ x: number; y: number; zone: string }[]>([]);
  const [micPolarPattern, setMicPolarPattern] = useState<'Cardioid' | 'Omni'>('Cardioid');
  const [dragTarget, setDragTarget] = useState<
    null | 'closeMic' | 'roomMic' | 'felt' | 'pedal_damper' | 'pedal_sostenuto' | 'pedal_una_corda'
  >(null);
  const [labTab, setLabTab] = useState<'action' | 'table'>('action');
  const [analyzerMode, setAnalyzerMode] = useState<AnalyzerMode>('split');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const snapRef = useRef<DspSnapshot | null>(snapshot);
  snapRef.current = snapshot;

  const voiceParams = paramDefs.filter((p) => p.depth === 'voice');
  const inspectedRow =
    pianoTable.find((r) => r.note === inspectedNote) ?? pianoTable[Math.floor(pianoTable.length / 2)];

  const hammerShore = params['piano.hammer_hardness'] ?? 58;
  const lidAngle = params['piano.lid_angle'] ?? 48;
  const unisonDetune = params['piano.unison_detune'] ?? 2.4;
  const inharm = params['piano.inharmonicity'] ?? 3.2;
  const damperPedal = params['piano.pedal_damper'] ?? 0;
  const sostenutoPedal = params['piano.pedal_sostenuto'] ?? 0;
  const unaCordaPedal = params['piano.pedal_una_corda'] ?? 0;

  // HiDPI 3/4 Cutaway Canvas Render Loop
  useEffect(() => {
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
      const activeMap = new Map<number, { energy: number; disp: number; symp: number }>();
      if (snap) {
        for (const v of snap.activeVoices) {
          activeMap.set(v.note, {
            energy: v.energy,
            disp: v.displacement,
            symp: v.sympatheticEnergy,
          });
        }
      }

      // Studio ebony & warm overhead spotlight backdrop
      const bgGrad = ctx.createRadialGradient(w * 0.45, h * 0.35, 30, w * 0.5, h * 0.5, w * 0.72);
      bgGrad.addColorStop(0, '#26211A');
      bgGrad.addColorStop(0.55, '#131215');
      bgGrad.addColorStop(1, '#08080A');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // 3/4 Grand Rim Outer Silhouette (aspect-locked and centered to match pointer hitboxes 1:1)
      const { padX, padY, rimW, rimH } = getGrandBox(w, h);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(padX, padY + rimH * 0.92);
      ctx.lineTo(padX, padY + rimH * 0.14);
      ctx.bezierCurveTo(
        padX + rimW * 0.12,
        padY - 4,
        padX + rimW * 0.42,
        padY + rimH * 0.04,
        padX + rimW * 0.58,
        padY + rimH * 0.24
      );
      ctx.bezierCurveTo(
        padX + rimW * 0.72,
        padY + rimH * 0.42,
        padX + rimW * 0.96,
        padY + rimH * 0.48,
        padX + rimW * 0.96,
        padY + rimH * 0.78
      );
      ctx.lineTo(padX + rimW * 0.96, padY + rimH * 0.92);
      ctx.closePath();

      // Ebony lacquer outer rim with beveled gold lining
      ctx.fillStyle = '#0B0C0E';
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#181615';
      ctx.stroke();

      // Inner gold fillet lining
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(200, 162, 83, 0.4)';
      ctx.stroke();

      // Spruce Soundboard interior with wood grain
      ctx.clip();
      const spruceGrad = ctx.createLinearGradient(padX, padY, padX + rimW, padY + rimH);
      spruceGrad.addColorStop(0, '#432E1C');
      spruceGrad.addColorStop(0.5, '#523A24');
      spruceGrad.addColorStop(1, '#322215');
      ctx.fillStyle = spruceGrad;
      ctx.fillRect(padX, padY, rimW, rimH);

      // Soundboard grain ribs (quarter-sawn spruce)
      ctx.strokeStyle = 'rgba(25, 15, 8, 0.35)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 28; i++) {
        const gx = padX + (i / 28) * rimW;
        ctx.beginPath();
        ctx.moveTo(gx, padY);
        ctx.lineTo(gx + 72, padY + rimH);
        ctx.stroke();
      }

      // Live Bridge Force Soundboard Heat-Map & Acoustic Wavefront Interference
      const bridgeForce = snap?.piano.bridgeForceMap ?? [];
      const timeMs = performance.now();
      for (let z = 0; z < 12; z++) {
        const force = bridgeForce[z] ?? 0;
        if (force > 0.02) {
          const bx = padX + rimW * (0.14 + (z / 11) * 0.74);
          const by = padY + rimH * (0.28 + Math.sin(z * 0.35) * 0.14 + (z / 11) * 0.35);

          // Heatmap core
          const heat = ctx.createRadialGradient(bx, by, 2, bx, by, 64 + force * 60);
          heat.addColorStop(0, `rgba(245, 175, 68, ${Math.min(0.7, force * 0.7)})`);
          heat.addColorStop(0.45, `rgba(215, 130, 45, ${Math.min(0.32, force * 0.32)})`);
          heat.addColorStop(1, 'rgba(215, 130, 45, 0)');
          ctx.fillStyle = heat;
          ctx.fillRect(padX, padY, rimW, rimH);

          // Propagating Acoustic Wavefront Rings
          if (!reducedMotion) {
            const wavePhase = (timeMs * 0.08 + z * 12) % 48;
            ctx.beginPath();
            ctx.arc(bx, by, wavePhase * 1.5, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(255, 215, 130, ${(1 - wavePhase / 48) * force * 0.35})`;
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
        }
      }

      // Curved Hardwood Soundboard Bridge with zigzag Bridge Pins
      ctx.beginPath();
      ctx.moveTo(padX + rimW * 0.12, padY + rimH * 0.34);
      ctx.bezierCurveTo(
        padX + rimW * 0.42,
        padY + rimH * 0.28,
        padX + rimW * 0.68,
        padY + rimH * 0.56,
        padX + rimW * 0.9,
        padY + rimH * 0.68
      );
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#7C5532';
      ctx.stroke();

      // Cast-Iron Brass Plate Rosette Soundholes
      const soundHoles = [
        { x: padX + rimW * 0.32, y: padY + rimH * 0.18, r: 14 },
        { x: padX + rimW * 0.58, y: padY + rimH * 0.36, r: 16 },
        { x: padX + rimW * 0.78, y: padY + rimH * 0.54, r: 11 },
      ];
      for (const hole of soundHoles) {
        ctx.beginPath();
        ctx.arc(hole.x, hole.y, hole.r, 0, Math.PI * 2);
        ctx.fillStyle = '#110F14';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#C8A253';
        ctx.stroke();
      }

      // Treble Duplex Scaling Brass Aliquot Bars
      ctx.strokeStyle = 'rgba(232, 200, 120, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(padX + rimW * 0.72, padY + rimH * 0.62);
      ctx.lineTo(padX + rimW * 0.89, padY + rimH * 0.56);
      ctx.stroke();

      // Cast-Iron Brass Harp Frame Struts & Duplex Scale Hitch-Pins
      ctx.strokeStyle = '#C8A253';
      ctx.lineWidth = 7;
      const struts = [
        [0.2, 0.78, 0.24, 0.12],
        [0.44, 0.78, 0.48, 0.22],
        [0.68, 0.78, 0.74, 0.44],
      ];
      for (const [x1, y1, x2, y2] of struts) {
        ctx.beginPath();
        ctx.moveTo(padX + rimW * x1, padY + rimH * y1);
        ctx.lineTo(padX + rimW * x2, padY + rimH * y2);
        ctx.stroke();
      }

      // Pinblock & Agraffe Pressure Bar with Individual Brass Agraffe Studs
      ctx.fillStyle = 'rgba(200, 162, 83, 0.16)';
      ctx.fillRect(padX, padY + rimH * 0.74, rimW, rimH * 0.18);
      ctx.fillStyle = '#C8A253';
      ctx.fillRect(padX, padY + rimH * 0.76, rimW, 2.5);
      for (let a = 0; a < 24; a++) {
        const ax = padX + rimW * (0.06 + (a / 23) * 0.86);
        ctx.fillStyle = '#F5DF9E';
        ctx.beginPath();
        ctx.arc(ax, padY + rimH * 0.76 + 1.2, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // 56 Piano String Courses (Overstrung Bass + Tenor + Treble)
      const numStrings = 56;
      const sympGlobal = snap?.piano.sympatheticTotal ?? 0;
      for (let i = 0; i < numStrings; i++) {
        const note = Math.round(24 + (i / (numStrings - 1)) * 78);
        const norm = i / (numStrings - 1);
        const xBottom = padX + rimW * (0.06 + norm * 0.86);
        const yBottom = padY + rimH * 0.83;
        const isBass = i < 16;
        const xTop = isBass
          ? padX + rimW * (0.28 + (i / 16) * 0.22)
          : padX + rimW * (0.08 + norm * 0.84);
        const yTop = isBass
          ? padY + rimH * (0.1 + (i / 16) * 0.08)
          : padY + rimH * (0.15 + Math.pow(norm, 1.4) * 0.48);

        const voiceState = activeMap.get(note) ?? activeMap.get(note - 1) ?? activeMap.get(note + 1);
        const energy = voiceState?.energy ?? 0;
        const disp = reducedMotion ? 0 : (voiceState?.disp ?? 0) * 3.8;
        const sympGlow = Math.max(voiceState?.symp ?? 0, sympGlobal * 0.35);

        ctx.beginPath();
        const midX = (xBottom + xTop) * 0.5 + disp;
        const midY = (yBottom + yTop) * 0.5;
        ctx.moveTo(xBottom, yBottom);
        ctx.quadraticCurveTo(midX, midY, xTop, yTop);

        if (energy > 0.05) {
          ctx.strokeStyle = `rgba(255, 228, 155, ${0.5 + energy * 0.5})`;
          ctx.lineWidth = isBass ? 2.4 : 1.6;
        } else if (sympGlow > 0.04) {
          ctx.strokeStyle = `rgba(200, 162, 83, ${0.28 + sympGlow * 0.5})`;
          ctx.lineWidth = isBass ? 1.8 : 1.1;
        } else {
          ctx.strokeStyle = isBass ? 'rgba(196, 150, 95, 0.6)' : 'rgba(215, 220, 228, 0.36)';
          ctx.lineWidth = isBass ? 1.5 : 0.9;
        }
        ctx.stroke();

        // Realistic Hammer Felt Escapement Head & Shank
        const hammerLift = energy * 13;
        const hammerY = yBottom - 16 - hammerLift;
        ctx.fillStyle = energy > 0.05 ? '#FFF9F0' : '#D5CDBC';
        ctx.beginPath();
        ctx.roundRect(xBottom - 2.5, hammerY, 5, 7, [2, 2, 1, 1]);
        ctx.fill();

        // Damper felt blocks that lift up dynamically with note play or damper pedal
        const damperLift = Boolean(voiceState) || damperPedal > 0.25;
        const damperY = yBottom - (damperLift ? 32 : 24);
        ctx.fillStyle = damperLift ? '#B91C1C' : '#6B1D19';
        ctx.fillRect(xBottom - 2, damperY, 4, 3.5);
      }

      // Lid Position Shadow & Angle Mask
      const lidDarkness = Math.max(0, (1 - lidAngle / 60) * 0.55);
      if (lidDarkness > 0.02) {
        ctx.fillStyle = `rgba(8, 9, 12, ${lidDarkness})`;
        ctx.fillRect(padX, padY, rimW, rimH);
      }

      ctx.restore();

      // Microphones with Interactive Polar Pattern Radiation Lobes
      const closeX = padX + rimW * (((params['piano.mic_close_x'] ?? -0.35) + 1.5) / 3.0);
      const closeY = padY + rimH * (1 - ((params['piano.mic_close_y'] ?? 0.85) - 0.2) / 2.3) * 0.72;
      const roomX = padX + rimW * (((params['piano.mic_room_x'] ?? 0.65) + 2.0) / 4.0);
      const roomY = padY + rimH * (1 - ((params['piano.mic_room_y'] ?? 2.4) - 1.0) / 3.5) * 0.65;

      const drawMicWithLobe = (mx: number, my: number, label: string, color: string) => {
        ctx.save();
        // Cardioid or Omni pickup lobe
        ctx.beginPath();
        if (micPolarPattern === 'Cardioid') {
          ctx.arc(mx, my - 14, 24, 0, Math.PI * 2);
          ctx.fillStyle = `${color}18`;
          ctx.fill();
          ctx.strokeStyle = `${color}55`;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 2]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.arc(mx, my, 28, 0, Math.PI * 2);
          ctx.fillStyle = `${color}14`;
          ctx.fill();
          ctx.strokeStyle = `${color}45`;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 2]);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Microphone capsule body
        ctx.beginPath();
        ctx.arc(mx, my, 12, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(14, 15, 19, 0.92)';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = color;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(mx, my, 3.8, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();

        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.fillStyle = '#E8DCC4';
        ctx.fillText(label, mx + 16, my + 3);
        ctx.restore();
      };

      drawMicWithLobe(closeX, closeY, 'Close XY', '#C8A253');
      drawMicWithLobe(roomX, roomY, 'Room Pair', '#93C5FD');

      // Subtle Architectural Section Callouts on Cast-Iron Plate
      ctx.font = '600 9px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(232, 220, 196, 0.45)';
      ctx.fillText('BASS OVERSTRUNG', padX + rimW * 0.16, padY + rimH * 0.16);
      ctx.fillText('TREBLE BRIDGE', padX + rimW * 0.64, padY + rimH * 0.52);
      ctx.fillText('AGRAFFES · HAMMER LINE', padX + rimW * 0.36, padY + rimH * 0.725);

      // Engraved Cast-Iron Plate Inscription seated cleanly along lower-left pinblock apron
      ctx.font = '600 11px "Cormorant Garamond", Georgia, serif';
      ctx.fillStyle = 'rgba(232, 220, 196, 0.85)';
      ctx.fillText('CONCERT GRAND 9FT · CAST HARP PLATE', padX + rimW * 0.035, padY + rimH * 0.89);

      if (voicingNeedleActive) {
        const msg = 'VOICING NEEDLE: Click felt to soften · Shift+Click to harden';
        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        const tw = ctx.measureText(msg).width;
        const bx = w * 0.5 - tw * 0.5 - 8;
        const by = 10;
        ctx.fillStyle = 'rgba(10, 10, 12, 0.84)';
        ctx.fillRect(bx, by, tw + 16, 18);
        ctx.strokeStyle = 'rgba(252, 211, 77, 0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, tw + 16, 18);
        ctx.fillStyle = '#FCD34D';
        ctx.textAlign = 'center';
        ctx.fillText(msg, w * 0.5, by + 12.5);
        ctx.textAlign = 'left';
      }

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
  }, [
    damperPedal,
    lidAngle,
    micPolarPattern,
    params,
    reducedMotion,
    voicingNeedleActive,
  ]);

  const getGrandBox = (w: number, h: number) => {
    const maxW = w - 44;
    const maxH = h - 30;
    const targetAspect = 1.62;
    let rimW = maxW;
    let rimH = rimW / targetAspect;
    if (rimH > maxH) {
      rimH = maxH;
      rimW = rimH * targetAspect;
    }
    return {
      padX: (w - rimW) * 0.5,
      padY: (h - rimH) * 0.5,
      rimW,
      rimH,
    };
  };

  // Pointer handling for Mics & Voicing Needles
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const { padX, padY, rimW, rimH } = getGrandBox(rect.width, rect.height);

    if (voicingNeedleActive) {
      const normX = Math.max(0, Math.min(1, (x - padX) / rimW));
      const note = Math.round(24 + normX * 78);
      const currentShore = pianoTable.find((r) => r.note === note)?.hammerShore ?? hammerShore;
      // Prick needles softens (Shore -4); Shift hardens
      const nextShore = e.shiftKey ? Math.min(95, currentShore + 5) : Math.max(22, currentShore - 4);
      for (let n = note - 2; n <= note + 2; n++) {
        onUpdatePianoRow(n, { hammerShore: nextShore });
      }
      setNeedlePunctures((prev) => [
        ...prev.slice(-16),
        { x, y, zone: e.shiftKey ? 'hardened' : 'needled' },
      ]);
      onParamChange('piano.hammer_hardness', nextShore);
      onTriggerNote(note, 96);
      return;
    }

    const closeX = padX + rimW * (((params['piano.mic_close_x'] ?? -0.35) + 1.5) / 3.0);
    const closeY = padY + rimH * (1 - ((params['piano.mic_close_y'] ?? 0.85) - 0.2) / 2.3) * 0.72;
    const roomX = padX + rimW * (((params['piano.mic_room_x'] ?? 0.65) + 2.0) / 4.0);
    const roomY = padY + rimH * (1 - ((params['piano.mic_room_y'] ?? 2.4) - 1.0) / 3.5) * 0.65;

    if (Math.hypot(x - closeX, y - closeY) < 22) {
      setDragTarget('closeMic');
    } else if (Math.hypot(x - roomX, y - roomY) < 22) {
      setDragTarget('roomMic');
    } else {
      const normX = Math.max(0, Math.min(1, (x - padX) / rimW));
      const note = Math.round(24 + normX * 78);
      onTriggerNote(note, 92);
    }
  };

  useEffect(() => {
    if (!dragTarget) return;
    const onMove = (e: PointerEvent | MouseEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const { padX, padY, rimW, rimH } = getGrandBox(rect.width, rect.height);
      const normX = Math.max(0, Math.min(1, (e.clientX - rect.left - padX) / rimW));
      const normY = Math.max(0, Math.min(1, (e.clientY - rect.top - padY) / (rimH * 0.72)));

      if (dragTarget === 'closeMic') {
        onParamChange('piano.mic_close_x', Number((-1.5 + normX * 3.0).toFixed(2)));
        onParamChange('piano.mic_close_y', Number((0.2 + (1 - normY) * 2.3).toFixed(2)));
      } else if (dragTarget === 'roomMic') {
        onParamChange('piano.mic_room_x', Number((-2.0 + normX * 4.0).toFixed(2)));
        onParamChange('piano.mic_room_y', Number((1.0 + (1 - normY) * 3.5).toFixed(2)));
      }
    };
    const onUp = () => setDragTarget(null);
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
  }, [dragTarget, onParamChange]);

  const bridgeZones = ['A0', 'C2', 'F2', 'C3', 'G3', 'C4', 'G4', 'C5', 'G5', 'C6', 'F6', 'C8'];
  const bridgeBars = (snapshot?.piano.bridgeForceMap ?? new Array(12).fill(0.08)).map((v, idx) => ({
    label: idx % 2 === 0 ? bridgeZones[idx] : '',
    value: Math.min(1, v),
    highlight: v > 0.35,
  }));

  return (
    <div className="flex-1 flex flex-col min-h-0 surface-ebony-lacquer">
      {/* 50/50 Split Down the Middle: Cutaway Stage + Ebony/Brass Console */}
      <div className="flex-1 min-h-0 grid grid-cols-2 chassis-split-seam">
        {/* Left Half: 3/4 Cutaway Canvas */}
        <div className="relative bg-[#09090B] overflow-hidden flex flex-col min-h-0 chassis-stage-frame">
          {/* Machined Brushed-Brass Header Strip */}
          <div className="px-3 py-1.5 bg-[#12100E] border-b border-[#3C3020] chassis-bevel flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="font-regal text-[11px] xl:text-[11.5px] uppercase text-[#E8DCC4] font-semibold truncate">
                Concert Grand 9ft
              </h3>
              <span className="text-[9.5px] font-mono tabular-nums text-[#C8A253]/90 whitespace-nowrap shrink-0">
                Symp {Math.round((snapshot?.piano.sympatheticTotal ?? 0) * 100)}%
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <SegmentedControl
                options={['Cardioid', 'Omni'] as const}
                value={micPolarPattern}
                onChange={setMicPolarPattern}
                accentColor="#C8A253"
                ariaLabel="Microphone Polar Pattern"
                size="xs"
              />
              <SegmentedControl
                options={[
                  { value: '0', label: 'Closed', title: 'Lid Closed (0°)' },
                  { value: '22', label: 'Half', title: 'Half Stick (22°)' },
                  { value: '52', label: 'Full', title: 'Full Stick (52°)' },
                ]}
                value={lidAngle < 11 ? '0' : lidAngle < 38 ? '22' : '52'}
                onChange={(val) => onParamChange('piano.lid_angle', Number(val))}
                accentColor="#C8A253"
                ariaLabel="Piano Lid Position"
                size="xs"
              />
              <TactileButton
                active={voicingNeedleActive}
                onClick={() => setVoicingNeedleActive((v) => !v)}
                accentColor="#C8A253"
                title="Click hammer felt to prick with 3-needle voicing tool; Shift+Click to harden"
              >
                <span>Voicing</span>
                {needlePunctures.length > 0 && (
                  <span className="text-[9px] font-mono opacity-80">({needlePunctures.length})</span>
                )}
              </TactileButton>
            </div>
          </div>

          <div className="relative flex-1 min-h-0">
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              className={`w-full h-full block ${
                voicingNeedleActive ? 'cursor-crosshair' : 'cursor-pointer'
              }`}
            />
            <div className="absolute bottom-2 left-3 pointer-events-none text-[9.5px] font-mono tabular-nums text-[#E8DCC4]/80 bg-black/65 px-2 py-0.5 border border-[#C8A253]/35 rounded-[2px]">
              XY ({(params['piano.mic_close_x'] ?? -0.35).toFixed(2)}m, {(params['piano.mic_close_y'] ?? 0.85).toFixed(2)}m) · Room ({(params['piano.mic_room_x'] ?? 0.65).toFixed(2)}m, {(params['piano.mic_room_y'] ?? 2.4).toFixed(2)}m)
            </div>
          </div>
        </div>

        {/* Right Half: Split Analyzer + Voicing Mechanics & Pedal Lyre */}
        <div className="bg-[#101013] flex flex-col divide-y divide-[#382D1F] min-h-0 overflow-hidden chassis-stage-frame">
          {/* Zone 1: Split Signal & Soundboard Bridge Analyzer */}
          <UniformAnalyzer
            title="Concert Grand · Signal"
            accentColor="#C8A253"
            secondaryColor="#F5DF9E"
            readout={`${midiToNoteName(inspectedNote)} · Beat ${snapshot?.piano.beatRateHz.toFixed(2) ?? '0.72'} Hz`}
            mode={analyzerMode}
            onModeChange={setAnalyzerMode}
            waveform={snapshot?.outputScope}
            waveLegend="Triple Unison"
            spectrumLegend="Bridge Force (A0→C8)"
            spectrumBars={bridgeBars}
            fillHeight
            reducedMotion={reducedMotion}
          />

          {/* Zone 2: Focused Voicing, Scaling & Cast-Brass Pedal Lyre */}
          <div className="flex-[5.5_1_0%] min-h-0 flex flex-col px-3 py-2.5 bg-[#0E0D0C] overflow-hidden gap-2">
            {/* Upper Voicing & Scaling Bay */}
            <div className="flex-1 min-h-0 px-2.5 py-2 bg-[#13110E] chassis-well border-[#382D1F] rounded-[2px] flex flex-col justify-evenly gap-1.5">
              {/* Hammer Felt Cross-Section + Shore Hardness */}
              <div className="flex items-center gap-3">
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Hammer Felt Hardness"
                  aria-valuemin={20}
                  aria-valuemax={95}
                  aria-valuenow={hammerShore}
                  onPointerDown={(e) => {
                    const startY = e.clientY;
                    const startVal = hammerShore;
                    const onMove = (ev: PointerEvent | MouseEvent) => {
                      const dy = startY - ev.clientY;
                      const next = Math.max(20, Math.min(95, Math.round(startVal + dy / 2)));
                      onParamChange('piano.hammer_hardness', next);
                    };
                    const onUp = () => {
                      window.removeEventListener('pointermove', onMove);
                      window.removeEventListener('pointerup', onUp);
                    };
                    window.addEventListener('pointermove', onMove);
                    window.addEventListener('pointerup', onUp);
                  }}
                  onDoubleClick={() => onParamChange('piano.hammer_hardness', 58)}
                  onKeyDown={(e) => {
                    const step = e.shiftKey ? 1 : 4;
                    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                      e.preventDefault();
                      onParamChange('piano.hammer_hardness', Math.min(95, hammerShore + step));
                    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                      e.preventDefault();
                      onParamChange('piano.hammer_hardness', Math.max(20, hammerShore - step));
                    } else if (e.key === 'Home') {
                      e.preventDefault();
                      onParamChange('piano.hammer_hardness', 58);
                    }
                  }}
                  className="w-11 h-10 rounded-[2px] bg-[#070709] chassis-well border-[#3C3020] flex flex-col items-center justify-end pb-0.5 cursor-ns-resize shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
                  title="Drag vertically to squeeze/harden hammer felt (DblClick=Reset)"
                >
                  <div
                    className="rounded-t-full bg-gradient-to-b from-[#FAF5EA] via-[#DDD2BC] to-[#B6A789] border border-[#C8A253]/40 transition-all shadow-sm"
                    style={{
                      width: `${22 - (hammerShore - 20) * 0.12}px`,
                      height: `${15 - (hammerShore - 20) * 0.06}px`,
                    }}
                  />
                  <div className="w-2.5 h-1.5 bg-gradient-to-b from-[#7C2D12] to-[#451A03] border-x border-amber-900/50" />
                  <div className="w-1.5 h-1 bg-[#A16207]" />
                </div>
                <div className="flex-1 min-w-0">
                  <HardwareSlider
                    label="Hammer Felt Hardness"
                    value={hammerShore}
                    min={20}
                    max={95}
                    step={1}
                    defaultValue={58}
                    unit=" Shore"
                    accentColor="#C8A253"
                    variant="brass"
                    compact
                    onChange={(val) => onParamChange('piano.hammer_hardness', val)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <HardwareSlider
                  label="Unison Detune"
                  value={unisonDetune}
                  min={0}
                  max={12}
                  step={0.1}
                  defaultValue={2.4}
                  unit=" ct"
                  accentColor="#C8A253"
                  variant="brass"
                  compact
                  onChange={(val) => onParamChange('piano.unison_detune', val)}
                />

                <HardwareSlider
                  label="Railsback Stretch (B)"
                  value={inharm}
                  min={0.5}
                  max={8.0}
                  step={0.1}
                  defaultValue={3.2}
                  accentColor="#C8A253"
                  variant="brass"
                  compact
                  formatValue={(v) => `${v.toFixed(1)}×10⁻⁴`}
                  onChange={(val) => onParamChange('piano.inharmonicity', val)}
                />
              </div>
            </div>

            {/* Cast Brass Pedal Lyre Bay */}
            <div className="flex-1 min-h-0 px-2.5 py-2 bg-[#13110E] chassis-well border-[#382D1F] rounded-[2px] flex flex-col justify-between gap-1.5">
              <div className="flex items-center justify-between shrink-0">
                <span className="font-regal text-[11px] uppercase text-[#E8DCC4] font-semibold">
                  Pedal Lyre
                </span>
                <span className="text-[9.5px] font-mono text-[#C8A253]/85 uppercase">Half-Pedal Brass</span>
              </div>
              <div className="grid grid-cols-3 gap-2.5 items-center my-auto">
                {[
                  { id: 'piano.pedal_una_corda', label: 'Una Corda', val: unaCordaPedal },
                  { id: 'piano.pedal_sostenuto', label: 'Sostenuto', val: sostenutoPedal },
                  { id: 'piano.pedal_damper', label: 'Damper', val: damperPedal },
                ].map((ped) => (
                  <VerticalFader
                    key={ped.id}
                    label={ped.label}
                    value={ped.val}
                    min={0}
                    max={1}
                    step={0.01}
                    defaultValue={0}
                    accentColor="#C8A253"
                    capStyle="brass_pedal"
                    invertDirection
                    heightClass="h-12 lg:h-14 xl:h-16"
                    onChange={(next) => onParamChange(ped.id, next)}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Voice Macros + Open the Hood Lab */}
      <MacroDrawer
        title="Concert Grand Voicing"
        subtitle="Ebony · Cast Brass · Spruce"
        accentColor="#C8A253"
        knobVariant="brass"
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
                  { value: 'action', label: 'Action Internals & Voicing Bench' },
                  { value: 'table', label: '88-Key Unison Beating Table' },
                ]}
                value={labTab}
                onChange={setLabTab}
                accentColor="#C8A253"
                ariaLabel="Piano Lab View"
                size="xs"
              />
              <span className="font-mono text-[11px] text-zinc-400">
                Inspected: {midiToNoteName(inspectedNote)}
              </span>
            </div>

            {labTab === 'action' ? (
              <PianoActionInternal
                note={inspectedNote}
                shoreHardness={hammerShore}
                onShoreChange={(val) => onParamChange('piano.hammer_hardness', val)}
                onTriggerStrike={() => onTriggerNote(inspectedNote, 96)}
                reducedMotion={reducedMotion}
                isActive={Boolean(snapshot?.activeVoices.some((v) => v.note === inspectedNote))}
              />
            ) : (
              <div>
                <div className="grid grid-cols-6 gap-2 text-[11px] font-mono text-zinc-400 border-b border-zinc-800 pb-1">
                  <span>Note</span>
                  <span>Left (ct)</span>
                  <span>Center (ct)</span>
                  <span>Right (ct)</span>
                  <span>Felt (Shore)</span>
                  <span>B ×10⁴</span>
                </div>
                <div className="space-y-1 max-h-36 overflow-y-auto mt-1">
                  {pianoTable
                    .filter((r) => Math.abs(r.note - inspectedNote) <= 8)
                    .map((row) => (
                      <div
                        key={row.note}
                        className={`grid grid-cols-6 gap-2 items-center text-[11px] font-mono tabular-nums px-1.5 py-1 rounded ${
                          row.note === inspectedNote ? 'bg-[#C8A253]/15 text-[#F4EFE6]' : 'text-zinc-300'
                        }`}
                      >
                        <span>{midiToNoteName(row.note)}</span>
                        <input
                          type="number"
                          step={0.1}
                          value={row.leftCents}
                          onChange={(e) => onUpdatePianoRow(row.note, { leftCents: Number(e.target.value) })}
                          className="bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-zinc-200 w-16"
                        />
                        <input
                          type="number"
                          step={0.1}
                          value={row.centerCents}
                          onChange={(e) => onUpdatePianoRow(row.note, { centerCents: Number(e.target.value) })}
                          className="bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-zinc-200 w-16"
                        />
                        <input
                          type="number"
                          step={0.1}
                          value={row.rightCents}
                          onChange={(e) => onUpdatePianoRow(row.note, { rightCents: Number(e.target.value) })}
                          className="bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-zinc-200 w-16"
                        />
                        <input
                          type="number"
                          step={1}
                          value={row.hammerShore}
                          onChange={(e) => onUpdatePianoRow(row.note, { hammerShore: Number(e.target.value) })}
                          className="bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-zinc-200 w-16"
                        />
                        <span>{row.inharmonicityB.toFixed(2)}</span>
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
