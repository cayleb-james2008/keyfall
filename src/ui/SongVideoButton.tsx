import { useState } from 'react';
import { Film, Link2, Loader2, X } from 'lucide-react';
import type { SongSummary } from '../types/beatmap';
import { fetchSongVideo } from '../api/client';

interface SongVideoButtonProps {
  song: SongSummary;
  onUpdated?: (songId: string) => void;
}

export function SongVideoButton({ song, onUpdated }: SongVideoButtonProps) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasVideo = Boolean(song.videoUrl);
  const runFetch = async (customUrl?: string) => {
    setBusy(true);
    setError(null);
    setStatus(customUrl ? 'Fetching video...' : 'Finding edit...');
    try {
      const res = await fetchSongVideo(song.id, customUrl);
      setStatus(res.videoTitle ? `Ready: ${res.videoTitle}` : 'Video ready');
      setLink('');
      onUpdated?.(song.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch video');
      setStatus(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      {hasVideo && (
        <span
          className="kf-badge kf-badge--cyan" data-testid="song-video-badge"
          title={song.videoSynced
            ? `${song.videoTitle || 'Synced background video'}${song.videoOffsetMs ? ` (offset ${song.videoOffsetMs > 0 ? '+' : ''}${Math.round(song.videoOffsetMs)}ms)` : ''}`
            : (song.videoTitle || 'Background video ready')}
        >
          <Film size={10} aria-hidden="true" /> {song.videoSynced ? 'SYNCED VIDEO' : 'VIDEO'}
        </span>
      )}
      {!open ? (
        <button
          type="button" className="kf-btn kf-btn--sm kf-btn--ghost"
          data-testid="song-video-toggle" disabled={busy}
          onClick={() => setOpen(true)} title="Set or auto-find background song video / edit"
        >
          <Film size={12} aria-hidden="true" />
          <span>{hasVideo ? 'Change Video' : 'Add Video'}</span>
        </button>
      ) : (
        <div
          data-testid="song-video-panel"
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 6px',
            borderRadius: 'var(--radius)', border: '1px solid var(--hairline-strong)',
            background: 'rgba(10, 10, 14, 0.92)',
          }}
        >
          <button
            type="button" className="kf-btn kf-btn--sm" data-testid="song-video-autofind"
            disabled={busy} onClick={() => void runFetch()}
          >
            {busy ? <Loader2 size={11} className="spin" aria-hidden="true" /> : <Film size={11} aria-hidden="true" />}
            <span>Auto</span>
          </button>
          <input
            type="url" className="kf-input" data-testid="song-video-input"
            placeholder="TikTok / IG / YouTube URL" value={link}
            style={{ height: 24, width: 170, fontSize: 11, padding: '0 6px' }}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && link.trim()) { e.preventDefault(); void runFetch(link); }
            }}
          />
          <button
            type="button" className="kf-btn kf-btn--sm kf-btn--primary" data-testid="song-video-save"
            disabled={busy || !link.trim()} onClick={() => void runFetch(link)}
          >
            <Link2 size={11} aria-hidden="true" /> Use
          </button>
          <button type="button" className="kf-btn kf-btn--sm kf-btn--ghost" aria-label="Close video picker" onClick={() => setOpen(false)}>
            <X size={11} aria-hidden="true" />
          </button>
        </div>
      )}
      {status && <span style={{ fontSize: 10.5, color: 'var(--cyan)' }}>{status}</span>}
      {error && <span style={{ fontSize: 10.5, color: 'var(--accent)' }} role="alert">{error}</span>}
    </div>
  );
}
