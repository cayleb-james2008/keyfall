import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { GameMode } from '../types/beatmap';
import {
  importOszFile,
  startAiMapFromUpload,
  startAiMapFromUrl,
  subscribeJobEvents,
  type JobEvent,
} from '../api/client';
import { AiMapOptions } from './AiMapOptions';

interface AiMapModalProps {
  open: boolean;
  onClose: () => void;
  onSongAdded: (songId?: string) => void;
}

type TabId = 'url' | 'upload' | 'osz';

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: 'url', label: 'LINK' },
  { id: 'upload', label: 'UPLOAD' },
  { id: 'osz', label: '.OSZ' },
];

const formatElapsed = (sec: number) =>
  `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

const formatSize = (bytes: number) =>
  bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(2)} MB`;

export function AiMapModal({ open, onClose, onSongAdded }: AiMapModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cleanupSseRef = useRef<(() => void) | null>(null);

  const [tab, setTab] = useState<TabId>('url');
  const [url, setUrl] = useState('');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [oszFile, setOszFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [targetMode, setTargetMode] = useState<'mania' | 'std' | 'both'>('both');
  const [difficulties, setDifficulties] = useState<string[]>(['Normal', 'Hard']);
  const [stylePreset, setStylePreset] = useState('Balanced');
  const [engine, setEngine] = useState<'neural' | 'dsp'>('neural');

  const [busy, setBusy] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [jobEvent, setJobEvent] = useState<JobEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [completedSongId, setCompletedSongId] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const id = window.setInterval(() => setElapsedSec(Math.floor((Date.now() - start) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [busy]);

  useEffect(() => () => { cleanupSseRef.current?.(); cleanupSseRef.current = null; }, []);

  const switchTab = (next: TabId) => {
    if (next === tab) return;
    setTab(next);
    setDragActive(false);
    setError(null);
    if (!busy) { setJobEvent(null); setCompletedSongId(null); setElapsedSec(0); }
  };

  const toggleDiff = (d: string) =>
    setDifficulties((p) => (p.includes(d) ? (p.length > 1 ? p.filter((x) => x !== d) : p) : [...p, d]));

  const trackJob = (jobId: string) => {
    cleanupSseRef.current?.();
    cleanupSseRef.current = subscribeJobEvents(
      jobId,
      (ev) => {
        if (ev.error) { setBusy(false); setJobEvent(null); setError(ev.error); }
        else if (ev.done) { setBusy(false); setError(null); setJobEvent(ev); setCompletedSongId(ev.songId ?? null); onSongAdded(ev.songId); }
        else { setError(null); setJobEvent(ev); }
      },
      (err) => { setBusy(false); setJobEvent(null); setError(err.message); }
    );
  };

  const handleSubmit = async () => {
    setError(null);
    setCompletedSongId(null);
    setJobEvent(null);
    setElapsedSec(0);
    const modes: GameMode[] = targetMode === 'both' ? ['mania', 'std'] : [targetMode];

    try {
      setBusy(true);
      if (tab === 'url') {
        const trimmed = url.trim();
        if (!/^https?:\/\/.+/i.test(trimmed)) {
          throw new Error('Paste a valid YouTube or SoundCloud http(s) URL.');
        }
        setJobEvent({ stage: 'queued', progress: 5, message: 'Submitting URL to AI pipeline' });
        const { jobId } = await startAiMapFromUrl({ url: trimmed, targetModes: modes, difficulties, stylePreset, engine });
        trackJob(jobId);
      } else if (tab === 'upload') {
        if (!audioFile) throw new Error('Choose an audio file (.mp3, .ogg, .wav, .flac, .m4a).');
        setJobEvent({ stage: 'uploading', progress: 8, message: `Uploading ${audioFile.name}` });
        const { jobId } = await startAiMapFromUpload(audioFile, { targetModes: modes, difficulties, stylePreset, engine });
        trackJob(jobId);
      } else {
        if (!oszFile) throw new Error('Choose an .osz beatmap archive to import.');
        const res = await importOszFile(oszFile);
        setBusy(false);
        setCompletedSongId(res.songId ?? null);
        setJobEvent({ stage: 'done', progress: 100, message: 'Imported .osz archive', done: true });
        onSongAdded(res.songId);
      }
    } catch (err) {
      setBusy(false);
      setJobEvent(null);
      setError(err instanceof Error ? err.message : 'Failed to start AI mapping job.');
    }
  };

  const activeFile = tab === 'upload' ? audioFile : oszFile;
  const pct = jobEvent ? Math.max(0, Math.min(100, Math.round(jobEvent.progress))) : 0;

  return (
    <dialog
      ref={dialogRef}
      className="kf-dialog"
      style={{ maxWidth: 680 }}
      aria-labelledby="ai-map-modal-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
    >
      <div className="k-head" style={{ margin: '16px 20px 0' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <h2 id="ai-map-modal-title" className="modal-title">AI Map Studio</h2>
          <small>BEATMAP SYNTHESIS</small>
        </div>
        <button type="button" className="k-btn k-btn--sm k-btn--ghost" onClick={onClose} aria-label="Close AI Map Studio">
          <X size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>

      <div className="modal-body">
        <div className="tabs-bar" role="tablist" aria-label="Song source">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              data-testid={`ai-tab-${item.id}`}
              className="tab-btn"
              onClick={() => switchTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'url' && (
          <div className="field-group">
            <label htmlFor="ai-url-input" className="field-label">YouTube or SoundCloud URL</label>
            <input
              id="ai-url-input"
              type="url"
              className="k-input"
              placeholder="https://soundcloud.com/artist/track or https://youtube.com/watch?v=..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
        )}

        {(tab === 'upload' || tab === 'osz') && (
          <div className="field-group">
            <label htmlFor={tab === 'upload' ? 'ai-audio-file' : 'ai-osz-file'} className="field-label">
              {tab === 'upload' ? 'Audio File (MP3 / OGG / WAV / FLAC / M4A, up to 50 MB)' : 'Beatmap Archive (.osz)'}
            </label>
            <div
              className="k-void dropzone"
              data-active={dragActive}
              style={{ position: 'relative', minHeight: 96 }}
              onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const f = e.dataTransfer.files?.[0] ?? null;
                if (tab === 'upload') setAudioFile(f);
                else setOszFile(f);
              }}
            >
              <input
                id={tab === 'upload' ? 'ai-audio-file' : 'ai-osz-file'}
                type="file"
                accept={tab === 'upload' ? 'audio/*,.mp3,.ogg,.wav,.flac,.m4a' : '.osz,application/zip'}
                style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%' }}
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  if (tab === 'upload') setAudioFile(f);
                  else setOszFile(f);
                }}
              />
              <div className="k-void-inner" style={{ pointerEvents: 'none', display: 'flex', flexDirection: 'column', gap: 3 }}>
                <strong style={{ color: 'var(--ink)', fontSize: 12, letterSpacing: '0.04em' }}>
                  {activeFile ? activeFile.name : tab === 'upload' ? 'DROP AUDIO FILE OR CLICK TO SELECT' : 'DROP .OSZ ARCHIVE OR CLICK TO SELECT'}
                </strong>
                <span className="tabular" style={{ fontSize: 11, color: 'var(--dim)' }}>
                  {activeFile ? `${formatSize(activeFile.size)} · READY` : 'LOCAL PIPELINE · ZERO CLOUD UPLOAD'}
                </span>
              </div>
            </div>
          </div>
        )}

        {tab !== 'osz' && (
          <AiMapOptions
            targetMode={targetMode}
            engine={engine}
            difficulties={difficulties}
            stylePreset={stylePreset}
            onTargetMode={setTargetMode}
            onEngine={setEngine}
            onToggleDiff={toggleDiff}
            onStylePreset={setStylePreset}
          />
        )}

        {jobEvent && !error && (
          <div className="progress-card" role="status" aria-live="polite" data-testid="ai-progress">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span className="k-badge k-badge--cyan">{jobEvent.stage.toUpperCase()}</span>
              <span className="tabular" style={{ fontSize: 12, color: 'var(--ink)' }}>
                {pct}% · {formatElapsed(elapsedSec)}
              </span>
            </div>
            <div className="progress-bar-track" aria-hidden="true">
              <div className="progress-bar-fill" style={{ width: `${Math.max(2, pct)}%` }} />
            </div>
            <div style={{ fontSize: 12, color: 'var(--soft)' }}>{jobEvent.message}</div>
          </div>
        )}

        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}
      </div>

      <div className="modal-footer">
        {completedSongId && (
          <button type="button" className="k-plate" data-testid="ai-jump-song" onClick={() => { onSongAdded(completedSongId); onClose(); }}>
            JUMP TO SONG
          </button>
        )}
        <button type="button" className="k-btn" onClick={onClose}>Close</button>
        <button type="button" className={completedSongId ? 'k-btn' : 'k-plate'} disabled={busy} onClick={handleSubmit}>
          {busy ? 'Generating...' : tab === 'osz' ? 'Import .osz' : 'Generate Beatmap'}
        </button>
      </div>
    </dialog>
  );
}
