import { useEffect, useRef, useState } from 'react';
import { AsciiFrame } from '../TerminalUI';
import { beiMausbewegung } from '../../hooks/mausauswahl';

interface NewGameSelectModalProps {
  onSelectSimulation: () => void;
  onSelectStory: () => void;
  onClose: () => void;
}

interface ExperienceCard {
  id: string;
  index: string;
  eyebrow: string;
  title: string;
  description: string;
  meta: string;
  badge?: string;
  badgeClass?: string;
}

const EXPERIENCES: ExperienceCard[] = [
  {
    id: 'simulation',
    index: '01',
    eyebrow: 'DYNAMISCHER BETRIEB',
    title: 'Freie Simulation',
    description:
      'Dynamische IT-Wochen mit Hands-on-Aufgaben an Terminal & GUI, Szenarien und Ereignisketten — frei wählbare Herausforderung.',
    meta: 'Einsteiger · Standard · KRITIS',
    badge: 'EMPFOHLEN',
    badgeClass: 'border-terminal-info text-terminal-info',
  },
  {
    id: 'story',
    index: '02',
    eyebrow: 'STORY-KAMPAGNE',
    title: 'Story-Kampagne',
    description:
      'Zusammenhängende IT-Krimis mit Kapiteln, Beziehungen und mehreren Enden. Welche Kampagne du spielst, wählst du im nächsten Schritt.',
    // Deliberately count-free: a "N Kampagnen" line would advertise the hidden
    // campaign to a player who has not unlocked it (and would undercount for one
    // who has). The picker itself is the honest list.
    meta: 'Kapitel · Beziehungen · mehrere Enden',
    // No badge: the campaigns differ in difficulty (Probezeit casual, AUDIT
    // TRAIL hands-on), so one label here would misdescribe the other. Each
    // campaign carries its own badge in the campaign picker.
  },
];

export function NewGameSelectModal({
  onSelectSimulation,
  onSelectStory,
  onClose,
}: NewGameSelectModalProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const selectedIndexRef = useRef(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectOption = (index: number, moveFocus = false) => {
    selectedIndexRef.current = index;
    setSelectedIndex(index);
    if (moveFocus) optionRefs.current[index]?.focus();
  };

  // onClose is created inline by the parent; re-running this effect on a parent
  // re-render would reset focus and selection to the first card mid-interaction.
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    optionRefs.current[0]?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
      } else if (
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        // Die beiden Karten stehen auf dem Desktop NEBENeinander — Links/Rechts
        // ist dort die naheliegende Taste und tat vorher nichts. Gleiche
        // Belegung wie im Kampagnen-Picker, der dasselbe Layout hat.
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight'
      ) {
        event.preventDefault();
        const next = selectedIndexRef.current === 0 ? 1 : 0;
        selectOption(next, true);
      } else if (event.key === 'Tab') {
        const buttons = Array.from(dialogRef.current?.querySelectorAll('button') ?? []);
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, []);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Einsatzart wählen"
      className="fixed inset-0 z-50 flex overflow-y-auto overscroll-contain bg-black/85 p-4"
    >
      {/* m-auto (not items-center): auto margins collapse to 0 once the card is
          taller than the viewport, so the top stays scroll-reachable on phones. */}
      <div className="m-auto w-full min-w-0 max-w-2xl">
        <AsciiFrame title="NEUES SPIEL · EINSATZART" variant="info">
          <div className="space-y-3 p-4">
            <div className="flex items-center justify-between border-b border-terminal-border pb-3 text-xs tracking-[0.18em] text-terminal-green-dim">
              <span>EINSATZPROFIL AUSWÄHLEN</span>
              <span>SIM-BOOT / 01</span>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {EXPERIENCES.map((experience, index) => {
                const selected = selectedIndex === index;
                return (
                  <button
                    key={experience.id}
                    ref={(element) => { optionRefs.current[index] = element; }}
                    type="button"
                    aria-pressed={selected}
                    onClick={index === 0 ? onSelectSimulation : onSelectStory}
                    onMouseMove={beiMausbewegung(() => selectOption(index))}
                    onFocus={() => selectOption(index)}
                    className={`group relative min-h-52 overflow-hidden border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-terminal-green focus-visible:ring-offset-2 focus-visible:ring-offset-black ${
                      selected
                        ? 'border-terminal-green bg-terminal-green/10'
                        : 'border-terminal-border bg-black/20 hover:border-terminal-info hover:bg-terminal-info/5'
                    }`}
                  >
                    <div aria-hidden="true" className="absolute right-3 top-1 font-mono text-5xl font-bold text-terminal-green/10">
                      {experience.index}
                    </div>
                    <div className="relative flex h-full flex-col">
                      <div className="mb-5 text-[0.65rem] tracking-[0.2em] text-terminal-info">
                        {experience.eyebrow}
                      </div>
                      <div className="mb-2 flex items-start justify-between gap-3">
                        <h2 className="text-lg font-bold text-terminal-green">
                          {selected ? '> ' : ''}{experience.title}
                        </h2>
                        {experience.badge && (
                          <span className={`shrink-0 border px-1.5 py-0.5 text-[0.6rem] tracking-wider ${experience.badgeClass ?? ''}`}>
                            {experience.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-sm leading-relaxed text-terminal-green-dim">
                        {experience.description}
                      </p>
                      <div className="mt-auto border-t border-terminal-border/70 pt-3 text-xs text-terminal-green-muted">
                        {experience.meta}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* flex-wrap + gap: on a phone the hint text and the [ESC] control
                don't fit on one line — without wrapping the button is pushed
                past the right edge and scrolls the page sideways. */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-terminal-border pt-3 text-xs text-terminal-green-dim">
              <span>[↑↓] Auswahl · [Enter] Bestätigen</span>
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 border border-terminal-border px-3 py-1 hover:border-terminal-green focus-visible:ring-2 focus-visible:ring-terminal-green"
              >
                [ESC] Zurück
              </button>
            </div>
          </div>
        </AsciiFrame>
      </div>
    </div>
  );
}
