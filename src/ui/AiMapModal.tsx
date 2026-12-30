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
  { id: 'url', label: 'Link' },
  { id: 'upload', label: 'Upload' },
  { id: 'osz', label: '.osz' },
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
  const [videoUrl, setVideoUrl] = useState('');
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
    if (!busy) {
      setJobEvent(null);
      setCompletedSongId(null);
      setElapsedSec(0);
    }
  };

  const toggleDiff = (d: string) =>
    setDifficulties((p) => (p.includes(d) ? (p.length > 1 ? p.filter((x) => x !== d) : p) : [...p, d]));

  const trackJob = (jobId: string) => {
    cleanupSseRef.current?.();
    cleanupSseRef.current = subscribeJobEvents(
      jobId,
      (ev) => {
        if (ev.error) {
          setBusy(false);
          setJobEvent(null);
          setError(ev.error);
        } else if (ev.done) {
          setBusy(false);
          setError(null);
          setJobEvent(ev);
          setCompletedSongId(ev.songId ?? null);
          onSongAdded(ev.songId);
        } else {
          setError(null);
          setJobEvent(ev);
        }
      },
      (err) => {
        setBusy(false);
        setJobEvent(null);
        setError(err.message);
      }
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
          throw new Error('Paste a valid YouTube, SoundCloud, Instagram, or TikTok http(s) URL.');
        }
        setJobEvent({ stage: 'queued', progress: 5, message: 'Submitting URL to AI pipeline' });
        const { jobId } = await startAiMapFromUrl({ url: trimmed, videoUrl: videoUrl.trim() || undefined, targetModes: modes, difficulties, stylePreset, engine });
        trackJob(jobId);
      } else if (tab === 'upload') {
        if (!audioFile) throw new Error('Choose an audio or video file (.mp3, .ogg, .wav, .flac, .m4a, .mp4, .webm, .mov).');
        setJobEvent({ stage: 'uploading', progress: 8, message: `Uploading ${audioFile.name}` });
        const { jobId } = await startAiMapFromUpload(audioFile, { videoUrl: videoUrl.trim() || undefined, targetModes: modes, difficulties, stylePreset, engine });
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
      <div className="kf-modal-head">
        <div className="kf-modal-head-copy">
          <h2 id="ai-map-modal-title" className="kf-modal-title">AI Map Studio</h2>
          <span className="kf-modal-sub">Beatmap Synthesis</span>
        </div>
        <button type="button" className="kf-btn kf-btn--sm kf-btn--ghost" onClick={onClose} aria-label="Close AI Map Studio">
          <X size={15} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>

      <div className="kf-modal-body">
        <div className="kf-seg" role="tablist" aria-label="Song source" style={{ width: 'fit-content' }}>
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              data-testid={`ai-tab-${item.id}`}
              className="kf-seg-item"
              onClick={() => switchTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'url' && (
          <div className="kf-field">
            <label htmlFor="ai-url-input" className="kf-field-label">YouTube, SoundCloud, Instagram, or TikTok URL</label>
            <input
              id="ai-url-input"
              type="url"
              className="kf-input"
              placeholder="https://youtube.com/watch?v=..., instagram.com/reel/..., or soundcloud.com/..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
        )}

        {(tab === 'upload' || tab === 'osz') && (
          <div className="kf-field">
            <label htmlFor={tab === 'upload' ? 'ai-audio-file' : 'ai-osz-file'} className="kf-field-label">
              {tab === 'upload' ? 'Audio / Edit Video (MP3 / OGG / WAV / FLAC / M4A / MP4 / WEBM / MOV)' : 'Beatmap Archive (.osz)'}
            </label>
            <div
              className="kf-dropzone"
              data-active={dragActive}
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
                accept={tab === 'upload' ? 'audio/*,video/mp4,video/webm,video/quicktime,.mp3,.ogg,.wav,.flac,.m4a,.mp4,.webm,.mov' : '.osz,application/zip'}
                style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%' }}
                onFocus={() => setDragActive(true)}
                onBlur={() => setDragActive(false)}
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  if (tab === 'upload') setAudioFile(f);
                  else setOszFile(f);
                }}
              />
              <strong style={{ pointerEvents: 'none', color: 'var(--ink)', fontSize: 13, fontWeight: 600 }}>
                {activeFile ? activeFile.name : tab === 'upload' ? 'Drop audio or edit video file or click to browse' : 'Drop .osz archive or click to browse'}
              </strong>
              <span className="tabular" style={{ pointerEvents: 'none', fontSize: 11, color: 'var(--ink-2)' }}>
                {activeFile ? `${formatSize(activeFile.size)} · Ready` : 'Local pipeline · Zero cloud upload'}
              </span>
            </div>
          </div>
        )}

        {tab !== 'osz' && (
          <AiMapOptions
            targetMode={targetMode}
            engine={engine}
            difficulties={difficulties}
            stylePreset={stylePreset}
            videoUrl={videoUrl}
            onTargetMode={setTargetMode}
            onEngine={setEngine}
            onToggleDiff={toggleDiff}
            onStylePreset={setStylePreset}
            onVideoUrl={setVideoUrl}
          />
        )}

        {jobEvent && !error && (
          <div className="kf-progress-box" role="status" aria-live="polite" data-testid="ai-progress">
            <div className="kf-progress-head">
              <span className={jobEvent.done ? 'kf-badge kf-badge--ok' : 'kf-badge kf-badge--cyan'}>
                {jobEvent.stage}
              </span>
              <span className="tabular" style={{ color: 'var(--ink)' }}>
                {pct}% · {formatElapsed(elapsedSec)}
              </span>
            </div>
            <div className="kf-progress-track" aria-hidden="true">
              <div className="kf-progress-fill" style={{ width: `${Math.max(2, pct)}%` }} />
            </div>
            <div className="kf-progress-msg">{jobEvent.message}</div>
          </div>
        )}

        {error && (
          <div className="kf-error" role="alert">
            {error}
          </div>
        )}
      </div>

      <div className="kf-modal-foot">
        {completedSongId && (
          <button
            type="button"
            className="kf-btn-primary"
            data-testid="ai-jump-song"
            onClick={() => { onSongAdded(completedSongId); onClose(); }}
          >
            Jump to Song
          </button>
        )}
        <button type="button" className="kf-btn" onClick={onClose}>Close</button>
        <button type="button" className={completedSongId ? 'kf-btn' : 'kf-btn-primary'} disabled={busy} onClick={handleSubmit}>
          {busy ? 'Generating...' : tab === 'osz' ? 'Import .osz' : 'Generate Beatmap'}
        </button>
      </div>
    </dialog>
  );
}
