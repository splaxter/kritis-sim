// client/src/components/GameScreen/index.tsx
import { useCallback, useEffect, useRef, useState, lazy, Suspense, type CSSProperties } from 'react';
import { GameState, GameEvent, EventChoice, Scenario, ScenarioChoice, Skills, EventEffects, SolvedBranch } from '@kritis/shared';
import { StatsBar } from '../StatsBar';
import { DefeatWarnings } from '../StatsBar/DefeatWarnings';
import { getDefeatWarnings } from '../StatsBar/bands';
import { EventCard } from '../EventCard';
import { ChapterCard } from '../ChapterCard';
import { ResultScreen, LearningResultCtas } from '../ResultScreen';
import { ScenarioCard } from '../ScenarioCard';
import { ScenarioResultScreen } from '../ScenarioResultScreen';
import { GamePhase, ContentType } from '../../hooks/useGame';
import { BackButton } from '../BackButton';
import type { BackAction } from '../../engine/backNavigation';
import { extractTaskText } from './extractTaskText';
import { getTrackPosition, countCompletedCoreLevels } from '../../content/events/learning-tracks';
import { CHAPTER_ART, CINEMATIC_EVENTS } from '../../content/adventure/chapterArt';
import { adventureChapters } from '../../content/adventure/chapters';
import { soundEngine, cueForEvent } from '../../audio/soundEngine';

// Lazy load Terminal - only needed when entering terminal mode
const Terminal = lazy(() => import('../Terminal').then(m => ({ default: m.Terminal })));
// Lazy load Windows GUI level - pulls in Fluent UI, only needed for GUI levels
const WindowsLevel = lazy(() => import('../WindowsLevel').then(m => ({ default: m.WindowsLevel })));

interface GameScreenProps {
  state: GameState;
  phase: GamePhase;
  contentType: ContentType;
  currentEvent: GameEvent | null;
  currentScenario: Scenario | null;
  lastChoice: EventChoice | null;
  lastScenarioChoice: ScenarioChoice | null;
  /** Der bei einer praktischen Aufgabe tatsaechlich erreichte Loesungszweig. */
  lastSolvedBranch?: SolvedBranch | null;
  /** Was die letzte Entscheidung an den Werten tatsaechlich veraendert hat. */
  bookedEffects?: EventEffects | null;
  characters: Record<string, string>;
  onChoice: (choice: EventChoice) => void;
  onScenarioChoice: (choice: ScenarioChoice) => void;
  onContinue: () => void;
  onTerminalSolved: (
    skillGain: Partial<Skills>,
    setsFlags?: string[],
    solutionEffects?: EventEffects,
    branch?: SolvedBranch
  ) => void;
  onTerminalCancel: () => void;
  onTerminalFlagsSet: (flags: string[]) => void;
  onLevelEingabe?: () => void;
  onSave?: () => void;
  onLoad?: () => void;
  /** learning mode only: explicit next-step CTAs on the result screen */
  learningResultCtas?: LearningResultCtas;
  /** one-time free-play → learning nudge on the (standard) result screen */
  learningNudge?: { onDismiss: () => void };
  /** hierarchical back affordance, resolved by App so ESC and this button match */
  backAction?: BackAction | null;
  onBack?: () => void;
  /** Ein Dialog liegt ueber dem Spiel: nichts dahinter reagiert auf Tasten. */
  inputBlocked?: boolean;
}

