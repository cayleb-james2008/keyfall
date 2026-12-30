import { useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Pause, Play, RotateCcw, X } from 'lucide-react';
import {
  FOUR_KEY_LORE,
  LORE_TABLETS,
  SOVEREIGN_EPITHET,
  SOVEREIGN_TITLE,
  getUnlockedTabletIds,
} from '../lore/sovereignLore';
import { SOVEREIGN_ASSETS } from '../lore/sovereignSpeech';
import { SovereignHologram } from './SovereignHologram';

export interface SovereignCodexModalProps {
  open: boolean;
  onClose: () => void;
  bestScores: Record<string, { grade: string; score: number }>;
  currentEra: number;
  reduceMotion?: boolean;
}

const ROMAN_ERAS = ['I', 'II', 'III', 'IV', 'V'];

export function SovereignCodexModal({ open, onClose, bestScores, currentEra, reduceMotion = false }: SovereignCodexModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [selectedId, setSelectedId] = useState<string>(LORE_TABLETS[0].id);
  const [reciteChars, setReciteChars] = useState(0);
  const [holoPaused, setHoloPaused] = useState(false);
  const [replayNonce, setReplayNonce] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const stats = useMemo(() => {
    const entries = Object.values(bestScores);
    const totalCleared = entries.length;
    const unbrokenVows = entries.filter((e) => e.grade === 'S' || e.grade === 'SS' || e.grade === 'SS+' || e.grade === 'X').length;
    const hasSs = entries.some((e) => e.grade === 'SS' || e.grade === 'SS+' || e.grade === 'X');
    return {
      totalCleared,
      unbrokenVows,
      hasFcOrS: unbrokenVows > 0,
      hasSs,
      era: currentEra,
    };
  }, [bestScores, currentEra]);

  const unlockedIds = useMemo(() => getUnlockedTabletIds(stats), [stats]);
  const activeTablet = LORE_TABLETS.find((t) => t.id === selectedId) ?? LORE_TABLETS[0];
  const activeLocked = !unlockedIds.has(activeTablet.id);
  const eraLabel = ROMAN_ERAS[Math.max(0, Math.min(ROMAN_ERAS.length - 1, currentEra - 1))] ?? String(currentEra);
  const reciteText = activeLocked ? `Unlock requirement: ${activeTablet.unlockHint}` : activeTablet.inscription;

  useEffect(() => {
    if (!open) return;
    if (reduceMotion) {
      setReciteChars(reciteText.length);
      return;
    }
    setReciteChars(0);
    let idx = 0;
    const id = window.setInterval(() => {
      idx += 1;
      setReciteChars(idx);
      if (idx >= reciteText.length) window.clearInterval(id);
    }, 22);
    return () => window.clearInterval(id);
  }, [open, activeTablet.id, reciteText, reduceMotion, replayNonce]);

  const isReciting = open && !reduceMotion && !holoPaused && reciteChars < reciteText.length;
  const shownInscription = reduceMotion ? reciteText : reciteText.slice(0, reciteChars);

  return (
    <dialog
      ref={dialogRef}
      className="kf-dialog kf-codex-dialog"
      data-testid="sovereign-codex"
      aria-labelledby="sovereign-codex-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
        <div
          className="kf-codex-dialog__plate kf-codex-dialog__plate--holo"
          style={{ backgroundImage: `linear-gradient(180deg, rgba(7,8,12,0.42), rgba(7,8,12,0.88)), url(${SOVEREIGN_ASSETS.throneBackdrop})` }}
        >
          {open && (
            <SovereignHologram
              size="stage"
              mood={isReciting ? 'speaking' : 'vigil'}
              speaking={isReciting}
              speakingChar={reciteText[reciteChars - 1]}
              charIndex={reciteChars}
              showPedestal
              reduceMotion={reduceMotion}
              paused={holoPaused}
            />
          )}
          <div className="kf-codex-holo-controls">
            <button
              type="button"
              className="kf-btn kf-btn--sm kf-btn--ghost"
              aria-label={holoPaused ? 'Play hologram animation' : 'Pause hologram animation'}
              onClick={() => setHoloPaused((p) => !p)}
            >
              {holoPaused ? <Play size={11} aria-hidden="true" /> : <Pause size={11} aria-hidden="true" />}
              <span>{holoPaused ? 'Play' : 'Pause'}</span>
            </button>
            <button
              type="button"
              className="kf-btn kf-btn--sm kf-btn--ghost"
              aria-label="Replay tablet recitation"
              onClick={() => { setHoloPaused(false); setReplayNonce((n) => n + 1); }}
            >
              <RotateCcw size={11} aria-hidden="true" />
              <span>Recite</span>
            </button>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h2 id="sovereign-codex-title" style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 18, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--gold)' }}>
            {SOVEREIGN_TITLE.toUpperCase()}
          </h2>
          <p style={{ margin: 0, fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--ink-2)', letterSpacing: '0.02em' }}>
            {SOVEREIGN_EPITHET}
          </p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <div className="kf-codex-dialog__tablet" style={{ padding: '8px 10px' }}>
            <div style={{ fontSize: 9, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.06em', fontFamily: 'var(--font-mono)' }}>Songs Answered</div>
            <div className="tabular" style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink)' }}>{stats.totalCleared}</div>
          </div>
          <div className="kf-codex-dialog__tablet" style={{ padding: '8px 10px' }}>
            <div style={{ fontSize: 9, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.06em', fontFamily: 'var(--font-mono)' }}>Unbroken Vows</div>
            <div className="tabular" style={{ fontSize: 16, fontWeight: 700, color: 'var(--gold)' }}>{stats.unbrokenVows}</div>
          </div>
          <div className="kf-codex-dialog__tablet" style={{ padding: '8px 10px' }}>
            <div style={{ fontSize: 9, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.06em', fontFamily: 'var(--font-mono)' }}>Sanctum Era</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--cobalt)' }}>{eraLabel}</div>
          </div>
        </div>
      </div>

      <div className="kf-codex-dialog__body">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ink-2)' }}>
            Relic Tablets · {unlockedIds.size}/{LORE_TABLETS.length} Inscribed
          </span>
          <button type="button" className="kf-btn kf-btn--sm kf-btn--ghost" onClick={onClose} aria-label="Close Sovereign Codex">
            <X size={15} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }} role="tablist" aria-label="Relic Tablets">
          {LORE_TABLETS.map((tablet) => {
            const locked = !unlockedIds.has(tablet.id);
            const selected = tablet.id === activeTablet.id;
            return (
              <button
                key={tablet.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className="kf-codex-dialog__tablet"
                data-locked={locked ? 'true' : 'false'}
                onClick={() => setSelectedId(tablet.id)}
                style={{
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  padding: '9px 10px',
                  borderColor: selected ? 'var(--gold)' : undefined,
                  color: selected ? 'var(--gold)' : 'var(--ink)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 12,
                  fontWeight: 600,
                }}
                title={locked ? tablet.unlockHint : tablet.title}
              >
                <span>{tablet.roman}</span>
                {locked && <Lock size={12} aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        <div className="kf-codex-dialog__tablet" data-locked={activeLocked ? 'true' : 'false'} role="tabpanel" style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 132 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontFamily: 'var(--font-display)', fontSize: 15, fontWeight: 600, color: activeLocked ? 'var(--ink-2)' : 'var(--ink)' }}>
              {activeTablet.roman}. {activeLocked ? 'Sealed Tablet' : activeTablet.title}
            </span>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--gold)' }}>
              {activeLocked ? 'LOCKED' : activeTablet.epithet}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: activeLocked ? 'var(--ink-2)' : 'var(--ink)' }}>
            {shownInscription}
          </p>
        </div>

        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ink-3)' }}>
            Four-Key Binding Altar
          </span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
            {FOUR_KEY_LORE.map((entry) => (
              <div key={entry.key} className="kf-codex-dialog__tablet" style={{ padding: '8px 10px', textAlign: 'center' }} title={entry.desc}>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: 'var(--gold)', letterSpacing: '0.05em' }}>
                  {entry.key} {entry.title.replace('THE ', '')}
                </div>
                <div style={{ fontSize: 10, color: 'var(--ink-3)', marginTop: 2 }}>{entry.stem}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </dialog>
  );
}
