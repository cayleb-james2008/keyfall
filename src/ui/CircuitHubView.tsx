import { useMemo, useState } from 'react';
import Decimal from 'break_eternity.js';
import { Film, Lock, RefreshCw, Sparkles, Swords } from 'lucide-react';
import type { SongSummary } from '../types/beatmap';
import { useCircuitStore } from '../incremental/circuitStore';
import {
  ASCENSION_THRESHOLD_PULSE, computeAscensionMult, computePendingCores, formatPulse, safeDecimal,
} from '../incremental/economyMath';
import { getCandidateEraSongs, resolveEraTrack } from '../incremental/rivalTracks';
import {
  ERAS, UPGRADES, UPGRADE_MAP, getNextEraDefinition, getUpgradeCost, isUpgradeMaxed,
} from '../incremental/upgrades';
import type { EraNumber, UpgradeDefinition, UpgradeId } from '../incremental/types';
import { CircuitDeckRack } from './CircuitDeckRack';
import { HexSkillCanvas, type HexCanvasNode, type HexPurchasePulse } from './HexSkillCanvas';
import { GameHudNav } from './GameHudNav';
import type { StudioView } from './TopbarCircuitPill';

export interface CircuitHubViewProps {
  songs?: readonly SongSummary[];
  reduceMotion: boolean;
  onChangeView: (view: StudioView) => void;
  onOpenCutscene: (era: EraNumber) => void;
  onChallengeRival?: (era: EraNumber, overrideSongId?: string | null) => void;
  onOpenSkinModal: () => void;
  onOpenSettingsModal: () => void;
  onOpenCodex?: () => void;
  circuitEnabled?: boolean;
  onToggleCircuit?: () => void;
}

function describeNode(node: UpgradeDefinition, lvl: number, totalPulse: string, cores: number, pending: number): string {
  if (node.isAscension) {
    if (pending > 0) {
      return `Reset Pulse & hexes for +${pending} Cores (${computeAscensionMult(cores).toFixed(2)}× → ${computeAscensionMult(cores + pending).toFixed(2)}×).`;
    }
    return `Reach ${formatPulse(ASCENSION_THRESHOLD_PULSE)} total Pulse (${formatPulse(totalPulse)} now).`;
  }
  if (node.id === 'gold_notes' && lvl > 0) return `${Math.round(lvl * 4)}% of notes turn into Gold Notes worth 5× Pulse.`;
  return lvl > 0 ? node.effectSummary(lvl) : node.shortDesc;
}

