import React, { useEffect, useRef } from 'react';
import { SegmentedControl } from './HardwareButton';

export type AnalyzerMode = 'split' | 'wave' | 'spectrum';

export interface SpectrumBarItem {
  label: string;
  sublabel?: string;
  value: number; // 0..1
  highlight?: boolean;
}

interface UniformAnalyzerProps {
  title: string;
  accentColor: string;
  secondaryColor?: string;
  readout: string;
  mode: AnalyzerMode;
  onModeChange: (mode: AnalyzerMode) => void;
  waveform?: ArrayLike<number>;
  secondaryWave?: ArrayLike<number>;
  waveLegend?: string;
  spectrumLegend?: string;
  spectrumBars?: SpectrumBarItem[];
  curvePoints?: number[]; // normalized 0..1 values along X
  curveDot?: { x: number; y: number }; // normalized 0..1 (x: 0..1, y: 0..1 bottom->top)
  axisLeft?: string;
  axisCenter?: string;
  axisRight?: string;
  heightClass?: string;
  fillHeight?: boolean;
  reducedMotion?: boolean;
  headerControls?: React.ReactNode;
}

export const UniformAnalyzer: React.FC<UniformAnalyzerProps> = ({
  title,
  accentColor,
  secondaryColor = '#F59E0B',
  readout,
  mode,
  onModeChange,
  waveform,
  secondaryWave,
  waveLegend = 'Output Waveform',
  spectrumLegend = 'Spectral Response',
  spectrumBars,
  curvePoints,
  curveDot,
  axisLeft,
  axisCenter,
  axisRight,
  heightClass = 'h-[clamp(96px,18vh,168px)]',
  fillHeight = false,
  reducedMotion = false,
  headerControls,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dataRef = useRef({
    waveform,
    secondaryWave,
    spectrumBars,
    curvePoints,
    curveDot,
    mode,
    accentColor,
    secondaryColor,
    waveLegend,
    spectrumLegend,
    axisLeft,
    axisCenter,
    axisRight,
  });
  dataRef.current = {
    waveform,
    secondaryWave,
    spectrumBars,
    curvePoints,
    curveDot,
    mode,
    accentColor,
    secondaryColor,
    waveLegend,
    spectrumLegend,
    axisLeft,
    axisCenter,
    axisRight,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(200, Math.floor(rect.width));
      const h = Math.max(96, Math.floor(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const d = dataRef.current;

      // Dark calibrated CRT glass backdrop
      ctx.fillStyle = '#060709';
      ctx.fillRect(0, 0, w, h);

      // Subtle inner vignette
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, w * 0.72);
      vig.addColorStop(0, 'rgba(255,255,255,0.025)');
      vig.addColorStop(1, 'rgba(0,0,0,0.38)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      const padT = 18;
      const padB = 18;
      const plotH = Math.max(40, h - padT - padB);

      const drawGraticule = (x0: number, pw: number) => {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
        ctx.lineWidth = 1;
        const cols = 4;
        for (let i = 1; i < cols; i++) {
          const gx = x0 + (i / cols) * pw;
          ctx.beginPath();
          ctx.moveTo(gx, padT);
          ctx.lineTo(gx, padT + plotH);
          ctx.stroke();
        }
        for (let j = 0; j <= 4; j++) {
          const gy = padT + (j / 4) * plotH;
          ctx.beginPath();
          ctx.moveTo(x0, gy);
          ctx.lineTo(x0 + pw, gy);
          ctx.stroke();
        }
        // Subtle bench CRT crosshair sub-ticks along center axes
        const midY = padT + plotH * 0.5;
        const midX = x0 + pw * 0.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        for (let t = 1; t < 16; t++) {
          if (t % 4 === 0) continue;
          const tx = x0 + (t / 16) * pw;
          ctx.beginPath();
          ctx.moveTo(tx, midY - 2);
          ctx.lineTo(tx, midY + 2);
          ctx.stroke();
        }
        for (let s = 1; s < 16; s++) {
          if (s % 4 === 0) continue;
          const sy = padT + (s / 16) * plotH;
          ctx.beginPath();
          ctx.moveTo(midX - 2, sy);
          ctx.lineTo(midX + 2, sy);
          ctx.stroke();
        }
      };

      const renderWavePane = (x0: number, pw: number) => {
        drawGraticule(x0, pw);
        const midY = padT + plotH * 0.5;

        // Zero-crossing dashed axis
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x0, midY);
        ctx.lineTo(x0 + pw, midY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Secondary comparison trace
        if (d.secondaryWave && d.secondaryWave.length > 1) {
          ctx.beginPath();
          const len2 = d.secondaryWave.length;
          for (let i = 0; i < len2; i++) {
            const x = x0 + (i / (len2 - 1)) * pw;
            const val = Math.max(-1, Math.min(1, d.secondaryWave[i] ?? 0));
            const y = midY - val * (plotH * 0.42);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = `${d.secondaryColor}AA`;
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 1.3;
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Primary live DSP audio waveform
        const wave = d.waveform && d.waveform.length > 1 ? d.waveform : new Array(64).fill(0);
        let peak = 0;
        for (let i = 0; i < wave.length; i++) {
          const a = Math.abs(wave[i] ?? 0);
          if (a > peak) peak = a;
        }
        const gain = peak > 0.012 && peak < 0.35 ? Math.min(2.6, 0.45 / peak) : 1;

        ctx.beginPath();
        for (let i = 0; i < wave.length; i++) {
          const x = x0 + (i / (wave.length - 1)) * pw;
          const v = Math.max(-0.96, Math.min(0.96, (wave[i] ?? 0) * gain));
          const y = midY - v * (plotH * 0.44);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        ctx.strokeStyle = d.accentColor;
        ctx.lineWidth = 1.9;
        ctx.shadowColor = d.accentColor;
        ctx.shadowBlur = peak > 0.02 ? 6 : 0;
        ctx.stroke();
        ctx.shadowBlur = 0;

        ctx.font = '600 9px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(228, 228, 231, 0.78)';
        ctx.fillText(d.waveLegend, x0 + 2, 12, Math.max(60, pw - 58));

        const peakDb = peak > 0.002 ? Math.max(-60, 20 * Math.log10(peak)).toFixed(1) : '-∞';
        ctx.textAlign = 'right';
        ctx.fillStyle = d.accentColor;
        ctx.fillText(`PK ${peakDb}dB`, x0 + pw - 2, 12);
        ctx.textAlign = 'left';

        ctx.fillStyle = '#71717A';
        ctx.font = '500 8.5px "JetBrains Mono", monospace';
        ctx.fillText('0 ms', x0 + 2, h - 5);
        ctx.textAlign = 'right';
        ctx.fillText('24 ms', x0 + pw - 2, h - 5);
        ctx.textAlign = 'left';
      };

      const renderSpectrumPane = (x0: number, pw: number) => {
        const hasCurve = Boolean(d.curvePoints && d.curvePoints.length > 1);
        const padLeftAxis = hasCurve ? 4 : 26;
        const plotX = x0 + padLeftAxis;
        const plotW = Math.max(48, pw - padLeftAxis - 4);
        drawGraticule(plotX, plotW);

        ctx.font = '600 9px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(228, 228, 231, 0.78)';
        ctx.fillText(d.spectrumLegend, x0 + 2, 12, Math.max(60, pw - 6));

        if (hasCurve && d.curvePoints) {
          const baseY = padT + plotH;
          ctx.beginPath();
          for (let i = 0; i < d.curvePoints.length; i++) {
            const x = plotX + (i / (d.curvePoints.length - 1)) * plotW;
            const y = padT + (1 - Math.max(0, Math.min(1, d.curvePoints[i]))) * plotH;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }

          ctx.save();
          ctx.lineTo(plotX + plotW, baseY);
          ctx.lineTo(plotX, baseY);
          ctx.closePath();
          const area = ctx.createLinearGradient(0, padT, 0, baseY);
          area.addColorStop(0, `${d.accentColor}44`);
          area.addColorStop(1, `${d.accentColor}04`);
          ctx.fillStyle = area;
          ctx.fill();
          ctx.restore();

          ctx.beginPath();
          for (let i = 0; i < d.curvePoints.length; i++) {
            const x = plotX + (i / (d.curvePoints.length - 1)) * plotW;
            const y = padT + (1 - Math.max(0, Math.min(1, d.curvePoints[i]))) * plotH;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = d.accentColor;
          ctx.lineWidth = 1.9;
          ctx.stroke();

          if (d.curveDot) {
            const dx = plotX + Math.max(0, Math.min(1, d.curveDot.x)) * plotW;
            const dy = padT + (1 - Math.max(0, Math.min(1, d.curveDot.y))) * plotH;
            ctx.strokeStyle = `${d.secondaryColor}88`;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(dx, padT);
            ctx.lineTo(dx, baseY);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = `${d.accentColor}38`;
            ctx.beginPath();
            ctx.arc(dx, dy, 6, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = d.accentColor;
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(dx, dy, 3.4, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }

          ctx.font = '500 8.5px "JetBrains Mono", monospace';
          ctx.fillStyle = '#71717A';
          if (d.axisLeft) ctx.fillText(d.axisLeft, plotX + 2, h - 5);
          if (d.axisCenter) {
            ctx.textAlign = 'center';
            ctx.fillText(d.axisCenter, plotX + plotW * 0.5, h - 5);
          }
          if (d.axisRight) {
            ctx.textAlign = 'right';
            ctx.fillText(d.axisRight, plotX + plotW - 2, h - 5);
          }
          ctx.textAlign = 'left';
        } else if (d.spectrumBars && d.spectrumBars.length > 0) {
          ctx.font = '500 8.5px "JetBrains Mono", monospace';
          ctx.fillStyle = '#71717A';
          ctx.fillText('0dB', x0 + 2, padT + 4);
          ctx.fillText('-12', x0 + 3, padT + plotH * 0.5 + 3);
          ctx.fillText('-24', x0 + 3, padT + plotH);

          const bars = d.spectrumBars;
          const count = bars.length;
          const slotW = plotW / count;
          const barW = Math.max(6, Math.min(22, slotW * 0.62));

          for (let i = 0; i < count; i++) {
            const item = bars[i];
            const val = Math.max(0, Math.min(1, item.value));
            const bx = plotX + i * slotW + (slotW - barW) * 0.5;
            const barH = Math.max(2, val * plotH);
            const by = padT + plotH - barH;

            ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
            ctx.fillRect(bx, padT, barW, plotH);

            const barColor = item.highlight ? d.secondaryColor : d.accentColor;
            const grad = ctx.createLinearGradient(0, by, 0, padT + plotH);
            grad.addColorStop(0, barColor);
            grad.addColorStop(1, `${barColor}30`);
            ctx.fillStyle = grad;
            ctx.fillRect(bx, by, barW, barH);

            ctx.fillStyle = val > 0.04 ? '#F4F4F5' : 'rgba(255,255,255,0.18)';
            ctx.fillRect(bx, by, barW, 1.5);

            if (item.label) {
              ctx.font = '600 8.5px "JetBrains Mono", monospace';
              ctx.fillStyle = item.highlight ? d.secondaryColor : '#A1A1AA';
              ctx.textAlign = 'center';
              ctx.fillText(item.label, bx + barW * 0.5, h - 5);
            }
          }
          ctx.textAlign = 'left';
        }
      };

      if (d.mode === 'split') {
        const midX = Math.floor(w * 0.5);
        const gap = 8;
        renderWavePane(8, Math.max(80, midX - 8 - gap));
        renderSpectrumPane(midX + gap, Math.max(80, w - midX - gap - 8));

        // Machined Center Split Divider
        ctx.fillStyle = 'rgba(0, 0, 0, 0.9)';
        ctx.fillRect(midX - 1.5, 0, 3, h);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fillRect(midX - 0.5, 4, 1, h - 8);
      } else if (d.mode === 'wave') {
        renderWavePane(10, Math.max(80, w - 20));
      } else {
        renderSpectrumPane(10, Math.max(80, w - 20));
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
  }, [reducedMotion]);

  return (
    <div className={`px-3 py-2 flex flex-col gap-1.5 ${fillHeight ? 'flex-[4.5_1_0%] min-h-[120px]' : 'shrink-0'}`}>
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h3 className="font-regal text-[11.5px] font-semibold uppercase text-zinc-100 truncate">
            {title}
          </h3>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className="text-[10px] font-mono tabular-nums font-semibold whitespace-nowrap"
            style={{ color: accentColor }}
          >
            {readout}
          </span>
          <SegmentedControl
            options={[
              { value: 'split', label: 'Split' },
              { value: 'wave', label: 'Wave' },
              { value: 'spectrum', label: 'Spec' },
            ]}
            value={mode}
            onChange={onModeChange}
            accentColor={accentColor}
            ariaLabel={`${title} Display Mode`}
            size="xs"
          />
        </div>
      </div>

      {headerControls && <div className="shrink-0">{headerControls}</div>}

      <canvas
        ref={canvasRef}
        className={`w-full ${fillHeight ? 'flex-1 min-h-[76px]' : heightClass} rounded-[2px] chassis-well block`}
      />
    </div>
  );
};
