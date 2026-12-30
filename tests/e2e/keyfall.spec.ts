import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assertNoHorizontalOverflow,
  makeTestPngBuffer,
  trackErrors,
  waitForBridge,
  writeRhythmicWavBuffer,
} from './helpers';

const BASE_URL = process.env.KEYFALL_URL || 'http://127.0.0.1:18741';
const LIB_DIR = path.join(os.homedir(), '.local/share/keyfall/library');
const LANE_KEYS = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];

test.describe('Keyfall E2E Regression Suite', () => {
  test('Song Select: SoundCloud + starter wheel, SoundfieldStage 4K/Std switch, waveform scrub, Mods drawer, search & 720p/1080p layout', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForBridge(page);

    await expect(page.locator('.kf-wordmark')).toContainText('KEYFALL');
    const sleeves = page.locator('[role="option"].kf-sleeve');
    await expect(sleeves).toHaveCount(7, { timeout: 10_000 });
    await expect(page.locator('[role="option"].kf-sleeve[data-source="soundcloud"]')).toHaveCount(4);
    await expect(page.locator('[role="option"].kf-sleeve[data-source="starter"]')).toHaveCount(3);

    // SoundfieldStage morphs cleanly between 4K highway and Std constellation
    const stageHost = page.locator('[data-scene-ready="true"]');
    await expect(stageHost).toHaveAttribute('data-soundfield-mode', 'mania');
    await page.getByRole('button', { name: 'Standard', exact: true }).click();
    await expect(stageHost).toHaveAttribute('data-soundfield-mode', 'std');
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await page.locator('.kf-diff-btn').filter({ hasText: /4K/i }).first().click();
    await expect(stageHost).toHaveAttribute('data-soundfield-mode', 'mania');

    // Interactive waveform scrubber seeks via click and ArrowRight key
    const scrubber = page.locator('[data-testid="waveform-scrubber"]');
    await expect(scrubber).toBeVisible();
    const box = await scrubber.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width * 0.65, box!.y + box!.height * 0.5);
    const afterClickVal = Number(await scrubber.getAttribute('aria-valuenow'));
    expect(afterClickVal).toBeGreaterThan(20);
    await scrubber.focus();
    await page.keyboard.press('ArrowRight');
    const afterKeyVal = Number(await scrubber.getAttribute('aria-valuenow'));
    expect(afterKeyVal).toBeGreaterThanOrEqual(afterClickVal);

    // Progressive-disclosure Mods & Rate drawer toggles cleanly & shows active badge
    const modsToggle = page.locator('[data-testid="mods-drawer-toggle"]');
    await expect(page.locator('[data-testid="mods-drawer"]')).toHaveCount(0);
    await modsToggle.click();
    const drawer = page.locator('[data-testid="mods-drawer"]');
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'DT', exact: true }).click();
    await expect(modsToggle).toContainText('DT');
    await drawer.getByRole('button', { name: /Reset/i }).click();
    await expect(modsToggle).toContainText('Mods & Rate');
    await page.getByRole('button', { name: 'Close modifiers drawer' }).click();
    await expect(drawer).toHaveCount(0);

    // Search empty state renders cleanly and clears back to 7 tracks
    const searchInput = page.getByLabel('Search tracks or artists');
    await searchInput.fill('zzzz-nonexistent-track');
    await expect(page.locator('[data-testid="wheel-empty"]')).toBeVisible();
    await page.locator('[data-testid="wheel-empty"]').getByRole('button', { name: 'Clear' }).click();
    await expect(sleeves).toHaveCount(7);

    // Zero overflow at 1280x720 and 1920x1080
    await assertNoHorizontalOverflow(page);
    const topbar = await page.locator('.kf-topbar').boundingBox();
    expect(topbar).not.toBeNull();
    expect(topbar!.x + topbar!.width).toBeLessThanOrEqual(1281);

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(200);
    await assertNoHorizontalOverflow(page);

    expect(consoleErrors, `console errors: ${consoleErrors.join('\n')}`).toEqual([]);
    expect(pageErrors, `page errors: ${pageErrors.join('\n')}`).toEqual([]);
  });

  test('4K Mania gameplay with real DFJK keypresses, Pause/Resume, Pause/Retry, and Exit', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForBridge(page);

    await page.locator('[role="option"].kf-sleeve').filter({ hasText: 'Neon Horizon' }).first().click();
    await page.getByRole('button', { name: /PLAY \(Enter\)/i }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing', { timeout: 10_000 });

    const startMs = Date.now();
    let pressed = 0;
    while (Date.now() - startMs < 5500) {
      const notes = await page.evaluate(() => {
        const b = window.__GAME_BRIDGE__;
        if (!b?.getUpcomingNotes) return [];
        const st = b.getState();
        return b.getUpcomingNotes(120).map((n) => ({ lane: n.lane, deltaMs: n.timeMs - st.songTimeMs }));
      });
      for (const n of notes) {
        if (Math.abs(n.deltaMs) <= 45 && n.lane >= 0 && n.lane < 4) {
          const code = LANE_KEYS[n.lane];
          await page.keyboard.down(code);
          await page.waitForTimeout(25);
          await page.keyboard.up(code);
          pressed++;
        }
      }
      await page.waitForTimeout(20);
    }

    const activeState = await page.evaluate(() => window.__GAME_BRIDGE__!.getState());
    expect(pressed).toBeGreaterThan(0);
    const totalJudged = Object.values(activeState.judgments).reduce((a, b) => a + b, 0);
    expect(totalJudged).toBeGreaterThan(0);

    // Pause -> Resume
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume' }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing');

    // Pause -> Retry resets gameplay cleanly
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing');
    await page.waitForTimeout(250);
    const retryState = await page.evaluate(() => window.__GAME_BRIDGE__!.getState());
    expect(retryState.score).toBe(0);

    // Pause -> Exit to Song Select
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Exit to Song Select/i }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'menu');

    expect(consoleErrors, `console errors: ${consoleErrors.join('\n')}`).toEqual([]);
    expect(pageErrors, `page errors: ${pageErrors.join('\n')}`).toEqual([]);
  });

  test('osu! Standard gameplay (Auto) updates score and accuracy cleanly', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForBridge(page);

    await page.getByRole('button', { name: 'Standard', exact: true }).click();
    await page.locator('[role="option"].kf-sleeve').filter({ hasText: 'Neon Horizon' }).first().click();
    await page.locator('.kf-diff-btn').filter({ hasText: /Std/i }).first().click();
    await page.getByRole('button', { name: /Watch Auto/i }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing', { timeout: 10_000 });
    await page.waitForTimeout(4500);

    const state = await page.evaluate(() => window.__GAME_BRIDGE__!.getState());
    expect(state.mode).toBe('std');
    expect(state.score).toBeGreaterThan(0);
    expect(state.accuracy).toBeGreaterThan(0);

    expect(consoleErrors, `console errors: ${consoleErrors.join('\n')}`).toEqual([]);
    expect(pageErrors, `page errors: ${pageErrors.join('\n')}`).toEqual([]);
  });

  test('AI Map Studio validates URL, clears error on tab switch, maps uploaded audio, reaches Results Screen, and cleans up', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    const beforeSongs = new Set(fs.existsSync(LIB_DIR) ? fs.readdirSync(LIB_DIR) : []);
    const tmpDir = process.env.TMPDIR || path.join(os.homedir(), 'Work/scratch/tmp');
    fs.mkdirSync(tmpDir, { recursive: true });
    const wavPath = path.join(tmpDir, 'keyfall-e2e-tone.wav');

    try {
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await waitForBridge(page);

      await page.locator('[data-testid="nav-ai-map"]').click();
      await expect(page.getByRole('heading', { name: 'AI Map Studio' })).toBeVisible();

      await page.fill('#ai-url-input', 'not-a-valid-url');
      await page.getByRole('button', { name: 'Generate Beatmap' }).click();
      await expect(page.getByRole('alert')).toContainText(/valid YouTube or SoundCloud/i);
      await expect(page.locator('[data-testid="ai-progress"]')).toHaveCount(0);

      await page.locator('[data-testid="ai-tab-upload"]').click();
      await expect(page.getByRole('alert')).toHaveCount(0);

      fs.writeFileSync(wavPath, writeRhythmicWavBuffer(4.2));
      await page.setInputFiles('#ai-audio-file', wavPath);
      await page.locator('[data-testid="ai-mode-mania"]').click();
      await page.locator('[data-testid="ai-engine-dsp"]').click();
      await page.getByRole('button', { name: 'Generate Beatmap' }).click();
      await expect(page.locator('[data-testid="ai-jump-song"]')).toBeVisible({ timeout: 30_000 });
      await page.locator('[data-testid="ai-jump-song"]').click();

      await expect(page.locator('[role="option"].kf-sleeve').filter({ hasText: 'keyfall-e2e-tone' }).first()).toBeVisible({ timeout: 5_000 });
      await page.getByRole('button', { name: /Watch Auto/i }).click();
      await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing', { timeout: 10_000 });
      await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'results', { timeout: 12_000 });
      await expect(page.getByRole('heading', { name: /Hit-Error Scatter Timeline/i })).toBeVisible();
      await expect(page.getByRole('button', { name: /Watch Replay/i })).toBeVisible();

      expect(consoleErrors, `console errors: ${consoleErrors.join('\n')}`).toEqual([]);
      expect(pageErrors, `page errors: ${pageErrors.join('\n')}`).toEqual([]);
    } finally {
      fs.rmSync(wavPath, { force: true });
      if (fs.existsSync(LIB_DIR)) {
        for (const entry of fs.readdirSync(LIB_DIR)) {
          if (!beforeSongs.has(entry) && entry.includes('keyfall-e2e-tone')) {
            fs.rmSync(path.join(LIB_DIR, entry), { recursive: true, force: true });
          }
        }
      }
    }
  });

  test('Skin Forge extracts distinct palette from reference PNG and applies custom skin to gameplay', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForBridge(page);

    await page.locator('[data-testid="nav-skins"]').click();
    await expect(page.getByRole('heading', { name: 'Skin Forge' })).toBeVisible();

    const pngBuf = await makeTestPngBuffer([255, 110, 40]);
    await page.locator('input[aria-label="Upload reference image for skin palette"]').setInputFiles({
      name: 'vermilion-ref.png',
      mimeType: 'image/png',
      buffer: pngBuf,
    });
    await expect(page.getByText(/Unsaved reference palette ready/i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Apply Custom Skin' }).click();

    await page.getByRole('button', { name: /PLAY \(Enter\)/i }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing', { timeout: 10_000 });
    const skinId = await page.evaluate(() => window.__GAME_BRIDGE__!.getState().activeSkinId);
    expect(skinId).not.toBe('kurogane-bar');

    expect(consoleErrors, `console errors: ${consoleErrors.join('\n')}`).toEqual([]);
    expect(pageErrors, `page errors: ${pageErrors.join('\n')}`).toEqual([]);
  });

  test('Settings & symmetric 120 BPM Calibration: DFJK rebind, duplicate guard, reset, and tap pad apply', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForBridge(page);

    await page.locator('[data-testid="nav-calibrate"]').click();
    await expect(page.getByRole('heading', { name: /Settings & Calibration/i })).toBeVisible();
    await expect(page.getByText(/Stage Look/i)).toHaveCount(0);

    await page.locator('.kf-keybind-slot').first().click();
    await page.keyboard.press('KeyF');
    await expect(page.getByText(/already bound/i)).toBeVisible();
    await page.keyboard.press('KeyA');
    await expect(page.locator('.kf-keybind-slot').first()).toContainText('A');
    await page.locator('[data-testid="reset-dfjk"]').click();
    await expect(page.locator('.kf-keybind-slot').first()).toContainText('D');

    await page.getByRole('button', { name: 'Start Metronome' }).click();
    await page.waitForTimeout(470);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press(i % 2 === 0 ? 'Space' : 'KeyD');
      await page.waitForTimeout(500);
    }
    const applyBtn = page.getByRole('button', { name: /Apply Offset/i });
    await expect(applyBtn).toBeVisible();
    await applyBtn.click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();

    expect(consoleErrors, `console errors: ${consoleErrors.join('\n')}`).toEqual([]);
    expect(pageErrors, `page errors: ${pageErrors.join('\n')}`).toEqual([]);
  });
});
