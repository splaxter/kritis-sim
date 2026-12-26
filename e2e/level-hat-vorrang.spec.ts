import { test, expect, Page } from '@playwright/test';
import { getAllScenarios } from '../client/src/content/packs';

/**
 * Im Level zaehlt der Auftrag.
 *
 * Probespiel-Befund: Auf dem Desktop nahm die offene Statistik rund 300 px ein
 * und schob Terminal und Windows-Level aus dem Bild; der Auftragstext selbst
 * stand dunkelgruen auf dunkelgrau. Beides misst nur ein echter Browser.
 */

const ALLE = getAllScenarios().map((s) => s.id);

async function starte(page: Page, szenario: string, knopf: RegExp) {
  const env = {
    version: 1, updatedAt: '2026-09-13T10:00:00.000Z',
    gameState: {
      seed: 'PANEL-1', runNumber: 1, gameMode: 'intermediate', currentWeek: 9, currentDay: 1,
      skills: { netzwerk: 60, linux: 60, windows: 60, security: 60, troubleshooting: 60, softSkills: 60 },
      relationships: { chef: 10, gf: 0, kaemmerer: 0, fachabteilung: 0, kollegen: 10 },
      stress: 10, budget: 15000, compliance: 60, activeEvents: [], completedEvents: [],
      completedScenarios: ALLE.filter((id) => id !== szenario),
      flags: {}, unlockedCommands: ['help'], terminalHistory: [],
      isStoryMode: false, decisions: [], pendingChainEvents: [],
    },
  };
  await page.addInitScript((e) => {
    localStorage.setItem('kritis_player_id', 'vorrang');
    localStorage.setItem('kritis_seen_intro', '1');
    localStorage.setItem('kritis_name_skipped', '1');
    localStorage.setItem('kritis_autosave_vorrang', e);
  }, JSON.stringify(env));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByText(/WEITER SPIELEN/).click();
  await page.getByRole('button', { name: knopf }).click();
}

const LEVEL = [
  { art: 'Terminal', szenario: 'TELEKOM-SC-001', knopf: /Drei Tage messen lassen/ },
  { art: 'Windows', szenario: 'INTERN-SC-004', knopf: /Remote einloggen/ },
];
const FENSTER = [
  { width: 1280, height: 800 },
  { width: 667, height: 375 },
  { width: 320, height: 568 },
];

for (const l of LEVEL) {
  for (const f of FENSTER) {
    test(`${l.art}-Level: Statistik eingeklappt, aufklappbar (${f.width}px)`, async ({ page }) => {
      await page.setViewportSize(f);
      await starte(page, l.szenario, l.knopf);
      const schalter = page.getByRole('button', { name: /Skills & Beziehungen/i });
      const abbrechen = page.getByRole('button', { name: /ESC\] Abbrechen/ }).first();
      await expect(abbrechen).toBeVisible({ timeout: 10000 });
      const oben = await abbrechen.evaluate((el) => Math.round(el.getBoundingClientRect().top));
      await page.screenshot({ path: `test-results/vorrang-${l.art}-${f.width}.png` });
      console.log(`MASS ${l.art} ${f.width}x${f.height}: Level beginnt bei ${oben}px`);

      await expect(page.getByText('─ SKILLS ─')).toBeHidden();
      await expect(page.getByText(/Compliance: \d+%/)).toBeVisible();
      if (f.width === 1280) expect(oben, `Level beginnt erst bei ${oben}px`).toBeLessThan(230);

      await schalter.click();
      await expect(page.getByText('─ SKILLS ─')).toBeVisible();
    });
  }
}

test('Der Auftragstext im Terminal ist lesbar (Kontrast mindestens 4,5:1)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await starte(page, 'TELEKOM-SC-001', /Drei Tage messen lassen/);
  const feld = page.getByTestId('aufgabentext');
  await expect(feld).toBeVisible({ timeout: 10000 });
  // Alle Texte im Rahmen des Terminals, nicht nur der Auftrag: die Fusszeile
  // nennt Tasten, und eine Taste, die man nicht lesen kann, hilft niemandem.
  const schwach = await feld.evaluate((el) => {
    const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const rahmen = el.parentElement!.parentElement!;
    const texte = [...rahmen.querySelectorAll('*')].filter(
      (n) => !n.closest('.xterm') && [...n.childNodes].some((k) => k.nodeType === 3 && k.textContent!.trim())
    );
    return texte.map((n) => {
      let p: Element | null = n;
      let grund = [0, 0, 0];
      while (p) {
        const c = rgb(getComputedStyle(p).backgroundColor);
        if (c.length === 3 || c[3] === 1) { grund = c.slice(0, 3); break; }
        p = p.parentElement;
      }
      const a = lum(rgb(getComputedStyle(n).color).slice(0, 3)), b = lum(grund);
      const k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      return { text: n.textContent!.trim().slice(0, 30), k: Math.round(k * 10) / 10 };
    }).filter((x) => x.k < 4.5);
  });
  expect(schwach).toEqual([]);
});
