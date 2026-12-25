import { it, expect } from 'vitest';
import { levelKatalog } from './levelKatalog';
import { extractTaskText } from '../components/GameScreen/extractTaskText';
import { allEvents } from '../content/events';
import { learningPathEvents } from '../content/events/learning-path';
import { getAllScenarios } from '../content/packs';
import { getCampaign } from '../content/campaigns';

/**
 * Im Terminal ist die Karte mit der Beschreibung weg. Ohne Auftrag im
 * Aufgabenfeld sitzt der Spieler vor einem blinkenden Cursor — so begann
 * ausgerechnet Lektion 1, und mit ihr vierzehn weitere Level.
 */
it('kein Terminal-Level startet ohne sichtbaren Auftrag', () => {
  const texte = new Map<string, string>();
  for (const e of [...allEvents, ...learningPathEvents]) texte.set(e.id, e.description);
  for (const id of ['probation', 'audit-trail', 'kataster'] as const) {
    const k = getCampaign(id);
    for (const e of [...k.storyEvents, ...k.sidequestEvents]) texte.set(e.id, e.description);
  }
  for (const s of getAllScenarios()) texte.set(s.id, s.flavorText);

  const level = levelKatalog().filter((l) => l.terminalContext);
  expect(level.length).toBeGreaterThan(80);
  const ohne = level
    .filter((l) => !(l.terminalContext!.taskText ?? extractTaskText(texte.get(l.id))))
    .map((l) => l.id);
  expect(ohne).toEqual([]);
});
