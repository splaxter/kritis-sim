import type { EventEffects } from '@kritis/shared';

// Dieselben Namen wie in der Statusleiste: Was hier steigt, steigt dort.
const LABELS: Record<string, string> = {
  netzwerk: 'Netzwerk',
  linux: 'Linux',
  windows: 'Windows',
  security: 'Security',
  troubleshooting: 'Troubleshoot',
  softSkills: 'Soft Skills',
  chef: 'Chef',
  gf: 'GF',
  kaemmerer: 'Kämmerer',
  fachabteilung: 'Fachabtlg.',
  kollegen: 'Kollegen',
};

/** Die Zeilen des Auswirkungen-Kastens; leer, wenn sich nichts geaendert hat. */
export function effectItems(effects: EventEffects): JSX.Element[] {
  const items: JSX.Element[] = [];
  const add = (key: string, text: string, gut: boolean) =>
    items.push(
      <div key={key} className={gut ? 'text-terminal-success' : 'text-terminal-danger'}>{text}</div>
    );
  const mitVorzeichen = (n: number) => `${n > 0 ? '+' : ''}${n}`;

  for (const [key, value] of [
    ...Object.entries(effects.skills ?? {}),
    ...Object.entries(effects.relationships ?? {}),
  ]) {
    if (value) add(key, `${LABELS[key] ?? key} ${mitVorzeichen(value)}`, value > 0);
  }
  if (effects.stress) add('stress', `Stress ${mitVorzeichen(effects.stress)}`, effects.stress < 0);
  if (effects.budget) {
    const betrag = Math.abs(effects.budget).toLocaleString('de-DE');
    add('budget', `Budget ${effects.budget > 0 ? '+' : '-'}€${betrag}`, effects.budget > 0);
  }
  if (effects.compliance) {
    add('compliance', `Compliance ${mitVorzeichen(effects.compliance)}%`, effects.compliance > 0);
  }
  return items;
}
