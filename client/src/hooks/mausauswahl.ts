import type { MouseEvent } from 'react';

/**
 * Handler fuer `onMouseMove`: waehlt aus, sobald jemand die Maus BEWEGT.
 *
 * `onMouseEnter` taugt dafuer nicht: Es feuert auch, wenn eine Karte unter dem
 * ruhenden Zeiger erscheint, und Enter traf dann eine Option, die niemand
 * gewaehlt hatte. Manche Browser schicken in dem Fall auch ein `mousemove`,
 * dann aber ohne Wegstrecke.
 */
export function beiMausbewegung(auswaehlen: () => void) {
  return (e: MouseEvent) => {
    if (e.movementX === 0 && e.movementY === 0) return;
    auswaehlen();
  };
}
