import { describe, it, expect } from 'vitest';
import { keyLabel, isAssignableKey, nextFreeKey } from '../src/core/keys.js';

describe('keys', () => {
  it('labels', () => {
    expect(keyLabel('KeyQ')).toBe('Q');
    expect(keyLabel('Digit3')).toBe('3');
    expect(keyLabel('Numpad5')).toBe('Num5');
    expect(keyLabel('F4')).toBe('F4');
    expect(keyLabel('Space')).toBe('Space');
    expect(keyLabel('')).toBe('—');
  });
  it('R and Escape are reserved', () => {
    expect(isAssignableKey('KeyR')).toBe(false);
    expect(isAssignableKey('Escape')).toBe(false);
    expect(isAssignableKey('KeyQ')).toBe(true);
    expect(isAssignableKey('Tab')).toBe(false);
  });
  it('nextFreeKey walks 1-9 then Q W E …, skipping used', () => {
    expect(nextFreeKey([])).toBe('Digit1');
    expect(nextFreeKey(['Digit1', 'Digit2'])).toBe('Digit3');
    const used = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'];
    expect(nextFreeKey(used)).toBe('KeyQ');
  });
});
