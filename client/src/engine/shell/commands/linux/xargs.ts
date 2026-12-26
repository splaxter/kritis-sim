/**
 * Befehle, die andere Befehle mit einer Liste fuettern: `xargs` und `seq`.
 * `find -exec` startet seine Programme ueber dieselbe Stelle.
 */
import { ShellCommand, ParsedArgs, ExecutionContext, CommandResult } from '../../types';
import { alsWort, loeseEscapes, mitUmbruch, ohneLetztenUmbruch, zeilenVon } from '../../quoting';

/** Einen Befehl aus fertigen Woertern starten: Nichts darin wird noch einmal ersetzt. */
export function starteProgramm(aufrufer: string, worte: string[], ctx: ExecutionContext, stdin = ''): CommandResult {
  if (!ctx.execute) return { output: '', exitCode: 1, error: `${aufrufer}: cannot run commands here` };
  const r = ctx.execute(worte.map(alsWort).join(' '), stdin);
  if (r.exitCode === 127 && r.error === `bash: ${worte[0]}: command not found`) {
    const name = aufrufer === 'find' ? `'${worte[0]}'` : worte[0];
    return { ...r, error: `${aufrufer}: ${name}: No such file or directory` };
  }
  return r;
}

/** Eingabe in Woerter teilen: Leerraum trennt, Anfuehrungszeichen halten zusammen. */
function leseWorte(text: string): string[] | null {
  const worte: string[] = [];
  let wort = '';
  let offen = false;
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = '';
      else if (c === '\n') return null;
      else wort += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      offen = true;
    } else if (c === '\\' && i + 1 < text.length) {
      wort += text[++i];
      offen = true;
    } else if (/\s/.test(c)) {
      if (offen) worte.push(wort);
      wort = '';
      offen = false;
    } else {
      wort += c;
      offen = true;
    }
  }
  if (quote) return null;
  if (offen) worte.push(wort);
  return worte;
}

