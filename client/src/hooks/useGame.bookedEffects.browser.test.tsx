import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { EventChoice, ScenarioChoice } from '@kritis/shared';
import { useGame } from './useGame';
import { getAllScenarios } from '../content/packs';

const wahl = (effects: EventChoice['effects']): EventChoice => ({ id: 'x', text: 'x', resultText: 'x', effects });

function spiel() {
  const { result } = renderHook(() => useGame());
  act(() => result.current.startNewGame('SEED', 'beginner'));
  return result;
}

/** Die Anzeige sagt, was gebucht wurde — nicht, was im Inhalt steht. */
describe('useGame.bookedEffects', () => {
  it('Einsteiger: „Stress +5" im Inhalt sind gebuchte +4', () => {
    const g = spiel();
    const vorher = g.current.state.stress;
    act(() => g.current.makeChoice(wahl({ stress: 5, relationships: { chef: 5 } })));
    expect(g.current.bookedEffects).toMatchObject({ stress: 4, relationships: { chef: 5 } });
    expect(g.current.state.stress - vorher).toBe(4);
  });

  it('der Gewinn aus der geloesten Aufgabe zaehlt mit', () => {
    const g = spiel();
    const scenario = getAllScenarios().find((s) => s.id === 'INTERN-SC-011')!;
    act(() => g.current.setScenario(scenario));
    act(() => g.current.openScenarioTerminal(scenario.choices[0] as ScenarioChoice));
    act(() => g.current.closeTerminal(true, { windows: 5, troubleshooting: 3 }));
    expect(g.current.bookedEffects?.skills).toEqual({ windows: 5, troubleshooting: 9, security: 3 });
  });

  it('an der Grenze zeigt sie nur, was noch ging', () => {
    const g = spiel(); // startet mit Stress 15
    act(() => g.current.makeChoice(wahl({ stress: -40 })));
    expect(g.current.bookedEffects?.stress).toBe(-15);
  });

  it('nach dem Weiterklicken ist sie weg, und die naechste misst neu', () => {
    const g = spiel();
    act(() => g.current.makeChoice(wahl({ skills: { linux: 2 } })));
    act(() => g.current.continueGame());
    expect(g.current.bookedEffects).toBeNull();
    act(() => g.current.makeChoice(wahl({ skills: { linux: 3 } })));
    expect(g.current.bookedEffects).toMatchObject({ skills: { linux: 3 }, stress: 0 });
  });
});
