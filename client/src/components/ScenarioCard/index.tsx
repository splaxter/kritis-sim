import { Scenario, ScenarioChoice } from '@kritis/shared';
import { getUrgencyColor, getUrgencyLabel } from '../../engine/scenarioEngine';
import { getContactById, getRandomCatchphrase } from '../../content/packs';
import { NarrativeText } from '../NarrativeText';
import { useState, useEffect, useRef } from 'react';
import { beiMausbewegung } from '../../hooks/mausauswahl';
import {
  Portrait,
  UrgencyBadge,
  CategoryIcon,
  NpcId,
} from '../GameAssets';

interface ScenarioCardProps {
  scenario: Scenario;
  onChoice: (choice: ScenarioChoice) => void;
  /** Ein Dialog liegt darueber: die Karte nimmt keine Tasten an. */
  inputBlocked?: boolean;
}

// Map NPC contact IDs to portrait IDs
const NPC_TO_PORTRAIT: Record<string, NpcId> = {
  // AMSE IT
  'AMSE-MARCO': 'marco',
  'AMSE-STEFAN': 'stefan',
  // Telekom
  'TELEKOM-THOMAS': 'thomas',
  'TELEKOM-SABINE': 'sabine',
  // Cloud365
  'CLOUD365-KEVIN': 'kevin',
  'CLOUD365-MARTIN': 'martin',
};

export function ScenarioCard({ scenario, onChoice, inputBlocked = false }: ScenarioCardProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => setSelectedIndex(0), [scenario.id]);

  // Dieselbe Bedienung wie bei Ereignissen (Pfeile, Enter, Ziffern) plus der
  // Buchstabe, der auf der Karte steht: `[A]` ist ein Versprechen.
  useEffect(() => {
    if (inputBlocked) return;
    const { choices } = scenario;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;

      const direkt =
        choices.find((c) => c.id.toLowerCase() === e.key.toLowerCase()) ??
        (/^[1-9]$/.test(e.key) ? choices[Number(e.key) - 1] : undefined);
      if (direkt) {
        e.preventDefault();
        onChoice(direkt);
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const schritt = e.key === 'ArrowUp' ? -1 : 1;
        const next = (selectedIndex + schritt + choices.length) % choices.length;
        setSelectedIndex(next);
        buttonRefs.current[next]?.scrollIntoView?.({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        // Steht der Fokus auf einem anderen Knopf (Speichern, Zurueck), gehoert
        // Enter diesem Knopf.
        const fokus = document.activeElement;
        const eigener = buttonRefs.current.some((b) => b !== null && b === fokus);
        if (fokus instanceof HTMLButtonElement && !eigener) return;
        e.preventDefault();
        onChoice(choices[selectedIndex]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [inputBlocked, scenario, selectedIndex, onChoice]);

  const [npcBark, setNpcBark] = useState<string | null>(null);

  // Get random catchphrase from involved NPC on mount
  useEffect(() => {
    if (scenario.involvedNpcs && scenario.involvedNpcs.length > 0) {
      const catchphrase = getRandomCatchphrase(scenario.involvedNpcs[0]);
      if (catchphrase) {
        setNpcBark(catchphrase);
      }
    }
  }, [scenario]);

  // Get NPC contact info for display
  const primaryNpc = scenario.involvedNpcs?.[0]
    ? getContactById(scenario.involvedNpcs[0])
    : null;

  // Get portrait ID for primary NPC
  const portraitId = scenario.involvedNpcs?.[0]
    ? NPC_TO_PORTRAIT[scenario.involvedNpcs[0]]
    : undefined;

  return (
    <div className="border border-terminal-border p-4">
      {/* Header with urgency and category — wraps so the difficulty stars don't
          run off a narrow screen. */}
      <div className="flex flex-wrap justify-between items-center gap-x-4 gap-y-1 mb-2 text-sm">
        <div className="flex items-center gap-2">
          <CategoryIcon category={scenario.category} size="sm" />
          <span className="text-terminal-green-dim">─ SZENARIO ─</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <UrgencyBadge urgency={scenario.urgency} />
          <span className="text-terminal-green-muted">
            Schwierigkeit: {'★'.repeat(scenario.difficulty)}{'☆'.repeat(5 - scenario.difficulty)}
          </span>
        </div>
      </div>

      {/* Title */}
      <h2 className="text-xl mb-4">&gt; {scenario.title}</h2>

      {/* NPC bark if available - now with portrait */}
      {npcBark && primaryNpc && (
        <div className="mb-4 p-3 border-l-2 border-terminal-info bg-terminal-bg-secondary flex gap-3 items-start">
          {portraitId && (
            <Portrait npcId={portraitId} size="sm" showName={false} />
          )}
          <div className="flex-1">
            <span className="text-terminal-info font-bold">{primaryNpc.name}:</span>
            <p className="text-terminal-green-dim italic mt-1">"<NarrativeText text={npcBark} />"</p>
          </div>
        </div>
      )}

      {/* Flavor text. break-words because pre-wrap only breaks at whitespace:
          long unbreakable tokens (mail addresses, hostnames, paths) otherwise
          overrun the card on narrow screens — and how much overruns depends on
          the platform's font metrics, so it shows up on CI before it shows up
          locally. min-w-0 keeps it shrinkable inside flex ancestors. */}
      <div className="min-w-0 whitespace-pre-wrap break-words mb-6 text-terminal-green-dim leading-relaxed">
        <NarrativeText text={scenario.flavorText} />
      </div>

      {/* Choices */}
      <div className="space-y-2">
        {scenario.choices.map((choice, index) => (
          <button
            key={choice.id}
            ref={(el) => { buttonRefs.current[index] = el; }}
            onClick={() => onChoice(choice)}
            onFocus={() => setSelectedIndex(index)}
            onMouseMove={beiMausbewegung(() => setSelectedIndex(index))}
            className={`w-full text-left p-3 border transition-colors ${
              index === selectedIndex
                ? 'bg-terminal-bg-highlight border-terminal-green'
                : 'border-terminal-border'
            }`}
          >
            <span className="text-terminal-green-dim">[{choice.id}]</span>{' '}
            <NarrativeText text={choice.text} />
          </button>
        ))}
      </div>

      <div className="mt-3 text-sm text-terminal-green-muted">
        [{scenario.choices[0]?.id}-{scenario.choices[scenario.choices.length - 1]?.id}] / [↑↓] [Enter] Auswählen
      </div>

      {/* Footer with category info */}
      <div className="mt-4 pt-2 border-t border-terminal-border flex justify-between text-sm text-terminal-green-muted">
        <span>
          Kategorie: {scenario.category.replace(/_/g, ' ')}
        </span>
        {scenario.bsiReference && (
          <span className="text-terminal-info">
            {scenario.bsiReference}
          </span>
        )}
      </div>
    </div>
  );
}
