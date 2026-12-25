import { test, expect, type Page } from '@playwright/test';

/**
 * Kein lesbar gemeinter Text unter 4,5:1.
 *
 * `green-muted` war #006600 (2,4:1 auf Dunkelgrau) und stand an rund 90
 * Stellen; der Story-Modus hatte dasselbe Dunkel als halbtransparentes Gruen.
 * Gemessen wird der berechnete Stil samt Transparenz. Im Story-Modus liegt ein
 * Bild dahinter; dort wird mit WEISS gerechnet, dem hellsten Bild, das kommen
 * kann. „Kapitel 1" stand frei auf dem Bild und fiel bei Schwarz nicht auf.
 */
async function schwacheTexte(page: Page, ueberBild: boolean) {
  // Uebergaenge abwarten, sonst wird eine halbe Einblendung gemessen.
  await page.waitForTimeout(400);
  return page.evaluate((ueberBild) => {
    type F = [number, number, number, number];
    const farbe = (s: string): F => {
      const n = (s.match(/[\d.]+/g) ?? []).map(Number);
      return [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0, n[3] ?? 1];
    };
    const ueber = (o: F, u: F): F => [0, 1, 2].map((i) => o[i] * o[3] + u[i] * (1 - o[3])).concat(1) as F;
    const lum = (c: F) => {
      const [r, g, b] = c.slice(0, 3).map((v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    // Liegt ein Dialog offen, zaehlt nur er: dahinter wird nicht gelesen.
    const wurzel = document.querySelector('[role="dialog"]') ?? document.body;
    const treffer: string[] = [];
    let geprueft = 0;
    for (const n of wurzel.querySelectorAll<HTMLElement>('*')) {
      const text = [...n.childNodes].filter((k) => k.nodeType === 3).map((k) => k.textContent).join('').trim();
      if (!/[\p{L}\d]/u.test(text)) continue;
      if (n.closest('[aria-hidden="true"], :disabled, .xterm, script, style')) continue;
      if (!n.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const kette: F[] = [];
      for (let p: HTMLElement | null = n; p; p = p.parentElement) {
        // body und Seitenrahmen liegen HINTER dem Bild.
        if (ueberBild && (p === document.body || p === document.documentElement)) break;
        kette.push(farbe(getComputedStyle(p).backgroundColor));
      }
      const grund = kette.reduceRight<F>((u, o) => ueber(o, u), ueberBild ? [255, 255, 255, 1] : [0, 0, 0, 1]);
      const a = lum(ueber(farbe(getComputedStyle(n).color), grund)), b = lum(grund);
      const k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      geprueft++;
      // Ein Dialog ohne deckenden Grund laesst den Text dahinter durchscheinen.
      if (wurzel !== document.body) {
        let deckend = false;
        for (let p: HTMLElement | null = n; p && p !== wurzel; p = p.parentElement) {
          deckend ||= farbe(getComputedStyle(p).backgroundColor)[3] === 1;
        }
        if (!deckend) treffer.push(`durchscheinend „${text.slice(0, 40)}"`);
      }
      if (k < 4.5) treffer.push(`${k.toFixed(1)}:1 „${text.slice(0, 40)}"`);
    }
    return { geprueft, treffer };
  }, ueberBild);
}

test('Alle Texte auf den Hauptbildschirmen sind lesbar', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const pruefe = async (name: string, ueberBild = false) => {
    const { geprueft, treffer } = await schwacheTexte(page, ueberBild);
    expect.soft(geprueft, `${name}: nichts gemessen`).toBeGreaterThan(2);
    expect.soft(treffer, name).toEqual([]);
  };
  const klick = (name: RegExp) => page.getByRole('button', { name }).first().click();

  await page.goto('/');
  await expect(page.getByText(/ENTER ZUM STARTEN/)).toBeVisible();
  await pruefe('Titelbild');
  await page.keyboard.press('Enter');
  await expect(page.getByText('NEUES SPIEL STARTEN')).toBeVisible();
  await pruefe('Hauptmenü');
  await klick(/NEUES SPIEL STARTEN/);
  await expect(page.getByText('Freie Simulation')).toBeVisible();
  await pruefe('Spielart');
  await klick(/Zusammenhängende IT-Krimis/);
  await expect(page.getByRole('button', { name: /Die Probezeit/ })).toBeVisible();
  await pruefe('Kampagnen');
  await klick(/Die Probezeit/);
  await expect(page.getByTestId('story-text')).toContainText('gleich fertig');
  await pruefe('Story-Karte', true);
  await page.keyboard.press('1');
  await expect(page.getByText(/AUSWIRKUNGEN/i).first()).toBeVisible();
  await pruefe('Story-Ergebnis', true);

  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await page.keyboard.press('Enter');
  await klick(/LERNBEREICH/);
  await expect(page.getByText('Nächste empfohlene Lektion')).toBeVisible();
  await pruefe('Lernbereich');

  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await page.keyboard.press('Enter');
  await klick(/NEUES SPIEL STARTEN/);
  await klick(/Freie Simulation/);
  await expect(page.getByText('SIMULATION WÄHLEN')).toBeVisible();
  await pruefe('Simulation');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Der erste Tag')).toBeVisible();
  await pruefe('Ereigniskarte');
  await page.keyboard.press('s');
  await expect(page.getByRole('dialog')).toBeVisible();
  await pruefe('Speichern');
  await page.keyboard.press('Escape');
  await page.keyboard.press('1');
  await expect(page.getByText('ENTSCHEIDUNG GETROFFEN')).toBeVisible();
  await pruefe('Ergebnis');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Der erste Prozess, der nicht mehr reagiert')).toBeVisible();
  await pruefe('Szenariokarte');
});
