import { useEffect, useRef } from 'react';
import type { BuilderNote, LaneIndex, SnapDivisor } from './builderTypes';
import { LANE_KEYS } from './builderTypes';
import { snapTimeToGrid } from './osuBuilderExport';
import { hitsoundEngine } from '../audio/hitsoundEngine';
import { formatTime } from '../ui/format';

export interface ChartTimelineCanvasProps {
  notes: readonly BuilderNote[];
  bpm: number;
  offsetMs?: number;
  durationMs: number;
  snapDivisor: SnapDivisor;
  zoom: number;
  playing: boolean;
  recording: boolean;
  activeLanes: readonly [boolean, boolean, boolean, boolean];
  getPlayheadMs: () => number;
  onScrub: (timeMs: number) => void;
  onNotesChange: (next: BuilderNote[]) => void;
}

interface HoverState { lane: LaneIndex; timeMs: number; hitId: string | null; }
interface DragDraft { lane: LaneIndex; startMs: number; endMs: number; startY: number; movedPx: number; shiftKey: boolean; }

const GUTTER_W = 68;
const OVERVIEW_W = 24;
const FOOTER_H = 68;
const NOTE_H = 14;
const LANE_COLORS = ['#F4F2ED', '#38BDF8', '#38BDF8', '#F4F2ED'] as const;

function laneBounds(width: number) {
  const trackW = Math.max(180, Math.min(440, width - GUTTER_W - OVERVIEW_W - 36));
  const trackX = Math.max(GUTTER_W + 12, Math.floor((width - OVERVIEW_W - trackW) * 0.5) + 12);
  return { trackX, trackW, laneW: trackW / 4 };
}

