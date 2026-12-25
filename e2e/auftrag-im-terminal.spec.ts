import { test, expect } from '@playwright/test';

/** Lektion 1 ist fuer viele das erste Terminal ueberhaupt. */
for (const [width, height] of [[1280, 800], [320, 568]]) {
  test(`Lektion 1 nennt im Terminal ihren Auftrag, Tipps ohne Backticks (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(page.getByText(/ENTER ZUM STARTEN/)).toBeVisible();
    await page.keyboard.press('Enter');
    await page.getByText('LERNBEREICH').first().click();
    await page.getByText('Nächste empfohlene Lektion').click();
    await page.getByText(/Aufgabe starten/).click();
    await expect(page.locator('.xterm-rows')).toContainText('Connected to');
    await expect(page.getByText(/pwd — Finde heraus, WO du bist/)).toBeInViewport();

    await page.keyboard.type('?');
    await expect(page.locator('.xterm-rows')).toContainText('Neuling');
    await expect(page.locator('.xterm-rows')).not.toContainText('💡');
    await page.screenshot({ path: `test-results/lektion1-${width}.png` });
  });
}
