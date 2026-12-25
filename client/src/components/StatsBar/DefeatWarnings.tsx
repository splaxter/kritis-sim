import type { DefeatWarning } from './bands';

/** Hinweis auf eine nahende Niederlage. Nur das Kritische ist rot, und nur sein Zeichen pulsiert. */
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
              ? 'text-terminal-danger'
              : 'text-terminal-warning'
          }
        >
          {w.stufe === 'kritisch' && <span aria-hidden="true" className="animate-pulse">⚠ </span>}
          {w.text}
        </div>
      ))}
    </div>
  );
}
