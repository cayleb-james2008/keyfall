import { useEffect, useRef, useState } from 'react';
import { useCircuitStore } from '../incremental/circuitStore';
import { formatPulse } from '../incremental/economyMath';
import type { OfflineCatchupReport } from '../incremental/types';

export type StudioView = 'play' | 'edits' | 'circuit' | 'builder';

const STUDIO_TABS: ReadonlyArray<{ id: StudioView; label: string }> = [
  { id: 'play', label: 'PLAY' },
  { id: 'edits', label: 'EDITS' },
  { id: 'circuit', label: 'CIRCUIT' },
  { id: 'builder', label: 'BUILDER' },
];

export function StudioNavTabs({
  activeView, onChangeView, circuitEnabled = true,
}: {
  activeView: StudioView;
  onChangeView: (view: StudioView) => void;
  circuitEnabled?: boolean;
}) {
  const tabs = circuitEnabled ? STUDIO_TABS : STUDIO_TABS.filter((t) => t.id !== 'circuit');
  return (
    <nav className="kf-studio-tabs" aria-label="Studio workspace">
      {tabs.map((tab) => (
        <button
          key={tab.id} type="button" className="kf-studio-tab"
          data-testid={`nav-tab-${tab.id}`}
          aria-current={activeView === tab.id ? 'page' : undefined}
          onClick={() => onChangeView(tab.id)}
        >
          <span>{tab.label}</span>
        </button>
      ))}
    </nav>
  );
}

interface TopbarCircuitPillProps {
  active?: boolean;
  onOpenCircuit: () => void;
}

export function TopbarCircuitPill({ active = false, onOpenCircuit }: TopbarCircuitPillProps) {
  const pulse = useCircuitStore((s) => s.hz);
  const overdrive = useCircuitStore((s) => s.overdrive);
  const currentEra = useCircuitStore((s) => s.currentEra);
  const pulseStr = formatPulse(pulse);
  const prevStrRef = useRef(pulseStr);
  const [popKey, setPopKey] = useState(0);

  useEffect(() => {
    if (prevStrRef.current !== pulseStr) {
      prevStrRef.current = pulseStr;
      setPopKey((k) => k + 1);
    }
  }, [pulseStr]);

  return (
    <button
      type="button" className="kf-circuit-pill" data-testid="topbar-circuit-pill" data-active={active}
      onClick={onOpenCircuit}
      aria-label={`Open Circuit: ${pulseStr} Pulse, Era ${currentEra}`}
      title={`Circuit · ${pulseStr} Pulse · Era ${currentEra}`}
    >
      <span className="kf-pill-dot" data-overdrive={overdrive > 1.05} aria-hidden="true" />
      <span key={popKey} className="kf-pill-hz kf-pill-pulse tabular" data-pop={popKey > 0}>
        {pulseStr}
      </span>
      <span className="kf-pill-unit">Pulse</span>
      <span className="kf-pill-era tabular">ERA {currentEra}</span>
    </button>
  );
}

function formatOfflineTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
}

export function OfflineCatchupToast({
  report, onDismiss,
}: {
  report: OfflineCatchupReport | null;
  onDismiss: () => void;
}) {
  if (!report) return null;
  return (
    <div className="kf-offline-toast" role="status" data-testid="offline-catchup-toast">
      <div>
        <div style={{ color: 'var(--cyan)', fontWeight: 700 }}>OFFLINE PULSE +{formatPulse(report.hzEarned)}</div>
        <div style={{ color: 'var(--ink-2)', fontSize: 10.5 }}>
          Phantom Decks ran {formatOfflineTime(report.cappedSec)} while away
        </div>
      </div>
      <button type="button" className="kf-btn kf-btn--sm" onClick={onDismiss}>OK</button>
    </div>
  );
}
