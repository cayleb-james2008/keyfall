import { Assets, Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { hexToNumber } from './colorUtils';

export class StageBackdrop {
  public readonly container = new Container();
  private readonly dimOverlay = new Graphics();
  private sprite: Sprite | null = null;
  private coverTex: Texture | null = null;
  private currentUrl: string | undefined;
  private disposed = false;
  private width = 1280;
  private height = 720;
  private stageBgHex = '#090C12';
  private dim = 0.76;

  constructor(stageBgHex: string, dim: number, coverUrl?: string) {
    this.stageBgHex = stageBgHex;
    this.dim = dim;
    this.container.addChild(this.dimOverlay);
    if (coverUrl) void this.setCoverUrl(coverUrl);
  }

  async setCoverUrl(url?: string): Promise<void> {
    if (url === this.currentUrl) return;
    this.currentUrl = url;
    this.coverTex = null;
    if (!url) return;
    try {
      const tex = await Assets.load<Texture>(url);
      if (this.disposed || !tex || url !== this.currentUrl) return;
      this.coverTex = tex;
      this.syncTexture(null);
    } catch {
      // Dark stage background remains active when cover art fails to load.
    }
  }

  syncTexture(skinBackdrop: Texture | null): void {
    const tex = skinBackdrop ?? this.coverTex;
    if (!tex) return;
    if (!this.sprite) {
      this.sprite = new Sprite(tex);
      this.sprite.anchor.set(0.5);
      this.container.addChildAt(this.sprite, 0);
    } else if (this.sprite.texture !== tex) {
      this.sprite.texture = tex;
    }
    this.fitSprite();
  }

  private fitSprite(): void {
    if (!this.sprite) return;
    const sc = Math.max(
      this.width / Math.max(1, this.sprite.texture.width),
      this.height / Math.max(1, this.sprite.texture.height),
    );
    this.sprite.scale.set(sc);
    this.sprite.position.set(this.width / 2, this.height / 2);
  }

  resize(width: number, height: number, stageBgHex: string, dim: number): void {
    this.width = width;
    this.height = height;
    this.stageBgHex = stageBgHex;
    this.dim = dim;
    this.dimOverlay.clear();
    this.dimOverlay
      .rect(0, 0, this.width, this.height)
      .fill({ color: hexToNumber(this.stageBgHex, 0x090c12), alpha: this.dim });
    this.fitSprite();
  }

  destroy(): void {
    this.disposed = true;
    this.container.destroy({ children: true });
  }
}
