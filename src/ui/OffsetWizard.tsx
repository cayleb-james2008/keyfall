import { useCallback, useEffect, useRef, useState } from 'react';

interface OffsetWizardProps {
  currentOffsetMs: number;
  onApplyOffset: (offsetMs: number) => void;
}

const BEAT_MS = 500;
const RANGE_MS = 150;

export function OffsetWizard({ currentOffsetMs, onApplyOffset }: OffsetWizardProps) {
  const [running, setRunning] = useState(false);
  const [deltas, setDeltas] = useState<number[]>([]);
  const [beatCount, setBeatCount] = useState(0);
  const [beatFlash, setBeatFlash] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number>(0);
  const startTimeMsRef = useRef<number>(0);
  const nextBeatIdxRef = useRef<number>(0);
  const beatBarFillRef = useRef<HTMLDivElement | null>(null);

  const stop = useCallback(() => {
    setRunning(false);
    setBeatFlash(false);
    if (timerRef.current !== null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
    if (flashTimerRef.current !== null) { window.clearTimeout(flashTimerRef.current); flashTimerRef.current = null; }
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = 0; }
    if (audioCtxRef.current) { audioCtxRef.current.close().catch(() => {}); audioCtxRef.current = null; }
  }, []);

  useEffect(() => () => stop(), [stop]);

  const playClick = useCallback((ctx: AudioContext | null) => {
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 1046.5;
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.07);
    } catch {
      // headless audio unavailable
    }
  }, []);

  const scheduleNextBeat = useCallback(() => {
    const idx = nextBeatIdxRef.current;
    playClick(audioCtxRef.current);
    setBeatCount(idx + 1);
    setBeatFlash(true);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setBeatFlash(false), 85);

    nextBeatIdxRef.current = idx + 1;
    const delay = Math.max(4, startTimeMsRef.current + nextBeatIdxRef.current * BEAT_MS - performance.now());
    timerRef.current = window.setTimeout(scheduleNextBeat, delay);
  }, [playClick]);

  const start = useCallback(() => {
    stop();
    setDeltas([]);
    setBeatCount(0);
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtxRef.current = AudioCtx ? new AudioCtx() : null;
    } catch {
      audioCtxRef.current = null;
    }
    startTimeMsRef.current = performance.now();
    nextBeatIdxRef.current = 0;
    setRunning(true);
    scheduleNextBeat();
  }, [scheduleNextBeat, stop]);

  useEffect(() => {
    if (!running) {
      if (beatBarFillRef.current) beatBarFillRef.current.style.width = '0%';
      return;
    }
    const animate = () => {
      const phase = ((((performance.now() - startTimeMsRef.current) % BEAT_MS) + BEAT_MS) % BEAT_MS) / BEAT_MS;
      if (beatBarFillRef.current) beatBarFillRef.current.style.width = `${(phase * 100).toFixed(1)}%`;
      rafRef.current = requestAnimationFrame(animate);
    };
    rafRef.current = requestAnimationFrame(animate);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); rafRef.current = 0; };
  }, [running]);

  const handleTap = useCallback(() => {
    if (!running) return;
    const now = performance.now();
    const raw = ((((now - startTimeMsRef.current + 250) % BEAT_MS) + BEAT_MS) % BEAT_MS) - 250;
    const delta = Math.round(raw);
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

  const mean = deltas.length > 0 ? Math.round(deltas.reduce((a, b) => a + b, 0) / deltas.length) : 0;
  const stdev = deltas.length > 1 ? Math.sqrt(deltas.reduce((s, d) => s + (d - mean) ** 2, 0) / deltas.length) : 0;
  const recommended = -mean;
  const meanPct = ((Math.max(-RANGE_MS, Math.min(RANGE_MS, mean)) + RANGE_MS) / (RANGE_MS * 2)) * 100;

  return (
    <section className="wizard-box" aria-label="120 BPM offset calibration oscilloscope">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <div style={{ fontFamily: 'var(--font-wide)', fontSize: 12.5, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--ink)' }}>
            120 BPM Offset Calibration Oscilloscope
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--soft)', marginTop: 3, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            <span>Tap</span>
            <kbd className="k-keycap">SPC</kbd>
            <kbd className="k-keycap">D</kbd>
            <kbd className="k-keycap">F</kbd>
            <kbd className="k-keycap">J</kbd>
            <kbd className="k-keycap">K</kbd>
            <span>on the pulse · Current</span>
            <span className="tabular" style={{ color: 'var(--ink)' }}>
              {currentOffsetMs >= 0 ? `+${currentOffsetMs}` : currentOffsetMs} ms
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none' }}>
          <span className="k-badge tabular">{running ? `BEAT #${beatCount}` : 'STANDBY'}</span>
          <span
            className="k-dot"
            aria-hidden="true"
            style={{ width: 10, height: 10, background: beatFlash ? 'var(--ink)' : 'var(--hair)' }}
          />
        </div>
      </div>

      {/* Real-time visual beat-pulse bar */}
      <div className="osc-beat-bar" aria-hidden="true">
        <div ref={beatBarFillRef} className="osc-beat-fill" style={{ width: '0%' }} />
      </div>

      {/* Signed ms error oscilloscope ruler (-150ms ... 0 ... +150ms) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div className="osc-track">
          {deltas.map((d, idx) => {
            const leftPct = ((Math.max(-RANGE_MS, Math.min(RANGE_MS, d)) + RANGE_MS) / (RANGE_MS * 2)) * 100;
            const tone = Math.abs(d) <= 22 ? 'var(--ink)' : Math.abs(d) <= 55 ? 'var(--cyan)' : 'var(--call)';
            return (
              <span
                key={`${idx}-${d}`}
                style={{
                  position: 'absolute',
                  top: 3,
                  bottom: 3,
                  width: 2,
                  marginLeft: -1,
                  left: `${leftPct}%`,
                  background: tone,
                }}
              />
            );
          })}
          {deltas.length > 0 && (
            <span
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: -4,
                left: `${meanPct}%`,
                marginLeft: -4,
                width: 0,
                height: 0,
                borderLeft: '4px solid transparent',
                borderRight: '4px solid transparent',
                borderTop: '5px solid var(--call)',
              }}
            />
          )}
        </div>
        <div className="tabular" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--dim)' }}>
          <span>-150ms</span>
          <span>-75</span>
          <span style={{ color: 'var(--ink)' }}>0ms</span>
          <span>+75</span>
          <span>+150ms</span>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {!running ? (
            <button type="button" className="k-plate" onClick={start}>
              Start Metronome
            </button>
          ) : (
            <>
              <button type="button" className="k-btn" onClick={handleTap}>
                Tap Beat ({deltas.length}/12)
              </button>
              <button type="button" className="k-btn" onClick={stop}>
                Stop
              </button>
            </>
          )}
          {deltas.length >= 4 && (
            <button
              type="button"
              className="k-plate"
              onClick={() => { onApplyOffset(recommended); stop(); }}
            >
              Apply Offset ({recommended >= 0 ? `+${recommended}` : recommended} ms)
            </button>
          )}
        </div>

        <div className="tabular" style={{ display: 'flex', gap: 14, fontSize: 11.5, color: 'var(--soft)' }}>
          <span>TAPS <strong style={{ color: 'var(--ink)' }}>{deltas.length}/12</strong></span>
          <span>MEAN <strong style={{ color: 'var(--ink)' }}>{deltas.length > 0 ? `${mean >= 0 ? `+${mean}` : mean} ms` : '--'}</strong></span>
          <span>STDEV <strong style={{ color: 'var(--ink)' }}>{deltas.length > 1 ? `${stdev.toFixed(1)} ms` : '--'}</strong></span>
        </div>
      </div>
    </section>
  );
}