export function ChartTimelineCanvas(props: ChartTimelineCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const hoverRef = useRef<HoverState | null>(null);
  const dragRef = useRef<DragDraft | null>(null);
  const sizeRef = useRef({ w: 640, h: 600 });

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(300, Math.floor(rect.height));
      sizeRef.current = { w, h };
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let rafId = 0;
    const render = () => {
      const p = propsRef.current;
      const { w, h } = sizeRef.current;
      const playheadMs = p.getPlayheadMs();
      const playheadY = h - FOOTER_H;
      const pxPerMs = p.zoom / 1000;
      const { trackX, trackW, laneW } = laneBounds(w);
      const beatMs = 60_000 / Math.max(30, p.bpm || 120);
      const offsetMs = p.offsetMs ?? 0;

      ctx.fillStyle = '#050507'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0C0C10'; ctx.fillRect(trackX, 0, trackW, h);

      for (let i = 0; i < 4; i++) {
        const lx = trackX + i * laneW;
        if (p.activeLanes[i]) {
          ctx.fillStyle = p.recording ? 'rgba(255, 61, 46, 0.14)' : 'rgba(56, 189, 248, 0.08)';
          ctx.fillRect(lx, 0, laneW, playheadY);
        } else if (i % 2 === 1) {
          ctx.fillStyle = 'rgba(244, 242, 237, 0.015)';
          ctx.fillRect(lx, 0, laneW, playheadY);
        }
        ctx.strokeStyle = 'rgba(244, 242, 237, 0.09)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(lx + 0.5, 0); ctx.lineTo(lx + 0.5, h); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(244, 242, 237, 0.22)';
      ctx.strokeRect(trackX + 0.5, 0.5, trackW - 1, h - 1);

      const minMs = Math.max(0, playheadMs - (FOOTER_H + 30) / pxPerMs);
      const maxMs = Math.min(p.durationMs + beatMs * 2, playheadMs + (playheadY + 40) / pxPerMs);
      const stepMs = beatMs / p.snapDivisor;
      const firstIdx = Math.max(0, Math.floor((minMs - offsetMs) / stepMs));
      const lastIdx = Math.ceil((maxMs - offsetMs) / stepMs);

      ctx.font = '500 10px "JetBrains Mono Variable", monospace';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let idx = firstIdx; idx <= lastIdx; idx++) {
        const tMs = offsetMs + idx * stepMs;
        if (tMs < 0) continue;
        const y = playheadY - (tMs - playheadMs) * pxPerMs;
        if (y < -4 || y > h + 4) continue;
        const sub = ((idx % p.snapDivisor) + p.snapDivisor) % p.snapDivisor;
        const beatNum = Math.floor(idx / p.snapDivisor);
        ctx.beginPath(); ctx.moveTo(trackX, Math.round(y) + 0.5); ctx.lineTo(trackX + trackW, Math.round(y) + 0.5);
        if (sub === 0 && beatNum % 4 === 0) {
          ctx.strokeStyle = 'rgba(244, 242, 237, 0.30)'; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.fillStyle = '#9A9893';
          if (Math.abs(y - playheadY) > 16) {
            ctx.fillText(`M${String(Math.floor(beatNum / 4) + 1).padStart(2, '0')} · ${formatTime(tMs)}`, trackX - 10, y);
          }
        } else if (sub === 0) {
          ctx.strokeStyle = 'rgba(244, 242, 237, 0.13)'; ctx.lineWidth = 1; ctx.stroke();
        } else {
          ctx.strokeStyle = p.snapDivisor >= 4 && sub * 2 === p.snapDivisor ? 'rgba(255, 61, 46, 0.18)'
            : p.snapDivisor >= 4 && (sub * 4) % p.snapDivisor === 0 ? 'rgba(56, 189, 248, 0.14)' : 'rgba(244, 242, 237, 0.06)';
          ctx.lineWidth = 1; ctx.stroke();
        }
      }

      const padX = Math.max(4, Math.floor(laneW * 0.1));
      const noteW = laneW - padX * 2;
      const hoveredId = hoverRef.current?.hitId ?? null;
      for (const n of p.notes) {
        if ((n.endTimeMs ?? n.timeMs) < minMs - 200 || n.timeMs > maxMs + 200) continue;
        const x = trackX + n.lane * laneW + padX;
        const headY = playheadY - (n.timeMs - playheadMs) * pxPerMs;
        const color = LANE_COLORS[n.lane];
        const isHovered = hoveredId === n.id;
        if (n.endTimeMs !== null && n.endTimeMs > n.timeMs) {
          const tailY = playheadY - (n.endTimeMs - playheadMs) * pxPerMs;
          const bodyH = Math.max(4, headY - tailY);
          ctx.fillStyle = n.lane === 1 || n.lane === 2 ? 'rgba(56, 189, 248, 0.24)' : 'rgba(244, 242, 237, 0.22)';
          ctx.fillRect(x + 4, tailY, noteW - 8, bodyH);
          ctx.strokeStyle = isHovered ? '#FF3D2E' : color; ctx.lineWidth = isHovered ? 2 : 1.25;
          ctx.strokeRect(x + 4.5, tailY + 0.5, noteW - 9, bodyH);
          ctx.fillStyle = color; ctx.fillRect(x + 4, tailY - 2, noteW - 8, 4);
        }
        ctx.fillStyle = isHovered ? '#FF3D2E' : color;
        ctx.fillRect(x, headY - NOTE_H * 0.5, noteW, NOTE_H);
        ctx.fillStyle = 'rgba(5, 5, 7, 0.45)'; ctx.fillRect(x + 3, headY - 2, noteW - 6, 4);
      }

      const draft = dragRef.current;
      if (draft) {
        const lo = Math.min(draft.startMs, draft.endMs), hi = Math.max(draft.startMs, draft.endMs);
        const x = trackX + draft.lane * laneW + padX;
        const y0 = playheadY - (lo - playheadMs) * pxPerMs, y1 = playheadY - (hi - playheadMs) * pxPerMs;
        if (hi - lo >= 40) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.34)'; ctx.fillRect(x + 4, y1, noteW - 8, Math.max(4, y0 - y1));
          ctx.strokeStyle = '#38BDF8'; ctx.lineWidth = 1.5; ctx.strokeRect(x + 4.5, y1 + 0.5, noteW - 9, Math.max(4, y0 - y1));
        }
        ctx.fillStyle = '#38BDF8'; ctx.fillRect(x, y0 - NOTE_H * 0.5, noteW, NOTE_H);
      } else if (hoverRef.current && !hoverRef.current.hitId) {
        const hv = hoverRef.current;
        const x = trackX + hv.lane * laneW + padX, y = playheadY - (hv.timeMs - playheadMs) * pxPerMs;
        if (y >= 0 && y <= playheadY) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.20)'; ctx.fillRect(x, y - NOTE_H * 0.5, noteW, NOTE_H);
          ctx.setLineDash([4, 3]); ctx.strokeStyle = 'rgba(244, 242, 237, 0.65)'; ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y - NOTE_H * 0.5 + 0.5, noteW - 1, NOTE_H - 1); ctx.setLineDash([]);
        }
      }

      ctx.fillStyle = 'rgba(5, 5, 7, 0.92)'; ctx.fillRect(trackX + 1, playheadY, trackW - 2, FOOTER_H - 1);
      ctx.font = '700 13px "JetBrains Mono Variable", monospace'; ctx.textAlign = 'center';
      for (let i = 0; i < 4; i++) {
        const cx = trackX + i * laneW + laneW * 0.5, pressed = p.activeLanes[i];
        ctx.fillStyle = pressed ? '#FF3D2E' : '#14141A';
        ctx.strokeStyle = pressed ? '#FF3D2E' : 'rgba(244, 242, 237, 0.22)'; ctx.lineWidth = 1;
        ctx.fillRect(cx - 17, playheadY + 18, 34, 30); ctx.strokeRect(cx - 16.5, playheadY + 18.5, 33, 29);
        ctx.fillStyle = pressed ? '#050507' : LANE_COLORS[i];
        ctx.fillText(LANE_KEYS[i], cx, playheadY + 34);
      }

      ctx.fillStyle = '#FF3D2E'; ctx.fillRect(trackX - 8, playheadY - 1, trackW + 16, 2.5);
      ctx.font = '600 10px "JetBrains Mono Variable", monospace'; ctx.textAlign = 'right';
      ctx.fillText(`${(playheadMs / 1000).toFixed(2)}s`, trackX - 12, playheadY);

      const ovX = w - OVERVIEW_W - 6, ovH = h - 28, safeDur = Math.max(1000, p.durationMs);
      ctx.fillStyle = '#0C0C10'; ctx.fillRect(ovX, 12, OVERVIEW_W, h - 24);
      ctx.strokeStyle = 'rgba(244, 242, 237, 0.12)'; ctx.strokeRect(ovX + 0.5, 12.5, OVERVIEW_W - 1, h - 25);
      for (const n of p.notes) {
        const ny = 14 + ovH * (1 - Math.min(1, n.timeMs / safeDur));
        ctx.fillStyle = n.lane === 1 || n.lane === 2 ? 'rgba(56, 189, 248, 0.7)' : 'rgba(244, 242, 237, 0.65)';
        ctx.fillRect(ovX + 3 + n.lane * 4.5, ny, 3.5, 2);
      }
      ctx.fillStyle = '#FF3D2E';
      ctx.fillRect(ovX + 1, 14 + ovH * (1 - Math.min(1, playheadMs / safeDur)) - 1, OVERVIEW_W - 2, 2.5);
      rafId = window.requestAnimationFrame(render);
    };
    rafId = window.requestAnimationFrame(render);
    return () => { window.cancelAnimationFrame(rafId); ro.disconnect(); };
  }, []);

  const locatePointer = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    const { w, h } = sizeRef.current, p = propsRef.current, ovX = w - OVERVIEW_W - 6;
    if (x >= ovX - 4 && x <= ovX + OVERVIEW_W + 4) {
      const frac = 1 - Math.max(0, Math.min(1, (y - 14) / Math.max(1, h - 28)));
      return { inOverview: true as const, timeMs: Math.round(frac * p.durationMs) };
    }
    const { trackX, trackW, laneW } = laneBounds(w);
    if (x < trackX || x > trackX + trackW || y < 0 || y > h - FOOTER_H + 14) return null;
    const lane = Math.max(0, Math.min(3, Math.floor((x - trackX) / laneW))) as LaneIndex;
    const pxPerMs = p.zoom / 1000;
    const rawMs = Math.max(0, p.getPlayheadMs() + (h - FOOTER_H - y) / pxPerMs);
    const snappedMs = Math.min(p.durationMs, snapTimeToGrid(rawMs, p.bpm, p.snapDivisor, p.offsetMs ?? 0));
    const hitPadMs = Math.max(24, (NOTE_H * 0.85) / pxPerMs);
    const hit = p.notes.find((n) => n.lane === lane && rawMs >= n.timeMs - hitPadMs && rawMs <= (n.endTimeMs ?? n.timeMs) + hitPadMs);
    return { inOverview: false as const, lane, snappedMs, y, hit: hit ?? null };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const loc = locatePointer(e.clientX, e.clientY);
    if (!loc) return;
    if (loc.inOverview) { props.onScrub(loc.timeMs); return; }
    if (loc.hit) {
      props.onNotesChange(props.notes.filter((n) => n.id !== loc.hit!.id));
      hoverRef.current = { lane: loc.lane, timeMs: loc.snappedMs, hitId: null };
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { lane: loc.lane, startMs: loc.snappedMs, endMs: loc.snappedMs, startY: loc.y, movedPx: 0, shiftKey: e.shiftKey };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const loc = locatePointer(e.clientX, e.clientY);
    if (!loc || loc.inOverview) { if (!dragRef.current) hoverRef.current = null; return; }
    hoverRef.current = { lane: loc.lane, timeMs: loc.snappedMs, hitId: loc.hit?.id ?? null };
    if (dragRef.current) {
      dragRef.current.endMs = loc.snappedMs;
      dragRef.current.movedPx = Math.max(dragRef.current.movedPx, Math.abs(loc.y - dragRef.current.startY));
    }
  };

  const finishDrag = () => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    const lo = Math.min(d.startMs, d.endMs), hi = Math.max(d.startMs, d.endMs);
    const minStep = Math.max(40, Math.round(60_000 / Math.max(30, props.bpm || 120) / props.snapDivisor));
    const endTimeMs = hi - lo >= 40 ? hi : d.shiftKey && d.movedPx >= 8 ? Math.min(props.durationMs, lo + minStep) : null;
    const newEnd = endTimeMs ?? lo;
    const filtered = props.notes.filter((n) => n.lane !== d.lane || (n.endTimeMs ?? n.timeMs) + 20 < lo || n.timeMs - 20 > newEnd);
    const nextNote: BuilderNote = { id: `n-${d.lane}-${lo}-${Date.now().toString(36).slice(-4)}`, lane: d.lane, timeMs: lo, endTimeMs };
    hitsoundEngine.playHit();
    props.onNotesChange([...filtered, nextNote].sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane));
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const deltaMs = (-e.deltaY / Math.max(80, props.zoom)) * 900;
    props.onScrub(Math.max(0, Math.min(props.durationMs, props.getPlayheadMs() + deltaMs)));
  };

  return (
    <canvas
      ref={canvasRef} className="kfb-canvas" aria-label="Keyfall 4K beat-snapped chart timeline"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={finishDrag}
      onPointerCancel={finishDrag} onPointerLeave={() => { if (!dragRef.current) hoverRef.current = null; }}
      onWheel={onWheel}
    />
  );
}
