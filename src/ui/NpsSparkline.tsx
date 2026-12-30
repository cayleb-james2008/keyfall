import { useEffect, useRef } from 'react';

interface NpsSparklineProps {
  bins: number[];
  peakNps: number;
}

export function NpsSparkline({ bins, peakNps }: NpsSparklineProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = canvas.clientWidth || 290;
    const height = canvas.clientHeight || 36;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const data = bins.length > 0 ? bins : new Array<number>(40).fill(0);
    const maxVal = Math.max(peakNps, ...data, 1);
    const padTop = 5;
    const padBot = 4;
    const usableH = Math.max(4, height - padTop - padBot);

    // Subtle oscilloscope midline + quartile ticks
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(0, Math.round(height * 0.5) + 0.5);
    ctx.lineTo(width, Math.round(height * 0.5) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);

    const stepX = width / Math.max(1, data.length - 1);

    // Quiet monochrome fill under contour
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let i = 0; i < data.length; i++) {
      const x = i * stepX;
      const y = height - padBot - (data[i] / maxVal) * usableH;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = 'rgba(244, 244, 242, 0.08)';
    ctx.fill();

    // Crisp hairline density trace
    ctx.beginPath();
    for (let i = 0; i < data.length; i++) {
      const x = i * stepX;
      const y = height - padBot - (data[i] / maxVal) * usableH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#f4f4f2';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Ember peak marker + vertical drop hairline
    let peakIdx = 0;
    for (let i = 1; i < data.length; i++) {
      if (data[i] > data[peakIdx]) peakIdx = i;
    }
    if (data[peakIdx] > 0) {
      const px = Math.round(peakIdx * stepX) + 0.5;
      const py = height - padBot - (data[peakIdx] / maxVal) * usableH;
      ctx.strokeStyle = 'rgba(255, 106, 43, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px, height);
      ctx.stroke();

      ctx.fillStyle = '#ff6a2b';
      ctx.fillRect(px - 2, py - 2, 4, 4);
    }
  }, [bins, peakNps]);

  return (
    <div className="sparkline-box">
      <div className="sparkline-header">
        <span>Density Trace</span>
        <span className="sparkline-peak tabular">Peak {peakNps.toFixed(1)} nps</span>
      </div>
      <canvas ref={canvasRef} className="sparkline-canvas" aria-label="Note density trace" />
    </div>
  );
}
