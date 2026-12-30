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

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 320;
    const height = canvas.clientHeight || 54;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const data = bins.length > 0 ? bins : new Array<number>(40).fill(0);
    const maxVal = Math.max(peakNps, ...data, 1);

    // Subtle baseline grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height - 1);
    ctx.lineTo(width, height - 1);
    ctx.moveTo(0, height * 0.5);
    ctx.lineTo(width, height * 0.5);
    ctx.stroke();

    const stepX = width / Math.max(1, data.length - 1);
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.45)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.03)');

    ctx.beginPath();
    ctx.moveTo(0, height);
    data.forEach((v, i) => {
      const x = i * stepX;
      const y = height - 4 - (v / maxVal) * (height - 10);
      ctx.lineTo(x, y);
    });
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    data.forEach((v, i) => {
      const x = i * stepX;
      const y = height - 4 - (v / maxVal) * (height - 10);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.75;
    ctx.stroke();

    // Highlight peak bar dot
    let peakIdx = 0;
    data.forEach((v, i) => {
      if (v > data[peakIdx]) peakIdx = i;
    });
    const px = peakIdx * stepX;
    const py = height - 4 - (data[peakIdx] / maxVal) * (height - 10);
    ctx.beginPath();
    ctx.arc(px, py, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
  }, [bins, peakNps]);

  return (
    <div className="sparkline-box">
      <div className="sparkline-header">
        <span>Density Timeline (NPS)</span>
        <span className="tabular">Peak {peakNps.toFixed(1)} nps</span>
      </div>
      <canvas ref={canvasRef} className="sparkline-canvas" aria-label="Note density sparkline" />
    </div>
  );
}
