const DIFF_OPTIONS = ['Normal', 'Hard', 'Expert'];
const STYLE_PRESETS = ['Balanced', 'Chordjack', 'Jumpstream', 'Tech / LN', 'Pure Rice'];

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
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
      <div className="field-group">
        <label htmlFor="ai-mode-select" className="field-label">
          Target Mode
        </label>
        <select
          id="ai-mode-select"
          className="field-select"
          value={targetMode}
          onChange={(e) => onTargetMode(e.target.value as 'mania' | 'std' | 'both')}
        >
          <option value="both">Both (4K Mania + osu! Standard)</option>
          <option value="mania">4K Mania only</option>
          <option value="std">osu! Standard only</option>
        </select>
      </div>

      <div className="field-group">
        <label htmlFor="ai-engine-select" className="field-label">
          Mapping Engine
        </label>
        <select
          id="ai-engine-select"
          className="field-select"
          value={engine}
          onChange={(e) => onEngine(e.target.value as 'neural' | 'dsp')}
        >
          <option value="neural">Mapperatorinator Neural AI</option>
          <option value="dsp">Fast Musical DSP (&lt;3s)</option>
        </select>
      </div>

      <div className="field-group">
        <span className="field-label">Difficulties</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {DIFF_OPTIONS.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={difficulties.includes(d)}
              className={difficulties.includes(d) ? 'diff-pill' : 'mod-chip'}
              style={
                difficulties.includes(d)
                  ? { borderColor: 'var(--accent-cyan)', background: 'var(--bg-active)' }
                  : undefined
              }
              onClick={() => onToggleDiff(d)}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      <div className="field-group">
        <label htmlFor="ai-style-select" className="field-label">
          4K Style Preset
        </label>
        <select
          id="ai-style-select"
          className="field-select"
          value={stylePreset}
          onChange={(e) => onStylePreset(e.target.value)}
        >
          {STYLE_PRESETS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
