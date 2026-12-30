import { useEffect, useMemo, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import type { HitsoundPackId, NoteShape, SkinColors } from '../types/skin';
import { contrastRatio, rgbToOklch } from '../skins/paletteExtractor';
import { hitsoundEngine } from '../audio/hitsoundEngine';

interface SkinPreviewCanvasProps {
  colors: SkinColors;
  shape: NoteShape;
  reduceMotion: boolean;
  hitsoundPack?: HitsoundPackId;
}

type PreviewMode = 'mania' | 'std';

const LANE_KEYS = ['D', 'F', 'J', 'K'] as const;
const PATTERN = [
  { lane: 0, phase: 0.0 }, { lane: 2, phase: 0.18 }, { lane: 1, phase: 0.36 }, { lane: 3, phase: 0.54 },
  { lane: 0, phase: 0.74 }, { lane: 3, phase: 0.74 }, { lane: 1, phase: 0.9 }, { lane: 2, phase: 0.9 },
];
const STD_NODES = [
  { x: 0.27, y: 0.31, phase: 0.0, num: '1' },
  { x: 0.72, y: 0.27, phase: 0.25, num: '2' },
  { x: 0.68, y: 0.71, phase: 0.5, num: '3' },
  { x: 0.29, y: 0.68, phase: 0.75, num: '4' },
];

function parseHexRgb(hex: string) {
  const c = hex.replace('#', '').trim();
  const full = c.length === 3 ? c.split('').map((x) => x + x).join('') : c.padEnd(6, '0');
  const n = Number.parseInt(full.slice(0, 6), 16);
  return Number.isNaN(n) ? { r: 244, g: 242, b: 237 } : { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
const hexRgba = (hex: string, a: number) => { const { r, g, b } = parseHexRgb(hex); return `rgba(${r}, ${g}, ${b}, ${a})`; };
const circlePath = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); };
const strokeLine = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad); ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad); ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function paintNote(ctx: CanvasRenderingContext2D, shape: NoteShape, x: number, y: number, w: number, h: number, lane: number, fill: string, accent: string) {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.4;
  if (shape === 'bar') {
    const bx = Math.round(x + 4), by = Math.round(y - h / 2), bw = Math.round(w - 8);
    roundedRect(ctx, bx, by, bw, h, 3);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(244, 242, 237, 0.44)';
    ctx.fillRect(bx + 2, by + 1, bw - 4, 2);
  } else if (shape === 'orb') {
    const r = Math.min(w * 0.34, 17);
    circlePath(ctx, x + w / 2, y, r); ctx.fill(); ctx.stroke();
    circlePath(ctx, x + w / 2, y, r * 0.5);
    ctx.strokeStyle = 'rgba(244, 242, 237, 0.5)'; ctx.lineWidth = 1; ctx.stroke();
  } else if (shape === 'diamond') {
    const r = Math.min(w * 0.35, 16), cx = x + w / 2;
    const drawDia = (rad: number) => {
      ctx.beginPath();
      ctx.moveTo(cx, y - rad); ctx.lineTo(cx + rad, y); ctx.lineTo(cx, y + rad); ctx.lineTo(cx - rad, y);
      ctx.closePath();
    };
    drawDia(r); ctx.fill(); ctx.stroke();
    drawDia(r * 0.45); ctx.strokeStyle = 'rgba(244, 242, 237, 0.48)'; ctx.lineWidth = 1; ctx.stroke();
  } else {
    const r = Math.min(w * 0.32, 15);
    ctx.translate(x + w / 2, y);
    ctx.rotate([Math.PI, Math.PI / 2, -Math.PI / 2, 0][lane] ?? 0);
    ctx.beginPath();
    ctx.moveTo(r, 0); ctx.lineTo(-r * 0.55, -r * 0.78); ctx.lineTo(-r * 0.2, 0); ctx.lineTo(-r * 0.55, r * 0.78);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

function renderMania(ctx: CanvasRenderingContext2D, w: number, h: number, colors: SkinColors, shape: NoteShape, elapsed: number) {
  const stageW = Math.min(w - 24, 232), stageX = Math.round((w - stageW) / 2);
  const laneW = stageW / 4, keyStripH = 38, highwayH = h - keyStripH, receptorY = highwayH - 18;
  ctx.fillStyle = colors.stageBg || '#07070A';
  ctx.fillRect(stageX, 0, stageW, highwayH);

  ctx.save();
  ctx.beginPath(); ctx.rect(stageX, 0, stageW, highwayH - 2); ctx.clip();
  ctx.strokeStyle = 'rgba(244, 242, 237, 0.08)'; ctx.lineWidth = 1;
  for (let y = (elapsed * 140) % 52; y < highwayH - 2; y += 52) strokeLine(ctx, stageX, Math.round(y) + 0.5, stageX + stageW, Math.round(y) + 0.5);
  ctx.restore();

  ctx.strokeStyle = 'rgba(244, 242, 237, 0.16)'; ctx.lineWidth = 1;
  strokeLine(ctx, stageX + 0.5, 0, stageX + 0.5, highwayH);
  strokeLine(ctx, stageX + stageW - 0.5, 0, stageX + stageW - 0.5, highwayH);
  ctx.strokeStyle = 'rgba(244, 242, 237, 0.07)';
  for (let i = 1; i < 4; i++) strokeLine(ctx, Math.round(stageX + i * laneW) + 0.5, 0, Math.round(stageX + i * laneW) + 0.5, highwayH);
  ctx.strokeStyle = 'rgba(244, 242, 237, 0.28)';
  strokeLine(ctx, stageX, Math.round(receptorY) + 0.5, stageX + stageW, Math.round(receptorY) + 0.5);

  const laneFlash = [0, 0, 0, 0];
  for (const p of PATTERN) {
    const dist = Math.abs(((elapsed * 0.62 + p.phase) % 1) - 0.92);
    if (dist < 0.08) laneFlash[p.lane] = Math.max(laneFlash[p.lane], 1 - dist / 0.08);
  }
  for (let i = 0; i < 4; i++) {
    const lx = stageX + i * laneW;
    if (laneFlash[i] > 0.02) {
      const g = ctx.createLinearGradient(0, receptorY, 0, receptorY - 76);
      g.addColorStop(0, hexRgba(colors.lanes[i], 0.34)); g.addColorStop(1, 'rgba(5, 5, 7, 0)');
      ctx.fillStyle = g; ctx.fillRect(lx + 1, receptorY - 76, laneW - 2, 76);
    }
    ctx.strokeStyle = laneFlash[i] > 0.15 ? colors.receptorActive : colors.receptorRim; ctx.lineWidth = 1.5;
    if (shape === 'bar') {
      roundedRect(ctx, Math.round(lx + 4) + 0.5, Math.round(receptorY - 7) + 0.5, Math.round(laneW - 8) - 1, 14, 3);
      ctx.stroke();
    } else if (shape === 'diamond') {
      const cx = lx + laneW / 2, r = Math.min(laneW * 0.34, 15.5);
      ctx.beginPath();
      ctx.moveTo(cx, receptorY - r); ctx.lineTo(cx + r, receptorY); ctx.lineTo(cx, receptorY + r); ctx.lineTo(cx - r, receptorY);
      ctx.closePath(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, receptorY - r * 0.45); ctx.lineTo(cx + r * 0.45, receptorY); ctx.lineTo(cx, receptorY + r * 0.45); ctx.lineTo(cx - r * 0.45, receptorY);
      ctx.closePath(); ctx.lineWidth = 1; ctx.stroke();
    } else {
      circlePath(ctx, lx + laneW / 2, receptorY, Math.min(laneW * 0.32, 15)); ctx.stroke();
      circlePath(ctx, lx + laneW / 2, receptorY, Math.min(laneW * 0.18, 8.5)); ctx.lineWidth = 1; ctx.stroke();
    }
  }

  ctx.save();
  ctx.beginPath(); ctx.rect(stageX + 1, 1, stageW - 2, highwayH - 2); ctx.clip();
  for (const p of PATTERN) {
    const y = 8 + (((elapsed * 0.62 + p.phase) % 1) / 0.92) * (receptorY - 8);
    if (y <= receptorY + 10) paintNote(ctx, shape, stageX + p.lane * laneW, y, laneW, 14, p.lane, colors.lanes[p.lane] ?? '#38BDF8', colors.laneAccents[p.lane] ?? '#F4F2ED');
  }
  ctx.restore();

  ctx.fillStyle = '#0C0C10'; ctx.fillRect(stageX, highwayH, stageW, keyStripH);
  ctx.strokeStyle = 'rgba(244, 242, 237, 0.12)';
  strokeLine(ctx, stageX, highwayH + 0.5, stageX + stageW, highwayH + 0.5);
  ctx.font = '600 11px "JetBrains Mono Variable", ui-monospace, monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  LANE_KEYS.forEach((k, i) => {
    const bx = Math.round(stageX + i * laneW + 6) + 0.5, by = Math.round(highwayH + 8) + 0.5, bw = Math.round(laneW - 12);
    const active = laneFlash[i] > 0.25;
    roundedRect(ctx, bx, by, bw, 22, 4);
    ctx.fillStyle = active ? '#F4F2ED' : '#14141A'; ctx.fill();
    ctx.strokeStyle = active ? '#FF3D2E' : 'rgba(244, 242, 237, 0.20)'; ctx.stroke();
    ctx.fillStyle = active ? '#050507' : '#9A9893'; ctx.fillText(k, bx + bw / 2, by + 11.5);
  });
}

