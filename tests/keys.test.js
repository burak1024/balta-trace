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

import { inputLabel, padStyleFromId, padInputId } from '../src/core/keys.js';
describe('controller inputs', () => {
  it('padInputId from gamepad index + button index', () => {
    expect(padInputId(0, 0)).toBe('pad0:a');
    expect(padInputId(1, 5)).toBe('pad1:rightBumper');
    expect(padInputId(0, 16)).toBe('');
  });
  it('PS4 labels', () => {
    expect(inputLabel('pad0:a', 'ps')).toBe('✕');
    expect(inputLabel('pad0:y', 'ps')).toBe('△');
    expect(inputLabel('pad1:rightBumper', 'ps')).toBe('R1·2');
    expect(inputLabel('pad0:back+y', 'ps')).toBe('Share+△');
  });
  it('Xbox labels', () => {
    expect(inputLabel('pad0:a', 'xbox')).toBe('A');
    expect(inputLabel('pad0:leftTrigger', 'xbox')).toBe('LT');
  });
  it('keyboard ids still use key labels', () => {
    expect(inputLabel('KeyQ', 'ps')).toBe('Q');
    expect(inputLabel('', 'ps')).toBe('—');
  });
  it('detects PlayStation pads from the Gamepad id', () => {
    expect(padStyleFromId('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')).toBe('ps');
    expect(padStyleFromId('DualSense Wireless Controller')).toBe('ps');
    expect(padStyleFromId('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('xbox');
  });
});
