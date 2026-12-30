import { useEffect, useRef } from 'react';
import type { HitEvent, JudgmentType } from '../types/replay';
import { formatTime, judgmentColor } from './format';

interface HitErrorScatterProps {
  hitEvents: HitEvent[];
  lengthMs: number;
  meanErrorMs: number;
}

const LEGEND_ITEMS: ReadonlyArray<{ key: JudgmentType; label: string }> = [
  { key: 'MAX', label: 'MARVELOUS' },
  { key: '300', label: 'PERFECT' },
  { key: '200', label: 'GREAT' },
  { key: '100', label: 'GOOD' },
  { key: '50', label: 'OK' },
  { key: 'MISS', label: 'MISS' },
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
      const height = canvas.clientHeight || 310;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctx.fillStyle = '#020304';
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
      ctx.fillStyle = 'rgba(244, 244, 242, 0.045)';
      ctx.fillRect(padL, midY - bandH, plotW, bandH * 2);

      // Vertical time division rules
      const maxTime = Math.max(lengthMs, ...hitEvents.map((e) => e.targetTimeMs), 1000);
      ctx.font = '10px "Share Tech Mono", monospace';
      ctx.textBaseline = 'top';
      for (let i = 0; i <= 4; i++) {
        const ratio = i / 4;
        const x = Math.round(padL + ratio * plotW) + 0.5;
        ctx.strokeStyle = i === 0 || i === 4 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();

        ctx.fillStyle = '#7e848c';
        ctx.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
        const tMs = maxTime * ratio;
        ctx.fillText(maxTime < 10000 ? `${(tMs / 1000).toFixed(1)}s` : formatTime(tMs), x, padT + plotH + 7);
      }

      // Ticked horizontal ms rules & glowing 0ms center hairline
      const ticks = [-150, -100, -50, 0, 50, 100, 150];
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ticks.forEach((t) => {
        const y = Math.round(midY - (t / rangeMs) * (plotH / 2)) + 0.5;
        const isZero = t === 0;
        if (isZero) {
          ctx.fillStyle = 'rgba(244,244,242,0.14)';
          ctx.fillRect(padL, y - 2, plotW, 4);
        }
        ctx.strokeStyle = isZero ? 'rgba(244,244,242,0.88)' : 'rgba(255,255,255,0.09)';
        ctx.lineWidth = isZero ? 1.2 : 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.strokeStyle = isZero ? '#f4f4f2' : 'rgba(255,255,255,0.34)';
        ctx.beginPath();
        ctx.moveTo(padL - 5, y);
        ctx.lineTo(padL, y);
        ctx.stroke();

        ctx.fillStyle = isZero ? '#f4f4f2' : '#7e848c';
        ctx.fillText(`${t > 0 ? '+' : ''}${t}`, padL - 8, y);
      });

      // Dashed ember mean hairline
      const meanClamped = Math.max(-rangeMs, Math.min(rangeMs, meanErrorMs));
      const meanY = Math.round(midY - (meanClamped / rangeMs) * (plotH / 2)) + 0.5;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#ff6a2b';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padL, meanY);
      ctx.lineTo(padL + plotW, meanY);
      ctx.stroke();
      ctx.restore();

      // Hit error dots over song time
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
          ctx.globalAlpha = 0.88;
          ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
        }
      }
      ctx.globalAlpha = 1;

      // Axis & mean callouts (placed away from 0ms centerline with solid backing)
      ctx.fillStyle = '#7e848c';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('LATE (+MS)', padL + 6, padT + 4);
      ctx.textBaseline = 'bottom';
      ctx.fillText('EARLY (-MS)', padL + 6, padT + plotH - 4);

      const meanTxt = `MEAN ${meanErrorMs >= 0 ? `+${meanErrorMs.toFixed(1)}` : meanErrorMs.toFixed(1)} MS`;
      const tw = ctx.measureText(meanTxt).width;
      const boxW = tw + 10;
      const boxH = 14;
      const putBelow = meanY >= midY;
      const rawBoxY = putBelow ? meanY + 5 : meanY - 5 - boxH;
      const boxY = Math.max(padT + 3, Math.min(padT + plotH - boxH - 3, rawBoxY));
      const boxX = padL + plotW - boxW - 3;
      ctx.fillStyle = '#020304';
      ctx.fillRect(boxX, boxY, boxW, boxH);
      ctx.fillStyle = '#ff6a2b';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(meanTxt, boxX + boxW - 4, boxY + boxH / 2 + 0.5);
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
        className="scatter-canvas"
        style={{ height: 310 }}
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
          letterSpacing: '0.06em',
          color: 'var(--soft)',
        }}
        aria-label="Timing scatter legend"
      >
        {LEGEND_ITEMS.map((item) => (
          <span key={item.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span className="k-dot" style={{ background: judgmentColor(item.key) }} aria-hidden="true" />
            <span>{item.label}</span>
          </span>
        ))}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 12, height: 0, borderTop: '1.5px dashed var(--call)' }} aria-hidden="true" />
          <span>MEAN</span>
        </span>
      </div>
    </div>
  );
}
