import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useKeyfallStore, type StageLookId } from '../state/store';
import { keyCodeToLabel } from './format';
import { OffsetWizard } from './OffsetWizard';

export interface SettingsValues {
  keybinds: [string, string, string, string];
  scrollSpeed: number;
  downscroll: boolean;
  laneCoverPct: number;
  bgDimPct: number;
  audioOffsetMs: number;
  masterVolume: number;
  musicVolume: number;
  hitsoundVolume: number;
  reduceMotion: boolean;
  stageLook?: StageLookId;
}

interface SettingsModalProps {
  open: boolean;
  values: SettingsValues;
  onChange: (patch: Partial<SettingsValues>) => void;
  onClose: () => void;
}

const DEFAULT_KEYS: [string, string, string, string] = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];

const LOOKS: ReadonlyArray<{ id: StageLookId; num: string; label: string }> = [
  { id: 'topography', num: '01', label: 'TOPOGRAPHY' },
  { id: 'orbit', num: '02', label: 'ORBIT' },
  { id: 'synapse', num: '03', label: 'SYNAPSE' },
];

function RulerSlider({
  label,
  readout,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  readout: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}) {
  const [focused, setFocused] = useState(false);
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  return (
    <label className="field-group" style={{ gap: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <span className="field-label">{label}</span>
        <span className="tabular" style={{ fontSize: 12, color: 'var(--ink)' }}>{readout}</span>
      </div>
      <div
        className="k-ruler-bar"
        style={focused ? { outline: '2px solid var(--ink)', outlineOffset: 3 } : undefined}
      >
        <div className="k-ruler-fill" style={{ width: `${pct}%` }} />
        <div className="k-ruler-needle" style={{ left: `${pct}%` }} />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(Number(e.target.value))}
          style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', height: '100%', margin: 0, cursor: 'pointer' }}
        />
      </div>
    </label>
  );
}

export function SettingsModal({ open, values, onChange, onClose }: SettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [listeningLane, setListeningLane] = useState<number | null>(null);
  const [bindError, setBindError] = useState<string | null>(null);

  const storeStageLook = useKeyfallStore((s) => s.stageLook);
  const setStoreStageLook = useKeyfallStore((s) => s.setStageLook);
  const activeLook: StageLookId = values.stageLook ?? storeStageLook ?? 'topography';

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (listeningLane === null) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') { setListeningLane(null); return; }
      if (values.keybinds.some((k, idx) => idx !== listeningLane && k === e.code)) {
        setBindError(`"${keyCodeToLabel(e.code)}" is already bound to another lane.`);
        return;
      }
      const next: [string, string, string, string] = [...values.keybinds];
      next[listeningLane] = e.code;
      onChange({ keybinds: next });
      setBindError(null);
      setListeningLane(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listeningLane, values.keybinds, onChange]);

  return (
    <dialog
      ref={dialogRef}
      className="kf-dialog"
      aria-labelledby="settings-modal-title"
      onCancel={(e) => { e.preventDefault(); setListeningLane(null); onClose(); }}
    >
      <div className="k-head" style={{ margin: '16px 20px 0' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <h2 id="settings-modal-title" className="modal-title">Settings &amp; Calibration</h2>
          <small>INPUT · PLAYFIELD · TIMING</small>
        </div>
        <button type="button" className="k-btn k-btn--sm k-btn--ghost" onClick={onClose} aria-label="Close Settings">
          <X size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>

      <div className="modal-body">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 18 }}>
          <div className="field-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field-label">4K Keybinds</span>
              <button
                type="button"
                className="k-btn k-btn--sm"
                data-testid="reset-dfjk"
                onClick={() => {
                  onChange({ keybinds: [...DEFAULT_KEYS] });
                  setBindError(null);
                  setListeningLane(null);
                }}
              >
                RESET DFJK
              </button>
            </div>
            <div className="keybind-row">
              {values.keybinds.map((code, i) => (
                <button
                  key={i}
                  type="button"
                  className="keybind-slot"
                  data-listening={listeningLane === i}
                  onClick={() => { setBindError(null); setListeningLane(listeningLane === i ? null : i); }}
                >
                  <span className="tabular" style={{ fontSize: 10, color: 'var(--dim)' }}>L{i + 1}</span>
                  <strong className="tabular" style={{ fontSize: 16 }}>
                    {listeningLane === i ? '...' : keyCodeToLabel(code)}
                  </strong>
                </button>
              ))}
            </div>
            {bindError && <div className="error-banner" role="alert">{bindError}</div>}
          </div>

          <div className="field-group" style={{ justifyContent: 'space-between' }}>
            <div className="field-group">
              <span className="field-label">Stage Look</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4 }} role="group" aria-label="Stage look">
                {LOOKS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={activeLook === l.id}
                    className="k-btn k-btn--sm"
                    style={{ padding: '4px 4px', minWidth: 0, fontSize: 10 }}
                    onClick={() => { setStoreStageLook(l.id); onChange({ stageLook: l.id }); }}
                  >
                    {l.num} {l.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              <div className="field-group">
                <span className="field-label">Scroll Direction</span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                  <button type="button" aria-pressed={values.downscroll} className="k-btn k-btn--sm" onClick={() => onChange({ downscroll: true })}>DOWN</button>
                  <button type="button" aria-pressed={!values.downscroll} className="k-btn k-btn--sm" onClick={() => onChange({ downscroll: false })}>UP</button>
                </div>
              </div>
              <div className="field-group">
                <span className="field-label">Reduce Motion</span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                  <button type="button" aria-pressed={!values.reduceMotion} className="k-btn k-btn--sm" onClick={() => onChange({ reduceMotion: false })}>OFF</button>
                  <button type="button" aria-pressed={values.reduceMotion} className="k-btn k-btn--sm" onClick={() => onChange({ reduceMotion: true })}>ON</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px 20px' }}>
          <RulerSlider label="Scroll Speed" readout={`${values.scrollSpeed}`} min={10} max={40} step={1} value={values.scrollSpeed} onChange={(scrollSpeed) => onChange({ scrollSpeed })} />
          <RulerSlider label="Audio Offset" readout={`${values.audioOffsetMs >= 0 ? `+${values.audioOffsetMs}` : values.audioOffsetMs} ms`} min={-150} max={150} step={1} value={values.audioOffsetMs} onChange={(audioOffsetMs) => onChange({ audioOffsetMs })} />
          <RulerSlider label="Lane Cover" readout={`${values.laneCoverPct}%`} min={0} max={50} step={5} value={values.laneCoverPct} onChange={(laneCoverPct) => onChange({ laneCoverPct })} />
          <RulerSlider label="Background Dim" readout={`${values.bgDimPct}%`} min={20} max={100} step={5} value={values.bgDimPct} onChange={(bgDimPct) => onChange({ bgDimPct })} />
          <RulerSlider label="Master Volume" readout={`${Math.round(values.masterVolume * 100)}%`} min={0} max={1} step={0.05} value={values.masterVolume} onChange={(masterVolume) => onChange({ masterVolume })} />
          <RulerSlider label="Music Volume" readout={`${Math.round(values.musicVolume * 100)}%`} min={0} max={1} step={0.05} value={values.musicVolume} onChange={(musicVolume) => onChange({ musicVolume })} />
          <RulerSlider label="Hitsound Volume" readout={`${Math.round(values.hitsoundVolume * 100)}%`} min={0} max={1} step={0.05} value={values.hitsoundVolume} onChange={(hitsoundVolume) => onChange({ hitsoundVolume })} />
        </div>

        <OffsetWizard currentOffsetMs={values.audioOffsetMs} onApplyOffset={(audioOffsetMs) => onChange({ audioOffsetMs })} />
      </div>

      <div className="modal-footer">
        <button type="button" className="k-plate" onClick={onClose}>Done</button>
      </div>
    </dialog>
  );
}
