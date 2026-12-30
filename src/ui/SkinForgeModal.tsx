import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { HitsoundPackId, NoteShape, SkinConfig } from '../types/skin';
import { SkinPreviewCanvas } from './SkinPreviewCanvas';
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

const SHAPES: ReadonlyArray<{ id: NoteShape; short: string; label: string }> = [
  { id: 'bar', short: 'Bar', label: 'Bar' },
  { id: 'orb', short: 'Orb', label: 'Orb' },
  { id: 'arrow', short: 'Arr', label: 'Arrow' },
  { id: 'diamond', short: 'Dia', label: 'Diamond' },
];

const PACKS: ReadonlyArray<{ id: HitsoundPackId; label: string }> = [
  { id: 'soft-thock', label: 'Soft Thock' },
  { id: 'crisp-click', label: 'Crisp Click' },
  { id: 'mech-switch', label: 'Mech Switch' },
  { id: 'arcade-synth', label: 'Arcade Synth' },
  { id: 'taiko-wood', label: 'Taiko Wood' },
];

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
  const [name, setName] = useState('Custom Reference Skin');
  const [shape, setShape] = useState<NoteShape>('bar');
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
  const previewColors = draftSkin?.colors ?? activeSkin.colors;
  const previewShape = shape;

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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import .osk archive.');
    } finally {
      setBusy(false);
    }
  };

  const applyDraft = () => {
    if (!draftSkin) return;
    const finalized: SkinConfig = { ...draftSkin, name: name.trim() || draftSkin.name, shape, hitsoundPack: pack };
    onAddSkin(finalized);
    onSelectSkin(finalized.id);
    setDraftSkin(null);
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="kf-dialog"
      aria-labelledby="skin-forge-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
    >
      <div className="kf-modal-head">
        <div className="kf-modal-head-copy">
          <h2 id="skin-forge-title" className="kf-modal-title">Skin Forge</h2>
          <span className="kf-modal-sub">Palette &amp; Geometry Studio</span>
        </div>
        <button type="button" className="kf-btn kf-btn--sm kf-btn--ghost" onClick={onClose} aria-label="Close Skin Forge">
          <X size={15} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>

      <div className="kf-modal-body">
        <div className="kf-skin-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
            <span className="kf-field-label">Preset &amp; Custom Skins</span>
            <div className="kf-skin-presets">
              {skins.map((s) => {
                const selected = !draftSkin && s.id === activeSkinId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className="kf-skin-row"
                    aria-pressed={selected}
                    onClick={() => {
                      setDraftSkin(null);
                      onSelectSkin(s.id);
                      setShape(s.shape);
                      setPack(s.hitsoundPack);
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, width: '100%' }}>
                      <strong style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {s.name}
                      </strong>
                      {selected && <span className="kf-badge kf-badge--accent">On</span>}
                    </div>
                    <div className="kf-skin-swatches" aria-hidden="true">
                      {s.colors.lanes.map((c, i) => (
                        <span key={i} className="kf-skin-swatch" style={{ background: c }} />
                      ))}
                    </div>
                    <span className="tabular" style={{ fontSize: 10.5, color: 'var(--ink-2)', textTransform: 'uppercase' }}>
                      {s.shape} · {s.hitsoundPack}
                    </span>
                  </button>
                );
              })}
            </div>

            <div
              className="kf-dropzone"
              data-active={dragActive}
              style={{ minHeight: 82 }}
              onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => { e.preventDefault(); setDragActive(false); void handleImageFiles(e.dataTransfer.files); }}
            >
              <input
                type="file"
                accept="image/*"
                aria-label="Upload reference image for skin palette"
                style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%' }}
                onFocus={() => setDragActive(true)}
                onBlur={() => setDragActive(false)}
                onChange={(e) => void handleImageFiles(e.target.files)}
              />
              <strong style={{ pointerEvents: 'none', color: 'var(--ink)', fontSize: 12.5, fontWeight: 600 }}>
                {busy ? 'Extracting OKLCH palette...' : 'Drop reference image or click to browse'}
              </strong>
              <span className="tabular" style={{ pointerEvents: 'none', fontSize: 10.5, color: 'var(--ink-2)' }}>
                Local contrast-locked 4K extraction
              </span>
            </div>

            <div className="kf-field-grid-2" style={{ gap: 12 }}>
              <label className="kf-field">
                <span className="kf-field-label">Style Name</span>
                <input type="text" className="kf-input" value={name} onChange={(e) => setName(e.target.value)} />
              </label>

              <div className="kf-field">
                <span className="kf-field-label">Note Shape</span>
                <div className="kf-seg kf-seg--full" style={{ height: 36 }} role="group" aria-label="Note shape">
                  {SHAPES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-label={s.label}
                      aria-pressed={shape === s.id}
                      className="kf-seg-item"
                      style={{ height: '100%', padding: '0 4px', minWidth: 0 }}
                      onClick={() => setShape(s.id)}
                    >
                      {s.short}
                    </button>
                  ))}
                </div>
              </div>

              <label className="kf-field">
                <span className="kf-field-label">Hitsound Pack</span>
                <select className="kf-select" value={pack} onChange={(e) => setPack(e.target.value as HitsoundPackId)}>
                  {PACKS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </label>

              <div className="kf-field">
                <span className="kf-field-label">Import .osk Pack</span>
                <label className="kf-btn" style={{ height: 36, width: '100%', overflow: 'hidden', justifyContent: 'flex-start' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11.5 }}>
                    {oskName ?? 'Select .osk'}
                  </span>
                  <input
                    type="file"
                    className="sr-only"
                    accept=".osk,application/zip"
                    onChange={(e) => void handleImportOsk(e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span className="kf-field-label">Live 4K Preview</span>
              <span className={draftSkin ? 'kf-badge kf-badge--accent' : 'kf-badge'}>
                {draftSkin ? 'Draft' : activeSkin.name}
              </span>
            </div>
            <SkinPreviewCanvas colors={previewColors} shape={previewShape} reduceMotion={reduceMotion} />
            {draftSkin && (
              <div className="kf-badge kf-badge--accent" role="status" style={{ alignSelf: 'flex-start' }}>
                Unsaved reference palette ready
              </div>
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