export const xargsCommand: ShellCommand = {
  name: 'xargs',
  description: 'Build and execute command lines from standard input',
  usage: 'xargs [OPTIONS] [COMMAND [ARG...]]',
  options: [
    { short: 'n', long: 'max-args', description: 'Use at most N arguments per command line', takesValue: true },
    { short: 'I', description: 'Replace this text in the command with each input line', takesValue: true },
    { short: 'd', long: 'delimiter', description: 'Input items are separated by this character', takesValue: true },
    { short: '0', long: 'null', description: 'Input items are separated by NUL, as find -print0 writes them' },
    { short: 'r', long: 'no-run-if-empty', description: 'Do not run the command without input' },
    { short: 't', long: 'verbose', description: 'Print each command before running it' },
  ],

  execute(args: ParsedArgs, ctx: ExecutionContext): CommandResult {
    // Nur was VOR dem Befehl steht, gehoert xargs: `xargs grep -n x`.
    const worte = (args.argv ?? []).slice(1);
    const LANG: Record<string, string> = {
      'max-args': 'n', delimiter: 'd', null: '0', 'no-run-if-empty': 'r', verbose: 't',
    };
    const wert: Record<string, string> = {};
    let i = 0;
    for (; i < worte.length && /^-./.test(worte[i]); i++) {
      if (worte[i] === '--') { i++; break; }
      const lang = worte[i].match(/^--([^=]+)(?:=(.*))?$/s);
      let rest = lang ? (LANG[lang[1]] ?? '') + (lang[2] ?? '') : worte[i].slice(1);
      if (!rest) return { output: '', exitCode: 1, error: `xargs: unrecognized option '${worte[i]}'` };
      while (rest) {
        const c = rest[0];
        rest = rest.slice(1);
        if ('nIdP'.includes(c)) {
          const angehaengt = rest || worte[++i];
          if (angehaengt === undefined) {
            return { output: '', exitCode: 1, error: `xargs: option requires an argument -- '${c}'` };
          }
          wert[c] = angehaengt;
          rest = '';
        } else if ('0rt'.includes(c)) wert[c] = '1';
        else return { output: '', exitCode: 1, error: `xargs: invalid option -- '${c}'` };
      }
    }
    const befehl = worte.slice(i);
    if (befehl.length === 0) befehl.push('echo');
    const jeZeile = wert['I'];
    const hoechstens = wert['n'] === undefined ? Infinity : Number(wert['n']);
    if (!(hoechstens >= 1)) {
      return { output: '', exitCode: 1, error: `xargs: invalid number "${wert['n']}" for -n option` };
    }

    const eingabe = ctx.stdin ?? '';
    const trenner = wert['0'] ? '\0' : wert['d'] === undefined ? undefined : loeseEscapes(wert['d']);
    let teile: string[] | null;
    if (trenner !== undefined) {
      teile = ohneLetztenUmbruch(eingabe).split(trenner);
      if (teile[teile.length - 1] === '') teile.pop();
    } else if (jeZeile !== undefined) {
      teile = zeilenVon(eingabe).map(z => z.trimStart()).filter(Boolean);
    } else {
      teile = leseWorte(eingabe);
    }
    if (teile === null) {
      return {
        output: '', exitCode: 1,
        error: 'xargs: unmatched quote; by default quotes are special to xargs unless you use the -0 option',
      };
    }

    const laeufe: string[][] = [];
    if (jeZeile !== undefined) {
      for (const teil of teile) laeufe.push(befehl.map(w => w.replaceAll(jeZeile, () => teil)));
    } else if (teile.length === 0) {
      // GNU xargs startet den Befehl auch ohne Eingabe einmal; -r verhindert das.
      if (!wert['r']) laeufe.push(befehl);
    } else {
      const schritt = Math.min(hoechstens, teile.length);
      for (let k = 0; k < teile.length; k += schritt) laeufe.push([...befehl, ...teile.slice(k, k + schritt)]);
    }

    let text = '';
    const errors: string[] = [];
    let exitCode = 0;
    for (const lauf of laeufe) {
      if (wert['t']) errors.push(lauf.map(alsWort).join(' '));
      const r = starteProgramm('xargs', lauf, ctx);
      text += r.offen ? r.output : mitUmbruch(r.output);
      if (r.error) errors.push(r.error);
      if (r.pendingInput) return { ...r, output: ohneLetztenUmbruch(text) };
      if (r.exitCode === 127) { exitCode = 127; break; }
      if (r.exitCode !== 0) exitCode = 123;
    }
    return {
      output: ohneLetztenUmbruch(text),
      ...(text && !text.endsWith('\n') ? { offen: true } : {}),
      exitCode,
      ...(errors.length > 0 ? { error: errors.join('\n') } : {}),
    };
  },
};

export const seqCommand: ShellCommand = {
  name: 'seq',
  description: 'Print a sequence of numbers',
  usage: 'seq [FIRST [INCREMENT]] LAST',

  execute(args: ParsedArgs): CommandResult {
    const worte = (args.argv ?? []).slice(1);
    if (worte.length === 0) return { output: '', exitCode: 1, error: 'seq: missing operand' };
    if (worte.length > 3) return { output: '', exitCode: 1, error: `seq: extra operand '${worte[3]}'` };
    const falsch = worte.find(w => !/^-?\d+$/.test(w));
    if (falsch !== undefined) return { output: '', exitCode: 1, error: `seq: invalid integer argument: '${falsch}'` };
    const z = worte.map(Number);
    const ende = z[z.length - 1];
    const start = z.length > 1 ? z[0] : 1;
    const schritt = z.length > 2 ? z[1] : 1;
    if (schritt === 0) return { output: '', exitCode: 1, error: "seq: invalid Zero increment value: '0'" };
    if ((ende - start) / schritt > 10000) return { output: '', exitCode: 1, error: 'seq: zu viele Zahlen für dieses Terminal' };
    const zahlen: number[] = [];
    for (let n = start; schritt > 0 ? n <= ende : n >= ende; n += schritt) zahlen.push(n);
    return { output: zahlen.join('\n'), exitCode: 0 };
  },
};
