import { test, expect } from '@playwright/test';

/**
 * Was nach einem Befehl wirklich auf dem Schirm steht. Nur im echten xterm
 * messbar: `term.clear()` lief der noch ungelesenen Ausgabe davon und liess die
 * Zeile mit dem getippten `clear` stehen; die Komponententests stubben xterm.
 */
test('clear raeumt alles weg, eine Schleife und cat lassen keine Leerzeilen zurueck', async ({ page }) => {
  await page.goto('/?level');
  await page.getByLabel('Suche').fill('KRITIS-SC-006');
  await page.getByRole('button', { name: 'Öffnen: KRITIS-SC-006' }).click();
  await page.locator('.xterm').click();

  const tippe = async (zeile: string) => {
    await page.keyboard.type(zeile);
    await page.keyboard.press('Enter');
  };
  const schirm = async () => {
    const zeilen = await page.locator('.xterm-rows > div').allInnerTexts();
    const text = zeilen.map(z => z.replace(/\u00a0/g, ' ').trimEnd());
    while (text.length > 0 && text[text.length - 1] === '') text.pop();
    return text.map(z => z.replace(/^.*\$(?= |$)/, '$'));
  };

  await tippe('echo vorher');
  await tippe('clear');
  await expect.poll(schirm).toEqual(['$']);

  await tippe('for i in 1 2; do echo $i >> z.txt; done');
  await tippe('cat z.txt');
  await tippe('sed -n 2p z.txt | xargs echo Zeile');
  await expect.poll(schirm).toEqual([
    '$ for i in 1 2; do echo $i >> z.txt; done',
    '$ cat z.txt', '1', '2',
    '$ sed -n 2p z.txt | xargs echo Zeile', 'Zeile 2',
    '$',
  ]);

  await page.keyboard.type('halb');
  await page.keyboard.press('Control+l');
  await expect.poll(schirm).toEqual(['$ halb']);
});
