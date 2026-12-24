import { StrictMode } from 'react';
import { it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useGuiLevel, SOLVE_DELAY_MS } from './useGuiLevel';
import { getAllScenarios } from '../../content/packs';
import { installFakeTimers } from '../../test/fakeTimers';

installFakeTimers();

it('unter StrictMode wird die Loesung genau einmal gemeldet', () => {
  const context = getAllScenarios().find((s) => s.id === 'INTERN-SC-011')!.guiContext!;
  const onSolved = vi.fn();
  const { result } = renderHook(() => useGuiLevel({ context, onSolved }), { wrapper: StrictMode });
  act(() => result.current.emit('endtask:Tourenplanung.exe'));
  act(() => { vi.advanceTimersByTime(SOLVE_DELAY_MS * 2); });
  expect(onSolved).toHaveBeenCalledTimes(1);
});
