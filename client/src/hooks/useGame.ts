import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { GameState, EventChoice, GameEvent, Scenario, ScenarioChoice, GameModeId, CampaignId, EventEffects, Skills, SolvedBranch } from '@kritis/shared';
import {
  createInitialState,
  applyEffects,
  advanceDay,
  checkGameOver,
} from '../engine/gameState';
import { effektDifferenz } from '../engine/effektDifferenz';
import { calculateScenarioEffects } from '../engine/scenarioEngine';
import {
  advanceStoryBeat,
  advanceSidequest,
  findSidequestByEvent,
  getSidequestRewards,
  updateCharacterMemory,
} from '../engine/adventureEngine';
import {
  recordDecision,
  scheduleChainEvents,
  cleanupPendingEvent,
} from '../engine/chainEngine';

export type GamePhase = 'menu' | 'playing' | 'terminal' | 'result' | 'gameover' | 'storyEnding';
export type ContentType = 'event' | 'scenario';

/**
 * Story-mode progression for a resolved event: advance the sidequest it belongs
 * to, or the current story beat, and reflect relationship changes in character
 * memory. Shared by BOTH resolution paths — makeChoice (dialog choice) and
 * closeTerminal (solved hands-on level) — so a mandatory terminal/GUI beat
 * advances the story exactly like a dialog beat instead of being re-served.
 */
function applyStoryProgression(
  prev: GameState,
  state: GameState,
  event: GameEvent,
  choice: EventChoice
): GameState {
  if (!prev.isStoryMode || !prev.storyState) return state;
  let newState = state;

  // Check if this is a sidequest event
  const sidequest = findSidequestByEvent(event.id, prev.storyState.campaignId);

  if (sidequest) {
    // Advance sidequest progress
    const updatedAdvState = advanceSidequest(prev, sidequest.id);
    newState = { ...newState, storyState: updatedAdvState };

    // Check if sidequest just completed
    if (updatedAdvState.completedSidequests.includes(sidequest.id) &&
        !prev.storyState.completedSidequests.includes(sidequest.id)) {
      // Apply sidequest rewards
      const rewards = getSidequestRewards(sidequest.id, prev.storyState.campaignId);
      if (rewards) {
        // Apply skill rewards
        if (Object.keys(rewards.skills).length > 0) {
          const skillEffects: EventEffects = { skills: rewards.skills };
          newState = applyEffects(newState, skillEffects);
        }

        // Apply relationship rewards
        if (Object.keys(rewards.relationships).length > 0) {
          const relEffects: EventEffects = { relationships: rewards.relationships };
          newState = applyEffects(newState, relEffects);
        }

        // Apply stress reduction
        if (rewards.stressReduction > 0) {
          newState.stress = Math.max(0, newState.stress - rewards.stressReduction);
        }

        // Apply budget bonus
        if (rewards.budgetBonus > 0) {
          newState.budget += rewards.budgetBonus;
        }

        // Set reward flags
        for (const flag of rewards.flags) {
          newState.flags[flag] = true;
        }
      }
    }
  } else {
    // Regular story beat - advance story
    newState = { ...newState, storyState: advanceStoryBeat(prev) };
  }

  // Update character memory based on relationship changes
  if (choice.effects.relationships && newState.storyState) {
    let advState = newState.storyState;
    for (const [npcId, change] of Object.entries(choice.effects.relationships)) {
      if (change !== undefined && change !== 0) {
        advState = updateCharacterMemory(
          { ...newState, storyState: advState },
          npcId,
          event.id,
          change
        );
      }
    }
    newState = { ...newState, storyState: advState };
  }

  return newState;
}

