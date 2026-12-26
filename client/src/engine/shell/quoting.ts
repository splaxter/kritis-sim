/**
 * Was ist in einer Bash-Zeile Bedienzeichen, was nur Text?
 *
 * Diese Frage stellen das Zerlegen an `;`/`&&`/`|`, die Umlenkung und die
 * Ersetzung. Sie muss ueberall gleich beantwortet werden, sonst trennt einer
 * mitten in dem, was der andere als Text liest.
 */

/** Index der schliessenden Klammer zu `$(`; `start` steht hinter der oeffnenden. -1: offen. */
export function klammerEnde(input: string, start: number): number {
  let tiefe = 1;
  let quote: string | null = null;
  for (let i = start; i < input.length; i++) {
    const c = input[i];
    if (c === '\\' && quote !== "'") { i++; continue; }
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') tiefe++;
    else if (c === ')' && --tiefe === 0) return i;
  }
  return -1;
}

/**
 * Je Zeichen: steht es frei (nicht in Anfuehrungszeichen, nicht maskiert, nicht
 * in `$(…)` oder Backticks)? PowerShell kennt den Backslash nicht als
 * Maskierung; dort zaehlen nur Anfuehrungszeichen.
 */
export function freieZeichen(input: string, bash: boolean): boolean[] {
  const frei = new Array<boolean>(input.length).fill(false);
  let quote: string | null = null;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (bash && c === '\\' && quote !== "'") { i++; continue; }
    if (bash && quote !== "'" && c === '$' && input[i + 1] === '(') {
      const ende = klammerEnde(input, i + 2);
      if (ende > 0) { i = ende; continue; }
    }
    if (bash && quote !== "'" && c === '`') {
      const ende = input.indexOf('`', i + 1);
      if (ende > 0) { i = ende; continue; }
    }
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    frei[i] = true;
  }
  return frei;
}

/**
 * Einen ersetzten Wert so einsetzen, dass er Text bleibt: Was in einer
 * Variablen steht, ist kein Bedienzeichen mehr. Ausserhalb von
 * Anfuehrungszeichen trennt Leerraum weiter Woerter, wie in der echten Shell.
 */
