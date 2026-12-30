const MODE_OPTIONS: ReadonlyArray<{ id: 'mania' | 'std' | 'both'; label: string }> = [
  { id: 'mania', label: '4K' },
  { id: 'std', label: 'Std' },
  { id: 'both', label: 'Both' },
];

const DIFF_OPTIONS = ['Normal', 'Hard', 'Expert'] as const;
const STYLE_PRESETS = ['Balanced', 'Chordjack', 'Jumpstream', 'Tech / LN', 'Pure Rice'] as const;

const ENGINE_OPTIONS: ReadonlyArray<{ id: 'neural' | 'dsp'; label: string; hint: string }> = [
  { id: 'neural', label: 'Mapperatorinator ROCm', hint: 'GPU' },
  { id: 'dsp', label: 'Fast DSP', hint: '<3s' },
];

interface AiMapOptionsProps {
  targetMode: 'mania' | 'std' | 'both';
  engine: 'neural' | 'dsp';
  difficulties: string[];
  stylePreset: string;
  videoUrl: string;
  onTargetMode: (m: 'mania' | 'std' | 'both') => void;
  onEngine: (e: 'neural' | 'dsp') => void;
  onToggleDiff: (d: string) => void;
  onStylePreset: (p: string) => void;
  onVideoUrl: (v: string) => void;
}

export function AiMapOptions({
  targetMode,
  engine,
  difficulties,
  stylePreset,
  videoUrl,
  onTargetMode,
  onEngine,
  onToggleDiff,
  onStylePreset,
  onVideoUrl,
}: AiMapOptionsProps) {
  return (
    <div className="kf-field-grid-2">
      <div className="kf-field">
        <span className="kf-field-label">Mode</span>
        <div className="kf-seg kf-seg--full" role="group" aria-label="Target mode">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={targetMode === opt.id}
              data-testid={`ai-mode-${opt.id}`}
              className="kf-seg-item"
              onClick={() => onTargetMode(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="kf-field">
        <span className="kf-field-label">Difficulties</span>
        <div className="kf-seg kf-seg--full" role="group" aria-label="Difficulties">
          {DIFF_OPTIONS.map((diff) => {
            const selected = difficulties.includes(diff);
            return (
              <button
                key={diff}
                type="button"
                aria-pressed={selected}
                data-testid={`ai-diff-${diff.toLowerCase()}`}
                className="kf-seg-item"
                onClick={() => onToggleDiff(diff)}
              >
                <span className={selected ? 'kf-dot kf-dot--accent' : 'kf-dot'} aria-hidden="true" />
                <span>{diff}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="kf-field kf-field-span-2">
        <span className="kf-field-label">4K Style</span>
        <div className="kf-seg" style={{ width: '100%', flexWrap: 'wrap' }} role="group" aria-label="4K style preset">
          {STYLE_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={stylePreset === preset}
              disabled={targetMode === 'std'}
              className="kf-seg-item"
              style={{ flex: '1 1 auto' }}
              onClick={() => onStylePreset(preset)}
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      <div className="kf-field kf-field-span-2">
        <span className="kf-field-label">Engine</span>
        <div className="kf-seg kf-seg--full" role="group" aria-label="Mapping engine">
          {ENGINE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={engine === opt.id}
              data-engine={opt.id}
              data-testid={`ai-engine-${opt.id}`}
              className="kf-seg-item"
              style={{ height: 32, justifyContent: 'space-between', padding: '0 12px' }}
              onClick={() => onEngine(opt.id)}
            >
              <span>{opt.label}</span>
              <span className="tabular" style={{ fontSize: 10, color: engine === opt.id ? 'var(--accent)' : 'var(--ink-3)' }}>
                {opt.hint}
              </span>
            </button>
          ))}
        </div>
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
