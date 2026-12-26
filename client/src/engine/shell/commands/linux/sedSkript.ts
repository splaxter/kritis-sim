/**
 * Das Skript von `sed`: Adressen (`2`, `$`, `/muster/`, `2,5`, `2,+3`, `!`) und
 * die Befehle s, p, d, q und =.
 */
import { zeilenVon } from '../../quoting';

type Adresse = { zeile: number } | { letzte: true } | { muster: RegExp } | { plus: number };

export interface SedBefehl {
  von?: Adresse;
  bis?: Adresse;
  nicht: boolean;
  art: 's' | 'p' | 'd' | 'q' | '=';
  /** Nur fuer `s`. */
  ersetze?: (zeile: string) => string | null;
  drucke?: boolean;
}

class SedFehler extends Error {}

export function leseSed(
  skript: string,
  muster: (roh: string) => string
): { befehle: SedBefehl[] } | { fehler: string; stelle: number } {
  const befehle: SedBefehl[] = [];
  let p = 0;

  const leer = () => { while (/\s/.test(skript[p] ?? '')) p++; };
  const zahl = (): number => {
    const z = skript.slice(p).match(/^\d+/)![0];
    p += z.length;
    return Number(z);
  };
  const regex = (roh: string, schalter = ''): RegExp => {
    try {
      return new RegExp(muster(roh), schalter);
    } catch {
      throw new SedFehler('invalid regular expression');
    }
  };
  /** Bis zum naechsten freien Trennzeichen; in einem Muster schuetzt auch `[…]`. */
  const bisTrenner = (trenner: string, istMuster: boolean): string | null => {
    let text = '';
    while (p < skript.length) {
      if (skript[p] === '\\' && p + 1 < skript.length) {
        text += skript[p + 1] === trenner ? trenner : skript.slice(p, p + 2);
        p += 2;
        continue;
      }
      if (istMuster && skript[p] === '[') {
        const klasse = skript.slice(p).match(/^\[\^?\]?[^\]]*\]/)?.[0];
        if (klasse) { text += klasse; p += klasse.length; continue; }
      }
      if (skript[p] === trenner) { p++; return text; }
      text += skript[p++];
    }
    return null;
  };
  const adresse = (): Adresse | undefined => {
    const c = skript[p] ?? '';
    if (/\d/.test(c)) return { zeile: zahl() };
    if (c === '$') { p++; return { letzte: true }; }
    if (c !== '/') return undefined;
    p++;
    const roh = bisTrenner('/', true);
    if (roh === null) throw new SedFehler('unterminated address regex');
    const gross = skript[p] === 'I';
    if (gross) p++;
    return { muster: regex(roh, gross ? 'i' : '') };
  };
  const ersetzung = (): Pick<SedBefehl, 'ersetze' | 'drucke'> => {
    const trenner = skript[p++];
    const suche = trenner === undefined ? null : bisTrenner(trenner, true);
    const ersatz = suche === null ? null : bisTrenner(trenner, false);
    if (suche === null || ersatz === null) throw new SedFehler("unterminated `s' command");
    const schalter = skript.slice(p).match(/^[a-zA-Z0-9]*/)![0];
    p += schalter.length;
    if (/[^gpiI\d]/.test(schalter)) throw new SedFehler("unknown option to `s'");
    const alle = schalter.includes('g');
    const nummer = Number(schalter.match(/\d+/)?.[0] ?? 1);
    const re = regex(suche, /i/i.test(schalter) ? 'gi' : 'g');
    return {
      drucke: schalter.includes('p'),
      ersetze: (zeile) => {
        let n = 0;
        let getroffen = false;
        const neu = zeile.replace(re, (...m: unknown[]) => {
          n++;
          if (n < nummer || (n > nummer && !alle)) return m[0] as string;
          getroffen = true;
          return ersatz.replace(/\\(.)|&/gs, (t, z?: string) => {
            if (t === '&' || z === '0') return m[0] as string;
            if (/\d/.test(z!)) return typeof m[Number(z)] === 'string' ? (m[Number(z)] as string) : '';
            return z === 'n' ? '\n' : z === 't' ? '\t' : z!;
          });
        });
        return getroffen ? neu : null;
      },
    };
  };

  try {
    for (;;) {
      while (/[\s;]/.test(skript[p] ?? '')) p++;
      if (p >= skript.length) return { befehle };
      const von = adresse();
      let bis: Adresse | undefined;
      leer();
      if (von && skript[p] === ',') {
        p++;
        leer();
        if (/^\+\d/.test(skript.slice(p))) { p++; bis = { plus: zahl() }; }
        else bis = adresse();
        if (!bis) throw new SedFehler("unexpected `,'");
        leer();
      }
      const nicht = skript[p] === '!';
      if (nicht) { p++; leer(); }
      const art = skript[p++];
      if (art === undefined) throw new SedFehler('missing command');
      if (!'spdq='.includes(art)) throw new SedFehler(`unknown command: \`${art}'`);
      befehle.push({ von, bis, nicht, art: art as SedBefehl['art'], ...(art === 's' ? ersetzung() : {}) });
      leer();
      if (p < skript.length && skript[p] !== ';') {
        p++;
        throw new SedFehler('extra characters after command');
      }
    }
  } catch (e) {
    if (!(e instanceof SedFehler)) throw e;
    return { fehler: e.message, stelle: Math.max(1, Math.min(p, skript.length)) };
  }
}

/** Die Befehle auf einen Text anwenden; das Ergebnis endet je Zeile mit einem Umbruch. */
export function laufeSed(befehle: SedBefehl[], text: string, still: boolean): string {
  const zeilen = zeilenVon(text);
  const aus: string[] = [];
  /** Offene Bereiche: letzte Zeile, oder Infinity bis das Endmuster trifft. */
  const offen = new Map<SedBefehl, number>();

  const passt = (a: Adresse, zeile: string, nr: number): boolean =>
    'zeile' in a ? a.zeile === nr : 'letzte' in a ? nr === zeilen.length : 'muster' in a && a.muster.test(zeile);

  const gilt = (b: SedBefehl, zeile: string, nr: number): boolean => {
    if (!b.von) return true;
    if (!b.bis) return passt(b.von, zeile, nr);
    const ende = offen.get(b);
    if (ende !== undefined) {
      if ('muster' in b.bis ? b.bis.muster.test(zeile) : nr >= ende) offen.delete(b);
      return nr <= ende;
    }
    if (!passt(b.von, zeile, nr)) return false;
    const letzte = 'zeile' in b.bis ? b.bis.zeile : 'plus' in b.bis ? nr + b.bis.plus : 'letzte' in b.bis ? zeilen.length : Infinity;
    if (letzte > nr) offen.set(b, letzte);
    return true;
  };

  for (let i = 0; i < zeilen.length; i++) {
    let zeile = zeilen[i];
    let geloescht = false;
    let schluss = false;
    for (const b of befehle) {
      if (gilt(b, zeile, i + 1) === b.nicht) continue;
      if (b.art === 'd') { geloescht = true; break; }
      if (b.art === 'q') { schluss = true; break; }
      if (b.art === 'p') aus.push(zeile);
      else if (b.art === '=') aus.push(String(i + 1));
      else {
        const neu = b.ersetze!(zeile);
        if (neu === null) continue;
        zeile = neu;
        if (b.drucke) aus.push(zeile);
      }
    }
    if (!still && !geloescht) aus.push(zeile);
    if (schluss) break;
  }
  return aus.map(z => `${z}\n`).join('');
}
