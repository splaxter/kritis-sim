// client/src/components/ResultScreen/index.tsx
import { EventChoice, EventEffects, SolvedBranch } from '@kritis/shared';
import { NarrativeText } from '../NarrativeText';
import { MentorNote } from '../MentorNote';
import { formatNarrativeText } from '../../engine/formatNarrativeText';

/**
 * Learning-mode next-step CTAs. When present, the result screen shows ONE
 * explicit primary action (no auto-switch) plus a secondary "back to hub".
 * Computed by the caller against the post-completion state (the just-finished
 * level is already in completedEvents).
 */
export interface LearningResultCtas {
  /** track has a next playable level → primary "Nächste Lektion" */
  onNextLesson?: () => void;
  /** title of the next lesson's track, shown in parentheses on the CTA */
  nextLessonTrackTitle?: string;
  /** finale unlocked and not yet the finale/done → "Finale starten" */
  onStartFinale?: () => void;
  /** always available secondary (and the primary when the track is complete) */
  onBackToHub: () => void;
}

interface ResultScreenProps {
  /**
   * Der Loesungszweig, den der Spieler bei einer praktischen Aufgabe wirklich
   * erreicht hat. Ohne ihn endet der Lerntext einer Terminal- oder GUI-Aufgabe
   * im Level: der Spieler drueckt Enter und das Ergebnis zeigt nur noch die
   * Erzaehlung der Choice. Genau dasselbe Loch gab es auf dem Szenario-Weg.
   */
  solvedBranch?: SolvedBranch | null;
  choice: EventChoice;
  onContinue: () => void;
  characters?: Record<string, string>;
  mentorNote?: string;
  mentorModeEnabled?: boolean;
  isStoryMode?: boolean;
  /** learning mode only: explicit next-step CTAs instead of plain "Weiter" */
  learningCtas?: LearningResultCtas;
  /** one-time free-play → learning nudge; dismissed permanently on click */
  learningNudge?: { onDismiss: () => void };
}

