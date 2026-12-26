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
