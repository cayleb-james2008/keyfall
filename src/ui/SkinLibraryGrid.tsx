import { useMemo, useState } from 'react';
import type { HitsoundPackId, NoteShape, SkinConfig } from '../types/skin';

export type SkinFilterId = 'all' | NoteShape | 'art';

interface SkinLibraryGridProps {
  skins: readonly SkinConfig[];
  activeSkinId: string;
  hasDraft: boolean;
  onSelectSkin: (skin: SkinConfig) => void;
}

const FILTERS: ReadonlyArray<{ id: SkinFilterId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'bar', label: 'Bars' },
  { id: 'orb', label: 'Orbs' },
  { id: 'arrow', label: 'Arrows' },
  { id: 'diamond', label: 'Diamonds' },
  { id: 'art', label: 'Art Packs' },
];

const SHAPE_LABELS: Record<NoteShape, string> = {
  bar: 'Bar',
  orb: 'Orb',
  arrow: 'Arrow',
  diamond: 'Diamond',
};

export const PACK_LABELS: Record<HitsoundPackId, string> = {
  'soft-thock': 'Soft Thock',
  'crisp-click': 'Crisp Click',
  'mech-switch': 'Mech Switch',
  'arcade-synth': 'Arcade Synth',
  'taiko-wood': 'Taiko Wood',
};

export function hasCustomArt(skin: SkinConfig): boolean {
  const a = skin.assets;
  return Boolean(
    a.receptorSprite ||
      a.hitCircleSprite ||
      a.cursorSprite ||
      (a.noteSprites && Object.values(a.noteSprites).some(Boolean))
  );
}

export function SkinLibraryGrid({
  skins,
  activeSkinId,
  hasDraft,
  onSelectSkin,
}: SkinLibraryGridProps) {
  const [filter, setFilter] = useState<SkinFilterId>('all');

  const counts = useMemo(() => {
    const c: Record<SkinFilterId, number> = {
      all: skins.length,
      bar: 0,
      orb: 0,
      arrow: 0,
      diamond: 0,
      art: 0,
    };
    for (const s of skins) {
      c[s.shape] += 1;
      if (hasCustomArt(s)) c.art += 1;
    }
    return c;
  }, [skins]);

  const filtered = useMemo(() => {
    if (filter === 'all') return skins;
    if (filter === 'art') return skins.filter(hasCustomArt);
    return skins.filter((s) => s.shape === filter);
  }, [skins, filter]);

  return (
    <div className="kf-skin-library">
      <div className="kf-skin-filters" role="group" aria-label="Filter skins by style">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className="kf-filter-pill"
            data-testid={`skin-filter-${f.id}`}
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
          >
            <span>{f.label}</span>
            <span className="kf-filter-count tabular">{counts[f.id]}</span>
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="kf-skin-empty">
          <span>No skins match this filter yet.</span>
          <button type="button" className="kf-btn kf-btn--sm" onClick={() => setFilter('all')}>
            Show All
          </button>
        </div>
      ) : (
        <div className="kf-skin-presets" role="list" aria-label="Available skins">
          {filtered.map((s) => {
            const selected = !hasDraft && s.id === activeSkinId;
            const art = hasCustomArt(s);
            return (
              <button
                key={s.id}
                type="button"
                role="listitem"
                className="kf-skin-row"
                data-testid={`skin-card-${s.id}`}
                aria-pressed={selected}
                onClick={() => onSelectSkin(s)}
              >
                <div className="kf-skin-card-head">
                  <strong className="kf-skin-card-name">{s.name}</strong>
                  {selected && <span className="kf-badge kf-badge--accent kf-badge--xs">On</span>}
                </div>

                <div className="kf-skin-swatches" aria-hidden="true">
                  {s.colors.lanes.map((c, i) => (
                    <span
                      key={i}
                      className="kf-skin-swatch"
                      style={{
                        background: c,
                        borderColor: s.colors.laneAccents[i] ?? 'rgba(244,242,237,0.18)',
                      }}
                    />
                  ))}
                </div>

                <div className="kf-skin-badges">
                  <span className="kf-skin-tag">{SHAPE_LABELS[s.shape]}</span>
                  {art && <span className="kf-skin-tag kf-skin-tag--art">Art</span>}
                  {!s.builtIn && <span className="kf-skin-tag kf-skin-tag--custom">Custom</span>}
                  <span className="kf-skin-tag kf-skin-tag--pack">{PACK_LABELS[s.hitsoundPack]}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
