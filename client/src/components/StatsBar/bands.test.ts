import { describe, it, expect } from 'vitest';
import {
  stressBand,
  complianceBand,
  chefBand,
  relationshipBand,
  skillTierClass,
  budgetClass,
  getDefeatWarnings,
} from './bands';
import { createInitialState } from '../../engine/gameState';

describe('stat bands', () => {
  it('stress bands scale with the mode threshold (kritis 100 vs learning 120)', () => {
    expect(stressBand(35, 100)).toBe('ok');
    expect(stressBand(60, 100)).toBe('warning');
    expect(stressBand(90, 100)).toBe('danger');
    // Same raw value reads differently when the lose threshold is higher.
    expect(stressBand(90, 120)).toBe('warning');
    expect(stressBand(110, 120)).toBe('danger');
  });

  it('compliance is danger near its lose threshold (0 default, 10 hard)', () => {
    expect(complianceBand(50, 0)).toBe('ok');
    expect(complianceBand(20, 0)).toBe('warning');
    expect(complianceBand(8, 0)).toBe('danger');
    // Hard mode loses at 10, so danger reaches up to 20 and warning up to 35.
    expect(complianceBand(15, 10)).toBe('danger');
    expect(complianceBand(30, 10)).toBe('warning');
    expect(complianceBand(50, 10)).toBe('ok');
  });

  it('chef trends to danger well before the -100 firing threshold', () => {
    expect(chefBand(40, -100)).toBe('good');
    expect(chefBand(0, -100)).toBe('ok');
    expect(chefBand(-50, -100)).toBe('warning');
    expect(chefBand(-85, -100)).toBe('danger');
  });

  it('non-chef relationships surface negativity earlier than the old [-30,30] band', () => {
    expect(relationshipBand(40)).toBe('good');
    expect(relationshipBand(10)).toBe('ok');
    expect(relationshipBand(-15)).toBe('warning'); // used to read green
    expect(relationshipBand(-60)).toBe('danger');
  });

  it('skills are a calm 3-tier with no red', () => {
    expect(skillTierClass(80)).toContain('success');
    expect(skillTierClass(50)).toContain('green');
    expect(skillTierClass(10)).toContain('muted');
    expect(skillTierClass(10)).not.toContain('danger');
  });

  it('budget reddens when overdrawn', () => {
    expect(budgetClass(-500)).toContain('danger');
    expect(budgetClass(1000)).toContain('warning');
    expect(budgetClass(15000)).toBe('');
  });

  /**
   * Zwei Stufen. Mit nur der roten (Abstand 10) kam in 1000 simulierten Laeufen
   * ueber die Haelfte aller Burnouts ohne jede Warnung: eine Entscheidung
   * kostet bis zu 50 Stress. Die Vorstufe senkt das auf hoechstens 3 %.
   */
  it('warnt zweistufig und nennt die Grenze des Modus', () => {
    const base = createInitialState('SEED', 'kritis');
    const stufe = (s: Partial<typeof base>) => getDefeatWarnings({ ...base, ...s }).map((w) => w.stufe);
    expect(stufe({})).toEqual([]);
    expect(stufe({ stress: 69 })).toEqual([]);
    expect(stufe({ stress: 70 })).toEqual(['frueh']);
    expect(stufe({ stress: 90 })).toEqual(['kritisch']);
    expect(stufe({ compliance: 26 })).toEqual([]);
    expect(stufe({ compliance: 25 })).toEqual(['frueh']);
    expect(stufe({ compliance: 10 })).toEqual(['kritisch']);
    const chef = (n: number) => stufe({ relationships: { ...base.relationships, chef: n } });
    expect(chef(-59)).toEqual([]);
    expect(chef(-60)).toEqual(['frueh']);
    expect(chef(-80)).toEqual(['kritisch']);

    const hart = { ...createInitialState('SEED', 'hard'), stress: 60, compliance: 35 };
    const texte = getDefeatWarnings(hart).map((w) => w.text).join('\n');
    expect(texte).toContain('Bei 90');
    expect(texte).toContain('Bei 10 %');
  });

  it('das Kritische steht oben', () => {
    const s = { ...createInitialState('SEED', 'kritis'), stress: 75, compliance: 5 };
    expect(getDefeatWarnings(s).map((w) => w.stufe)).toEqual(['kritisch', 'frueh']);
  });

  it('kein Modus beginnt mit einer Warnung', () => {
    for (const m of ['beginner', 'intermediate', 'hard', 'kritis', 'story'] as const) {
      expect(getDefeatWarnings(createInitialState('SEED', m)), m).toEqual([]);
    }
  });
});
