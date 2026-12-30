import { useCallback, useEffect, useRef, useState } from 'react';

interface OffsetWizardProps {
  currentOffsetMs: number;
  onApplyOffset: (offsetMs: number) => void;
}

export function OffsetWizard({ currentOffsetMs, onApplyOffset }: OffsetWizardProps) {
  const [running, setRunning] = useState(false);
  const [deltas, setDeltas] = useState<number[]>([]);
  const [beatCount, setBeatCount] = useState(0);
  const [beatFlash, setBeatFlash] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);
  const beatTimesRef = useRef<number[]>([]);

  const stop = useCallback(() => {
    setRunning(false);
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  useEffect(() => () => stop(), [stop]);

  const scheduleTick = useCallback((ctx: AudioContext) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 1046.5;
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.24, ctx.currentTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.065);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.075);

    const nowMs = performance.now();
    beatTimesRef.current.push(nowMs);
    if (beatTimesRef.current.length > 24) beatTimesRef.current.shift();
    setBeatCount((c) => c + 1);
    setBeatFlash(true);
    window.setTimeout(() => setBeatFlash(false), 90);
  }, []);

  const start = useCallback(() => {
    stop();
    setDeltas([]);
    setBeatCount(0);
    beatTimesRef.current = [];
    const ctx = new AudioContext();
    audioCtxRef.current = ctx;
    setRunning(true);
    scheduleTick(ctx);
    timerRef.current = window.setInterval(() => scheduleTick(ctx), 500); // 120 BPM
  }, [scheduleTick, stop]);

  const handleTap = useCallback(() => {
    if (!running || beatTimesRef.current.length === 0) return;
    const now = performance.now();
    let nearest = beatTimesRef.current[0];
    let bestAbs = Math.abs(now - nearest);
    for (const bt of beatTimesRef.current) {
      const d = Math.abs(now - bt);
      if (d < bestAbs) {
        bestAbs = d;
        nearest = bt;
      }
    }
    const delta = Math.round(now - nearest);
    if (Math.abs(delta) <= 250) {
      setDeltas((prev) => [...prev.slice(-11), delta]);
    }
  }, [running]);

  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const codeMatch = ['Space', 'KeyD', 'KeyF', 'KeyJ', 'KeyK'].includes(e.code);
      const keyMatch = [' ', 'd', 'f', 'j', 'k'].includes(e.key.toLowerCase());
      if (codeMatch || keyMatch) {
        e.preventDefault();
        e.stopPropagation();
        handleTap();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [running, handleTap]);

  const mean =
    deltas.length > 0 ? Math.round(deltas.reduce((a, b) => a + b, 0) / deltas.length) : 0;
  const stdev =
    deltas.length > 1
      ? Math.sqrt(deltas.reduce((s, d) => s + (d - mean) ** 2, 0) / deltas.length)
      : 0;

  return (
    <div className="wizard-box">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <strong style={{ fontSize: 13 }}>Audio Offset Calibration Wizard (120 BPM)</strong>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            Tap Space / D / F / J / K on each tick for 8–12 beats. Current:{' '}
            <span className="tabular">{currentOffsetMs} ms</span>
          </div>
        </div>
        <div
          aria-hidden="true"
          style={{
            width: 14,
            height: 14,
            borderRadius: '50%',
            background: beatFlash ? 'var(--accent-cyan)' : 'rgba(255,255,255,0.12)',
            boxShadow: beatFlash ? '0 0 12px var(--accent-cyan)' : 'none',
          }}
        />
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {!running ? (
          <button type="button" className="btn-primary" onClick={start}>
            Start Metronome
          </button>
        ) : (
          <>
            <button type="button" onClick={handleTap}>
              Tap Beat ({deltas.length}/12)
            </button>
            <button type="button" onClick={stop}>
              Stop
            </button>
            <span className="pill tabular">Beat #{beatCount}</span>
          </>
        )}

        {deltas.length >= 4 && (
          <button
            type="button"
            className="btn-amber"
            onClick={() => {
              onApplyOffset(-mean);
              stop();
            }}
          >
            Apply Offset ({-mean >= 0 ? `+${-mean}` : -mean} ms)
          </button>
        )}
      </div>

      {deltas.length > 0 && (
        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }} className="tabular">
          Mean: {mean >= 0 ? `+${mean}` : mean} ms · σ {stdev.toFixed(1)} ms · Taps:{' '}
          {deltas.map((d) => (d >= 0 ? `+${d}` : `${d}`)).join(', ')}
        </div>
      )}
    </div>
  );
}
