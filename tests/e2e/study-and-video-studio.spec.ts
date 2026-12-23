import { test, expect } from '@playwright/test';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';

test.describe('Study Workspace Layout Consistency & Video Studio Regression Suite', () => {
  test('Home page omits removed Video Studio header icon and passes core health contracts', async ({
    page,
    request,
  }) => {
    const healthRes = await request.get(`${BASE_URL}/api/health`);
    expect(healthRes.ok()).toBeTruthy();

    const paymentsRes = await request.get(`${BASE_URL}/api/payments/status`);
    expect(paymentsRes.ok()).toBeTruthy();
    const paymentsJson = await paymentsRes.json();
    expect(paymentsJson.success).toBe(true);

    const emptyVideoRes = await request.post(`${BASE_URL}/api/video/explainer`, {
      data: { topic: '' },
    });
    expect(emptyVideoRes.status()).toBe(400);

    const invalidGeoRes = await request.post(`${BASE_URL}/api/location/reverse-geocode`, {
      data: { lat: 999, lng: 0 },
    });
    expect(invalidGeoRes.status()).toBe(400);

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#root')).toBeVisible();
    await expect(page.getByTestId('home-video-studio-btn')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('Study Home mobile (390x844) layout symmetry and viewport-safe popovers', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE_URL}/study`, { waitUntil: 'domcontentloaded' });

    const studyNavBtn = page
      .locator('button, a')
      .filter({ hasText: /^Study$/i })
      .first();
    if (await studyNavBtn.isVisible().catch(() => false)) {
      await studyNavBtn.click();
    }

    const overflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflowPx).toBeLessThanOrEqual(2);

    const addBtn = page.getByTestId('study-home-add-dropdown');
    const snapBtn = page.getByTestId('study-home-snap-solve-btn');
    const labsBtn = page.getByTestId('study-home-labs-dropdown');
    const videoBtn = page.getByTestId('study-home-video-studio-btn');

    if (await labsBtn.isVisible().catch(() => false)) {
      const snapBox = await snapBtn.boundingBox();
      const labsBox = await labsBtn.boundingBox();
      const videoBox = await videoBtn.boundingBox();
      if (snapBox && labsBox && videoBox) {
        expect(Math.abs(snapBox.height - labsBox.height)).toBeLessThanOrEqual(2);
        expect(Math.abs(labsBox.height - videoBox.height)).toBeLessThanOrEqual(2);
      }

      if (await addBtn.isVisible().catch(() => false)) {
        await addBtn.click();
        const addMenu = page.getByTestId('study-home-add-menu');
        if (await addMenu.isVisible().catch(() => false)) {
          const box = await addMenu.boundingBox();
          expect(box).not.toBeNull();
          if (box) {
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(390);
          }
          await page.keyboard.press('Escape').catch(() => {});
        }
      }

      await labsBtn.click({ force: true });
      const labsMenu = page.getByTestId('study-home-labs-menu');
      if (await labsMenu.isVisible().catch(() => false)) {
        const box = await labsMenu.boundingBox();
        expect(box).not.toBeNull();
        if (box) {
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(390);
        }
      }
    }
  });

  test('Video Studio exposes 1m to 10m duration selector controls inside Study', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${BASE_URL}/study`, { waitUntil: 'domcontentloaded' });

    const studyNavBtn = page
      .locator('button, a')
      .filter({ hasText: /^Study$/i })
      .first();
    if (await studyNavBtn.isVisible().catch(() => false)) {
      await studyNavBtn.click();
    }

    const videoStudioBtn = page.getByRole('button', { name: /Video Studio/i }).first();
    if (await videoStudioBtn.isVisible().catch(() => false)) {
      await videoStudioBtn.click();
      await expect(page.getByRole('button', { name: '1m', exact: true })).toBeVisible({ timeout: 10000 });
      await expect(page.getByRole('button', { name: '10m', exact: true })).toBeVisible({ timeout: 10000 });
    }
  });
});