export function CircuitHubView({
  songs = [], reduceMotion, onChangeView, onOpenCutscene, onChallengeRival, onOpenSkinModal, onOpenSettingsModal, onOpenCodex, circuitEnabled = true, onToggleCircuit,
}: CircuitHubViewProps) {
  const pulse = useCircuitStore((s) => s.hz);
  const totalPulse = useCircuitStore((s) => s.totalHz);
  const cores = useCircuitStore((s) => s.cores);
  const upgrades = useCircuitStore((s) => s.upgrades);
  const currentEra = useCircuitStore((s) => s.currentEra);
  const unlockedEras = useCircuitStore((s) => s.unlockedEras);
  const isNodeRevealed = useCircuitStore((s) => s.isNodeRevealed);
  const isNodeBuyable = useCircuitStore((s) => s.isNodeBuyable);
  const buyUpgrade = useCircuitStore((s) => s.buyUpgrade);
  const unlockEra = useCircuitStore((s) => s.unlockEra);
  const ascend = useCircuitStore((s) => s.ascend);

  const [selectedId, setSelectedId] = useState<UpgradeId>('pulse_strike');
  const [hoveredId, setHoveredId] = useState<UpgradeId | null>(null);
  const [confirmAscend, setConfirmAscend] = useState(false);
  const [purchasePulse, setPurchasePulse] = useState<HexPurchasePulse | null>(null);
  const [brokenIcons, setBrokenIcons] = useState<Record<string, boolean>>({});
  const [rivalOverrideId, setRivalOverrideId] = useState<string | null>(null);

  const pendingCores = computePendingCores(totalPulse);
  const canAscend = pendingCores > 0;

  const hexNodes: HexCanvasNode[] = useMemo(
    () => UPGRADES.map((u) => {
      const lvl = upgrades[u.id] ?? 0;
      const revealed = isNodeRevealed(u.id);
      const isAsc = Boolean(u.isAscension);
      const maxed = !isAsc && isUpgradeMaxed(u.id, lvl);
      const buyable = isAsc ? revealed && canAscend : isNodeBuyable(u.id);
      const costLabel = isAsc ? (canAscend ? `+${pendingCores} CORE` : '24K') : formatPulse(getUpgradeCost(u.id, lvl));
      return {
        id: u.id, q: u.q, r: u.r, parents: u.parents, name: u.name, iconUrl: u.iconUrl, accent: u.accent,
        level: lvl, maxLevel: u.maxLevel, revealed, buyable, maxed, costLabel, isAscend: isAsc,
      };
    }),
    [upgrades, pulse, totalPulse, canAscend, pendingCores, isNodeRevealed, isNodeBuyable],
  );

  const activeDef = UPGRADE_MAP[hoveredId ?? selectedId] ?? UPGRADES[0];
  const activeNode = hexNodes.find((n) => n.id === activeDef.id) ?? hexNodes[0];
  const activeLvl = activeNode.level;
  const activeCost = getUpgradeCost(activeDef.id, activeLvl);
  const inspState = !activeNode.revealed ? 'locked' : activeNode.maxed ? 'maxed' : activeNode.buyable ? 'buyable' : 'owned';

  const nextEra = getNextEraDefinition(currentEra);
  const targetEra = nextEra ?? ERAS[ERAS.length - 1];
  const candidates = useMemo(() => getCandidateEraSongs(songs), [songs]);
  const boundTrack = useMemo(() => resolveEraTrack(targetEra.era, songs, rivalOverrideId), [targetEra.era, songs, rivalOverrideId]);
  const rivalCoverUrl = boundTrack?.coverUrl || targetEra.plateUrl;
  const progressPulse = Decimal.max(safeDecimal(pulse), safeDecimal(totalPulse));
  const eraPct = nextEra ? Math.max(0, Math.min(100, (progressPulse.div(Math.max(1, nextEra.pulseRequired)).toNumber() || 0) * 100)) : 100;
  const rivalReady = !nextEra || progressPulse.gte(nextEra.pulseRequired);

  const handleInspectorBuy = () => {
    if (activeDef.isAscension) {
      if (!canAscend) return;
      if (!confirmAscend) { setConfirmAscend(true); return; }
      if (ascend() > 0) {
        setPurchasePulse((p) => ({ id: 'ascend_core', level: 1, seq: (p?.seq ?? 0) + 1 }));
        setSelectedId('pulse_strike');
      }
      setConfirmAscend(false);
      return;
    }
    if (activeNode.buyable && buyUpgrade(activeDef.id)) {
      setPurchasePulse((p) => ({ id: activeDef.id, level: activeLvl + 1, seq: (p?.seq ?? 0) + 1 }));
    }
  };

  const handleSwapRivalTrack = () => {
    if (candidates.length <= 1) return;
    const curIdx = candidates.findIndex((s) => s.id === boundTrack?.song.id);
    const next = candidates[(curIdx + 1) % candidates.length];
    if (next) setRivalOverrideId(next.id);
  };

  const handleChallenge = () => {
    if (onChallengeRival) { onChallengeRival(targetEra.era, boundTrack?.song.id ?? null); return; }
    if (nextEra) unlockEra(nextEra.era);
    onOpenCutscene(targetEra.era);
  };

  return (
    <div className="kf-circuit-shell" data-testid="circuit-hub">
      <GameHudNav
        activeView="circuit"
        onChangeView={onChangeView}
        onOpenSkinModal={onOpenSkinModal}
        onOpenSettingsModal={onOpenSettingsModal}
        onOpenCodex={onOpenCodex}
        circuitEnabled={circuitEnabled}
        onToggleCircuit={onToggleCircuit}
      />

      <main className="kf-circuit-stage">
        <HexSkillCanvas
          nodes={hexNodes} selectedId={selectedId} hoveredId={hoveredId}
          reduceMotion={reduceMotion} purchasePulse={purchasePulse}
          onSelectNode={(id) => { setSelectedId(id); setConfirmAscend(false); }}
          onHoverNode={setHoveredId} onBuyNode={buyUpgrade}
        />

        <aside className="kf-hex-inspector" data-state={inspState} data-testid="hex-inspector" aria-label="Hex node inspector">
          <div className="kf-insp-head">
            <div className="kf-insp-icon">
              {!brokenIcons[activeDef.id] ? (
                <img src={activeDef.iconUrl} alt="" onError={() => setBrokenIcons((prev) => ({ ...prev, [activeDef.id]: true }))} />
              ) : (
                <Sparkles size={15} style={{ color: activeDef.accent }} aria-hidden="true" />
              )}
            </div>
            <div className="kf-insp-meta">
              <div className="kf-insp-title-row">
                <span className="kf-insp-name">{activeDef.name}</span>
                <span className="kf-insp-lv tabular" data-maxed={activeNode.maxed}>
                  {activeDef.isAscension ? `${cores} Core${cores === 1 ? '' : 's'}` : activeNode.maxed ? 'MAX' : `Lv ${activeLvl}/${activeDef.maxLevel}`}
                </span>
              </div>
            </div>
          </div>

          <p className="kf-insp-desc">{describeNode(activeDef, activeLvl, totalPulse, cores, pendingCores)}</p>

          <div className="kf-insp-actions">
            {activeDef.isAscension ? (
              <>
                <button
                  type="button" className={canAscend ? 'kf-btn kf-insp-cta kf-insp-cta--gold' : 'kf-btn kf-insp-cta'}
                  data-testid="ascend-btn" disabled={!canAscend} onClick={handleInspectorBuy}
                >
                  <Sparkles size={13} aria-hidden="true" />
                  {!canAscend ? 'Need 24K Pulse' : confirmAscend ? `Confirm Ascend (+${pendingCores})` : `Ascend Core · +${pendingCores}`}
                </button>
                {confirmAscend && (
                  <button type="button" className="kf-btn kf-btn--sm kf-btn--ghost" onClick={() => setConfirmAscend(false)}>No</button>
                )}
              </>
            ) : (
              <button
                type="button" className={activeNode.buyable ? 'kf-btn kf-btn--accent kf-insp-cta' : 'kf-btn kf-insp-cta'}
                data-testid="hex-buy-btn" disabled={!activeNode.buyable} onClick={handleInspectorBuy}
              >
                {activeNode.maxed ? 'Maxed' : `Buy · ${formatPulse(activeCost)} Pulse`}
              </button>
            )}
          </div>
        </aside>

        <aside className="kf-rival-anchor" data-testid="rival-showdown-anchor" aria-label="Rival Showdown">
          <div className="kf-rival-plate">
            <div className="kf-rival-portrait-wrap">
              <img className="kf-rival-portrait" src={rivalCoverUrl} alt="" />
              <div className="kf-rival-scrim" aria-hidden="true" />
              <span className="kf-rival-tag tabular">STAGE 0{targetEra.era} · {targetEra.subtitle}</span>
              {candidates.length > 1 && (
                <button
                  type="button" className="kf-rival-swap" data-testid="rival-swap-track"
                  title="Cycle challenge track" aria-label="Cycle challenge track" onClick={handleSwapRivalTrack}
                >
                  <RefreshCw size={11} aria-hidden="true" />
                </button>
              )}
              <h2 className="kf-rival-name">{targetEra.rival}</h2>
              {boundTrack && (
                <div className="kf-rival-track-meta">
                  <span className="kf-rival-song" title={boundTrack.trackTitle}>{boundTrack.trackTitle}</span>
                  <span className="kf-rival-diff tabular">{boundTrack.diffLabel} · {boundTrack.stars.toFixed(1)}★</span>
                </div>
              )}
            </div>
            <div className="kf-rival-body">
              <div className="kf-rival-prog-row tabular">
                <span>{nextEra ? (rivalReady ? 'RIVAL READY' : 'NEXT RIVAL') : 'ALL CLEARED'}</span>
                <span>{nextEra ? `${formatPulse(progressPulse)} / ${formatPulse(nextEra.pulseRequired)} Pulse` : `${targetEra.rivalHp.toLocaleString()} HP`}</span>
              </div>
              <div className="kf-rival-track">
                <div className="kf-rival-fill" data-ready={rivalReady} style={{ width: `${eraPct.toFixed(1)}%` }} />
              </div>
              <button type="button" className="kf-btn kf-btn--accent kf-rival-cta" data-testid="challenge-rival-btn" onClick={handleChallenge}>
                <Swords size={13} aria-hidden="true" />
                {nextEra ? `CHALLENGE ${targetEra.rival}` : `REMATCH ${targetEra.rival}`}
              </button>
            </div>
          </div>

          <div className="kf-archive-pips" data-testid="cutscene-archive" aria-label="Stage Replay Archive">
            {ERAS.map((e) => {
              const unlocked = unlockedEras.includes(e.era);
              return (
                <button
                  key={e.era} type="button" className="kf-archive-pip tabular" data-testid={`archive-era-${e.era}`}
                  disabled={!unlocked} onClick={() => onOpenCutscene(e.era)}
                  title={unlocked ? `Replay Stage 0${e.era}: ${e.rival}` : `Defeat ${e.rival} to unlock`}
                >
                  {unlocked ? <><Film size={9} aria-hidden="true" /> 0{e.era}</> : <><Lock size={8} aria-hidden="true" /> 0{e.era}</>}
                </button>
              );
            })}
          </div>
        </aside>

        <CircuitDeckRack reduceMotion={reduceMotion} />
      </main>
    </div>
  );
}
