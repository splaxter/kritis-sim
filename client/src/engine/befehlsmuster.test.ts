import { describe, it, expect } from 'vitest';
import { passtAufMuster } from './befehlsmuster';

describe('passtAufMuster', () => {
  it.each([
    ['pwd', 'pwd', true],
    ['pwd', 'pwdd', false],
    ['ls', 'ls -la', true],
    ['ls', 'lsblk', false],
    ['cat error.log', 'cat error.log.1', false],
    ['nc -zv host 25', 'nc -zv host 2525', false],
    ['cat a.log', 'cat a.log|wc -l', true],
    ['cat a.log', 'cat a.log > b', true],
  ])('Muster „%s" gegen „%s": %s', (pattern, getippt, erwartet) => {
    expect(passtAufMuster({ pattern }, getippt)).toBe(erwartet);
  });

  it('patternRegex gewinnt, und PowerShell ignoriert die Schreibung', () => {
    expect(passtAufMuster({ pattern: 'ls', patternRegex: '^ls$' }, 'ls -la')).toBe(false);
    expect(passtAufMuster({ pattern: 'Get-Process' }, 'get-process', true)).toBe(true);
    expect(passtAufMuster({ pattern: 'Get-Process' }, 'get-processes', true)).toBe(false);
  });
});
