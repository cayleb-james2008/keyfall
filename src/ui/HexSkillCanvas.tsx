import { useEffect, useMemo, useRef } from 'react';
import type { UpgradeId } from '../incremental/types';
import { hitsoundEngine } from '../audio/hitsoundEngine';

export interface HexCanvasNode {
  id: UpgradeId; q: number; r: number; parents: readonly UpgradeId[];
  name: string; iconUrl: string; accent: string;
  level: number; maxLevel: number; revealed: boolean; buyable: boolean; maxed: boolean;
  costLabel: string; isAscend?: boolean;
}

export interface HexPurchasePulse { id: UpgradeId; level: number; seq: number; }

export interface HexSkillCanvasProps {
  nodes: readonly HexCanvasNode[];
  selectedId: UpgradeId; hoveredId: UpgradeId | null; reduceMotion: boolean;
  purchasePulse?: HexPurchasePulse | null;
  onSelectNode: (id: UpgradeId) => void; onHoverNode: (id: UpgradeId | null) => void; onBuyNode: (id: UpgradeId) => boolean;
}

interface BurstFx { id: UpgradeId; color: string; bornMs: number; }
const SQRT3 = Math.sqrt(3);
const MONO = '"JetBrains Mono Variable", monospace';
const HEX_DIRS: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];

function traceHex(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 180) * (60 * k - 30);
    const vx = cx + r * Math.cos(a), vy = cy + r * Math.sin(a);
    if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
}

const hexCenter = (q: number, r: number, cx: number, cy: number, R: number): [number, number] =>
  [cx + R * SQRT3 * (q + r * 0.5), cy + R * 1.5 * r];

const pointInHex = (px: number, py: number, hx: number, hy: number, R: number): boolean => {
  const dx = Math.abs(px - hx), dy = Math.abs(py - hy);
  return dx <= R * SQRT3 * 0.5 && dx + dy * SQRT3 <= R * SQRT3;
};

function radialFill(ctx: CanvasRenderingContext2D, x: number, y: number, R: number, inner: string, outer: string, yOff = -0.2): CanvasGradient {
  const g = ctx.createRadialGradient(x, y + R * yOff, R * 0.08, x, y, R);
  g.addColorStop(0, inner); g.addColorStop(1, outer);
  return g;
}

function drawSeam(
  ctx: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number, R: number,
  color: string, width: number, alpha: number,
): void {
  const dx = bx - ax, dy = by - ay, dist = Math.hypot(dx, dy);
  if (dist < 1) return;
  const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
  const px = (-dy / dist) * (R * 0.5), py = (dx / dist) * (R * 0.5);
  ctx.save();
  ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round';
  ctx.shadowColor = color; ctx.shadowBlur = width * 4;
  ctx.beginPath(); ctx.moveTo(mx - px, my - py); ctx.lineTo(mx + px, my + py); ctx.stroke();
  ctx.restore();
}

function drawPips(ctx: CanvasRenderingContext2D, hx: number, hy: number, R: number, lvl: number, max: number, color: string): void {
  const count = Math.min(max, 6);
  const filled = max <= 6 ? lvl : Math.min(count, Math.max(1, Math.round((lvl / max) * count)));
  const gap = 6.2, startX = hx - ((count - 1) * gap) * 0.5, py = hy + R * 0.62;
  for (let i = 0; i < count; i++) {
    ctx.beginPath(); ctx.arc(startX + i * gap, py, i < filled ? 2 : 1.35, 0, Math.PI * 2);
    ctx.fillStyle = i < filled ? color : 'rgba(244, 242, 237, 0.18)'; ctx.fill();
  }
}

