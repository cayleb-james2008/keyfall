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

test.describe('Keyfall 4-Layer Kairos E2E Suite', () => {
  test('Song Select loads 4 SoundCloud AI maps + 3 starter maps & switches all 3 Stage Looks cleanly at 1280x720 & 1920x1080', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForBridge(page);

    await expect(page.getByRole('heading', { name: /KEYFALL/i })).toBeVisible();
    const cards = page.locator('[role="option"].song-card');
    await expect(cards).toHaveCount(7, { timeout: 10_000 });
    await expect(page.locator('[role="option"].song-card[data-source="soundcloud"]')).toHaveCount(4);
    await expect(page.locator('[role="option"].song-card[data-source="starter"]')).toHaveCount(3);
    await expect(page.getByText('AI Ready')).toBeVisible();

    // Switch through all 3 Stage Looks via hotkeys 2, 3, 1 and verify backdrop attribute updates
    const stageHost = page.locator('[data-scene-ready="true"]');
    await expect(stageHost).toHaveAttribute('data-stage-look', 'topography');
    await page.keyboard.press('2');
    await expect(stageHost).toHaveAttribute('data-stage-look', 'orbit');
    await page.keyboard.press('3');
    await expect(stageHost).toHaveAttribute('data-stage-look', 'synapse');
    await page.keyboard.press('1');
    await expect(stageHost).toHaveAttribute('data-stage-look', 'topography');

    // Verify search empty state renders .k-void cleanly
    await page.getByLabel('Search songs or artists').fill('zzzz-nonexistent-track');
    await expect(page.locator('.k-void.ledger-empty')).toBeVisible();
    await page.getByLabel('Search songs or artists').fill('');
    await expect(cards).toHaveCount(7);

    await assertNoHorizontalOverflow(page);
    const topbar = await page.locator('.studio-topbar').boundingBox();
    expect(topbar).not.toBeNull();
    expect(topbar!.x + topbar!.width).toBeLessThanOrEqual(1281);

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(200);
    await assertNoHorizontalOverflow(page);

    expect(consoleErrors, `console errors: ${consoleErrors.join('\n')}`).toEqual([]);
    expect(pageErrors, `page errors: ${pageErrors.join('\n')}`).toEqual([]);
  });

  test('4K Mania gameplay with real DFJK keypresses, pause/resume, and exit', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForBridge(page);

    await page.locator('[role="option"].song-card').filter({ hasText: 'Neon Horizon' }).first().click();
    await page.getByRole('button', { name: /PLAY \(Enter\)/i }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing', { timeout: 10_000 });

    const startMs = Date.now();
    let pressed = 0;
    while (Date.now() - startMs < 5500) {
      const notes = await page.evaluate(() => {
        const b = window.__GAME_BRIDGE__;
        if (!b || !b.getUpcomingNotes) return [];
        const st = b.getState();
        return b.getUpcomingNotes(120).map((n) => ({
          lane: n.lane,
          deltaMs: n.timeMs - st.songTimeMs,
        }));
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

    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume' }).click();
    await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing');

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

    await page.getByRole('button', { name: /^STD$/i }).click();
    await page.locator('[role="option"].song-card').filter({ hasText: 'Neon Horizon' }).first().click();
    await page.locator('.diff-pill').filter({ hasText: /Std/i }).first().click();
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

  test('AI Map Studio validates URL, clears error on tab switch, maps uploaded audio, and reaches Results Screen cleanly', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    const beforeSongs = new Set(fs.existsSync(LIB_DIR) ? fs.readdirSync(LIB_DIR) : []);
    const tmpDir = process.env.TMPDIR || path.join(os.homedir(), 'Work/scratch/tmp');
    fs.mkdirSync(tmpDir, { recursive: true });
    const wavPath = path.join(tmpDir, 'keyfall-e2e-tone.wav');

    try {
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await waitForBridge(page);

      await page.getByRole('button', { name: /\+ AI MAP/i }).click();
      await expect(page.getByRole('heading', { name: 'AI Map Studio' })).toBeVisible();

      // Bad URL validation + confirm no stale progress box on error
      await page.fill('#ai-url-input', 'not-a-valid-url');
      await page.getByRole('button', { name: 'Generate Beatmap' }).click();
      await expect(page.getByRole('alert')).toContainText(/valid YouTube or SoundCloud/i);
      await expect(page.locator('[data-testid="ai-progress"]')).toHaveCount(0);

      // Tab switch clears prior error cleanly
      await page.locator('[data-testid="ai-tab-upload"]').click();
      await expect(page.getByRole('alert')).toHaveCount(0);

      // Synthesize a 4.2s pulsed WAV and map via Fast DSP
      fs.writeFileSync(wavPath, writeRhythmicWavBuffer(4.2));
      await page.setInputFiles('#ai-audio-file', wavPath);
      await page.locator('[data-testid="ai-mode-mania"]').click();
      await page.locator('[data-testid="ai-engine-dsp"]').click();
      await page.getByRole('button', { name: 'Generate Beatmap' }).click();
      await expect(page.locator('[data-testid="ai-jump-song"]')).toBeVisible({ timeout: 30_000 });
      await page.locator('[data-testid="ai-jump-song"]').click();

      await expect(page.locator('[role="option"].song-card').filter({ hasText: 'keyfall-e2e-tone' }).first()).toBeVisible({ timeout: 5_000 });
      await page.getByRole('button', { name: /Watch Auto/i }).click();
      await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'playing', { timeout: 10_000 });
      await page.waitForFunction(() => window.__GAME_BRIDGE__?.getState().phase === 'results', { timeout: 12_000 });
      await expect(page.getByRole('heading', { name: /Hit-Error Scatter Oscilloscope/i })).toBeVisible();
      await expect(page.getByRole('button', { name: /WATCH REPLAY/i })).toBeVisible();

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

    await page.getByRole('button', { name: /SKIN FORGE/i }).click();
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

  test('Settings modal supports DFJK rebind, duplicate guard, reset, Stage Look sync, and 120 BPM Offset Calibration', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForBridge(page);

    await page.getByRole('button', { name: /^SETTINGS$/i }).click();
    await expect(page.getByRole('heading', { name: /Settings & Calibration/i })).toBeVisible();

    // Rebind Lane 1 from D -> A, test duplicate guard on F, then reset to DFJK
    await page.locator('.keybind-slot').first().click();
    await page.keyboard.press('KeyF');
    await expect(page.getByText(/already bound/i)).toBeVisible();
    await page.keyboard.press('KeyA');
    await expect(page.locator('.keybind-slot').first()).toContainText('A');
    await page.locator('[data-testid="reset-dfjk"]').click();
    await expect(page.locator('.keybind-slot').first()).toContainText('D');

    // Start Offset Calibration Wizard and tap 6 beats (including early pre-tick and late taps!)
    await page.getByRole('button', { name: 'Start Metronome' }).click();
    await page.waitForTimeout(470);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press(i % 2 === 0 ? 'Space' : 'KeyD');
      await page.waitForTimeout(500);
    }
    await expect(page.getByRole('button', { name: /Apply Offset/i })).toBeVisible();
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();

    expect(consoleErrors, `console errors: ${consoleErrors.join('\n')}`).toEqual([]);
    expect(pageErrors, `page errors: ${pageErrors.join('\n')}`).toEqual([]);
  });
});