export function ResultScreen({ choice, onContinue, characters = {}, mentorNote, mentorModeEnabled, isStoryMode, learningCtas, learningNudge, solvedBranch }: ResultScreenProps) {
  const renderEffects = (effects: EventEffects) => {
    const items: JSX.Element[] = [];

    if (effects.skills) {
      for (const [skill, value] of Object.entries(effects.skills)) {
        if (value) {
          const color = value > 0 ? 'text-terminal-success' : 'text-terminal-danger';
          const sign = value > 0 ? '+' : '';
          items.push(
            <div key={`skill-${skill}`} className={color}>
              {skill.charAt(0).toUpperCase() + skill.slice(1)} {sign}{value}
            </div>
          );
        }
      }
    }

    if (effects.relationships) {
      for (const [rel, value] of Object.entries(effects.relationships)) {
        if (value) {
          const color = value > 0 ? 'text-terminal-success' : 'text-terminal-danger';
          const sign = value > 0 ? '+' : '';
          items.push(
            <div key={`rel-${rel}`} className={color}>
              {rel.charAt(0).toUpperCase() + rel.slice(1)} {sign}{value}
            </div>
          );
        }
      }
    }

    if (effects.stress) {
      const color = effects.stress < 0 ? 'text-terminal-success' : 'text-terminal-danger';
      const sign = effects.stress > 0 ? '+' : '';
      items.push(
        <div key="stress" className={color}>
          Stress {sign}{effects.stress}
        </div>
      );
    }

    if (effects.budget) {
      const color = effects.budget > 0 ? 'text-terminal-success' : 'text-terminal-danger';
      const sign = effects.budget > 0 ? '+' : '';
      items.push(
        <div key="budget" className={color}>
          Budget {sign}€{Math.abs(effects.budget).toLocaleString('de-DE')}
        </div>
      );
    }

    if (effects.compliance) {
      const color = effects.compliance > 0 ? 'text-terminal-success' : 'text-terminal-danger';
      const sign = effects.compliance > 0 ? '+' : '';
      items.push(
        <div key="compliance" className={color}>
          Compliance {sign}{effects.compliance}%
        </div>
      );
    }

    return items;
  };

  /**
   * Ein GUI- oder Terminal-Level trägt seine Belohnung im skillGain der Lösung,
   * nicht in den Effekten der Start-Auswahl — dessen `effects` sind dann leer.
   * Ohne diese Prüfung stand über dem leeren Raster trotzdem „AUSWIRKUNGEN".
   * Beim Durchspielen von „Der erste Eintrag" gefunden.
   */
  const effectItems = renderEffects(choice.effects);

  // Learning-mode next-step CTAs: exactly one primary action + secondary hub.
  // Primary is "Nächste Lektion" if the track continues, else "Zurück zum
  // Lernpfad". "Finale starten" is offered additionally when unlocked.
  const renderLearningCtas = (ctas: LearningResultCtas) => {
    const hasNext = !!ctas.onNextLesson;
    return (
      <div className="space-y-2">
        {hasNext ? (
          <button
            onClick={ctas.onNextLesson}
            className="w-full p-3 border border-terminal-green hover:bg-terminal-bg-highlight transition-colors text-center"
          >
            Nächste Lektion{ctas.nextLessonTrackTitle ? ` (${ctas.nextLessonTrackTitle})` : ''}
          </button>
        ) : (
          <button
            onClick={ctas.onBackToHub}
            className="w-full p-3 border border-terminal-green hover:bg-terminal-bg-highlight transition-colors text-center"
          >
            Zurück zum Lernpfad
          </button>
        )}

        {ctas.onStartFinale && (
          <button
            onClick={ctas.onStartFinale}
            className="w-full p-3 border border-terminal-info hover:bg-terminal-bg-highlight transition-colors text-center"
          >
            Finale starten
          </button>
        )}

        {/* Always a secondary "back to hub" (skip if it's already the primary). */}
        {hasNext && (
          <button
            onClick={ctas.onBackToHub}
            className="w-full p-2 border border-terminal-border text-terminal-green-dim hover:border-terminal-green transition-colors text-center text-sm"
          >
            Zurück zum Lernpfad
          </button>
        )}
      </div>
    );
  };

  // Story mode styling
  if (isStoryMode) {
    return (
      <div className="p-5">
        <div className="text-terminal-success text-lg mb-3 flex items-center gap-2">
          <span className="text-xl">✓</span> Entscheidung getroffen
        </div>

        {/* Auch im Story-Modus: Der Befund einer geloesten Aufgabe gehoert auf
            den Ergebnisbildschirm. Dieser Zweig kehrt VOR dem Standard-Layout
            zurueck — beim ersten Anlauf war er deshalb uebersehen worden, und
            Kampagnen-Level verloren ihren Abschlussbefund weiterhin. */}
        {solvedBranch?.resultText && (
          <div className="bg-terminal-success/10 border-l-4 border-terminal-success p-4 mb-5 rounded-r">
            <div className="text-terminal-success text-sm font-medium mb-1">Befund</div>
            <div className="text-gray-200 leading-relaxed whitespace-pre-wrap">
              <NarrativeText text={solvedBranch.resultText} />
            </div>
          </div>
        )}

        <div className="mb-5 text-gray-200 leading-relaxed whitespace-pre-wrap">
          <NarrativeText text={formatNarrativeText(choice.resultText, characters)} />
        </div>

        {choice.teachingMoment && (
          <div className="bg-terminal-info/10 border-l-4 border-terminal-info p-4 mb-5 rounded-r">
            <div className="text-terminal-info text-sm font-medium mb-1">Lerneffekt</div>
            <div className="text-gray-300 text-sm">
              <NarrativeText text={choice.teachingMoment} />
            </div>
            {choice.unlocks && choice.unlocks.length > 0 && (
              <div className="mt-2 text-terminal-success text-sm">
                Neuer Befehl: {choice.unlocks.join(', ')}
              </div>
            )}
          </div>
        )}

        {mentorNote && (
          <MentorNote note={mentorNote} isEnabled={mentorModeEnabled} />
        )}

        {effectItems.length > 0 && (
          <div className="bg-black/30 rounded p-4 mb-5">
            <div className="text-gray-400 text-xs uppercase tracking-wider mb-2">Auswirkungen</div>
            <div className="grid grid-cols-2 gap-2 text-sm">{effectItems}</div>
          </div>
        )}

        {learningCtas ? (
          renderLearningCtas(learningCtas)
        ) : (
          <button
            onClick={onContinue}
            className="w-full py-3 bg-terminal-green/20 border border-terminal-green rounded hover:bg-terminal-green/30 transition-colors text-center text-white"
          >
            Weiter [Enter]
          </button>
        )}
      </div>
    );
  }

  // Standard mode styling
  return (
    <div className="border border-terminal-border p-6">
      <div className="text-terminal-success text-xl mb-4">
        ✓ ENTSCHEIDUNG GETROFFEN
      </div>

      {/* Was bei der praktischen Aufgabe herausgekommen ist — bleibt stehen,
          statt mit dem Level zu verschwinden. */}
      {solvedBranch?.resultText && (
        <div className="border border-terminal-success p-4 mb-6">
          <div className="text-terminal-success mb-2">- BEFUND -</div>
          <div className="text-terminal-green-dim leading-relaxed whitespace-pre-wrap">
            <NarrativeText text={solvedBranch.resultText} />
          </div>
        </div>
      )}

      <div className="mb-6 text-terminal-green-dim leading-relaxed whitespace-pre-wrap">
        <NarrativeText text={formatNarrativeText(choice.resultText, characters)} />
      </div>

      {choice.teachingMoment && (
        <div className="border border-terminal-info p-4 mb-6">
          <div className="text-terminal-info mb-2">- LERNEFFEKT -</div>
          <div className="text-terminal-green-dim">
            <NarrativeText text={choice.teachingMoment} />
          </div>
          {choice.unlocks && choice.unlocks.length > 0 && (
            <div className="mt-2 text-terminal-success">
              Neuer Befehl gelernt: {choice.unlocks.join(', ')}
            </div>
          )}
        </div>
      )}

      {mentorNote && (
        <MentorNote note={mentorNote} isEnabled={mentorModeEnabled} />
      )}

      {effectItems.length > 0 && (
        <div className="border border-terminal-border p-4 mb-6">
          <div className="text-terminal-green-dim mb-2">- AUSWIRKUNGEN -</div>
          <div className="grid grid-cols-2 gap-2">{effectItems}</div>
        </div>
      )}

      {learningNudge && (
        <div className="border border-terminal-info/50 p-4 mb-6 text-sm">
          <div className="text-terminal-info mb-1">- TIPP -</div>
          <div className="text-terminal-green-dim">
            Terminal- und Windows-Aufgaben kannst du im <span className="text-terminal-green">Lernmodus</span> in
            Ruhe üben — ohne Zeitdruck, mit Hinweisen und Schritt für Schritt. Du erreichst ihn
            im Hauptmenü über <span className="text-terminal-green">[LERNBEREICH]</span>.
          </div>
          <button
            onClick={learningNudge.onDismiss}
            className="mt-3 text-terminal-green-muted hover:text-terminal-green underline text-xs"
          >
            Verstanden, nicht mehr anzeigen
          </button>
        </div>
      )}

      {learningCtas ? (
        renderLearningCtas(learningCtas)
      ) : (
        <button
          onClick={onContinue}
          className="w-full p-3 border border-terminal-green hover:bg-terminal-bg-highlight transition-colors text-center"
        >
          [ENTER] Weiter
        </button>
      )}
    </div>
  );
}
