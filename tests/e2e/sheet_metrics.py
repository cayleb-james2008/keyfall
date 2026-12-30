#!/usr/bin/env python3
"""Compose 6-frame 3x2 contact sheet and compute spatial stddev & inter-frame MAD."""
import json
import os
import sys
import numpy as np
from PIL import Image, ImageDraw

def main() -> None:
    if len(sys.argv) < 4:
        sys.exit("Usage: sheet_metrics.py <seq_dir> <out_sheet.png> <label>")
    seq_dir, out_sheet, label = sys.argv[1], sys.argv[2], sys.argv[3]
    frame_paths = sorted(
        os.path.join(seq_dir, f) for f in os.listdir(seq_dir) if f.endswith(".png")
    )
    if len(frame_paths) < 2:
        sys.exit(f"Need >=2 frames in {seq_dir}")

    imgs = [Image.open(p).convert("RGB") for p in frame_paths]
    arrs = [np.asarray(im, dtype=np.float32) for im in imgs]

    # Spatial luminance standard deviation across frames
    stddevs = []
    for a in arrs:
        lum = 0.2126 * a[:, :, 0] + 0.7152 * a[:, :, 1] + 0.0722 * a[:, :, 2]
        stddevs.append(float(np.std(lum)))

    # Consecutive inter-frame Mean Absolute Difference (0..255 scale)
    mads = [float(np.mean(np.abs(arrs[i + 1] - arrs[i]))) for i in range(len(arrs) - 1)]

    # Center stage ROI (middle 44% width) MAD so static rails don't dilute motion signal
    h, w, _ = arrs[0].shape
    x0, x1 = int(w * 0.24), int(w * 0.76)
    roi_mads = [
        float(np.mean(np.abs(arrs[i + 1][:, x0:x1, :] - arrs[i][:, x0:x1, :])))
        for i in range(len(arrs) - 1)
    ]

    # Build 3x2 tiled contact sheet (each tile 640x360 -> 1920x720)
    tile_w, tile_h = 640, 360
    sheet = Image.new("RGB", (tile_w * 3, tile_h * 2), (0, 0, 0))
    draw = ImageDraw.Draw(sheet)
    for idx, im in enumerate(imgs[:6]):
        resized = im.resize((tile_w, tile_h), Image.Resampling.LANCZOS)
        gx, gy = (idx % 3) * tile_w, (idx // 3) * tile_h
        sheet.paste(resized, (gx, gy))
        draw.rectangle([gx, gy, gx + 108, gy + 20], fill=(0, 0, 0))
        draw.text((gx + 6, gy + 4), f"{label} #{idx + 1}", fill=(244, 244, 242))
        draw.rectangle([gx, gy, gx + tile_w - 1, gy + tile_h - 1], outline=(42, 46, 52), width=1)

    sheet.save(out_sheet, optimize=True)
    result = {
        "label": label,
        "sheet": out_sheet,
        "frames": len(arrs),
        "stddev": round(float(np.mean(stddevs)), 3),
        "mad": round(float(np.mean(mads)), 3),
        "maxMad": round(float(np.max(mads)), 3),
        "centerRoiMad": round(float(np.mean(roi_mads)), 3),
    }
    print(json.dumps(result))

if __name__ == "__main__":
    main()