export function GameScreen({
  state,
  phase,
  contentType,
  currentEvent,
  currentScenario,
  lastChoice,
  lastScenarioChoice,
  lastSolvedBranch,
  bookedEffects,
  characters,
  onChoice,
  onScenarioChoice,
  onContinue,
  onTerminalSolved,
  onTerminalCancel,
  onTerminalFlagsSet,
  onLevelEingabe,
  onSave,
  onLoad,
  learningResultCtas,
  learningNudge,
  backAction,
  onBack,
  inputBlocked = false,
}: GameScreenProps) {
  const isStoryMode = state.isStoryMode;

  // Opt-in procedural sound: default muted, [M] toggles, persisted in localStorage.
  const [soundOn, setSoundOn] = useState(soundEngine.isEnabled());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phase === 'terminal' || inputBlocked) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        setSoundOn(soundEngine.toggle());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, inputBlocked]);

  // Cinema-beat state: fullscreen chapter title cards + key-event beats
  const prevChapterRef = useRef<string | null>(null);
  const seenCinematicsRef = useRef<Set<string>>(new Set());
  const seenStingersRef = useRef<Set<string>>(new Set());
  const [cinematic, setCinematic] = useState<{ kicker: string; title: string; image: string } | null>(null);
  const dismissCinematic = useCallback(() => setCinematic(null), []);

  const currentChapterId = state.storyState?.currentChapter;

  // Show a chapter title card whenever the story advances to a new chapter.
  useEffect(() => {
    if (!isStoryMode || !currentChapterId) return;
    const prev = prevChapterRef.current;
    prevChapterRef.current = currentChapterId;
    // First chapter shows no card: prevChapterRef is null on story entry (the
    // fresh-start intro is handled separately). CHAPTER_ART[ch01] is only used
    // if a later flow re-enters ch01.
    if (prev === null || prev === currentChapterId) return;
    const chapter = adventureChapters.find((c) => c.id === currentChapterId);
    const image = CHAPTER_ART[currentChapterId];
    if (!chapter || !image) return;
    const num = parseInt(currentChapterId.match(/^ch(\d+)/)?.[1] ?? '', 10);
    setCinematic({
      kicker: Number.isNaN(num) ? '' : `KAPITEL ${num}`,
      title: chapter.title,
      image,
    });
  }, [isStoryMode, currentChapterId]);

  // Show a fullscreen beat before key story events (once each).
  // When a cinematic event coincides with a chapter entry (ch09_attack's first
  // beat adv_ransomware_strike, ch11_truth's first beat adv_attacker_identity),
  // both this effect and the chapter-change effect above set `cinematic` in the
  // same commit. This effect is declared second, so its last write wins and the
  // event beat intentionally takes precedence over the "KAPITEL N" card — ch09
  // shares the same art anyway, and ch11 is meant to enter on the "23:47" beat.
  const currentEventId = currentEvent?.id;
  useEffect(() => {
    if (!isStoryMode || !currentEventId) return;
    const image = CINEMATIC_EVENTS[currentEventId];
    if (!image || seenCinematicsRef.current.has(currentEventId)) return;
    seenCinematicsRef.current.add(currentEventId);
    setCinematic({ kicker: '', title: currentEvent?.title ?? '', image });
  }, [isStoryMode, currentEventId, currentEvent]);

  // Alarm-Stinger when an incident/compromise event first mounts (opt-in; no-op
  // if muted). Idempotent per event id — StrictMode double-mount and back-nav
  // to a seen incident must not replay it.
  useEffect(() => {
    if (!isStoryMode || !currentEventId || !currentEvent) return;
    if (cueForEvent(currentEvent.tags) === 'stinger' && !seenStingersRef.current.has(currentEventId)) {
      seenStingersRef.current.add(currentEventId);
      soundEngine.stinger();
    }
  }, [isStoryMode, currentEventId, currentEvent]);

  // Handle keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!inputBlocked && phase === 'result' && e.key === 'Enter') {
        onContinue();
      }
      // Terminal-ESC (cancel-level) is handled by App's central back-nav
      // listener via resolveBack, so it is NOT duplicated here. The Terminal's
      // own visible [ESC] Abbrechen button still calls onTerminalCancel.
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [phase, onContinue, inputBlocked]);

  // Get terminal / GUI context from either event or scenario
  const terminalContext = currentEvent?.terminalContext || currentScenario?.terminalContext;
  const guiContext = currentEvent?.guiContext || currentScenario?.guiContext;

  // Learning-mode header shows track-local progress. The hub is nonlinear across
  // ~47 levels, so a global "Lektion N/total" is meaningless. Instead we locate
  // the current level in its track and show e.g. "SSH & Remote-Zugriff · 2/3"
  // (core levels), or "… · ★" for an optional side level. When the level isn't
  // in any track, the lesson indicator is omitted.
  const currentTrackEventId = currentEvent?.id ?? currentScenario?.id;
  const trackPos = currentTrackEventId ? getTrackPosition(currentTrackEventId) : null;
  const lessonLabel = trackPos
    ? trackPos.isOptional
      ? `${trackPos.trackTitle} · ★`
      : `${trackPos.trackTitle} · ${trackPos.indexInTrack}/${trackPos.coreCount}`
    : undefined;
  // Percent shows COMPLETION, counted from state.completedEvents — not the
  // level's position, which lags on the result screen (closeTerminal pushes
  // the solved level BEFORE the result phase renders, so the just-finished
  // level already counts there). Single-level tracks (e.g. the Finale) hide
  // the bar — 0% would only confuse.
  const lessonProgressPercent =
    trackPos && !trackPos.isOptional && trackPos.coreCount > 1
      ? Math.round(
          ((countCompletedCoreLevels(currentTrackEventId!, state.completedEvents) ?? 0) /
            trackPos.coreCount) *
            100
        )
      : undefined;

  // Quest summary shown in the terminal's persistent task panel
  const terminalTask =
    extractTaskText(currentEvent?.description) ??
    extractTaskText(currentScenario?.flavorText);

  if (phase === 'terminal' && (terminalContext || guiContext)) {
    return (
      <div className="min-h-screen p-4 flex flex-col relative z-10">
        <div className="mb-4">
          <StatsBar state={state} lessonLabel={lessonLabel} lessonProgressPercent={lessonProgressPercent} imLevel />
        </div>
        <div className="min-w-0 flex-1">
          <Suspense
            fallback={
              <div className="border border-terminal-border p-4 text-center">
                <div className="text-terminal-green animate-pulse">Wird geladen...</div>
              </div>
            }
          >
            {guiContext ? (
              <WindowsLevel
                context={guiContext}
                onSolved={onTerminalSolved}
                onCancel={onTerminalCancel}
                onEingabe={onLevelEingabe}
                inputBlocked={inputBlocked}
                gameMode={state.gameMode}
                briefingOverride={
                  guiContext.briefingVariants?.find((v) => state.flags[v.flag])?.briefing
                }
              />
            ) : (
              <Terminal
                context={terminalContext!}
                task={terminalTask}
                onSolved={onTerminalSolved}
                onCancel={onTerminalCancel}
                onFlagsSet={onTerminalFlagsSet}
                onEingabe={onLevelEingabe}
                gameMode={state.gameMode}
              />
            )}
          </Suspense>
        </div>
      </div>
    );
  }

  // Story mode layout - minimal chrome, content over background
  if (isStoryMode) {
    const warnungen = getDefeatWarnings(state);
    // Mit Warnung ist die feste Kopfzeile hoeher; die Karten halten so viel
    // Abstand nach oben, dass sie nicht darunter verschwinden.
    const kopfAbstand = warnungen.length > 0 ? { '--story-kopf': `${6 + 3 * warnungen.length}rem` } : {};
    return (
      <div className="min-h-screen flex flex-col relative" style={kopfAbstand as CSSProperties}>
        {/* Floating stats bar at top */}
        <div data-testid="story-kopf" className="fixed top-0 left-0 right-0 z-20 p-3">
          <div className="max-w-3xl mx-auto">
            <div className="bg-black/90 backdrop-blur-sm rounded-lg px-4 py-2 border border-terminal-green/20">
              <div className="flex justify-between items-center text-sm">
                <span className="text-terminal-green/70">
                  Woche {state.currentWeek} / Tag {state.currentDay}
                </span>
                <div className="flex gap-4 text-terminal-green/70">
                  <span>Stress: {state.stress}%</span>
                  <span>Compliance: {state.compliance}%</span>
                </div>
              </div>
              <DefeatWarnings warnings={warnungen} className="mt-2" />
            </div>
          </div>
        </div>

        {/* Fullscreen cinema beat (chapter title / key-event) */}
        {cinematic && (
          <ChapterCard {...cinematic} onDone={dismissCinematic} />
        )}

        {/* Main content area */}
        <div className="flex-1">
          {!cinematic && phase === 'playing' && contentType === 'event' && currentEvent && (
            <EventCard
              event={currentEvent}
              state={state}
              onChoice={onChoice}
              inputBlocked={inputBlocked}
              characters={characters}
            />
          )}

          {!cinematic && phase === 'playing' && contentType === 'scenario' && currentScenario && (
            <div className="relative z-10 min-h-screen flex flex-col justify-end p-4 pb-16">
              <div className="flex-1 min-h-[var(--story-kopf,5rem)]" />
              <div className="max-w-3xl mx-auto w-full">
                <div className="bg-black/85 backdrop-blur-md border border-terminal-green/40 rounded-lg p-5">
                  <ScenarioCard
                    scenario={currentScenario}
                    onChoice={onScenarioChoice}
                    inputBlocked={inputBlocked}
                  />
                </div>
              </div>
            </div>
          )}

          {phase === 'result' && contentType === 'event' && lastChoice && (
            <div className="relative z-10 min-h-screen flex flex-col justify-end p-4 pb-16">
              <div className="flex-1 min-h-[var(--story-kopf,5rem)]" />
              <div className="max-w-3xl mx-auto w-full">
                <div className="bg-black/85 backdrop-blur-md border border-terminal-green/40 rounded-lg overflow-hidden">
                  <ResultScreen
                    choice={lastChoice}
                    onContinue={onContinue}
                    characters={characters}
                    mentorNote={currentEvent?.mentorNote}
                    mentorModeEnabled={state.mentorModeEnabled}
                    isStoryMode={true}
                    learningCtas={learningResultCtas}
                    solvedBranch={lastSolvedBranch}
                    bookedEffects={bookedEffects}
                  />
                </div>
              </div>
            </div>
          )}

          {phase === 'result' && contentType === 'scenario' && lastScenarioChoice && (
            <div className="relative z-10 min-h-screen flex flex-col justify-end p-4 pb-16">
              <div className="flex-1 min-h-[var(--story-kopf,5rem)]" />
              <div className="max-w-3xl mx-auto w-full">
                <div className="bg-black/85 backdrop-blur-md border border-terminal-green/40 rounded-lg p-5">
                  <ScenarioResultScreen
                    choice={lastScenarioChoice}
                    bsiReference={currentScenario?.bsiReference}
                    onContinue={onContinue}
                    solvedBranch={lastSolvedBranch}
                    bookedEffects={bookedEffects}
                  />
                </div>
              </div>
            </div>
          )}

          {phase === 'playing' && !currentEvent && !currentScenario && (
            <div className="relative z-10 min-h-screen flex items-center justify-center p-4">
              <div className="bg-black/85 backdrop-blur-md border border-terminal-green/40 rounded-lg p-8 text-center">
                <div className="text-gray-300 mb-4">Kein Ereignis verfügbar.</div>
                <button
                  onClick={onContinue}
                  className="px-6 py-3 bg-terminal-green/20 border border-terminal-green rounded hover:bg-terminal-green/30 transition-colors"
                >
                  [ENTER] Nächster Tag
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Back affordance (only while a card is active — never on result) */}
        {backAction && onBack && !cinematic && (
          <div className="fixed bottom-3 left-3 z-30 rounded bg-black/90 px-2">
            <BackButton label={backAction.label} onClick={onBack} />
          </div>
        )}

        {/* Dezenter Sound-Hinweis (nur Story-Layout). Neben der Karte, nicht
            darauf: mittig lag er ueber der letzten Antwort. Ohne freien Rand
            entfaellt er — dort fehlt meist auch die Taste. */}
        <div className="fixed bottom-3 right-3 z-20 hidden rounded bg-black/85 px-2 py-1 text-xs text-terminal-green/70 pointer-events-none lg:block">
          [M] Sound {soundOn ? 'an' : 'aus'}
        </div>
      </div>
    );
  }

  // Standard mode layout
  return (
    <div className="min-h-screen p-4 flex flex-col">
      <div className="mb-4">
        <StatsBar state={state} lessonLabel={lessonLabel} lessonProgressPercent={lessonProgressPercent} />
      </div>

      <div className="min-w-0 flex-1">
        {/* Event display */}
        {phase === 'playing' && contentType === 'event' && currentEvent && (
          <EventCard
            event={currentEvent}
            state={state}
            onChoice={onChoice}
            inputBlocked={inputBlocked}
            characters={characters}
          />
        )}

        {/* Scenario display */}
        {phase === 'playing' && contentType === 'scenario' && currentScenario && (
          <ScenarioCard
            scenario={currentScenario}
            onChoice={onScenarioChoice}
            inputBlocked={inputBlocked}
          />
        )}

        {/* Event result */}
        {phase === 'result' && contentType === 'event' && lastChoice && (
          <ResultScreen
            choice={lastChoice}
            onContinue={onContinue}
            characters={characters}
            mentorNote={currentEvent?.mentorNote}
            mentorModeEnabled={state.mentorModeEnabled}
            learningCtas={learningResultCtas}
            learningNudge={learningNudge}
            solvedBranch={lastSolvedBranch}
            bookedEffects={bookedEffects}
          />
        )}

        {/* Scenario result */}
        {phase === 'result' && contentType === 'scenario' && lastScenarioChoice && (
          <ScenarioResultScreen
            choice={lastScenarioChoice}
            bsiReference={currentScenario?.bsiReference}
            onContinue={onContinue}
            solvedBranch={lastSolvedBranch}
            bookedEffects={bookedEffects}
          />
        )}

        {/* No content available */}
        {phase === 'playing' && !currentEvent && !currentScenario && (
          <div className="border border-terminal-border p-8 text-center">
            <div className="text-terminal-green-dim mb-4">Kein Ereignis verfügbar.</div>
            <button
              onClick={onContinue}
              className="p-3 border border-terminal-green hover:bg-terminal-bg-highlight"
            >
              [ENTER] Nächster Tag
            </button>
          </div>
        )}
      </div>

      {/* Footer with save/load hints — wraps so week/day, the back control and
          the save hints never get pushed off a narrow screen. */}
      <div className="mt-4 pt-2 border-t border-terminal-border text-sm text-terminal-green-muted flex flex-wrap justify-between items-center gap-x-4 gap-y-1">
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>Woche {state.currentWeek} / Tag {state.currentDay}</span>
          {backAction && onBack && (
            <BackButton label={backAction.label} onClick={onBack} />
          )}
        </span>
        <span>
          {onSave && (
            <button onClick={onSave} className="hover:text-terminal-info mr-4">
              [S] Speichern
            </button>
          )}
          {onLoad && (
            <button onClick={onLoad} className="hover:text-terminal-info">
              [L] Laden
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
