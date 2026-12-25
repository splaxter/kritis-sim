/** Bringt der Hinweis sein Symbol schon mit („🤖 Jens: …"), kommt keines dazu. */
export function hinweisMitSymbol(hinweis: string): string {
  return /^\p{Extended_Pictographic}/u.test(hinweis) ? hinweis : `💡 ${hinweis}`;
}

/** Gelbe Terminalzeile; `Befehle` erscheinen fett statt mit rohen Backticks. */
export function hinweisZeile(text: string): string {
  return `\x1b[33m${text.replace(/`([^`\n]+)`/g, '\x1b[1m$1\x1b[22m')}\x1b[0m`;
}
