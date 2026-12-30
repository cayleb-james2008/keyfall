import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { HitsoundPackId, KeyStyle, NoteShape, SkinConfig, StageLayoutStyle } from '../types/skin';
import { SkinPreviewCanvas } from './SkinPreviewCanvas';
import { PACK_LABELS, SkinLibraryGrid } from './SkinLibraryGrid';
import { importOskFile } from '../api/client';

interface SkinForgeModalProps {
  open: boolean;
  skins: SkinConfig[];
  activeSkinId: string;
  reduceMotion: boolean;
  extractFromImage: (file: File, name: string, shape: NoteShape, pack: HitsoundPackId) => Promise<SkinConfig>;
  onSelectSkin: (skinId: string) => void;
  onAddSkin: (skin: SkinConfig) => void;
  onClose: () => void;
}

type SkinTab = 'library' | 'builder';

const SHAPES: ReadonlyArray<{ id: NoteShape; short: string; label: string }> = [
  { id: 'diamond', short: 'Diamond', label: 'Diamond' },
  { id: 'orb', short: 'Circle', label: 'Circle' },
];

const KEY_STYLES: ReadonlyArray<{ id: KeyStyle; label: string }> = [
  { id: 'faceted-gem', label: 'Faceted Gem' },
  { id: 'chevron-kite', label: 'Chevron Kite' },
  { id: 'hollow-prism', label: 'Hollow Prism' },
  { id: 'glass-orb', label: 'Glass Orb' },
  { id: 'vinyl-disc', label: 'Vinyl Disc' },
  { id: 'neon-ring', label: 'Neon Ring' },
];

const LAYOUT_STYLES: ReadonlyArray<{ id: StageLayoutStyle; label: string }> = [
  { id: 'monolith-center', label: 'Monolith Center' },
  { id: 'arcade-cab', label: 'Arcade Cab' },
  { id: 'minimal-glass', label: 'Minimal Glass' },
  { id: 'split-deck', label: 'Split Deck' },
  { id: 'cinema-widescreen', label: 'Cinema Wide' },
];

const PACKS: ReadonlyArray<HitsoundPackId> = ['soft-thock', 'crisp-click', 'mech-switch', 'arcade-synth', 'taiko-wood'];

