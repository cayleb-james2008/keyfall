import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Circle, Pause, Play, RotateCcw, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import type { SongSummary } from '../types/beatmap';
import type { BuilderNote, BuilderRating, LaneIndex, SaveCustomChartResponse, SnapDivisor } from '../builder/builderTypes';
import { LANE_KEY_CODES, SNAP_DIVISORS } from '../builder/builderTypes';
import { computeLocalRating, exportNotesToOsu, generateStarterPattern, snapTimeToGrid } from '../builder/osuBuilderExport';
import { ChartTimelineCanvas } from '../builder/ChartTimelineCanvas';
import { audioEngine } from '../audio/audioEngine';
import { hitsoundEngine } from '../audio/hitsoundEngine';
import { formatTime } from './format';
import { KeyfallLogo } from './KeyfallLogo';
import { StudioNavTabs, TopbarCircuitPill, type StudioView } from './TopbarCircuitPill';
import '../styles/builder.css';

export interface ChartBuilderViewProps {
  songs: SongSummary[];
  initialSongId?: string | null;
  verifiedChartIds?: ReadonlySet<string>;
  circuitEnabled?: boolean;
  onSaveAndPlay: (songId: string, diffId: string, version: string, osuText: string, rating: BuilderRating) => void;
  onChangeView?: (view: StudioView) => void;
  onBack: () => void;
}

const DEFAULT_LANES: [boolean, boolean, boolean, boolean] = [false, false, false, false];
const tierOf = (score: number): 'high' | 'mid' | 'low' => (Math.round(score * 100) >= 65 ? 'high' : Math.round(score * 100) >= 35 ? 'mid' : 'low');

