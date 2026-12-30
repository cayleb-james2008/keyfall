import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { startStitchEditsJob, subscribeJobEvents, type JobEvent } from '../api/client';
import { SovereignCommStrip } from './SovereignCommStrip';

interface StitchEditsModalProps {
  open: boolean;
  onClose: () => void;
  onSongAdded: (songId?: string) => void;
}

const VALID_URL_RE = /^https?:\/\/[^\s,]+/i;

function parseEditUrls(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter((s) => VALID_URL_RE.test(s));
}

export function StitchEditsModal({ open, onClose, onSongAdded }: StitchEditsModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cleanupSseRef = useRef<(() => void) | null>(null);

  const [title, setTitle] = useState(''); const [themeTag, setThemeTag] = useState('PHILOSOPHY');
  const [rawUrls, setRawUrls] = useState('');
  const [busy, setBusy] = useState(false); const [jobEvent, setJobEvent] = useState<JobEvent | null>(null);
  const [error, setError] = useState<string | null>(null); const [completedSongId, setCompletedSongId] = useState<string | null>(null);

  const parsedUrls = useMemo(() => parseEditUrls(rawUrls), [rawUrls]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => () => { cleanupSseRef.current?.(); cleanupSseRef.current = null; }, []);

  const handleSubmit = async () => {
    setError(null); setCompletedSongId(null);
    const cleanTitle = title.trim();
    if (!cleanTitle) { setError('Enter a journey title.'); return; }
    if (parsedUrls.length === 0) { setError('Paste at least one valid Instagram, TikTok, or YouTube URL.'); return; }
    try {
      setBusy(true);
      setJobEvent({ stage: 'queued', progress: 5, message: `Stitching ${parsedUrls.length} edits into "${cleanTitle}"` });
      const { jobId } = await startStitchEditsJob({ title: cleanTitle, themeTag: themeTag.trim() || undefined, urls: parsedUrls, engine: 'stems' });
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
    } catch (err) {
      setBusy(false); setJobEvent(null);
      setError(err instanceof Error ? err.message : 'Failed to start stitch job.');
    }
  };

  const pct = jobEvent ? Math.max(0, Math.min(100, Math.round(jobEvent.progress))) : 0;

  return (
    <dialog
      ref={dialogRef}
      className="kf-dialog"
      style={{ maxWidth: 620 }}
      aria-labelledby="stitch-edits-modal-title"
      data-testid="stitch-edits-modal"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
    >
      <div className="kf-modal-head">
        <div className="kf-modal-head-copy">
          <h2 id="stitch-edits-modal-title" className="kf-modal-title">Stitch Edits</h2>
          <span className="kf-modal-sub">Cinema Journey Builder</span>
        </div>
        <button type="button" className="kf-btn kf-btn--sm kf-btn--ghost" onClick={onClose} aria-label="Close Stitch Edits">
          <X size={15} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>

      <div className="kf-modal-body">
        {open && (
          <SovereignCommStrip
            kicker="THE VEILED SOVEREIGN — EDIT WEAVER"
            message={busy ? 'Braiding your reels into one unbroken vigil…' : 'Chronicles braided into one unbroken vigil.'}
            mood={busy ? 'weaving' : 'speaking'}
            compact
            testId="stitch-sovereign-comm"
          />
        )}
        <div className="kf-field">
          <label htmlFor="stitch-title" className="kf-field-label">Journey Title</label>
          <input
            id="stitch-title"
            type="text"
            className="kf-input"
            placeholder="e.g. Become Who You Are — Late Night Mix"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="kf-field">
          <label htmlFor="stitch-theme" className="kf-field-label">Theme Tag</label>
          <input
            id="stitch-theme"
            type="text"
            className="kf-input"
            placeholder="PHILOSOPHY / DISCIPLINE / ANIME"
            value={themeTag}
            onChange={(e) => setThemeTag(e.target.value)}
          />
        </div>

        <div className="kf-field">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label htmlFor="stitch-urls" className="kf-field-label">Edit URLs (one per line or comma-separated)</label>
            <span className="kf-badge tabular" data-testid="stitch-url-count">{parsedUrls.length} valid</span>
          </div>
          <textarea
            id="stitch-urls"
            className="kf-input"
            rows={5}
            style={{ resize: 'vertical', fontFamily: 'var(--font-mono)', fontSize: 12, lineHeight: 1.5 }}
            placeholder={'https://www.instagram.com/reel/...\nhttps://www.tiktok.com/@.../video/...\nhttps://www.youtube.com/shorts/...'}
            value={rawUrls}
            onChange={(e) => setRawUrls(e.target.value)}
          />
        </div>

        {jobEvent && !error && (
          <div className="kf-progress-box" role="status" aria-live="polite" data-testid="stitch-progress">
            <div className="kf-progress-head">
              <span className={jobEvent.done ? 'kf-badge kf-badge--ok' : 'kf-badge kf-badge--cyan'}>{jobEvent.stage}</span>
              <span className="tabular" style={{ color: 'var(--ink)' }}>{pct}%</span>
            </div>
            <div className="kf-progress-track" aria-hidden="true">
              <div className="kf-progress-fill" style={{ width: `${Math.max(2, pct)}%` }} />
            </div>
            <div className="kf-progress-msg">{jobEvent.message}</div>
          </div>
        )}

        {error && <div className="kf-error" role="alert">{error}</div>}
      </div>

      <div className="kf-modal-foot">
        {completedSongId && (
          <button
            type="button"
            className="kf-btn-primary"
            onClick={() => { onSongAdded(completedSongId); onClose(); }}
          >
            Open Journey
          </button>
        )}
        <button type="button" className="kf-btn" onClick={onClose}>Close</button>
        <button type="button" className={completedSongId ? 'kf-btn' : 'kf-btn-primary'} disabled={busy} onClick={handleSubmit}>
          {busy ? 'Stitching...' : 'Stitch Journey'}
        </button>
      </div>
    </dialog>
  );
}
