import { describe, it, expect } from 'vitest';
import { hinweisMitSymbol, hinweisZeile } from './hinweisText';

describe('Hinweise im Terminal', () => {
  it('setzt genau ein Symbol davor', () => {
    expect(hinweisMitSymbol('Tipp: df')).toBe('💡 Tipp: df');
    expect(hinweisMitSymbol('💡 Jens: "Hi"')).toBe('💡 Jens: "Hi"');
    expect(hinweisMitSymbol('🤖 Jens: "Hi"')).toBe('🤖 Jens: "Hi"');
    expect(hinweisMitSymbol('3 Zeilen reichen')).toBe('💡 3 Zeilen reichen');
  });

  it('hebt Befehle hervor, statt Backticks zu zeigen', () => {
    expect(hinweisZeile('Tippe `pwd` jetzt')).toBe('\x1b[33mTippe \x1b[1mpwd\x1b[22m jetzt\x1b[0m');
    expect(hinweisZeile('ein ` allein')).toBe('\x1b[33mein ` allein\x1b[0m');
  });
});
