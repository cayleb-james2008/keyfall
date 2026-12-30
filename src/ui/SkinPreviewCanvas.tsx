import { useEffect, useRef } from 'react';
import type { NoteShape, SkinColors } from '../types/skin';

interface SkinPreviewCanvasProps {
  colors: SkinColors;
  shape: NoteShape;
  reduceMotion: boolean;
}

export function SkinPreviewCanvas({ colors, shape, reduceMotion }: SkinPreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    const start = performance.now();

    const drawNote = (
      x: number,
      y: number,
      w: number,
      h: number,
      lane: number,
      fill: string,
      accent: string
    ) => {
      ctx.save();
      ctx.fillStyle = fill;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      if (shape === 'bar') {
        const r = Math.min(6, h / 2);
        ctx.beginPath();
        ctx.roundRect(x + 4, y - h / 2, w - 8, h, r);
        ctx.fill();
        ctx.stroke();
      } else if (shape === 'orb') {
        const rad = Math.min(w * 0.36, 20);
        ctx.beginPath();
        ctx.arc(x + w / 2, y, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + w / 2 - rad * 0.28, y - rad * 0.28, rad * 0.24, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.fill();
      } else if (shape === 'diamond') {
        const rad = Math.min(w * 0.38, 19);
        ctx.beginPath();
        ctx.moveTo(x + w / 2, y - rad);
        ctx.lineTo(x + w / 2 + rad, y);
        ctx.lineTo(x + w / 2, y + rad);
        ctx.lineTo(x + w / 2 - rad, y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        // arrow
        const cx = x + w / 2;
        const rad = Math.min(w * 0.34, 17);
        const angles = [Math.PI, Math.PI / 2, -Math.PI / 2, 0];
        ctx.translate(cx, y);
        ctx.rotate(angles[lane] ?? 0);
        ctx.beginPath();
        ctx.moveTo(rad, 0);
        ctx.lineTo(-rad * 0.55, -rad * 0.78);
        ctx.lineTo(-rad * 0.2, 0);
        ctx.lineTo(-rad * 0.55, rad * 0.78);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    };

    const pattern = [
      { lane: 0, phase: 0.0 },
      { lane: 2, phase: 0.22 },
      { lane: 1, phase: 0.44 },
      { lane: 3, phase: 0.62 },
      { lane: 0, phase: 0.78 },
      { lane: 3, phase: 0.78 },
    ];

    const render = (now: number) => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth || 300;
      const h = canvas.clientHeight || 260;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = colors.stageBg || '#07090e';
      ctx.fillRect(0, 0, w, h);

      const stageW = Math.min(w - 28, 224);
      const stageX = (w - stageW) / 2;
      const laneW = stageW / 4;
      const receptorY = h - 46;

      // Stage border & lane dividers
      ctx.strokeStyle = colors.stageBorder || 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 2;
      ctx.strokeRect(stageX, 0, stageW, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(stageX + i * laneW, 0);
        ctx.lineTo(stageX + i * laneW, h);
        ctx.stroke();
      }

      // Receptors
      for (let i = 0; i < 4; i++) {
        const lx = stageX + i * laneW;
        ctx.strokeStyle = colors.receptorRim;
        ctx.lineWidth = 2;
        if (shape === 'bar') {
          ctx.strokeRect(lx + 4, receptorY - 9, laneW - 8, 18);
        } else {
          ctx.beginPath();
          ctx.arc(lx + laneW / 2, receptorY, Math.min(laneW * 0.34, 18), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Animated falling notes (clipped above D F J K keycap labels)
      ctx.save();
      ctx.beginPath();
      ctx.rect(stageX, 0, stageW, receptorY + 16);
      ctx.clip();
      const elapsed = reduceMotion ? 1.1 : (now - start) / 1000;
      pattern.forEach((p) => {
        const t = (elapsed * 0.65 + p.phase) % 1;
        const y = 16 + t * (receptorY + 4);
        drawNote(
          stageX + p.lane * laneW,
          y,
          laneW,
          16,
          p.lane,
          colors.lanes[p.lane] ?? '#38bdf8',
          colors.laneAccents[p.lane] ?? '#ffffff'
        );
      });
      ctx.restore();

      // Keycaps
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(243,244,246,0.65)';
      ['D', 'F', 'J', 'K'].forEach((k, i) => {
        ctx.fillText(k, stageX + i * laneW + laneW / 2, h - 14);
      });

      if (!reduceMotion) {
        raf = requestAnimationFrame(render);
      }
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [colors, shape, reduceMotion]);

  return (
    <canvas
      ref={canvasRef}
      className="skin-preview-canvas"
      aria-label="Live animated skin preview"
    />
  );
}
