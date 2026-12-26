import { NpcId, NpcEmotion, NPC_DISPLAY_NAMES } from './types';

interface PortraitProps {
  npcId: NpcId;
  emotion?: NpcEmotion;
  size?: 'sm' | 'md' | 'lg';
  showName?: boolean;
  className?: string;
}

const SIZE_CLASSES = {
  sm: 'w-12 h-12',
  md: 'w-20 h-20',
  lg: 'w-32 h-32',
};

// Portraets sind Textzeichnungen; Bilddateien gibt es nicht.
const ASCII_PORTRAITS: Record<NpcId, string> = {
  chef: `
┌─────────┐
│  ◠ _ ◠  │
│   ═══   │
│  ┌───┐  │
│  │IT │  │
└──┴───┴──┘`,
  gf: `
┌─────────┐
│  ◠ ◠    │
│   ─── G │
│ ╔═════╗ │
│ ║CHEF ║ │
└─╚═════╝─┘`,
  kaemmerer: `
┌─────────┐
│ □ _ □   │
│  ───    │
│ €€€€€€€ │
│ BUDGET  │
└─────────┘`,
  fachabteilung: `
┌─────────┐
│  ? ? ?  │
│   ───   │
│ HELP!!! │
│ printer │
└─────────┘`,
  kollegen: `
┌─────────┐
│ ◠◠ ◡◡  │
│ ── ──  │
│ [TEAM] │
│ ☕ ☕   │
└─────────┘`,
  marco: `
┌─────────┐
│ ◉_◉ 📱  │
│  ───    │
│[AMSE IT]│
│*on call*│
└─────────┘`,
  stefan: `
┌─────────┐
│ $ _ $   │
│  ═══    │
│PARTNER! │
│💼 📊 💰│
└─────────┘`,
  thomas: `
┌─────────┐
│ ◉ _ ◉   │
│  ───    │
│[TELEKOM]│
│ 📞 📡  │
└─────────┘`,
  sabine: `
┌─────────┐
│ ◡ _ ◡   │
│  ═══    │
│MAGENTA! │
│ 📊 💼  │
└─────────┘`,
  kevin: `
┌─────────┐
│ ◠ _ ◠ 🎧│
│  ───    │
│ CLOUD☁ │
│ AZURE  │
└─────────┘`,
  martin: `
┌─────────┐
│ □ _ □   │
│  ═══    │
│ M365 💰│
│LICENSES│
└─────────┘`,
};

// Emotion indicators
const EMOTION_INDICATORS: Partial<Record<NpcEmotion, string>> = {
  happy: '😊',
  angry: '😠',
  stressed: '😰',
  disappointed: '😞',
  confused: '😕',
  grateful: '🙏',
  defensive: '🛡️',
  selling: '💼',
};

/** Nur Augen und Mund: Im kleinen Feld waere die ganze Zeichnung 6 px klein. */
function gesicht(npcId: NpcId): string {
  return ASCII_PORTRAITS[npcId]
    .trim()
    .split('\n')
    .slice(1, 3)
    .map((zeile) => zeile.replace(/[│\p{Extended_Pictographic}]/gu, '').trim())
    .join('\n');
}

export function Portrait({
  npcId,
  emotion = 'neutral',
  size = 'md',
  showName = true,
  className = '',
}: PortraitProps) {
  const displayName = NPC_DISPLAY_NAMES[npcId];
  const emotionIndicator = EMOTION_INDICATORS[emotion];

  return (
    <div className={`flex flex-col items-center ${className}`}>
      {/* Schmuck: der Name steht immer daneben oder darunter. */}
      <div
        aria-hidden="true"
        data-testid="portraet"
        className={`${SIZE_CLASSES[size]} relative border border-terminal-border bg-terminal-bg-secondary flex items-center justify-center overflow-hidden`}
      >
        <pre
          className={`text-center text-terminal-green font-mono whitespace-pre ${
            size === 'sm' ? 'text-sm leading-4' : 'text-[6px] leading-[6px]'
          }`}
        >
          {size === 'sm' ? gesicht(npcId) : ASCII_PORTRAITS[npcId].trim()}
        </pre>

        {/* Emotion indicator overlay */}
        {emotionIndicator && (
          <span className="absolute bottom-0 right-0 text-xs bg-terminal-bg px-1">
            {emotionIndicator}
          </span>
        )}
      </div>

      {/* Name label */}
      {showName && (
        <span className="text-xs text-terminal-green-dim mt-1 text-center">
          {displayName}
        </span>
      )}
    </div>
  );
}
