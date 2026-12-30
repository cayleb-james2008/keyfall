import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { VisualMode } from '../types/skin';
import { OffsetWizard } from './OffsetWizard';
import { DEFAULT_STD_KEYS, SettingsKeybinds } from './SettingsKeybinds';

export interface SettingsValues {
  keybinds: [string, string, string, string];
  stdKeybinds?: [string, string];
  scrollSpeed: number;
  downscroll: boolean;
  laneCoverPct: number;
  bgDimPct: number;
  audioOffsetMs: number;
  masterVolume: number;
  musicVolume: number;
  hitsoundVolume: number;
  reduceMotion: boolean;
  circuitEnabled?: boolean;
  useMapSkins?: boolean;
  visualMode?: VisualMode;
}

interface SettingsModalProps {
  open: boolean;
  values: SettingsValues;
  onChange: (patch: Partial<SettingsValues>) => void;
  onClose: () => void;
}

function approxScrollWindowMs(speed: number): number {
  return Math.round(760 / ((speed / 20) * 1.15));
}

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

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const stdKeybinds: [string, string] = values.stdKeybinds ?? DEFAULT_STD_KEYS;
  const scrollWindowMs = approxScrollWindowMs(values.scrollSpeed);

  return (
    <dialog
      ref={dialogRef}
      className="kf-dialog"
      aria-labelledby="settings-modal-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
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
        <SettingsKeybinds
          open={open}
          keybinds={values.keybinds}
          stdKeybinds={stdKeybinds}
          onChangeMania={(keybinds) => onChange({ keybinds })}
          onChangeStd={(next) => onChange({ stdKeybinds: next })}
        />

        <div className="kf-field-grid-2" style={{ gap: 18 }}>
          <div className="kf-field">
            <span className="kf-field-label">Circuit Mode</span>
            <div className="kf-seg kf-seg--full" role="group" aria-label="Circuit incremental mode">
              <button
                type="button" data-testid="setting-circuit-on"
                aria-pressed={values.circuitEnabled !== false} className="kf-seg-item"
                onClick={() => onChange({ circuitEnabled: true })}
              >
                On (Rivals)
              </button>
              <button
                type="button" data-testid="setting-circuit-off"
                aria-pressed={values.circuitEnabled === false} className="kf-seg-item"
                onClick={() => onChange({ circuitEnabled: false })}
              >
                Off (Pure)
              </button>
            </div>
          </div>

          <div className="kf-field">
            <span className="kf-field-label">Per-Map Skins</span>
            <div className="kf-seg kf-seg--full" role="group" aria-label="Per-map custom skins">
              <button
                type="button" data-testid="setting-mapskins-on"
                aria-pressed={values.useMapSkins !== false} className="kf-seg-item"
                onClick={() => onChange({ useMapSkins: true })}
              >
                Auto Per Map
              </button>
              <button
                type="button" data-testid="setting-mapskins-off"
                aria-pressed={values.useMapSkins === false} className="kf-seg-item"
                onClick={() => onChange({ useMapSkins: false })}
              >
                Global Skin
              </button>
            </div>
          </div>
        </div>

        <hr className="kf-divider" />

        <div className="kf-field-grid-2" style={{ gap: 18 }}>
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

          <div className="kf-field kf-field-span-2">
            <span className="kf-field-label">Background Visuals</span>
            <div className="kf-seg kf-seg--full" role="group" aria-label="Background visuals mode">
              {([['video', 'Video + Glow'], ['album-glow', 'Album Glow'], ['minimal', 'Minimal']] as const).map(([mode, lbl]) => (
                <button
                  key={mode} type="button" data-testid={`setting-visual-${mode}`}
                  aria-pressed={(values.visualMode ?? 'video') === mode} className="kf-seg-item"
                  onClick={() => onChange({ visualMode: mode })}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </div>

        <hr className="kf-divider" />

        <div className="kf-field-grid-2" style={{ gap: '14px 20px' }}>
          <HardwareSlider
            label="Scroll Speed"
            readout={`${values.scrollSpeed} (~${scrollWindowMs} ms)`}
            min={10}
            max={40}
            step={1}
            value={values.scrollSpeed}
            onChange={(scrollSpeed) => onChange({ scrollSpeed })}
          />
          <HardwareSlider
            label="Audio Offset"
            readout={`${values.audioOffsetMs >= 0 ? `+${values.audioOffsetMs}` : values.audioOffsetMs} ms`}
            min={-150}
            max={150}
            step={1}
            value={values.audioOffsetMs}
            onChange={(audioOffsetMs) => onChange({ audioOffsetMs })}
          />
          <HardwareSlider
            label="Lane Cover"
            readout={`${values.laneCoverPct}%`}
            min={0}
            max={50}
            step={5}
            value={values.laneCoverPct}
            onChange={(laneCoverPct) => onChange({ laneCoverPct })}
          />
          <HardwareSlider
            label="Background Dim"
            readout={`${values.bgDimPct}%`}
            min={20}
            max={100}
            step={5}
            value={values.bgDimPct}
            onChange={(bgDimPct) => onChange({ bgDimPct })}
          />
          <HardwareSlider
            label="Master Volume"
            readout={`${Math.round(values.masterVolume * 100)}%`}
            min={0}
            max={1}
            step={0.05}
            value={values.masterVolume}
            onChange={(masterVolume) => onChange({ masterVolume })}
          />
          <HardwareSlider
            label="Music Volume"
            readout={`${Math.round(values.musicVolume * 100)}%`}
            min={0}
            max={1}
            step={0.05}
            value={values.musicVolume}
            onChange={(musicVolume) => onChange({ musicVolume })}
          />
          <HardwareSlider
            label="Hitsound Volume"
            readout={`${Math.round(values.hitsoundVolume * 100)}%`}
            min={0}
            max={1}
            step={0.05}
            value={values.hitsoundVolume}
            onChange={(hitsoundVolume) => onChange({ hitsoundVolume })}
          />
        </div>

        <OffsetWizard currentOffsetMs={values.audioOffsetMs} onApplyOffset={(audioOffsetMs) => onChange({ audioOffsetMs })} />
      </div>

      <div className="kf-modal-foot">
        <button type="button" className="kf-btn-primary" onClick={onClose}>Done</button>
      </div>
    </dialog>
  );
}
