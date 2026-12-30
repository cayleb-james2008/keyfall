import { chromium } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const OUT_DIR = process.argv[2];
const BASE_URL = process.env.KEYFALL_URL || 'http://127.0.0.1:18741';

if (!OUT_DIR) {
  console.error('Usage: node capture_sheets.mjs <out-dir>');
  process.exit(1);
}
fs.mkdirSync(OUT_DIR, { recursive: true });

function findExistingChromium() {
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

function makeContactSheet(webmPath, label) {
  const mp4Path = path.join(OUT_DIR, `${label}.mp4`);
  const sheetPath = path.join(OUT_DIR, `${label}_sheet.png`);
  execSync(
    `ffmpeg -nostdin -y -i "${webmPath}" -r 24 -c:v libx264 -pix_fmt yuv420p -movflags +faststart "${mp4Path}"`,
    { stdio: 'ignore' }
  );
  execSync(
    `ffmpeg -nostdin -y -i "${mp4Path}" -vf "select='not(mod(n,max(1,round(6/1))))',scale=426:-1,tile=3x2" -frames:v 1 "${sheetPath}"`,
    { stdio: 'ignore' }
  );
  fs.rmSync(webmPath, { force: true });
  return { mp4Path, sheetPath };
}

async function recordScenario(browser, label, fn) {
  const tmpVidDir = path.join(process.env.TMPDIR || path.join(os.homedir(), 'Work/scratch/tmp'), `kf-vid-${label}`);
  fs.mkdirSync(tmpVidDir, { recursive: true });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: tmpVidDir, size: { width: 1280, height: 720 } },
  });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  let metrics = null;
  try {
    metrics = await fn(page);
    await page.waitForTimeout(400);
  } finally {
    const vid = page.video();
    await ctx.close();
    if (vid) {
      const vp = await vid.path();
      const { mp4Path, sheetPath } = makeContactSheet(vp, label);
      console.log(JSON.stringify({ label, mp4Path, sheetPath, consoleErrors, metrics }));
    }
    fs.rmSync(tmpVidDir, { recursive: true, force: true });
  }
}

async function sampleSync(page) {
  return page.evaluate(async () => {
    const deltas = [];
    let last = performance.now();
    await new Promise((resolve) => {
      const start = performance.now();
      function step(now) {
        deltas.push(now - last);
        last = now;
        if (now - start >= 3000) resolve(undefined);
        else requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
    const sorted = [...deltas].sort((a, b) => a - b);
    const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
    const avg = deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length);
    const bridge = window.__GAME_BRIDGE__?.getMetrics();
    return {
      samples: deltas.length,
      fps: Number((1000 / Math.max(1, avg)).toFixed(1)),
      p50Ms: Number(pct(0.5).toFixed(2)),
      p95Ms: Number(pct(0.95).toFixed(2)),
      p99Ms: Number(pct(0.99).toFixed(2)),
      bridge,
    };
  });
}

(async () => {
  const browser = await chromium.launch({
    executablePath: findExistingChromium(),
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--use-gl=angle',
      '--use-angle=swiftshader-webgl',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });

  await recordScenario(browser, 'song_select', async (page) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__GAME_BRIDGE__));
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(OUT_DIR, 'song_select.png') });
    const cards = page.locator('[role="option"].song-card');
    if (await cards.count() >= 3) await cards.nth(2).click();
    await page.waitForTimeout(700);
    return sampleSync(page);
  });

  await recordScenario(browser, 'mania_gameplay', async (page) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__GAME_BRIDGE__));
    await page.locator('[role="option"].song-card').filter({ hasText: 'Neon Horizon' }).first().click();
    await page.getByRole('button', { name: /Watch Auto/i }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing', { timeout: 10000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(OUT_DIR, 'mania_gameplay.png') });
    return sampleSync(page);
  });

  await recordScenario(browser, 'std_gameplay', async (page) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__GAME_BRIDGE__));
    await page.getByRole('button', { name: 'osu! Standard' }).click();
    await page.locator('[role="option"].song-card').filter({ hasText: 'Neon Horizon' }).first().click();
    await page.locator('.diff-pill').filter({ hasText: 'Std' }).first().click();
    await page.getByRole('button', { name: /Watch Auto/i }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing', { timeout: 10000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(OUT_DIR, 'std_gameplay.png') });
    return sampleSync(page);
  });

  await recordScenario(browser, 'skin_forge', async (page) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__GAME_BRIDGE__));
    await page.getByRole('button', { name: /Skin Forge/i }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, 'skin_forge.png') });
    await page.getByRole('button', { name: /Sakura/i }).first().click();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: 'Close' }).first().click();
    await page.locator('[role="option"].song-card').filter({ hasText: 'Neon Horizon' }).first().click();
    await page.getByRole('button', { name: /Watch Auto/i }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing', { timeout: 10000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(OUT_DIR, 'skin_sakura_gameplay.png') });
    return sampleSync(page);
  });

  await browser.close();
})();
