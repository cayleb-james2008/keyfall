const MODE_OPTIONS: ReadonlyArray<{ id: 'mania' | 'std' | 'both'; label: string }> = [
  { id: 'mania', label: '4K' },
  { id: 'std', label: 'STD' },
  { id: 'both', label: 'BOTH' },
];

const DIFF_OPTIONS = ['Normal', 'Hard', 'Expert'] as const;
const STYLE_PRESETS = ['Balanced', 'Chordjack', 'Jumpstream', 'Tech / LN', 'Pure Rice'] as const;

const ENGINE_OPTIONS: ReadonlyArray<{ id: 'neural' | 'dsp'; label: string; hint: string }> = [
  { id: 'neural', label: 'MAPPERATORINATOR ROCM', hint: 'GPU' },
  { id: 'dsp', label: 'FAST DSP', hint: '<3S' },
];

interface AiMapOptionsProps {
  targetMode: 'mania' | 'std' | 'both';
  engine: 'neural' | 'dsp';
  difficulties: string[];
  stylePreset: string;
  onTargetMode: (m: 'mania' | 'std' | 'both') => void;
  onEngine: (e: 'neural' | 'dsp') => void;
  onToggleDiff: (d: string) => void;
  onStylePreset: (p: string) => void;
}

export function AiMapOptions({
  targetMode,
  engine,
  difficulties,
  stylePreset,
  onTargetMode,
  onEngine,
  onToggleDiff,
  onStylePreset,
}: AiMapOptionsProps) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
      <div className="field-group">
        <span className="field-label">Mode</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4 }} role="group" aria-label="Target mode">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={targetMode === opt.id}
              data-testid={`ai-mode-${opt.id}`}
              className="k-btn k-btn--sm"
              onClick={() => onTargetMode(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="field-group">
        <span className="field-label">Difficulties</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4 }} role="group" aria-label="Difficulties">
          {DIFF_OPTIONS.map((diff) => (
            <button
              key={diff}
              type="button"
              aria-pressed={difficulties.includes(diff)}
              data-testid={`ai-diff-${diff.toLowerCase()}`}
              className="k-btn k-btn--sm"
              onClick={() => onToggleDiff(diff)}
            >
              {diff}
            </button>
          ))}
        </div>
      </div>

      <div className="field-group" style={{ gridColumn: '1 / -1' }}>
        <span className="field-label">4K Style</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }} role="group" aria-label="4K style preset">
          {STYLE_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={stylePreset === preset}
              disabled={targetMode === 'std'}
              className="k-btn k-btn--sm"
              style={{ flex: '1 1 auto' }}
              onClick={() => onStylePreset(preset)}
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      <div className="field-group" style={{ gridColumn: '1 / -1' }}>
        <span className="field-label">Engine</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }} role="group" aria-label="Mapping engine">
          {ENGINE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={engine === opt.id}
              data-engine={opt.id}
              data-testid={`ai-engine-${opt.id}`}
              className="k-btn"
              style={{ justifyContent: 'space-between' }}
              onClick={() => onEngine(opt.id)}
            >
              <span>{opt.label}</span>
              <span className="tabular" style={{ fontSize: 10, opacity: 0.72 }}>{opt.hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
