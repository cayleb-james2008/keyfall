import { useEffect, useRef, useState } from 'react';
import { X, Upload, Sparkles } from 'lucide-react';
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

const SHAPES: Array<{ id: NoteShape; label: string }> = [
  { id: 'bar', label: 'Bar' },
  { id: 'orb', label: 'Orb' },
  { id: 'arrow', label: 'Arrow' },
  { id: 'diamond', label: 'Diamond' },
];

const PACKS: Array<{ id: HitsoundPackId; label: string }> = [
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
  const previewShape = draftSkin ? shape : activeSkin.shape;

  const handleImageFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const created = await extractFromImage(file, name.trim() || 'Custom Skin', shape, pack);
      setDraftSkin(created);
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
    const finalized: SkinConfig = {
      ...draftSkin,
      name: name.trim() || draftSkin.name,
      shape,
      hitsoundPack: pack,
    };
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
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="modal-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sparkles size={18} color="#f59e0b" aria-hidden="true" />
          <h2 id="skin-forge-title" className="modal-title">
            Skin Forge
          </h2>
        </div>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label="Close Skin Forge">
          <X size={16} />
        </button>
      </div>

      <div className="modal-body">
        <div className="skin-forge-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="field-label">Flagship &amp; Custom Skins</div>
            <div className="skin-preset-grid">
              {skins.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="skin-card"
                  aria-pressed={!draftSkin && s.id === activeSkinId}
                  onClick={() => {
                    setDraftSkin(null);
                    onSelectSkin(s.id);
                    setShape(s.shape);
                    setPack(s.hitsoundPack);
                  }}
                >
                  <strong style={{ fontSize: 13 }}>{s.name}</strong>
                  <div className="swatch-row">
                    {s.colors.lanes.map((c, i) => (
                      <span key={i} className="swatch" style={{ background: c }} />
                    ))}
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {s.shape} · {s.hitsoundPack}
                  </span>
                </button>
              ))}
            </div>

            <div
              className="dropzone"
              data-active={dragActive}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                void handleImageFiles(e.dataTransfer.files);
              }}
            >
              <Upload size={18} style={{ marginBottom: 6, color: 'var(--accent-cyan)' }} />
              <div style={{ fontSize: 13, fontWeight: 600 }}>Create from Reference Image</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
                Drop an image to extract a high-contrast 4K palette locally.
              </div>
              <input
                type="file"
                accept="image/*"
                aria-label="Upload reference image for skin palette"
                onChange={(e) => void handleImageFiles(e.target.files)}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label className="field-group">
                <span className="field-label">Style Name</span>
                <input
                  type="text"
                  className="field-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>

              <label className="field-group">
                <span className="field-label">Note Shape</span>
                <select
                  className="field-select"
                  value={shape}
                  onChange={(e) => setShape(e.target.value as NoteShape)}
                >
                  {SHAPES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field-group">
                <span className="field-label">Hitsound Pack</span>
                <select
                  className="field-select"
                  value={pack}
                  onChange={(e) => setPack(e.target.value as HitsoundPackId)}
                >
                  {PACKS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field-group">
                <span className="field-label">Import .osk Pack</span>
                <input
                  type="file"
                  accept=".osk,application/zip"
                  onChange={(e) => void handleImportOsk(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="field-label">Live Animated Preview</div>
            <SkinPreviewCanvas
              colors={previewColors}
              shape={previewShape}
              reduceMotion={reduceMotion}
            />
            {draftSkin && (
              <div className="pill pill-amber" style={{ alignSelf: 'flex-start' }}>
                Unsaved reference palette ready
              </div>
            )}
          </div>
        </div>

        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}
      </div>

      <div className="modal-footer">
        <button type="button" onClick={onClose}>
          Close
        </button>
        {draftSkin && (
          <button type="button" className="btn-primary" disabled={busy} onClick={applyDraft}>
            Apply Custom Skin
          </button>
        )}
      </div>
    </dialog>
  );
}
