import { describe, it, expect } from 'vitest';
import { zerlege } from './narrativeMarkup';
import { alleTerminalLevel } from './terminalLevelRegistry';
import { allEvents } from '../content/events';
import { getCampaign } from '../content/campaigns';

const kurz = (s: string) => zerlege(s).map((a) => [a.stil, a.text]);

describe('zerlege', () => {
  it('erkennt die vier Auszeichnungen', () => {
    expect(kurz('**Bert** *seufzt* und tippt `ls -la`.')).toEqual([
      ['fett', 'Bert'], ['text', ' '], ['kursiv', 'seufzt'],
      ['text', ' und tippt '], ['code', 'ls -la'], ['text', '.'],
    ]);
    expect(kurz('a\n```\n  **roh**\n```\nb')).toEqual([
      ['text', 'a\n'], ['block', '  **roh**'], ['text', 'b'],
    ]);
  });

  it.each(['* * * * * root /x.sh', '*/5 * * * *', '2 * 3 * 4', 'ls *.log *.txt', '**offen'])(
    'laesst „%s" in Ruhe',
    (s) => expect(kurz(s)).toEqual([['text', s]])
  );

  it('`start` zeigt auf den Rohtext — davon lebt die Schreibmaschine', () => {
    const roh = 'x **fett** `code` *kursiv*\n```\nblock\n```';
    for (const a of zerlege(roh)) expect(roh.slice(a.start, a.start + a.text.length)).toBe(a.text);
  });

  it('kein Ereignistext behaelt sichtbare Marker', () => {
    const story = (['probation', 'audit-trail', 'kataster'] as const).flatMap((id) => {
      const k = getCampaign(id);
      return k ? [...k.storyEvents, ...k.sidequestEvents] : [];
    });
    expect(story.length).toBeGreaterThan(50);
    expect(alleTerminalLevel().length).toBeGreaterThan(50);
    const reste = [...allEvents, ...story].flatMap((e) =>
      [e.description, e.mentorNote ?? '', ...e.choices.flatMap((c) => [c.text, c.resultText])].flatMap((t) =>
        zerlege(t).filter((a) => a.stil === 'text' && /\*\*|```/.test(a.text)).map((a) => `${e.id}: ${a.text.slice(0, 80)}`)
      )
    );
    expect(reste).toEqual([]);
  });
});
