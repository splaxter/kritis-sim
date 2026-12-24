/**
 * Die kleine Auszeichnung, die in den Spieltexten tatsaechlich vorkommt:
 * **fett**, *kursiv*, `code` und ```-Bloecke. Bewusst kein Markdown-Paket —
 * Listen, Ueberschriften und Links kommen nicht vor, und ein voller Parser
 * wuerde Cron-Zeilen (`* * * * *`) und Regexe in Texten umdeuten.
 */
export type Stil = 'text' | 'fett' | 'kursiv' | 'code' | 'block';

export interface Abschnitt {
  stil: Stil;
  text: string;
  /** Position des ersten Zeichens von `text` im Rohtext. */
  start: number;
}

// Marker muessen am Wort kleben: `2 * 3 * 4` und `* * *` bleiben Text.
const MARKUP =
  /```[^\n`]*\n([\s\S]*?)\n?```\n?|`([^`\n]+)`|\*\*(\S(?:[^\n]*?\S)?)\*\*|(?<![\w*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])/g;

export function zerlege(roh: string): Abschnitt[] {
  const teile: Abschnitt[] = [];
  let ende = 0;
  for (const m of roh.matchAll(MARKUP)) {
    if (m.index > ende) teile.push({ stil: 'text', text: roh.slice(ende, m.index), start: ende });
    const [stil, text]: [Stil, string] =
      m[1] !== undefined ? ['block', m[1]]
        : m[2] !== undefined ? ['code', m[2]]
          : m[3] !== undefined ? ['fett', m[3]]
            : ['kursiv', m[4]];
    const oeffner = stil === 'block' ? m[0].indexOf('\n') + 1 : stil === 'fett' ? 2 : 1;
    teile.push({ stil, text, start: m.index + oeffner });
    ende = m.index + m[0].length;
  }
  if (ende < roh.length) teile.push({ stil: 'text', text: roh.slice(ende), start: ende });
  return teile;
}