export function alsText(wert: string, inAnfuehrung: boolean): string {
  return inAnfuehrung
    ? wert.replace(/[\\"$`]/g, '\\$&')
    : wert.replace(/[\\"'$`;|&<>()]/g, '\\$&').replace(/[\n\t]+/g, ' ');
}

/** Escapes von `printf` und `echo -e`, in EINEM Durchgang: `\\n` bleibt `\n`. */
export function loeseEscapes(text: string): string {
  const fest: Record<string, string> = {
    n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', e: '\x1b', '\\': '\\',
  };
  return text.replace(/\\(x[0-9a-fA-F]{1,2}|0?[0-7]{1,3}|.)/g, (ganz, z: string) => {
    if (z in fest) return fest[z];
    if (/^x./.test(z)) return String.fromCharCode(parseInt(z.slice(1), 16));
    if (/^[0-7]+$/.test(z)) return String.fromCharCode(parseInt(z, 8));
    return ganz;
  });
}

/** Zeilen eines Textes; der Umbruch am Ende ist keine weitere Zeile. */
export function zeilenVon(text: string): string[] {
  if (text === '') return [];
  return (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n');
}

/** Ganzzahlige Rechnung fuer `$((…))`. Wirft mit dem Wortlaut der Bash. */
export function rechne(ausdruck: string, variable: (name: string) => string): string {
  const teile = ausdruck.match(/\d+|[A-Za-z_]\w*|\*\*|<=|>=|==|!=|&&|\|\||[-+*/%()<>!]|\S/g) ?? [];
  let p = 0;
  const fehler = (grund: string): never => { throw new Error(`${ausdruck.trim()}: ${grund}`); };
  const STUFEN = [['||'], ['&&'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']];

  const atom = (): number => {
    const t = teile[p++];
    if (t === undefined) return fehler('syntax error: operand expected');
    if (t === '-') return -atom();
    if (t === '+') return atom();
    if (t === '!') return atom() === 0 ? 1 : 0;
    if (t === '(') {
      const w = stufe(0);
      if (teile[p++] !== ')') fehler('syntax error: `)\' expected');
      return w;
    }
    if (/^\d/.test(t)) return parseInt(t, /^0\d/.test(t) ? 8 : 10);
    if (/^\w/.test(t)) return parseInt(variable(t), 10) || 0;
    return fehler('syntax error: operand expected');
  };
  const potenz = (): number => {
    const basis = atom();
    if (teile[p] !== '**') return basis;
    p++;
    return basis ** potenz();
  };
  const stufe = (n: number): number => {
    if (n === STUFEN.length) return potenz();
    let a = stufe(n + 1);
    while (STUFEN[n].includes(teile[p])) {
      const op = teile[p++];
      const b = stufe(n + 1);
      if ((op === '/' || op === '%') && b === 0) fehler('division by 0');
      switch (op) {
        case '||': a = a || b ? 1 : 0; break;
        case '&&': a = a && b ? 1 : 0; break;
        case '==': a = Number(a === b); break;
        case '!=': a = Number(a !== b); break;
        case '<': a = Number(a < b); break;
        case '>': a = Number(a > b); break;
        case '<=': a = Number(a <= b); break;
        case '>=': a = Number(a >= b); break;
        case '+': a += b; break;
        case '-': a -= b; break;
        case '*': a *= b; break;
        case '/': a = Math.trunc(a / b); break;
        case '%': a %= b; break;
      }
    }
    return a;
  };

  if (teile.length === 0) return '0';
  const wert = stufe(0);
  if (p < teile.length) fehler('syntax error in expression');
  return String(wert === 0 ? 0 : wert);
}

/** Ein Wort so schreiben, dass die Shell genau dieses Wort liest. */
export function alsWort(wort: string): string {
  return /^[\w@%+=:,./-]+$/.test(wort) ? wort : `'${wort.replace(/'/g, "'\\''")}'`;
}

/** Zeilenausgabe endet mit einem Umbruch, auch wenn der Befehl ihn weglaesst. */
export function mitUmbruch(text: string): string {
  return text === '' || text.endsWith('\n') ? text : text + '\n';
}

/**
 * Den letzten Umbruch weglassen, ausser er traegt eine Leerzeile: Eine Ausgabe
 * `a\n` und `a` bedeuten in der Shell dasselbe, `\n` ist eine leere Zeile.
 */
export function ohneLetztenUmbruch(text: string): string {
  return /[^\n]\n$/.test(text) ? text.slice(0, -1) : text;
}

const BLOCK_ENDE: Record<string, string> = { for: 'done', while: 'done', until: 'done', if: 'fi' };
/** Nach diesen Woertern steht wieder ein Befehl. */
const BEFEHL_FOLGT = new Set(['while', 'until', 'if', 'do', 'then', 'else', 'elif', '!']);

/**
 * Zusammengesetzte Befehle (`for … done`): Bereiche [von, bis), in denen `;`,
 * `|` und `>` zum Block gehoeren. Schluesselwoerter zaehlen nur dort, wo ein
 * Befehl stehen kann: `echo done` schliesst nichts. Ein offener Block reicht
 * bis zum Ende der Zeile.
 */
export function bloecke(input: string, frei: boolean[]): { von: number; bis: number; offen: boolean }[] {
  const gefunden: { von: number; bis: number; offen: boolean }[] = [];
  const stapel: string[] = [];
  let von = 0;
  let befehl = true;
  let i = 0;
  while (i < input.length) {
    if (frei[i] && /\s/.test(input[i])) { i++; continue; }
    if (frei[i] && /[;|&]/.test(input[i])) { befehl = true; i++; continue; }
    const start = i;
    while (i < input.length && !(frei[i] && /[\s;|&]/.test(input[i]))) i++;
    if (!befehl) continue;
    const wort = input.slice(start, i);
    befehl = BEFEHL_FOLGT.has(wort);
    if (Object.hasOwn(BLOCK_ENDE, wort)) {
      if (stapel.length === 0) von = start;
      stapel.push(BLOCK_ENDE[wort]);
    } else if (stapel.length > 0 && wort === stapel[stapel.length - 1]) {
      stapel.pop();
      if (stapel.length === 0) gefunden.push({ von, bis: i, offen: false });
    }
  }
  if (stapel.length > 0) gefunden.push({ von, bis: input.length, offen: true });
  return gefunden;
}

/** Wie `freieZeichen`, aber das Innere von `for … done` gilt als ein Stueck. */
export function trennzeichen(input: string, bash: boolean): boolean[] {
  const frei = freieZeichen(input, bash);
  if (!bash) return frei;
  for (const { von, bis } of bloecke(input, frei)) frei.fill(false, von, bis);
  return frei;
}

/** Mehr Woerter wuerden den Browser anhalten. */
const KLAMMER_MAX = 10000;

/** `{a,b}` und `{1..3}`: rein auf dem Text, vor jeder anderen Ersetzung. */
export function loeseKlammern(input: string): string {
  if (!input.includes('{')) return input;
  const frei = freieZeichen(input, true);
  let ergebnis = '';
  let i = 0;
  while (i < input.length) {
    if (frei[i] && /\s/.test(input[i])) { ergebnis += input[i++]; continue; }
    const start = i;
    while (i < input.length && !(frei[i] && /\s/.test(input[i]))) i++;
    ergebnis += wortVarianten(input.slice(start, i)).join(' ');
  }
  return ergebnis;
}

function wortVarianten(wort: string): string[] {
  const frei = freieZeichen(wort, true);
  for (let auf = 0; auf < wort.length; auf++) {
    if (!frei[auf] || wort[auf] !== '{' || wort[auf - 1] === '$') continue;
    let tiefe = 0;
    let zu = -1;
    const kommas: number[] = [];
    for (let k = auf; k < wort.length; k++) {
      if (!frei[k]) continue;
      if (wort[k] === '{') tiefe++;
      else if (wort[k] === '}' && --tiefe === 0) { zu = k; break; }
      else if (wort[k] === ',' && tiefe === 1) kommas.push(k);
    }
    if (zu < 0) continue;
    const grenzen = [auf, ...kommas, zu];
    const mitte = kommas.length > 0
      ? grenzen.slice(1).flatMap((g, n) => wortVarianten(wort.slice(grenzen[n] + 1, g)))
      : reihe(wort.slice(auf + 1, zu));
    if (!mitte) continue;
    const hinten = wortVarianten(wort.slice(zu + 1));
    if (mitte.length * hinten.length > KLAMMER_MAX) throw new Error('brace expansion: zu viele Wörter');
    return mitte.flatMap(m => hinten.map(h => wort.slice(0, auf) + m + h));
  }
  return [wort];
}

function reihe(inhalt: string): string[] | null {
  const zahl = inhalt.match(/^(-?\d+)\.\.(-?\d+)(?:\.\.-?(\d+))?$/);
  const buchstabe = inhalt.match(/^([A-Za-z])\.\.([A-Za-z])(?:\.\.-?(\d+))?$/);
  const m = zahl ?? buchstabe;
  if (!m) return null;
  const [a, b] = zahl ? [Number(m[1]), Number(m[2])] : [m[1].charCodeAt(0), m[2].charCodeAt(0)];
  const schritt = Number(m[3] ?? 1) || 1;
  if (Math.abs(b - a) / schritt > KLAMMER_MAX) throw new Error('brace expansion: zu viele Wörter');
  const breite = zahl && /^-?0\d/.test(`${m[1]}`) || zahl && /^-?0\d/.test(m[2])
    ? Math.max(m[1].length, m[2].length) : 0;
  const werte: string[] = [];
  for (let n = 0; n <= Math.abs(b - a); n += schritt) {
    const wert = a <= b ? a + n : a - n;
    werte.push(!zahl ? String.fromCharCode(wert)
      : wert < 0 ? '-' + String(-wert).padStart(breite - 1, '0') : String(wert).padStart(breite, '0'));
  }
  return werte;
}

export interface ForSchleife { name: string; worte: string; rumpf: string }

/** `for NAME in WORTE; do RUMPF; done` zerlegen, oder der Syntaxfehler dazu. */
export function leseFor(input: string): ForSchleife | { fehler: string } {
  const unerwartet = (rest: string) =>
    ({ fehler: `syntax error near unexpected token \`${rest.match(/^(\(\(|[^\s;|&]+|.)/)?.[0] ?? 'newline'}'` });
  const kopf = input.match(/^for\s+(\S+?)(?=[\s;]|$)\s*/);
  if (!kopf) return unerwartet(input.slice(3).trim());
  if (kopf[1].startsWith('((')) return { fehler: '`for ((…))\' gibt es in diesem Terminal nicht, nur `for x in …; do …; done\'' };
  if (!/^[A-Za-z_]\w*$/.test(kopf[1])) return { fehler: `\`${kopf[1]}': not a valid identifier` };

  let rest = input.slice(kopf[0].length);
  let worte = '';
  if (/^in(?=[\s;]|$)/.test(rest)) {
    rest = rest.slice(2);
    const frei = freieZeichen(rest, true);
    const ende = frei.findIndex((f, i) => f && /[;|&<>]/.test(rest[i]));
    if (ende < 0) return { fehler: 'syntax error: unexpected end of file' };
    if (rest[ende] !== ';') return unerwartet(rest.slice(ende));
    worte = rest.slice(0, ende).trim();
    rest = rest.slice(ende);
  }
  rest = rest.replace(/^\s*;?\s*/, '');
  if (!/^do(?=\s|;|$)/.test(rest)) return unerwartet(rest);
  rest = rest.slice(2).trim();
  if (/^[;|&]/.test(rest)) return unerwartet(rest);
  const rumpf = rest.replace(/done$/, '').trim().replace(/;$/, '').trim();
  return rumpf ? { name: kopf[1], worte, rumpf } : unerwartet('done');
}
