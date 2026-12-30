import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LANE_KEYS = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];

export function findChromium() {
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) return process.env.PLAYWRIGHT_CHROMIUM_PATH;
  const cacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  const entries = fs.readdirSync(cacheDir).sort().reverse();
  for (const name of entries) {
    if (name.startsWith('chromium_headless_shell-')) {
      const c = path.join(cacheDir, name, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(c)) return c;
    }
  }
  for (const name of entries) {
    if (name.startsWith('chromium-')) {
      const c = path.join(cacheDir, name, 'chrome-linux64', 'chrome');
      if (fs.existsSync(c)) return c;
    }
  }
  return undefined;
}

export function attachTrackers(page) {
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().includes('favicon')) {
      httpErrors.push(`${r.status()} ${r.url()}`);
    }
  });
  return { consoleErrors, pageErrors, httpErrors };
}

export async function waitFontsAndBridge(page) {
  await page.waitForFunction(() => Boolean(window.__GAME_BRIDGE__), { timeout: 15_000 });
  await page.evaluate(async () => { await document.fonts.ready; });
}

export async function auditLayout(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const loadedFonts = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family);
    const topbar = document.querySelector('.kf-topbar')?.getBoundingClientRect();
    const hero = document.querySelector('.kf-hero-stage')?.getBoundingClientRect();
    const wheel = document.querySelector('.kf-wheel-panel')?.getBoundingClientRect();
    const cover = document.querySelector('.kf-cover-frame')?.getBoundingClientRect();
    const coverImg = document.querySelector('.kf-cover-img');
    const activeSleeve = document.querySelector('.kf-sleeve[aria-selected="true"]');
    const activeSleeveRect = activeSleeve?.getBoundingClientRect();
    const activeTransform = activeSleeve ? getComputedStyle(activeSleeve).transform : null;
    const stageHost = document.querySelector('[data-scene-ready="true"]');
    const title = document.querySelector('.kf-track-title')?.textContent?.trim() ?? null;
    const centerGap = hero && wheel ? Math.round(wheel.left - hero.right) : null;
    const activeClippedLeft = activeSleeveRect && wheel ? Math.round(activeSleeveRect.left - wheel.left) : null;
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      overflowX: doc.scrollWidth - doc.clientWidth,
      overflowY: doc.scrollHeight - doc.clientHeight,
      fonts: [...new Set(loadedFonts)],
      soundfieldMode: stageHost?.getAttribute('data-soundfield-mode') ?? null,
      selectedTitle: title,
      topbarHeight: topbar ? Math.round(topbar.height) : null,
      topbarRight: topbar ? Math.round(topbar.right) : null,
      coverSize: cover ? `${Math.round(cover.width)}x${Math.round(cover.height)}` : null,
      coverLoaded: Boolean(coverImg && coverImg.complete && coverImg.naturalWidth > 0),
      heroBottom: hero ? Math.round(hero.bottom) : null,
      wheelBottom: wheel ? Math.round(wheel.bottom) : null,
      centerGapPx: centerGap,
      activeSleeveTransform: activeTransform,
      activeSleeveInsetLeftPx: activeClippedLeft,
    };
  });
}

export async function sampleFps(page, durationMs = 1800) {
  return page.evaluate(async (dur) => {
    const deltas = [];
    let last = performance.now();
    await new Promise((resolve) => {
      const start = performance.now();
      function step(now) {
        deltas.push(now - last);
        last = now;
        if (now - start >= dur) resolve(undefined);
        else requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
    const sorted = [...deltas].sort((a, b) => a - b);
    const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
    const avg = deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length);
    return {
      samples: deltas.length,
      fps: Number((1000 / Math.max(1, avg)).toFixed(1)),
      p50Ms: Number(pct(0.5).toFixed(2)),
      p95Ms: Number(pct(0.95).toFixed(2)),
      p99Ms: Number(pct(0.99).toFixed(2)),
      bridge: window.__GAME_BRIDGE__?.getMetrics() ?? null,
    };
  }, durationMs);
}

export async function captureSequence(page, outDir, tmpRoot, name, intervalMs = 240) {
  const seqDir = path.join(tmpRoot, `kf-seq-${name}-${Date.now()}`);
  fs.mkdirSync(seqDir, { recursive: true });
  for (let i = 0; i < 6; i++) {
    await page.screenshot({ path: path.join(seqDir, `f${i}.png`) });
    if (i < 5) await page.waitForTimeout(intervalMs);
  }
  const sheetPath = path.join(outDir, `${name}_sheet.png`);
  const pyBin = path.join(os.homedir(), 'Work/scratch/keyfall-ai-venv/bin/python');
  const scriptPath = path.join(path.dirname(new URL(import.meta.url).pathname), 'sheet_metrics.py');
  const raw = execSync(`"${pyBin}" "${scriptPath}" "${seqDir}" "${sheetPath}" "${name}"`, { encoding: 'utf8' });
  fs.rmSync(seqDir, { recursive: true, force: true });
  return JSON.parse(raw.trim());
}

export async function driveManualMania(page, durationMs) {
  const t0 = Date.now();
  let hits = 0;
  while (Date.now() - t0 < durationMs) {
    const notes = await page.evaluate(() => {
      const b = window.__GAME_BRIDGE__;
      if (!b?.getUpcomingNotes) return [];
      const st = b.getState();
      return b.getUpcomingNotes(140).map((n) => ({ lane: n.lane, deltaMs: n.timeMs - st.songTimeMs }));
    });
    for (const n of notes) {
      const jitter = ((hits * 17) % 52) - 26;
      if (Math.abs(n.deltaMs - jitter) <= 32 && n.lane >= 0 && n.lane < 4) {
        const code = LANE_KEYS[n.lane];
        await page.keyboard.down(code);
        await page.waitForTimeout(26);
        await page.keyboard.up(code);
        hits++;
      }
    }
    await page.waitForTimeout(16);
  }
  return { hits };
}

export function writeRhythmicWav(outPath, durationSec = 4.5, sampleRate = 44100) {
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataSize = numSamples * 4;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  const beatDur = 0.25;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const env = Math.exp(-(t % beatDur) * 28);
    const freq = Math.floor(t / beatDur) % 2 === 0 ? 180 : 520;
    const s = Math.max(-1, Math.min(1, env * (0.72 * Math.sin(2 * Math.PI * freq * t) + 0.28 * Math.sin(2 * Math.PI * freq * 2 * t))));
    const pcm = Math.round(s * 32000);
    buf.writeInt16LE(pcm, 44 + i * 4);
    buf.writeInt16LE(pcm, 44 + i * 4 + 2);
  }
  fs.writeFileSync(outPath, buf);
}
