import { test, expect } from '@playwright/test';

/** Die erste Story-Karte: ganz lesbar, ohne rohe Marker, nichts liegt darauf. */
for (const [width, height] of [[1280, 800], [1024, 768], [375, 667], [320, 568]]) {
  test(`Story-Text bei ${width}x${height}: nichts abgeschnitten, nichts verdeckt`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(page.getByText(/ENTER ZUM STARTEN/)).toBeVisible();
    await page.keyboard.press('Enter');
    await page.getByText('NEUES SPIEL STARTEN').click();
    await page.getByRole('button', { name: /Zusammenhängende IT-Krimis/ }).click();
    await page.getByRole('button', { name: /Die Probezeit/ }).click();
    const text = page.getByTestId('story-text');
    await expect(text).toContainText('gleich fertig');

    await expect(text).not.toContainText('**');
    await expect(text.locator('strong').first()).toHaveText('Chef Bert');

    // Kein Vorfahr schneidet ab (boundingBox saehe das nicht).
    const versteckt = await text.evaluate((el) => {
      for (let p: HTMLElement | null = el as HTMLElement; p && p !== document.body; p = p.parentElement) {
        if (/auto|scroll|hidden/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1) {
          return `${p.className}: ${p.clientHeight}/${p.scrollHeight}`;
        }
      }
      return null;
    });
    expect(versteckt).toBeNull();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    // Der Titel beginnt unter der festen Statusleiste.
    const titel = (await page.getByText('Willkommen im Team').boundingBox())!;
    expect(titel.y).toBeGreaterThan(50);

    // Ans Ende gescrollt ist die letzte Antwort frei: der oberste Knoten dort IST sie.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const frei = await page.getByRole('button', { name: /Nerdiger/ }).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [r.left + 8, (r.left + r.right) / 2, r.right - 8].every((x) =>
        el.contains(document.elementFromPoint(x, r.bottom - 6)));
    });
    expect(frei).toBe(true);
    const sound = page.getByText(/\[M\] Sound/);
    if (await sound.isVisible()) {
      const s = (await sound.boundingBox())!;
      const k = (await text.boundingBox())!;
      expect(s.x).toBeGreaterThan(k.x + k.width);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `test-results/story-${width}.png` });
  });
}
