/**
 * Passt eine getippte Zeile auf einen vorbereiteten Befehl?
 *
 * EINE Stelle fuer das Spiel (`TerminalSession`) und die Waechter
 * (`sollpfad`): Zwei Abschriften derselben Regel laufen irgendwann auseinander,
 * und dann prueft der Waechter ein anderes Spiel.
 *
 * Ein `pattern` darf weitergehen (`ls` → `ls -la`), aber nur an einer
 * WORTGRENZE. Vorher war es ein blosses `startsWith`: `pwdd` galt als `pwd`,
 * und das erste Tutorial lobte einen Tippfehler. Dieselbe Klasse war
 * `cat error.log.1` als `cat error.log` und Port 2525 als Port 25.
 */
export interface Befehlsmuster {
  pattern: string;
  patternRegex?: string;
}

const WORTGRENZE = /^[\s|;&<>]/;

export function passtAufMuster(
  muster: Befehlsmuster,
  getippt: string,
  ohneGrossKlein = false
): boolean {
  if (muster.patternRegex) {
    return new RegExp(muster.patternRegex, ohneGrossKlein ? 'i' : '').test(getippt);
  }
  const zeile = ohneGrossKlein ? getippt.toLowerCase() : getippt;
  const anfang = ohneGrossKlein ? muster.pattern.toLowerCase() : muster.pattern;
  if (!zeile.startsWith(anfang)) return false;
  const rest = zeile.slice(anfang.length);
  return rest === '' || /\s$/.test(anfang) || WORTGRENZE.test(rest);
}
