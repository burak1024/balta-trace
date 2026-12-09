// Keyboard key helpers (KeyboardEvent.code values).
const RESERVED = new Set(['KeyR', 'Escape', 'Tab', 'Enter', 'Backspace', 'Delete', 'MetaLeft', 'MetaRight', 'AltLeft', 'AltRight', 'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'CapsLock']);
const ORDER = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9',
  'KeyQ', 'KeyW', 'KeyE', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM'];

export function keyLabel(code) {
  if (!code) return '—';
  let m;
  if ((m = code.match(/^Key([A-Z])$/))) return m[1];
  if ((m = code.match(/^Digit(\d)$/))) return m[1];
  if ((m = code.match(/^Numpad(\w+)$/))) return `Num${m[1]}`;
  return code;
}
export const isAssignableKey = (code) => !!code && !RESERVED.has(code);
export const nextFreeKey = (used) => ORDER.find((k) => !used.includes(k)) || '';
