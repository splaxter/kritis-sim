import { test, expect, type Page } from '@playwright/test';
import { levelKatalog } from '../client/src/engine/levelKatalog';
import { createInitialState } from '../client/src/engine/gameState';
import { getAllScenarios } from '../client/src/content/packs';
import { getCampaign } from '../client/src/content/campaigns';
import type { GameState } from '@kritis/shared';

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
      if (n.closest('[aria-hidden="true"]:not(.xterm-rows), :disabled, .xterm-helpers, .xterm-accessibility, script, style')) continue;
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
        for (let p: HTMLElement | null = n; p && wurzel.contains(p); p = p.parentElement) {
          deckend ||= farbe(getComputedStyle(p).backgroundColor)[3] === 1;
        }
        if (!deckend) treffer.push(`durchscheinend „${text.slice(0, 40)}"`);
      }
      if (k < 4.5) treffer.push(`${k.toFixed(1)}:1 „${text.slice(0, 40)}"`);
    }
    return { geprueft, treffer };
  }, ueberBild);
}

async function pruefeAuf(page: Page, name: string, ueberBild = false) {
  const { geprueft, treffer } = await schwacheTexte(page, ueberBild);
  expect.soft(geprueft, `${name}: nichts gemessen`).toBeGreaterThan(2);
  expect.soft(treffer, name).toEqual([]);
}

test('Alle Texte auf den Hauptbildschirmen sind lesbar', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const pruefe = (name: string, ueberBild = false) => pruefeAuf(page, name, ueberBild);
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

test('Impressum, Datenschutz und Namensabfrage sind lesbar', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(/ENTER ZUM STARTEN/)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Dein Name')).toBeVisible();
  await pruefeAuf(page, 'Menü mit Namensabfrage');
  for (const seite of ['Impressum', 'Datenschutz']) {
    await page.getByRole('button', { name: seite, exact: true }).first().click();
    await expect(page.getByText('[ESC] Schließen')).toBeVisible();
    await pruefeAuf(page, seite);
    await page.keyboard.press('Escape');
    await expect(page.getByText('[ESC] Schließen')).toHaveCount(0);
  }
});

/** Ein Level je Windows-App, dazu Linux und PowerShell. */
const jeArt = [...new Map(
  levelKatalog().map((l) => [l.art === 'gui' ? `Windows ${l.guiContext?.app}` : l.art, l.id])
)];
for (const [art, id] of jeArt) {
  test(`Level lesbar: ${art}`, async ({ page }) => {
    await page.goto('/?level');
    await page.getByLabel('Suche').fill(id);
    await page.getByRole('button', { name: `Öffnen: ${id}`, exact: true }).click();
    await expect(page.getByText('[ESC] Abbrechen').first()).toBeVisible();
    if (!art.startsWith('Windows')) {
      await page.locator('.xterm').click();
      await page.keyboard.type('gibtsnicht');
      await page.keyboard.press('Enter');
    }
    await page.waitForTimeout(500);
    await pruefeAuf(page, art);
  });
}

async function ladeStand(page: Page, stand: GameState) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((e) => {
    localStorage.setItem('kritis_player_id', 'lesbar');
    localStorage.setItem('kritis_seen_intro', '1');
    localStorage.setItem('kritis_name_skipped', '1');
    localStorage.setItem('kritis_autosave_lesbar', e);
  }, JSON.stringify({ version: 1, updatedAt: '2026-12-01T10:00:00.000Z', gameState: stand }));
  await page.goto('/');
  await page.getByText(/WEITER SPIELEN/).click();
}

for (const id of ['probation', 'audit-trail', 'kataster'] as const) {
  test(`Abspann lesbar: ${id}`, async ({ page }) => {
    const stand = createInitialState('LESBAR', 'story', id);
    stand.storyState!.completedChapters = getCampaign(id).chapters.map((c) => c.id);
    await ladeStand(page, stand);
    await expect(page.getByText(getCampaign(id).endingHeadline)).toBeVisible();
    await pruefeAuf(page, `Abspann ${id}`);
  });
}

// Die Taste waehlt eine Antwort, die kein Level oeffnet.
for (const [name, stand, niederlage, taste] of [
  ['Niederlage', { compliance: 0 }, true, '1'],
  ['Burnout', { stress: 100 }, true, '1'],
  ['letzter Tag', { currentWeek: 12, currentDay: 5 }, false, '3'],
] as const) {
  test(`Laufende kommt und ist lesbar: ${name}`, async ({ page }) => {
    await ladeStand(page, { ...createInitialState('LESBAR', 'beginner'), ...stand });
    // Genau eine Entscheidung und ein „Weiter": danach muss Schluss sein.
    await expect(page.getByText(/\[Enter\] Auswählen/)).toBeVisible();
    await page.keyboard.press(taste);
    await expect(page.getByText(/AUSWIRKUNGEN/i).first()).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByText('— BILANZ —')).toBeVisible();
    await expect(page.getByText(/Im Lernmodus kannst du/)).toHaveCount(niederlage ? 1 : 0);
    await pruefeAuf(page, name);
  });
}

