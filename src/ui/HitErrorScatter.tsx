import { useEffect, useRef } from 'react';
import type { HitEvent, JudgmentType } from '../types/replay';
import { formatTime, judgmentColor } from './format';

interface HitErrorScatterProps {
  hitEvents: HitEvent[];
  lengthMs: number;
  meanErrorMs: number;
}

const LEGEND_ITEMS: ReadonlyArray<{ key: JudgmentType; label: string }> = [
  { key: 'MAX', label: 'Marvelous' },
  { key: '300', label: 'Perfect' },
  { key: '200', label: 'Great' },
  { key: '100', label: 'Good' },
  { key: '50', label: 'OK' },
  { key: 'MISS', label: 'Miss' },
];

export function HitErrorScatter({ hitEvents, lengthMs, meanErrorMs }: HitErrorScatterProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.clientWidth || 560;
      const height = canvas.clientHeight || 300;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctx.fillStyle = '#050507';
      ctx.fillRect(0, 0, width, height);

      const padL = 46;
      const padR = 14;
      const padT = 16;
      const padB = 26;
      const plotW = Math.max(20, width - padL - padR);
      const plotH = Math.max(20, height - padT - padB);
      const midY = padT + plotH / 2;
      const rangeMs = 150;

      // Subtle ±25ms precision corridor
      const bandH = (25 / rangeMs) * (plotH / 2);
      ctx.fillStyle = 'rgba(244, 242, 237, 0.04)';
      ctx.fillRect(padL, midY - bandH, plotW, bandH * 2);

      // Vertical time division rules
      const maxTime = Math.max(lengthMs, ...hitEvents.map((e) => e.targetTimeMs), 1000);
      ctx.font = '10px "JetBrains Mono Variable", ui-monospace, monospace';
      ctx.textBaseline = 'top';
      for (let i = 0; i <= 4; i++) {
        const ratio = i / 4;
        const x = Math.round(padL + ratio * plotW) + 0.5;
        ctx.strokeStyle = i === 0 || i === 4 ? 'rgba(244, 242, 237, 0.14)' : 'rgba(244, 242, 237, 0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();

        ctx.fillStyle = '#9A9893';
        ctx.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
        const tMs = maxTime * ratio;
        ctx.fillText(maxTime < 10000 ? `${(tMs / 1000).toFixed(1)}s` : formatTime(tMs), x, padT + plotH + 7);
      }

      // Horizontal ms rules & crisp 0ms center hairline
      const ticks = [-150, -100, -50, 0, 50, 100, 150];
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ticks.forEach((t) => {
        const y = Math.round(midY - (t / rangeMs) * (plotH / 2)) + 0.5;
        const isZero = t === 0;
        if (isZero) {
          ctx.fillStyle = 'rgba(244, 242, 237, 0.10)';
          ctx.fillRect(padL, y - 2, plotW, 4);
        }
        ctx.strokeStyle = isZero ? 'rgba(244, 242, 237, 0.80)' : 'rgba(244, 242, 237, 0.08)';
        ctx.lineWidth = isZero ? 1.2 : 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.strokeStyle = isZero ? '#F4F2ED' : 'rgba(244, 242, 237, 0.28)';
        ctx.beginPath();
        ctx.moveTo(padL - 5, y);
        ctx.lineTo(padL, y);
        ctx.stroke();

        ctx.fillStyle = isZero ? '#F4F2ED' : '#9A9893';
        ctx.fillText(`${t > 0 ? '+' : ''}${t}`, padL - 8, y);
      });

      // Dashed vermilion mean hairline
      const meanClamped = Math.max(-rangeMs, Math.min(rangeMs, meanErrorMs));
      const meanY = Math.round(midY - (meanClamped / rangeMs) * (plotH / 2)) + 0.5;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#FF3D2E';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padL, meanY);
      ctx.lineTo(padL + plotW, meanY);
      ctx.stroke();
      ctx.restore();

      // Hit error dots over song timeline
      for (const ev of hitEvents) {
        const x = padL + Math.max(0, Math.min(1, ev.targetTimeMs / maxTime)) * plotW;
        if (ev.judgment === 'MISS') {
          ctx.fillStyle = judgmentColor('MISS');
          ctx.globalAlpha = 0.92;
          ctx.fillRect(x - 1, padT + 1, 2, 7);
          ctx.fillRect(x - 1, padT + plotH - 8, 2, 7);
        } else {
          const err = Math.max(-rangeMs, Math.min(rangeMs, ev.errorMs));
          const y = midY - (err / rangeMs) * (plotH / 2);
          ctx.fillStyle = judgmentColor(ev.judgment);
          ctx.globalAlpha = 0.9;
          ctx.beginPath();
          ctx.arc(x, y, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      // Axis & non-overlapping MEAN tag (always clear of 0ms centerline)
      ctx.fillStyle = '#9A9893';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('LATE (+ms)', padL + 6, padT + 4);
      ctx.textBaseline = 'bottom';
      ctx.fillText('EARLY (-ms)', padL + 6, padT + plotH - 4);

      const meanTxt = `MEAN ${meanErrorMs >= 0 ? `+${meanErrorMs.toFixed(1)}` : meanErrorMs.toFixed(1)} ms`;
      const tw = ctx.measureText(meanTxt).width;
      const boxW = tw + 12;
      const boxH = 16;
      const putBelow = meanY >= midY;
      const rawBoxY = putBelow ? meanY + 6 : meanY - 6 - boxH;
      const boxY = Math.max(padT + 3, Math.min(padT + plotH - boxH - 3, rawBoxY));
      const boxX = padL + plotW - boxW - 4;
      ctx.fillStyle = '#0C0C10';
      ctx.fillRect(boxX, boxY, boxW, boxH);
      ctx.strokeStyle = 'rgba(255, 61, 46, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(boxX + 0.5, boxY + 0.5, boxW - 1, boxH - 1);
      ctx.fillStyle = '#FF7E74';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(meanTxt, boxX + boxW - 5, boxY + boxH / 2 + 0.5);
    };

    draw();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(draw) : null;
    ro?.observe(canvas);
    return () => ro?.disconnect();
  }, [hitEvents, lengthMs, meanErrorMs]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <canvas
        ref={canvasRef}
        className="kf-scatter-canvas"
        aria-label="Hit error scatter plot over song time"
      />
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '8px 14px',
          alignItems: 'center',
          fontFamily: 'var(--font-mono)',
          fontSize: 10.5,
          letterSpacing: '0.04em',
          color: 'var(--ink-2)',
        }}
        aria-label="Timing scatter legend"
      >
        {LEGEND_ITEMS.map((item) => (
          <span key={item.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span className="kf-dot" style={{ background: judgmentColor(item.key) }} aria-hidden="true" />
            <span>{item.label}</span>
          </span>
        ))}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 12, height: 0, borderTop: '1.5px dashed var(--accent)' }} aria-hidden="true" />
          <span>Mean</span>
        </span>
      </div>
    </div>
  );
}
