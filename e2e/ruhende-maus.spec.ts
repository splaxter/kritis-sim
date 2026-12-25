import { test, expect, type Page } from '@playwright/test';

/**
 * Ein Mauszeiger, der nur daliegt, waehlt nichts aus.
 *
 * Erscheint eine Karte unter dem ruhenden Zeiger, meldet der Browser
 * `mouseenter` — und Enter traf dann die Antwort unter der Maus statt der
 * ersten. Nur ein echter Browser loest das aus; jsdom kennt keinen Zeiger.
 */
const SCHRITTE = [/NEUES SPIEL STARTEN/, /Freie Simulation/, /SIMULATION WÄHLEN/, /Der erste Tag/];

async function bis(page: Page, anzahl: number) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await expect(page.getByText(/ENTER ZUM STARTEN/)).toBeVisible();
  for (const text of SCHRITTE.slice(0, anzahl)) {
    await page.keyboard.press('Enter');
    await expect(page.getByText(text).first()).toBeVisible();
  }
}

const ORTE = [
  { name: 'Hauptmenü', schritt: 1, ziel: /LERNBEREICH/ },
  { name: 'Spielart', schritt: 2, ziel: /Zusammenhängende IT-Krimis/ },
  { name: 'Schwierigkeit', schritt: 3, ziel: /KRITIS/ },
];

for (const o of ORTE) {
  test(`${o.name}: Zeiger ruht auf einer anderen Option, Enter nimmt die markierte`, async ({ page }) => {
    await bis(page, o.schritt);
    const b = (await page.getByRole('button', { name: o.ziel }).last().boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    // Derselbe Weg noch einmal, ohne die Maus anzufassen.
    await bis(page, SCHRITTE.length);
  });
}

test('Ereigniskarte: ruhend waehlt nicht, bewegt schon', async ({ page }) => {
  await bis(page, SCHRITTE.length);
  const antwort = (n: number) => page.getByRole('button', { name: new RegExp(`^\\[${n}\\]`) });
  const markiert = /(^|\s)bg-terminal-bg-highlight/;
  const b = (await antwort(2).boundingBox())!;
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await bis(page, SCHRITTE.length);
  await page.waitForTimeout(300);
  await expect(antwort(1)).toHaveClass(markiert);
  await expect(antwort(2)).not.toHaveClass(markiert);
  await page.mouse.move(x + 4, y);
  await expect(antwort(2)).toHaveClass(markiert);
});
