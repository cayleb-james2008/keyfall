import { useCallback, useEffect, useRef, useState } from 'react';
import { audioEngine } from '../audio/audioEngine';
import { formatTime } from './format';

interface NpsSparklineProps {
  bins: number[];
  peakNps: number;
  durationMs: number;
  previewTimeMs: number;
  reduceMotion?: boolean;
  onSeek: (timeMs: number) => void;
}

const BAR_COUNT = 56;

function resampleBars(bins: readonly number[], count: number): number[] {
  const out = new Array<number>(count).fill(0);
  if (bins.length === 0) return out;
  for (let i = 0; i < count; i++) {
    const pos = (i / Math.max(1, count - 1)) * (bins.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(bins.length - 1, lo + 1);
    const t = pos - lo;
    out[i] = bins[lo] * (1 - t) + bins[hi] * t;
  }
  return out;
}

export function NpsSparkline({
  bins,
  peakNps,
  durationMs,
  previewTimeMs,
  reduceMotion = false,
  onSeek,
}: NpsSparklineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const hoverRatioRef = useRef<number | null>(null);
  const liveMsRef = useRef(previewTimeMs);

  const [displayMs, setDisplayMs] = useState(previewTimeMs);
  const [hoverMs, setHoverMs] = useState<number | null>(null);

  const safeDuration = Math.max(1000, durationMs);

  useEffect(() => {
    liveMsRef.current = previewTimeMs;
    setDisplayMs(previewTimeMs);
  }, [previewTimeMs]);

  const drawFrame = useCallback(
    (currentMs: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || 520;
      const h = canvas.clientHeight || 54;
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const bars = resampleBars(bins, BAR_COUNT);
      const maxVal = Math.max(peakNps, ...bars, 1);
      const playRatio = Math.max(0, Math.min(1, currentMs / safeDuration));
      const playX = playRatio * w;

      const baselineY = Math.round(h * 0.76) + 0.5;
      const upperMax = baselineY - 9;
      const lowerMax = h - baselineY - 4;

      // Subtle acoustic baseline
      ctx.strokeStyle = 'rgba(244, 242, 237, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, baselineY);
      ctx.lineTo(w, baselineY);
      ctx.stroke();

      // Bars with subtle mirrored mastering reflection
      const padX = 8;
      const innerW = Math.max(20, w - padX * 2);
      const slotW = innerW / BAR_COUNT;
      const barW = Math.max(2, Math.floor(slotW * 0.62));

      let peakIdx = 0;
      for (let i = 1; i < bars.length; i++) {
        if (bars[i] > bars[peakIdx]) peakIdx = i;
      }

      for (let i = 0; i < BAR_COUNT; i++) {
        const val = bars[i];
        const norm = val > 0 ? Math.max(0.08, val / maxVal) : 0.05;
        const x = padX + i * slotW + (slotW - barW) * 0.5;
        const upH = Math.max(2, norm * upperMax);
        const dnH = Math.max(1, norm * lowerMax * 0.7);
        const isPlayed = x + barW * 0.5 <= playX;

        ctx.fillStyle = isPlayed ? '#F4F2ED' : 'rgba(244, 242, 237, 0.24)';
        ctx.fillRect(x, baselineY - upH - 0.5, barW, upH);

        ctx.fillStyle = isPlayed ? 'rgba(244, 242, 237, 0.30)' : 'rgba(244, 242, 237, 0.09)';
        ctx.fillRect(x, baselineY + 1, barW, dnH);
      }

      // Peak marker in electric vermilion
      if (bars[peakIdx] > 0) {
        const peakX = padX + peakIdx * slotW + slotW * 0.5;
        const peakY = baselineY - Math.max(2, (bars[peakIdx] / maxVal) * upperMax) - 5;
        ctx.fillStyle = '#FF3D2E';
        ctx.beginPath();
        ctx.arc(peakX, Math.max(4, peakY), 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Hover scrub hairline
      if (hoverRatioRef.current !== null) {
        const hx = Math.round(hoverRatioRef.current * w) + 0.5;
        ctx.strokeStyle = 'rgba(244, 242, 237, 0.32)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx, h);
        ctx.stroke();
      }

      // Live chorus playhead needle
      const nx = Math.max(1, Math.min(w - 1, Math.round(playX))) + 0.5;
      ctx.strokeStyle = '#FF3D2E';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(nx, 0);
      ctx.lineTo(nx, h);
      ctx.stroke();

      ctx.fillStyle = '#FF3D2E';
      ctx.fillRect(nx - 3, 0, 6, 3);
    },
    [bins, peakNps, safeDuration]
  );

  useEffect(() => {
    let rafId = 0;
    let lastSecTick = -1;

    const tick = () => {
      const current = draggingRef.current
        ? liveMsRef.current
        : audioEngine.isPlaying()
          ? audioEngine.getPreviewTimeMs()
          : liveMsRef.current;

      liveMsRef.current = current;
      drawFrame(current);

      const wholeSec = Math.floor(current / 1000);
      if (wholeSec !== lastSecTick) {
        lastSecTick = wholeSec;
        setDisplayMs(current);
      }

      if (!reduceMotion) {
        rafId = requestAnimationFrame(tick);
      }
    };

    tick();
    const ro =
      typeof ResizeObserver !== 'undefined' && trackRef.current
        ? new ResizeObserver(() => drawFrame(liveMsRef.current))
        : null;
    if (ro && trackRef.current) ro.observe(trackRef.current);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [drawFrame, reduceMotion]);

  const ratioFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const seekToClientX = (clientX: number) => {
    const ratio = ratioFromClientX(clientX);
    const nextMs = Math.round(ratio * safeDuration);
    liveMsRef.current = nextMs;
    setDisplayMs(nextMs);
    drawFrame(nextMs);
    onSeek(nextMs);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let nextMs: number | null = null;
    if (e.key === 'ArrowLeft') nextMs = Math.max(0, liveMsRef.current - 5000);
    else if (e.key === 'ArrowRight') nextMs = Math.min(safeDuration, liveMsRef.current + 5000);
    else if (e.key === 'Home') nextMs = 0;
    else if (e.key === 'End') nextMs = safeDuration - 1000;
    if (nextMs === null) return;
    e.preventDefault();
    liveMsRef.current = nextMs;
    setDisplayMs(nextMs);
    drawFrame(nextMs);
    onSeek(nextMs);
  };

  const shownTimeMs = hoverMs ?? displayMs;

  return (
    <div className="kf-waveform">
      <div className="kf-waveform-head">
        <span className="tabular">
          <span className="kf-waveform-time">{formatTime(shownTimeMs)}</span>
          {' / '}
          {formatTime(safeDuration)}
        </span>
        <span className="tabular">Peak {peakNps.toFixed(1)} nps · Click to scrub</span>
      </div>

      <div
        ref={trackRef}
        className="kf-waveform-track"
        role="slider"
        tabIndex={0}
        data-testid="waveform-scrubber"
        aria-label="Seek track preview waveform"
        aria-valuemin={0}
        aria-valuemax={Math.round(safeDuration / 1000)}
        aria-valuenow={Math.round(displayMs / 1000)}
        aria-valuetext={`${formatTime(displayMs)} of ${formatTime(safeDuration)}`}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          seekToClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          const ratio = ratioFromClientX(e.clientX);
          hoverRatioRef.current = ratio;
          setHoverMs(Math.round(ratio * safeDuration));
          if (draggingRef.current) {
            seekToClientX(e.clientX);
          } else {
            drawFrame(liveMsRef.current);
          }
        }}
        onPointerUp={(e) => {
          if (draggingRef.current) {
            draggingRef.current = false;
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          }
        }}
        onPointerLeave={() => {
          hoverRatioRef.current = null;
          setHoverMs(null);
          drawFrame(liveMsRef.current);
        }}
        onKeyDown={handleKeyDown}
      >
        <canvas ref={canvasRef} className="kf-waveform-canvas" aria-hidden="true" />
      </div>
    </div>
  );
}