export function ChartBuilderView({ songs, initialSongId, verifiedChartIds, circuitEnabled = true, onSaveAndPlay, onChangeView, onBack }: ChartBuilderViewProps) {
  const [songId, setSongId] = useState<string>(() => initialSongId || songs[0]?.id || '');
  const [version, setVersion] = useState('Custom 4K');
  const [snapDivisor, setSnapDivisor] = useState<SnapDivisor>(4);
  const [zoom, setZoom] = useState(260);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [playheadUiMs, setPlayheadUiMs] = useState(0);
  const [activeLanes, setActiveLanes] = useState<[boolean, boolean, boolean, boolean]>(DEFAULT_LANES);
  const [backendRating, setBackendRating] = useState<BuilderRating | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const selectedSong = useMemo(() => songs.find((s) => s.id === songId) ?? songs[0] ?? null, [songs, songId]);
  const bpm = selectedSong?.bpm || 128;
  const durationMs = Math.max(30_000, selectedSong?.lengthMs || 48_000);
  const [notes, setNotes] = useState<BuilderNote[]>(() => generateStarterPattern(bpm, durationMs));

  const playheadRef = useRef(0);
  const playingRef = useRef(false);
  const anchorRef = useRef<{ wallMs: number; songMs: number } | null>(null);
  const hasBufferRef = useRef(false);
  const heldRecordRef = useRef<Map<LaneIndex, string>>(new Map());

  useEffect(() => { if (!songId && songs[0]) setSongId(songs[0].id); }, [songId, songs]);

  const getPlayheadMs = useCallback((): number => {
    if (!playingRef.current) return playheadRef.current;
    if (hasBufferRef.current && audioEngine.isPlaying()) return (playheadRef.current = Math.min(durationMs, audioEngine.getCurrentTimeMs()));
    if (anchorRef.current) return (playheadRef.current = Math.min(durationMs, anchorRef.current.songMs + (performance.now() - anchorRef.current.wallMs)));
    return playheadRef.current;
  }, [durationMs]);

  const stopPlayback = useCallback(() => {
    audioEngine.pause(); playingRef.current = false; anchorRef.current = null; setPlaying(false);
  }, []);

  useEffect(() => {
    if (!selectedSong) return;
    let active = true;
    stopPlayback(); audioEngine.stop(); playheadRef.current = 0; setPlayheadUiMs(0); hasBufferRef.current = false;
    void audioEngine.loadUrl(selectedSong.audioUrl).then((buf) => { if (active) hasBufferRef.current = Boolean(buf); });
    return () => { active = false; audioEngine.stop(); playingRef.current = false; };
  }, [selectedSong?.id, selectedSong?.audioUrl, stopPlayback]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      const cur = getPlayheadMs();
      setPlayheadUiMs(cur);
      if (cur >= durationMs - 20) stopPlayback();
    }, 60);
    return () => window.clearInterval(id);
  }, [playing, durationMs, getPlayheadMs, stopPlayback]);

  const togglePlay = useCallback(async () => {
    if (playingRef.current) { setPlayheadUiMs((playheadRef.current = getPlayheadMs())); stopPlayback(); return; }
    if (!selectedSong) return;
    hitsoundEngine.warmup();
    const startMs = playheadRef.current >= durationMs - 100 ? 0 : playheadRef.current;
    playheadRef.current = startMs;
    if (!hasBufferRef.current) hasBufferRef.current = Boolean(await audioEngine.loadUrl(selectedSong.audioUrl));
    if (hasBufferRef.current) { audioEngine.play(startMs, 1.0, 15); anchorRef.current = null; }
    else anchorRef.current = { wallMs: performance.now(), songMs: startMs };
    playingRef.current = true; setPlaying(true);
  }, [selectedSong, durationMs, getPlayheadMs, stopPlayback]);

  const handleScrub = useCallback((nextMs: number) => {
    const clamped = Math.max(0, Math.min(durationMs, Math.round(nextMs)));
    playheadRef.current = clamped; setPlayheadUiMs(clamped);
    if (!playingRef.current) return;
    if (hasBufferRef.current) audioEngine.play(clamped, 1.0, 0);
    else anchorRef.current = { wallMs: performance.now(), songMs: clamped };
  }, [durationMs]);

  useEffect(() => {
    const setLane = (lane: LaneIndex, on: boolean) =>
      setActiveLanes((prev) => { const next: [boolean, boolean, boolean, boolean] = [...prev]; next[lane] = on; return next; });
    const isEditable = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName);

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target) || e.repeat) return;
      if (e.code === 'Space') { e.preventDefault(); void togglePlay(); return; }
      const laneIdx = LANE_KEY_CODES.indexOf(e.code) as LaneIndex | -1;
      if (laneIdx === -1) return;
      setLane(laneIdx, true);
      if (!recording || !playingRef.current) return;
      e.preventDefault(); hitsoundEngine.playHit();
      const snapped = Math.min(durationMs, snapTimeToGrid(getPlayheadMs(), bpm, snapDivisor));
      const noteId = `rec-${laneIdx}-${snapped}-${Date.now().toString(36).slice(-4)}`;
      heldRecordRef.current.set(laneIdx, noteId);
      setNotes((prev) => [...prev.filter((n) => n.lane !== laneIdx || Math.abs(n.timeMs - snapped) > 25),
        { id: noteId, lane: laneIdx, timeMs: snapped, endTimeMs: null }].sort((a, b) => a.timeMs - b.timeMs || a.lane - b.lane));
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const laneIdx = LANE_KEY_CODES.indexOf(e.code) as LaneIndex | -1;
      if (laneIdx === -1) return;
      setLane(laneIdx, false);
      const recId = heldRecordRef.current.get(laneIdx);
      heldRecordRef.current.delete(laneIdx);
      if (!recId || !recording || !playingRef.current) return;
      const releaseMs = Math.min(durationMs, snapTimeToGrid(getPlayheadMs(), bpm, snapDivisor));
      const minLnMs = Math.max(140, Math.round(60_000 / Math.max(30, bpm) / snapDivisor));
      setNotes((prev) => prev.map((n) => (n.id === recId && releaseMs - n.timeMs >= minLnMs ? { ...n, endTimeMs: releaseMs } : n)));
    };

    window.addEventListener('keydown', onKeyDown); window.addEventListener('keyup', onKeyUp);
    return () => { window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); };
  }, [recording, bpm, snapDivisor, durationMs, getPlayheadMs, togglePlay]);

  const osuText = useMemo(
    () => exportNotesToOsu(notes, { title: selectedSong?.title || 'Untitled', artist: selectedSong?.artist || 'Keyfall', version: version.trim() || 'Custom 4K', bpm }),
    [notes, selectedSong?.title, selectedSong?.artist, version, bpm]
  );
  const localRating = useMemo(() => computeLocalRating(notes, durationMs), [notes, durationMs]);

  useEffect(() => {
    if (notes.length < 4) { setBackendRating(null); return; }
    const ac = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/charts/rate', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ osuText, durationMs }), signal: ac.signal,
        });
        if (!res.ok) { setBackendRating(null); return; }
        const data = (await res.json()) as Omit<BuilderRating, 'source'>;
        if (!ac.signal.aborted && typeof data.integrityScore === 'number') setBackendRating({ ...data, source: 'backend' });
      } catch { if (!ac.signal.aborted) setBackendRating(null); }
    }, 300);
    return () => { window.clearTimeout(timer); ac.abort(); };
  }, [osuText, durationMs, notes.length]);

  const rating = backendRating ?? localRating;
  const integrityPct = Math.round(rating.integrityScore * 100);
  const tier = tierOf(rating.integrityScore);
  const hasVerified = Boolean(selectedSong && verifiedChartIds && Array.from(verifiedChartIds).some((id) => id.startsWith(`${selectedSong.id}:`)));

  const handleSaveAndPlay = async () => {
    if (!selectedSong || notes.length < 4 || saving) return;
    stopPlayback(); setSaving(true); setStatusNote(null);
    const cleanVersion = version.trim().slice(0, 48) || 'Custom 4K';
    let diffId = `custom-${cleanVersion.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) || '4k'}-${Date.now() % 100000}`;
    let finalRating: BuilderRating = rating;
    if (selectedSong.source !== 'starter') {
      try {
        const res = await fetch('/api/charts/save-custom', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ songId: selectedSong.id, version: cleanVersion, osuText }),
        });
        if (res.ok) {
          const saved = (await res.json()) as SaveCustomChartResponse;
          if (saved.diffId) diffId = saved.diffId;
          if (saved.rating) finalRating = { ...saved.rating, source: 'backend' };
        }
      } catch { setStatusNote('Offline mode — launching local Play-Verify.'); }
    }
    setSaving(false);
    onSaveAndPlay(selectedSong.id, diffId, cleanVersion, osuText, finalRating);
  };

  return (
    <div className="kfb-shell">
      <header className="kf-topbar kfb-topbar">
        <div className="kfb-top-left">
          <KeyfallLogo size="sm" />
          <StudioNavTabs activeView="builder" circuitEnabled={circuitEnabled} onChangeView={(v) => { stopPlayback(); if (onChangeView) onChangeView(v); else onBack(); }} />
        </div>
        <div className="kfb-top-hints">
          <span>Click place/remove</span><span>Drag LN</span>
          <span><kbd className="kf-keycap">SPC</kbd> Play</span>
          <span className="tabular">{rating.objectCount} notes · {rating.lnCount} LN</span>
          {circuitEnabled && <TopbarCircuitPill onOpenCircuit={() => { stopPlayback(); if (onChangeView) onChangeView('circuit'); else onBack(); }} />}
        </div>
      </header>

      <div className="kfb-workspace">
        <aside className="kfb-panel">
          <section className="kfb-section">
            <label className="kfb-field">
              <span className="kfb-label">Track</span>
              <select className="kf-select" value={selectedSong?.id ?? ''} onChange={(e) => setSongId(e.target.value)}>
                {songs.map((s) => <option key={s.id} value={s.id}>{s.title} — {s.artist} ({Math.round(s.bpm)} BPM)</option>)}
              </select>
            </label>
            <label className="kfb-field">
              <span className="kfb-label">Chart Name</span>
              <input className="kf-input" type="text" maxLength={48} value={version} onChange={(e) => setVersion(e.target.value)} placeholder="Custom 4K" />
            </label>
          </section>

          <section className="kfb-section">
            <div className="kfb-row-between">
              <button type="button" className="kf-btn kf-btn--sm" onClick={() => void togglePlay()}>
                {playing ? <Pause size={13} /> : <Play size={13} />} {playing ? 'Pause' : 'Play'}
              </button>
              <span className="tabular kfb-time">{formatTime(playheadUiMs)} / {formatTime(durationMs)}</span>
              <span className="kf-badge tabular">{Math.round(bpm)} BPM</span>
            </div>
            <input className="kf-slider" type="range" min={0} max={durationMs} step={20} value={Math.round(playheadUiMs)} aria-label="Timeline position" onChange={(e) => handleScrub(Number(e.target.value))} />
            <div className="kfb-grid-2">
              <div>
                <span className="kfb-label">Beat Snap</span>
                <div className="kf-seg kf-seg--full">
                  {SNAP_DIVISORS.map((d) => <button key={d} type="button" className="kf-seg-item" aria-pressed={snapDivisor === d} onClick={() => setSnapDivisor(d)}>1/{d}</button>)}
                </div>
              </div>
              <div>
                <div className="kfb-row-between"><span className="kfb-label">Zoom</span><span className="tabular kfb-sub">{zoom} px/s</span></div>
                <input className="kf-slider" type="range" min={120} max={520} step={10} value={zoom} aria-label="Timeline zoom" onChange={(e) => setZoom(Number(e.target.value))} />
              </div>
            </div>
            <div className="kfb-actions-row">
              <button type="button" className="kf-btn kf-btn--sm kfb-rec-btn" aria-pressed={recording} data-recording={recording} onClick={() => setRecording((r) => !r)}>
                <Circle size={10} fill="currentColor" /> Live DFJK Record
              </button>
              <button type="button" className="kf-btn kf-btn--sm" onClick={() => setNotes(generateStarterPattern(bpm, durationMs))}><RotateCcw size={12} /> Starter Pattern</button>
              <button type="button" className="kf-btn kf-btn--sm kf-btn--ghost" onClick={() => setNotes([])}><Trash2 size={12} /> Clear</button>
            </div>
          </section>

          <section className="kfb-rater" aria-label="Live self-rating">
            <div className="kfb-row-between">
              <span className="kfb-rater-title"><Sparkles size={13} /> Live Self-Rater</span>
              <span className={`kf-badge ${rating.source === 'backend' ? 'kf-badge--cyan' : ''}`}>{rating.source === 'backend' ? 'rosu-pp' : 'local est'}</span>
            </div>
            <div className="kfb-metrics">
              <div className="kfb-metric"><span className="kfb-label">Raw Stars</span><strong className="tabular">{rating.stars.toFixed(2)}★</strong></div>
              <div className="kfb-metric"><span className="kfb-label">Effective</span><strong className="tabular kfb-cyan">{rating.effectiveStars.toFixed(2)}★</strong></div>
              <div className="kfb-metric"><span className="kfb-label">Pulse Yield</span><strong className="tabular">{rating.baseYieldPerMin.toFixed(1)} Pulse/min</strong></div>
            </div>
            <div className="kfb-integrity">
              <div className="kfb-row-between"><span className="kfb-label">Integrity Score</span><span className={`tabular kfb-int-val kfb-int-val--${tier}`}>{integrityPct}%</span></div>
              <div className="kfb-bar-track"><div className="kfb-bar-fill" data-tier={tier} style={{ width: `${integrityPct}%` }} /></div>
            </div>
            {rating.flags.length > 0 ? (
              <ul className="kfb-flags">{rating.flags.map((f) => <li key={f}><AlertTriangle size={12} /> {f}</li>)}</ul>
            ) : (
              <div className="kfb-clean-note"><CheckCircle2 size={13} /> Clean pattern — full Pulse yield eligible.</div>
            )}
            <div className="kfb-gate-note">
              <ShieldCheck size={13} /><span>Clear ≥ 90% to Activate for Phantom Deck slotting.</span>
              {hasVerified && <span className="kf-badge kf-badge--ok">Verified</span>}
            </div>
          </section>

          {statusNote && <div className="kfb-status">{statusNote}</div>}
          <button type="button" className="kf-btn-primary kfb-cta" disabled={notes.length < 4 || !selectedSong || saving} onClick={() => void handleSaveAndPlay()}>
            {saving ? 'Saving Chart…' : 'Save & Play-Verify (≥90%)'}
          </button>
        </aside>

        <main className="kfb-stage">
          <ChartTimelineCanvas
            notes={notes} bpm={bpm} durationMs={durationMs} snapDivisor={snapDivisor} zoom={zoom}
            playing={playing} recording={recording} activeLanes={activeLanes}
            getPlayheadMs={getPlayheadMs} onScrub={handleScrub} onNotesChange={setNotes}
          />
        </main>
      </div>
    </div>
  );
}
