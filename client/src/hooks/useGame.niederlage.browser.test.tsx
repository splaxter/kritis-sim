import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useGame } from './useGame';
import { createInitialState } from '../engine/gameState';

/**
 * `continueGame` meldete das Laufende und setzte direkt danach wieder
 * „playing": Wer mit Compliance 0 % vom Ergebnis weiterging, spielte einfach
 * den naechsten Tag. Hier stehen die Gruende einzeln. Den Fehler selbst zeigt
 * nur der Browser (e2e/lesbarkeit.spec.ts, „Laufende"): im Hook-Test reiht
 * React die Aenderungen anders ein, und auch der alte Stand waere gruen.
 */
describe('useGame — eine Grenze beendet den Lauf', () => {
  it.each([
    ['Compliance', { compliance: 0 }, 'bsi_bussgeld'],
    // Genau die Grenze: geprueft wird VOR der naechtlichen Erholung.
    ['Stress', { stress: 100 }, 'burnout'],
    ['Chef', { relationships: { chef: -100, gf: 0, kaemmerer: 0, fachabteilung: 0, kollegen: 0 } }, 'fired'],
    ['letzte Woche', { currentWeek: 12, currentDay: 5 }, 'probezeit_complete'],
  ])('%s: „Weiter" führt zur Auswertung', (_name, stand, grund) => {
    const { result } = renderHook(() => useGame());
    act(() => result.current.loadState({ ...createInitialState('ENDE', 'beginner'), ...stand }));
    act(() => result.current.continueGame());
    expect(result.current.phase).toBe('gameover');
    expect(result.current.gameOverReason).toBe(grund);
  });

  it('Stress 99 ist noch kein Burnout, die Nacht hilft', () => {
    const { result } = renderHook(() => useGame());
    act(() => result.current.loadState({ ...createInitialState('KNAPP', 'beginner'), stress: 99 }));
    act(() => result.current.continueGame());
    expect(result.current.phase).toBe('playing');
    expect(result.current.state.stress).toBeLessThan(99);
  });

  it('sonst geht es normal weiter', () => {
    const { result } = renderHook(() => useGame());
    act(() => result.current.loadState(createInitialState('WEITER', 'beginner')));
    act(() => result.current.continueGame());
    expect(result.current.phase).toBe('playing');
    expect(result.current.state.currentDay).toBe(2);
  });
});