interface UseGameReturn {
  /** Gemessene Aenderung durch die letzte Entscheidung (nur in `result`). */
  bookedEffects: EventEffects | null;
  state: GameState;
  phase: GamePhase;
  // Event handling
  currentEvent: GameEvent | null;
  lastChoice: EventChoice | null;
  // Scenario handling
  currentScenario: Scenario | null;
  lastScenarioChoice: ScenarioChoice | null;
  contentType: ContentType;
  // Game state
  gameOverReason: string | null;
  // Actions
  startNewGame: (seed?: string, mode?: GameModeId, campaignId?: CampaignId) => void;
  loadState: (state: GameState) => void;
  setEvent: (event: GameEvent) => void;
  setScenario: (scenario: Scenario) => void;
  setLearningTrack: (trackId: string) => void;
  makeChoice: (choice: EventChoice) => void;
  makeScenarioChoice: (choice: ScenarioChoice) => void;
  openTerminal: (choice: EventChoice) => void;
  openScenarioTerminal: (choice: ScenarioChoice) => void;
  closeTerminal: (
    solved: boolean,
    skillGain?: Partial<Skills>,
    solutionFlags?: string[],
    solutionEffects?: EventEffects,
    branch?: SolvedBranch
  ) => void;
  /** Der tatsaechlich erreichte Loesungszweig — fuer den Ergebnisbildschirm. */
  lastSolvedBranch: SolvedBranch | null;
  continueGame: () => void;
  skipToNextDay: () => void;
  endStoryAct: () => void;
  clearCurrentContent: () => void;
  returnToMenu: () => void;
  setRunFlags: (flags: string[]) => void;
}

