import { useEffect, useState, type CSSProperties } from 'react';
import { Lock, Plus, ShieldAlert, X } from 'lucide-react';
import { useCircuitStore } from '../incremental/circuitStore';
import { computeChartPassiveHzPerSec, computeMaxDeckSlots, formatPulse } from '../incremental/economyMath';
import type { ChartRecord } from '../incremental/types';

const TOTAL_SLOTS = 5;
const FALLBACK_COVER = '/starter-songs/neon-horizon/cover.jpg';
const LANE_PHASES = [
  { delay: 0, kind: 'bone' },
  { delay: -0.55, kind: 'cyan' },
  { delay: -1.1, kind: 'cyan' },
  { delay: -1.65, kind: 'bone' },
] as const;

function chartBeatSec(chart: ChartRecord): number {
  const rawBpm = (chart as ChartRecord & { bpm?: number }).bpm;
  const bpm = typeof rawBpm === 'number' && Number.isFinite(rawBpm) && rawBpm >= 45
    ? rawBpm
    : 112 + Math.min(88, chart.effectiveStars * 16);
  return Math.max(0.24, Math.min(0.85, 60 / bpm));
}

function MiniHighway({ beatSec, idle, reduceMotion, hasGold }: {
  beatSec: number; idle: boolean; reduceMotion: boolean; hasGold: boolean;
}) {
  const style = { '--deck-beat': `${beatSec.toFixed(3)}s` } as CSSProperties;
  return (
    <div className="kf-mini-hw" style={style} data-idle={idle} data-static={reduceMotion} aria-hidden="true">
      {LANE_PHASES.map((lane, i) => {
        const cls = hasGold && i === 1 ? 'kf-mini-note kf-mini-note--gold'
          : lane.kind === 'cyan' ? 'kf-mini-note kf-mini-note--cyan' : 'kf-mini-note';
        const cls2 = lane.kind === 'cyan' ? 'kf-mini-note kf-mini-note--cyan' : 'kf-mini-note';
        return (
          <div key={i} className="kf-mini-lane">
            {!idle && (
              <>
                <span className={cls} style={{ animationDelay: `${(lane.delay * beatSec).toFixed(3)}s` }} />
                <span className={cls2} style={{ animationDelay: `${((lane.delay - 1.1) * beatSec).toFixed(3)}s` }} />
              </>
            )}
          </div>
        );
      })}
      <div className="kf-mini-receptor" />
    </div>
  );
}

