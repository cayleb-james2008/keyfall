import { useEffect, useRef, useState } from 'react';
import { X, Link2, Upload, FileArchive, Sparkles } from 'lucide-react';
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

export function AiMapModal({ open, onClose, onSongAdded }: AiMapModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cleanupSseRef = useRef<(() => void) | null>(null);

  const [tab, setTab] = useState<TabId>('url');
  const [url, setUrl] = useState('');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [oszFile, setOszFile] = useState<File | null>(null);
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
    const timer = window.setInterval(() => setElapsedSec(Math.floor((Date.now() - start) / 1000)), 500);
    return () => window.clearInterval(timer);
  }, [busy]);

  useEffect(() => () => {
    cleanupSseRef.current?.();
    cleanupSseRef.current = null;
  }, []);

  const toggleDiff = (d: string) => {
    setDifficulties((prev) =>
      prev.includes(d) ? (prev.length > 1 ? prev.filter((x) => x !== d) : prev) : [...prev, d]
    );
  };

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
          setJobEvent(ev);
          setCompletedSongId(ev.songId ?? null);
          onSongAdded(ev.songId);
        } else {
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
        if (!/^https?:\/\/.+/i.test(trimmed)) throw new Error('Paste a valid YouTube or SoundCloud http(s) URL.');
        setJobEvent({ stage: 'queued', progress: 5, message: 'Submitting URL to AI pipeline...' });
        const { jobId } = await startAiMapFromUrl({ url: trimmed, targetModes: modes, difficulties, stylePreset, engine });
        trackJob(jobId);
      } else if (tab === 'upload') {
        if (!audioFile) throw new Error('Choose an audio file (.mp3, .ogg, .wav, .flac, .m4a).');
        setJobEvent({ stage: 'uploading', progress: 8, message: `Uploading ${audioFile.name}...` });
        const { jobId } = await startAiMapFromUpload(audioFile, { targetModes: modes, difficulties, stylePreset, engine });
        trackJob(jobId);
      } else {
        if (!oszFile) throw new Error('Choose an .osz beatmap archive to import.');
        const res = await importOszFile(oszFile);
        setBusy(false);
        setCompletedSongId(res.songId ?? null);
        setJobEvent({ stage: 'done', progress: 100, message: 'Imported .osz successfully.', done: true });
        onSongAdded(res.songId);
      }
    } catch (err) {
      setBusy(false);
      setJobEvent(null);
      setError(err instanceof Error ? err.message : 'Failed to start AI mapping job.');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="kf-dialog"
      aria-labelledby="ai-map-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="modal-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sparkles size={18} color="#38bdf8" aria-hidden="true" />
          <h2 id="ai-map-modal-title" className="modal-title">AI Map Studio</h2>
        </div>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label="Close AI Map Studio">
          <X size={16} />
        </button>
      </div>

      <div className="modal-body">
        <div className="tabs-bar" role="tablist" aria-label="Song source">
          <button type="button" role="tab" aria-selected={tab === 'url'} className="tab-btn" onClick={() => setTab('url')}>
            <Link2 size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />Paste Song Link
          </button>
          <button type="button" role="tab" aria-selected={tab === 'upload'} className="tab-btn" onClick={() => setTab('upload')}>
            <Upload size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />Upload Audio
          </button>
          <button type="button" role="tab" aria-selected={tab === 'osz'} className="tab-btn" onClick={() => setTab('osz')}>
            <FileArchive size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />Import .osz
          </button>
        </div>

        {tab === 'url' && (
          <div className="field-group">
            <label htmlFor="ai-url-input" className="field-label">YouTube or SoundCloud URL</label>
            <input
              id="ai-url-input"
              type="url"
              className="field-input"
              placeholder="https://soundcloud.com/artist/track or https://youtube.com/watch?v=..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
        )}

        {tab === 'upload' && (
          <div className="field-group">
            <label htmlFor="ai-audio-file" className="field-label">Audio File (up to 50 MB)</label>
            <input id="ai-audio-file" type="file" accept="audio/*,.mp3,.ogg,.wav,.flac,.m4a" onChange={(e) => setAudioFile(e.target.files?.[0] ?? null)} />
          </div>
        )}

        {tab === 'osz' && (
          <div className="field-group">
            <label htmlFor="ai-osz-file" className="field-label">Beatmap Archive (.osz)</label>
            <input id="ai-osz-file" type="file" accept=".osz,application/zip" onChange={(e) => setOszFile(e.target.files?.[0] ?? null)} />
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

        {jobEvent && (
          <div className="progress-card" role="status" aria-live="polite">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
              <strong>{jobEvent.stage}</strong>
              <span className="tabular">{Math.round(jobEvent.progress)}% · {elapsedSec}s</span>
            </div>
            <div className="progress-bar-track">
              <div className="progress-bar-fill" style={{ width: `${Math.max(4, Math.min(100, jobEvent.progress))}%` }} />
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{jobEvent.message}</div>
          </div>
        )}

        {error && <div className="error-banner" role="alert">{error}</div>}
      </div>

      <div className="modal-footer">
        {completedSongId && (
          <button type="button" className="btn-amber" onClick={() => { onSongAdded(completedSongId); onClose(); }}>
            Jump to Song
          </button>
        )}
        <button type="button" onClick={onClose}>Close</button>
        <button type="button" className="btn-primary" disabled={busy} onClick={handleSubmit}>
          {busy ? 'Generating...' : tab === 'osz' ? 'Import .osz' : 'Generate Beatmap'}
        </button>
      </div>
    </dialog>
  );
}
