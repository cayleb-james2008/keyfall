interface AiMapOptionsProps {
  videoUrl: string;
  onVideoUrl: (v: string) => void;
}

export function AiMapOptions({ videoUrl, onVideoUrl }: AiMapOptionsProps) {
  return (
    <div className="kf-field-grid-2">
      <div className="kf-field kf-field-span-2">
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--ink-2)' }}>
          Auto-separates Kick (D), Snare (F), Lead (J) &amp; Hat (K) into one signature 4K beatmap tuned to the song&apos;s natural intensity.
        </p>
      </div>

      <label className="kf-field kf-field-span-2">
        <span className="kf-field-label">Background Video / Edit Link (Optional)</span>
        <input
          type="url"
          className="kf-input"
          data-testid="ai-video-url-input"
          placeholder="YouTube, TikTok, or Instagram edit URL"
          value={videoUrl}
          onChange={(e) => onVideoUrl(e.target.value)}
        />
      </label>
    </div>
  );
}
