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

  // 1. Song Select (4K 1920, Std 1920, Mods Drawer, Modals, 4K 1280)
  {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await ctx.newPage();
    const errs = attachTrackers(page);
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitFontsAndBridge(page);
    await page.waitForTimeout(1100);

    // Ensure 4K Mania preview is active on a real SoundCloud track
    const maniaDiff = page.locator('.kf-diff-btn').filter({ hasText: /4K/i }).first();
    if (await maniaDiff.count()) await maniaDiff.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, 'song_select_4k_1920.png') });
    report.layouts.song_select_4k_1920 = await auditLayout(page);
    report.sheets.soundfield_4k = await captureSequence(page, OUT_DIR, TMP_ROOT, 'soundfield_4k', 240);
    report.fps.soundfield_4k_1920 = await sampleFps(page, 1800);

    // Switch to osu! Standard constellation preview
    const stdDiff = page.locator('.kf-diff-btn').filter({ hasText: /Std/i }).first();
    if (await stdDiff.count()) {
      await stdDiff.click();
    } else {
      await page.getByRole('button', { name: 'Standard', exact: true }).click();
    }
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(OUT_DIR, 'song_select_std_1920.png') });
    report.layouts.song_select_std_1920 = await auditLayout(page);
    report.sheets.soundfield_std = await captureSequence(page, OUT_DIR, TMP_ROOT, 'soundfield_std', 240);
    report.fps.soundfield_std_1920 = await sampleFps(page, 1800);

    // Return to 4K & open progressive-disclosure Mods & Rate drawer
    await page.getByRole('button', { name: 'All', exact: true }).click();
    if (await maniaDiff.count()) await maniaDiff.click();
    await page.waitForTimeout(350);
    await page.locator('[data-testid="mods-drawer-toggle"]').click();
    await page.waitForTimeout(250);
    await page.locator('[data-testid="mods-drawer"]').getByRole('button', { name: 'DT', exact: true }).click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT_DIR, 'song_select_mods_open.png') });
    await page.locator('[data-testid="mods-drawer"]').getByRole('button', { name: /Reset/i }).click();
    await page.getByRole('button', { name: 'Close modifiers drawer' }).click();
    await page.waitForTimeout(250);

    // AI Map Studio modal
    await page.locator('[data-testid="nav-ai-map"]').click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT_DIR, 'ai_map_modal.png') });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.waitForTimeout(250);

    // Skin Forge modal
    await page.locator('[data-testid="nav-skins"]').click();
    await page.waitForTimeout(650);
    await page.screenshot({ path: path.join(OUT_DIR, 'skin_forge_modal.png') });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.waitForTimeout(250);

    // Settings & 120 BPM Calibration modal
    await page.locator('[data-testid="nav-calibrate"]').click();
    await page.waitForTimeout(350);
    await page.getByRole('button', { name: 'Start Metronome' }).click();
    await page.waitForTimeout(485);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press(i % 2 === 0 ? 'Space' : 'KeyD');
      await page.waitForTimeout(495 + ((i % 3) - 1) * 14);
    }
    await page.screenshot({ path: path.join(OUT_DIR, 'settings_calibration.png') });
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.waitForTimeout(250);

    // Song Select 1280x720 responsive audit
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT_DIR, 'song_select_4k_1280.png') });
    report.layouts.song_select_4k_1280 = await auditLayout(page);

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
    await page.locator('[role="option"].kf-sleeve').filter({ hasText: 'Neon Horizon' }).first().click();
    await page.waitForTimeout(300);
    await page.locator('.kf-diff-btn').filter({ hasText: /Hard/i }).first().click();
    await page.locator('[data-testid="mods-drawer-toggle"]').click();
    await page.locator('[data-testid="mods-drawer"]').getByRole('button', { name: 'NF', exact: true }).click();
    await page.getByRole('button', { name: 'Close modifiers drawer' }).click();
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
    await page.locator('[role="option"].kf-sleeve').filter({ hasText: 'Neon Horizon' }).first().click();
    await page.waitForTimeout(300);
    await page.locator('.kf-diff-btn').filter({ hasText: /Std/i }).first().click();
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

  // 4. REAL Results Screen (1920x1080) via 4.5s pulsed WAV -> AI Map Studio -> Play -> Cleanup
  const beforeSongs = new Set(fs.existsSync(LIB_DIR) ? fs.readdirSync(LIB_DIR) : []);
  const wavPath = path.join(TMP_ROOT, 'kf-qa-short-pulse.wav');
  try {
    writeRhythmicWav(wavPath, 4.5);
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await ctx.newPage();
    const errs = attachTrackers(page);
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitFontsAndBridge(page);
    await page.locator('[data-testid="nav-ai-map"]').click();
    await page.locator('[data-testid="ai-tab-upload"]').click();
    await page.setInputFiles('#ai-audio-file', wavPath);
    await page.locator('[data-testid="ai-mode-mania"]').click();
    await page.locator('[data-testid="ai-engine-dsp"]').click();
    await page.getByRole('button', { name: 'Generate Beatmap' }).click();
    await page.locator('[data-testid="ai-jump-song"]').waitFor({ state: 'visible', timeout: 30_000 });
    await page.locator('[data-testid="ai-jump-song"]').click();
    await page.waitForTimeout(400);
    await page.locator('[data-testid="mods-drawer-toggle"]').click();
    await page.locator('[data-testid="mods-drawer"]').getByRole('button', { name: 'NF', exact: true }).click();
    await page.getByRole('button', { name: 'Close modifiers drawer' }).click();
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
