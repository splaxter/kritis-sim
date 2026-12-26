/**
 * Das Dateisystem meldet jeden Lesefehler im Wortlaut von `cat`. Andere Befehle
 * muessen ihn unter IHREM Namen melden, und zwar mit dem getippten Pfad.
 */
export function lesefehler(befehl: string, pfad: string, fehler: string): string {
  const grund = fehler.slice(fehler.lastIndexOf(': ') + 2);
  if (befehl === 'less') return `${pfad}: ${grund}`;
  if (befehl === 'head' || befehl === 'tail') {
    return grund === 'Is a directory'
      ? `${befehl}: error reading '${pfad}': ${grund}`
      : `${befehl}: cannot open '${pfad}' for reading: ${grund}`;
  }
  return `${befehl}: ${pfad}: ${grund}`;
}

/** Eine schlechte Datei haelt die uebrigen nicht auf, der Befehl endet aber mit Fehler. */
export function mitFehlern(errors: string[], exitCode = 1): { exitCode: number; error?: string } {
  return errors.length > 0 ? { exitCode, error: errors.join('\n') } : { exitCode: 0 };
}