function sampleStdCursor(cycle: number, px: number, py: number, pw: number, ph: number) {
  const scaled = (((cycle % 1) + 1) % 1) * STD_NODES.length;
  const i0 = Math.floor(scaled) % STD_NODES.length, i1 = (i0 + 1) % STD_NODES.length;
  const f = scaled - Math.floor(scaled), ease = f * f * (3 - 2 * f);
  const a = STD_NODES[i0], b = STD_NODES[i1];
  return { x: px + (a.x + (b.x - a.x) * ease) * pw, y: py + (a.y + (b.y - a.y) * ease) * ph };
}

function renderStd(ctx: CanvasRenderingContext2D, w: number, h: number, colors: SkinColors, elapsed: number) {
  const pad = 12, px = pad, py = pad, pw = w - pad * 2, ph = h - pad * 2;
  const palette = colors.comboPalette.length > 0 ? colors.comboPalette : colors.lanes;
  const r = Math.min(pw, ph) * 0.118, cycle = (elapsed * 0.34) % 1;

  roundedRect(ctx, px, py, pw, ph, 4);
  ctx.fillStyle = colors.stageBg || '#050507'; ctx.fill();
  ctx.strokeStyle = 'rgba(244, 242, 237, 0.14)'; ctx.lineWidth = 1; ctx.stroke();

  ctx.fillStyle = 'rgba(244, 242, 237, 0.24)';
  for (let i = 0; i < STD_NODES.length - 1; i++) {
    const ax = px + STD_NODES[i].x * pw, ay = py + STD_NODES[i].y * ph;
    const bx = px + STD_NODES[i + 1].x * pw, by = py + STD_NODES[i + 1].y * ph;
    for (let s = 1; s <= 4; s++) { circlePath(ctx, ax + (bx - ax) * (s / 5), ay + (by - ay) * (s / 5), 1.5); ctx.fill(); }
  }

  for (let i = STD_NODES.length - 1; i >= 0; i--) {
    const node = STD_NODES[i], cx = px + node.x * pw, cy = py + node.y * ph;
    const col = palette[i % palette.length] ?? '#38BDF8';
    const d = ((node.phase - cycle) + 1) % 1;

    const core = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
    core.addColorStop(0, 'rgba(13, 14, 20, 0.92)'); core.addColorStop(1, 'rgba(10, 11, 16, 0.76)');
    circlePath(ctx, cx, cy, r); ctx.fillStyle = core; ctx.fill();

    const tint = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
    tint.addColorStop(0, hexRgba(col, 0.04)); tint.addColorStop(0.62, hexRgba(col, 0.18)); tint.addColorStop(0.96, hexRgba(col, 0.42));
    circlePath(ctx, cx, cy, r); ctx.fillStyle = tint; ctx.fill();
    circlePath(ctx, cx, cy, r); ctx.strokeStyle = colors.sliderBorder || '#F4F2ED'; ctx.lineWidth = 2.4; ctx.stroke();

    if (d > 0 && d < 0.42) {
      const ar = r * (1 + (d / 0.42) * 1.15);
      circlePath(ctx, cx, cy, ar); ctx.strokeStyle = hexRgba(colors.approachRing || col, 0.24); ctx.lineWidth = 5; ctx.stroke();
      circlePath(ctx, cx, cy, ar); ctx.strokeStyle = colors.approachRing || col; ctx.lineWidth = 1.8; ctx.stroke();
    } else if (d >= 0.88) {
      const p = (1 - d) / 0.12;
      circlePath(ctx, cx, cy, r * (1 + (1 - p) * 0.55)); ctx.strokeStyle = hexRgba(col, p * 0.7); ctx.lineWidth = 2; ctx.stroke();
    }

    ctx.font = '700 13px "Space Grotesk Variable", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = colors.comboText || '#F4F2ED';
    ctx.fillText(node.num, cx, cy + 0.5);
  }

  ctx.lineCap = 'round';
  for (let i = 1; i <= 14; i++) {
    const f = i / 14;
    const p0 = sampleStdCursor(cycle - (1 - (i - 1) / 14) * 0.14, px, py, pw, ph);
    const p1 = sampleStdCursor(cycle - (1 - f) * 0.14, px, py, pw, ph);
    ctx.strokeStyle = hexRgba(colors.cursorTrail, f * 0.45); ctx.lineWidth = 7 * f; strokeLine(ctx, p0.x, p0.y, p1.x, p1.y);
    ctx.strokeStyle = hexRgba('#F4F2ED', f * 0.75); ctx.lineWidth = 2 * f; strokeLine(ctx, p0.x, p0.y, p1.x, p1.y);
  }

  const cur = sampleStdCursor(cycle, px, py, pw, ph);
  const glow = ctx.createRadialGradient(cur.x, cur.y, 1, cur.x, cur.y, 16);
  glow.addColorStop(0, hexRgba(colors.cursor, 0.85)); glow.addColorStop(0.4, hexRgba(colors.cursorTrail, 0.42)); glow.addColorStop(1, 'rgba(0,0,0,0)');
  circlePath(ctx, cur.x, cur.y, 16); ctx.fillStyle = glow; ctx.fill();
  circlePath(ctx, cur.x, cur.y, 7.5); ctx.strokeStyle = colors.cursor || '#F4F2ED'; ctx.lineWidth = 1.8; ctx.stroke();
  circlePath(ctx, cur.x, cur.y, 2.4); ctx.fillStyle = '#FFFFFF'; ctx.fill();
}