/** Im Story-Modus fehlte die Warnung ganz. Sie darf die Karte nicht verdecken. */
for (const width of [320, 1280]) {
  test(`Story warnt vor der Niederlage, ohne den Text zu verdecken (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await ladeStand(page, { ...createInitialState('LESBAR', 'story', 'probation'), stress: 92, compliance: 20 });
    await expect(page.getByTestId('story-text')).toContainText('gleich fertig');
    const warnung = page.getByRole('status', { name: 'Warnung' });
    await expect(warnung).toContainText('BURNOUT-GEFAHR');
    await expect(warnung).toContainText('Compliance sinkt');
    await pruefeAuf(page, 'Story mit Warnung', true);
    await page.evaluate(() => window.scrollTo(0, 0));
    const kopf = (await page.getByTestId('story-kopf').boundingBox())!;
    const text = (await page.getByTestId('story-text').boundingBox())!;
    expect(text.y, 'Kopfzeile verdeckt den Kartentext').toBeGreaterThanOrEqual(kopf.y + kopf.height);
    expect(kopf.x + kopf.width).toBeLessThanOrEqual(width);
  });
}

/** Laufende CSS-Animationen (keine Uebergaenge), mit dem Text, den sie treffen. */
const laufend = (page: Page) => page.evaluate(() =>
  document.getAnimations()
    .filter((a) => a instanceof CSSAnimation && a.playState === 'running')
    .map((a) => {
      const el = (a.effect as KeyframeEffect).target as HTMLElement;
      return { name: (a as CSSAnimation).animationName, schmuck: !!el.closest('[aria-hidden="true"]') || !el.innerText?.trim(), text: el.innerText?.slice(0, 30) };
    }));

const kritisch = getAllScenarios().find((s) => s.id === 'CLOUD365-SC-003')!;
async function kritischeKarte(page: Page) {
  await ladeStand(page, {
    ...createInitialState('ISB-1', 'intermediate'), currentWeek: 10, stress: 92,
    completedScenarios: getAllScenarios().map((s) => s.id).filter((id) => id !== kritisch.id),
  });
  await expect(page.getByText(kritisch.title)).toBeVisible();
  await expect(page.getByText('KRITISCH', { exact: true })).toBeVisible();
  await expect(page.getByText(/BURNOUT-GEFAHR/)).toBeVisible();
}

test('Blinken: der Punkt pulsiert, der Text steht still', async ({ page }) => {
  await kritischeKarte(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(async () => (await laufend(page)).length).toBeGreaterThan(0);
  expect((await laufend(page)).filter((a) => !a.schmuck)).toEqual([]);
});

test('Blinken: bei reduzierten Animationen bewegt sich nichts', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByText(/ENTER ZUM STARTEN/)).toBeVisible();
  expect(await laufend(page), 'Titelbild').toEqual([]);

  await kritischeKarte(page);
  expect(await laufend(page), 'kritische Karte').toEqual([]);

  await page.goto('/?level');
  await page.getByLabel('Suche').fill('KRITIS-SC-006');
  await page.getByRole('button', { name: /^Öffnen: / }).first().click();
  await page.locator('.xterm').click();
  await page.waitForTimeout(300);
  expect(await laufend(page), 'Terminal').toEqual([]);
});

test('Story-Bild erscheint auch ohne Einblendung', async ({ page }) => {
  await ladeStand(page, createInitialState('LESBAR', 'story', 'probation'));
  await expect(page.getByTestId('story-text')).toContainText('gleich fertig');
  expect(await laufend(page)).toEqual([]);
  const bild = page.locator('img[src*="/images/events/"]').last();
  await expect.poll(() => bild.evaluate((el) => {
    let o = 1;
    for (let p: HTMLElement | null = el as HTMLElement; p; p = p.parentElement) o *= Number(getComputedStyle(p).opacity);
    return o;
  })).toBe(1);
});

/**
 * Portraetbilder gab es nie. Der Server beantwortet jeden unbekannten Pfad mit
 * der Startseite, das <img> schlug fehl und setzte dieselbe Adresse erneut:
 * 780 Anfragen in drei Sekunden, und im Feld stand dauerhaft „...".
 */
const mitPortraet = new Set(
  getAllScenarios().filter((s) => s.npcBark && /^(AMSE|TELEKOM|CLOUD365)-/.test(s.involvedNpcs?.[0] ?? '')).map((s) => s.involvedNpcs![0]),
);
for (const npc of mitPortraet) {
  test(`Portraet ist da und passt ins Feld: ${npc}`, async ({ page }) => {
    const szenario = getAllScenarios().find((s) => s.involvedNpcs?.[0] === npc && s.npcBark)!;
    const anfragen: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/assets/images/')) anfragen.push(r.url()); });
    await page.setViewportSize({ width: 320, height: 640 });
    await ladeStand(page, {
      ...createInitialState('PORTRAET', 'intermediate'), currentWeek: 10,
      completedScenarios: getAllScenarios().map((s) => s.id).filter((id) => id !== szenario.id),
    });
    await expect(page.getByText(szenario.title)).toBeVisible();
    const feld = page.getByTestId('portraet');
    await expect(feld).toBeVisible();
    await expect(feld).not.toHaveText(/^\.*$/);
    const masse = await feld.evaluate((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      const t = r.getBoundingClientRect(), b = el.getBoundingClientRect();
      return { passt: t.left >= b.left && t.right <= b.right && t.top >= b.top && t.bottom <= b.bottom, breite: t.width };
    });
    expect(masse.passt, JSON.stringify(masse)).toBe(true);
    expect(anfragen).toEqual([]);
  });
}
