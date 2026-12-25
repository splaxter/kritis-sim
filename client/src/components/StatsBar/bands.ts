import { GameState, getGameModeConfig } from '@kritis/shared';

/**
 * Semantic colour bands for the stat bars and the pre-defeat warning banner.
 *
 * Bands are derived from the mode's *actual* game-over thresholds
 * (`config.thresholds`, see `checkGameOver` in engine/gameState.ts) rather than
 * hardcoded numbers — so a mode that moves a threshold (learning stress 120,
 * hard compliance 10) moves its colours with it for free.
 */
export type Band = 'good' | 'ok' | 'warning' | 'danger';

export const BAND_CLASS: Record<Band, string> = {
  good: 'text-terminal-success',
  ok: 'text-terminal-green',
  warning: 'text-terminal-warning',
  danger: 'text-terminal-danger',
};

/** Stress: higher = worse. `go` = stressGameOver. */
export function stressBand(stress: number, go: number): Band {
  if (stress >= go - 10) return 'danger';
  if (stress >= go * 0.55) return 'warning';
  return 'ok';
}

/** Compliance: higher = better. `go` = complianceGameOver. */
export function complianceBand(compliance: number, go: number): Band {
  if (compliance <= go + 10) return 'danger';
  if (compliance <= go + 25) return 'warning';
  return 'ok';
}

/** Chef relationship: a lose condition. `go` = chefRelationshipGameOver (-100). */
export function chefBand(value: number, go: number): Band {
  if (value <= go + 20) return 'danger'; // <= -80
  if (value <= go + 60) return 'warning'; // <= -40
  if (value > 30) return 'good';
  return 'ok';
}

/** Non-chef relationships: no lose condition, but surface negativity earlier. */
export function relationshipBand(value: number): Band {
  if (value <= -50) return 'danger';
  if (value <= -10) return 'warning';
  if (value > 30) return 'good';
  return 'ok';
}

/** Skills can't end the run — calm 3-tier, no red. */
export function skillTierClass(value: number): string {
  if (value >= 70) return 'text-terminal-success';
  if (value >= 30) return 'text-terminal-green';
  return 'text-terminal-green-muted';
}

export function budgetClass(budget: number): string {
  if (budget < 0) return 'text-terminal-danger';
  if (budget < 2000) return 'text-terminal-warning';
  return '';
}

/** CSS class for a relationship row, picking the right band fn for chef vs rest. */
export function relationshipClass(key: string, value: number, chefGameOver: number): string {
  return BAND_CLASS[key === 'chef' ? chefBand(value, chefGameOver) : relationshipBand(value)];
}

export interface DefeatWarning {
  stufe: 'frueh' | 'kritisch';
  text: string;
}

/**
 * Warnungen vor der Niederlage, Kritisches zuerst; leer = keine Gefahr.
 *
 * Zwei Stufen, weil eine einzelne Entscheidung bis zu 50 Stress kostet: Mit nur
 * der roten kam in simulierten Laeufen gut die Haelfte der Burnouts ohne
 * Vorwarnung. Ab Abstand 30 (Stress) und 25 (Compliance) sind es hoechstens
 * 3 %, und wer gut spielt, sieht sie praktisch nie.
 */
export function getDefeatWarnings(state: GameState): DefeatWarning[] {
  const t = getGameModeConfig(state.gameMode).thresholds;
  const chef = state.relationships.chef;
  const out: DefeatWarning[] = [];

  if (state.stress >= t.stressGameOver - 10) {
    out.push({ stufe: 'kritisch', text: `⚠ BURNOUT-GEFAHR: Stress ${state.stress}. Bei ${t.stressGameOver} ist der Lauf vorbei.` });
  } else if (state.stress >= t.stressGameOver - 30) {
    out.push({ stufe: 'frueh', text: `Der Stress steigt (${state.stress}). Bei ${t.stressGameOver} brennst du aus.` });
  }
  if (chef <= t.chefRelationshipGameOver + 20) {
    out.push({ stufe: 'kritisch', text: '⚠ Dein Chef steht kurz davor, dich zu feuern.' });
  } else if (chef <= t.chefRelationshipGameOver + 40) {
    out.push({ stufe: 'frueh', text: 'Dein Chef verliert die Geduld mit dir.' });
  }
  if (state.compliance <= t.complianceGameOver + 10) {
    out.push({ stufe: 'kritisch', text: `⚠ Compliance nur noch ${state.compliance} %. Bei ${t.complianceGameOver} % kommt das Bußgeld, und der Lauf ist vorbei.` });
  } else if (state.compliance <= t.complianceGameOver + 25) {
    out.push({ stufe: 'frueh', text: `Die Compliance sinkt (${state.compliance} %). Bei ${t.complianceGameOver} % kommt das Bußgeld.` });
  }
  return out.sort((a, b) => Number(b.stufe === 'kritisch') - Number(a.stufe === 'kritisch'));
}
