import {
  GameState,
  DEFAULT_GAME_STATE,
  Skills,
  Relationships,
  EventEffects,
  GameModeId,
  CampaignId,
  getGameModeConfig,
  createInitialAdventureState,
} from '@kritis/shared';
import { getCampaign } from '../content/campaigns';

export function createInitialState(
  seed?: string,
  mode: GameModeId = 'beginner',
  campaignId: CampaignId = 'probation',
): GameState {
  const config = getGameModeConfig(mode);
  const campaign = getCampaign(campaignId);

  return {
    ...DEFAULT_GAME_STATE,
    seed: seed || generateSeed(),
    runNumber: 1,
    gameMode: mode,
    // Apply mode-specific starting stats
    skills: {
      netzwerk: config.startingStats.skills,
      linux: config.startingStats.skills,
      windows: config.startingStats.skills,
      security: config.startingStats.skills,
      troubleshooting: config.startingStats.skills,
      softSkills: config.startingStats.skills,
    },
    stress: config.startingStats.stress,
    budget: config.startingStats.budget,
    compliance: config.startingStats.compliance,
    // Mode defaults, then the campaign's own starting relationships on top (a
    // fresh AUDIT TRAIL run starts from its own values, never probation's).
    relationships: {
      chef: config.startingRelationships.chef,
      gf: 0,
      kaemmerer: config.startingRelationships.kaemmerer,
      fachabteilung: 0,
      kollegen: config.startingRelationships.kollegen,
      ...(mode === 'story' ? campaign.startingRelationships : undefined),
    },
    // Initialize story state if story mode — seeded from the chosen campaign so
    // an AUDIT TRAIL run starts at its own chapter with campaignId set and an
    // empty characterMemory (no probation relationship state carried over).
    ...(mode === 'story' ? {
      isStoryMode: true,
      storyState: createInitialAdventureState({ id: campaign.id, startChapterId: campaign.startChapterId }),
    } : {}),
    // Initialize KRITIS mode flag for special events
    ...(mode === 'kritis' ? {
      flags: { kritis_mode: true },
    } : {}),
    // Initialize learning state for learning mode (topic-selection progress)
    ...(mode === 'learning' ? {
      learningState: {},
    } : {}),
    // Chain system - always initialize
    decisions: [],
    pendingChainEvents: [],
    // Mentor mode: enabled for beginner, forced for learning
    mentorModeEnabled: mode === 'beginner' || mode === 'learning',
  };
}

export function generateSeed(): string {
  return `KRITIS-${Date.now().toString(36).toUpperCase()}`;
}

export function applyEffects(state: GameState, effects: EventEffects): GameState {
  const newState = { ...state };
  const config = getGameModeConfig(state.gameMode);
  const multiplier = config.difficulty.effectMultiplier;

  if (effects.skills) {
    newState.skills = { ...state.skills };
    for (const [key, value] of Object.entries(effects.skills)) {
      if (value !== undefined) {
        newState.skills[key as keyof Skills] = Math.max(
          0,
          Math.min(100, state.skills[key as keyof Skills] + value)
        );
      }
    }
  }

  if (effects.relationships) {
    newState.relationships = { ...state.relationships };
    for (const [key, value] of Object.entries(effects.relationships)) {
      if (value !== undefined) {
        // Apply multiplier to negative relationship changes
        const adjustedValue = value < 0 ? Math.round(value * multiplier) : value;
        newState.relationships[key as keyof Relationships] = Math.max(
          -100,
          Math.min(100, state.relationships[key as keyof Relationships] + adjustedValue)
        );
      }
    }
  }

  if (effects.stress !== undefined) {
    // Apply multiplier to stress increases
    const adjustedStress = effects.stress > 0
      ? Math.round(effects.stress * multiplier)
      : effects.stress;
    newState.stress = Math.max(0, Math.min(100, state.stress + adjustedStress));
  }

  if (effects.budget !== undefined) {
    newState.budget = Math.max(0, state.budget + effects.budget);
  }

  if (effects.compliance !== undefined) {
    // Apply multiplier to compliance decreases
    const adjustedCompliance = effects.compliance < 0
      ? Math.round(effects.compliance * multiplier)
      : effects.compliance;
    newState.compliance = Math.max(0, Math.min(100, state.compliance + adjustedCompliance));
  }

  return newState;
}

