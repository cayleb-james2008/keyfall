import { useEffect, useRef } from 'react';
import type { HitEvent } from '../types/replay';
import { judgmentColor } from './format';

interface HitErrorScatterProps {
  hitEvents: HitEvent[];
  lengthMs: number;
  meanErrorMs: number;
}

export function HitErrorScatter({ hitEvents, lengthMs, meanErrorMs }: HitErrorScatterProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 480;
    const height = canvas.clientHeight || 210;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, width, height);
    const padL = 42;
    const padR = 14;
    const padT = 14;
    const padB = 24;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);
    const midY = padT + plotH / 2;
    const rangeMs = 150;

    // Background band for ±50ms
    const bandH = (50 / rangeMs) * (plotH / 2);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
    ctx.fillRect(padL, midY - bandH, plotW, bandH * 2);

    // Reference grid lines
    const ticks = [-150, -75, 0, 75, 150];
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ticks.forEach((t) => {
      const y = midY - (t / rangeMs) * (plotH / 2);
      ctx.strokeStyle = t === 0 ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.08)';
      ctx.lineWidth = t === 0 ? 1.2 : 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillStyle = '#8b95a7';
      ctx.fillText(`${t > 0 ? '+' : ''}${t}`, padL - 6, y);
    });

    // Mean line
    const meanClamped = Math.max(-rangeMs, Math.min(rangeMs, meanErrorMs));
    const meanY = midY - (meanClamped / rangeMs) * (plotH / 2);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(padL, meanY);
    ctx.lineTo(padL + plotW, meanY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Points
    const maxTime = Math.max(lengthMs, ...hitEvents.map((e) => e.targetTimeMs), 1000);
    hitEvents.forEach((ev) => {
      const x = padL + Math.max(0, Math.min(1, ev.targetTimeMs / maxTime)) * plotW;
      const err = Math.max(-rangeMs, Math.min(rangeMs, ev.errorMs));
      const y = midY - (err / rangeMs) * (plotH / 2);
      ctx.beginPath();
      ctx.arc(x, y, ev.judgment === 'MISS' ? 3 : 2.3, 0, Math.PI * 2);
      ctx.fillStyle = judgmentColor(ev.judgment);
      ctx.globalAlpha = 0.86;
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Labels
    ctx.fillStyle = '#6f7789';
    ctx.textAlign = 'left';
    ctx.fillText('LATE (+)', padL + 4, padT + 8);
    ctx.fillText('EARLY (-)', padL + 4, padT + plotH - 8);
    ctx.textAlign = 'center';
    ctx.fillText('Song Time', padL + plotW / 2, height - 8);
  }, [hitEvents, lengthMs, meanErrorMs]);

  return (
    <canvas
      ref={canvasRef}
      className="scatter-canvas"
      aria-label="Hit error scatter plot over song time"
    />
  );
}
