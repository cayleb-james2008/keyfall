import type { CSSProperties } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { KeyfallLogo } from './KeyfallLogo';
import { StudioNavTabs, TopbarCircuitPill, type StudioView } from './TopbarCircuitPill';

export interface GameHudNavProps {
  activeView: StudioView;
  onChangeView: (view: StudioView) => void;
  onOpenSkinModal?: () => void;
  onOpenSettingsModal?: () => void;
  onOpenCodex?: () => void;
  showLed?: boolean;
  ledStatic?: boolean;
  ledStyle?: CSSProperties;
  ledTitle?: string;
  previewMuted?: boolean;
  onTogglePreviewMute?: () => void;
  circuitEnabled?: boolean;
  onToggleCircuit?: () => void;
  compact?: boolean;
}

export function GameHudNav({
  activeView,
  onChangeView,
  onOpenSkinModal,
  onOpenSettingsModal,
  onOpenCodex,
  showLed = false,
  ledStatic = true,
  ledStyle,
  ledTitle,
  previewMuted,
  onTogglePreviewMute,
  circuitEnabled = true,
  onToggleCircuit,
  compact = false,
}: GameHudNavProps) {
  return (
    <header className="kf-hud-nav" data-compact={compact} aria-label="Game navigation">
      <div className="kf-hud-nav-cluster kf-hud-nav-cluster--left">
        <KeyfallLogo
          size={compact ? 'sm' : 'md'}
          showLed={showLed}
          ledStatic={ledStatic}
          ledStyle={ledStyle}
          ledTitle={ledTitle}
        />
        <StudioNavTabs activeView={activeView} onChangeView={onChangeView} circuitEnabled={circuitEnabled} />
      </div>

      <div className="kf-hud-nav-cluster kf-hud-nav-cluster--right">
        {circuitEnabled ? (
          <TopbarCircuitPill
            active={activeView === 'circuit'}
            onOpenCircuit={() => onChangeView('circuit')}
          />
        ) : onToggleCircuit ? (
          <button
            type="button"
            className="kf-hud-chip"
            data-testid="hud-circuit-toggle"
            onClick={onToggleCircuit}
            title="Enable Circuit incremental mode & Rival Duels"
          >
            Circuit: Off
          </button>
        ) : null}
        {onOpenCodex && (
          <button type="button" className="kf-hud-chip kf-sovereign-chip" data-testid="nav-codex" onClick={onOpenCodex} title="Open the Sovereign Codex">
            <img src="/mascot/sovereign-emblem.webp" alt="" className="kf-sovereign-chip-seal" />
            <span>Codex</span>
          </button>
        )}
        {onOpenSkinModal && (
          <button
            type="button"
            className="kf-hud-chip"
            data-testid="nav-skins"
            onClick={onOpenSkinModal}
          >
            Skins
          </button>
        )}
        {onOpenSettingsModal && (
          <button
            type="button"
            className="kf-hud-chip"
            data-testid="nav-calibrate"
            onClick={onOpenSettingsModal}
          >
            Calibrate
          </button>
        )}
        {onTogglePreviewMute && (
          <button
            type="button"
            className="kf-hud-chip kf-hud-chip--icon"
            data-testid="nav-mute"
            onClick={onTogglePreviewMute}
            aria-label={previewMuted ? 'Unmute track preview' : 'Mute track preview'}
            title={previewMuted ? 'Unmute preview' : 'Mute preview'}
          >
            {previewMuted ? (
              <VolumeX size={15} strokeWidth={1.7} aria-hidden="true" />
            ) : (
              <Volume2 size={15} strokeWidth={1.7} aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </header>
  );
}
