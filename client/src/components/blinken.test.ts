import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Text blinkt nicht. `animate-pulse` blendet auf halbe Deckkraft ab, und
 * „KRITISCH" fiel dabei zeitweise unter jede lesbare Grenze. Pulsieren darf
 * nur Schmuck, und der traegt `aria-hidden="true"` am selben Element.
 */
const SRC = join(import.meta.dirname, '..');

function* quellen(dir: string): Generator<string> {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* quellen(p);
    else if (/\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p)) yield p;
  }
}

describe('Blinken', () => {
  it('nur Schmuckzeichen pulsieren, nie Text', () => {
    const funde: string[] = [];
    for (const datei of quellen(SRC)) {
      readFileSync(datei, 'utf8').split('\n').forEach((zeile, i) => {
        if (zeile.includes('animate-pulse') && !zeile.includes('aria-hidden="true"')) {
          funde.push(`${relative(SRC, datei)}:${i + 1}`);
        }
      });
    }
    expect(funde).toEqual([]);
  });
});
