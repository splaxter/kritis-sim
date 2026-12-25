import { describe, expect, it, vi } from 'vitest';
import type { MouseEvent } from 'react';
import { beiMausbewegung } from './mausauswahl';

const ereignis = (movementX: number, movementY: number) => ({ movementX, movementY }) as MouseEvent;

describe('beiMausbewegung', () => {
  it('waehlt nur bei echter Bewegung', () => {
    const auswaehlen = vi.fn();
    const handler = beiMausbewegung(auswaehlen);
    handler(ereignis(0, 0));
    expect(auswaehlen).not.toHaveBeenCalled();
    handler(ereignis(0, 2));
    expect(auswaehlen).toHaveBeenCalledTimes(1);
  });
});
