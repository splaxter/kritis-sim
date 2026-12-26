import { test, expect, type Page } from '@playwright/test';

/**
 * Was als Taste auf dem Schirm steht, muss die Taste auch tun — und nur sie.
 * Im echten Browser, weil jsdom beide Ausgangsfehler nicht zeigen konnte: Enter
 * auf einem Knopf ist dort kein Klick, und xterm (das Escape verschluckte) ist
 * in den Komponententests ein Stub.
 */
async function neuesEinsteigerspiel(page: Page) {
  await page.goto('/');
  await expect(page.getByText(/ENTER ZUM STARTEN/)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('NEUES SPIEL STARTEN')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Freie Simulation')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('SIMULATION WÄHLEN')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Der erste Tag')).toBeVisible();
}
const getroffen = (page: Page) => page.getByText('ENTSCHEIDUNG GETROFFEN');

test('„Run fortsetzen" per Enter schliesst nur den Dialog', async ({ page }) => {
  await neuesEinsteigerspiel(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('s'); // darf keinen zweiten Dialog darueberlegen
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Der erste Tag')).toBeVisible();
  await expect(getroffen(page)).toHaveCount(0);
});

test('„Zum Hauptmenü" geht per Tastatur', async ({ page }) => {
  await neuesEinsteigerspiel(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByText('NEUES SPIEL STARTEN')).toBeVisible();
});

test('Speichern trifft keine Entscheidung', async ({ page }) => {
  await neuesEinsteigerspiel(page);
  await page.keyboard.press('s');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('3');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/in Slot 1 gespeichert/)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(getroffen(page)).toHaveCount(0);
  await expect(page.getByText('Der erste Tag')).toBeVisible();
});

test('Szenario: [A] oeffnet die Aufgabe, [H] gibt einen Hinweis, [ESC] bricht ab', async ({ page }) => {
  await neuesEinsteigerspiel(page);
  await page.keyboard.press('1');
  await expect(getroffen(page)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Der erste Prozess, der nicht mehr reagiert')).toBeVisible();
  await page.keyboard.press('a');
  await expect(page.getByText('[H] Hinweis (3 übrig)')).toBeVisible();
  await page.keyboard.press('h');
  await expect(page.getByText('[H] Hinweis (2 übrig)')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Der erste Prozess, der nicht mehr reagiert')).toBeVisible();
});

async function lektionImTerminal(page: Page) {
  await page.goto('/');
  await expect(page.getByText(/ENTER ZUM STARTEN/)).toBeVisible();
  await page.keyboard.press('Enter');
  await page.getByText('LERNBEREICH').first().click();
  await expect(page.getByText('Nächste empfohlene Lektion')).toBeVisible();
  await page.keyboard.press('Enter');
  await page.getByText(/Aufgabe starten/).click();
  await expect(page.locator('.xterm-helper-textarea')).toBeFocused();
}

test('[ESC] verlaesst ein unberuehrtes Terminal sofort', async ({ page }) => {
  await lektionImTerminal(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('.xterm')).toHaveCount(0);
  await expect(page.getByText(/Aufgabe starten/)).toBeVisible();
});

test('[ESC] fragt nach, sobald im Terminal etwas eingegeben wurde', async ({ page }) => {
  await lektionImTerminal(page);
  await page.keyboard.type('pw');
  await page.keyboard.press('Escape');
  const dialog = page.getByRole('dialog', { name: /Aufgabe abbrechen/ });
  await expect(dialog).toBeVisible();

  // Escape und Enter bleiben beide in der Aufgabe, und getippt wird genau dort
  // weiter, wo man war: aus „pw" und „d" wird der Befehl.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.xterm-helper-textarea')).toBeFocused();
  await page.keyboard.type('d');
  await page.keyboard.press('Enter');
  await expect(page.locator('.xterm-rows')).toContainText('$ pwd');

  // Der Knopf im Kopf fragt genauso.
  await page.getByRole('button', { name: '[ESC] Abbrechen' }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('.xterm')).toHaveCount(0);
  await expect(page.getByText(/Aufgabe starten/)).toBeVisible();

  // Der naechste Versuch beginnt wieder unberuehrt.
  await page.getByText(/Aufgabe starten/).click();
  await expect(page.locator('.xterm-helper-textarea')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.xterm')).toHaveCount(0);
});

test('[ESC] fragt auch im Windows-Level nach, sobald etwas angefasst wurde', async ({ page }) => {
  await neuesEinsteigerspiel(page);
  await page.keyboard.press('1');
  await page.keyboard.press('Enter');
  const karte = page.getByText('Der erste Prozess, der nicht mehr reagiert');
  await expect(karte).toBeVisible();
  await page.keyboard.press('a');
  const hinweise = (n: number) => page.getByText(`[H] Hinweis (${n} übrig)`);
  await expect(hinweise(3)).toBeVisible();

  // Nur gelesen (auch einen Hinweis): nichts verloren, keine Frage.
  await page.keyboard.press('h');
  await page.keyboard.press('Escape');
  await expect(karte).toBeVisible();
  await expect(hinweise(2)).toHaveCount(0);

  await page.keyboard.press('a');
  await expect(hinweise(3)).toBeVisible();
  const zeile = page.getByRole('option').first();
  await zeile.click();
  await page.keyboard.press('Escape');
  const dialog = page.getByRole('dialog', { name: /Aufgabe abbrechen/ });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('h'); // dahinter ist Ruhe
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(hinweise(3)).toBeVisible();
  await expect(zeile).toHaveAttribute('aria-selected', 'true');

  // Das Schliessen-Kreuz des Fensters fragt genauso.
  await page.getByRole('button', { name: 'Schließen' }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(karte).toBeVisible();
});

/**
 * Escape schliesst zuerst das offene Menue. Fluent sagt das mit
 * `preventDefault`, und darauf verlaesst sich der Escape-Handler in `App`.
 */
test('[ESC] in einem offenen Menü gehört dem Menü', async ({ page }) => {
  await page.goto('/?level');
  await page.getByLabel('Suche').fill('kataster');
  await page.getByRole('button', { name: /^Öffnen: / }).first().waitFor();
  const ids = await page.getByRole('button', { name: /^Öffnen: / }).evaluateAll((k) => k.map((x) => x.getAttribute('aria-label') ?? x.textContent!));
  let menue = null;
  for (const id of ids) {
    await page.goto('/?level');
    await page.getByLabel('Suche').fill('kataster');
    await page.getByRole('button', { name: id, exact: true }).click();
    await expect(page.getByText('[ESC] Abbrechen').first()).toBeVisible();
    const zeile = page.getByRole('option').first();
    if (await zeile.count()) await zeile.click();
    const knopf = page.locator('button[aria-haspopup="menu"]').first();
    if (await knopf.count()) { menue = knopf; break; }
  }
  expect(menue, 'kein Level mit Menü gefunden').not.toBeNull();
  await page.evaluate(() => window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.title = `verbraucht:${e.defaultPrevented}`;
  }));
  await menue!.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await page.title()).toBe('verbraucht:true');
});
