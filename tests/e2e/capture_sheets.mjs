import { chromium } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  attachTrackers,
  auditLayout,
  captureSequence,
  driveManualMania,
  findChromium,
  sampleFps,
  waitFontsAndBridge,
  writeRhythmicWav,
} from './capture_helpers.mjs';

const OUT_DIR = process.argv[2];
const BASE_URL = process.env.KEYFALL_URL || 'http://127.0.0.1:18741';
const TMP_ROOT = process.env.TMPDIR || path.join(os.homedir(), 'Work/scratch/tmp');
const LIB_DIR = path.join(os.homedir(), '.local/share/keyfall/library');

if (!OUT_DIR) {
  console.error('Usage: node capture_sheets.mjs <out-dir>');
  process.exit(1);
}
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_ROOT, { recursive: true });

(async () => {
  const report = { captures: {}, sheets: {}, fps: {}, layouts: {}, errors: {} };
  const browser = await chromium.launch({
    executablePath: findChromium(),
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--use-gl=angle',
      '--use-angle=swiftshader-webgl',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });

  // 1. Song Select: Topography (1920 + 1280), Orbit (1920), Synapse (1920) + Modals
  {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await ctx.newPage();
    const errs = attachTrackers(page);
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitFontsAndBridge(page);
    await page.waitForTimeout(1000);

    await page.locator('[data-look="topography"]').click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT_DIR, 'song_select_topography_1920.png') });
    report.layouts.topography_1920 = await auditLayout(page);
    report.sheets.topography = await captureSequence(page, OUT_DIR, TMP_ROOT, 'topography', 240);
    report.fps.topography_1920 = await sampleFps(page, 1800);

    await page.mouse.move(10, 10);
    await page.keyboard.press('2');
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT_DIR, 'song_select_orbit_1920.png') });
    report.sheets.orbit = await captureSequence(page, OUT_DIR, TMP_ROOT, 'orbit', 260);
    report.fps.orbit_1920 = await sampleFps(page, 1800);

    await page.keyboard.press('3');
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT_DIR, 'song_select_synapse_1920.png') });
    report.sheets.synapse = await captureSequence(page, OUT_DIR, TMP_ROOT, 'synapse', 240);
    report.fps.synapse_1920 = await sampleFps(page, 1800);

    await page.keyboard.press('1');
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: /\+ AI MAP/i }).click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT_DIR, 'ai_map_modal.png') });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.waitForTimeout(250);

    await page.getByRole('button', { name: /SKIN FORGE/i }).click();
    await page.waitForTimeout(650);
    await page.screenshot({ path: path.join(OUT_DIR, 'skin_forge_modal.png') });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.waitForTimeout(250);

    await page.getByRole('button', { name: /^SETTINGS$/i }).click();
    await page.waitForTimeout(350);
    await page.getByRole('button', { name: 'Start Metronome' }).click();
    await page.waitForTimeout(485);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(495 + ((i % 3) - 1) * 14);
    }
    await page.screenshot({ path: path.join(OUT_DIR, 'settings_calibration.png') });
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT_DIR, 'song_select_topography_1280.png') });
    report.layouts.topography_1280 = await auditLayout(page);

    report.errors.song_select_modals = errs;
    await ctx.close();
  }

  // 2. 4K Mania Gameplay (1920x1080)
  {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await ctx.newPage();
    const errs = attachTrackers(page);
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitFontsAndBridge(page);
    await page.locator('[role="option"].song-card').filter({ hasText: 'Neon Horizon' }).first().click();
    await page.waitForTimeout(300);
    await page.locator('.diff-pill').filter({ hasText: /Hard/i }).first().click();
    await page.getByRole('button', { name: /PLAY \(Enter\)/i }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing', { timeout: 10_000 });
    await driveManualMania(page, 4200);
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(30);
    await page.screenshot({ path: path.join(OUT_DIR, 'mania_gameplay_1920.png') });
    await page.keyboard.up('KeyD');
    report.sheets.mania_gameplay = await captureSequence(page, OUT_DIR, TMP_ROOT, 'mania_gameplay', 220);
    report.fps.mania_1920 = await sampleFps(page, 1800);
    report.captures.mania_state = await page.evaluate(() => window.__GAME_BRIDGE__?.getState());
    report.errors.mania = errs;
    await ctx.close();
  }

  // 3. osu! Standard Gameplay (1920x1080)
  {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await ctx.newPage();
    const errs = attachTrackers(page);
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitFontsAndBridge(page);
    await page.locator('[role="option"].song-card').filter({ hasText: 'Neon Horizon' }).first().click();
    await page.waitForTimeout(300);
    await page.locator('.diff-pill').filter({ hasText: /Std/i }).first().click();
    await page.getByRole('button', { name: /Watch Auto/i }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing', { timeout: 10_000 });
    await page.waitForTimeout(3200);
    await page.screenshot({ path: path.join(OUT_DIR, 'std_gameplay_1920.png') });
    report.sheets.std_gameplay = await captureSequence(page, OUT_DIR, TMP_ROOT, 'std_gameplay', 220);
    report.fps.std_1920 = await sampleFps(page, 1800);
    report.captures.std_state = await page.evaluate(() => window.__GAME_BRIDGE__?.getState());
    report.errors.std = errs;
    await ctx.close();
  }

  // 4. REAL Results Screen (1920x1080) via 4.5s pulsed synth WAV -> AI Map Studio -> Play -> Cleanup
  const beforeSongs = new Set(fs.existsSync(LIB_DIR) ? fs.readdirSync(LIB_DIR) : []);
  const wavPath = path.join(TMP_ROOT, 'kf-qa-short-pulse.wav');
  try {
    writeRhythmicWav(wavPath, 4.5);
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await ctx.newPage();
    const errs = attachTrackers(page);
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitFontsAndBridge(page);
    await page.getByRole('button', { name: /\+ AI MAP/i }).click();
    await page.locator('[data-testid="ai-tab-upload"]').click();
    await page.setInputFiles('#ai-audio-file', wavPath);
    await page.locator('[data-testid="ai-mode-mania"]').click();
    await page.locator('[data-testid="ai-engine-dsp"]').click();
    await page.getByRole('button', { name: 'Generate Beatmap' }).click();
    await page.locator('[data-testid="ai-jump-song"]').waitFor({ state: 'visible', timeout: 30_000 });
    await page.locator('[data-testid="ai-jump-song"]').click();
    await page.waitForTimeout(400);
    await page.locator('.mod-chip', { hasText: 'NF' }).click();
    await page.getByRole('button', { name: /PLAY \(Enter\)/i }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing', { timeout: 10_000 });
    await driveManualMania(page, 4800);
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'results', { timeout: 12_000 });
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(OUT_DIR, 'results_1920.png') });
    report.layouts.results_1920 = await auditLayout(page);
    report.errors.results = errs;
    await ctx.close();
  } finally {
    fs.rmSync(wavPath, { force: true });
    if (fs.existsSync(LIB_DIR)) {
      for (const entry of fs.readdirSync(LIB_DIR)) {
        if (!beforeSongs.has(entry) && entry.includes('kf-qa-short-pulse')) {
          fs.rmSync(path.join(LIB_DIR, entry), { recursive: true, force: true });
        }
      }
    }
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT_DIR, 'qa_metrics.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
})();