export function CircuitDeckRack({ reduceMotion }: { reduceMotion: boolean }) {
  const upgrades = useCircuitStore((s) => s.upgrades);
  const overdrive = useCircuitStore((s) => s.overdrive);
  const cores = useCircuitStore((s) => s.cores);
  const slottedCharts = useCircuitStore((s) => s.slottedCharts);
  const clearedCharts = useCircuitStore((s) => s.clearedCharts);
  const verifiedCustomCharts = useCircuitStore((s) => s.verifiedCustomCharts);
  const unverifiedCustomCharts = useCircuitStore((s) => s.unverifiedCustomCharts);
  const slotChart = useCircuitStore((s) => s.slotChart);
  const unslotChart = useCircuitStore((s) => s.unslotChart);
  const getEligibleCharts = useCircuitStore((s) => s.getEligibleCharts);

  const [pickerSlot, setPickerSlot] = useState<number | null>(null);
  const maxSlots = computeMaxDeckSlots(upgrades);
  const lockedCount = Math.max(0, TOTAL_SLOTS - maxSlots);
  const ctx = { upgrades, overdrive, cores };
  const verifiedByKey: Record<string, ChartRecord> = { ...clearedCharts, ...verifiedCustomCharts };
  const eligible = getEligibleCharts();
  const unverified = Object.values(unverifiedCustomCharts).sort((a, b) => b.effectiveStars - a.effectiveStars);
  const hasGold = (upgrades.gold_notes ?? 0) > 0;

  useEffect(() => {
    if (pickerSlot === null) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPickerSlot(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickerSlot]);

  return (
    <section className="kf-deck-dock" aria-label="Phantom Decks">
      {pickerSlot !== null && (
        <div className="kf-deck-popover" data-testid="deck-chart-picker" role="dialog" aria-label={`Swap Phantom Deck ${pickerSlot + 1}`}>
          <div className="kf-popover-head">
            <span className="kf-popover-title">Phantom Deck 0{pickerSlot + 1} · Select Chart</span>
            <button type="button" className="kf-btn kf-btn--sm kf-btn--ghost" onClick={() => setPickerSlot(null)}>
              <X size={13} aria-hidden="true" /> Close
            </button>
          </div>
          {eligible.length === 0 && unverified.length === 0 ? (
            <p className="kf-deck-sub" style={{ margin: 0 }}>
              Clear any song in Play, or pass a custom chart at &ge;90% accuracy in Builder to slot it here.
            </p>
          ) : (
            <div className="kf-picker-list">
              {eligible.map((chart) => {
                const isHere = slottedCharts[pickerSlot] === chart.chartKey;
                const rate = computeChartPassiveHzPerSec(chart, ctx);
                return (
                  <button
                    key={chart.chartKey} type="button" className="kf-picker-row"
                    onClick={() => { slotChart(pickerSlot, chart.chartKey); setPickerSlot(null); }}
                  >
                    <img
                      src={chart.coverUrl || FALLBACK_COVER} alt="" className="kf-picker-art"
                      onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_COVER; }}
                    />
                    <div className="kf-deck-info">
                      <span className="kf-deck-name">{chart.title}</span>
                      <span className="kf-deck-sub tabular">
                        {chart.version} · {chart.effectiveStars.toFixed(1)}★{chart.isCustom ? ' · CUSTOM ×2' : ''}
                      </span>
                    </div>
                    <span className="kf-deck-yield tabular">{isHere ? 'Active' : `+${formatPulse(rate)}/s`}</span>
                  </button>
                );
              })}
              {unverified.map((chart) => (
                <button key={chart.chartKey} type="button" className="kf-picker-row" disabled>
                  <div className="kf-deck-info">
                    <span className="kf-deck-name">{chart.title} ({chart.version})</span>
                    <span className="kf-deck-sub tabular">{chart.effectiveStars.toFixed(1)}★ · Best {chart.bestAccuracy.toFixed(1)}%</span>
                  </div>
                  <span className="kf-badge kf-badge--accent" style={{ flex: 'none' }}>
                    <ShieldAlert size={10} aria-hidden="true" /> Clear &ge;90%
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="kf-deck-strip" data-testid="circuit-deck-rack">
        {Array.from({ length: maxSlots }, (_, idx) => {
          const chartKey = slottedCharts[idx] ?? '';
          const chart = chartKey ? verifiedByKey[chartKey] : undefined;

          if (!chart) {
            return (
              <button
                key={idx} type="button" className="kf-deck-bay" data-state="empty" data-testid={`deck-slot-${idx}`}
                onClick={() => setPickerSlot(pickerSlot === idx ? null : idx)}
              >
                <MiniHighway beatSec={0.5} idle reduceMotion={reduceMotion} hasGold={false} />
                <div className="kf-deck-info">
                  <span className="kf-deck-name" style={{ color: 'var(--ink-2)' }}>Deck 0{idx + 1}</span>
                  <span className="kf-deck-sub" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Plus size={11} aria-hidden="true" /> Slot Chart
                  </span>
                </div>
              </button>
            );
          }

          const yieldPerSec = computeChartPassiveHzPerSec(chart, ctx);
          return (
            <div
              key={idx} role="button" tabIndex={0} className="kf-deck-bay" data-state="active" data-testid={`deck-slot-${idx}`}
              onClick={() => setPickerSlot(pickerSlot === idx ? null : idx)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPickerSlot(pickerSlot === idx ? null : idx); } }}
              title={`${chart.title} · Click to swap chart`}
            >
              <img
                src={chart.coverUrl || FALLBACK_COVER} alt="" className="kf-deck-art"
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_COVER; }}
              />
              <MiniHighway beatSec={chartBeatSec(chart)} idle={false} reduceMotion={reduceMotion} hasGold={hasGold} />
              <div className="kf-deck-info">
                <span className="kf-deck-name" title={chart.title}>{chart.title}</span>
                <div className="kf-deck-bot-row">
                  <span className="kf-deck-yield tabular">+{formatPulse(yieldPerSec)}/s</span>
                  {chart.isCustom && <span className="kf-deck-custom">×2</span>}
                </div>
              </div>
              <button
                type="button" className="kf-deck-clear" aria-label={`Clear Phantom Deck ${idx + 1}`} title="Clear slot"
                onClick={(e) => { e.stopPropagation(); unslotChart(idx); }}
              >
                <X size={11} aria-hidden="true" />
              </button>
            </div>
          );
        })}

        {lockedCount > 0 && (
          <div className="kf-deck-locked-pill tabular" data-testid="deck-locked-pill" title="Unlock more Phantom Deck slots on the Hex Tree">
            <Lock size={11} aria-hidden="true" />
            <span>+{lockedCount} Locked</span>
          </div>
        )}
      </div>
    </section>
  );
}