export function SkinPreviewCanvas({ colors, shape, reduceMotion, hitsoundPack }: SkinPreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mode, setMode] = useState<PreviewMode>('mania');

  const metrics = useMemo(() => {
    const bg = parseHexRgb(colors.stageBg || '#07070A');
    const source = mode === 'std' && colors.comboPalette.length > 0 ? colors.comboPalette.slice(0, 4) : colors.lanes;
    return source.map((hex, i) => {
      const rgb = parseHexRgb(hex);
      return { key: mode === 'std' ? `C${i + 1}` : LANE_KEYS[i], hex: hex.toUpperCase(), l: Math.round(rgbToOklch(rgb).l * 100), ratio: contrastRatio(rgb, bg) };
    });
  }, [colors.lanes, colors.comboPalette, colors.stageBg, mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const start = performance.now();
    const render = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 300, h = canvas.clientHeight || 248;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#050507'; ctx.fillRect(0, 0, w, h);
      const elapsed = reduceMotion ? 0.62 : (now - start) / 1000;
      if (mode === 'mania') renderMania(ctx, w, h, colors, shape, elapsed);
      else renderStd(ctx, w, h, colors, elapsed);
      if (!reduceMotion) raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [colors, shape, reduceMotion, mode]);

  return (
    <div className="kf-preview-stack">
      <div className="kf-preview-toolbar">
        <div className="kf-seg" role="group" aria-label="Preview mode">
          <button type="button" className="kf-seg-item" data-testid="skin-preview-4k" aria-pressed={mode === 'mania'} onClick={() => setMode('mania')}>4K</button>
          <button type="button" className="kf-seg-item" data-testid="skin-preview-std" aria-pressed={mode === 'std'} onClick={() => setMode('std')}>Std</button>
        </div>
        <button type="button" className="kf-btn kf-btn--sm" data-testid="skin-test-sound" onClick={() => hitsoundEngine.playHit(undefined, hitsoundPack)}>
          <Volume2 size={13} strokeWidth={1.7} aria-hidden="true" />
          <span>Test Sound</span>
        </button>
      </div>
      <canvas ref={canvasRef} className="kf-skin-preview-canvas" aria-label={mode === 'mania' ? 'Live animated 4K skin preview' : 'Live animated osu! Standard skin preview'} />
      <div className="kf-contrast-bars kf-contrast-panel">
        <div className="kf-contrast-head">
          <span>OKLCH CONTRAST</span>
          <span className="tabular">BG {colors.stageBg.toUpperCase()}</span>
        </div>
        {metrics.map((m) => (
          <div key={m.key} className="kf-contrast-row">
            <span className="kf-keycap">{m.key}</span>
            <div className="kf-contrast-track">
              <div className="kf-contrast-fill" style={{ width: `${Math.max(8, Math.min(100, (m.ratio / 21) * 100))}%`, background: m.hex }} />
            </div>
            <span className="tabular kf-contrast-stat">L{m.l} · {m.ratio.toFixed(1)}:1</span>
          </div>
        ))}
      </div>
    </div>
  );
}
