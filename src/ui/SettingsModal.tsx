import { useEffect, useRef, useState } from 'react';
import { X, RotateCcw } from 'lucide-react';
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
      onCancel={(e) => {
        e.preventDefault();
        setListeningLane(null);
        onClose();
      }}
    >
      <div className="modal-header">
        <h2 id="settings-modal-title" className="modal-title">
          Settings &amp; Calibration
        </h2>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label="Close Settings">
          <X size={16} />
        </button>
      </div>

      <div className="modal-body">
        <div className="field-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="field-label">4K Mania Keybinds (click to rebind)</span>
            <button
              type="button"
              className="btn-ghost"
              style={{ fontSize: 12 }}
              onClick={() => {
                onChange({ keybinds: [...DEFAULT_KEYS] });
                setBindError(null);
                setListeningLane(null);
              }}
            >
              <RotateCcw size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Reset to DFJK
            </button>
          </div>
          <div className="keybind-row">
            {values.keybinds.map((code, i) => (
              <button
                key={i}
                type="button"
                className="keybind-slot"
                data-listening={listeningLane === i}
                onClick={() => {
                  setBindError(null);
                  setListeningLane(listeningLane === i ? null : i);
                }}
              >
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>LANE {i + 1}</span>
                <strong className="tabular" style={{ fontSize: 16 }}>
                  {listeningLane === i ? '...' : keyCodeToLabel(code)}
                </strong>
              </button>
            ))}
          </div>
          {bindError && <div className="error-banner">{bindError}</div>}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <label className="field-group">
            <span className="field-label tabular">Scroll Speed: {values.scrollSpeed}</span>
            <input
              type="range"
              min={10}
              max={40}
              step={1}
              value={values.scrollSpeed}
              onChange={(e) => onChange({ scrollSpeed: Number(e.target.value) })}
            />
          </label>

          <label className="field-group">
            <span className="field-label tabular">Audio Offset: {values.audioOffsetMs} ms</span>
            <input
              type="range"
              min={-150}
              max={150}
              step={1}
              value={values.audioOffsetMs}
              onChange={(e) => onChange({ audioOffsetMs: Number(e.target.value) })}
            />
          </label>

          <label className="field-group">
            <span className="field-label tabular">Lane Cover: {values.laneCoverPct}%</span>
            <input
              type="range"
              min={0}
              max={50}
              step={5}
              value={values.laneCoverPct}
              onChange={(e) => onChange({ laneCoverPct: Number(e.target.value) })}
            />
          </label>

          <label className="field-group">
            <span className="field-label tabular">Background Dim: {values.bgDimPct}%</span>
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              value={values.bgDimPct}
              onChange={(e) => onChange({ bgDimPct: Number(e.target.value) })}
            />
          </label>

          <label className="field-group">
            <span className="field-label tabular">
              Master Volume: {Math.round(values.masterVolume * 100)}%
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={values.masterVolume}
              onChange={(e) => onChange({ masterVolume: Number(e.target.value) })}
            />
          </label>

          <label className="field-group">
            <span className="field-label tabular">
              Music Volume: {Math.round(values.musicVolume * 100)}%
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={values.musicVolume}
              onChange={(e) => onChange({ musicVolume: Number(e.target.value) })}
            />
          </label>

          <label className="field-group">
            <span className="field-label tabular">
              Hitsound Volume: {Math.round(values.hitsoundVolume * 100)}%
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={values.hitsoundVolume}
              onChange={(e) => onChange({ hitsoundVolume: Number(e.target.value) })}
            />
          </label>

          <div className="field-group" style={{ justifyContent: 'center', gap: 10 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={values.downscroll}
                onChange={(e) => onChange({ downscroll: e.target.checked })}
              />
              Downscroll (uncheck for Upscroll)
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={values.reduceMotion}
                onChange={(e) => onChange({ reduceMotion: e.target.checked })}
              />
              Reduce Motion (disable bursts &amp; shake)
            </label>
          </div>
        </div>

        <OffsetWizard
          currentOffsetMs={values.audioOffsetMs}
          onApplyOffset={(offsetMs) => onChange({ audioOffsetMs: offsetMs })}
        />
      </div>

      <div className="modal-footer">
        <button type="button" className="btn-primary" onClick={onClose}>
          Done
        </button>
      </div>
    </dialog>
  );
}
