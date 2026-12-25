import { describe, it, expect } from 'vitest';
import {
  getCampaign,
  listCampaigns,
  listVisibleCampaigns,
  findCampaignByUnlockCode,
  getRunLabel,
} from './index';

describe('campaign picker registry', () => {
  it('lists every registered campaign (derived from the registry, not a parallel list)', () => {
    const listed = listCampaigns().map((c) => c.id);
    // Every registered id must resolve through getCampaign — the guard against a
    // campaign that exists in the roster but can never be loaded.
    expect(listed).toEqual(['probation', 'kataster', 'audit-trail']);
    for (const id of listed) {
      expect(getCampaign(id).id, `${id} must resolve to itself`).toBe(id);
    }
  });

  it('every campaign carries its own non-empty menu copy', () => {
    for (const c of listCampaigns()) {
      expect(c.title.trim().length, `${c.id} title`).toBeGreaterThan(0);
      expect(c.menu.eyebrow.trim().length, `${c.id} eyebrow`).toBeGreaterThan(0);
      expect(c.menu.description.trim().length, `${c.id} description`).toBeGreaterThan(0);
      expect(c.menu.meta.trim().length, `${c.id} meta`).toBeGreaterThan(0);
      // A badge without styling would render as unstyled text.
      if (c.menu.badge) expect(c.menu.badgeClass, `${c.id} badge needs a class`).toBeTruthy();
    }
  });

  /**
   * Der Befund, aus dem dieser Guard entstand: DAS KATASTER stand mit
   * „Hands-on (Terminal & Kataster)" im Picker — und im Quelltext sogar mit
   * „die zugaenglichste der drei Kampagnen, wenig Vorwissen noetig". Das erste
   * Level verlangt aber `find`, `wc -l`, `grep -r`, `cat` UND eine Umlenkung
   * (`echo … >> datei`), weil die Shell keinen Editor hat. „Hands-on" sagt, wie
   * viel gespielt wird; es sagt nicht, was man dafuer koennen muss.
   *
   * Die Regel ist deshalb an den INHALT gebunden, nicht an eine Liste von ids:
   * wer Terminal-Level hat, sagt vorher, dass man tippen koennen muss.
   * GUI-Level zaehlen bewusst nicht — die erklaeren sich am Bildschirm selbst.
   */
  it('jede Kampagne mit Terminal-Leveln nennt ihre Voraussetzung — und nur die', () => {
    for (const c of listCampaigns()) {
      const terminalLevels = [...c.storyEvents, ...c.sidequestEvents].filter(
        (e) => e.terminalContext
      ).length;
      if (terminalLevels > 0) {
        expect(
          c.menu.prerequisite?.trim(),
          `${c.id} hat ${terminalLevels} Terminal-Level und muesste sagen, was man dafuer koennen muss`
        ).toBeTruthy();
      } else {
        expect(
          c.menu.prerequisite,
          `${c.id} hat kein Terminal-Level — eine Huerde anzukuendigen, die es nicht gibt, schreckt umsonst ab`
        ).toBeUndefined();
      }
    }
  });

  it('die Voraussetzung steht in der Karte, nicht in der Faktenzeile', () => {
    // Sonst waere der Guard oben mit einem angehaengten Wort in `meta` zu
    // erfuellen — und die Zeile wuerde im Kleingedruckten verschwinden.
    for (const c of listCampaigns()) {
      if (!c.menu.prerequisite) continue;
      expect(c.menu.meta, `${c.id}`).not.toContain(c.menu.prerequisite);
      expect(c.menu.description, `${c.id}`).not.toContain(c.menu.prerequisite);
    }
  });

  it('die Nummern im Picker laufen lückenlos ab 1 — mit und ohne die geheime Kampagne', () => {
    // „KAMPAGNE 1" neben „KAMPAGNE 3" sah wie ein Fehler aus und verriet
    // zugleich, dass etwas fehlt.
    for (const freigeschaltet of [[], ['audit-trail']]) {
      const nummern = listVisibleCampaigns(freigeschaltet).map((c) =>
        Number(/^KAMPAGNE (\d+)/.exec(c.menu.eyebrow)?.[1])
      );
      expect(nummern).toEqual(nummern.map((_, i) => i + 1));
    }
  });

  it('eine Voraussetzung schickt niemanden in eine Kampagne ohne Terminal', () => {
    // DAS KATASTER riet ohne CLI-Erfahrung zu Kampagne 1. Die hat kein einziges
    // Terminal-Level; die Lektionen stehen in der Einsteiger-Simulation.
    for (const c of listCampaigns()) {
      for (const [, nr] of (c.menu.prerequisite ?? '').matchAll(/Kampagne (\d+)/g)) {
        const ziel = listCampaigns().find((k) => k.menu.eyebrow.startsWith(`KAMPAGNE ${nr}`));
        expect(
          ziel?.storyEvents.some((e) => e.terminalContext),
          `${c.id} verweist für Terminal-Grundlagen auf Kampagne ${nr}`
        ).toBe(true);
      }
    }
  });

  it('hides AUDIT TRAIL from the picker until it is unlocked', () => {
    // The normal player sees the two OPEN campaigns; the secret one is absent
    // from the list entirely (not disabled, not greyed out — invisible).
    const open = ['probation', 'kataster'];
    expect(listVisibleCampaigns().map((c) => c.id)).toEqual(open);
    expect(listVisibleCampaigns([]).map((c) => c.id)).toEqual(open);
    // An unrelated unlock id must not reveal it either.
    expect(listVisibleCampaigns(['something-else']).map((c) => c.id)).toEqual(open);
    // Unlocked, it follows the open ones, so their numbers never move.
    expect(listVisibleCampaigns(['audit-trail']).map((c) => c.id)).toEqual([
      'probation',
      'kataster',
      'audit-trail',
    ]);
  });

  it('exactly one campaign is secret — DAS KATASTER is open by design', () => {
    const hidden = listCampaigns().filter((c) => c.hidden).map((c) => c.id);
    expect(hidden).toEqual(['audit-trail']);
    // Ein zweites Geheimnis haette das erste entwertet: DAS KATASTER ist die
    // zugaenglichste der drei Kampagnen und soll gefunden werden.
    expect(getCampaign('kataster').hidden).toBeUndefined();
    expect(getCampaign('kataster').unlockCode).toBeUndefined();
  });

  it('every hidden campaign declares an unlock code, and no visible one does', () => {
    for (const c of listCampaigns()) {
      if (c.hidden) {
        // Without a code a hidden campaign would be unreachable through the menu.
        expect(c.unlockCode?.trim(), `${c.id} needs an unlockCode`).toBeTruthy();
      } else {
        expect(c.unlockCode, `${c.id} is visible and must not carry a code`).toBeUndefined();
      }
    }
  });

  it('the unlock code resolves only for the hidden campaign, case-insensitively', () => {
    expect(findCampaignByUnlockCode('trick17')?.id).toBe('audit-trail');
    expect(findCampaignByUnlockCode('TrIcK17')?.id).toBe('audit-trail');
    // Matched on the END of the buffer: stray keys before the code are tolerated.
    expect(findCampaignByUnlockCode('xyzqtrick17')?.id).toBe('audit-trail');
    // …but not after it, and not for a partial or empty buffer.
    expect(findCampaignByUnlockCode('trick17x')).toBeNull();
    expect(findCampaignByUnlockCode('trick1')).toBeNull();
    expect(findCampaignByUnlockCode('')).toBeNull();
    // A campaign title/id is not a code — guessing the name must not work.
    expect(findCampaignByUnlockCode('audit-trail')).toBeNull();
    expect(findCampaignByUnlockCode('probation')).toBeNull();
  });

  it('hiding is a menu concern only — a hidden campaign still loads by id', () => {
    // An existing save (or a resume) must never depend on the unlock state.
    expect(getCampaign('audit-trail').id).toBe('audit-trail');
    expect(getCampaign('audit-trail').chapters.length).toBeGreaterThan(0);
  });

  it('campaign titles and descriptions are distinct (no copy-paste leftovers)', () => {
    const titles = listCampaigns().map((c) => c.title);
    const descriptions = listCampaigns().map((c) => c.menu.description);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });
});

describe('run label', () => {
  it('names a story run by its CAMPAIGN, not by the shared story mode', () => {
    expect(getRunLabel('story', 'audit-trail').name).toBe('Story: Audit Trail');
    expect(getRunLabel('story', 'audit-trail').name).not.toContain('Probezeit');
  });

  it('probation is unchanged — byte-identical to the story mode name', () => {
    // The label refactor must not alter a single probation pixel.
    expect(getRunLabel('story', 'probation').name).toBe('Story: Die Probezeit');
    expect(getRunLabel('story', 'probation').icon).toBe('📖');
  });

  it('non-story modes keep their mode name (no campaign leaks in)', () => {
    expect(getRunLabel('beginner').name).not.toContain('Story');
    expect(getRunLabel('kritis').name).not.toContain('Probezeit');
    // A stale campaignId on a non-story run must not rename it either.
    expect(getRunLabel('learning', 'audit-trail').name).toBe(getRunLabel('learning').name);
  });

  it('falls back to the mode name when a story run has no campaign yet', () => {
    expect(getRunLabel('story').name).toBe('Story: Die Probezeit');
  });
});
