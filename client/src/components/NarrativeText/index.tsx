import { useMemo } from 'react';
import { zerlege } from '../../engine/narrativeMarkup';

interface NarrativeTextProps {
  text: string;
  /**
   * Nur die ersten n Zeichen des ROHTEXTES zeigen (Schreibmaschine). Zerlegt
   * wird immer der ganze Text — sonst stuende bis zum schliessenden Marker ein
   * nacktes `**` auf dem Schirm.
   */
  bis?: number;
}

/** Spieltext mit seiner Auszeichnung. Umbrueche regelt der Aufrufer (pre-wrap). */
export function NarrativeText({ text, bis = Infinity }: NarrativeTextProps) {
  const abschnitte = useMemo(() => zerlege(text), [text]);
  return (
    <>
      {abschnitte.map(({ stil, text: ganz, start }) => {
        const sichtbar = ganz.slice(0, Math.max(0, bis - start));
        if (!sichtbar) return null;
        switch (stil) {
          case 'fett':
            return <strong key={start} className="font-bold text-terminal-green">{sichtbar}</strong>;
          case 'kursiv':
            return <em key={start}>{sichtbar}</em>;
          case 'code':
            return (
              <code key={start} className="rounded bg-terminal-green/10 px-1 text-terminal-green break-words">
                {sichtbar}
              </code>
            );
          case 'block':
            return (
              <pre key={start} className="my-2 max-w-full overflow-x-auto whitespace-pre font-mono">
                {sichtbar}
              </pre>
            );
          default:
            return <span key={start}>{sichtbar}</span>;
        }
      })}
    </>
  );
}