export function HexSkillCanvas(props: HexSkillCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef(props); propsRef.current = props;
  const sizeRef = useRef({ w: 1200, h: 640 });
  const panRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef<{ sx: number; sy: number; px: number; py: number; moved: boolean } | null>(null);
  const iconsRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const fxRef = useRef<BurstFx[]>([]);
  const lastPulseSeqRef = useRef(0);

  const ghostCoords = useMemo(() => {
    const occ = new Set(props.nodes.map((n) => `${n.q},${n.r}`));
    const ring = new Map<string, readonly [number, number]>();
    for (const n of props.nodes) for (const [dq, dr] of HEX_DIRS) {
      const k = `${n.q + dq},${n.r + dr}`;
      if (!occ.has(k) && !ring.has(k)) ring.set(k, [n.q + dq, n.r + dr]);
    }
    return Array.from(ring.values());
  }, [props.nodes]);
  const ghostRef = useRef(ghostCoords); ghostRef.current = ghostCoords;

  useEffect(() => {
    for (const n of props.nodes) if (n.iconUrl && !iconsRef.current.has(n.iconUrl)) {
      const img = new Image(); img.decoding = 'async'; img.src = n.iconUrl; iconsRef.current.set(n.iconUrl, img);
    }
  }, [props.nodes]);

  useEffect(() => {
    const p = props.purchasePulse;
    if (!p || p.seq === lastPulseSeqRef.current) return;
    lastPulseSeqRef.current = p.seq;
    const node = props.nodes.find((n) => n.id === p.id);
    fxRef.current.push({ id: p.id, color: node?.accent || '#FBBF24', bornMs: performance.now() });
    hitsoundEngine.playHexBuy(p.level);
  }, [props.purchasePulse, props.nodes]);

  const computeLayout = () => {
    const { w, h } = sizeRef.current;
    let minUx = 0, maxUx = 0, minUy = 0, maxUy = 0;
    for (const n of propsRef.current.nodes) {
      const ux = SQRT3 * (n.q + n.r * 0.5), uy = 1.5 * n.r;
      if (ux < minUx) minUx = ux; if (ux > maxUx) maxUx = ux;
      if (uy < minUy) minUy = uy; if (uy > maxUy) maxUy = uy;
    }
    const spanUx = Math.max(2, maxUx - minUx) + SQRT3, spanUy = Math.max(2, maxUy - minUy) + 2;
    const dockH = 96, sidePad = w > 1060 ? 580 : 64;
    const R = Math.max(46, Math.min(74, Math.min(Math.max(360, w - sidePad) / spanUx, Math.max(260, h - dockH - 32) / spanUy)));
    return {
      R,
      cx: w * 0.5 - ((minUx + maxUx) * 0.5) * R + panRef.current.x,
      cy: (h - dockH) * 0.5 - ((minUy + maxUy) * 0.5) * R + panRef.current.y,
    };
  };

  useEffect(() => {
    const canvas = canvasRef.current, ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const resize = () => {
      const rect = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(rect.width)), h = Math.max(280, Math.floor(rect.height));
      sizeRef.current = { w, h }; canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(canvas);

    let rafId = 0;
    const render = (now: number) => {
      const p = propsRef.current, { w, h } = sizeRef.current, { R, cx, cy } = computeLayout();
      const pulse = p.reduceMotion ? 0.65 : 0.5 + 0.5 * Math.sin(now * 0.0044);
      ctx.clearRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(244, 242, 237, 0.036)'; ctx.lineWidth = 1;
      for (const [gq, gr] of ghostRef.current) {
        const [gx, gy] = hexCenter(gq, gr, cx, cy, R); traceHex(ctx, gx, gy, R); ctx.stroke();
      }

      const posMap = new Map<UpgradeId, { node: HexCanvasNode; x: number; y: number }>();
      for (const node of p.nodes) { const [x, y] = hexCenter(node.q, node.r, cx, cy, R); posMap.set(node.id, { node, x, y }); }

      for (const { node, x, y } of posMap.values()) {
        const owned = node.level > 0;
        traceHex(ctx, x, y, R);
        ctx.fillStyle = !node.revealed ? '#08080C'
          : node.maxed ? radialFill(ctx, x, y, R, '#272010', '#0B0B10', -0.24)
          : owned ? radialFill(ctx, x, y, R, '#181C26', '#0A0B10', -0.2)
          : node.buyable ? radialFill(ctx, x, y, R, 'rgba(255, 61, 46, 0.18)', '#0D0C10', 0)
          : '#0D0D13';
        ctx.fill();

        if (node.revealed && owned && !node.maxed) {
          ctx.save(); ctx.globalAlpha = 0.09; ctx.fillStyle = node.accent; traceHex(ctx, x, y, R - 2); ctx.fill(); ctx.restore();
        }
        ctx.lineWidth = node.maxed ? 1.9 : node.buyable ? 1.65 : 1.1;
        ctx.strokeStyle = !node.revealed ? 'rgba(244, 242, 237, 0.09)'
          : node.maxed ? '#FBBF24'
          : node.buyable ? `rgba(255, 61, 46, ${(0.56 + pulse * 0.42).toFixed(2)})`
          : owned ? 'rgba(56, 189, 248, 0.52)' : 'rgba(244, 242, 237, 0.22)';
        traceHex(ctx, x, y, R); ctx.stroke();

        if (node.revealed) {
          traceHex(ctx, x, y, R - 3.5); ctx.lineWidth = 0.8;
          ctx.strokeStyle = node.maxed ? 'rgba(251, 191, 36, 0.36)' : owned ? 'rgba(244, 242, 237, 0.10)' : 'rgba(244, 242, 237, 0.05)';
          ctx.stroke();
        }

        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if (!node.revealed) {
          ctx.font = `600 ${Math.round(R * 0.26)}px ${MONO}`;
          ctx.fillStyle = 'rgba(244, 242, 237, 0.20)'; ctx.fillText('?', x, y);
        } else {
          const img = iconsRef.current.get(node.iconUrl), iconY = y - R * (owned && !node.maxed ? 0.17 : 0.13), iconSz = R * 0.9;
          ctx.save(); ctx.globalAlpha = owned || node.buyable || node.maxed ? 1 : 0.62;
          if (img && img.complete && img.naturalWidth > 0) ctx.drawImage(img, x - iconSz * 0.5, iconY - iconSz * 0.5, iconSz, iconSz);
          else {
            ctx.strokeStyle = node.accent; ctx.lineWidth = 1.6; traceHex(ctx, x, iconY, R * 0.24); ctx.stroke();
            ctx.beginPath(); ctx.arc(x, iconY, 3, 0, Math.PI * 2); ctx.fillStyle = node.accent; ctx.fill();
          }
          ctx.restore();

          ctx.font = `700 ${Math.max(9, Math.round(R * 0.155))}px ${MONO}`;
          if (node.maxed) { ctx.fillStyle = '#FBBF24'; ctx.fillText('MAX', x, y + R * 0.52); }
          else if (node.isAscend) { ctx.fillStyle = node.buyable ? '#FBBF24' : 'rgba(244, 242, 237, 0.48)'; ctx.fillText(node.costLabel, x, y + R * 0.52); }
          else {
            if (owned) drawPips(ctx, x, y, R, node.level, node.maxLevel, node.accent || '#38BDF8');
            ctx.fillStyle = node.buyable ? '#F4F2ED' : 'rgba(244, 242, 237, 0.48)';
            ctx.fillText(node.costLabel, x, owned ? y + R * 0.36 : y + R * 0.49);
          }
        }
      }

      for (const { node, x, y } of posMap.values()) for (const pid of node.parents) {
        const par = posMap.get(pid); if (!par) continue;
        if (node.maxed && par.node.maxed) drawSeam(ctx, par.x, par.y, x, y, R, '#FBBF24', 2.6, 0.95);
        else if (node.level > 0 && par.node.level > 0) drawSeam(ctx, par.x, par.y, x, y, R, '#38BDF8', 2.2, 0.85);
        else if (par.node.level > 0 && node.buyable) drawSeam(ctx, par.x, par.y, x, y, R, '#FF3D2E', 1.8, 0.45 + pulse * 0.45);
      }

      for (const id of [p.selectedId, p.hoveredId]) {
        const e = id ? posMap.get(id) : undefined; if (!e || !e.node.revealed) continue;
        traceHex(ctx, e.x, e.y, R - 0.5);
        ctx.strokeStyle = id === p.selectedId ? '#F4F2ED' : 'rgba(244, 242, 237, 0.62)';
        ctx.lineWidth = id === p.selectedId ? 2.2 : 1.4; ctx.stroke();
      }

      const dur = p.reduceMotion ? 160 : 480;
      fxRef.current = fxRef.current.filter((fx) => now - fx.bornMs < dur);
      for (const fx of fxRef.current) {
        const e = posMap.get(fx.id); if (!e) continue;
        const t = (now - fx.bornMs) / dur, ease = 1 - Math.pow(1 - t, 3);
        ctx.save(); ctx.globalAlpha = (1 - t) * 0.92; ctx.strokeStyle = fx.color; ctx.lineWidth = 2.6 * (1 - t * 0.6);
        traceHex(ctx, e.x, e.y, R * (1 + ease * (p.reduceMotion ? 0.12 : 0.92))); ctx.stroke(); ctx.restore();
        for (const pid of e.node.parents) { const par = posMap.get(pid); if (par) drawSeam(ctx, par.x, par.y, e.x, e.y, R, '#FBBF24', 3.4, (1 - t) * 0.95); }
      }
      rafId = window.requestAnimationFrame(render);
    };
    rafId = window.requestAnimationFrame(render);
    return () => { window.cancelAnimationFrame(rafId); ro.disconnect(); };
  }, []);

  const hitTest = (clientX: number, clientY: number): HexCanvasNode | null => {
    const canvas = canvasRef.current; if (!canvas) return null;
    const rect = canvas.getBoundingClientRect(), mx = clientX - rect.left, my = clientY - rect.top;
    const { R, cx, cy } = computeLayout();
    for (const node of propsRef.current.nodes) {
      const [hx, hy] = hexCenter(node.q, node.r, cx, cy, R);
      if (pointInHex(mx, my, hx, hy, R)) return node;
    }
    return null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { sx: e.clientX, sy: e.clientY, px: panRef.current.x, py: panRef.current.y, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (d) {
      const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) > 5) d.moved = true;
      if (d.moved) { panRef.current = { x: Math.max(-170, Math.min(170, d.px + dx)), y: Math.max(-120, Math.min(120, d.py + dy)) }; return; }
    }
    const hit = hitTest(e.clientX, e.clientY), nextHover = hit && hit.revealed ? hit.id : null;
    if (nextHover !== props.hoveredId) props.onHoverNode(nextHover);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current; dragRef.current = null;
    if (d?.moved) return;
    const hit = hitTest(e.clientX, e.clientY); if (!hit || !hit.revealed) return;
    props.onSelectNode(hit.id);
    if (hit.buyable && !hit.isAscend && props.onBuyNode(hit.id)) {
      fxRef.current.push({ id: hit.id, color: hit.accent || '#FBBF24', bornMs: performance.now() });
      hitsoundEngine.playHexBuy(hit.level + 1);
    }
  };

  return (
    <canvas
      ref={canvasRef} className="kf-hex-canvas" data-testid="hex-skill-canvas" aria-label="Keyfall Hex Skill Tree"
      style={{ cursor: props.hoveredId ? 'pointer' : 'grab' }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      onPointerCancel={() => { dragRef.current = null; }} onPointerLeave={() => { if (props.hoveredId) props.onHoverNode(null); }}
      onDoubleClick={() => { panRef.current = { x: 0, y: 0 }; }}
    />
  );
}
