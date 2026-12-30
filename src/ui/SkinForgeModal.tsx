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
  { id: 'bar', short: 'BAR', label: 'Bar' },
  { id: 'orb', short: 'ORB', label: 'Orb' },
  { id: 'arrow', short: 'ARR', label: 'Arrow' },
  { id: 'diamond', short: 'DIA', label: 'Diamond' },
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
      <div className="k-head" style={{ margin: '16px 20px 0' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <h2 id="skin-forge-title" className="modal-title">Skin Forge</h2>
          <small>PALETTE &amp; GEOMETRY STUDIO</small>
        </div>
        <button type="button" className="k-btn k-btn--sm k-btn--ghost" onClick={onClose} aria-label="Close Skin Forge">
          <X size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>

      <div className="modal-body">
        <div className="skin-forge-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
            <span className="field-label">Preset &amp; Custom Skins</span>
            <div className="skin-preset-grid">
              {skins.map((s) => {
                const selected = !draftSkin && s.id === activeSkinId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className="skin-card"
                    aria-pressed={selected}
                    onClick={() => {
                      setDraftSkin(null);
                      onSelectSkin(s.id);
                      setShape(s.shape);
                      setPack(s.hitsoundPack);
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, width: '100%' }}>
                      <strong style={{ fontSize: 12, letterSpacing: '0.04em', textTransform: 'uppercase', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {s.name}
                      </strong>
                      {selected && <span className="k-plate k-plate--sm">ON</span>}
                    </div>
                    <div className="swatch-row" style={{ width: '100%' }} aria-hidden="true">
                      {s.colors.lanes.map((c, i) => (
                        <span key={i} className="swatch" style={{ background: c }} />
                      ))}
                    </div>
                    <span className="tabular" style={{ fontSize: 10.5, color: 'var(--dim)', textTransform: 'uppercase' }}>
                      {s.shape} · {s.hitsoundPack}
                    </span>
                  </button>
                );
              })}
            </div>

            <div
              className="k-void dropzone"
              data-active={dragActive}
              style={{ position: 'relative', minHeight: 84 }}
              onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => { e.preventDefault(); setDragActive(false); void handleImageFiles(e.dataTransfer.files); }}
            >
              <input
                type="file"
                accept="image/*"
                aria-label="Upload reference image for skin palette"
                style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%' }}
                onChange={(e) => void handleImageFiles(e.target.files)}
              />
              <div className="k-void-inner" style={{ pointerEvents: 'none', display: 'flex', flexDirection: 'column', gap: 2 }}>
                <strong style={{ color: 'var(--ink)', fontSize: 11.5, letterSpacing: '0.05em' }}>
                  {busy ? 'EXTRACTING OKLCH PALETTE...' : 'DROP REFERENCE IMAGE'}
                </strong>
                <span className="tabular" style={{ fontSize: 10.5, color: 'var(--dim)' }}>
                  LOCAL CONTRAST-LOCKED 4K EXTRACTION
                </span>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
              <label className="field-group">
                <span className="field-label">Style Name</span>
                <input type="text" className="k-input" value={name} onChange={(e) => setName(e.target.value)} />
              </label>

              <div className="field-group">
                <span className="field-label">Note Shape</span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 3 }} role="group" aria-label="Note shape">
                  {SHAPES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-label={s.label}
                      aria-pressed={shape === s.id}
                      className="k-btn k-btn--sm"
                      style={{ padding: '4px 2px', minWidth: 0 }}
                      onClick={() => setShape(s.id)}
                    >
                      {s.short}
                    </button>
                  ))}
                </div>
              </div>

              <label className="field-group">
                <span className="field-label">Hitsound Pack</span>
                <select className="k-select" value={pack} onChange={(e) => setPack(e.target.value as HitsoundPackId)}>
                  {PACKS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </label>

              <div className="field-group">
                <span className="field-label">Import .osk Pack</span>
                <label className="k-btn" style={{ height: 34, width: '100%', overflow: 'hidden', justifyContent: 'flex-start' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11 }}>
                    {oskName ?? 'SELECT .OSK'}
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

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field-label">Live 4K Preview</span>
              <span className={draftSkin ? 'k-badge k-badge--ember' : 'k-badge'}>
                {draftSkin ? 'DRAFT' : activeSkin.name}
              </span>
            </div>
            <SkinPreviewCanvas colors={previewColors} shape={previewShape} reduceMotion={reduceMotion} />
            {draftSkin && (
              <div className="k-badge k-badge--ember" role="status" style={{ alignSelf: 'flex-start' }}>
                Unsaved reference palette ready
              </div>
            )}
          </div>
        </div>

        {error && <div className="error-banner" role="alert">{error}</div>}
      </div>

      <div className="modal-footer">
        <button type="button" className="k-btn" onClick={onClose}>Close</button>
        {draftSkin && (
          <button type="button" className="k-plate" disabled={busy} onClick={applyDraft}>
            Apply Custom Skin
          </button>
        )}
      </div>
    </dialog>
  );
}