export function useGame(): UseGameReturn {
  const [state, setState] = useState<GameState>(() => createInitialState());
  const [phase, setPhase] = useState<GamePhase>('menu');

  // Stand vor der letzten Entscheidung. Der Ergebnisbildschirm zeigt die
  // Differenz; waehrend `result` aendern sich die Werte nicht mehr.
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; }, [state]);
  const [vorEntscheidung, setVorEntscheidung] = useState<GameState | null>(null);
  const bookedEffects = useMemo(
    () => (phase === 'result' && vorEntscheidung ? effektDifferenz(vorEntscheidung, state) : null),
    [phase, vorEntscheidung, state]
  );
  const [contentType, setContentType] = useState<ContentType>('event');

  // Event state
  const [currentEvent, setCurrentEvent] = useState<GameEvent | null>(null);
  const [lastChoice, setLastChoice] = useState<EventChoice | null>(null);
  const [lastSolvedBranch, setLastSolvedBranch] = useState<SolvedBranch | null>(null);
  const [pendingTerminalChoice, setPendingTerminalChoice] = useState<EventChoice | null>(null);

  // Scenario state
  const [currentScenario, setCurrentScenario] = useState<Scenario | null>(null);
  const [lastScenarioChoice, setLastScenarioChoice] = useState<ScenarioChoice | null>(null);
  const [pendingScenarioTerminalChoice, setPendingScenarioTerminalChoice] = useState<ScenarioChoice | null>(null);

  const [gameOverReason, setGameOverReason] = useState<string | null>(null);

  const startNewGame = useCallback((seed?: string, mode: GameModeId = 'beginner', campaignId: CampaignId = 'probation') => {
    setState(createInitialState(seed, mode, campaignId));
    setPhase('playing');
    setContentType('event');
    setCurrentEvent(null);
    setCurrentScenario(null);
    setLastChoice(null);
    setLastScenarioChoice(null);
    setPendingTerminalChoice(null);
    setPendingScenarioTerminalChoice(null);
    setGameOverReason(null);
  }, []);

  const loadState = useCallback((loadedState: GameState) => {
    setState(loadedState);
    setPhase('playing');
    setContentType('event');
    setCurrentEvent(null);
    setCurrentScenario(null);
    setLastChoice(null);
    setLastScenarioChoice(null);
    setPendingTerminalChoice(null);
    setPendingScenarioTerminalChoice(null);
    setGameOverReason(null);
  }, []);

  const setEvent = useCallback((event: GameEvent) => {
    setCurrentEvent(event);
    setCurrentScenario(null);
    setContentType('event');
    setPhase('playing');
  }, []);

  const setScenario = useCallback((scenario: Scenario) => {
    setCurrentScenario(scenario);
    setCurrentEvent(null);
    setContentType('scenario');
    setPhase('playing');
  }, []);

  // Learning mode: remember the track the player last actively chose, so the
  // hub's "recommended next" stays within the track they're working on.
  const setLearningTrack = useCallback((trackId: string) => {
    setState((prev) => ({
      ...prev,
      learningState: { ...prev.learningState, lastTrackId: trackId },
    }));
  }, []);

  const makeChoice = useCallback((choice: EventChoice) => {
    setVorEntscheidung(stateRef.current);
    setState((prev) => {
      let newState = applyEffects(prev, choice.effects);

      // Chain system: Record the decision
      if (currentEvent) {
        const choiceIndex = currentEvent.choices.indexOf(choice);
        newState = recordDecision(newState, currentEvent, choice, choiceIndex);

        // Chain system: Schedule any consequence events
        newState = scheduleChainEvents(newState, currentEvent, choice);

        // Chain system: Clean up if this was a chain event
        newState = cleanupPendingEvent(newState, currentEvent.id);
      }

      // Set flags from choice
      if (choice.setsFlags) {
        const flags = { ...newState.flags };
        for (const flag of choice.setsFlags) {
          flags[flag] = true;
        }
        newState.flags = flags;
      }

      // Mark event as completed — but NOT for pure terminal/GUI LEVELS (every
      // choice opens the terminal/GUI, as in all learn_/gui_/blk_ levels).
      // Those must only complete through the solve path (closeTerminal), or a
      // stray makeChoice would skip the lesson and unlock the next level.
      // Mixed-choice pool events (terminal choice PLUS legitimate non-terminal
      // resolutions, e.g. evt_drucker_fluch) MUST still complete here — the
      // event engine dedupes only via completedEvents and would otherwise
      // re-serve them forever.
      const isPureHandsOnLevel =
        currentEvent &&
        (currentEvent.terminalContext || currentEvent.guiContext) &&
        currentEvent.choices.every((c) => c.terminalCommand || c.guiCommand);
      if (currentEvent && !isPureHandsOnLevel) {
        newState.completedEvents = [...prev.completedEvents, currentEvent.id];
      }

      // Adventure mode: handle story progression and sidequests
      if (currentEvent) {
        newState = applyStoryProgression(prev, newState, currentEvent, choice);
      }

      return newState;
    });

    setLastSolvedBranch(null);
    setLastChoice(choice);
    setPhase('result');
  }, [currentEvent]);

  const makeScenarioChoice = useCallback((choice: ScenarioChoice) => {
    setVorEntscheidung(stateRef.current);
    setState((prev) => {
      // Calculate effects from scenario choice
      const effects = calculateScenarioEffects(choice);
      const newState = applyEffects(prev, effects);

      // Mark scenario as completed
      if (currentScenario) {
        newState.completedScenarios = [...(prev.completedScenarios || []), currentScenario.id];
      }

      // Handle triggered events
      if (choice.triggersEvent) {
        const flags = { ...newState.flags };
        flags[`triggered_${choice.triggersEvent}`] = true;
        newState.flags = flags;
      }

      return newState;
    });

    setLastSolvedBranch(null);
    setLastScenarioChoice(choice);
    setPhase('result');
  }, [currentScenario]);

  const openTerminal = useCallback((choice: EventChoice) => {
    setPendingTerminalChoice(choice);
    setPhase('terminal');
  }, []);

  const openScenarioTerminal = useCallback((choice: ScenarioChoice) => {
    setPendingScenarioTerminalChoice(choice);
    setPhase('terminal');
  }, []);

  // Rewards from a matched terminal/GUI solution are applied additively on top
  // of the choice's own effects. This includes both skillGain and effects such
  // as stress relief or relationship changes authored on the solution.
  const closeTerminal = useCallback((
    solved: boolean,
    skillGain?: Partial<Skills>,
    solutionFlags?: string[],
    solutionEffects?: EventEffects,
    branch?: SolvedBranch
  ) => {
    // Welchen Zweig der Spieler wirklich erreicht hat. Wird beim Abbruch und
    // bei jedem neuen Inhalt zurueckgesetzt, damit nie der Text einer frueheren
    // Loesung an einem spaeteren Ergebnis klebt.
    setLastSolvedBranch(solved ? branch ?? null : null);
    setVorEntscheidung(stateRef.current);
    // Handle event terminal choice
    if (solved && pendingTerminalChoice) {
      setState((prev) => {
        let newState = applyEffects(prev, pendingTerminalChoice.effects);
        if (solutionEffects && Object.keys(solutionEffects).length > 0) {
          newState = applyEffects(newState, solutionEffects);
        }
        if (skillGain && Object.keys(skillGain).length > 0) {
          newState = applyEffects(newState, { skills: skillGain });
        }

        // Chain system: Record the decision
        if (currentEvent) {
          const choiceIndex = currentEvent.choices.indexOf(pendingTerminalChoice);
          newState = recordDecision(newState, currentEvent, pendingTerminalChoice, choiceIndex);

          // Chain system: Schedule any consequence events
          newState = scheduleChainEvents(newState, currentEvent, pendingTerminalChoice);

          // Chain system: Clean up if this was a chain event
          newState = cleanupPendingEvent(newState, currentEvent.id);
        }

        // Flags from the choice AND from the matched solution (e.g. full vs
        // partial), so a later level can branch on how this one was solved.
        const flagsToSet = [...(pendingTerminalChoice.setsFlags ?? []), ...(solutionFlags ?? [])];
        if (flagsToSet.length > 0) {
          const flags = { ...newState.flags };
          for (const flag of flagsToSet) flags[flag] = true;
          newState.flags = flags;
        }

        if (currentEvent) {
          newState.completedEvents = [...prev.completedEvents, currentEvent.id];
          // Story mode: a SOLVED hands-on level resolves its beat exactly like a
          // dialog choice — advance the story (or its sidequest). Without this,
          // a mandatory terminal/GUI beat would be re-served forever, since only
          // makeChoice used to move the beat pointer. Cancel (solved=false)
          // deliberately does NOT advance — the player retries the level.
          newState = applyStoryProgression(prev, newState, currentEvent, pendingTerminalChoice);
        }

        return newState;
      });

      setLastChoice(pendingTerminalChoice);
      setPendingTerminalChoice(null);
      setPhase('result');
      return;
    }

    // Handle scenario terminal choice
    if (solved && pendingScenarioTerminalChoice) {
      setState((prev) => {
        const effects = calculateScenarioEffects(pendingScenarioTerminalChoice);
        let newState = applyEffects(prev, effects);
        if (solutionEffects && Object.keys(solutionEffects).length > 0) {
          newState = applyEffects(newState, solutionEffects);
        }
        if (skillGain && Object.keys(skillGain).length > 0) {
          newState = applyEffects(newState, { skills: skillGain });
        }

        if (currentScenario) {
          newState.completedScenarios = [...(prev.completedScenarios || []), currentScenario.id];
        }

        const flags = { ...newState.flags };
        if (pendingScenarioTerminalChoice.triggersEvent) {
          flags[`triggered_${pendingScenarioTerminalChoice.triggersEvent}`] = true;
        }
        for (const flag of solutionFlags ?? []) flags[flag] = true;
        newState.flags = flags;

        return newState;
      });

      setLastScenarioChoice(pendingScenarioTerminalChoice);
      setPendingScenarioTerminalChoice(null);
      setPhase('result');
      return;
    }

    // Terminal cancelled - go back to playing without completing
    setPendingTerminalChoice(null);
    setPendingScenarioTerminalChoice(null);
    setPhase('playing');
  }, [pendingTerminalChoice, pendingScenarioTerminalChoice, currentEvent, currentScenario]);

  // Ausserhalb des State-Updaters gerechnet: Der Updater setzte „gameover", und
  // das folgende `setPhase('playing')` nahm es wieder zurueck. Wer die Grenze
  // riss, spielte dann einfach den naechsten Tag weiter.
  const continueGame = useCallback(() => {
    const next = advanceDay(state);
    const gameOver = checkGameOver(next);
    setState(next);
    setCurrentEvent(null);
    setCurrentScenario(null);
    setLastChoice(null);
    setLastScenarioChoice(null);
    setPendingTerminalChoice(null);
    setPendingScenarioTerminalChoice(null);
    if (gameOver.isOver) setGameOverReason(gameOver.reason || null);
    setPhase(gameOver.isOver ? 'gameover' : 'playing');
  }, [state]);

  // Skip to next day without showing result screen (used when no content available)
  const skipToNextDay = useCallback(() => {
    setState((prev) => {
      const newState = advanceDay(prev);
      const gameOver = checkGameOver(newState);
      if (gameOver.isOver) {
        setGameOverReason(gameOver.reason || null);
        setPhase('gameover');
      }
      return newState;
    });
  }, []);

  // Story mode reached the end of authored content → act-break "Fortsetzung
  // folgt" screen, instead of skipping empty days to a false victory.
  const endStoryAct = useCallback(() => {
    setPhase('storyEnding');
  }, []);

  // Clear the current event/scenario WITHOUT advancing the day. In learning mode
  // this returns to the Learning Hub (App renders the hub when there's no current
  // content and the day-advance is intentionally suppressed for cliOnly modes).
  const clearCurrentContent = useCallback(() => {
    setCurrentEvent(null);
    setCurrentScenario(null);
    setLastChoice(null);
    setLastScenarioChoice(null);
    setPendingTerminalChoice(null);
    setPendingScenarioTerminalChoice(null);
    setPhase('playing');
  }, []);

  // Set run flags immediately, outside the solve path — used by terminal
  // commands whose mere execution is a consequence (e.g. the honeypot mailbox
  // read). Idempotent: if every flag is already set, the state object is left
  // untouched so no re-render/autosave churn results. These flags persist
  // through closeTerminal(false) (cancel/ESC) — "seen is seen".
  const setRunFlags = useCallback((flagsToSet: string[]) => {
    if (flagsToSet.length === 0) return;
    setState((prev) => {
      if (flagsToSet.every((f) => prev.flags[f])) return prev;
      const flags = { ...prev.flags };
      for (const f of flagsToSet) flags[f] = true;
      return { ...prev, flags };
    });
  }, []);

  // Leave the current run and return to the main menu WITHOUT resetting the run:
  // clear only the transient React content state and set phase = 'menu'. The
  // persisted GameState (and thus the autosave) is intentionally left untouched,
  // so "Weiter spielen" can resume the run.
  const returnToMenu = useCallback(() => {
    setCurrentEvent(null);
    setCurrentScenario(null);
    setLastChoice(null);
    setLastScenarioChoice(null);
    setPendingTerminalChoice(null);
    setPendingScenarioTerminalChoice(null);
    setPhase('menu');
  }, []);

  return {
    state,
    phase,
    currentEvent,
    lastChoice,
    currentScenario,
    lastScenarioChoice,
    contentType,
    gameOverReason,
    startNewGame,
    loadState,
    setEvent,
    setScenario,
    setLearningTrack,
    makeChoice,
    makeScenarioChoice,
    lastSolvedBranch,
    bookedEffects,
    openTerminal,
    openScenarioTerminal,
    closeTerminal,
    continueGame,
    skipToNextDay,
    endStoryAct,
    clearCurrentContent,
    returnToMenu,
    setRunFlags,
  };
}
