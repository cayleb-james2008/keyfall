import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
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
}

interface SettingsModalProps {
  open: boolean;
  values: SettingsValues;
  onChange: (patch: Partial<SettingsValues>) => void;
  onClose: () => void;
}

const DEFAULT_KEYS: [string, string, string, string] = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];

function HardwareSlider({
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
    <label className="kf-slider-row">
      <div className="kf-slider-head">
        <span className="kf-field-label">{label}</span>
        <span className="kf-slider-val tabular">{readout}</span>
      </div>
      <input
        type="range"
        className="kf-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          background: `linear-gradient(to right, var(--ink) 0%, var(--ink) ${pct}%, var(--hairline-strong) ${pct}%, var(--hairline-strong) 100%)`,
          outline: focused ? '2px solid var(--ink)' : undefined,
          outlineOffset: focused ? 3 : undefined,
        }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

export function SettingsModal({ open, values, onChange, onClose }: SettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [listeningLane, setListeningLane] = useState<number | null>(null);
  const [bindError, setBindError] = useState<string | null>(null);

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
      if (e.code === 'Escape') {
        setListeningLane(null);
        return;
      }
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
      <div className="kf-modal-head">
        <div className="kf-modal-head-copy">
          <h2 id="settings-modal-title" className="kf-modal-title">Settings &amp; Calibration</h2>
          <span className="kf-modal-sub">Input · Playfield · Timing</span>
        </div>
        <button type="button" className="kf-btn kf-btn--sm kf-btn--ghost" onClick={onClose} aria-label="Close Settings">
          <X size={15} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>

      <div className="kf-modal-body">
        <div className="kf-field-grid-2" style={{ gap: 18 }}>
          <div className="kf-field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="kf-field-label">4K Keybinds</span>
              <button
                type="button"
                className="kf-btn kf-btn--sm"
                data-testid="reset-dfjk"
                onClick={() => {
                  onChange({ keybinds: [...DEFAULT_KEYS] });
                  setBindError(null);
                  setListeningLane(null);
                }}
              >
                Reset DFJK
              </button>
            </div>
            <div className="kf-keybind-row">
              {values.keybinds.map((code, i) => (
                <button
                  key={i}
                  type="button"
                  className="kf-keybind-slot"
                  data-listening={listeningLane === i}
                  aria-label={`Lane ${i + 1} keybind (${keyCodeToLabel(code)})`}
                  onClick={() => { setBindError(null); setListeningLane(listeningLane === i ? null : i); }}
                >
                  <span className="tabular" style={{ fontSize: 10, color: 'var(--ink-3)' }}>L{i + 1}</span>
                  <strong className="tabular" style={{ fontSize: 16 }}>
                    {listeningLane === i ? '...' : keyCodeToLabel(code)}
                  </strong>
                </button>
              ))}
            </div>
            {bindError && <div className="kf-error" role="alert">{bindError}</div>}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, justifyContent: 'center' }}>
            <div className="kf-field">
              <span className="kf-field-label">Scroll Direction</span>
              <div className="kf-seg kf-seg--full" role="group" aria-label="Scroll direction">
                <button
                  type="button"
                  aria-pressed={values.downscroll}
                  className="kf-seg-item"
                  onClick={() => onChange({ downscroll: true })}
                >
                  Downscroll
                </button>
                <button
                  type="button"
                  aria-pressed={!values.downscroll}
                  className="kf-seg-item"
                  onClick={() => onChange({ downscroll: false })}
                >
                  Upscroll
                </button>
              </div>
            </div>

            <div className="kf-field">
              <span className="kf-field-label">Reduce Motion</span>
              <div className="kf-seg kf-seg--full" role="group" aria-label="Reduce motion">
                <button
                  type="button"
                  aria-pressed={!values.reduceMotion}
                  className="kf-seg-item"
                  onClick={() => onChange({ reduceMotion: false })}
                >
                  Off
                </button>
                <button
                  type="button"
                  aria-pressed={values.reduceMotion}
                  className="kf-seg-item"
                  onClick={() => onChange({ reduceMotion: true })}
                >
                  On
                </button>
              </div>
            </div>
          </div>
        </div>

        <hr className="kf-divider" />

        <div className="kf-field-grid-2" style={{ gap: '14px 20px' }}>
          <HardwareSlider label="Scroll Speed" readout={`${values.scrollSpeed}`} min={10} max={40} step={1} value={values.scrollSpeed} onChange={(scrollSpeed) => onChange({ scrollSpeed })} />
          <HardwareSlider label="Audio Offset" readout={`${values.audioOffsetMs >= 0 ? `+${values.audioOffsetMs}` : values.audioOffsetMs} ms`} min={-150} max={150} step={1} value={values.audioOffsetMs} onChange={(audioOffsetMs) => onChange({ audioOffsetMs })} />
          <HardwareSlider label="Lane Cover" readout={`${values.laneCoverPct}%`} min={0} max={50} step={5} value={values.laneCoverPct} onChange={(laneCoverPct) => onChange({ laneCoverPct })} />
          <HardwareSlider label="Background Dim" readout={`${values.bgDimPct}%`} min={20} max={100} step={5} value={values.bgDimPct} onChange={(bgDimPct) => onChange({ bgDimPct })} />
          <HardwareSlider label="Master Volume" readout={`${Math.round(values.masterVolume * 100)}%`} min={0} max={1} step={0.05} value={values.masterVolume} onChange={(masterVolume) => onChange({ masterVolume })} />
          <HardwareSlider label="Music Volume" readout={`${Math.round(values.musicVolume * 100)}%`} min={0} max={1} step={0.05} value={values.musicVolume} onChange={(musicVolume) => onChange({ musicVolume })} />
          <HardwareSlider label="Hitsound Volume" readout={`${Math.round(values.hitsoundVolume * 100)}%`} min={0} max={1} step={0.05} value={values.hitsoundVolume} onChange={(hitsoundVolume) => onChange({ hitsoundVolume })} />
        </div>

        <OffsetWizard currentOffsetMs={values.audioOffsetMs} onApplyOffset={(audioOffsetMs) => onChange({ audioOffsetMs })} />
      </div>

      <div className="kf-modal-foot">
        <button type="button" className="kf-btn-primary" onClick={onClose}>Done</button>
      </div>
    </dialog>
  );
}
