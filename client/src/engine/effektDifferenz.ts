import type { EventEffects, GameState } from '@kritis/shared';

export type Werte = Pick<GameState, 'skills' | 'relationships' | 'stress' | 'budget' | 'compliance'>;

function unterschiede<T extends object>(vorher: T, nachher: T): Partial<T> {
  const d: Record<string, number> = {};
  for (const key of Object.keys(nachher)) {
    const v = ((nachher as Record<string, number>)[key] ?? 0) - ((vorher as Record<string, number>)[key] ?? 0);
    if (v !== 0) d[key] = v;
  }
  return d as Partial<T>;
}

/**
 * Was eine Entscheidung WIRKLICH veraendert hat.
 *
 * Gemessen, nicht nachgerechnet: Zwischen den Effekten im Inhalt und den
 * Balken liegen Modus-Multiplikatoren, der Gewinn aus der geloesten Aufgabe,
 * Nebenquest-Belohnungen und die Grenzen 0/100. Eine Anzeige, die das
 * nachbildet, ist beim naechsten Bonus wieder falsch.
 */
export function effektDifferenz(vorher: Werte, nachher: Werte): EventEffects {
  return {
    skills: unterschiede(vorher.skills, nachher.skills),
    relationships: unterschiede(vorher.relationships, nachher.relationships),
    stress: nachher.stress - vorher.stress,
    budget: nachher.budget - vorher.budget,
    compliance: nachher.compliance - vorher.compliance,
  };
}
