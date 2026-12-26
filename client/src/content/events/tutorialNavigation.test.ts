import { describe, it, expect } from 'vitest';
import { tutorialEvents } from './tutorials';
import { createShellFromContext } from '../../engine/shell';
import { TerminalSession } from '../../components/Terminal/session/TerminalSession';

/**
 * Das allererste Terminal-Tutorial, gespielt von jemandem, der sich umsieht.
 * `ls` zeigte vier Ordner, betreten liess sich nur der im Hinweis genannte;
 * `pwdd` wurde als `pwd` gelobt.
 */
const ctx = tutorialEvents.find((e) => e.id === 'evt_tutorial_navigation')!.terminalContext!;

function spiele(zeilen: string[]) {
  let geloest = false;
  const session = new TerminalSession({
    shell: createShellFromContext(ctx),
    context: ctx,
    gameMode: 'beginner',
    onSolved: () => { geloest = true; },
    onFlagsSet: () => {},
  });
  session.init();
  let text = '';
  for (const zeile of zeilen) {
    for (const z of zeile) session.handleData(z);
    text += JSON.stringify(session.handleData('\r'));
  }
  session.handleData('\r'); // Abschluss bestaetigen, falls geloest
  return { geloest, text };
}

describe('Tutorial Navigation — freies Umsehen', () => {
  it.each(['Dokumente', 'Downloads', 'logs', 'scripts'])('`cd %s` klappt und zaehlt', (ordner) => {
    const r = spiele(['pwd', 'ls', `cd ${ordner}`]);
    expect(r.text).not.toMatch(/Not a directory|No such file/);
    expect(r.geloest).toBe(true);
  });

  it('ein Tippfehler und ein falscher Ordner zaehlen nicht', () => {
    expect(spiele(['pwdd', 'ls', 'cd logs']).geloest).toBe(false);
    const falsch = spiele(['pwd', 'ls', 'cd gibtsnicht']);
    expect(falsch.geloest).toBe(false);
    expect(falsch.text).toMatch(/No such file/);
  });

  it('`ls -la` zeigt mehr als `ls`, und `pwd` sagt die Wahrheit', () => {
    expect(spiele(['ls']).text).not.toMatch(/drwx/);
    expect(spiele(['ls -la']).text).toMatch(/drwx/);
    expect(spiele(['cd logs', 'pwd']).text).toMatch(/\/home\/admin\/logs/);
  });
});
