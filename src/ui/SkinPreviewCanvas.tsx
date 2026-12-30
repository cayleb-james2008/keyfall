import { useEffect, useMemo, useRef } from 'react';
import type { NoteShape, SkinColors } from '../types/skin';
import { contrastRatio, rgbToOklch } from '../skins/paletteExtractor';

interface SkinPreviewCanvasProps {
  colors: SkinColors;
  shape: NoteShape;
  reduceMotion: boolean;
}

const LANE_KEYS = ['D', 'F', 'J', 'K'] as const;
const PATTERN = [
  { lane: 0, phase: 0.0 },
  { lane: 2, phase: 0.18 },
  { lane: 1, phase: 0.36 },
  { lane: 3, phase: 0.54 },
  { lane: 0, phase: 0.74 },
  { lane: 3, phase: 0.74 },
  { lane: 1, phase: 0.9 },
  { lane: 2, phase: 0.9 },
];

function parseHexRgb(hex: string) {
  const c = hex.replace('#', '').trim();
  const full = c.length === 3 ? c.split('').map((x) => x + x).join('') : c.padEnd(6, '0');
  const n = Number.parseInt(full.slice(0, 6), 16);
  return Number.isNaN(n) ? { r: 244, g: 242, b: 237 } : { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function paintNote(
  ctx: CanvasRenderingContext2D,
  shape: NoteShape,
  x: number,
  y: number,
  w: number,
  h: number,
  lane: number,
  fill: string,
  accent: string
) {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.4;
  if (shape === 'bar') {
    const bx = Math.round(x + 4);
    const by = Math.round(y - h / 2);
    const bw = Math.round(w - 8);
    drawRoundedRect(ctx, bx, by, bw, h, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(244, 242, 237, 0.42)';
    ctx.fillRect(bx + 2, by + 1, bw - 4, 2);
  } else if (shape === 'orb') {
    const r = Math.min(w * 0.34, 17);
    ctx.beginPath();
    ctx.arc(x + w / 2, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + w / 2, y, r * 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(244, 242, 237, 0.48)';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (shape === 'diamond') {
    const r = Math.min(w * 0.35, 16);
    const cx = x + w / 2;
    ctx.beginPath();
    ctx.moveTo(cx, y - r);
    ctx.lineTo(cx + r, y);
    ctx.lineTo(cx, y + r);
    ctx.lineTo(cx - r, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    const r = Math.min(w * 0.32, 15);
    const angles = [Math.PI, Math.PI / 2, -Math.PI / 2, 0];
    ctx.translate(x + w / 2, y);
    ctx.rotate(angles[lane] ?? 0);
    ctx.beginPath();
    ctx.moveTo(r, 0);
    ctx.lineTo(-r * 0.55, -r * 0.78);
    ctx.lineTo(-r * 0.2, 0);
    ctx.lineTo(-r * 0.55, r * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

export function SkinPreviewCanvas({ colors, shape, reduceMotion }: SkinPreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const metrics = useMemo(() => {
    const bg = parseHexRgb(colors.stageBg || '#07070A');
    return colors.lanes.map((hex, i) => {
      const rgb = parseHexRgb(hex);
      const lch = rgbToOklch(rgb);
      return { key: LANE_KEYS[i], hex: hex.toUpperCase(), l: Math.round(lch.l * 100), ratio: contrastRatio(rgb, bg) };
    });
  }, [colors.lanes, colors.stageBg]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    const start = performance.now();
    const laneFlash = [0, 0, 0, 0];

    const render = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 300;
      const h = canvas.clientHeight || 272;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#050507';
      ctx.fillRect(0, 0, w, h);

      const stageW = Math.min(w - 24, 232);
      const stageX = Math.round((w - stageW) / 2);
      const laneW = stageW / 4;
      const keyStripH = 38;
      const highwayH = h - keyStripH;
      const receptorY = highwayH - 18;
      const elapsed = reduceMotion ? 0.62 : (now - start) / 1000;

      ctx.fillStyle = colors.stageBg || '#07070A';
      ctx.fillRect(stageX, 0, stageW, highwayH);

      ctx.save();
      ctx.beginPath();
      ctx.rect(stageX, 0, stageW, highwayH - 2);
      ctx.clip();
      ctx.strokeStyle = 'rgba(244, 242, 237, 0.08)';
      ctx.lineWidth = 1;
      for (let y = (elapsed * 140) % 52; y < highwayH - 2; y += 52) {
        const py = Math.round(y) + 0.5;
        ctx.beginPath();
        ctx.moveTo(stageX, py);
        ctx.lineTo(stageX + stageW, py);
        ctx.stroke();
      }
      ctx.restore();

      ctx.strokeStyle = 'rgba(244, 242, 237, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(stageX + 0.5, 0);
      ctx.lineTo(stageX + 0.5, highwayH);
      ctx.moveTo(stageX + stageW - 0.5, 0);
      ctx.lineTo(stageX + stageW - 0.5, highwayH);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(244, 242, 237, 0.07)';
      for (let i = 1; i < 4; i++) {
        const lx = Math.round(stageX + i * laneW) + 0.5;
        ctx.beginPath();
        ctx.moveTo(lx, 0);
        ctx.lineTo(lx, highwayH);
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(244, 242, 237, 0.28)';
      ctx.beginPath();
      ctx.moveTo(stageX, Math.round(receptorY) + 0.5);
      ctx.lineTo(stageX + stageW, Math.round(receptorY) + 0.5);
      ctx.stroke();

      laneFlash[0] = laneFlash[1] = laneFlash[2] = laneFlash[3] = 0;
      for (const p of PATTERN) {
        const dist = Math.abs(((elapsed * 0.62 + p.phase) % 1) - 0.92);
        if (dist < 0.08) laneFlash[p.lane] = Math.max(laneFlash[p.lane], 1 - dist / 0.08);
      }
      for (let i = 0; i < 4; i++) {
        const lx = stageX + i * laneW;
        if (laneFlash[i] > 0.02) {
          const g = ctx.createLinearGradient(0, receptorY, 0, receptorY - 76);
          g.addColorStop(0, `${colors.lanes[i]}52`);
          g.addColorStop(1, 'rgba(5, 5, 7, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(lx + 1, receptorY - 76, laneW - 2, 76);
        }
        ctx.strokeStyle = laneFlash[i] > 0.15 ? colors.receptorActive : colors.receptorRim;
        ctx.lineWidth = 1.5;
        if (shape === 'bar') {
          drawRoundedRect(ctx, Math.round(lx + 4) + 0.5, Math.round(receptorY - 7) + 0.5, Math.round(laneW - 8) - 1, 14, 3);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(lx + laneW / 2, receptorY, Math.min(laneW * 0.32, 15), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(stageX + 1, 1, stageW - 2, highwayH - 2);
      ctx.clip();
      for (const p of PATTERN) {
        const t = (elapsed * 0.62 + p.phase) % 1;
        const y = 8 + (t / 0.92) * (receptorY - 8);
        if (y <= receptorY + 10) {
          paintNote(ctx, shape, stageX + p.lane * laneW, y, laneW, 14, p.lane, colors.lanes[p.lane] ?? '#38BDF8', colors.laneAccents[p.lane] ?? '#F4F2ED');
        }
      }
      ctx.restore();

      ctx.fillStyle = '#0C0C10';
      ctx.fillRect(stageX, highwayH, stageW, keyStripH);
      ctx.strokeStyle = 'rgba(244, 242, 237, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(stageX, highwayH + 0.5);
      ctx.lineTo(stageX + stageW, highwayH + 0.5);
      ctx.stroke();

      ctx.font = '600 11px "JetBrains Mono Variable", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      LANE_KEYS.forEach((k, i) => {
        const bx = Math.round(stageX + i * laneW + 6) + 0.5;
        const by = Math.round(highwayH + 8) + 0.5;
        const bw = Math.round(laneW - 12);
        const active = laneFlash[i] > 0.25;
        drawRoundedRect(ctx, bx, by, bw, 22, 4);
        ctx.fillStyle = active ? '#F4F2ED' : '#14141A';
        ctx.fill();
        ctx.strokeStyle = active ? '#FF3D2E' : 'rgba(244, 242, 237, 0.20)';
        ctx.stroke();
        ctx.fillStyle = active ? '#050507' : '#9A9893';
        ctx.fillText(k, bx + bw / 2, by + 11.5);
      });

      if (!reduceMotion) raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [colors, shape, reduceMotion]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
      <canvas ref={canvasRef} className="kf-skin-preview-canvas" aria-label="Live animated skin preview" />
      <div className="kf-contrast-bars" style={{ border: '1px solid var(--hairline)', borderRadius: 'var(--radius)', background: 'var(--bg)', padding: '10px 12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, letterSpacing: '0.08em', color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>
          <span>OKLCH CONTRAST</span>
          <span className="tabular">BG {colors.stageBg.toUpperCase()}</span>
        </div>
        {metrics.map((m) => (
          <div key={m.key} className="kf-contrast-row" style={{ gridTemplateColumns: '26px minmax(0, 1fr) auto' }}>
            <span className="kf-keycap">{m.key}</span>
            <div className="kf-contrast-track">
              <div className="kf-contrast-fill" style={{ width: `${Math.max(8, Math.min(100, (m.ratio / 21) * 100))}%`, background: m.hex }} />
            </div>
            <span className="tabular" style={{ color: 'var(--ink-2)', whiteSpace: 'nowrap' }}>
              L{m.l} · {m.ratio.toFixed(1)}:1
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
