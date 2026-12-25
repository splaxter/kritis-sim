import type { DefeatWarning } from './bands';

/** Hinweis auf eine nahende Niederlage. Nur das Kritische ist rot und pulsiert. */
export function DefeatWarnings({ warnings, className = '' }: { warnings: DefeatWarning[]; className?: string }) {
  if (warnings.length === 0) return null;
  const kritisch = warnings[0].stufe === 'kritisch';
  return (
    <div
      role="status"
      aria-label="Warnung"
      className={`border px-3 py-1.5 text-sm ${kritisch ? 'border-terminal-danger' : 'border-terminal-warning'} ${className}`}
    >
      {warnings.map((w) => (
        <div
          key={w.text}
          className={
            w.stufe === 'kritisch'
              ? 'text-terminal-danger animate-pulse motion-reduce:animate-none'
              : 'text-terminal-warning'
          }
        >
          {w.text}
        </div>
      ))}
    </div>
  );
}