export function SkinForgeModal({
  open,
  skins,
  activeSkinId,
  reduceMotion,
  extractFromImage,
  onSelectSkin,
  onAddSkin,
  onClose,
}: SkinForgeModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [tab, setTab] = useState<SkinTab>('library');
  const [name, setName] = useState('Custom Reference Skin');
  const [shape, setShape] = useState<NoteShape>('diamond');
  const [keyStyle, setKeyStyle] = useState<KeyStyle>('faceted-gem');
  const [layoutStyle, setLayoutStyle] = useState<StageLayoutStyle>('monolith-center');
  const [pack, setPack] = useState<HitsoundPackId>('soft-thock');
  const [draftSkin, setDraftSkin] = useState<SkinConfig | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [oskName, setOskName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const activeSkin = skins.find((s) => s.id === activeSkinId) ?? skins[0];
  const builtInCount = skins.filter((s) => s.builtIn).length;
  const inBuilder = tab === 'builder';
  const previewColors = draftSkin?.colors ?? activeSkin.colors;
  const previewShape = inBuilder || draftSkin ? shape : activeSkin.shape;
  const previewPack = inBuilder || draftSkin ? pack : activeSkin.hitsoundPack;

  const handleSelectLibrarySkin = (skin: SkinConfig) => {
    setDraftSkin(null);
    setError(null);
    onSelectSkin(skin.id);
    setShape(skin.shape === 'orb' ? 'orb' : 'diamond');
    if (skin.keyStyle) setKeyStyle(skin.keyStyle);
    if (skin.layoutStyle) setLayoutStyle(skin.layoutStyle);
    setPack(skin.hitsoundPack);
  };

  const handleImageFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      setDraftSkin(await extractFromImage(file, name.trim() || 'Custom Skin', shape, pack));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract palette from image.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportOsk = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setBusy(true);
    setOskName(file.name);
    try {
      const imported = await importOskFile(file);
      const merged: SkinConfig = {
        ...activeSkin,
        ...imported,
        id: imported.id || `osk-${Date.now()}`,
        name: imported.name || file.name.replace(/\.osk$/i, ''),
        builtIn: false,
      };
      onAddSkin(merged);
      onSelectSkin(merged.id);
      setDraftSkin(null);
      setTab('library');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import .osk archive.');
    } finally {
      setBusy(false);
    }
  };

  const applyDraft = () => {
    if (!draftSkin) return;
    const finalized: SkinConfig = {
      ...draftSkin, name: name.trim() || draftSkin.name, shape, keyStyle, layoutStyle, hitsoundPack: pack,
    };
    onAddSkin(finalized);
    onSelectSkin(finalized.id);
    setDraftSkin(null);
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="kf-dialog kf-dialog--skin"
      aria-labelledby="skin-forge-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
    >
      <div className="kf-modal-head">
        <div className="kf-modal-head-copy">
          <h2 id="skin-forge-title" className="kf-modal-title">Skin Library</h2>
          <span className="kf-modal-sub">{builtInCount} Built-in Skins · Custom Builder</span>
        </div>
        <button type="button" className="kf-btn kf-btn--sm kf-btn--ghost" onClick={onClose} aria-label="Close Skin Library">
          <X size={15} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>

      <div className="kf-modal-body">
        <div className="kf-skin-tabs" role="tablist" aria-label="Skin studio tabs">
          <button
            type="button" role="tab" className="kf-seg-item" data-testid="skin-tab-library"
            aria-selected={tab === 'library'} onClick={() => { setTab('library'); setError(null); }}
          >
            Skin Library
          </button>
          <button
            type="button" role="tab" className="kf-seg-item" data-testid="skin-tab-builder"
            aria-selected={tab === 'builder'} onClick={() => { setTab('builder'); setError(null); }}
          >
            Custom Builder
          </button>
        </div>

        <div className="kf-skin-grid">
          <div className="kf-skin-left">
            {tab === 'library' ? (
              <SkinLibraryGrid
                skins={skins}
                activeSkinId={activeSkinId}
                hasDraft={Boolean(draftSkin)}
                onSelectSkin={handleSelectLibrarySkin}
              />
            ) : (
              <div className="kf-skin-builder">
                <div
                  className="kf-dropzone"
                  data-active={dragActive}
                  onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => { e.preventDefault(); setDragActive(false); void handleImageFiles(e.dataTransfer.files); }}
                >
                  <input
                    type="file" accept="image/*" aria-label="Upload reference image for skin palette"
                    className="kf-dropzone-input"
                    onFocus={() => setDragActive(true)} onBlur={() => setDragActive(false)}
                    onChange={(e) => void handleImageFiles(e.target.files)}
                  />
                  <strong className="kf-dropzone-title">
                    {busy ? 'Extracting OKLCH palette...' : 'Drop reference image or click to browse'}
                  </strong>
                  <span className="kf-dropzone-sub tabular">Local contrast-locked 4K + Std extraction</span>
                </div>

                <div className="kf-field-grid-2">
                  <label className="kf-field">
                    <span className="kf-field-label">Style Name</span>
                    <input type="text" className="kf-input" value={name} onChange={(e) => setName(e.target.value)} />
                  </label>

                  <div className="kf-field">
                    <span className="kf-field-label">Note Shape</span>
                    <div className="kf-seg kf-seg--full kf-seg--tall" role="group" aria-label="Note shape">
                      {SHAPES.map((s) => (
                        <button
                          key={s.id} type="button" aria-label={s.label} aria-pressed={shape === s.id}
                          className="kf-seg-item kf-seg-item--compact" onClick={() => setShape(s.id)}
                        >
                          {s.short}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="kf-field">
                    <span className="kf-field-label">Key Style</span>
                    <select className="kf-select" value={keyStyle} onChange={(e) => setKeyStyle(e.target.value as KeyStyle)}>
                      {KEY_STYLES.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                    </select>
                  </label>

                  <label className="kf-field">
                    <span className="kf-field-label">Stage Layout</span>
                    <select className="kf-select" value={layoutStyle} onChange={(e) => setLayoutStyle(e.target.value as StageLayoutStyle)}>
                      {LAYOUT_STYLES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                    </select>
                  </label>

                  <label className="kf-field">
                    <span className="kf-field-label">Hitsound Pack</span>
                    <select className="kf-select" value={pack} onChange={(e) => setPack(e.target.value as HitsoundPackId)}>
                      {PACKS.map((p) => <option key={p} value={p}>{PACK_LABELS[p]}</option>)}
                    </select>
                  </label>

                  <div className="kf-field">
                    <span className="kf-field-label">Import .osk Pack</span>
                    <label className="kf-btn kf-file-btn">
                      <span className="kf-file-label">{oskName ?? 'Select .osk'}</span>
                      <input type="file" className="sr-only" accept=".osk,application/zip" onChange={(e) => void handleImportOsk(e.target.files?.[0] ?? null)} />
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="kf-skin-right">
            <div className="kf-skin-preview-head">
              <span className="kf-field-label">Live Preview</span>
              <span className={draftSkin ? 'kf-badge kf-badge--accent' : 'kf-badge'}>
                {draftSkin ? 'Draft' : activeSkin.name}
              </span>
            </div>
            <SkinPreviewCanvas colors={previewColors} shape={previewShape} hitsoundPack={previewPack} reduceMotion={reduceMotion} />
            {draftSkin ? (
              <div className="kf-badge kf-badge--accent" role="status" style={{ alignSelf: 'flex-start' }}>
                Unsaved reference palette ready
              </div>
            ) : (
              <p className="kf-skin-desc">{activeSkin.description}</p>
            )}
          </div>
        </div>

        {error && <div className="kf-error" role="alert">{error}</div>}
      </div>

      <div className="kf-modal-foot">
        <button type="button" className="kf-btn" onClick={onClose}>Close</button>
        {draftSkin && (
          <button type="button" className="kf-btn-primary" disabled={busy} onClick={applyDraft}>
            Apply Custom Skin
          </button>
        )}
      </div>
    </dialog>
  );
}