// Stress recovers a little every day (passive) plus an extra chunk over the
// weekend. Both scale with the mode's stressDecayRate. This continuous recovery
// is what keeps the stress economy solvent: event stress income runs ~+12–30
// per week, so a weekend-only trickle (the old 5×rate) guaranteed burnout in
// the harder modes regardless of skill. See the balance analysis / gameMode
// difficulty config.
const PER_DAY_STRESS_DECAY = 4;   // passive recovery applied every advanceDay
const WEEKEND_STRESS_BONUS = 4;   // extra recovery when the week rolls over

export function advanceDay(state: GameState): GameState {
  const config = getGameModeConfig(state.gameMode);
  const rate = config.difficulty.stressDecayRate;
  const newDay = state.currentDay + 1;
  const isWeekend = newDay > 5;

  const decay =
    Math.round(PER_DAY_STRESS_DECAY * rate) +
    (isWeekend ? Math.round(WEEKEND_STRESS_BONUS * rate) : 0);
  const newStress = Math.max(0, state.stress - decay);

  if (isWeekend) {
    // Weekend - advance to next week
    return {
      ...state,
      currentDay: 1,
      currentWeek: state.currentWeek + 1,
      stress: newStress,
    };
  }
  return { ...state, currentDay: newDay, stress: newStress };
}

/**
 * Ein Tag geht zu Ende. Zuerst zaehlt der Stand von HEUTE: `advanceDay` baut
 * Stress ab, und weil er bei 100 gedeckelt ist, war ein Burnout sonst in keinem
 * Modus mit Grenze 100 erreichbar. Danach noch einmal, denn das Laufende nach
 * der letzten Woche kennt erst der neue Tag.
 */
export function finishDay(state: GameState): { state: GameState; gameOver: ReturnType<typeof checkGameOver> } {
  const today = checkGameOver(state);
  if (today.isOver) return { state, gameOver: today };
  const next = advanceDay(state);
  return { state: next, gameOver: checkGameOver(next) };
}

export function checkGameOver(state: GameState): { isOver: boolean; reason?: string; isVictory?: boolean } {
  const config = getGameModeConfig(state.gameMode);
  const thresholds = config.thresholds;
  const totalWeeks = config.gameLength.totalWeeks;

  if (state.stress >= thresholds.stressGameOver) {
    return { isOver: true, reason: 'burnout', isVictory: false };
  }
  if (state.relationships.chef <= thresholds.chefRelationshipGameOver) {
    return { isOver: true, reason: 'fired', isVictory: false };
  }
  if (state.compliance <= thresholds.complianceGameOver) {
    return { isOver: true, reason: 'bsi_bussgeld', isVictory: false };
  }
  if (state.currentWeek > totalWeeks) {
    // A STORY run ends with its story, not with the calendar. The campaign is
    // the length — the HUD shows chapter progress rather than "Woche N/12" — and
    // the week budget does not fit one: probation needs 51 story beats while 12
    // weeks give 60 day-slots that its sidequests also draw from (9–14 of them),
    // so a normal playthrough hit week 13 mid-finale and got the "Probezeit
    // bestanden" screen instead of the campaign ending. Ending the run here also
    // swallowed a campaign finished ON the last day: the week check fired before
    // the content pass could route to the ending screen.
    // The other game-over rules above (stress, compliance, chef) still apply, so
    // a story run can very much still fail.
    // Either marker counts: a save written before isStoryMode existed must not
    // get its campaign cut off at the week limit.
    const isStoryRun = state.isStoryMode || state.gameMode === 'story';
    if (!isStoryRun) {
      return { isOver: true, reason: 'probezeit_complete', isVictory: true };
    }
    // Backstop so a run stays bounded if authored content ever runs out in a way
    // the act-break check doesn't catch — a stuck run must not be endless.
    if (state.currentWeek > totalWeeks * 2) {
      return { isOver: true, reason: 'probezeit_complete', isVictory: true };
    }
  }
  return { isOver: false };
}
