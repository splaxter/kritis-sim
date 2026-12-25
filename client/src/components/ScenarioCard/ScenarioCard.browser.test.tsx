import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ScenarioCard } from './index';
import { getAllScenarios } from '../../content/packs';

const scenario = getAllScenarios().find((s) => s.id === 'INTERN-SC-011')!;

describe('ScenarioCard — die angezeigten Tasten tun etwas', () => {
  it.each([
    [['b'], 1],
    [['C'], 2],
    [['2'], 1],
    [['Enter'], 0],
    [['ArrowDown', 'Enter'], 1],
    [['ArrowUp', 'Enter'], 2],
  ])('%j waehlt Antwort %i', (tasten, index) => {
    const onChoice = vi.fn();
    render(<ScenarioCard scenario={scenario} onChoice={onChoice} />);
    for (const key of tasten) fireEvent.keyDown(window, { key });
    expect(onChoice).toHaveBeenCalledTimes(1);
    expect(onChoice).toHaveBeenCalledWith(scenario.choices[index]);
  });

  it('unter einem Dialog reagiert sie auf nichts', () => {
    const onChoice = vi.fn();
    render(<ScenarioCard scenario={scenario} onChoice={onChoice} inputBlocked />);
    for (const key of ['a', '1', 'ArrowDown', 'Enter']) fireEvent.keyDown(window, { key });
    expect(onChoice).not.toHaveBeenCalled();
  });

  it('Enter auf einem fremden Knopf waehlt keine Antwort', () => {
    const onChoice = vi.fn();
    render(<><button>Speichern</button><ScenarioCard scenario={scenario} onChoice={onChoice} /></>);
    screen.getByText('Speichern').focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    expect(onChoice).not.toHaveBeenCalled();
  });
});

describe('ScenarioCard — die Figur sagt, was zur Szene passt', () => {
  it('zeigt den Satz des Szenarios', () => {
    render(<ScenarioCard scenario={{ ...scenario, npcBark: 'Hast du kurz Zeit?' }} onChoice={vi.fn()} />);
    expect(screen.getByText(/Hast du kurz Zeit\?/)).toBeInTheDocument();
    expect(screen.getByText('Sabine Müller:')).toBeInTheDocument();
  });

  it('ohne Satz schweigt sie, statt einen Standardspruch zu würfeln', () => {
    render(<ScenarioCard scenario={{ ...scenario, npcBark: undefined }} onChoice={vi.fn()} />);
    expect(screen.queryByText('Sabine Müller:')).not.toBeInTheDocument();
  });
});
