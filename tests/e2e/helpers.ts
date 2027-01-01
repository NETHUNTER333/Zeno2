import { Page } from '@playwright/test';

/**
 * Enters guest mode by ticking the 18+ age checkbox and clicking "Continue as Guest"
 */
export async function enterGuestMode(page: Page) {
  try {
    const ageCheckbox = page.locator('[data-testid="guest-age-checkbox"], input[type="checkbox"]').first();
    if (await ageCheckbox.isVisible().catch(() => false)) {
      await ageCheckbox.check({ force: true });
      const guestBtn = page.locator('[data-testid="guest-continue-btn"], button:has-text("Continue as Guest")').first();
      if (await guestBtn.isVisible().catch(() => false)) {
        await guestBtn.click({ force: true });
        await page.waitForTimeout(500);
      }
    }
  } catch {}

  // Dismiss the voice-language onboarding sheet if it auto-opened after sign-in.
  try {
    const onboarding = page.locator('[data-testid="voice-onboarding"]');
    await onboarding.waitFor({ state: 'visible', timeout: 1500 }).catch(() => {});
    if (await onboarding.isVisible().catch(() => false)) {
      const skip = page.locator('[data-testid="voice-onboarding-skip"]');
      if (await skip.isVisible().catch(() => false)) {
        await skip.click({ force: true });
      } else {
        const close = page.locator('[data-testid="voice-onboarding-close"]');
        if (await close.isVisible().catch(() => false)) {
          await close.click({ force: true });
        }
      }
      await onboarding.waitFor({ state: 'hidden', timeout: 2000 }).catch(() => {});
    }
  } catch {}
}
