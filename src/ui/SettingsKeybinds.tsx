import { useEffect, useState } from 'react';
import { keyCodeToLabel } from './format';

export const DEFAULT_MANIA_KEYS: [string, string, string, string] = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
export const DEFAULT_STD_KEYS: [string, string] = ['KeyW', 'KeyE'];

type ListenTarget =
  | { mode: 'mania'; index: 0 | 1 | 2 | 3 }
  | { mode: 'std'; index: 0 | 1 }
  | null;

interface SettingsKeybindsProps {
  open: boolean;
  keybinds: [string, string, string, string];
  stdKeybinds: [string, string];
  onChangeMania: (next: [string, string, string, string]) => void;
  onChangeStd: (next: [string, string]) => void;
}

export function SettingsKeybinds({
  open,
  keybinds,
  stdKeybinds,
  onChangeMania,
  onChangeStd,
}: SettingsKeybindsProps) {
  const [listening, setListening] = useState<ListenTarget>(null);
  const [bindError, setBindError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setListening(null);
      setBindError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setListening(null);
        return;
      }

      if (listening.mode === 'mania') {
        if (keybinds.some((k, idx) => idx !== listening.index && k === e.code)) {
          setBindError(`"${keyCodeToLabel(e.code)}" is already bound to another lane.`);
          return;
        }
        const next: [string, string, string, string] = [...keybinds];
        next[listening.index] = e.code;
        onChangeMania(next);
      } else {
        if (stdKeybinds.some((k, idx) => idx !== listening.index && k === e.code)) {
          setBindError(`"${keyCodeToLabel(e.code)}" is already bound to the other Standard click key.`);
          return;
        }
        const next: [string, string] = [...stdKeybinds];
        next[listening.index] = e.code;
        onChangeStd(next);
      }

      setBindError(null);
      setListening(null);
    };

    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listening, keybinds, stdKeybinds, onChangeMania, onChangeStd]);

  const toggleListen = (target: Exclude<ListenTarget, null>) => {
    setBindError(null);
    setListening((prev) =>
      prev && prev.mode === target.mode && prev.index === target.index ? null : target
    );
  };

  return (
    <div className="kf-keybind-groups">
      <div className="kf-field">
        <div className="kf-keybind-head">
          <span className="kf-field-label">4K Keybinds</span>
          <button
            type="button"
            className="kf-btn kf-btn--sm"
            data-testid="reset-dfjk"
            onClick={() => {
              onChangeMania([...DEFAULT_MANIA_KEYS]);
              setBindError(null);
              setListening(null);
            }}
          >
            Reset DFJK
          </button>
        </div>
        <div className="kf-keybind-row">
          {keybinds.map((code, i) => {
            const active = listening?.mode === 'mania' && listening.index === i;
            return (
              <button
                key={i}
                type="button"
                className="kf-keybind-slot"
                data-listening={active}
                aria-label={`Lane ${i + 1} keybind (${keyCodeToLabel(code)})`}
                onClick={() => toggleListen({ mode: 'mania', index: i as 0 | 1 | 2 | 3 })}
              >
                <span className="kf-keybind-sub tabular">L{i + 1}</span>
                <strong className="kf-keybind-key tabular">
                  {active ? '...' : keyCodeToLabel(code)}
                </strong>
              </button>
            );
          })}
        </div>
      </div>

      <div className="kf-field">
        <div className="kf-keybind-head">
          <span className="kf-field-label">osu! Standard Click Keys</span>
          <button
            type="button"
            className="kf-btn kf-btn--sm"
            data-testid="reset-std-we"
            onClick={() => {
              onChangeStd([...DEFAULT_STD_KEYS]);
              setBindError(null);
              setListening(null);
            }}
          >
            Reset W E
          </button>
        </div>
        <div className="kf-keybind-row kf-keybind-row--std">
          {stdKeybinds.map((code, i) => {
            const active = listening?.mode === 'std' && listening.index === i;
            return (
              <button
                key={i}
                type="button"
                className="kf-keybind-slot"
                data-testid={`std-keybind-${i}`}
                data-listening={active}
                aria-label={`Standard click K${i + 1} keybind (${keyCodeToLabel(code)})`}
                onClick={() => toggleListen({ mode: 'std', index: i as 0 | 1 })}
              >
                <span className="kf-keybind-sub tabular">K{i + 1}</span>
                <strong className="kf-keybind-key tabular">
                  {active ? '...' : keyCodeToLabel(code)}
                </strong>
              </button>
            );
          })}
        </div>
        <span className="kf-keybind-hint tabular">Mouse clicks remain active alongside K1 / K2</span>
      </div>

      {bindError && (
        <div className="kf-error kf-field-span-2" role="alert">
          {bindError}
        </div>
      )}
    </div>
  );
}
